# Kammelhom on AWS: architecture and delivery plan

**Status:** dev and the real site (prod) are built with the same Terraform. [Section 8](#8-network-and-edge) lists what `infra/` builds now; parts called "later" or "not built" are plans. Facts and prices were checked on 22 December 2026; sources are in [section 17](#17-sources).

| Label | Meaning |
|---|---|
| **Decided** | Set by the owner, or already true in the code |
| **Proposed** | My recommendation, waiting for the owner (see [section 15](#15-decisions-for-the-owner)) |
| **Not built** | Needs new code or infrastructure |

## 1. Summary

Kammelhom is a four-player card game with a server that deals the cards and runs the clock. The hard part of hosting it is that a match is a long, live thing: a server can crash, be replaced by a release, or fill up while people are playing.

**The idea:** a match does not belong to a server. Servers borrow it. Each table is saved in shared memory after every change, so any server can continue it with the same cards.

| Part | Choice | State |
|---|---|---|
| Front door | CloudFront. WAF and static files on S3 later | Decided |
| Live play | Game servers on ECS Fargate behind a load balancer, added and removed automatically | Decided |
| Live tables, solo queue, messages between servers | ElastiCache Serverless for Valkey | Decided |
| Accounts, sessions, ranks, seasons | DynamoDB | Decided |
| Results, seasons, emails | The game servers do this themselves, with DynamoDB and SES | Built |
| Delivery | One push tests, builds one image and proves it in dev. The Release button puts that image on the real site | Built |
| Environments | Dev and prod, now in one AWS account. Only developers can open dev, with a pass from the real site ([one-sign-in.md](one-sign-in.md)) | Built |
| Region | Europe (Stockholm), `eu-north-1` | Decided |

**Estimated cost:** about **$44 a month** while testing and **$56** at launch, before tax and domain ([section 14](#14-cost)).

Accounts, matchmaking and ranking are designed in [accounts-and-ranked.md](accounts-and-ranked.md). This document covers where they run.

## 2. What the code can do today

| Item | State |
|---|---|
| One container serves the client, the API and Socket.IO | Built |
| Every table is saved after each change, with one owner at a time | Built (`SharedTables`, `TableStore`) |
| Another server continues a table after a crash or a planned shutdown | Built (`e2e/kill-server.mjs` kills a real process mid-match: all four played on after 7.7 seconds on one PC) |
| A server that wakes up late cannot overwrite a table that moved | Built and tested |
| The page takes its seat back on whichever server it reaches | Built |
| Tables and messages between servers through Valkey | Built (`store/valkey.ts`). Cluster mode is tested with Garnet; TLS is written but **not tested**; IAM login is not built |
| Terraform for dev and prod, a deploy to dev on every push, a Release button for prod | Built (`infra/`, `.github/workflows/`) |
| Four players of one table connected to different servers | Built (`rooms/cluster.ts`) |
| One lobby list and one table per account across servers | Built. Two servers could briefly disagree if a message is lost |
| Rate limits across servers | Not built. Each server counts its own, so the real limit grows with the number of servers |
| Accounts, sessions, ranks, results | Built, in DynamoDB. One JSON file when no table is set |
| `VITE_DISCORD_CLIENT_ID` can be set at image build time | Leave it empty. The client falls back to `/api/config`, so one image serves dev and prod |
| API limits count per address | Discord players may share proxy addresses. This must be tested |

## 3. Region

| Region | Latency from Saudi Arabia (third-party, indicative) | Fargate Arm price per vCPU-hour | State on 22 Dec 2026 | Verdict |
|---|---|---|---|---|
| Bahrain `me-south-1` | About 112 ms Riyadh to Manama in one public test | $0.04208 | AWS said on 15 Sep 2026 that it cannot restore resources held only in this Region; next update expected early 2027 | **Do not use** |
| UAE `me-central-1` | Azure and Oracle in Dubai: 33 ms | $0.04208 | One of three zones (`mec1-az2`) cannot be restored; work on the others continues | **Do not use** |
| Saudi Arabia | Other clouds in Riyadh: 16 to 25 ms | Not published | Announced for December 2026. Not in the AWS Regions list when checked, and no launch notice found | **Move here later** |
| Frankfurt `eu-central-1` | About 92 ms from Riyadh | $0.03725 | Normal, enabled by default | Runner-up |
| Stockholm `eu-north-1` | About 20 ms more than Frankfurt in one quick test from Saudi Arabia | $0.0356 | Normal, enabled by default | **Chosen** |
| Milan `eu-south-1` | 71 to 80 ms | $0.03886 | Normal, must be enabled first | Not chosen |
| Mumbai `ap-south-1` | Unclear: 211 ms from Riyadh in one test, about 37 ms from Bahrain in another | $0.02383 | Normal, enabled by default | Test it: cheapest, but routing varies |

**Why Stockholm.** The owner chose it. It costs about 8% less than Frankfurt for this setup. Turns last 10 seconds or more, so a delay near 100 ms is noticeable but does not decide games. A Region that works matters more than 20 ms. Stockholm has the services of the first version, including CloudFront VPC origins and Valkey Serverless, and needs no opt-in. CloudFront also has edge locations in Riyadh and Jeddah, so static files are served from inside the country and TLS starts there.

**What would change this.** Stage 0 measures Stockholm, Frankfurt, Milan and Mumbai from real Saudi home and mobile connections. If one is at least 30 ms better at the 95th percentile, use it. When the Saudi Region opens, move after checking that Fargate, ALB, DynamoDB, Valkey Serverless and SES work there and what they cost. The Region is one Terraform variable, but moving still means copying data and changing DNS.

**Lesson from 2026.** Several zones in one Region failed together, and data held only there was lost. Prod backups are therefore copied to a second Region ([section 12](#12-backups-and-recovery)).

**Privacy.** The game stores Discord IDs, names and results outside Saudi Arabia. Check the Saudi Personal Data Protection Law rules on transfers before a public launch. This document is not legal advice.

## 4. Compute

| Option | Good | Bad for this game | Verdict |
|---|---|---|---|
| **ECS on Fargate behind a load balancer** | Runs the existing container, no machines to patch, scales by a setting | The load balancer costs more than one container | **Decided, for live play** |
| Lambda with SQS | Nothing to run, close to free at this size | Poor for a long live connection. Short jobs are few, and the game servers do them | Only if a real need appears |
| API Gateway WebSocket + Lambda | Costs little with few players | Connections end after 2 hours, and clocks, bots and card timing would need a rewrite around delayed messages | No |
| Kubernetes (EKS) | Well known | More cost and upkeep than one game needs | No |
| EC2 with Auto Scaling | Cheap per CPU | We must patch servers | Only if cost matters most |
| App Runner | Simple | Closed to new customers | No |

**Starting size:** 0.25 vCPU and 0.5 GB, Arm. This is a guess until the load test. The image is built on GitHub's Arm runners.

## 5. System overview

```mermaid
flowchart TB
  B["Player in a browser"] --> CF
  D["Player in Discord"] --> DP["Discord proxy"] --> CF
  CF["CloudFront, keeps /assets/*"] --> ALB["Load balancer, private"]
  ALB --> G1["Game server 1"]
  ALB --> G2["Game server 2"]
  ALB -.-> G3["Game server 3+, when busy"]
  G1 & G2 <--> V[("Valkey: live tables, queue, messages")]
  G1 & G2 --> DB[("DynamoDB: accounts, sessions, ranks, results")]
  G1 & G2 -- "sign-in codes" --> SES["SES"]
```

### Which store holds what

| Data | Where | Why |
|---|---|---|
| Table in play: hands, clock, chat, seed | Valkey | Changes every second, useless after the match |
| Solo queue, who is online, lobby list, rate limits | Valkey | Shared by all servers, fine to lose |
| Accounts, sessions, ratings, seasons, results | DynamoDB | Must never be lost |
| Finished match waiting to be recorded | Valkey, with its table | Tried again until DynamoDB has it |

### Static files

The container serves everything, and CloudFront keeps `/assets/*` near the players. Later, the pipeline can copy these files out of the built image to a private S3 bucket and keep old ones for 30 days, so a page opened before a release still finds its scripts.

### Settings, not hardcoded values

Limits come from the environment, set by Terraform: tables per server, takeover time, return time. Queue rules, ranked hours and rating settings live in DynamoDB with a version number, so they change without a release. A season is a row with dates and rules.

## 6. How a table moves between servers

### One owner at a time

Each saved table has an owner and a lease of 6 seconds, renewed every 2 seconds.

| Step | Rule |
|---|---|
| Save | After every change. Refused if another server owns the table |
| Take | Allowed only when the lease has ended or was released |
| Lose | A server that finds it lost a table stops its clock and drops the players, who reconnect to the new owner |

The store checks and writes in one atomic step (a Lua script in Valkey), so two servers can never both win.

### Crash

```mermaid
sequenceDiagram
  participant P as Players
  participant A as Server A
  participant V as Valkey
  participant B as Server B
  A->>V: Save table after every change
  Note over A: Crash
  P->>B: Reconnect, ask for my seat
  B->>V: Take the table?
  V-->>B: Not yet, A's lease is running
  Note over V: Lease ends, at most 6 seconds
  B->>V: Take the table?
  V-->>B: Here it is
  B-->>P: Same cards, same turn
```

- **Target:** players are back within about 10 seconds. To be measured on AWS.
- Players get 12 seconds to return before bots play for them, and time spent moving does not use up a turn.
- A move made in the last few milliseconds before a crash may have to be repeated.
- The secret shuffle continues from the same point, so the published proof of a fair deal still matches.

### Release

1. ECS starts new servers beside the old ones and waits until they are healthy.
2. The load balancer stops sending new connections to an old server, which then gets `SIGTERM`.
3. The old server saves its tables, **releases** them and closes its connections.
4. Players reconnect. A new server takes each table at once, without waiting for a lease.

No blue and green slots, no 90-minute wait. The same steps remove a server when it gets quiet.

**Saved format.** Saved tables carry a format number. A server that does not know the format cancels the match rather than guess, and no rank changes. So a release that changes the format must first teach the server to read the old one, and one that only *reads* the new format ships before one that writes it.

### What can still lose a match

| Failure | Result |
|---|---|
| Valkey is briefly unreachable | Play continues on each server and is saved when it returns |
| Valkey loses its data | Servers save their tables again. Lost only if the server dies at the same time |
| A whole Region fails | Matches are lost, accounts are restored ([section 12](#12-backups-and-recovery)) |

A saved table holds all four hands and the shuffle seed. Valkey accepts encrypted connections from the game servers only, and tables are never logged.

## 7. Scaling

### Players on different servers

The load balancer sends a player to any server, so four friends can land on four servers.

- One server owns the table and runs its clock.
- The others pass their player's moves to the owner through Valkey and send back that player's own view. A view never contains another player's cards.
- Socket.IO uses WebSocket only, so no sticky sessions or routing cookies are needed. Cookies are awkward inside Discord's iframe.

### Solo queue

The queue is one list in Valkey. Every server can add a player, but only the holder of a "matchmaker" lease makes matches. If that server dies, another takes the lease and the queue is still there.

### Adding and removing servers

| Setting | Start | Launch |
|---|---:|---:|
| Fewest servers | 1 | 2, in two zones |
| Most servers | 3 | 6 |
| Add one when CPU passes | 60% | 60% |
| Tables per server | 500 | From the load test |

These are Terraform values. **How many players one server can hold is unknown until the load test**, so this plan does not promise a number.

### What fills up first

| Part | Limit | Next step |
|---|---|---|
| Game servers | CPU and open connections | Add servers |
| Valkey Serverless | Grows by itself | Set a cost ceiling |
| DynamoDB on demand | Grows by itself | Spread the leaderboard over several keys if one gets hot |
| CloudFront, pay as you go | 10 million requests and 1 TB a month are free | Costs grow with use |

## 8. Network and edge

| Part | Built now | Later |
|---|---|---|
| Load balancer | Private, reached through a CloudFront VPC origin | The same |
| Who can open dev | Developers with a pass from the real site. `/assets/*` is open | The same |
| Static files | From the container, cached by CloudFront | S3 |
| AWS account | One, with names starting `kammelhom-dev` and `kammelhom-prod` | Dev and prod apart |
| Accounts, ranks, seasons | One DynamoDB table each. Prod has 35 days of history | A copy in a second Region |
| Results and mail | Written and sent by the game server itself | Lambda only if a real need appears |
| Servers | One to three on dev, one to four on prod | Two at least on prod |
| Address | `cloudfront.net`, or a domain when one is set | |

**Sleeping.** `awake = false` removes only what costs money by the hour: load balancer, servers, Valkey and the road from CloudFront. Accounts, secrets and the address stay, so Discord and Google keep working with the same links. Dev wakes with a push or the "Dev site" workflow, and sleeps after two hours without players. Prod sleeps only when somebody runs Release with "close". A match still running at that moment is lost.

```mermaid
flowchart TB
  I["Internet"] --> CF["CloudFront"]
  subgraph VPC["VPC, two zones"]
    R["Private subnets: load balancer, Valkey"]
    P["Public subnets: game servers"]
    GW["Gateway endpoint: DynamoDB"]
  end
  CF -- "VPC origin" --> R
  R -- "port 3001, from the load balancer only" --> P
  P -- "Valkey with TLS" --> R
  P --> GW
  P -- "outbound only" --> IGW["Internet gateway: ECR, SES, Discord, Google"]
```

Game servers have a public IPv4 address but accept connections only from the load balancer. That saves a NAT gateway, about $38 a month each. The trade-off: one wrong security group rule could expose a server. IPv6 only, without NAT, does not work today: `discord.com` published no IPv6 address when checked, and sign-in needs it.

CloudFront's Free flat-rate plan is not used, because it does not allow VPC origins. WAF is not built and is billed separately.

### Domain and certificates

Without a domain, players use the `cloudfront.net` addresses. With one, the real site is `<domain>`, `www` leads to it, and dev is `dev.<domain>`.

DNS lives in a Route 53 zone, wherever the domain was bought: Terraform can then make the certificate, the addresses and the mail records itself, and nobody copies records by hand. Dev and prod share the zone, so `infra/bootstrap` owns it, together with one certificate and the mail identity. Dev and prod only look up what is finished. If the certificate is not ready, their plan fails and nothing changes, so no release ever waits for name servers.

**Steps, in this order:**

1. Buy the domain. Leave DNSSEC off at the registrar.
2. Write it as the default of `domain` in `infra/bootstrap/main.tf`, commit it, and run `terraform -chdir=infra/bootstrap apply -var budget_email=<your mail>`. It prints four name servers.
3. At the registrar, replace the name servers with those four **within 72 hours**. After that AWS stops checking, and the certificate and mail identity must be made again (`apply -replace=...`).
4. Wait until this says `ISSUED`, usually within hours: `aws acm list-certificates --region us-east-1 --query "CertificateSummaryList[].[DomainName,Status]"`
5. Add the new redirect addresses beside the old ones: `https://<domain>/api/auth/discord/callback` in Discord and `https://<domain>/api/auth/google/callback` in Google.
6. On GitHub, set the repository variable `DOMAIN` to the bare domain, and change the addresses in the settings below. Run "Dev site" with "wake", then "Release" with "release".
7. In Discord's URL mappings, change the targets to the new addresses.
8. Turn on mail: [accounts-and-ranked.md](accounts-and-ranked.md#turning-on-mail).

The old addresses keep working. Pages opened there move to the domain, except inside Discord's frame, and API calls and sockets are answered as before. Cookies do not move: players sign in once more, and **a guest who never signed in starts again**, so do this before there are many players.

### Settings of the two sites

Each site reads one JSON object from a repository variable. None of these values is secret; secrets are in SSM.

| Variable | Must contain for the shared sign-in |
|---|---|
| `DEV_SETTINGS` | `"REAL_SITE_URL": "https://<real site>"`, `"DISCORD_CLIENT_ID"` of the public app, or dev refuses requests from inside Discord |
| `PROD_SETTINGS` | `"DEV_SITE_URL": "https://<dev site>"`, `"DEVELOPER_IDS": "<Discord user id>,<another>"`, `"DISCORD_CLIENT_ID"`, `"GOOGLE_CLIENT_ID"`, `"GITHUB_REPO"`. When the code is public: `"SOURCE_URL"`, for the link below the menu |

Dev needs no Discord or Google secret: those places on SSM keep the word `unset`, which turns the feature off. The Discord app maps `/dev` to the dev site first and `/` to the real site second.

### Timeouts

- The ALB closes idle connections after 60 seconds and CloudFront after 10 minutes. Socket.IO already pings every 25 seconds.
- `TRUST_PROXY=2` (CloudFront and ALB). Test that a fake `X-Forwarded-For` header is ignored.

### Rate limits

| Layer | Limit |
|---|---|
| WAF (not built) | A high limit per address to stop floods. It must be generous: mobile networks and Discord's proxy put many players behind one address |
| WAF (not built) | AWS managed rules, in count-only mode for the first week |
| Application | Existing limits per account, kept when a player reconnects, and at most five connections per account |

## 9. Accounts, access and secrets

### AWS accounts (proposed)

| Account | Contains |
|---|---|
| Management | Billing, AWS Organizations, IAM Identity Center. No workloads |
| Dev | A full copy of the system. Developers are administrators |
| Prod | The live system. Developers can read, and deployments go through the pipeline |

A single account is simpler, but "developers can do anything in dev" would then need complicated rules to protect prod. Separate accounts make that boundary absolute, and AWS Organizations has no charge. Organization policies still stop dev from using other Regions or costly instance types. An emergency admin role exists in prod, needs MFA, and raises an alarm when used.

### Who can reach the dev game

Everybody signs in on the real site, and there is one public Discord app. A developer gets a pass there that opens dev; the design is in [one-sign-in.md](one-sign-in.md). The pipeline, and developers while the real site is down, use a secret key that a CloudFront function checks (`infra/modules/game/gate.js`).

One accepted gap: dev pages and files under `/assets/*` can be downloaded without a pass. They are art and scripts from the repository. Accounts, rooms and the API stay closed.

### Review tools (not built)

The accounts plan needs an admin tool for human reviews. It should get its own address and a stronger sign-in than the game, and the server checks the reviewer's role on every action.

### Secrets

| Secret | Notes |
|---|---|
| `SESSION_SECRET` | Different in dev and prod, the same on every server |
| Discord, Google and GitHub secrets | A person fills them in on SSM. Dev needs neither Discord nor Google |
| Dev key | Made by Terraform and kept in its encrypted, private state. The pipeline has a copy as the GitHub secret `DEVELOPER_KEY` |

The first two are in SSM Parameter Store as `SecureString`, which is free. ECS injects them when a server starts. They never go into the image, GitHub or Terraform's state. Valkey accepts connections from the game servers only; IAM login for it is not built.

### IAM roles

| Role | May do |
|---|---|
| `kammelhom-<env>-game` | Read and write its own table, send mail from its own address |
| `kammelhom-<env>-start` (ECS) | Pull the image, write logs, read the listed secrets |
| `github-deploy-kammelhom` | Apply Terraform for dev and prod. It can make roles only inside a permissions boundary, and cannot change itself |

### GitHub to AWS without stored keys

GitHub gives each job a short-lived signed token (OIDC), and AWS swaps it for temporary credentials. The deploy role trusts only the `main` branch of this repository, so pull requests get no access.

GitHub changed the token format: repositories created after 15 July 2026 include numeric owner and repository IDs in the subject, as this one does.

## 10. CI/CD: one push does everything

```mermaid
flowchart TB
  M["Push to main"] --> T["Checks: types, tests, container, browser, Terraform"]
  T --> BI["Build one Arm image"]
  BI --> DD["Dev: apply Terraform, new servers beside the old"]
  DD --> DT["Dev: four players meet at one table"]
  DT --> AP{"Actions > Release"}
  AP --> PD["Prod: apply Terraform with the same image"]
  PD --> SM["Prod: four players meet at one table"]
```

### Rules

- **Build once.** The image is identified by its digest, a hash of its contents. Release refuses a commit that did not pass on dev, or an image that dev is not running.
- **Release is a button.** Actions > Release > Run workflow (`release.yml`). "release" opens or updates the real site; "close" stops it and nearly all of its cost, and keeps accounts.
- **No AWS for npm packages.** The jobs that play on dev and prod have no AWS access. The dev one needs the repository secret `DEVELOPER_KEY`; the command to set it is in `ci.yml`.
- **Forks get no AWS access.** Pull requests run tests only.
- **One deployment at a time** per environment, never cancelled halfway.
- **Not built:** signing images, pinning actions to a commit, pinning `playwright@latest`.

### Tests

| When | Test | State |
|---|---|---|
| Pull request | Types, engine rules, message checks, turn timers, hidden cards | Exists |
| Pull request | Container health, phone and desktop browser run | Exists |
| Pull request | Terraform format, validate, security scan and plan | Not built |
| Pull request | Store tests against Valkey and DynamoDB Local | Not built |
| Dev, prod | Four players sit down over real WebSockets, get cards, and one comes back to the same seat | Exists (`e2e/live-check.mjs`) |
| Pull request | Two servers: crash, planned shutdown, late wake-up | Exists |
| Dev | **Release and crash during a match:** it continues with the same cards | Not built |
| Dev | A stranger is refused by the API and sent to the real site | Exists |
| Weekly in dev | Load test: how many tables fit in one server | Not built |

### Rollback

| Problem | Action |
|---|---|
| New task does not start | The ECS circuit breaker stops it. Players never saw it |
| Smoke test fails, or a problem is found later | Revert the commit, push, release again. Tables move the same way. A button for the previous image is not built |
| Bad infrastructure change | Revert the commit and apply again |

A rollback moves live tables to the older version, so the saved format rule in [section 6](#release) applies in both directions.

### Database changes

DynamoDB has no fixed columns, but old and new versions run together during a release, so every change must work with both:

1. **Expand:** add the new field. Old code ignores it.
2. **Migrate:** fill it in when an item is next written, or with a one-off job for items that are rarely touched.
3. **Contract:** remove the old field in a *later* release.

Rolling back the application never rolls back data.

## 11. Data store

| | DynamoDB | PostgreSQL on RDS |
|---|---|---|
| Monthly cost, dev and prod | Under $1 at this size | About $20 |
| If a machine dies | Keeps working, copies in three zones | Down until it is back, unless we pay for a second one |
| Growing | By itself | We resize it |
| Reached by | IAM, no network rules | Private network and connection pools |
| New kinds of questions | Must be planned | Easy |

**Decided: DynamoDB.** The cost is the first reason, but it also removes the only single machine in the design.

**What we give up:** free-form questions during fair play reviews. We answer that by storing "who met whom" from the first day, and by exporting to S3 for Athena when a question was not planned. The tables, keys and transactions are in [accounts-and-ranked.md](accounts-and-ranked.md#6-data-model).

**Valkey is still needed.** DynamoDB cannot push a move to another server in milliseconds.

**Results.** The game server saves a finished match and its four ratings in one transaction. Until that worked, the finished table stays in Valkey and the server tries again, also after a crash. A repeated attempt changes nothing.

## 12. Backups and recovery

| Data | Protection |
|---|---|
| Accounts and rankings | DynamoDB point-in-time recovery and deletion protection |
| Regional disaster | Weekly encrypted backup copied to a second Region |
| Terraform state | S3 with versioning and locking (`use_lockfile`) |
| Images | Keep the last 20 releases in ECR |
| Live tables | Valkey keeps copies in several zones. No other backup |

**Targets (proposed):** lose at most 5 minutes of account data, and be back within 2 hours. After losing a whole Region, lose at most 7 days and be back within a day.

**Restore test, every three months:** restore to a new table in prod, compare counts and sample records, record the time taken, delete the copy. Deletion requests made after the backup must be applied again, as the accounts plan requires. A backup that has never been restored is only a hope.

## 13. Observability

Logs are JSON with a match ID, room, server and version. They never contain cards, seeds, tokens or passwords. Keep 30 days in prod and 7 in dev.

| Metric (not built) | Why | Alarm |
|---|---|---|
| Live rooms and connected players | Load, and safe release times | No alarm |
| **Stuck tables** | A turn deadline passed over 15 seconds ago and nothing happened. Ignore tables without a turn limit | Any, for 2 minutes |
| **Tables taken over**, and how long it took | Crash recovery works, in real numbers | Over 10 seconds |
| **Matches lost** | The number this design exists to keep at zero | Any |
| Reconnect success | Routing problems appear here first | Under 95% for 10 minutes |
| Event loop delay | Shows overload before CPU does | Over 100 ms for 5 minutes |
| ALB 5xx, unhealthy tasks | Basic health | Over 1% for 5 minutes; any |
| Valkey storage and units, DynamoDB throttling | Cost or a hot key | Over twice the normal day; any throttling |
| Finished tables not recorded yet | A result is waiting | Over 5 minutes |
| Failed Discord sign-ins | Discord problem or expired secret | Over 20% for 10 minutes |

- **Dashboard:** one per environment, with a line marking each release. CloudWatch gives three free.
- **Alerts:** SNS email. Only act-now alarms notify a person.
- **Outside view:** the hardened setup runs a scripted check every 5 minutes.
- **Budgets:** alerts at 50%, 80% and 100% of the monthly limit, plus a forecast alert, in each account. Budget alerts are free, but they arrive late and do not stop spending.

## 14. Cost

Stockholm, US dollars, 730 hours a month, on-demand prices without tax or credits. Published AWS price data read on 22 December 2026.

**Unit prices:** Fargate Arm $0.0356 per vCPU-hour and $0.00392 per GB-hour · ALB $0.02394 per hour and $0.0076 per LCU-hour · public IPv4 $0.005 per hour · Valkey Serverless $0.089 per GB-hour (at least 0.1 GB) and $0.0024 per million units · DynamoDB $0.67 per million write units · Frankfurt prices, not rechecked: NAT gateway $0.052 per hour and per GB, logs $0.63 per GB.

### Student setup

Dev wakes on each push and sleeps at night, assumed 60 hours a month.

| Item | Prod, testing | Prod, launch | Dev |
|---|---:|---:|---:|
| Game servers: one, then two (0.25 vCPU, 0.5 GB) | 7.93 | 15.86 | 0.65 |
| Load balancer with light traffic | 18.03 | 18.03 | 1.48 |
| Public IPv4, one per server | 3.65 | 7.30 | 0.30 |
| Valkey Serverless (deleted while dev sleeps) | 6.62 | 6.62 | 0.54 |
| DynamoDB, rounded up | 1.00 | 1.00 | 0.10 |
| CloudFront, inside its free allowance | 0.00 | 0.00 | 0.00 |
| Logs, metrics, alarms | 2.15 | 2.15 | 0.45 |
| Images, files, DNS zone | 0.65 | 0.65 | 0.65 |
| **Total** | **about 40** | **about 52** | **about 4** |

**With dev: about $44 a month while testing, about $56 at launch.** Usage-based lines are estimates. The price of the domain is extra. Mail costs $0.10 per 1,000 messages.

### Hardened setup, for later

Private subnets with NAT gateways (about $126 for both environments), WAF rules (about $22), larger servers, scripted checks and audit logs bring it to roughly $300 a month. These are Terraform settings, not a redesign.

### Spending less

- **Park it.** Remove the load balancer, servers and Valkey between demos: a few dollars a month remain.
- **Credits.** New AWS customers can get up to $200 over six months.

## 15. Decisions for the owner

Decided: AWS only, Valkey, DynamoDB, separate dev and prod, one push to dev, one button to prod.

| # | Decision | Recommendation |
|---|---|---|
| 1 | Region | Decided: Stockholm. Review Saudi Arabia after launch |
| 2 | AWS accounts | One today. Three later: management, dev, prod |
| 3 | Prod approval | Decided: the Release button |
| 4 | Dev schedule | Decided: wakes on a push or a button, sleeps after two unused hours |
| 5 | Domain name | Buy it at any registrar, then follow [section 8](#domain-and-certificates). Needed for mail |
| 6 | Browser play in prod | Decided: open (`DISCORD_ONLY=false`), with guests |
| 7 | Monthly limit | Decided for dev: warnings from $10, limit $20 |

## 16. Building it

### Terraform layout

```text
infra/
  bootstrap/          applied by hand: state bucket, image store, GitHub's role, budget, domain, mail identity
  modules/game/       network, CloudFront, database, secrets, roles
    live/             what sleeps: load balancer, servers, scaling, Valkey
  envs/dev, envs/prod the same module with different settings, each with its own state
```

### Build order

Each stage ends with something that can be shown working.

| Stage | Build | State, or finished when |
|---|---|---|
| **1. Shared tables** | Save, take over, hand over | **Done** |
| **2. Two real servers** | Valkey store, passing moves between servers, shared lobby | **Done** on one PC: four players on two servers, one server killed |
| **3. Accounts** | DynamoDB store, sessions, sign-in | **Done** |
| **0. Measure** | Latency tests from Saudi networks | Region confirmed with real numbers |
| **4. Dev online** | Budget, network, load balancer, servers, Valkey, DynamoDB, CloudFront | **Done** |
| **5. Pipeline** | Build, deploy to dev, live check | **Done** |
| **6. Prod** | Same module, Release button. Alarms, rollback and load test are not built | A deliberately bad release rolls itself back, a killed server loses no match, and a restore test passes |
| **7. Ranked** | Queue, results, seasons | Built. The accounts plan names what is missing |

To stop paying by the hour, use "Dev site" with "sleep" and "Release" with "close". To remove an environment completely, turn off deletion protection on purpose and destroy `infra/envs/<env>`, dev first, reading the plan before typing yes. **This permanently deletes player data.** Take a backup first.

### Main risks

| Risk | Response |
|---|---|
| Passing moves between servers adds delay or bugs | Stage 2 proves it on one PC before any AWS cost |
| Discord's proxy changes headers, paths or addresses | Test every release in dev through a real Activity |
| Valkey Serverless runs in cluster mode only | Keep everything about one table under one key |
| Too much to build for one student | Stages 1 to 5 are already a complete, explainable project |

### Explaining this in an interview

**In 30 seconds:** "It is a real-time card game. Matches are long and live, so I keep each table in shared memory with one owner at a time. If a server crashes or is replaced, another one takes the table and players keep the same cards. It runs on Fargate, and results go to DynamoDB in one transaction."

Say "designed" until a stage is built, and "built" only for finished stages.

| Question | Short answer |
|---|---|
| Why not all serverless? | Players hold a connection for a long time and a clock is always running. Lambda is made for short work |
| Why DynamoDB for ranked data? | One transaction covers a match and four ratings, it has no single machine to fail, and it costs under $1. I gave up free-form queries, so I store pair history and can export to Athena |
| Why both Valkey and DynamoDB? | One is fast and temporary, the other is permanent |
| How do you stop two servers running one table? | A lease, and a check on every save. A server that lost its lease cannot write |
| Why Europe for Saudi players? | Bahrain and the UAE lost capacity in 2026, and the Saudi Region was not open. A turn-based game can accept about 100 ms |
| Why public subnets? | It saves about $38 a month per NAT gateway. Only the load balancer, which is private, can reach the servers |
| How do you know prod runs what you tested? | The same digest, and Release refuses anything else |

**AWS SAA topics covered:** VPC and endpoints, load balancing, CloudFront, Route 53 and certificates, ECS scaling, ElastiCache, DynamoDB, SES, IAM roles and OIDC, backups, high availability and cost trade-offs.

## 17. Sources

All read on 22 December 2026. Prices come from the public data files that AWS's own pricing pages load, published between 3 and 22 December 2026.

**Region status**
- [AWS Regions list](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html) · [AWS Global Infrastructure](https://aws.amazon.com/about-aws/global-infrastructure/regions_az/) · [AWS Health Dashboard](https://health.aws.amazon.com/health/status) (could not be read automatically; check it by hand)
- [Help Net Security, 17 Sep 2026: Bahrain and UAE](https://www.helpnetsecurity.com/2026/09/17/aws-middle-east-outage-permanent-data-loss-bahrain-uae/) · [Amazon: Saudi Region announcement](https://www.aboutamazon.com/news/aws/aws-cloud-region-saudi-arabia)
- Latency: [WonderNetwork, Riyadh](https://wondernetwork.com/pings/Riyadh) · [PingCloud, Saudi Arabia, Nov 2026](https://pingcloud.io/best-region-by-country/saudi-arabia/) · [PingCloud, Bahrain](https://pingcloud.io/best-region-by-country/bahrain/). Small samples: use them only as a hint

**Prices**
- [Fargate](https://aws.amazon.com/fargate/pricing/) · [Load balancing](https://aws.amazon.com/elasticloadbalancing/pricing/) · [VPC, IPv4 and NAT](https://aws.amazon.com/vpc/pricing/) · [CloudFront plans](https://aws.amazon.com/cloudfront/pricing/) · [CloudFront pay-as-you-go](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/) · [WAF](https://aws.amazon.com/waf/pricing/)
- [ElastiCache](https://aws.amazon.com/elasticache/pricing/) · [DynamoDB](https://aws.amazon.com/dynamodb/pricing/on-demand/) · [SES](https://aws.amazon.com/ses/pricing/) · [RDS for PostgreSQL](https://aws.amazon.com/rds/postgresql/pricing/) · [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/) · [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [Systems Manager](https://aws.amazon.com/systems-manager/pricing/) · [Budgets](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/) · [Free Tier](https://aws.amazon.com/free/)

**Behaviour and limits**
- ECS: [stop timeout](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) · [Fargate maintenance](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-maintenance.html) · [Express Mode](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-overview.html)
- [App Runner availability change](https://docs.aws.amazon.com/apprunner/latest/dg/apprunner-availability-change.html) · [API Gateway WebSocket limits](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-execution-service-websocket-limits-table.html)
- ALB: [target groups and stickiness](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-target-group-attributes.html) · [path rewrites](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/rule-transforms.html) · [limits](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-limits.html)
- Valkey: [serverless design](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.corecomponents.html) · [supported commands](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/SupportedCommands.html)
- CloudFront: [flat-rate plans](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html) · [WebSockets](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/distribution-working-with.websockets.html) · [VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html) · [quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) · [edge locations](https://aws.amazon.com/cloudfront/features/)
- Domain and mail: [certificate checks](https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html) · [SES records per Region](https://docs.aws.amazon.com/general/latest/gr/ses.html)
- GitHub: [environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) · [OIDC with AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws) · [image signatures](https://docs.github.com/en/actions/concepts/security/artifact-attestations)
- Discord: [networking and cookies](https://docs.discord.com/developers/activities/development-guides/networking) · [local development and URL mapping](https://docs.discord.com/developers/activities/development-guides/local-development)
- [Socket.IO Redis adapter](https://socket.io/docs/v4/redis-adapter/) · [Terraform S3 state locking](https://developer.hashicorp.com/terraform/language/backend/s3)
