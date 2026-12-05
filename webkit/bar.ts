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
const COUNT_TEXT = /^\s*\d[\d\s.,  ]*\s+\p{L}+\s*$/u;

export type BarState =
	| { kind: 'progress'; progress: Progress }
	| { kind: 'ready'; updatedAt: number; rated: number; dealShare: number; notice?: string }
	| { kind: 'message'; text: string };

/**
 * The "697 items" count: the first short leaf text made of a number and one
 * word after the Sort by button. Starting from the button skips the store's
 * header and the search suggestions, which also hold game links.
 */
function findCountBlock(sortButton: HTMLButtonElement): HTMLElement | null {
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
	walker.currentNode = sortButton;
	for (let n = walker.nextNode() as HTMLElement | null, i = 0; n && i < 400; n = walker.nextNode() as HTMLElement | null, i++) {
		if (n.closest('[popover]')) continue;
		if (n.children.length) continue;
		if (COUNT_TEXT.test(n.textContent ?? '')) return n.parentElement?.parentElement?.parentElement ?? null;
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

	constructor(
		private texts: Texts,
		private sortButton: () => HTMLButtonElement,
		private onRefresh: () => void,
		private onSlide: (dealShare: number) => void,
	) {}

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
		const anchor = findCountBlock(this.sortButton());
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

		const glass = document.createElement('span');
		glass.textContent = '\u{1F377}';
		glass.style.cssText = 'font-size:16px;flex:0 0 auto;';
		glass.setAttribute('aria-hidden', 'true');

		const text = document.createElement('div');
		text.style.cssText = 'flex:1;display:flex;flex-direction:column;gap:6px;min-width:0;';
		const button = document.createElement('button');
		button.className = buttonClasses(this.sortButton());
		button.style.cssText = 'flex:0 0 auto;width:auto;padding:10px 14px 8px;';
		button.textContent = t.refresh;

		if (state.kind === 'message') {
			const message = document.createElement('span');
			message.style.cssText = 'font-size:12px;color:#fff;';
			message.textContent = state.text;
			text.appendChild(message);
			button.addEventListener('click', () => this.onRefresh());
			el.append(glass, text, button);
			return;
		}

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
			el.append(glass, text, button);
			return;
		}

		text.style.gap = '2px';
		text.style.flex = '0 1 auto';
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
		el.append(glass, text, this.slider(state.dealShare), button);
	}

	/** Deals on the left, tastes on the right. The value shown is the taste share. */
	private slider(dealShare: number): HTMLElement {
		const t = this.texts;
		const box = document.createElement('div');
		box.style.cssText = 'flex:1;display:flex;align-items:center;justify-content:center;gap:10px;min-width:0;';
		const left = document.createElement('span');
		left.style.cssText = `font-size:11px;color:${MUTED};white-space:nowrap;`;
		left.textContent = t.deals;
		const right = document.createElement('span');
		right.style.cssText = `font-size:11px;color:${MUTED};white-space:nowrap;`;
		right.textContent = t.tastes;
		const input = document.createElement('input');
		input.type = 'range';
		input.min = '0';
		input.max = '100';
		input.step = '5';
		input.value = String(Math.round((1 - dealShare) * 100));
		input.title = t.sliderHint;
		input.setAttribute('aria-label', t.sliderHint);
		input.style.cssText = `width:180px;accent-color:${ACCENT};cursor:pointer;`;
		input.addEventListener('input', () => {
			const share = 1 - Number(input.value) / 100;
			if (this.state?.kind === 'ready') this.state.dealShare = share;
			this.onSlide(share);
		});
		box.append(left, input, right);
		return box;
	}
}
