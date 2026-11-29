/**
 * The Worth It bar, between the "N items" count and the game cards.
 *
 * Styled after the page: font, colours and the Sort by button's classes read
 * at run time (Steam's class names are hashes that change between versions).
 */

import type { Progress } from './analyse';
import type { Texts } from './i18n';

const BAR_ID = 'wishlist-sommelier-bar';
const ACCENT = 'rgb(75, 137, 239)';
const MUTED = 'rgb(157, 172, 188)';

export type BarState =
	| { kind: 'progress'; progress: Progress }
	| { kind: 'ready'; updatedAt: number; rated: number; notice?: string };

/** The "697 items" count: a short leaf text made of a number and one word, before the cards. */
function findCountBlock(): HTMLElement | null {
	const firstCard = document.querySelector('a[href*="/app/"]');
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
	for (let n = walker.nextNode() as HTMLElement | null; n; n = walker.nextNode() as HTMLElement | null) {
		if (firstCard && (n.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_PRECEDING)) break;
		if (n.children.length) continue;
		if (/^\s*\d[\d\s.,  ]*\s+\p{L}+\s*$/u.test(n.textContent ?? '')) {
			return n.parentElement?.parentElement?.parentElement ?? null;
		}
	}
	return null;
}

function buttonClasses(sortButton: HTMLButtonElement): string {
	const parts = sortButton.className.split(/\s+/).filter(Boolean);
	return [...parts.slice(0, 2), 'Focusable'].join(' ');
}

export class Bar {
	private el: HTMLDivElement | null = null;
	private state: BarState | null = null;

	constructor(private texts: Texts, private sortButton: () => HTMLButtonElement, private onRefresh: () => void) {}

	show(state: BarState) {
		this.state = state;
		this.attach();
		this.render();
	}

	hide() {
		this.state = null;
		this.el?.remove();
		this.el = null;
	}

	/** Puts the bar back if Steam re-rendered its container. */
	ensureAttached() {
		if (this.state && (!this.el || !this.el.isConnected)) { this.attach(); this.render(); }
	}

	private attach() {
		if (this.el?.isConnected) return;
		const anchor = findCountBlock();
		if (!anchor) return;
		this.el ??= document.createElement('div');
		this.el.id = BAR_ID;
		this.el.style.cssText = `display:flex;align-items:center;gap:16px;padding:10px 14px;margin:10px 0 14px;border-radius:8px;background:rgba(61,68,80,0.55);min-height:38px;font-family:"Be Vietnam Pro",sans-serif;`;
		anchor.insertAdjacentElement('afterend', this.el);
	}

	private render() {
		const el = this.el, state = this.state, t = this.texts;
		if (!el || !state) return;
		el.replaceChildren();

		const text = document.createElement('div');
		text.style.cssText = 'flex:1;display:flex;flex-direction:column;gap:6px;min-width:0;';
		const button = document.createElement('button');
		button.className = buttonClasses(this.sortButton());
		button.style.cssText = 'flex:0 0 auto;width:auto;padding:10px 14px 8px;';
		button.textContent = t.refresh;

		if (state.kind === 'progress') {
			const { step, done, total } = state.progress;
			const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
			const line = document.createElement('div');
			line.style.cssText = 'display:flex;justify-content:space-between;gap:12px;font-size:12px;color:#fff;';
			const left = document.createElement('span');
			left.textContent = t.analysing + ' ';
			const detail = document.createElement('span');
			detail.style.color = MUTED;
			detail.textContent = t.steps[step];
			left.appendChild(detail);
			const right = document.createElement('span');
			right.style.color = MUTED;
			right.textContent = `${pct} %`;
			line.append(left, right);
			const track = document.createElement('div');
			track.style.cssText = 'height:4px;border-radius:2px;background:rgba(255,255,255,0.1);overflow:hidden;';
			const fill = document.createElement('div');
			fill.style.cssText = `height:100%;width:${pct}%;background:${ACCENT};transition:width .3s;`;
			track.appendChild(fill);
			text.append(line, track);
			button.disabled = true;
			button.style.opacity = '0.5';
		} else {
			text.style.gap = '2px';
			const title = document.createElement('span');
			title.style.cssText = 'font-size:12px;color:#fff;';
			title.textContent = t.ready;
			const sub = document.createElement('span');
			sub.style.cssText = `font-size:11px;color:${MUTED};`;
			sub.textContent = t.updated(t.ago(Date.now() - state.updatedAt), state.rated);
			text.append(title, sub);
			if (state.notice) {
				const notice = document.createElement('span');
				notice.style.cssText = `font-size:11px;color:${ACCENT};`;
				notice.textContent = state.notice;
				text.appendChild(notice);
			}
			button.addEventListener('click', () => this.onRefresh());
		}
		el.append(text, button);
	}
}
