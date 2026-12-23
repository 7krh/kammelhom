# Contributing

Thanks for helping. Issues and pull requests are welcome in Arabic or English.

**Do you draw, or want your voice in the game?** You need no code: see [art, sounds and voices](docs/art-and-voices.md).

## Before you start

- **Small fix?** Just send a pull request.
- **Something bigger, or a change to the rules of the game?** Open an issue first. People play Baloot in different ways, so
  rule changes are agreed on before anyone writes code.
- **Found a way to cheat or a security problem?** Report it privately, as [SECURITY.md](SECURITY.md) explains.

## Set up

You need Node.js 22.

```bash
npm install
npm run dev
```

Open http://localhost:5173 and press "Against bots" to be at a table right away.

| Command | |
|---|---|
| `npm run ci` | Everything a pull request must pass: files, types, tests and build |
| `npm test` | Tests only |
| `npm run sounds` | Hear every sound of the game |
| `npm run voices` | Record your own voice calls. The ones on the website are not in this repository |

Discord, Google and email sign-in are off until you add your own keys. Copy `.env.example` to `.env`; it explains each one.

## Where to change what

| You want to change | Look in |
|---|---|
| Rules, scoring, bots | `packages/engine/src` |
| Tables, accounts, matchmaking | `server/src` |
| Screens, animation, sound | `client/src` |
| English text | `client/src/i18n/en.ts`. Arabic is written in the components |

## What we look for

- **One change per pull request**, as small as it can be.
- **The server decides.** The game only asks. Never trust what a player sends, and never send a card they may not see.
- **A test** for changes to rules, scoring or what players receive.
- **Both languages** for new text, and a look at a phone (390×844) and a computer (1280×800) for new screens.
- **Only your own work,** or work whose license allows it, listed in [CREDITS.md](CREDITS.md). Nothing from other Baloot apps.

## Tell players about it

If players will notice your change, add it to the first note in `server/src/discord/updates.ts`. If that note is already
released, put a new one above it, with a new `id`, a title and 3 to 6 short points in Arabic (each starts with an emoji) and English. After the release
the game posts it once in the updates channel on Discord. Editing a note that was posted changes nothing there.

## After you send it

The checks run by themselves, and a maintainer reviews it. Once merged, it goes to a private test site first and then to
players with the next release.

By contributing you agree that your work is published under the project's [license](LICENSE).
