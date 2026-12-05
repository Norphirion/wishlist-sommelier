/**
 * Runs the analysis: decides what is stale, fetches it, caches it, ranks.
 */

import { CacheData, LOWEST_FULL_REFRESH_MS, PRICES_TTL_MS, TASTE_TTL_MS, loadCache, saveCache } from './cache';
import { MIN_MINUTES, PlayedGame, Ranked, Taste, rank, tastesOf } from './score';
import {
	ACHIEVEMENT_BATCH, STORE_BATCH, Session, StoreItem, batchCount,
	getAchievements, getOwnedGames, getStoreItems, getWishlist,
} from './steam';

export type Step = 'wishlist' | 'played' | 'taste' | 'achievements' | 'prices' | 'lowest' | 'done';

export interface Progress {
	step: Step;
	done: number;
	total: number;
}

export interface RankInputs {
	wishlist: number[];
	items: Record<number, StoreItem>;
	tastes: Record<number, Taste>;
	lowest: Record<number, number>;
}

export interface Analysis {
	ranked: Ranked[];
	/** What the ranking was made from, to re-rank instantly when the slider moves. */
	inputs: RankInputs;
	names: Record<number, string>;
	tasteUpdatedAt: number;
	pricesUpdatedAt: number;
	/** Set when Augmented Steam is rate limiting: ranking without historical lows for those games. */
	lowestBlockedUntil: number;
	lowestMissing: number;
	error?: string;
}

interface LowestReply {
	lowest: Record<string, number>;
	done: number;
	retryAfter?: number;
	error?: string;
}

export async function analyse(session: Session, opts: { force?: boolean; dealShare?: number }, onProgress: (p: Progress) => void): Promise<Analysis> {
	const now = Date.now();
	const cache: CacheData = loadCache(session.steamid);
	const profileStale = opts.force || now - cache.profile.updatedAt > TASTE_TTL_MS;
	const pricesStale = opts.force || now - cache.prices.updatedAt > PRICES_TTL_MS;

	let done = 0;
	let total = 1;
	let step: Step = 'wishlist';
	const tick = () => { done++; onProgress({ step, done, total }); };
	const enter = (s: Step) => { step = s; onProgress({ step, done, total }); };

	enter('wishlist');
	const wishlist = await getWishlist(session);
	tick();

	const priceIds = pricesStale ? wishlist : wishlist.filter((id) => !cache.prices.games[id]);
	total += batchCount(priceIds.length, STORE_BATCH) + 1;
	if (profileStale) total += 1;

	// What the player played: play time, tags, achievements.
	if (profileStale) {
		enter('played');
		const owned = (await getOwnedGames(session)).filter((g) => g.minutes >= MIN_MINUTES);
		tick();
		const ids = owned.map((g) => g.appid);
		total += batchCount(ids.length, STORE_BATCH) + batchCount(ids.length, ACHIEVEMENT_BATCH);
		enter('taste');
		const items = Object.fromEntries((await getStoreItems(session, ids, tick)).map((i) => [i.appid, i]));
		enter('achievements');
		const achievements = await getAchievements(session, ids, tick);
		done = Math.max(done, total - batchCount(priceIds.length, STORE_BATCH) - 1);
		cache.profile.played = owned.map((g): PlayedGame => ({
			appid: g.appid,
			name: items[g.appid]?.name ?? '',
			minutes: g.minutes,
			lastPlayed: g.lastPlayed,
			tags: items[g.appid]?.tags ?? [],
			achievements: achievements[g.appid],
		}));
		cache.profile.updatedAt = now;
	}

	// Prices, tags and reviews of the wishlist.
	if (priceIds.length) {
		enter('prices');
		const items = await getStoreItems(session, priceIds, tick);
		const fresh: Record<number, StoreItem> = Object.fromEntries(items.map((i) => [i.appid, i]));
		cache.prices.games = pricesStale ? fresh : { ...cache.prices.games, ...fresh };
		if (pricesStale) cache.prices.updatedAt = now;
	}

	// Historical lows: once per game, then kept current from Steam's price.
	enter('lowest');
	let error: string | undefined;
	const buyable = wishlist.filter((id) => { const p = cache.prices.games[id]; return p && !p.free && p.price != null; });
	const fullRefresh = now - cache.lowest.fullRefreshAt > LOWEST_FULL_REFRESH_MS;
	const toFetch = fullRefresh ? buyable : buyable.filter((id) => !(id in cache.lowest.games));
	if (toFetch.length && now >= cache.lowestBlockedUntil) {
		try {
			// Millennium decodes a JSON string returned by Lua on its own; accept both forms.
			const raw: unknown = await backend.getLowestPrices(JSON.stringify(toFetch), session.country);
			const reply: LowestReply = typeof raw === 'string' ? JSON.parse(raw) : (raw as LowestReply);
			reply.lowest ??= {};
			const fetched = toFetch.slice(0, reply.done);
			for (const id of fetched) cache.lowest.games[id] = reply.lowest[String(id)] ?? null;
			if (reply.retryAfter) cache.lowestBlockedUntil = now + reply.retryAfter * 1000;
			if (reply.error) error = `Augmented Steam: ${reply.error}`;
			if (fullRefresh && reply.done === toFetch.length) cache.lowest.fullRefreshAt = now;
		} catch (e) {
			// The ranking goes on without the historical lows it does not have yet.
			error = `Historical lows: ${e}`;
			console.warn('[Wishlist Sommelier] historical lows unavailable', e);
		}
	}
	for (const id of buyable) {
		const price = cache.prices.games[id].price!;
		const low = cache.lowest.games[id];
		if (low != null && price < low) cache.lowest.games[id] = price;
	}
	tick();

	saveCache(session.steamid, cache);
	enter('done');

	const tastes = tastesOf(wishlist, cache.prices.games, cache.profile.played, now / 1000);
	const names: Record<number, string> = {};
	for (const p of cache.profile.played) names[p.appid] = p.name;
	const lowest: Record<number, number> = {};
	for (const [id, v] of Object.entries(cache.lowest.games)) if (v != null) lowest[Number(id)] = v;

	return {
		ranked: rank(wishlist, cache.prices.games, tastes, lowest, opts.dealShare),
		inputs: { wishlist, items: cache.prices.games, tastes, lowest },
		names,
		tasteUpdatedAt: cache.profile.updatedAt,
		pricesUpdatedAt: cache.prices.updatedAt,
		lowestBlockedUntil: cache.lowestBlockedUntil,
		lowestMissing: buyable.filter((id) => !(id in cache.lowest.games)).length,
		error,
	};
}
