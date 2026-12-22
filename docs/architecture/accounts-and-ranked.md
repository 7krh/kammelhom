# Accounts, matchmaking and ranked play

A design for signing in, storing results, finding fair matches and ranking players in Kammelhom.

**Status: a plan. Nothing here is built unless it is marked "exists".** Outside facts were checked in
December 2026 and are linked. The privacy section is an engineering reading of the law, not legal advice.

| Label | Meaning |
|---|---|
| **Exists** | In the code today |
| **Decided** | Chosen by the owner |
| **Proposed** | Recommended here, waiting for approval ([section 15](#15-decisions-for-the-owner)) |

## 1. Summary

| Topic | Choice | Status |
|---|---|---|
| Sign-in | Discord, plus a one-time code by email. Passkeys later. No passwords | Proposed |
| Guests | May play casual games; must sign in for ranked | Proposed |
| Sessions | Random tokens stored in the database, so they can be revoked | Proposed |
| Database | PostgreSQL on Amazon RDS, behind an interface | Proposed |
| Ranked queue | Solo only | Decided |
| Rating | Weng-Lin (Bradley-Terry form), tuned for a game with a lot of luck | Proposed |
| Seasons | Three months, with a soft reset | Proposed |
| Suspicious pairs and bots | Flagged by the system, judged by a person | Decided |
| Hosting | AWS only; details in [aws.md](aws.md) | Decided |

Three facts shape the design:

1. **One server process holds its live games.** The queue can live in the same memory. Only facts that
   must outlive the process go to the database.
2. **Baloot has a lot of luck.** Ratings must move slowly and the interface should not promise precision.
3. **There may be few players at first.** The queue has to work with 12 people, not only with 1,000.

## 2. What exists and what must change

Today a session is a signed token for a guest or a Discord user, accounts are one JSON file, and quick
play opens a table with bots. Reading the code for this plan showed gaps that do no harm in casual games
but would break ranked:

| Today | Problem in ranked | Change |
|---|---|---|
| `proceedAfterRound` runs only when a player sends `game:next_round` | A match may never reach `match_over` | The server moves on after 8 seconds |
| `recordStatsIfMatchOver` reads whoever is seated at the end | A player who leaves is replaced by a bot and avoids the loss | Fix the four players when the match starts |
| `room:join` gives a newcomer any bot seat (a returning player gets their own seat only) | A stranger could take a leaver's seat | Ranked rooms accept only their four players |
| `game:toggle_auto_play` lets a bot play for you | Allowed botting | Off in ranked |
| `game:start` can restart a finished table | Rematches with a chosen partner | Off in ranked |
| Free text chat | Partners can tell each other their cards | Preset reactions only until the match ends |
| Bots receive the full game state (`bot.ts`). Since December 2026 they decide a Sawa only from what their seat can see | A later change could make a substitute bot look at hidden cards again | Give substitutes only their seat's view |
| Statistics are a counter in a file | A retry can count twice; a crash can lose a result | One database transaction per result |
| Tokens cannot be cancelled | A banned or stolen session works until it expires | Database sessions |
| The browser keeps the token in `localStorage` | Any injected script could read it | An `HttpOnly` cookie |

## 3. Signing in

### Options

| Option | Good | Bad | Verdict |
|---|---|---|---|
| **Discord** | Works today; no secret of ours to leak; also covers the Activity | Needs a Discord account | **First** |
| **Email code** | No password to store; anyone can use it | Depends on mail delivery and on the player's mailbox | **Second** |
| **Passkeys** | Very hard to phish; nothing secret on our side | Needs a recovery path; may be awkward inside the Discord frame | Later, as an extra |
| **Passwords** | Familiar | Needs resets, breach checks and defence against reused passwords | No |
| **Amazon Cognito** | AWS runs the user store | A second identity system beside ours; hosted pages to translate and style | No, but a fair alternative |

- **Cognito cost:** [10,000 monthly users are free](https://aws.amazon.com/cognito/pricing/) for direct
  sign-in. Federated users get only 50 free, then cost $0.015 each. Discord would be federated, through
  Cognito's [generic OpenID Connect option](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-identity-provider.html)
  and [Discord's discovery document](https://discord.com/.well-known/openid-configuration). At 2,000
  Discord players that is about $29 a month, more than the database.
- **Passwords:** current NIST guidance asks for
  [15 characters and a blocklist check](https://pages.nist.gov/800-63-4/sp800-63b.html) when a password is
  the only factor. That is a lot of duty for little gain here.
- **Email has a limit too.** The same guidance does not accept email as an authentication factor. It is
  reasonable for a game that holds no money. Admins must not use it (section 11).
- **A code, not a link.** Mail scanners open links, and phones often open them in a different browser.
- **Passkeys** can use [SimpleWebAuthn](https://simplewebauthn.dev/docs/packages/server) (MIT).

**Recommendation:** ship Discord first, then email codes. We never store a password.

### Flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant D as Discord
  participant M as Amazon SES
  participant DB as PostgreSQL

  alt Discord on the website
    B->>S: GET /api/auth/discord/start
    S-->>B: Redirect, with state and PKCE kept in a short cookie
    B->>D: Player approves
    D-->>B: Redirect back with a code
    B->>S: Code and state
    S->>S: Check state
    S->>D: Swap code, then ask who the player is
    D-->>S: Discord id, name, avatar
  else Email code
    B->>S: POST /api/auth/email/start
    S->>DB: Save hash of code (10 minutes, 5 tries)
    S->>M: Send the code
    S-->>B: Same answer whether or not the email is known
    B->>S: POST /api/auth/email/verify
    S->>DB: Check and use up the code
  end
  S->>DB: Find or create the user, link a guest, make a new session
  S-->>B: Session cookie
  B->>S: Open Socket.IO
  S->>DB: Look up the session
```

Rules:

- Discord recommends the [`state` check](https://docs.discord.com/developers/topics/oauth2); we also use
  PKCE. We ask for `identify` only, not `email`, and do not keep Discord's tokens. The Activity keeps its
  current flow through the Discord SDK.
- An email code has 6 digits, works once, and is tied to the browser that asked. Limits: 5 codes an hour
  per email and 20 per address.
- Accounts are never joined because two emails match. A player links a second method while signed in.
- A new Amazon SES account can only mail verified addresses until
  [AWS grants production access](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html),
  so ask early.

### Guests and linking

Every guest already has a random id. In the new design a guest is a `users` row with no sign-in method.

- **New identity:** add it to the guest's row. The id, settings and casual statistics stay.
- **Identity already used by another account:** sign in to that account and drop the guest. Statistics
  are not merged, because merging invites double counting. The screen says so first.
- Guests never have ranked data, so linking can never move a rating.

### Sessions

| Question | Answer |
|---|---|
| Token | 256 random bits. The database stores only its SHA-256 |
| Website | Cookie `__Host-session` with `Secure`, `HttpOnly`, `SameSite=Lax` |
| Discord Activity | A separate cookie with [`SameSite=None; Partitioned`](https://docs.discord.com/developers/activities/development-guides/networking) |
| Lifetime | Accounts: 14 days unused, 30 days at most. Guests: 30 days unused |
| Refresh | No refresh token. The server extends an active session and replaces the token once a day; the old one works for 60 more seconds |
| Revoke | Delete the row, then `io.in('user:<id>').disconnectSockets(true)` |
| Checks | At connection, then every 5 minutes for open sockets |

This follows the [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html):
a new token at every sign-in, limits kept by the server, no tokens in `localStorage`. The guest lifetime
is a deliberate exception: a guest has no other way back in.

Cookies are sent automatically, so every changing HTTP request and every Socket.IO handshake must also
come from an allowed `Origin`.

**Why not keep signed tokens?** They save a lookup, but "sign out everywhere" and bans then need a list of
revoked tokens, which is the same lookup with more parts.

## 4. Privacy

### What is stored

| Data | Why | Kept |
|---|---|---|
| Discord id, name, avatar link | Sign-in, table display | Until deletion |
| Email, only if used to sign in | Sending codes | Until deletion |
| Settings, casual totals | The game | Until deletion |
| Ranked results and ratings | Ranking and seasons | Kept; no longer linked to a person after deletion |
| Moves and thinking times in ranked | Fair play reviews, checking deals | 90 days, or until an open case closes |
| Keyed hash of the network address | Limits, multi-account signal | 30 days; the key changes monthly |
| Reports and decisions | Fairness and appeals | 1 year |

Not collected: real name, phone, date of birth, location, contacts, device fingerprint. Chat text is not
saved to the database.

### Saudi Personal Data Protection Law (PDPL)

The [law](https://misa.gov.sa/app/uploads/2025/08/PersonalDataProtectionLaw.pdf) covers people living in the
Kingdom even when the processing happens abroad (Article 2), so it applies here.

| Duty | Source | In this design |
|---|---|---|
| Publish a privacy policy before collecting data | Articles 12, 13 | Arabic and English page linked from sign-in |
| Have a legal basis | Articles 5, 6 | Proposed: agreement with the player for the game; legitimate interest for fair play, with a written assessment |
| Access, copy, correction, deletion | Article 4 | "Download my data" and "Delete my account" in settings |
| Answer requests within [30 days](https://www.clydeco.com/en/insights/2023/09/saudi-arabia-issues-implementing-regulations) | Regulations | Both buttons are automatic |
| Delete data when it is no longer needed | Article 18 | Daily cleanup job; data that no longer identifies a person may stay |
| Report a harmful breach to the regulator within [72 hours](https://www.clydeco.com/en/insights/2023/09/saudi-arabia-issues-implementing-regulations) | Article 20, regulations | A short incident checklist |
| Limits on moving data abroad | Article 29 | Store little; record the region and the transfer basis |
| Keep a record of processing | Article 31 | The table above is its first version |

**Watch this:** the regulator published
[draft changes on 6 October 2026](https://www.reedsmith.com/our-insights/blogs/viewpoints/102o5at/sdaia-consults-on-extensive-amendments-to-the-saudi-pdpl-implementing-regulation/).
They include storing data in the Kingdom, registration for transfers, and stricter breach reports. No sign
was found that they are final. AWS still lists its [Saudi region](https://aws.amazon.com/about-aws/global-infrastructure/regions_az/)
as planned. Choosing PostgreSQL keeps a later move simple.

**Needs a legal check before a public launch:** the age limit and guardian consent, the basis for moving
data abroad, and Discord's current developer policy on stored data (its page could not be read for this plan).

### Deletion

1. The player confirms with a fresh sign-in. All sessions end and the account is locked.
2. For 7 days the player can undo it.
3. A job then removes identities, email, name, avatar, settings and sessions. The `users` row stays as an
   empty "deleted player", so the other three players' history and ratings still add up.
4. Backups expire on their own schedule. A list of deleted ids, kept outside the database, is applied
   again after any restore.
5. If a banned player deletes the account, a keyed hash of the sign-in id is kept for 1 year to stop an
   easy return. The privacy policy must say so.

## 5. PostgreSQL or DynamoDB

| | PostgreSQL (RDS) | DynamoDB |
|---|---|---|
| Recording a result: 1 match, 4 players, 4 ratings | One ordinary transaction | Possible with a transactional write |
| Rules such as "one identity, one account" | Built in (`UNIQUE`, foreign keys) | Extra lookup items kept by our code |
| Leaderboard | One index | An extra index; one busy key per season |
| New questions during a review ("who queued together?") | Write a query | Needs a planned index or a full scan |
| Running it locally and in CI | Official container | Emulator |
| Smallest monthly cost | About $17 | Under $1 |
| Upkeep | Version upgrades, connection limits | Almost none |

Cost basis, from the [RDS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/eu-central-1/index.csv) and [DynamoDB](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonDynamoDB/current/eu-central-1/index.csv) price
files read in December 2026 for Frankfurt, the region proposed in [aws.md](aws.md):

- RDS `db.t4g.micro`, one zone: $0.019 × 730 hours = $13.87, plus 20 GB of storage at $0.137 = $2.74.
  **Total about $16.61 a month** per environment, before tax and extra backups.
- DynamoDB: 10,000 ranked matches a month at about 20 write units each is 200,000 units. At
  $0.7625 per million that is **about $0.15**.

**Recommendation: PostgreSQL.** DynamoDB is cheaper and would work. But this data is small and related,
the reviews need questions we cannot predict, and constraints protect a solo developer from their own bugs.
If the fixed cost becomes the problem, DynamoDB is the fallback.

[aws.md](aws.md) makes the same choice, uses the same database for its room directory, and covers the
network, backups and total cost.

Start in one zone with automatic backups. AWS ships transaction logs
[every five minutes](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html), so losing the
database could lose about that much.

### The interface

The server depends on small interfaces, not on SQL. Three are enough:

```ts
interface AccountStore {
  findByIdentity(provider: 'discord' | 'email', subject: string): Promise<User | null>;
  createGuest(): Promise<User>;
  linkIdentity(userId: string, identity: Identity): Promise<'linked' | 'used_by_other'>;
  updatePreferences(userId: string, patch: Partial<Preferences>): Promise<Preferences>;
  requestDeletion(userId: string): Promise<void>;
}

interface SessionStore {
  create(userId: string, client: 'web' | 'activity'): Promise<{ token: string }>;
  verify(token: string): Promise<SessionUser | null>;
  revokeAll(userId: string): Promise<void>;
}

interface RankedStore {
  startMatch(match: NewMatch): Promise<void>;
  /** Safe to call again: a second call returns the first result. */
  finishMatch(matchId: string, outcome: Outcome): Promise<RecordedResult>;
  voidMatch(matchId: string, reason: VoidReason): Promise<void>;
  leaderboard(seasonId: number, after?: Cursor): Promise<LeaderboardRow[]>;
}
```

Each has a memory version for unit tests and a PostgreSQL version. The same tests run against both.

## 6. Data model

```mermaid
erDiagram
  users ||--o{ identities : "signs in with"
  users ||--o{ sessions : has
  users ||--o| preferences : has
  users ||--o{ season_ratings : earns
  seasons ||--o{ season_ratings : contains
  seasons ||--o{ matches : contains
  matches ||--|{ match_players : "has four"
  users ||--o{ match_players : plays
  matches ||--o| match_logs : "recorded in"
  users ||--o{ queue_events : makes
  users ||--o{ review_cases : "is subject of"
  review_cases ||--o{ review_actions : "decided by"

  users {
    uuid id PK
    text display_name
    text status "active, locked, deleted"
    timestamptz ranked_ban_until
    timestamptz created_at
  }
  identities {
    text provider PK
    text subject PK
    uuid user_id FK
  }
  sessions {
    bytea token_hash PK
    uuid user_id FK
    timestamptz last_used_at
    timestamptz expires_at
  }
  season_ratings {
    int season_id PK
    uuid user_id PK
    float mu
    float sigma
    int games
    int points
  }
  matches {
    uuid id PK
    int season_id FK
    text status "active, finished, void"
    uuid server_run_id
    text seed_commitment
    text seed "set at the end"
    int rating_version
  }
  match_players {
    uuid match_id PK
    int seat PK
    uuid user_id FK
    text outcome
    float mu_before
    float sigma_before
    float mu_after
    float sigma_after
  }
```

Smaller tables:

- `login_challenges`: email hash, code hash, browser hash, tries, expiry.
- `preferences`: the current settings, one typed column each.
- `match_logs`: compressed moves with thinking times, deleted after 90 days.
- `queue_events`: join, leave, decline and matched, with time and queue size. Deleted after 90 days.
- `review_cases`, `review_actions`: section 11. Actions are only ever added, never edited.
- `active_players`: who is in a ranked match now.
- `server_runs`: one row per server process, with a heartbeat.

`passkeys` is added only when passkeys are built.

### Keys and the queries they serve

| Key or index | Serves |
|---|---|
| `identities (provider, subject)` primary | Sign in; stops one Discord user owning two accounts |
| `sessions (token_hash)` primary; `(user_id)` | Check a session; sign out everywhere |
| `season_ratings (season_id, user_id)` primary | Queue entry, result update, profile |
| `season_ratings (season_id, points DESC, user_id) WHERE games >= 10` | Leaderboard pages |
| `match_players (match_id, seat)` primary, `UNIQUE (match_id, user_id)` | One row per seat; no player twice |
| `active_players (user_id)` primary, deleted when the match ends | Nobody is in two ranked matches at once |
| `match_players (user_id, match_id)` | Match history (ids are time-ordered UUIDs) |
| `matches (server_run_id) WHERE status = 'active'` | Clean up after a crash |
| `queue_events (user_id, at)` | Reviews |

Partner history is a join on `match_players`, not a table of its own. Add one only if a measurement shows
the join is slow.

## 7. From queue to result

```mermaid
sequenceDiagram
  participant P as 4 players
  participant Q as Queue (memory)
  participant R as Room
  participant DB as PostgreSQL

  P->>Q: queue:join
  Q->>DB: Load rating, check ban and cooldown
  Q->>Q: Every 2 seconds, look for the best four
  Q-->>P: queue:found (15 seconds to accept)
  P->>Q: queue:accept
  Q->>DB: INSERT match (active) and its 4 players
  DB-->>Q: Saved
  Q->>R: Create the ranked room
  R-->>P: ranked:start and the seed's SHA-256
  P->>R: Play
  R->>R: Match over, seed and result fixed in memory
  R->>DB: finishMatch in one transaction
  alt Saved
    DB-->>R: Result
    R-->>P: ranked:result
  else Database problem
    R-->>P: ranked:result_pending
    R->>DB: Try again with the same match id
  end
```

### Recording a result exactly once

`finishMatch` runs one transaction:

1. `SELECT ... FROM matches WHERE id = $1 FOR UPDATE`.
2. If it is already `finished`, return the stored result and change nothing. If it is `void`, stop.
3. Lock the four rating rows, always in `user_id` order so two transactions cannot deadlock.
4. Calculate the new ratings from the locked values, not from values read when the match began.
5. Save the ratings, the results in the four `match_players` rows and `status = 'finished'`. Remove the four
   `active_players` rows. Commit.

What this survives:

| Moment | Result |
|---|---|
| Called twice, or the reply is lost | Step 2 returns the first result |
| Server dies before the commit | PostgreSQL undoes everything; the match is cleaned up below |
| Server dies after the commit | The result is safe; players read it when they return |
| Database is down at the end of a match | The room keeps the result and tries again, waiting longer each time up to 30 seconds |

**Honest limit:** if the database is down *and* the server dies before a retry works, that result is lost
and the match becomes void. No rating changes. Closing that gap needs a second durable store, which is not
worth it for a card game.

### After a crash

Live games are in memory, so a crash ends them. Each process writes a heartbeat to `server_runs` every
15 seconds. A process voids active matches only when their run has had no heartbeat for 2 minutes. This
matters during a deploy, when an old and a new process may overlap.

Voided matches change no rating, and players see why. [aws.md](aws.md) proposes releases that let old
matches finish on the old version. During that time only the active version runs the ranked queue, and the
database refuses a second active match for the same player. A match cut off by the 90-minute limit is void.

Because deals come from a seed, a match could later be rebuilt from its seed and move log. That is a
possible improvement, not part of this plan.

## 8. Matchmaking

### Rules

One queue, one rule set: 152 points, 15-second turns, no spectators. Live state stays in memory. A user has
one queue entry, whatever number of tabs is open.

To enter, a player needs a signed-in account, 3 finished casual matches, no ban or cooldown, and no
unfinished match.

### Algorithm

Every 2 seconds, starting with the player who has waited longest:

1. **Range.** Accept ratings within `100 + 50 × floor(wait / 15)` points, at most 600. After 150 seconds,
   accept anyone. Two players fit if the wider of their two ranges covers the gap.
2. **Candidates.** Take up to 7 who fit, preferring close ratings and long waits.
3. **Try every table.** At most 35 groups of three, times 3 ways to split four players into teams.
4. **Score each, lowest wins:**
   `cost = spread / 100 + 20 × (favourite − 0.5) + 4 × repeated partners`
   where `spread` is the highest minus the lowest rating, `favourite` is the favourite's win chance
   (section 9), and a repeated partner is one of your last 3.
5. **Fairness gate.** Reject the table if the favourite is above 60%, or above 70% once the oldest player
   has waited 90 seconds.
6. Seats and the first dealer are random.

At most 105 options per anchor player is easy to run and to test.

### Accepting, declining and leaving

| Event | Result |
|---|---|
| Leave the queue before a match is found | Free |
| Decline, or no answer in 15 seconds | Out of the queue; 1 minute cooldown, then 5 and 15 minutes for repeats that day |
| Someone else declined | Back in the queue with the original waiting time |
| Connection lost while waiting | Entry kept for 20 seconds |
| Server restart | Clients join again automatically; the waiting time is lost |

The match screen shows no names until everyone accepts, so nobody can decline to pick a partner.

### When few players are online

- The screen shows the real number searching and the time waited, never an invented estimate.
- After 3 minutes it offers a casual table with bots while the search goes on. At 5 minutes it asks
  whether to continue.
- **Bots never fill a ranked table.**
- **Ranked hours.** At launch, open ranked for a few set hours each evening (Riyadh time). Gathering 20
  people at once helps more than any change to the algorithm, as the numbers below show.

### Simulated queue results

These are **simulated**, not measured from real players. A fixed group is always searching, playing or on a
short break. Assumptions: true ratings spread with a standard deviation of 200 points, matches last about
25 minutes, and players give up after 5 minutes.

| Active ranked players | Rule | Median wait | 90th percentile | Gave up | Average favourite | Rating spread |
|---:|---|---:|---:|---:|---:|---:|
| 12 | Fixed ±100 | 25 s | 70 s | 77.8% | 52.0% | 91 |
| 12 | **Widening** | 45 s | 130 s | 15.9% | 57.2% | 398 |
| 20 | Fixed ±100 | 25 s | 85 s | 26.6% | 52.2% | 85 |
| 20 | **Widening** | 30 s | 85 s | 0.8% | 55.7% | 246 |
| 50 | Fixed ±100 | 20 s | 105 s | 26.5% | 52.4% | 115 |
| 50 | **Widening** | 25 s | 130 s | 3.3% | 54.8% | 298 |
| 200 | Anyone | 5 s | 35 s | 0.0% | 53.6% | 341 |
| 200 | **Widening** | 15 s | 55 s | 0.0% | 53.0% | 204 |
| 1,000 | Anyone | 0 s | 10 s | 0.0% | 52.6% | 262 |
| 1,000 | **Widening** | 5 s | 20 s | 0.0% | 51.4% | 120 |

- Waits count only players who got a match, which flatters the fixed range: most of its players gave up.
- **Below about 20 players the result depends on who is online.** With 8 players, two runs gave up 0.4% and
  43.9% of the time. With 12 it was 15.9% and 5.3%.
- With 20 players, about a third of partners were recent partners. A small pool causes repeats by itself,
  so repeats alone cannot prove cheating.

## 9. Rating

### Which system

| | Elo | Glicko-2 | TrueSkill | Weng-Lin (OpenSkill) |
|---|---|---|---|---|
| Made for teams | No, needs a rule of our own | No | Yes | Yes |
| Knows how sure it is | No | Yes | Yes | Yes |
| Updates after each match | Yes | Works best with [10 to 15 games per period](http://www.glicko.net/glicko/glicko2.pdf) | Yes | Yes |
| Size | Very small | Medium | Large | Small |
| Legal | Free | [Stated to be public domain](https://glicko.net/glicko.html) | See below | [MIT library](https://github.com/philihp/openskill.js), [published method](https://www.csie.ntu.edu.tw/~cjlin/papers/online_ranking/online_journal.pdf) |

**TrueSkill's status:** Google Patents lists its main US patent,
[US 7,050,868](https://patents.google.com/patent/US7050868B1/en), as expired in January 2025, and notes that
this is an assumption, not a legal conclusion. Related patents were not checked, and
[the name is a Microsoft trademark](https://www.microsoft.com/en-us/research/project/trueskill-ranking-system/).
We do not need it, so the question can stay open. The MIT licence covers OpenSkill's code; it is not a
promise about patents.

**Recommendation: Weng-Lin, Bradley-Terry full-pair.** Two teams need about 40 lines, which we would write
ourselves and check against the `openskill` package in tests.

It is not chosen for accuracy: in the simulation a well-tuned Elo ranked players just as well. It is chosen
because the uncertainty value gives sensible placement, soft resets and returns from a break without extra
rules. If that seems too much to explain, Elo is a respectable second choice.

### Formulas

Each player has a skill estimate `μ` (starts at 1000) and an uncertainty `σ` (starts at 250). Two constants:
`β = 450`, the amount of luck in one match, and `τ = 2.5`, a little uncertainty added before every match.

For each player first set `σ² = σ² + τ²`. Then, for teams A and B:

```text
c   = sqrt(σA1² + σA2² + σB1² + σB2² + 2β²)
pA  = 1 / (1 + e^(−((μA1 + μA2) − (μB1 + μB2)) / c))        chance that A wins

For each player i in team A (y = 1 if A won, otherwise 0):
  μi  = μi + (σi² / c) × (y − pA)
  σi² = σi² × max(0.0001, 1 − (σi² / c²) × (σteam / c) × pA × (1 − pA))
        where σteam = sqrt(σA1² + σA2²)
```

Team B is the same with `1 − pA`. Only winning or losing counts. Using the score would reward piling on
points and is easier to abuse.

**Shown points** = `round(μ − σ + 250)`. A new player shows 1000. The hidden values are used for matching.

### Worked example

| Player | μ | σ |
|---|---:|---:|
| A1 (new) | 1000 | 250 |
| A2 | 1200 | 120 |
| B1 | 1100 | 150 |
| B2 | 1050 | 120 |

1. After adding `τ²`, the four variances sum to 113,825. With `2β² = 405,000`, `c = √518,825 = 720.3`.
2. Team A leads by 2200 − 2150 = 50, so `pA = 1 / (1 + e^(−50 / 720.3)) = 0.517`.
3. If A wins, A1 gains `62,506 / 720.3 × (1 − 0.517) = 41.9`.

| Player | A wins | B wins |
|---|---:|---:|
| A1 | 1041.9 (+41.9) | 955.1 (−44.9) |
| A2 | 1209.7 (+9.7) | 1189.7 (−10.3) |
| B1 | 1084.9 (−15.1) | 1116.2 (+16.2) |
| B2 | 1040.3 (−9.7) | 1060.3 (+10.3) |

The new player moves about four times as far as the partner, because less is known about them.

### Simulated rating results

**Simulated**, with 4,000 players and up to 100 matches each, in groups of similar rating. Nobody knows yet
how much skill matters in real Baloot, so three levels were tried.

First, a check on the real engine: 1,500 bot matches of each kind, in guided mode.

| Team 1 | Wins |
|---|---:|
| Two standard bots | 51.9% |
| One standard bot, one that plays random legal cards | 26.3% |
| Two that play random legal cards | 10.3% |

So skill does matter over a full match, even with luck. The median match took 12 rounds (80% took 9 to 14).

How well the rating order matched true skill (1.0 is perfect; six runs, middle skill level, where a partner
one standard deviation better means a 60% win chance):

| System | 10 games | 30 games | 100 games | Extra prediction error (×1000) |
|---|---:|---:|---:|---:|
| Elo, K = 9 | 0.477 | 0.678 | 0.860 | 18.5 |
| Elo, K = 17 | 0.472 | 0.681 | 0.848 | 22.4 |
| Weng-Lin, β = 125 (OpenSkill's default ratio) | 0.480 | 0.685 | 0.861 | 54.7 |
| **Weng-Lin, β = 450** | 0.479 | 0.691 | 0.862 | 18.8 |

(Elo used double K for the first 10 games. Error is measured in the last 10 games.)

- **The systems rank equally well.** The differences are about the size of the noise between runs.
- **The default luck setting is wrong for Baloot.** It orders players well but is far too sure of itself,
  which would mislead the matchmaker. `β = 450` was best or close to best at all three skill levels.
- **Ten games say little** (0.48). A placement rank is a starting point, and the interface should say so.
- **Ratings lag.** Players who suddenly improved by 250 points had gained only 147 after 50 more matches.

After launch, compare predicted and real results each month and retune `β`. `rating_version` on each match
records which settings were used.

## 10. Ranks, seasons and leaving

### Visible ranks

Ranks appear after **10 placement matches**; until then the player sees "3 of 10". Names are proposed.

| Rank | Arabic | Points | Simulated share after 100 games |
|---|---|---:|---:|
| Bronze | برونزي | under 850 | about 20% |
| Silver | فضي | 850 | about 20% |
| Gold | ذهبي | 1000 | about 25% |
| Platinum | بلاتيني | 1200 | about 20% |
| Diamond | ألماسي | 1350 | about 10% |
| Kammelhom | كمّلهم | 1550 | under 5% |

A player drops a rank only when 25 points below its line, so one loss does not flip the badge back and
forth. Shares after 100 games are the simulation's; early in a season almost nobody will be in the top two.
Check the lines after the first season.

### Seasons

- **Length:** three months. The top 100 and final ranks are saved.
- **Season 0** is a public test, clearly labelled, and may be reset completely.
- **Soft reset:** `μ = 1000 + 0.75 × (μ − 1000)` and `σ = min(250, √(σ² + 100²))`, then 5 placement matches.
- The reset is applied at a player's first match of the season, so there is no large job to run.
- A match belongs to the season in which it started. The old season closes when its last match ends.

Simulated match between rating order and true skill after a reset (four runs):

| Reset | After 5 games | After 30 games |
|---|---:|---:|
| None | 0.868 | 0.888 |
| **Soft** | 0.857 | 0.862 |
| Full | 0.344 | 0.689 |

A soft reset costs a little accuracy and gives a fresh start. A full reset would spoil matches for weeks.

### Disconnecting and leaving

"Away" means disconnected or not answering turns.

| Situation | Rule |
|---|---|
| Player drops | Seat is kept. The normal 15-second turn runs, then a bot plays that turn |
| Back in time | Takes over at once |
| Away for 120 seconds in a row, or 240 in total | Counts as having left. A bot finishes; the player cannot return |
| Presses "Leave" | Same, after a clear warning |
| Three or more players drop within 10 seconds | Probably our fault: the match is void |
| Someone leaves before the first card is played | Void for the other three; a loss for the leaver |

| Player | Rating result when someone left |
|---|---|
| The one who left | Always a loss, even if the bot wins |
| Their partner | A win counts. A loss does not |
| Opponents | Normal result |

Leaving cooldowns within 7 days: 5 minutes, 30 minutes, 2 hours, then 24 hours.

Protecting the partner adds points to the system. If it happened in 5% of matches, the simulation showed an
average rise of 34 points after 100 matches, which a soft reset absorbs. If a player's partners leave
unusually often, that is a review signal.

## 11. Fair play

**Decided:** pairs who keep meeting are flagged, and a person reviews suspected bots before any ban. The
only automatic actions are cooldowns and rate limits.

### Signals

| Concern | Signal | Innocent reason |
|---|---|---|
| Two friends share cards | Often partners, and often join the queue within seconds of each other | Few players online |
| Boosting | The pair wins far more than their ratings predict; one is much stronger | A player improving quickly |
| Losing on purpose | Long runs of results far below prediction, very quick or odd plays | A bad week |
| Several accounts | Same hashed address, never online together, or one account always loses to the other | Family or university network |
| Bot | Very even thinking times, very long sessions without breaks, moves that match one program | A fast, steady player |

First rule for pairs: at least 5 matches as partners in 14 days, **and** far more than chance would give.
Chance is calculated from who was in the queue each time: with `n` eligible players waiting, a given partner
has about `1 / (n − 1)`. Flag when the likelihood of the real count is below 1 in 1,000.

That test alone misses pairs who arrange to join together, since they are then in the queue by design. So
simultaneous joins are counted separately. Joins straight after a shared match do not count, because that is
normal behaviour. Neither rule has been simulated yet; that belongs to step 9 of the build order.

### Privacy limits

- No device fingerprint, no scanning of the player's computer, no reading of private chat.
- An address is stored only as a keyed hash. It is a hint and never proof.
- Signals are never shown to other players.
- The public code describes the signals. Exact limits live in configuration.

### What a reviewer does

1. A flag or a player report opens a case. Several flags on one player join the same case.
2. The reviewer sees made-up labels instead of names, the signals with their innocent reasons, and a replay
   from the move log.
3. The choices are: close, watch, warn, remove from ranked for a time, or ban from ranked.
4. A ban needs a written reason and at least two different kinds of evidence. The player is told the reason
   and can appeal once. If a second trusted person is available, they decide the appeal.
5. Every action is added to `review_actions` and cannot be edited.
6. Ratings are not rewritten after a ban; the banned player leaves the leaderboard. Recalculating
   thousands of matches would be hard to explain and easy to get wrong.

Admin tools stay off the public site and need a stronger sign-in; [aws.md](aws.md) covers
access.

**What this cannot stop:** two friends on a phone call, or a careful bot that uses only what its player can
see. [SECURITY.md](../../SECURITY.md) already says so. Solo queue makes both less useful.

## 12. API and socket messages

HTTP handles identity and pages; sockets handle anything live. Every socket message goes through the
existing `createListener`, so it is limited and checked.

| HTTP | Purpose |
|---|---|
| `POST /api/session` | Current session, or a new guest (exists, changes) |
| `GET /api/auth/discord/start`, `/callback` | Website sign-in with Discord |
| `POST /api/token` | Discord Activity sign-in (exists, changes) |
| `POST /api/auth/email/start`, `/verify` | Email code |
| `POST /api/auth/logout`, `/logout-all` | End one session, or all |
| `GET /api/me`, `GET /api/me/export`, `DELETE /api/me` | Profile, download, deletion |
| `GET /api/seasons/current` | Season dates and rank lines |
| `GET /api/leaderboard?season=&after=` | Pages of 50 |
| `GET /api/me/matches?after=` | Match history |

| Client to server | Payload | Reply |
|---|---|---|
| `queue:join` | none | `{ ok, waitingSince }` or `{ ok: false, code, retryAt }` |
| `queue:leave` | none | `{ ok }` |
| `queue:accept`, `queue:decline` | `{ offerId }` | `{ ok }` |
| `ranked:abandon` | `{ matchId }` | `{ ok }` |
| `player:report` | `{ matchId, seat, reason }` | `{ ok }` |

| Server to client | Payload |
|---|---|
| `queue:status` | `{ searching, waitedSec, range }` |
| `queue:found` | `{ offerId, expiresAt, accepted }` |
| `queue:cancelled` | `{ reason, backInQueue }` |
| `ranked:start` | `{ matchId, roomId, seat, commitment }` |
| `ranked:result_pending` | `{ matchId }` |
| `ranked:result` | `{ matchId, outcome, pointsBefore, pointsAfter, rank }` |
| `session:ended` | `{ reason }` |

- Clients never send a user id, rating or result.
- Players are named to each other by seat. A report names a seat, not an account.
- Errors use fixed codes (`COOLDOWN`, `SIGN_IN_REQUIRED`, `RANKED_CLOSED`), so the client can show Arabic
  or English.

**Settings:** existing preferences move to the database, joined by language, linked sign-in methods, active
sessions, download and delete.

## 13. When things fail

| Failure | What players see | What the system does |
|---|---|---|
| Database down before a match | "Ranked is paused" | No offers are made. Casual tables go on for people already connected |
| Database fails after everyone accepts | Back in the queue | No match row, no room |
| Database down at the end of a match | "Saving result" | Section 7 retries |
| Server crash during a match | "Match cancelled, no rating change" | Match becomes void |
| Discord sign-in down | The email option | Existing sessions still work |
| Email down | "Use Discord or play as a guest" | Alarm; codes are never written to logs |
| Player opens a second tab | The newest tab plays; the old one says so | One queue entry, one seat |
| Player banned during a match | Match finishes | The ban applies afterwards, to protect the other three |
| Season ends during a match | Nothing special | The match counts for the old season |
| Bad rating settings released | Possible correction notice | Values before and after each match and `rating_version` allow a replay in order |
| Database restored from backup | Some recent matches missing | Deletions are applied again; notice posted |

**Growing past one process** would need a shared queue and players routed to the right server. Nothing here
blocks that, but it is not needed until one process is measurably full.

## 14. Tests and build order

### Tests

| Kind | What it proves |
|---|---|
| Rating unit tests | The worked example; a win never lowers μ; swapping teams mirrors the result; same values as `openskill` |
| Matchmaker unit tests | Range steps, fairness gate, repeated partners. The function gets the time and random source as input |
| Store tests | Memory and PostgreSQL behave the same, including two sign-ins racing for one identity |
| Result tests | Same result sent 50 times at once changes ratings once. The process is killed at each step |
| Session tests | Revoked, expired and rotated tokens; wrong `Origin`; code guessing |
| Ranked room tests | A stranger cannot take a seat; a leaver gets the loss; the match ends if nobody presses anything |
| Hidden card test (exists) | Extended to ranked rooms and substitute bots |
| Deletion test | After deletion, no table holds the player's id, name or email |
| End to end | Four browsers queue, accept, play a short match and see their result |

**Simulation in the repository.** A command such as `npm run sim:ranked` uses the real matchmaker and rating
code with 5,000 simulated players and a fixed random seed. CI runs a small version and fails if, with 20
active players, over 10% give up; if the average favourite is above 58%; if the order after 100 games falls
below 0.80; or if average points drift by more than 50. It should also add honest and cheating pairs to
measure false flags.

The simulations in this document were short throwaway scripts. They used the real engine for the bot
matches, but their own small versions of the queue and rating.

### Build order

Each step can be released alone.

| # | Step | Done when |
|---|---|---|
| 1 | Storage interfaces; keep the JSON file behind them | Nothing changes for players; tests pass |
| 2 | PostgreSQL, migrations, import of current accounts | Store tests pass on both versions in CI |
| 3 | Database sessions and cookies; "sign out everywhere" | A revoked session loses its socket |
| 4 | Discord sign-in on the website; guest linking | A guest keeps settings after linking |
| 5 | Email codes; privacy page; export and deletion | Deletion test passes |
| 6 | Rating module and simulation | Worked example and simulation limits pass |
| 7 | Ranked room rules from sections 2 and 10 | Leaver and stranger tests pass |
| 8 | Queue, result recording, crash cleanup | Four browsers finish a match; the kill tests pass |
| 9 | Logs, flags and the review tool, with cheating pairs in the simulation | A made-up case can be opened, judged and appealed |
| 10 | Ranks, leaderboard and Season 0 in set hours | Real predictions compared with real results |
| 11 | Passkeys, only if players ask | |

Step 9 comes before the public leaderboard on purpose: a leaderboard is what gives people a reason to cheat.

## 15. Decisions for the owner

Already decided: solo queue only, flag pairs who keep meeting, human review before a ban, AWS only.

| # | Question | Recommendation |
|---|---|---|
| 1 | Which sign-in methods? | Discord and email code. No passwords. Passkeys later |
| 2 | Which database? | PostgreSQL, about $17 a month for each environment (the same choice as [aws.md](aws.md)) |
| 3 | Which rules in ranked? | One mode only, so players are not split. Qayd mode, since it is the game's default. The bot-match figures used guided mode, so check match length in Qayd |
| 4 | When is ranked open? | Set evening hours until about 50 people play at once |
| 5 | Free chat in ranked? | No, preset reactions only until the match ends |
| 6 | Partner of a leaver? | A loss does not count |
| 7 | Rank names? | The six in section 10. Card names (ولد، شايب، إكة) are a more local option |
| 8 | Season length? | Three months, after a test Season 0 |
| 9 | Minimum age and legal check? | Get advice before a public launch; until then, invite testers only |
| 10 | Who hears appeals? | Name one trusted second person before the first ban |

## Sources

- Law and privacy: [PDPL text](https://misa.gov.sa/app/uploads/2025/08/PersonalDataProtectionLaw.pdf),
  [summary of the regulations](https://www.clydeco.com/en/insights/2023/09/saudi-arabia-issues-implementing-regulations),
  [October 2026 draft](https://www.reedsmith.com/our-insights/blogs/viewpoints/102o5at/sdaia-consults-on-extensive-amendments-to-the-saudi-pdpl-implementing-regulation/)
- Sign-in: [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html),
  [OWASP sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html),
  [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2),
  [Discord Activity networking](https://docs.discord.com/developers/activities/development-guides/networking)
- AWS: [Cognito prices](https://aws.amazon.com/cognito/pricing/),
  [DynamoDB prices](https://aws.amazon.com/dynamodb/pricing/on-demand/),
  [RDS price file, Frankfurt](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/eu-central-1/index.csv),
  [DynamoDB price file, Frankfurt](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonDynamoDB/current/eu-central-1/index.csv),
  [RDS recovery](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html)
- Rating: [Weng and Lin, 2011](https://www.csie.ntu.edu.tw/~cjlin/papers/online_ranking/online_journal.pdf),
  [openskill.js](https://github.com/philihp/openskill.js),
  [Glicko-2](http://www.glicko.net/glicko/glicko2.pdf),
  [TrueSkill patent](https://patents.google.com/patent/US7050868B1/en)
