# Hosting

Kammelhom runs on AWS, described in Terraform (`infra/`). A match can take half an hour, so the main goal is that it survives
a server crash or a release.

```mermaid
flowchart TB
  B["Browser"] --> CF
  D["Discord"] --> CF
  CF["CloudFront"] --> ALB["Load balancer, private"]
  ALB --> G1["Game server"]
  ALB --> G2["Game server"]
  G1 & G2 <--> V[("Valkey: live tables, queue, messages")]
  G1 & G2 --> DB[("DynamoDB: accounts, ranks, results")]
```

| Part | Why |
|---|---|
| ECS Fargate | Players stay connected for a long time and a clock is always running, which does not suit Lambda |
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

## From a push to the players

1. A push to `main` runs the checks, builds one image and puts it on the dev site.
2. Four players sit down at a table on dev (`e2e/live-check.mjs`).
3. **Actions > Release** puts that same image on the real site. It refuses anything that did not pass on dev.

GitHub signs in to AWS with a short-lived token that only works from `main`, so no AWS keys are stored and pull requests get no
access. The dev site goes to sleep when nobody uses it.

## Settings

`infra/bootstrap` is applied once by hand. After that, each site reads one JSON object from a repository variable:

| Variable | Holds |
|---|---|
| `DEV_SETTINGS` | `REAL_SITE_URL`, and the `DISCORD_CLIENT_ID` of the public app |
| `PROD_SETTINGS` | `DEV_SITE_URL`, `DISCORD_CLIENT_ID`, `GOOGLE_CLIENT_ID`, `GITHUB_REPO`, `SOURCE_URL` |

The repository secret `OWNER_LOGINS` says who owns the game. It is a secret only so the public logs do not show it.

`.env.example` explains each one. Other secrets are in SSM Parameter Store, never in GitHub or in the image.
