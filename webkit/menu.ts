/**
 * The Worth It entry in Steam's "Sort by" menu, and the button's label.
 *
 * The menu is a popover that always exists in the page, with one button per
 * sort. We add a ninth button cloned from Steam's own. Steam's label is never
 * rewritten (React would lose track of it): our own label sits next to it and
 * Steam's is hidden while Worth It is active.
 */

const OPTION_ID = 'wishlist-sommelier-option';
const LABEL_ID = 'wishlist-sommelier-label';

export interface SortMenu {
	popover: HTMLElement;
	button: HTMLButtonElement;
	/** Steam's own sort buttons (other plugins' buttons, which carry an id, excluded). */
	options: HTMLButtonElement[];
}

/** Finds the sort menu: the popover holding Steam's eight sort buttons. */
export function findSortMenu(): SortMenu | null {
	for (const popover of Array.from(document.querySelectorAll<HTMLElement>('[popover]'))) {
		const options = Array.from(popover.querySelectorAll<HTMLButtonElement>('button:not([id])'));
		if (options.length < 8) continue;
		const button = popover.previousElementSibling;
		if (button instanceof HTMLButtonElement && button.hasAttribute('aria-expanded')) return { popover, button, options };
	}
	return null;
}

export function waitForSortMenu(timeoutMs = 60000): Promise<SortMenu | null> {
	return new Promise((resolve) => {
		const found = findSortMenu();
		if (found) return resolve(found);
		const observer = new MutationObserver(() => {
			const menu = findSortMenu();
			if (menu) { observer.disconnect(); clearTimeout(timer); resolve(menu); }
		});
		// Millennium runs this module before the page has a <body>: watch the
		// whole document, which exists from the start.
		observer.observe(document, { childList: true, subtree: true });
		const timer = setTimeout(() => { observer.disconnect(); resolve(null); }, timeoutMs);
	});
}

/** Closes the menu the way a click on Steam's button does, so Steam's state stays right. */
export function closeMenu(menu: SortMenu) {
	if (menu.button.getAttribute('aria-expanded') === 'true') menu.button.click();
}

/**
 * Adds the Worth It option (again, if Steam rebuilt the menu) and wires the
 * clicks: ours activates, Steam's deactivate.
 */
export function installOption(menu: SortMenu, label: string, onWorthIt: () => void, onSteamSort: () => void) {
	if (!document.getElementById(OPTION_ID)) {
		const template = menu.options[menu.options.length - 1];
		const option = template.cloneNode(false) as HTMLButtonElement;
		option.id = OPTION_ID;
		option.textContent = label;
		option.addEventListener('click', (e) => {
			e.stopPropagation();
			closeMenu(menu);
			onWorthIt();
		});
		template.parentElement!.appendChild(option);
	}
	for (const option of menu.options) {
		if ((option as any).__wishlistSommelier) continue;
		(option as any).__wishlistSommelier = true;
		option.addEventListener('click', () => onSteamSort());
	}
}

/** Takes the Worth It option out of the menu (on another player's wishlist). */
export function removeOption() {
	document.getElementById(OPTION_ID)?.remove();
}

/** Shows "Worth It" in the Sort by button, or gives the label back to Steam. */
export function setLabel(menu: SortMenu, text: string | null) {
	const native = menu.button.querySelector<HTMLElement>('span:not(#' + LABEL_ID + ')');
	let mine = document.getElementById(LABEL_ID);
	if (text == null) {
		mine?.remove();
		if (native) native.style.display = '';
		return;
	}
	if (!native) return;
	if (!mine) {
		mine = native.cloneNode(false) as HTMLElement;
		mine.id = LABEL_ID;
		native.insertAdjacentElement('afterend', mine);
	}
	mine.textContent = text;
	native.style.display = 'none';
}
