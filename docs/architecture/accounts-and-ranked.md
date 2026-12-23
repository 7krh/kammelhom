# Accounts and ranked play

## Accounts

Players can start as a guest, or sign in with Discord, Google or a username. One account can have several ways to sign in.

- A session is 256 random bits. The database holds only its SHA-256, so a session can be ended at any time.
- On the website it is in an `HttpOnly` cookie. Inside Discord, where cookies are not reliable, the game sends it itself.
- Passwords and recovery codes are stored as hashes.
- A username needs an email, confirmed with a code. A server that sends no mail gives a recovery code instead.
- Accounts are never joined because they share an email address.

The dev site has no sign-in of its own: see [one-sign-in.md](one-sign-in.md).

## Entering ranked

Ranked is solo: one queue, 152 points, 15-second turns, no spectators and no free chat. It is open to everyone who
is signed in.

## Computer players

After 5 to 15 seconds in the queue, the others who wait get the seats first, up to three of them, the nearest strength first and
whatever the gap. Computer players take only the seats that are still empty. They are 150 characters with five levels, always shown with a
computer icon. They stand in the leaderboard and win and lose points like everyone, but their hidden skill is fixed: it was measured in
thousands of matches between the levels (`npm run sim:bots`). Of 60 possible tables the queue takes a fair one. Nothing about them is
stored except their points. The leaderboard shows the best 100 of people and computer players together. With equal
points, people stand above computer players.

They also meet each other: every 8 minutes one server plays a whole match between four of them, with the same rules, and saves the new
points. At the start of a season it is every 10 seconds, until each has played 5.

## Matchmaking

Every second, starting with the player who has waited longest:

1. **Range.** Accept ratings within `100 + 50 × floor(wait / 15)` points, at most 600. After 150 seconds,
   accept anyone. Two players fit if the wider of their two ranges covers the gap.
2. **Candidates.** Take up to 7 who fit, preferring close ratings and long waits.
3. **Try every table.** At most 35 groups of three, times 3 ways to split four players into teams.
4. **Score each, lowest wins:**
   `cost = spread / 100 + 20 × (favourite − 0.5) + 4 × repeated partners`
   where `spread` is the highest minus the lowest rating, `favourite` is the favourite's win chance
   (below), and a repeated partner is one of your last 3.
5. **Fairness gate.** Reject the table if the favourite is above 60%, or above 70% once the oldest player
   has waited 90 seconds.
6. Seats and the first dealer are random.

The match starts at once, without asking anyone first. Names stay hidden until then.

## Rating

Baloot has a lot of luck, so ratings move slowly. The system is Weng-Lin (Bradley-Terry). It keeps an uncertainty for each
player, which makes placement matches and new seasons simple.

The skill is hidden, and decides who meets whom. Each player has a skill estimate `μ` (starts at 1000) and an uncertainty `σ` (starts at 250). Two constants:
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

Team B is the same with `1 − pA`. Only winning or losing counts here.

`npm run sim:ranked` tries the matchmaking and the rating with 5,000 simulated players.

## Points

Everyone sees points, and after each match what moved them (`server/src/ranked/points.ts`):

| Part | Points |
|---|---|
| Result | +25 for a win, −20 for a loss |
| Opponents | `45 × (0.5 − win chance)`: more for beating stronger teams, less lost against them |
| Score | Up to ±15% of the surprise, for a big or a close result |
| Level | Towards the points that belong to the hidden skill: 10, or up to 40 from far below |
| Streak | From the third win in a row, up to 8, and only while the points are below the skill |
| Card play | At most ±3 |
| First matches | After the rank appears, up to the 10th match of a season: up to half more |
| Protection | Losses cost half in Bronze and three quarters in Silver, and the first loss at the bottom of a rank does not cost the rank |

A win always brings at least 8 points. A loss costs at least 5, before the protection.

**Card play.** For each card a person plays, 60 likely deals are played to the end with every legal card, using only what that player
could see. The difference to the best card is what the card gave away. The average is compared with what is usual for that skill. The
judge thinks like the computer players and a good person may think differently, so it counts little, and changes the hidden skill only once, when the rank appears.

## Ranks and seasons

A rank appears after the first 5 matches of a season. Leaving one of them counts too, as a loss. The rank comes from the hidden skill
after those matches together with the card play in them: every possible skill is weighed by how well it explains both
(`judgedSkill`). It is set 15% below what they showed, and at most at the end of Emerald, so there is something to climb.

Bronze, Silver, Gold, Platinum, Emerald, Diamond and Elite have three steps of 100 points each. Kammelhom starts at 2100 and shows a
place instead. Someone there who does not play for a week loses 20 points a day, down to 2100.

A season lasts three months. The next one starts without a rank, and with the skill closer to the middle:
`μ = 1000 + 0.75 × (μ − 1000)`.

## Leaving

| | |
|---|---|
| Connection drops | The seat is kept, and a bot plays turns that run out |
| Away for 120 seconds in a row, or 240 in total | Counts as leaving |
| Who left | Always gets a loss that costs 15 points more, and a break from ranked that grows each time |
| Their partner | A win counts, a loss does not |
| Their seat | A computer player of the same level, by the hidden skill, plays on. Its own points do not change |

This also holds for quick play and friendly tables. While a player is only away, the computer moves at their level too. In
seasons that players made, every leaver gets the same steady stand-in, so nobody gains from who left.

## Joining a running quick match

Someone who searches quick play alone for 2 seconds gets the seat of a computer in a running quick match, if one is open just then:
between two rounds or before the first bid, and while no team has more than two thirds of the target. The match of the nearest
strength is taken, never one they left. Several who search together get a new table. Without an open seat, computers fill a new
table as before.

A win counts. A loss counts only for those who joined before the first round ended. Leaving is always a loss.

## Results count once

A finished match and its four ratings are saved in one DynamoDB transaction, which works only if nothing changed in between. If a
server dies first, another one finds the match and saves it. Recording the same match twice changes nothing.
