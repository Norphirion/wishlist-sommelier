/**
 * Reading Steam data from the store page.
 *
 * The store's `/um/` services, with the session cookies, in protobuf (see
 * proto.ts). Achievements are not offered there: the Steam client reads them
 * for us (frontend/index.tsx).
 */

import { Fields, bool, callService, fixed64, message, num, string, sub, subs, text, uint } from './proto';

export interface Session {
	steamid: string;
	country: string;
	language: string;
}

/** The store has no session for this user: the plugin cannot read their data. */
export class NotSignedInError extends Error {
	constructor() {
		super('No store session: the user is not signed in to the Steam store');
	}
}

/** Steam's language, from its cookie (also known before any session). */
export function storeLanguage(): string {
	return readCookie('Steam_Language') ?? 'english';
}

function readCookie(name: string): string | undefined {
	return document.cookie
		.split(';')
		.map((c) => c.trim())
		.find((c) => c.startsWith(name + '='))
		?.slice(name.length + 1);
}

interface UserInfo {
	logged_in?: boolean;
	steamid?: string;
	country_code?: string;
}

/** The `data-userinfo` of a store page: the current page if it has one, else the small account page. */
async function readUserInfo(): Promise<UserInfo | null> {
	const parse = (raw: string | null | undefined) => {
		try { return raw ? (JSON.parse(raw) as UserInfo) : null; } catch { return null; }
	};
	const here = parse(document.querySelector('[data-userinfo]')?.getAttribute('data-userinfo'));
	if (here?.steamid) return here;
	const res = await fetch('/account/', { credentials: 'include' });
	// Without a session the account page sends to the sign-in page.
	if (!res.ok || !new URL(res.url).pathname.startsWith('/account')) return null;
	const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
	return parse(doc.querySelector('[data-userinfo]')?.getAttribute('data-userinfo'));
}

/** The signed-in user's SteamID, country and language. Throws NotSignedInError without a session. */
export async function getSession(): Promise<Session> {
	const info = await readUserInfo();
	if (!info?.logged_in || !info.steamid) throw new NotSignedInError();
	const cookieCountry = decodeURIComponent(readCookie('steamCountry') ?? '').split('|')[0];
	return { steamid: info.steamid, country: info.country_code || cookieCountry || 'US', language: storeLanguage() };
}

function chunks<T>(items: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

export function batchCount(items: number, size: number): number {
	return Math.ceil(items / size);
}

/** Called after each request, so the UI can show progress. */
export type Tick = () => void;

export async function getWishlist(session: Session): Promise<number[]> {
	// CWishlist_GetWishlist_Request { fixed64 steamid = 1 } → { items = 1 { appid = 1 } }
	const r = await callService('Wishlist/GetWishlist', fixed64(1, session.steamid));
	return subs(r, 1).map((i) => num(i, 1)).filter(Boolean);
}

export interface OwnedGame {
	appid: number;
	/** Total play time, in minutes. */
	minutes: number;
	/** Unix time of the last session, 0 when unknown. */
	lastPlayed: number;
}

export async function getOwnedGames(session: Session): Promise<OwnedGame[]> {
	// CPlayer_GetOwnedGames_Request { steamid = 1, include_played_free_games = 3 }
	// → { games = 2 { appid = 1, playtime_forever = 4, rtime_last_played = 11 } }
	const r = await callService('Player/GetOwnedGames', [...uint(1, session.steamid), ...uint(3, true)]);
	return subs(r, 2).map((g) => ({ appid: num(g, 1), minutes: num(g, 4), lastPlayed: num(g, 11) }));
}

/** A store tag of a game and its weight (the number of players who applied it). */
export type Tag = [tagid: number, weight: number];

export interface StoreItem {
	appid: number;
	name: string;
	free: boolean;
	comingSoon: boolean;
	/** Prices in cents of the user's currency; null when the game cannot be bought. */
	price: number | null;
	original: number | null;
	discount: number;
	/** The game's most applied tags, most applied first. */
	tags: Tag[];
	/** Number of user reviews and share of positive ones (0 to 100). */
	reviews: number;
	positive: number;
}

export const STORE_BATCH = 200;
export const TAG_COUNT = 20;

export function readItem(it: Fields): StoreItem {
	const release = sub(it, 31);
	const best = sub(it, 40);
	const summary = sub(sub(it, 23) ?? {}, 1);
	// Protobuf leaves out zero values: an offer without a final price costs 0 (a 100% discount).
	const final = best ? num(best, 5) : null;
	return {
		appid: num(it, 9),
		name: text(it, 6),
		free: bool(it, 13),
		comingSoon: bool(it, 34) || (release ? bool(release, 4) : false),
		price: final,
		original: best ? (best[6] ? num(best, 6) : final) : null,
		discount: best ? num(best, 10) : 0,
		tags: subs(it, 25).map((t) => [num(t, 1), num(t, 2)] as Tag),
		reviews: summary ? num(summary, 1) : 0,
		positive: summary ? num(summary, 2) : 0,
	};
}

/** Names, prices, release state, tags and reviews. */
export async function getStoreItems(session: Session, appids: number[], tick: Tick): Promise<StoreItem[]> {
	const out: StoreItem[] = [];
	for (const batch of chunks(appids, STORE_BATCH)) {
		// CStoreBrowse_GetItems_Request { ids = 1 { appid = 1 }, context = 2 { language = 1, country_code = 3 },
		//   data_request = 3 { include_release = 2, include_tag_count = 8, include_reviews = 9 } }
		const r = await callService('StoreBrowse/GetItems', [
			...batch.flatMap((appid) => message(1, uint(1, appid))),
			...message(2, [...string(1, session.language), ...string(3, session.country)]),
			...message(3, [...uint(2, true), ...uint(8, TAG_COUNT), ...uint(9, true)]),
		]);
		for (const it of subs(r, 1)) {
			const item = readItem(it);
			if (item.appid) out.push(item);
		}
		tick();
	}
	return out;
}

export interface Achievements {
	unlocked: number;
	total: number;
}

export const ACHIEVEMENT_BATCH = 100;

/**
 * Achievement progress of the given games, read by the Steam client (the store
 * does not offer it). Empty when the client cannot answer: the ranking then
 * goes without the completion bonus.
 */
export async function getAchievements(session: Session, appids: number[], tick: Tick): Promise<Record<number, Achievements>> {
	const out: Record<number, Achievements> = {};
	for (const batch of chunks(appids, ACHIEVEMENT_BATCH)) {
		try {
			const raw: unknown = await frontend.getAchievements(session.steamid, session.language, JSON.stringify(batch));
			// The client's reply may come wrapped as { type: 'string', value: '<json>' }.
			const json = typeof raw === 'string' ? raw : (raw as { value?: unknown } | null)?.value;
			const reply = (typeof json === 'string' ? JSON.parse(json) : json) as { appid: number; unlocked: number; total: number }[] | null;
			for (const a of reply ?? []) out[a.appid] = { unlocked: a.unlocked, total: a.total };
		} catch (e) {
			console.warn('[Wishlist Sommelier] achievements unavailable', e);
			tick();
			break;
		}
		tick();
	}
	return out;
}
