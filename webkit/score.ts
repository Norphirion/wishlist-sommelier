/**
 * The Worth It formula. Pure functions, no network.
 *
 * Taste: how close a game's store tags are to the tags of the games the player
 * played. Each played game weighs log(1 + hours played), less the longer ago it
 * was last played (half-life of three years) and more the further its
 * achievements got (up to +50% at 100%, ignored under ten achievements). Tags
 * shared by most games (Singleplayer, Indie) count less than rare ones. A
 * wishlist game's taste sums its ten closest played games, then leans a little
 * on how many players reviewed it and how well.
 *
 * Deal: closeness to the historical low (0.30), discount (0.20) and final price
 * (0.15), on a 0 to 1 scale, the weights shared among the criteria available.
 *
 * Worth It: half deal, half taste (taste as a rank, 0 to 1). Free games are
 * ranked on taste alone. Games that cannot be bought yet go last, by taste.
 */

import type { Achievements, StoreItem, Tag } from './steam';

export const HALF_LIFE_YEARS = 3;
export const COMPLETION_BONUS = 0.5;
export const MIN_ACHIEVEMENTS = 10;
export const DEAL_SHARE = 0.5;
/** Played games under this many minutes say nothing about taste. */
export const MIN_MINUTES = 60;
const NEIGHBOURS = 10;
/** Similarity (0 to 1) a played game needs to be named as a reason. */
const REASON_SIMILARITY = 0.6;
const POPULARITY_EXPONENT = 0.5;
const MIN_REVIEWS = 50;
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

export interface PlayedGame {
	appid: number;
	name: string;
	minutes: number;
	lastPlayed: number;
	tags: Tag[];
	achievements?: Achievements;
}

export interface Taste {
	/** Raw taste score (only compared with other games' scores). */
	score: number;
	/** The two played games that weigh most, by app id. */
	reasons: number[];
	/** No tags to compare (hardware, unknown app). */
	unscored?: boolean;
}

type Vector = Map<number, number>;

const norm = (v: Vector) => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0)) || 1;

function cosine(a: Vector, b: Vector): number {
	let s = 0;
	for (const [t, w] of a) {
		const x = b.get(t);
		if (x) s += w * x;
	}
	return s / norm(a) / norm(b);
}

/**
 * Taste of each wishlist game, from its tags and the played games' tags.
 * `now` in Unix seconds.
 */
export function tastesOf(wishlist: number[], items: Record<number, StoreItem>, played: PlayedGame[], now: number): Record<number, Taste> {
	// Rarity of each tag over every game known here.
	const tagLists = [...played.map((p) => p.tags), ...wishlist.map((id) => items[id]?.tags ?? [])].filter((t) => t.length);
	const df = new Map<number, number>();
	for (const tags of tagLists) for (const [t] of tags) df.set(t, (df.get(t) ?? 0) + 1);
	const vector = (tags: Tag[]): Vector => {
		const max = Math.max(1, ...tags.map((t) => t[1]));
		return new Map(tags.map(([t, w]) => [t, (w / max) * Math.log((tagLists.length + 1) / ((df.get(t) ?? 0) + 1))]));
	};

	const sources = played
		.filter((p) => p.minutes >= MIN_MINUTES && p.tags.length)
		.map((p) => ({
			appid: p.appid,
			v: vector(p.tags),
			w: Math.log1p(p.minutes / 60) * recencyFactor(p.lastPlayed, now) * completionFactor(p.achievements),
		}));

	const out: Record<number, Taste> = {};
	for (const appid of wishlist) {
		const item = items[appid];
		if (!item?.tags.length) { out[appid] = { score: 0, reasons: [], unscored: true }; continue; }
		// Nothing played yet: every game tastes the same, the deal decides.
		if (!sources.length) { out[appid] = { score: 0, reasons: [] }; continue; }
		const v = vector(item.tags);
		const sims = sources.filter((s) => s.appid !== appid).map((s) => ({ appid: s.appid, sim: cosine(v, s.v), w: s.w }));
		const closest = [...sims].sort((a, b) => b.sim - a.sim).slice(0, NEIGHBOURS);
		let score = closest.reduce((s, x) => s + x.sim * x.sim * x.w, 0);
		score *= Math.pow(Math.log10(item.reviews + 10), POPULARITY_EXPONENT);
		if (item.reviews >= MIN_REVIEWS) score *= 0.75 + 0.5 * (item.positive / 100);
		const reasons = sims
			.filter((x) => x.sim >= REASON_SIMILARITY)
			.sort((a, b) => b.sim * b.w - a.sim * a.w)
			.slice(0, 2)
			.map((x) => x.appid);
		out[appid] = { score, reasons };
	}
	return out;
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
	// A historical low of 0 is a giveaway, not a price to wait for.
	if (lowestCents != null && lowestCents > 0 && price > 0) parts.lowest = clamp(lowestCents / price);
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
		// No taste score: no store tags (hardware such as the Steam Deck).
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
