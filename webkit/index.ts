/**
 * Wishlist Sommelier, store side.
 *
 * Millennium injects this module into every Steam web page (store, community,
 * and so on). It only acts on the wishlist page.
 */

import { Analysis, analyse } from './analyse';
import { Bar } from './bar';
import { applyOrder, restoreOrder } from './bridge';
import { Texts, textsFor } from './i18n';
import { SortMenu, findSortMenu, installOption, setLabel, waitForSortMenu } from './menu';
import { Reasons } from './reasons';
import { Session, getSession } from './steam';

const WISHLIST_PATH = /^\/wishlist\//;
const SORT_PARAM = 'worthit';
const MEMORY_KEY = 'wishlist-sommelier:v1:active';

class App {
	private active = false;
	private running = false;
	private bar: Bar;
	private reasons: Reasons;

	constructor(private session: Session, private texts: Texts, private menu: SortMenu) {
		this.bar = new Bar(texts, () => this.menu.button, () => this.run(true));
		this.reasons = new Reasons(texts);
	}

	start() {
		this.install();
		// Steam re-renders parts of the page: keep our option, label and bar in place.
		new MutationObserver(() => this.install()).observe(document.body, { childList: true, subtree: true });
		if (this.shouldStartActive()) this.activate();
	}

	private install() {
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
		const sort = new URLSearchParams(location.search).get('sort');
		if (sort === SORT_PARAM) return true;
		return sort == null && localStorage.getItem(MEMORY_KEY) === '1';
	}

	private setAddress(worthIt: boolean) {
		const url = new URL(location.href);
		if (worthIt) url.searchParams.set('sort', SORT_PARAM);
		history.replaceState(history.state, '', url);
	}

	async activate() {
		if (!this.active) {
			this.active = true;
			localStorage.setItem(MEMORY_KEY, '1');
			this.setAddress(true);
			setLabel(this.menu, this.texts.option);
		}
		await this.run(false);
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

	/** Analyses (from the cache when fresh) and shows the result. */
	private async run(force: boolean) {
		if (this.running || !this.active) return;
		this.running = true;
		let analysis: Analysis | null = null;
		try {
			analysis = await analyse(this.session, { force }, (progress) => {
				// The first analysis can take close to a minute: show its progress.
				if (progress.step !== 'done' && this.active) this.bar.show({ kind: 'progress', progress });
			});
		} catch (e) {
			console.error('[Wishlist Sommelier] analysis failed', e);
		} finally {
			this.running = false;
		}
		if (!this.active) return;
		if (!analysis) {
			this.bar.show({ kind: 'ready', updatedAt: Date.now(), rated: 0, notice: this.texts.failed });
			return;
		}

		await applyOrder(analysis.ranked.map((r) => r.appid));

		const names = new Map<number, string[]>();
		for (const r of analysis.ranked) {
			const list = r.reasons.map((id) => analysis!.names[id]).filter(Boolean);
			if (list.length) names.set(r.appid, list);
		}
		this.reasons.enable(names);

		const blocked = analysis.lowestBlockedUntil > Date.now() && analysis.lowestMissing > 0;
		const time = new Date(analysis.lowestBlockedUntil).toLocaleTimeString(this.session.language === 'french' ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' });
		this.bar.show({
			kind: 'ready',
			updatedAt: Math.min(analysis.tasteUpdatedAt || Date.now(), analysis.pricesUpdatedAt || Date.now()),
			rated: analysis.ranked.filter((r) => r.group !== 'unavailable').length,
			notice: blocked ? this.texts.lowestBlocked(time) : undefined,
		});
	}
}

export default async function main() {
	if (!WISHLIST_PATH.test(window.location.pathname)) return;
	try {
		const menu = await waitForSortMenu();
		if (!menu) return;
		const session = await getSession();
		new App(session, textsFor(session.language), menu).start();
	} catch (e) {
		console.error('[Wishlist Sommelier] start-up failed', e);
	}
}
