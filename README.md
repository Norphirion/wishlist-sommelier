# Wishlist Sommelier

A [Millennium](https://steambrew.app/) plugin that adds a **Worth It** sort to your Steam wishlist: the games you would enjoy most, at the best moment to buy them.
<img width="1226" height="846" alt="image" src="https://github.com/user-attachments/assets/2fd371af-d38d-473d-85e4-87fed5853041" />


## What it does

- **Worth It** appears in the wishlist's **Sort by** menu, next to Steam's own sorts.
- A bar above the list shows when the ranking was last updated, with a **Refresh** button and the progress of each analysis.
- A **slider** leans the ranking towards **deals** or towards **your tastes**.
- Each game shows **"because you enjoyed X, Y"**: the games you played that make Steam think you would like it.
- Worth It stays selected when you come back to your wishlist. Steam's search keeps working on top of it.
- English, or French when Steam is in French.

## How the ranking works

Each game gets two scores, mixed half and half by default (that is what the slider changes):

- **Taste.** Steam's own recommendation engine scores each wishlisted game against the games you played. The plugin then weighs each of your played games by how recently you played it (its weight halves every three years) and how far you got in its achievements (up to +50% at 100%).
- **Deal.** How close the current price is to the game's historical low on Steam, the current discount, and the final price.

Free games are ranked on taste alone. Games you cannot buy yet go at the end, by taste.

## Your data

- Everything the ranking needs is cached **locally**, in the Steam store page's storage, and never leaves your PC.
- The plugin reads your wishlist, playtime, achievements and prices from Steam with the store's own session, like the store pages do.
- Historical lows come from [Augmented Steam](https://augmentedsteam.com/) (data from [IsThereAnyDeal](https://isthereanydeal.com/)). Only game IDs are sent, in batches, and each game is asked for once: after that, its low is kept up to date from Steam's own price. The plugin respects Augmented Steam's rate limit and simply ranks without historical lows while it is blocked.
- **Refresh**: the taste analysis refreshes on its own when it is more than a week old, prices when they are more than six hours old. The Refresh button redoes everything at once. The first analysis can take up to a minute; later ones take about a second.

## Installing

Requires a Millennium version that installs `.star` plugins (tested with 3.7.0-beta.2 on Windows 11).

1. Download `wishlist-sommelier.star` from the [latest release](https://github.com/Norphirion/wishlist-sommelier/releases/latest).
2. Drop it into Millennium's plugin list, or copy it into `Steam\millennium\plugins\`.
3. In Millennium > Plugins, turn **Wishlist Sommelier** on, then click **Save changes** at the top of the tab and accept the reload.
4. Open your wishlist and choose **Worth It** in the **Sort by** menu.

## Known limitations

- Some games show no "because you enjoyed" line: Steam's engine found no close match among the games you played, and ranks them on popularity alone.
- The list is reordered by a small script added to the store page. A future change to the store's security could block it.
- Steam's store layout changes from time to time and may break the plugin until it is updated.

## Building

```bash
npm install
npm run build
```

The plugin is packed by [starlight](https://www.npmjs.com/package/@steambrew/starlight) into `dist/wishlist-sommelier.star`. `npm run dev` rebuilds on each change and restarts the plugin in Steam, with the backend logs in the terminal.

## Credits

Historical prices by [IsThereAnyDeal](https://isthereanydeal.com/), through [Augmented Steam](https://augmentedsteam.com/). Recommendations by Steam.

## License

MIT
