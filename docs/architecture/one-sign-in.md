# One sign-in, one Activity

Players know one game: the real site and one Discord Activity. Everybody signs in there. Developers can open the dev
site from inside it, and nobody else can.

| | Real site | Dev site |
|---|---|---|
| Signs people in | Yes: username and password, email code, Discord, Google, linked to each other | No, it asks the real site |
| Knows who is a developer | Yes: the owner, admins and testers, see [admin.md](admin.md) | No, it only believes a pass |
| Data | Real accounts, ranks, seasons | Its own. The same person, but nothing done on dev touches a real rank |
| Secrets | Its own | Its own. Never a secret or a session of the real site |

## The pass

A pass proves "this developer just asked to open dev". It is random, works once, lives 60 seconds, is stored only as a
hash, and is tied to a secret (`verifier`) that only the asking browser has. `challenge` is the base64url SHA-256 of `verifier`.

**In a browser**

1. Dev, no valid session: a page request goes to dev `GET /api/door/start`. It puts `{state, verifier}` in a cookie
   (`signin`-style: HttpOnly, 10 minutes) and redirects to `REAL_SITE_URL/api/dev/enter?state=…&challenge=…`.
2. Real site `GET /api/dev/enter`:
   - not signed in (guests count as not signed in): remembers the request in a 10-minute cookie and redirects to
     `/?signin=needed`. The game opens the sign-in window. After any successful sign-in the player is sent to
     `/api/dev/enter` again, without parameters, and it goes on with the remembered request.
   - signed in, but no request came along or is remembered (the button in the game): to dev `GET /api/door/start`, which
     comes back with one. Guests go to `/`.
   - signed in, not a developer: `/`
   - developer: makes a pass and redirects to `DEV_SITE_URL/api/door/callback?code=…&state=…`. The address comes only
     from the setting, never from the request.
3. Dev `GET /api/door/callback`: checks `state`, then its server asks the real site
   `POST /api/dev/token {code, verifier}`, which answers `{ok, person: {discordId | googleId, name, avatarUrl?, role, staffAt?}}`.
   Dev signs that Discord identity, or Google without one, in to its own account, starts a session, and redirects to `/`.
   A failure shows a small page with a "try again" link, never an automatic redirect.

**Inside Discord** (one public app, two URL mappings: `/dev` to the dev site, `/` to the real site, in this order).
Dev's `DISCORD_CLIENT_ID` is the public app's too: requests come from its address, and dev refuses any other.

1. The real game shows developers a button. It makes a `verifier`, asks `POST /api/dev/pass {challenge}`, gets `{ok, code}`,
   and opens `/dev/` with the same query Discord gave (`frame_id`, `instance_id`…) and `#pass=<code>.<verifier>`.
2. The dev game reads the pass, removes it from the address, and sends dev `POST /api/door/pass {code, verifier}`. The answer
   is `{ok, session, name, avatarUrl?}`: a bearer session, used like the one the Activity already has. No Discord SDK is needed.
3. A button on dev goes back to `/` with the same query.

The two games share one browser origin inside Discord, so dev code could read what the real game keeps there. Only
developers can open it, and only code that was merged runs on it.

## Rules

- Dev accepts only sessions started with a pass, for 12 hours. Then it asks again, which is invisible when still signed in.
  Taking somebody's role away therefore closes dev for them within 12 hours.
- Static files and pages opened with `frame_id` are public on dev: they are the public source code. Every other API route and
  every game connection needs the pass.
- `door/start?to=<path>` comes back to that page of dev, never to another site (`localPath`). Each try has a cookie of its own, so
  two tabs do not disturb each other.
- `door/start?staff=1` is for a role that has to be proven again: the real site then first asks for a sign-in from the last 15 minutes.
- Signing out on dev leads to the real site, because dev itself would only fetch a new pass.
- No cookie is shared between the two addresses: dev would then get everybody's real session.
- The key in `gate.js` stays as a second way in, for the pipeline and for when the real site is down.
- `DEVELOPERS_ONLY=true` with a missing setting must keep people out, never let them in.
- The real site without `DEV_SITE_URL` answers 404 on `/api/dev/*`.

## What the game is told

- `GET /api/config` adds `site: 'real' | 'dev'` and, on dev, `realSite`. It is open on dev.
- `Me.canOpenDev` is true for developers on the real site only.
- Routes that a pass is missing for answer 403 `NOT_ALLOWED`.
