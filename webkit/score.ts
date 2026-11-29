/**
 * The Worth It formula. Pure functions, no network.
 *
 * Taste: Steam's recommendation weight, rebuilt from its reasons. Each played
 * game that explains a recommendation counts less the longer ago it was last
 * played (half-life of three years) and more the further its achievements got
 * (up to +50% at 100%, ignored under ten achievements).
 *
 * Deal: closeness to the historical low (0.30), discount (0.20) and final price
 * (0.15), on a 0 to 1 scale, the weights shared among the criteria available.
 *
 * Worth It: half deal, half taste (taste as a rank, 0 to 1). Free games are
 * ranked on taste alone. Games that cannot be bought yet go last, by taste.
 */

import type { Achievements, Recommendation, StoreItem } from './steam';

export const HALF_LIFE_YEARS = 3;
export const COMPLETION_BONUS = 0.5;
export const MIN_ACHIEVEMENTS = 10;
export const DEAL_SHARE = 0.5;
const DEAL_WEIGHTS = { lowest: 0.3, discount: 0.2, price: 0.15 };
const PRICE_REFERENCE_CENTS = 7000;
const YEAR_SECONDS = 365 * 86400;

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** Weight of a played game, from how long ago it was last played. */
export function recencyFactor(lastPlayed: number | undefined, now: number): number {
	if (!lastPlayed) return 1;
	return Math.pow(0.5, (now - lastPlayed) / YEAR_SECONDS / HALF_LIFE_YEARS);
}

/** Bonus of a played game, from its achievement completion. */
export function completionFactor(a: Achievements | undefined): number {
	if (!a || a.total < MIN_ACHIEVEMENTS) return 1;
	return 1 + COMPLETION_BONUS * (a.unlocked / a.total);
}

export interface Taste {
	/** Raw taste score (same unit as Steam's weights). */
	score: number;
	/** The two played games that weigh most, by app id. */
	reasons: number[];
	/** Steam's engine gave no score (hardware, unknown app). */
	unscored?: boolean;
}

export function tasteOf(rec: Recommendation, lastPlayed: Record<number, number>, achievements: Record<number, Achievements>, now: number): Taste {
	if (!rec.matches.length) return { score: rec.weight * 0.25, reasons: [] };
	const parts = rec.matches.map((m) => ({
		app: m.sourceApp,
		w: m.weight * recencyFactor(lastPlayed[m.sourceApp], now) * completionFactor(achievements[m.sourceApp]),
	}));
	const score = parts.reduce((s, p) => s + p.w, 0) * rec.popularity;
	const reasons = parts.sort((a, b) => b.w - a.w).slice(0, 2).map((p) => p.app);
	return { score, reasons };
}

export interface DealParts {
	lowest?: number;
	discount: number;
	price: number;
}

/** Deal score of a game that can be bought and is not free, with its parts. */
export function dealOf(item: StoreItem, lowestCents: number | undefined): { score: number; parts: DealParts } {
	const price = item.price ?? 0;
	const parts: DealParts = {
		discount: item.discount / 100,
		price: clamp(1 - Math.log1p(price / 100) / Math.log1p(PRICE_REFERENCE_CENTS / 100)),
	};
	if (lowestCents != null && price > 0) parts.lowest = clamp(lowestCents / price);
	let sum = 0, weights = 0;
	for (const [key, value] of Object.entries(parts) as [keyof DealParts, number][]) {
		sum += DEAL_WEIGHTS[key] * value;
		weights += DEAL_WEIGHTS[key];
	}
	return { score: sum / weights, parts };
}

export type Group = 'buyable' | 'free' | 'unavailable';

export interface Ranked {
	appid: number;
	group: Group;
	tasteRank: number;
	deal: number | null;
	parts: DealParts | null;
	worthIt: number;
	reasons: number[];
}

/**
 * Orders the wishlist. Games without a taste score (hardware, unknown) are
 * treated as the least liked.
 */
export function rank(
	appids: number[],
	items: Record<number, StoreItem>,
	tastes: Record<number, Taste>,
	lowest: Record<number, number>,
	dealShare: number = DEAL_SHARE,
): Ranked[] {
	const sorted = Object.values(tastes).filter((t) => !t.unscored).map((t) => t.score).sort((a, b) => a - b);
	const rankOf = (score: number | undefined) => {
		if (score == null || sorted.length < 2) return 0;
		let lo = 0, hi = sorted.length;
		while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < score) lo = mid + 1; else hi = mid; }
		return lo / (sorted.length - 1);
	};

	const out: Ranked[] = appids.map((appid) => {
		const item = items[appid];
		const taste = tastes[appid];
		const tasteRank = rankOf(taste?.score);
		const reasons = taste?.reasons ?? [];
		// No taste score: not a game Steam's engine knows (hardware such as the
		// Steam Deck), so it cannot be recommended.
		if (!item || !taste || taste.unscored || item.comingSoon || (!item.free && item.price == null)) {
			return { appid, group: 'unavailable', tasteRank, deal: null, parts: null, worthIt: tasteRank, reasons };
		}
		if (item.free || item.price === 0) {
			return { appid, group: 'free', tasteRank, deal: null, parts: null, worthIt: tasteRank, reasons };
		}
		const d = dealOf(item, lowest[appid]);
		return { appid, group: 'buyable', tasteRank, deal: d.score, parts: d.parts, worthIt: dealShare * d.score + (1 - dealShare) * tasteRank, reasons };
	});

	const groupOrder: Record<Group, number> = { buyable: 0, free: 0, unavailable: 1 };
	return out.sort((a, b) => groupOrder[a.group] - groupOrder[b.group] || b.worthIt - a.worthIt);
}
