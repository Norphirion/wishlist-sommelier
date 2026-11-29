# Wishlist Sommelier

A [Millennium](https://steambrew.app/) plugin that adds a **Worth It** sort to your Steam wishlist: the games you would enjoy most, at the best moment to buy them.

> **Work in progress.** Nothing usable yet.

## The idea

Worth It ranks your wishlist on two things:

- **How much you would enjoy the game.** Steam's own recommendation engine scores each game against what you have played, then the plugin weighs your played games by how recently you played them and how far you got in their achievements.
- **How good a deal it is right now.** Current discount, final price, and how close the price is to its historical low on Steam.

Each game shows which of your games it reminds Steam of.

## Data sources

- Steam: your wishlist, prices, playtime, achievements and recommendations, read with the store's own session.
- [Augmented Steam](https://augmentedsteam.com/) (data from [IsThereAnyDeal](https://isthereanydeal.com/)): historical low prices, requested in batches and cached to stay well within its rate limit.

## Building

```bash
npm install
npm run build
```

The plugin is packed by [starlight](https://www.npmjs.com/package/@steambrew/starlight) into `dist/wishlist-sommelier.star`. Drop that file into Millennium's plugin list, enable it, and click **Save changes**.

## License

MIT
