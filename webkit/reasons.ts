/**
 * The "For you · because you enjoyed X, Y" line on each game card.
 *
 * The list only keeps the visible cards in the page and creates new ones while
 * scrolling, so the line is added to each card as it appears, by app id.
 */

import type { Texts } from './i18n';

const ROW_CLASS = 'wishlist-sommelier-reason';

function appidOf(card: Element): number | null {
	const m = card.querySelector<HTMLAnchorElement>('a[href*="/app/"]')?.href.match(/\/app\/(\d+)/);
	return m ? Number(m[1]) : null;
}

/** The card: smallest ancestor of a game link that also holds another game link and a button. */
function cardOf(link: Element): HTMLElement | null {
	for (let el = link.parentElement; el && el !== document.body; el = el.parentElement) {
		if (el.querySelectorAll('a[href*="/app/"]').length >= 2 && el.querySelector('button')) return el;
	}
	return null;
}

/** The tags line: a label followed by at least two buttons of the same kind. */
function tagRowOf(card: HTMLElement): HTMLElement | null {
	for (const row of Array.from(card.querySelectorAll<HTMLElement>('div'))) {
		const kids = Array.from(row.children);
		if (kids.length < 3 || kids[0].tagName !== 'SPAN') continue;
		const buttons = kids.slice(1).filter((k) => k.tagName === 'BUTTON');
		if (buttons.length >= 2 && buttons.every((b) => b.className === buttons[0].className)) return row;
	}
	return null;
}

export class Reasons {
	private observer: MutationObserver | null = null;
	private reasons: Map<number, string[]> = new Map();
	private scheduled = false;

	constructor(private texts: Texts) {}

	enable(reasons: Map<number, string[]>) {
		this.reasons = reasons;
		this.decorateAll();
		if (this.observer) return;
		this.observer = new MutationObserver(() => {
			if (this.scheduled) return;
			this.scheduled = true;
			requestAnimationFrame(() => { this.scheduled = false; this.decorateAll(); });
		});
		this.observer.observe(document.body, { childList: true, subtree: true });
	}

	disable() {
		this.observer?.disconnect();
		this.observer = null;
		document.querySelectorAll('.' + ROW_CLASS).forEach((e) => e.remove());
	}

	private decorateAll() {
		const seen = new Set<HTMLElement>();
		for (const link of Array.from(document.querySelectorAll('a[href*="/app/"]'))) {
			const card = cardOf(link);
			if (!card || seen.has(card)) continue;
			seen.add(card);
			if (card.querySelector('.' + ROW_CLASS)) continue;
			const appid = appidOf(card);
			const names = appid != null ? this.reasons.get(appid) : undefined;
			if (names?.length) this.decorate(card, names);
		}
	}

	private decorate(card: HTMLElement, names: string[]) {
		const tagRow = tagRowOf(card);
		if (!tagRow?.parentElement) return;
		const label = tagRow.children[0] as HTMLElement;
		const chipTemplate = tagRow.children[1] as HTMLElement;

		const block = tagRow.parentElement.cloneNode(false) as HTMLElement;
		block.classList.add(ROW_CLASS);
		const row = tagRow.cloneNode(false) as HTMLElement;
		const title = label.cloneNode(false) as HTMLElement;
		title.textContent = this.texts.forYou;
		const intro = label.cloneNode(false) as HTMLElement;
		intro.style.textTransform = 'none';
		intro.textContent = this.texts.because;
		row.append(title, intro);
		for (const name of names) {
			const chip = chipTemplate.cloneNode(false) as HTMLElement;
			chip.textContent = name;
			chip.setAttribute('tabindex', '-1');
			chip.style.cursor = 'default';
			row.appendChild(chip);
		}
		block.appendChild(row);
		tagRow.parentElement.insertAdjacentElement('afterend', block);
	}
}
