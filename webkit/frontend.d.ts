/** Functions of frontend/index.tsx marked `@ffi`; Starlight routes `frontend.<name>()` to the Steam client. */
declare const frontend: {
	getAchievements(steamid: string, language: string, appidsJson: string): Promise<unknown>;
};
