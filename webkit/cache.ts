/**
 * Persistent cache, in the store page's localStorage (a .star plugin has no
 * folder of its own). One entry per Steam account.
 *
 * Two rhythms: what the player played changes slowly, prices change fast.
 * Historical lows are fetched once per game, then kept up to date locally
 * from Steam's current price.
 */

import type { PlayedGame } from './score';
import type { StoreItem } from './steam';

const KEY_PREFIX = 'wishlist-sommelier:v2:';
/** Version 0.1 (Steam's own recommendation engine); only its historical lows are kept. */
const OLD_KEY_PREFIX = 'wishlist-sommelier:v1:';

export const TASTE_TTL_MS = 7 * 24 * 3600 * 1000;
export const PRICES_TTL_MS = 6 * 3600 * 1000;
export const LOWEST_FULL_REFRESH_MS = 30 * 24 * 3600 * 1000;

export interface CacheData {
	/** The played games, with their tags and achievements. */
	profile: { updatedAt: number; played: PlayedGame[] };
	prices: { updatedAt: number; games: Record<number, StoreItem> };
	lowest: { fullRefreshAt: number; games: Record<number, number | null> };
	/** Augmented Steam asked us to wait until this time (ms). */
	lowestBlockedUntil: number;
}

export function emptyCache(): CacheData {
	return {
		profile: { updatedAt: 0, played: [] },
		prices: { updatedAt: 0, games: {} },
		lowest: { fullRefreshAt: 0, games: {} },
		lowestBlockedUntil: 0,
	};
}

export function loadCache(steamid: string): CacheData {
	try {
		const raw = localStorage.getItem(KEY_PREFIX + steamid);
		if (raw) return { ...emptyCache(), ...JSON.parse(raw) };
		// Historical lows are slow to get (Augmented Steam's rate limit): carry them over.
		const old = localStorage.getItem(OLD_KEY_PREFIX + steamid);
		const fresh = emptyCache();
		if (old) {
			const parsed = JSON.parse(old);
			if (parsed.lowest) fresh.lowest = parsed.lowest;
			fresh.lowestBlockedUntil = parsed.lowestBlockedUntil ?? 0;
		}
		return fresh;
	} catch {
		return emptyCache();
	}
}

export function saveCache(steamid: string, data: CacheData): void {
	try {
		localStorage.setItem(KEY_PREFIX + steamid, JSON.stringify(data));
		// Its historical lows are carried over by now.
		localStorage.removeItem(OLD_KEY_PREFIX + steamid);
	} catch (e) {
		// Storage full: rank this time anyway, everything is fetched again next time.
		console.warn('[Wishlist Sommelier] could not save the cache', e);
	}
}
