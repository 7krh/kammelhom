# Hosting

Kammelhom runs on AWS, described in Terraform (`infra/`). A match can take half an hour, so the main goal is that it survives
a server crash or a release.

```mermaid
flowchart TB
  B["Browser or Discord"] --> CF["CloudFront"]
  CF --> S3["S3: pages, cards, sounds"]
  CF --> GW["API Gateway"]
  GW --> P["Lambda: accounts, ranks"]
  GW --> A["Lambda: admin"]
  CF --> ALB["Load balancer, private"]
  ALB --> G["Game servers"]
  A & P -- orders --> Q[["SQS"]] --> G
  A & P & G -- jobs --> J[["SQS"]] --> W["Lambda: mail, reports, chores"]
  G <--> V[("Valkey: live tables, queue, messages")]
  P & A & W & G --> DB[("DynamoDB: accounts, ranks, results")]
```

| Part | Why |
|---|---|
| ECS Fargate | Players stay connected for a long time and a clock is always running, which does not suit Lambda |
| S3 and Lambda | The menu, accounts, ranks and the admin page keep working when no game server does |
| SQS | Orders such as removing a player wait for a game server, and slow jobs never hold up an answer |
| Valkey | Tables change every second and are useless after the match |
| DynamoDB | One transaction saves a result and four ratings, and it costs very little when few people play. It takes at most 200 reads and 100 writes a second, so a flood cannot run up a big bill |
| Stockholm | Cheaper than Frankfurt, and a turn-based game can live with about 100 ms |

## How a match survives

A table does not belong to a server. A server borrows it with a lease of 6 seconds, renewed every 2 seconds, and saves it after
every change. Valkey checks the lease and saves in one step, so two servers can never both own a table.

```mermaid
sequenceDiagram
  participant P as Players
  participant A as Server A
  participant V as Valkey
  participant B as Server B
  A->>V: Save after every change
  Note over A: Crash
  P->>B: Reconnect
  B->>V: Take the table
  Note over V: Once A's lease has ended
  V-->>B: The table
  B-->>P: Same cards, same turn
```

- In a release the old server hands its tables over right away, so nobody waits for the lease.
- Players of one table may be on different servers. Their moves go to the server that runs the table, and each player gets back
  only their own view.
- `e2e/kill-server.mjs` kills a server in the middle of a match and checks that all four players go on.
- If Valkey loses its data and the server dies at the same moment, the match is lost. No rank changes.

## Two doors

The game servers answer the same API as the Lambdas, at `/server/api/`. The game asks `/api/` first. When that is full or broken it
uses the other one (`client/src/online/doors.ts`). A request that changes something is only repeated when it surely never ran.

When no game server is up, the play buttons say so and come back by themselves. Staff watch live games over a connection of
their own (`server/src/live/staffSocket.ts`), and see only what a spectator may see.

## From a push to the players

1. A push to `main` runs the checks, builds one image and puts it on the dev site. The pages and the Lambdas come out of that
   image too (`infra/deploy.sh`).
2. Four players sit down at a table on dev (`e2e/live-check.mjs`).
3. **Actions > Release** puts that same image on the real site. It refuses anything that did not pass on dev.

GitHub signs in to AWS with a short-lived token that only works from `main`, so no AWS keys are stored and pull requests get no
access. The game server of the dev site goes to sleep when nobody uses it.

## Settings

`infra/bootstrap` is applied by hand, once and again whenever it changes, before the push that needs it. After that, each site reads one JSON object from a repository variable:

| Variable | Holds |
|---|---|
| `DEV_SETTINGS` | `REAL_SITE_URL`, and the `DISCORD_CLIENT_ID` of the public app |
| `PROD_SETTINGS` | `DEV_SITE_URL`, `DISCORD_CLIENT_ID`, `GOOGLE_CLIENT_ID`, `GITHUB_REPO`, `SOURCE_URL` |

## Not more than the credits

`credit_stop.py` (in `infra/bootstrap`) turns a site off when far more is downloaded than players could need, and says so by mail.
A release turns it on again; wait an hour first, or it stops again. The limits are in `flood_limits`.

## Mail

SES sends from the domain. Mail to the domain goes to ImprovMX, which passes it on. Bounces come to the address that sent.

## Secrets

The repository secret `OWNER_LOGINS` says who owns the game. It is a secret only so the public logs do not show it.

`.env.example` explains each one. Other secrets are in SSM Parameter Store, never in GitHub or in the image.
