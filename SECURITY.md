# Security

Please report problems privately with **Security → Report a vulnerability** on GitHub, not in a public
issue. Cheating counts: seeing hidden cards, predicting a deal, or playing as someone else.

## How fair play is protected

The source is public, so nothing here depends on secrecy except the server's keys.

- **The server runs the game.** Clients only ask to do something; the engine decides if it is legal.
- **You are only sent what you may see.** Each player's view is an explicit list of fields
  (`createClientView`). `hiddenCards.test.ts` plays 40 full matches and fails if any hidden card, for any
  seat or spectator, appears in what is sent.
- **Identity is proven, not claimed.** Sessions are signed by the server. For Discord players the server
  asks Discord who they are. Account ids are never sent to other players.
- **Deals can be checked.** Shuffles come from a secret 256-bit seed. Its SHA-256 is sent before the
  match and the seed after it, so `npm run verify:shuffle` can rebuild every deal.
- **Every message is limited and checked** before it reaches the game (`server/src/net`).

## Known limits

- Friends can share their cards outside the game, for example on a call. No server can prevent that.
- A bot that only uses what its player can see looks like a normal player.
- The seed proves that deals were not changed after the match began, not how the seed was picked.
- Guest sessions live in the browser: clearing it starts a new guest.
