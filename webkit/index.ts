/**
 * Wishlist Sommelier, store side.
 *
 * Millennium injects this module into every Steam web page (store, community,
 * and so on). It only acts on the wishlist page.
 */

const WISHLIST_PATH = /^\/wishlist\//;

export default async function main() {
	if (!WISHLIST_PATH.test(window.location.pathname)) return;

	const answer = await backend.ping();
	console.log(`[Wishlist Sommelier] attached to the wishlist, backend says ${answer}`);
}
