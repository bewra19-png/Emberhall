# Emberhall

A Commander deck builder with a table for playing against AI opponents, or with friends, in the browser, plus solo practice and a record of your games.

Friends' games connect browser to browser through [PeerJS](https://peerjs.com). The host's browser runs the game.

The rules and the AI come from [Forge](https://github.com/Card-Forge/forge) (GPL-3.0), compiled to
WebAssembly by [`@manabrew/forge-wasm`](https://www.npmjs.com/package/@manabrew/forge-wasm) (AGPL-3.0-or-later).

## Running it

    npm install
    npm run dev

`npm run build` writes the site to `dist/`. The server must send `Cross-Origin-Opener-Policy: same-origin`
and `Cross-Origin-Embedder-Policy: require-corp` (see `netlify.toml`).

## Licence and credits

Emberhall is free software under the GNU AGPL, version 3 or later.

Emberhall is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by
Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
Card data and images come from [Scryfall](https://scryfall.com).

Official Commander precon lists come from [taw/magic-preconstructed-decks-data](https://github.com/taw/magic-preconstructed-decks-data)
and are stored in `forge/data/precons.json`. New releases have to be added to that file.

## Cards newer than the engine

`forge/data/extra-cards.json` holds card, token and set scripts taken from
[Forge](https://github.com/Card-Forge/forge) (GPL-3.0), for cards the packaged engine does not have yet.
To refresh it, check out Forge and run `node tools/build-extra-cards.mjs <forge>/forge-gui/res`.
Cards that crash the engine are listed in `tools/extra-cards-exclude.txt`.

## Deck rules and imports

- `forge/rules.js` holds the Commander deck building rules. A game does not start with a deck that breaks them; `forge/legal.js` offers the fix.
- Archidekt links are read through the redirect in `netlify.toml` (`/api/archidekt/:id`). Moxfield does not allow other sites to read decks, so its lists are pasted.
