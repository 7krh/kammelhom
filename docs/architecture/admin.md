# The admin page

`/admin` is a page of its own, with its own script. Players never download it.

## Who gets in

- **The owner** is set in `OWNER_LOGINS`: one person's exact Discord and Google logins. Nobody can give or take this in the page.
- **Everyone else** gets a role in the page under Team: admin, moderator or tester. The role is tied to the login they had then.
- A role works only after signing in at `/admin` with that login. It lasts 12 hours. Everyday sessions of the game, passwords,
  email codes and the Discord Activity never open it, so a stolen password is not enough.
- Roles, seasons and penalties longer than a week need a sign-in from the last 15 minutes.
- Taking a role away works with the next request.

`packages/engine/src/staff.ts` says what each role may do (`staffCan`), and every route in `server/src/admin` asks for it.

## Rules

- Staff act only on people below them, and never on a report they are part of.
- Moderators only decide reports, with at most a week, and do not see who reported.
- Penalties per hour are limited: 10 for a moderator, 30 for an admin. Reaching it stops them and tells the owner on Discord.
- Everything staff does is written down in the same write, with ids. Names are looked up when it is read, and what a deleted
  player was called is removed.
- The page never shows cards of a running match, email addresses, or ids at Discord and Google of other people.

## Losing the login

Sign in with the other login in `OWNER_LOGINS`. If both are lost, change that secret on GitHub and release again. The GitHub
account is therefore the real key: keep two-step sign-in on.

## Dev

Dev has no team of its own. It learns the role from the real site with the pass, see [one-sign-in.md](one-sign-in.md).

## The dev site switch

On the real site, the owner turns the dev site on and off under Servers. The server starts the job `dev-site.yml` on
GitHub, which needs `GITHUB_SWITCH_TOKEN`: a fine-grained token for this repository with "Actions: read and write", kept
in the parameter `/kammelhom-prod/GITHUB_SWITCH_TOKEN` on AWS. Without it the page links to the job instead.

## The list of players

`GET /admin/players` reads everybody (up to 5000), keeps the list for 15 seconds, and filters and sorts it in memory.
Past that number it needs lists of its own in the database.
