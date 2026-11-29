/**
 * Persistent cache, in the store page's localStorage (a .star plugin has no
 * folder of its own). One entry per Steam account.
 *
 * Two rhythms: taste changes slowly and is expensive (Steam's engine), prices
 * change fast and are cheap. Historical lows are fetched once per game, then
 * kept up to date locally from Steam's current price.
 */

import type { StoreItem, Taste } from './types';

const KEY_PREFIX = 'wishlist-sommelier:v1:';

export const TASTE_TTL_MS = 7 * 24 * 3600 * 1000;
export const PRICES_TTL_MS = 6 * 3600 * 1000;
export const LOWEST_FULL_REFRESH_MS = 30 * 24 * 3600 * 1000;

export interface CacheData {
	taste: { updatedAt: number; games: Record<number, Taste>; names: Record<number, string> };
	prices: { updatedAt: number; games: Record<number, StoreItem> };
	lowest: { fullRefreshAt: number; games: Record<number, number | null> };
	/** Augmented Steam asked us to wait until this time (ms). */
	lowestBlockedUntil: number;
}

export function emptyCache(): CacheData {
	return {
		taste: { updatedAt: 0, games: {}, names: {} },
		prices: { updatedAt: 0, games: {} },
		lowest: { fullRefreshAt: 0, games: {} },
		lowestBlockedUntil: 0,
	};
}

export function loadCache(steamid: string): CacheData {
	try {
		const raw = localStorage.getItem(KEY_PREFIX + steamid);
		if (!raw) return emptyCache();
		return { ...emptyCache(), ...JSON.parse(raw) };
	} catch {
		return emptyCache();
	}
}

export function saveCache(steamid: string, data: CacheData): void {
	localStorage.setItem(KEY_PREFIX + steamid, JSON.stringify(data));
}
