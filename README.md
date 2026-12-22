# Kammelhom · كمّلهم

Saudi Baloot for four players in real time, in the browser and as a Discord Activity. The server runs
the whole game, so the source can be public without helping anyone cheat.

[بالعربي](#بالعربي) · [Security](SECURITY.md) · [Credits](CREDITS.md)

## Features

- Full Baloot rules: Sun, Hokm, Ashkal, doubling up to Qahwa, projects, Sawa, Kaboot and Kasho
- **Qayd mode:** illegal cards are allowed, and it is up to the other team to catch them
- Bots, private tables, spectators, chat and reconnecting to your seat
- Arabic and English text (the voices are Arabic), on phones and desktops

## How it works

```mermaid
flowchart LR
  A[React client] -- "asks to play a card" --> B[Message checks and limits]
  B --> C[Room manager]
  C --> D[Baloot engine]
  D --> E[One view per player]
  E -- "only the cards you may see" --> A
```

| Folder | What it does |
|---|---|
| `packages/engine` | Baloot rules and bots in plain TypeScript, with no network or UI |
| `server` | Express + Socket.IO: sessions, rooms, turn clock, fair shuffling |
| `client` | React + Vite + Tailwind: table, animations, sound |
| `tools` | Scripts that make the art and sounds |

Some decisions worth reading: [per-player views](packages/engine/src/match.ts) (`createClientView`),
[the provable shuffle](server/src/fair/shuffle.ts) and [message checks](server/src/net/listen.ts).

How the bigger parts are designed: [hosting on AWS, where a match survives a crash or a release](docs/architecture/aws.md)
and [accounts, matchmaking and ranked play](docs/architecture/accounts-and-ranked.md). Both are in use; each document says
which of its parts are not built yet.

## Run it

You need Node.js 22.

```bash
npm install
npm run dev      # http://localhost:5173
```

| Command | |
|---|---|
| `npm run ci` | Asset check, types, tests and build. GitHub Actions runs these and more |
| `npm test` | Tests only |
| `npm run test:kill` | Kill a server in the middle of a match (needs Valkey, see `.env.example`) |
| `npm run voices` | Record your own voice calls (none are included) |
| `npm run sounds` | Sound lab: hear every game moment |
| `npm run verify:shuffle` | Check the deals of a finished match |

For Discord, copy `.env.example` to `.env`, add your application's ID and secret, enable Activities in
the [Developer Portal](https://discord.com/developers/applications) and map `/` to your server.

## بالعربي

كمّلهم لعبة بلوت سعودية لأربعة لاعبين، تشتغل على المتصفح وداخل ديسكورد. فيها الصن والحكم والأشكل
والدبل إلى القهوة، والمشاريع والسوا والكبوت والكاشو، ونظام القيد.

السيرفر هو اللي يوزّع ويحكم، وما يرسل لك إلا الورق اللي يحق لك تشوفه، فالكود مفتوح بدون ما يساعد
أحد على الغش. وبعد كل صكة تقدر تتأكد بنفسك إن التوزيع كان عادل.

للتشغيل: ثبّت Node.js 22 ثم `npm install` و `npm run dev`، وافتح `http://localhost:5173`.
