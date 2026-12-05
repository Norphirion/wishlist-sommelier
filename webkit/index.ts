/**
 * Wishlist Sommelier, store side.
 *
 * Millennium injects this module into every Steam web page (store, community,
 * and so on). It only acts on the wishlist page.
 */

import { Analysis, RankInputs, analyse } from './analyse';
import { Bar } from './bar';
import { applyOrder, pageOwner, restoreOrder } from './bridge';
import { Texts, textsFor } from './i18n';
import { SortMenu, findSortMenu, installOption, removeOption, setLabel, waitForSortMenu } from './menu';
import { Reasons } from './reasons';
import { DEAL_SHARE, rank } from './score';
import { NotSignedInError, Session, getSession, storeLanguage } from './steam';

const WISHLIST_PATH = /^\/wishlist\//;
const SORT_PARAM = 'worthit';
const MEMORY_KEY = 'wishlist-sommelier:v1:active';
const SHARE_KEY = 'wishlist-sommelier:v1:dealShare';

function savedDealShare(): number {
	const v = Number(localStorage.getItem(SHARE_KEY));
	return localStorage.getItem(SHARE_KEY) != null && v >= 0 && v <= 1 ? v : DEAL_SHARE;
}

class App {
	private active = false;
	private running = false;
	private bar: Bar;
	private reasons: Reasons;
	private dealShare = savedDealShare();
	private inputs: RankInputs | null = null;
	private slideTimer: ReturnType<typeof setTimeout> | null = null;
	/** The page shows the signed-in player's own wishlist (Worth It is only offered there). */
	private own = false;
	private path = location.pathname;
	private ownerCheck = 0;

	/**
	 * @param initialSort the sort asked for in the address when the page opened,
	 * read before Steam rewrites the address with its own remembered sort.
	 */
	constructor(private texts: Texts, private menu: SortMenu, private initialSort: string | null, private session: Session | null) {
		this.bar = new Bar(texts, () => this.menu.button, () => this.run(true), (share) => this.slide(share));
		this.reasons = new Reasons(texts);
	}

	async start() {
		// Steam re-renders parts of the page: keep our option, label and bar in place.
		new MutationObserver(() => this.install()).observe(document.body, { childList: true, subtree: true });
		await this.checkOwner();
		if (this.own && this.shouldStartActive()) this.activate();
	}

	/**
	 * Whose wishlist the page shows. Steam moves from one wishlist to another
	 * without reloading the page, so this runs again on each change of address.
	 */
	private async checkOwner() {
		const check = ++this.ownerCheck;
		this.own = false;
		removeOption();
		setLabel(this.menu, null);
		this.bar.hide();
		this.reasons.disable();
		const owner = await pageOwner();
		if (check !== this.ownerCheck) return;
		// Unknown owner or no session yet: offer it, the bar then says what to do.
		this.own = !owner || !this.session || owner === this.session.steamid;
		this.install();
	}

	private install() {
		if (location.pathname !== this.path) {
			this.path = location.pathname;
			// Read now, as at start-up: Steam soon rewrites the address with its own sort.
			this.initialSort = new URLSearchParams(location.search).get('sort');
			// Let Steam start showing the new list before asking whose it is.
			setTimeout(() => this.checkOwner().then(() => {
				if (this.own && (this.active || this.shouldStartActive())) this.activate();
			}), 500);
			return;
		}
		if (!this.own) return;
		// Steam rebuilds the menu while the page finishes loading: always work on
		// the one currently in the page, never on a reference kept from earlier.
		const current = findSortMenu();
		if (!current) return;
		this.menu = current;
		installOption(this.menu, this.texts.option, () => this.activate(), () => this.deactivate());
		if (this.active) {
			setLabel(this.menu, this.texts.option);
			this.bar.ensureAttached();
		}
	}

	/** Worth It in the address, or chosen last time and no Steam sort asked for in the address. */
	private shouldStartActive(): boolean {
		if (this.initialSort === SORT_PARAM) return true;
		return this.initialSort == null && localStorage.getItem(MEMORY_KEY) === '1';
	}

