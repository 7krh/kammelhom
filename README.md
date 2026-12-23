<div align="center">

<img src="docs/brand/logo.svg" alt="كمّلهم" width="190">

# Kammelhom · كمّلهم

**A free Baloot game for the browser and Discord, with no ads.**

### [▶ Play now](https://d274n3q1xv17wr.cloudfront.net) · [Add to Discord](https://discord.com/oauth2/authorize?client_id=1582105128461410447)

[العربية](README.ar.md) · English

<img src="docs/images/play-en.gif" alt="A Baloot match" width="720">

</div>

## What you can do

- **Quick play** finds players of your level, and bots take the seats that stay empty
- **Open a table** for friends with a code or a link, and fill empty seats with bots
- **Play the full game:** Sun, Hokm, Ashkal, projects, Sawa, Kaboot, and doubling up to Qahwa
- **Catch cheaters with Qayd:** an illegal card can be played, and it is up to you to notice
- **Come back** to your seat with the same cards if your connection drops
- **Play ranked** or run a league with your friends

It is in Arabic and English, and works on phones and computers.

<div align="center">
<img src="docs/images/menu-en.webp" alt="The menu" height="330"> <img src="docs/images/phone-en.gif" alt="On a phone" height="330">
</div>

## Can it be fair if the code is public?

Yes. The server deals the cards and checks every move, and it sends you only the cards you are allowed to see. It locks in
the shuffle before the match and reveals it afterwards, so anyone can [check the deals](SECURITY.md).

## Run it yourself

You need [Node.js 22](https://nodejs.org).

```bash
npm install
npm run dev
```

Then open http://localhost:5173. You need no account, database or keys.

## How it is built

TypeScript everywhere: React for the game, Node.js and Socket.IO for the server, and the Baloot rules in a package of their
own. It runs on AWS. Every table is saved after each move, so if a server crashes, another one carries on with the same match.

| Folder | |
|---|---|
| [`packages/engine`](packages/engine) | The rules and the bots |
| [`server`](server) | Tables, accounts, matchmaking, shuffling |
| [`client`](client) | What you see and hear |
| [`infra`](infra) | The AWS setup, in Terraform |

More detail: [hosting](docs/architecture/aws.md) · [accounts and ranked play](docs/architecture/accounts-and-ranked.md) ·
[security](SECURITY.md)

## Help out

Found a bug or have an idea? [Open an issue](https://github.com/7krh/kammelhom/issues/new/choose). To change the code, start
with [CONTRIBUTING.md](CONTRIBUTING.md).

You can also [draw for the game or lend it your voice](docs/art-and-voices.md), with no code at all.

## License

[AGPL-3.0](LICENSE): use it, change it and share it. If you run a changed version for other people, share your code too.
Sounds, fonts and pictures made by others are listed in [CREDITS.md](CREDITS.md).
