/**
 * Wishlist Sommelier, store side.
 *
 * Millennium injects this module into every Steam web page (store, community,
 * and so on). It only acts on the wishlist page.
 */

import { analyse } from './analyse';
import { getSession } from './steam';

const WISHLIST_PATH = /^\/wishlist\//;

export default async function main() {
	if (!WISHLIST_PATH.test(window.location.pathname)) return;

	// Test hook until the interface exists: lets the analysis be run and read
	// from the developer tools, in this plugin's isolated world.
	(window as any).__wishlistSommelier = {
		async run(force = false) {
			const session = await getSession();
			const progress: unknown[] = [];
			const t0 = performance.now();
			const result = await analyse(session, { force }, (p) => progress.push(p));
			return { ms: Math.round(performance.now() - t0), progress, result };
		},
	};
}
