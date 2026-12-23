# Accounts and ranked play

## Accounts

Players can start as a guest, or sign in with Discord, Google or a username. One account can have several ways to sign in.

- A session is 256 random bits. The database holds only its SHA-256, so a session can be ended at any time.
- On the website it is in an `HttpOnly` cookie. Inside Discord, where cookies are not reliable, the game sends it itself.
- Passwords and recovery codes are stored as hashes.
- Accounts are never joined because they share an email address.

The dev site has no sign-in of its own: see [one-sign-in.md](one-sign-in.md).

## Entering ranked

Ranked is solo: one queue, 152 points, 15-second turns, no spectators and no free chat. A player needs an account and 3 finished
friendly matches. Bots never fill a ranked table.

## Matchmaking

Every 2 seconds, starting with the player who has waited longest:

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

Names stay hidden until everyone accepts, so nobody can decline to pick a partner. Declining gives a short break from the queue.

## Rating

Baloot has a lot of luck, so ratings move slowly. The system is Weng-Lin (Bradley-Terry). It keeps an uncertainty for each
player, which makes placement matches and new seasons simple.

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

`npm run sim:ranked` tries the matchmaking and the rating with 5,000 simulated players.

## Ranks and seasons

Ranks appear after 10 placement matches: Bronze, Silver (850), Gold (1000), Platinum (1200), Diamond (1350) and Kammelhom (1550).
A player drops a rank only when 25 points below its line.

A season lasts three months. The next one starts closer to the middle: `μ = 1000 + 0.75 × (μ − 1000)`.

## Leaving

| | |
|---|---|
| Connection drops | The seat is kept, and a bot plays turns that run out |
| Away for 120 seconds in a row, or 240 in total | Counts as leaving |
| Who left | Always gets a loss, and a break from ranked that grows each time |
| Their partner | A win counts, a loss does not |

## Results count once

A finished match and its four ratings are saved in one DynamoDB transaction, which works only if nothing changed in between. If a
server dies first, another one finds the match and saves it. Recording the same match twice changes nothing.
