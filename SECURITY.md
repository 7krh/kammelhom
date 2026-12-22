# Security

Please report problems privately with **Security → Report a vulnerability** on GitHub, not in a public
issue. Cheating counts: seeing hidden cards, predicting a deal, or playing as someone else.

## How fair play is protected

The source is public, so nothing here depends on secrecy except the server's keys.

- **The server runs the game.** Clients only ask to do something; the engine decides if it is legal.
- **You are only sent what you may see.** Each player's view is an explicit list of fields
  (`createClientView`). `hiddenCards.test.ts` plays 40 full matches and fails if any hidden card, for any
  seat or spectator, appears in what is sent.
- **Identity is proven, not claimed.** The server asks Discord or Google who a player is, or checks a code
  sent to their mailbox, or their password. Account ids are never sent to other players.
- **Deals can be checked.** Shuffles come from a secret 256-bit seed. Its SHA-256 is sent before the
  match and the seed after it, so `npm run verify:shuffle` can rebuild every deal.
- **Every message is limited and checked** before it reaches the game (`server/src/net`).

## How accounts are protected

- **Sessions** are 256 random bits. The database holds only their SHA-256. On the website they are in a cookie
  that scripts cannot read. Inside Discord, where cookies do not work, the game keeps the session, name and
  picture link in `sessionStorage`, which scripts on that page can read, until the game is closed.
- **Every sign-in starts a new session**, the token changes once a day, and "sign out everywhere" also closes
  open connections on all servers.
- **Requests from other sites** are refused: changing requests and game connections must come from our own
  address or from the Activity's.
- **Discord and Google** sign-in uses `state` and PKCE, and Google's ID token must carry our nonce.
- **Email codes** work once, for 10 minutes and 5 tries, and only for the browser that asked.
- **Passwords** are stored only as scrypt hashes, each with its own salt; the most common ones are refused. A wrong
  password and an unknown username get the same answer. Tries are limited per username and per address, and a browser
  that signed in before has its own tries, so strangers cannot lock a player out.
- **Recovery codes** have 80 random bits, are stored as a hash and work once. Using one, or changing the password, ends
  all other sessions.
- **Accounts are never joined by email address.** A sign-in method moves to another account only if the one it
  belonged to was never used, and the last method cannot be removed.
- **Admins** cannot use their rights in a session that was started by email or password.
- **Problem reports** become public issues. Addresses, ids, tokens and links are taken out first, nothing says
  who sent them, and the text is quoted so that it cannot mention anyone or add links.
- **Deleting an account** can be undone for 7 days by signing in. Then name, picture, sign-in methods and
  settings are removed; ranked results stay without a name.

## Known limits

- Friends can share their cards outside the game, for example on a call. No server can prevent that.
- A bot that only uses what its player can see looks like a normal player.
- The seed proves that deals were not changed after the match began, not how the seed was picked.
- Guest sessions live in the browser: clearing it starts a new guest.
- A password that was also used on another site can be stolen there. We only refuse the most common ones.
- Creating an account tells whether a username is taken. Usernames are not shown to other players.
- Email sign-in is as safe as the player's mailbox.
