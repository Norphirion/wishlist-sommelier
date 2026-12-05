/**
 * Bridge to the page's own JavaScript world.
 *
 * The plugin runs in an isolated world: it sees the page's elements but not
 * Steam's JavaScript, so it cannot reach the wishlist's data cache. A small
 * script added to the page runs in Steam's world instead. It finds the page's
 * react-query client and reorders the cached wishlist, so Steam itself renders
 * the list in our order. The two worlds talk through window.postMessage.
 */

const CHANNEL = 'wishlist-sommelier';

/** Runs in the page's world. Must stay self-contained: it is injected as text. */
function pageMain(channel: string) {
	const w = window as any;
	if (w.__wishlistSommelierBridge) return;
	w.__wishlistSommelierBridge = true;

	const QUERY = 'WishlistSortedFiltered';
	let order: number[] | null = null;
	/** Only this account's list is reordered (the page also caches lists of other accounts visited). */
	let steamid: string | null = null;
	const originals = new Map<string, unknown>();
	const MARK = '__wishlistSommelier';

	const findClient = (): any => {
		for (const el of Array.from(document.querySelectorAll('button'))) {
			const key = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
			if (!key) continue;
			for (let f = (el as any)[key]; f; f = f.return) {
				const c = f.memoizedProps?.client;
				if (c && typeof c.getQueryCache === 'function') return c;
			}
		}
		return null;
	};

	const reorder = (data: any): any => {
		if (!order || !data?.items) return data;
		const pos = new Map(order.map((id, i) => [id, i]));
		const items = [...data.items].sort((a: any, b: any) => (pos.get(a.appid) ?? 1e9) - (pos.get(b.appid) ?? 1e9));
		return { ...data, items, [MARK]: true };
	};

	const applyAll = (client: any) => {
		for (const q of client.getQueryCache().findAll({ queryKey: [QUERY] })) {
			const data = q.state.data;
			if (!data?.items || String(q.queryKey[1]) !== steamid) continue;
			const key = JSON.stringify(q.queryKey);
			// Already reordered by us: start again from Steam's copy.
			const base = data[MARK] ? originals.get(key) : data;
			if (!base) continue;
			originals.set(key, base);
			client.setQueryData(q.queryKey, reorder(base));
		}
	};

	const restoreAll = (client: any) => {
		for (const q of client.getQueryCache().findAll({ queryKey: [QUERY] })) {
			const original = originals.get(JSON.stringify(q.queryKey));
			if (original) client.setQueryData(q.queryKey, original);
		}
		originals.clear();
		client.invalidateQueries({ queryKey: [QUERY] });
	};

	let client: any = null;
	const withClient = (fn: (c: any) => void) => {
		client ||= findClient();
		if (!client) return false;
		if (!w.__wishlistSommelierSubscribed) {
			w.__wishlistSommelierSubscribed = true;
			// The page refetches its list (every ten minutes, or on a filter
			// change): put our order back on each fresh copy.
			client.getQueryCache().subscribe((e: any) => {
				if (!order || e?.type !== 'updated' || e.query?.queryKey?.[0] !== QUERY) return;
				const data = e.query.state.data;
				if (data?.items && !data[MARK]) applyAll(client);
			});
		}
		fn(client);
		return true;
	};

	/** The account whose wishlist the page shows: the one of the list queries the page is watching. */
	const owner = (c: any): string | null => {
		for (const name of [QUERY, 'wishlistcategories']) {
			const q = c.getQueryCache().findAll({ queryKey: [name] }).find((x: any) => x.getObserversCount() > 0);
			if (q) return String(q.queryKey[1]);
		}
		return null;
	};

	window.addEventListener('message', (ev) => {
		const msg = ev.data;
		if (ev.source !== window || !msg || msg.channel !== channel || msg.from !== 'plugin') return;
		const reply = (ok: boolean, value?: unknown) => window.postMessage({ channel, from: 'page', id: msg.id, ok, value }, '*');
		if (msg.type === 'owner') {
			let value: string | null = null;
			const ok = withClient((c) => { value = owner(c); });
			reply(ok && value != null, value);
		}
		if (msg.type === 'apply') { order = msg.order; steamid = msg.steamid; reply(withClient(applyAll)); }
		if (msg.type === 'restore') { order = null; reply(withClient(restoreAll)); }
	});
	window.postMessage({ channel, from: 'page', type: 'ready' }, '*');
}

let injected = false;
let nextId = 1;

function inject() {
	if (injected) return;
	injected = true;
	const script = document.createElement('script');
	script.textContent = `(${pageMain.toString()})(${JSON.stringify(CHANNEL)});`;
	document.documentElement.appendChild(script);
	script.remove();
}

function call(type: 'apply' | 'restore' | 'owner', payload: object = {}): Promise<{ ok: boolean; value?: unknown }> {
	inject();
	const id = nextId++;
	return new Promise((resolve) => {
		const timer = setTimeout(() => { window.removeEventListener('message', onReply); resolve({ ok: false }); }, 3000);
		function onReply(ev: MessageEvent) {
			const msg = ev.data;
			if (ev.source !== window || msg?.channel !== CHANNEL || msg.from !== 'page' || msg.id !== id) return;
			clearTimeout(timer);
			window.removeEventListener('message', onReply);
			resolve({ ok: !!msg.ok, value: msg.value });
		}
		window.addEventListener('message', onReply);
		window.postMessage({ channel: CHANNEL, from: 'plugin', id, type, ...payload }, '*');
	});
}

/** The SteamID of the account whose wishlist is shown, or null if the page has not loaded it within a few seconds. */
export async function pageOwner(): Promise<string | null> {
	for (let attempt = 0; attempt < 20; attempt++) {
		const r = await call('owner');
		if (r.ok) return String(r.value);
		await new Promise((res) => setTimeout(res, 500));
	}
	return null;
}

/** Shows this account's wishlist in this order (app ids). Retries while the page is still loading. */
export async function applyOrder(steamid: string, order: number[]): Promise<boolean> {
	for (let attempt = 0; attempt < 20; attempt++) {
		if ((await call('apply', { order, steamid })).ok) return true;
		await new Promise((r) => setTimeout(r, 500));
	}
	return false;
}

/** Gives the list back to Steam. */
export async function restoreOrder(): Promise<boolean> {
	return (await call('restore')).ok;
}
