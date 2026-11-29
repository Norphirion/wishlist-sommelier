/**
 * Reading Steam data from the store page.
 *
 * Every call uses the store's own short-lived web API token, the same one the
 * store pages use. The token is a JWT whose `sub` claim is the user's SteamID.
 */

const API = 'https://api.steampowered.com';

export interface Session {
	token: string;
	steamid: string;
	country: string;
	language: string;
}

/** Reads the store's web API token, the SteamID it belongs to, country and language. */
export async function getSession(): Promise<Session> {
	const res = await fetch('/pointssummary/ajaxgetasyncconfig', { credentials: 'include' });
	const json = await res.json();
	const token: string | undefined = json?.data?.webapi_token;
	if (!token) throw new Error('No web API token: is the user signed in?');
	const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
	const country = decodeURIComponent(readCookie('steamCountry') ?? '').split('|')[0] || 'US';
	const language = readCookie('Steam_Language') ?? 'english';
	return { token, steamid: String(payload.sub), country, language };
}

function readCookie(name: string): string | undefined {
	return document.cookie
		.split(';')
		.map((c) => c.trim())
		.find((c) => c.startsWith(name + '='))
		?.slice(name.length + 1);
}

/** GET with the input encoded as `input_json`. Some services only accept GET. */
async function apiGet<T>(session: Session, path: string, input: unknown): Promise<T> {
	const url = `${API}/${path}/v1/?access_token=${encodeURIComponent(session.token)}&input_json=${encodeURIComponent(JSON.stringify(input))}`;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
	return (await res.json()).response as T;
}

/** POST with the input encoded as `input_json`. Some services only accept POST. */
async function apiPost<T>(session: Session, path: string, input: unknown): Promise<T> {
	const url = `${API}/${path}/v1/?access_token=${encodeURIComponent(session.token)}`;
	const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ input_json: JSON.stringify(input) }) });
	if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
	return (await res.json()).response as T;
}

function chunks<T>(items: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

/** Called after each request, so the UI can show progress. */
export type Tick = () => void;

export async function getWishlist(session: Session): Promise<number[]> {
	const r = await apiGet<{ items?: { appid: number }[] }>(session, 'IWishlistService/GetWishlist', { steamid: session.steamid });
	return (r.items ?? []).map((i) => i.appid);
}

export interface Match {
	sourceApp: number;
	weight: number;
}

export interface Recommendation {
	appid: number;
	weight: number;
	popularity: number;
	matches: Match[];
}

export const RECOMMENDATION_BATCH = 100;

/** Steam's recommendation engine, with its reasons. GET only, 100 games per call. */
export async function getRecommendations(session: Session, appids: number[], tick: Tick): Promise<Recommendation[]> {
	const out: Recommendation[] = [];
	for (const batch of chunks(appids, RECOMMENDATION_BATCH)) {
		const r = await apiGet<{ items?: any[] }>(session, 'IStoreAppSimilarityService/PrioritizeAppsForUser', {
			steamid: session.steamid,
			country_code: session.country,
			ids: batch.map((appid) => ({ appid })),
			debug: true,
			include_owned_games: false,
		});
		for (const it of r.items ?? []) {
			out.push({
				appid: it.id?.appid,
				weight: it.weight ?? 0,
				popularity: it.debug_popularity?.popularity_factor ?? 1,
				matches: (it.debug_matches ?? []).map((m: any) => ({ sourceApp: m.source_app, weight: m.weight ?? 0 })),
			});
		}
		tick();
	}
	return out;
}

export interface StoreItem {
	appid: number;
	name: string;
	free: boolean;
	comingSoon: boolean;
	/** Prices in cents of the user's currency; null when the game cannot be bought. */
	price: number | null;
	original: number | null;
	discount: number;
}

export const STORE_BATCH = 200;

/** Names, prices and release state. */
export async function getStoreItems(session: Session, appids: number[], tick: Tick): Promise<StoreItem[]> {
	const out: StoreItem[] = [];
	for (const batch of chunks(appids, STORE_BATCH)) {
		const r = await apiGet<{ store_items?: any[] }>(session, 'IStoreBrowseService/GetItems', {
			ids: batch.map((appid) => ({ appid })),
			context: { language: session.language, country_code: session.country },
			data_request: { include_release: true },
		});
		for (const it of r.store_items ?? []) {
			const best = it.best_purchase_option;
			out.push({
				appid: it.appid,
				name: it.name ?? '',
				free: !!it.is_free,
				comingSoon: !!it.release?.is_coming_soon,
				price: best ? Number(best.final_price_in_cents) : null,
				original: best ? Number(best.original_price_in_cents ?? best.final_price_in_cents) : null,
				discount: best?.discount_pct ?? 0,
			});
		}
		tick();
	}
	return out;
}

/** Unix time each owned game was last played. */
export async function getLastPlayed(session: Session): Promise<Record<number, number>> {
	const r = await apiGet<{ games?: { appid: number; rtime_last_played?: number }[] }>(session, 'IPlayerService/GetOwnedGames', {
		steamid: session.steamid,
		include_played_free_games: true,
	});
	return Object.fromEntries((r.games ?? []).map((g) => [g.appid, g.rtime_last_played ?? 0]));
}

export interface Achievements {
	unlocked: number;
	total: number;
}

export const ACHIEVEMENT_BATCH = 100;

/** Achievement progress of the given games. POST only, 100 games per call. */
export async function getAchievements(session: Session, appids: number[], tick: Tick): Promise<Record<number, Achievements>> {
	const out: Record<number, Achievements> = {};
	for (const batch of chunks(appids, ACHIEVEMENT_BATCH)) {
		const r = await apiPost<{ achievement_progress?: any[] }>(session, 'IPlayerService/GetAchievementsProgress', {
			steamid: session.steamid,
			language: session.language,
			appids: batch,
		});
		for (const a of r.achievement_progress ?? []) out[a.appid] = { unlocked: a.unlocked ?? 0, total: a.total ?? 0 };
		tick();
	}
	return out;
}

export function batchCount(items: number, size: number): number {
	return Math.ceil(items / size);
}
