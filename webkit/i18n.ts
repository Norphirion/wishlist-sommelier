/** Interface texts: French when Steam is in French, English otherwise. */

import type { Step } from './analyse';

const en = {
	option: 'Worth It',
	analysing: 'The sommelier is tasting your wishlist…',
	steps: {
		wishlist: 'reading your wishlist',
		played: 'checking what you played',
		taste: 'analysing your tastes',
		achievements: 'checking your achievements',
		prices: 'checking prices',
		lowest: 'checking historical lows',
		done: 'done',
	} as Record<Step, string>,
	ready: 'Ranked by your tastes and the price',
	updated: (ago: string, count: number) => `Updated ${ago} · ${count} games rated`,
	refresh: 'Refresh',
	deals: 'Deals',
	tastes: 'My tastes',
	sliderHint: 'Lean the ranking towards deals or towards your tastes',
	lowestBlocked: (time: string) => `Historical lows unavailable until ${time}, ranked without them`,
	failed: 'The analysis failed. Try Refresh in a moment.',
	signIn: 'Sign in to the Steam store (top right of the store) to use Worth It, then click Refresh.',
	forYou: 'For you',
	because: 'because you enjoyed',
	ago: (ms: number) => {
		const m = Math.round(ms / 60000);
		if (m < 1) return 'just now';
		if (m < 60) return `${m} min ago`;
		const h = Math.round(m / 60);
		if (h < 24) return `${h} h ago`;
		const d = Math.round(h / 24);
		return `${d} day${d > 1 ? 's' : ''} ago`;
	},
};

const fr: typeof en = {
	option: 'Worth It',
	analysing: 'Le sommelier goûte votre wishlist…',
	steps: {
		wishlist: 'lecture de votre wishlist',
		played: 'vos jeux joués',
		taste: 'analyse de vos goûts',
		achievements: 'vos succès',
		prices: 'vérification des prix',
		lowest: 'prix les plus bas',
		done: 'terminé',
	},
	ready: 'Classé selon vos goûts et les prix',
	updated: (ago, count) => `Mis à jour ${ago} · ${count} jeux notés`,
	refresh: 'Actualiser',
	deals: 'Bonnes affaires',
	tastes: 'Mes goûts',
	sliderHint: 'Orienter le classement vers les bonnes affaires ou vers vos goûts',
	lowestBlocked: (time) => `Prix historiques indisponibles jusqu'à ${time}, classement sans ce critère`,
	failed: "L'analyse a échoué. Réessayez Actualiser dans un moment.",
	signIn: "Connectez-vous au magasin Steam (en haut à droite du magasin) pour utiliser Worth It, puis cliquez sur Actualiser.",
	forYou: 'Pour vous',
	because: 'parce que vous avez aimé',
	ago: (ms) => {
		const m = Math.round(ms / 60000);
		if (m < 1) return "à l'instant";
		if (m < 60) return `il y a ${m} min`;
		const h = Math.round(m / 60);
		if (h < 24) return `il y a ${h} h`;
		const d = Math.round(h / 24);
		return `il y a ${d} jour${d > 1 ? 's' : ''}`;
	},
};

export type Texts = typeof en;

export function textsFor(steamLanguage: string): Texts {
	return steamLanguage === 'french' ? fr : en;
}
