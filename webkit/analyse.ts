/**
 * Runs the analysis: decides what is stale, fetches it, caches it, ranks.
 */

import { CacheData, LOWEST_FULL_REFRESH_MS, PRICES_TTL_MS, TASTE_TTL_MS, loadCache, saveCache } from './cache';
import { Ranked, Taste, rank, tasteOf } from './score';
import {
	ACHIEVEMENT_BATCH, RECOMMENDATION_BATCH, STORE_BATCH, Session, StoreItem, batchCount,
	getAchievements, getLastPlayed, getRecommendations, getStoreItems, getWishlist,
} from './steam';

export type Step = 'wishlist' | 'taste' | 'played' | 'achievements' | 'names' | 'prices' | 'lowest' | 'done';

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
	const tasteStale = opts.force || now - cache.taste.updatedAt > TASTE_TTL_MS;
	const pricesStale = opts.force || now - cache.prices.updatedAt > PRICES_TTL_MS;

	let done = 0;
	let total = 1;
	let step: Step = 'wishlist';
	const tick = () => { done++; onProgress({ step, done, total }); };
	const enter = (s: Step) => { step = s; onProgress({ step, done, total }); };

	enter('wishlist');
	const wishlist = await getWishlist(session);
	tick();

	// Estimated plan; refined once the played games are known.
	const missingTaste = wishlist.filter((id) => !cache.taste.games[id]);
	const tasteIds = tasteStale ? wishlist : missingTaste;
	const missingPrices = wishlist.filter((id) => !cache.prices.games[id]);
	const priceIds = pricesStale ? wishlist : missingPrices;
	total += tasteIds.length ? batchCount(tasteIds.length, RECOMMENDATION_BATCH) + 1 + 3 + 1 : 0;
	total += batchCount(priceIds.length, STORE_BATCH) + 1;

	// Taste: Steam's engine, last played times, achievements of the played games.
	if (tasteIds.length) {
		enter('taste');
		const recs = await getRecommendations(session, tasteIds, tick);
		enter('played');
		const lastPlayed = await getLastPlayed(session);
		tick();
		const sources = [...new Set(recs.flatMap((r) => r.matches.map((m) => m.sourceApp)))];
		total += batchCount(sources.length, ACHIEVEMENT_BATCH) - 3;
		enter('achievements');
		const achievements = await getAchievements(session, sources, tick);
		const fresh: Record<number, Taste> = {};
		for (const r of recs) fresh[r.appid] = tasteOf(r, lastPlayed, achievements, now / 1000);
		// Games Steam's engine does not score (hardware) are remembered as such,
		// so they are not asked for again on every run.
		for (const id of tasteIds) fresh[id] ??= { score: 0, reasons: [], unscored: true };
		cache.taste.games = tasteStale ? fresh : { ...cache.taste.games, ...fresh };
		if (tasteStale) cache.taste.updatedAt = now;

		// Names of the played games used as reasons.
		const reasonIds = [...new Set(Object.values(fresh).flatMap((t) => t.reasons))].filter((id) => !cache.taste.names[id]);
		total += batchCount(reasonIds.length, STORE_BATCH) - 1;
		enter('names');
		for (const it of await getStoreItems(session, reasonIds, tick)) cache.taste.names[it.appid] = it.name;
	}

	// Prices.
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
		// Millennium decodes a JSON string returned by Lua on its own; accept both forms.
		const raw: unknown = await backend.getLowestPrices(JSON.stringify(toFetch), session.country);
		const reply: LowestReply = typeof raw === 'string' ? JSON.parse(raw) : (raw as LowestReply);
		reply.lowest ??= {};
		const fetched = toFetch.slice(0, reply.done);
		for (const id of fetched) cache.lowest.games[id] = reply.lowest[String(id)] ?? null;
		if (reply.retryAfter) cache.lowestBlockedUntil = now + reply.retryAfter * 1000;
		if (reply.error) error = `Augmented Steam: ${reply.error}`;
		if (fullRefresh && reply.done === toFetch.length) cache.lowest.fullRefreshAt = now;
	}
	for (const id of buyable) {
		const price = cache.prices.games[id].price!;
		const low = cache.lowest.games[id];
		if (low != null && price < low) cache.lowest.games[id] = price;
	}
	tick();

	saveCache(session.steamid, cache);
	enter('done');

	const lowest: Record<number, number> = {};
	for (const [id, v] of Object.entries(cache.lowest.games)) if (v != null) lowest[Number(id)] = v;

	return {
		ranked: rank(wishlist, cache.prices.games, cache.taste.games, lowest, opts.dealShare),
		inputs: { wishlist, items: cache.prices.games, tastes: cache.taste.games, lowest },
		names: cache.taste.names,
		tasteUpdatedAt: cache.taste.updatedAt,
		pricesUpdatedAt: cache.prices.updatedAt,
		lowestBlockedUntil: cache.lowestBlockedUntil,
		lowestMissing: buyable.filter((id) => !(id in cache.lowest.games)).length,
		error,
	};
}
