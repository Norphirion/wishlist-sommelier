/**
 * Wishlist Sommelier, Steam client side.
 *
 * The store pages cannot read achievement progress any more (the store's `/um/`
 * services refuse it), but the Steam client still can, through its own service
 * over its permanent connection. The wishlist page asks for it here.
 */

import { definePlugin, findModuleExport } from 'millennium';

let service: any = null;

function achievementService(): any {
	service ??= findModuleExport((e: any) => e && typeof e === 'object'
		&& typeof e.GetAchievementsProgress === 'function'
		&& typeof e.GetTopAchievementsForGames === 'function');
	return service;
}

/**
 * Achievement progress of the given games, as a JSON list of
 * `{ appid, unlocked, total }`. Null when the client cannot answer.
 * @ffi
 */
export async function getAchievements(steamid: string, language: string, appidsJson: string): Promise<string> {
	const svc = achievementService();
	const transport = (window as any).appAchievementProgressCache?.m_CMInterface?.GetServiceTransport?.();
	if (!svc || !transport) return 'null';
	const appids: number[] = JSON.parse(appidsJson);
	const resp = await svc.GetAchievementsProgress(transport, { steamid, language, appids });
	if (resp?.GetEResult?.() !== 1) return 'null';
	const list: any[] = resp.Body().toObject().achievement_progress ?? [];
	return JSON.stringify(list.map((a) => ({ appid: a.appid, unlocked: a.unlocked ?? 0, total: a.total ?? 0 })));
}

// No settings panel: a small icon only (React from the Steam client, no JSX build needed).
export default definePlugin(() => ({
	icon: (window as any).SP_REACT.createElement('span', null, '🍷'),
}));