	private setAddress() {
		const url = new URL(location.href);
		url.searchParams.set('sort', SORT_PARAM);
		history.replaceState(history.state, '', url);
	}

	async activate() {
		if (!this.active) {
			this.active = true;
			localStorage.setItem(MEMORY_KEY, '1');
			setLabel(this.menu, this.texts.option);
		}
		this.setAddress();
		await this.run(false);
		// Steam may rewrite the address with its own sort while loading.
		setTimeout(() => { if (this.active) this.setAddress(); }, 1500);
	}

	async deactivate() {
		if (!this.active) return;
		this.active = false;
		localStorage.removeItem(MEMORY_KEY);
		setLabel(this.menu, null);
		this.bar.hide();
		this.reasons.disable();
		await restoreOrder();
	}

	/** The slider moved: re-rank from the cached data, no network. */
	private slide(share: number) {
		this.dealShare = share;
		localStorage.setItem(SHARE_KEY, String(share));
		if (this.slideTimer) clearTimeout(this.slideTimer);
		this.slideTimer = setTimeout(() => {
			if (!this.active || !this.inputs) return;
			const { wishlist, items, tastes, lowest } = this.inputs;
			if (this.session) applyOrder(this.session.steamid, rank(wishlist, items, tastes, lowest, this.dealShare).map((r) => r.appid));
		}, 150);
	}

	/** Analyses (from the cache when fresh) and shows the result. */
	private async run(force: boolean) {
		if (this.running || !this.active) return;
		this.running = true;
		let analysis: Analysis | null = null;
		try {
			// Asked for here, not at start-up: without a store session the option
			// stays in the menu and the bar can say what to do.
			this.session ??= await getSession();
			analysis = await analyse(this.session, { force, dealShare: this.dealShare }, (progress) => {
				// The first analysis can take close to a minute: show its progress.
				if (progress.step !== 'done' && this.active) this.bar.show({ kind: 'progress', progress });
			});
		} catch (e) {
			if (e instanceof NotSignedInError) {
				this.running = false;
				if (this.active) this.bar.show({ kind: 'message', text: this.texts.signIn });
				return;
			}
			console.error('[Wishlist Sommelier] analysis failed', e);
		} finally {
			this.running = false;
		}
		if (!this.active) return;
		if (!analysis) {
			this.bar.show({ kind: 'ready', updatedAt: Date.now(), rated: 0, dealShare: this.dealShare, notice: this.texts.failed });
			return;
		}
		this.inputs = analysis.inputs;

		await applyOrder(this.session!.steamid, analysis.ranked.map((r) => r.appid));

		const names = new Map<number, string[]>();
		for (const r of analysis.ranked) {
			const list = r.reasons.map((id) => analysis!.names[id]).filter(Boolean);
			if (list.length) names.set(r.appid, list);
		}
		this.reasons.enable(names);

		const blocked = analysis.lowestBlockedUntil > Date.now() && analysis.lowestMissing > 0;
		const time = new Date(analysis.lowestBlockedUntil).toLocaleTimeString(storeLanguage() === 'french' ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' });
		this.bar.show({
			kind: 'ready',
			updatedAt: Math.min(analysis.tasteUpdatedAt || Date.now(), analysis.pricesUpdatedAt || Date.now()),
			rated: analysis.ranked.filter((r) => r.group !== 'unavailable').length,
			dealShare: this.dealShare,
			notice: blocked ? this.texts.lowestBlocked(time) : undefined,
		});
	}
}

export default async function main() {
	if (!WISHLIST_PATH.test(window.location.pathname)) return;
	// Read now: Steam rewrites the address with its remembered sort within a second.
	const initialSort = new URLSearchParams(window.location.search).get('sort');
	try {
		const menu = await waitForSortMenu();
		if (!menu) return;
		const session = await getSession().catch(() => null);
		await new App(textsFor(storeLanguage()), menu, initialSort, session).start();
	} catch (e) {
		console.error('[Wishlist Sommelier] start-up failed', e);
	}
}
