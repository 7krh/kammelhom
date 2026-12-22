# Plan for the public launch

What must be true before the game is shown to everyone, in order.

1. **Quick play finds real people.** Four people who press it get a table. Nobody is ever given a bot as if it were a
   person. After 45 seconds without a table the game says so, and offers to keep waiting, to join an open table, to play
   against bots, or to open a table for friends.
2. **Tables have a room before the match.** Whoever opens a table is its host. Each seat is a player, a bot or open, and
   the host changes that. Private tables are joined by code or link.
3. **Accounts without Discord or Google.** A username and password with a recovery code works now. Email codes follow
   when the domain is there.
4. **Feedback is one press away**, in the menu and at the table, and becomes a GitHub issue.
5. **Privacy and terms pages**, in Arabic and English.
6. **The domain**, then a Discord listing that points to it.

The messages between server and game are in `packages/engine/src/online.ts`.

## How a change reaches players

1. Push to `main`. The checks run, and dev updates by itself.
2. Try it on dev.
3. Actions > Release > release. It puts the same tested image on the real site. A new version that does not start is
   dropped by itself, and players stay on the old one. For a problem found later: revert the commit, push, release again.
