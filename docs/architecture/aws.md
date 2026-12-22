# Kammelhom on AWS: architecture and delivery plan

**Status: plan only. Nothing in this document is deployed.** Facts and prices were checked on 22 December 2026; sources are in [section 17](#17-sources).

| Label | Meaning |
|---|---|
| **Decided** | Set by the owner, or already true in the code |
| **Proposed** | My recommendation, waiting for the owner (see [section 15](#15-decisions-for-the-owner)) |
| **Not built** | Needs new code or infrastructure. Every AWS resource here is "not built" |

## 1. Summary

Kammelhom is a four-player card game run by one Node.js server. The server keeps every live table in memory, so the hard part of hosting it is not traffic. It is **releasing a new version without killing the matches being played**.

The proposed design:

- **Region:** Europe (Frankfurt). The AWS Regions nearest to the players are damaged or not open yet.
- **Compute:** ECS on Fargate, behind an Application Load Balancer (ALB) and CloudFront.
- **Releases:** two slots, blue and green. New matches go to the new version while old matches finish on the old one.
- **Data:** PostgreSQL on RDS for accounts, rankings and a small "which slot owns this room" directory.
- **Accounts:** separate AWS accounts for dev and prod. Only developers can open dev.
- **Delivery:** one push to `main` tests, builds one image, deploys it to dev, tests it there, then sends the same image to prod.
- **Cost:** about **$67 a month** for the student variant, about **$339** for the full production variant, before tax.

Accounts, matchmaking and ranking are designed in [accounts-and-ranked.md](accounts-and-ranked.md). This document covers where they run.

### What is decided, proposed and missing

| Item | State |
|---|---|
| AWS only, separate dev and prod, one push does everything, Terraform | Decided |
| One container serves the client, the API and Socket.IO | Decided, already in the code |
| Rooms and timers live in process memory | Decided for now, already in the code |
| Region, Fargate, two slots, PostgreSQL, dev gate, account layout | Proposed |
| Draining, room directory, metrics, database storage, crash recovery | Not built (application code) |
| All AWS resources and deployment workflows | Not built |

## 2. What the current code means for hosting

These points come from reading the repository. They drive the design.

| Today | Consequence |
|---|---|
| `RoomManager` holds rooms, seats and timers in a `Map` | A match can only continue in the process that started it |
| On `SIGTERM` the server closes every connection and exits | A plain rolling deploy ends every match |
| A player who disconnects mid-match keeps the seat | Reconnecting already works, if the player reaches the same process |
| Room codes are four digits, unique only inside one process | Two processes can create the same code, so a shared directory is needed |
| The lobby list is built from one process's rooms | With two processes, each would show only its own rooms |
| Accounts are one JSON file on local disk | Fargate disks are temporary, so accounts must move to a database first |
| `VITE_DISCORD_CLIENT_ID` can be set at image build time | Leave it empty. The client already falls back to `/api/config`, so one image can serve both dev and prod |
| Art files such as `/assets/cards/*.webp` have fixed names but a one-year `immutable` cache | A changed picture needs a new file name, or players keep the old one |
| API limits count per address (`limitByAddress`) | Requests from Discord may share proxy addresses, so many players could share one limit. This must be tested |
| `Sessions` accepts one signing secret | Rotating the secret signs everyone out. Accept "current and previous" before rotating, until database sessions from the accounts plan replace it |

## 3. Region

| Region | Latency from Saudi Arabia (third-party, indicative) | Fargate Arm price per vCPU-hour | State on 22 Dec 2026 | Verdict |
|---|---|---|---|---|
| Bahrain `me-south-1` | About 112 ms Riyadh to Manama in one public test | $0.04208 | AWS said on 15 Sep 2026 that it cannot restore resources held only in this Region; next update expected early 2027 | **Do not use** |
| UAE `me-central-1` | Azure and Oracle in Dubai: 33 ms | $0.04208 | One of three zones (`mec1-az2`) cannot be restored; work on the others continues | **Do not use** |
| Saudi Arabia | Other clouds in Riyadh: 16 to 25 ms | Not published | Announced for December 2026. Not in the AWS Regions list when checked, and no launch notice found | **Move here later** |
| Frankfurt `eu-central-1` | About 92 ms from Riyadh | $0.03725 | Normal, enabled by default | **Proposed** |
| Milan `eu-south-1` | 71 to 80 ms | $0.03886 | Normal, must be enabled first | Runner-up |
| Mumbai `ap-south-1` | Unclear: 211 ms from Riyadh in one test, about 37 ms from Bahrain in another | $0.02383 | Normal, enabled by default | Test it: cheapest, but routing varies |

**Why Frankfurt.** Turns last 10 seconds or more, so a delay near 100 ms is noticeable but does not decide games. A Region that works matters more than 20 ms. Frankfurt has every service in this plan and needs no opt-in. CloudFront also has edge locations in Riyadh and Jeddah, so static files are served from inside the country and TLS starts there.

**What would change this.** Stage 0 measures Frankfurt, Milan and Mumbai from real Saudi home and mobile connections. If one is at least 30 ms better at the 95th percentile, use it. When the Saudi Region opens, move after checking that Fargate, ALB, RDS and CloudFront VPC origins work there and what they cost. The Region is one Terraform variable, but moving still means copying data and changing DNS.

**Lesson from 2026.** Several zones in one Region failed together, and data held only there was lost. Prod backups are therefore copied to a second Region ([section 12](#12-backups-and-recovery)).

**Privacy.** The game stores Discord IDs, names and results outside Saudi Arabia. Check the Saudi Personal Data Protection Law rules on transfers before a public launch. This document is not legal advice.

## 4. Compute

| Option | WebSocket | Fit with rooms in memory | Verdict |
|---|---|---|---|
| **ECS on Fargate** | Yes, through ALB | Good. Task protection keeps a busy task alive for up to 48 hours | **Proposed** |
| ECS Express Mode | Uses an ALB, but AWS aims it at stateless web apps | Its automatic setup hides the routing we need to control | No |
| EC2 with Auto Scaling | Yes | Good, and cheap per CPU, but we must patch servers | Fallback if cost matters most |
| App Runner | Not evaluated | Closed to new customers | No |
| Lightsail | Not evaluated in detail | Simple, but teaches less and has weaker IAM and network control | No |
| Lambda + API Gateway WebSocket | Yes, up to 2 hours per connection, 10 minutes idle | Poor. Every move would load and save state, and timers would need another service | No: it means rewriting the server |

Fargate wins because it runs the existing container unchanged, has no servers to patch, and can protect a task while matches are running. The honest cost is the ALB, which is more expensive than the container at this size.

**Starting size:** 0.25 vCPU and 0.5 GB, Arm. This is a guess until the load test in stage 6. The image must be built for Arm, natively on GitHub's Arm runners.

## 5. System overview

```mermaid
flowchart TB
  B["Player in a browser"] --> CF
  D["Player in Discord"] --> DP["Discord proxy"]
  DP --> CF["CloudFront + WAF"]
  CF -- "/assets/*" --> S3["S3: static files, old and new versions"]
  CF -- "pages, /api, /r/blue, /r/green" --> ALB["Application Load Balancer"]
  ALB -- "/r/blue/* and default" --> BL["Blue slot: ECS Fargate"]
  ALB -- "/r/green/*" --> GR["Green slot: ECS Fargate"]
  BL --> DB[("PostgreSQL: accounts, rankings, room directory")]
  GR --> DB
  BL --> CW["CloudWatch logs, metrics, alarms"]
  GR --> CW
  BL --> DAPI["Discord API: sign-in"]
  GR --> DAPI
```

The diagram shows blue as the active slot. Usually only one slot is running.

### How a player reaches the right table

1. The page asks `GET /api/route?room=1234`. For a new match it asks without a room.
2. The server reads the room directory in PostgreSQL and answers `{ "slot": "blue" }`. New rooms always get the active slot.
3. The client opens its socket at `/r/blue/socket.io`. The ALB sends that path to the blue slot.
4. On every reconnect the client asks again, then returns to its seat.

If the database is briefly down, the client tries the active slot and then the other one, so running matches can still be rejoined.

Routing needs no Redis and no cookies. Avoiding routing cookies matters because Discord runs the game in an iframe, where cookies need special settings (`SameSite=None; Partitioned`).

### Static files

- `/assets/*` comes from S3 through CloudFront, using Origin Access Control so the bucket stays private.
- The pipeline copies these files **out of the built image**, so there is still only one build.
- Old files stay for 30 days, so a page opened before a release still finds its scripts.
- `index.html` comes from the container. Changing the active slot therefore changes the page and the server together, with no cache clearing.

## 6. Matches during a deploy or a crash

### Planned release: drain (proposed, not built)

```mermaid
sequenceDiagram
  participant P as Pipeline
  participant A as ALB
  participant G as Green (new)
  participant B as Blue (old)
  participant U as Players
  P->>G: Start the new version in the idle slot
  P->>G: Smoke tests through a private test rule
  P->>A: Make green the default
  P->>P: Record green as active
  Note over U,G: New matches start on green
  Note over U,B: Running matches stay on blue
  B->>B: See it is not active, refuse new rooms
  P->>P: Watch alarms for 10 minutes
  alt Alarm fires
    P->>A: Make blue the default again
    B->>B: Accept new rooms again
  else Healthy
    B->>B: Turn on task protection for 90 minutes
    P->>B: Set desired count to 0
    B->>B: Last match ends, process exits
  end
```

Details that make this work:

- **Why not ECS's own blue/green deployment?** It moves all traffic at once. A player on an old match who loses Wi-Fi would reconnect to the new version, where the match does not exist. We need both versions reachable by name while the old one drains.
- **Task protection** stops ECS from ending the old task early. It must be on *before* the desired count drops, because ECS can refuse protection changes once more tasks are protected than wanted. The task then simply exits when empty, and ECS does not replace it.
- **Do not rely on `SIGTERM`.** Fargate allows at most 120 seconds after it. That is enough to save data, not to finish a match.
- **Time limit: 90 minutes** (proposed). Tables with no turn limit could last forever. Players get a warning 10 minutes before the end. An unfinished match is cancelled (`void`) and changes no rating.
- **Ranked queue.** The queue lives in memory, so only the active slot may run it. When a slot starts draining it closes its queue, and waiting clients join again on the new slot. Avoid releases during ranked hours.
- **Two releases close together:** the second waits until the idle slot is empty. An `urgent` option can skip the wait for security fixes, and will end matches.
- **Terraform and the pipeline must not fight.** Terraform creates the slots and rules. The pipeline owns the active slot, image version and desired count, which Terraform ignores.

### Crash

| | Today | After stage 8 |
|---|---|---|
| Container crashes | All its matches are lost. ECS starts a new one | The new task reloads each table from its last save |
| AWS retires the Fargate host | Same loss. AWS gives notice, 7 days by default, so we can release into the other slot first | Same as a planned release |
| A zone fails | Matches lost. ECS starts the task in the other zone. If the one-zone database was there too, restore it from backup (student variant) | With the two-zone database of the full variant, tables reload in the other zone |

Losing a match in a crash is acceptable at launch: the accounts plan marks it void and no rating changes.

**Saving tables (optional, stage 8).** Save each table to PostgreSQL after every trick and delete it when the match ends. Three rules make it safe:

1. **One owner.** Each save checks an owner and a version number, so two tasks can never run the same table.
2. **Versioned format.** If a new release cannot read an old save, it cancels the match instead of guessing.
3. **Secret data.** A save holds all four hands and the shuffle seed. Only the game's role may read it, and it is never logged.

The accounts plan voids a match when its server has sent no heartbeat for 2 minutes. A restored table must take over the match before then.

`MatchShuffle` must also remember how many random numbers it has used, or the restored deals would not match the published proof.

Draining comes first because releases happen every week, while crashes should be rare. Saving also helps releases, but does not replace draining: an old match may not be readable by new rules.

## 7. Scaling past one task

One task per slot is enough at first. **Scaling is needed when one of these is true at peak** (proposed limits, to confirm in the load test):

- CPU stays above 60%, or
- the Node event loop is delayed by more than 50 ms at the 99th percentile, or
- live rooms pass 350 (the code stops at 500), or
- losing every match in one crash has become unacceptable.

| Method | What it solves | What it does not solve |
|---|---|---|
| ALB cookie stickiness | Returns one browser to one task | Four friends can land on four different tasks. Cookies are also awkward inside Discord |
| Socket.IO Redis adapter | Sends messages to sockets on other tasks | Does not share rooms or timers, and still needs sticky sessions for long-polling |
| **Room routing (proposed)** | Sends all four players to the task that owns the table | Needs a directory, which we already have |

The slot design grows naturally. Each slot becomes several numbered cells, such as `/r/blue-1` and `/r/blue-2`, each a one-task service. New rooms go to the emptiest cell. An ALB allows 100 rules by default, far more than needed.

Redis becomes useful later for matchmaking queues or live presence, not for card play. Until then the lobby list can read the directory.

## 8. Network and edge

```mermaid
flowchart TB
  I["Internet"] --> CF["CloudFront + WAF"]
  subgraph VPC["VPC 10.x.0.0/16"]
    subgraph Z1["Zone A"]
      P1["Public subnet: ALB node, game task"]
      R1["Private subnet: PostgreSQL"]
    end
    subgraph Z2["Zone B"]
      P2["Public subnet: ALB node, spare capacity"]
      R2["Private subnet: PostgreSQL standby, full variant only"]
    end
    GW["Gateway endpoint: S3"]
  end
  CF -- "HTTPS, CloudFront addresses only" --> P1
  CF -- "HTTPS, CloudFront addresses only" --> P2
  P1 -- "PostgreSQL port, game tasks only" --> R1
  P1 --> GW
  P1 -- "outbound only" --> IGW["Internet gateway: ECR, Discord API"]
```

The database has no public address and accepts connections only from the game tasks.

### Avoiding the NAT gateway

A NAT gateway costs about $38 a month in Frankfurt plus data, more than four times the game container.

| | Student variant | Full variant |
|---|---|---|
| Tasks | Public subnet, public IPv4, **no inbound access except from the ALB** | Private subnets |
| Outbound | Internet gateway | One NAT gateway per zone in prod |
| ALB | Public, accepts only CloudFront | Internal, reached through a CloudFront VPC origin |
| Trade-off | One wrong security group rule could expose a task | About $84 more a month in prod |

IPv6 only, without NAT, does not work today: `discord.com` published no IPv6 address when checked, and sign-in needs it.

### Protecting the ALB in the student variant

1. The security group allows only AWS's managed list of CloudFront addresses.
2. CloudFront adds a secret header, and the ALB rejects requests without it. This stops someone pointing their own CloudFront at our ALB.

### CloudFront plan

The student variant uses CloudFront's **Free flat-rate plan** ($0, no overage charges): 1 million requests and 100 GB a month, WebSockets, five WAF rules, a certificate and DNS. Limits to know:

- No VPC origins (they need the $200 Business plan or pay-as-you-go) and no access logs.
- It is not available to accounts on the AWS Free Tier, and allows three free plans per account.
- CloudFormation supports it. I did not confirm native Terraform support, so Terraform may need to wrap a small CloudFormation stack.
- The plan must be cancelled before the distribution can be deleted.

The full variant uses pay-as-you-go, whose always-free allowance is 1 TB and 10 million requests a month, with WAF billed separately.

### TLS, domain and timeouts

- Route 53 hosts the domain in prod. `dev.<domain>` is a separate zone in the dev account.
- ACM issues free certificates: in `us-east-1` for CloudFront and in the game's Region for the ALB. Traffic is encrypted on both hops.
- The ALB closes idle connections after 60 seconds and CloudFront after 10 minutes. Socket.IO already pings every 25 seconds.
- Set `TRUST_PROXY=2` (CloudFront and ALB). Test that a fake `X-Forwarded-For` header is ignored.

### Rate limits

| Layer | Limit |
|---|---|
| WAF | A high limit per address to stop floods. It must be generous: mobile networks and Discord's proxy put many players behind one address |
| WAF | AWS managed rules, in count-only mode for the first week |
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

| Option | Browser | Discord Activity | Verdict |
|---|---|---|---|
| IP allow-list | Weak: home and mobile addresses change | Fails: requests come from Discord | No |
| VPN | Strong, but AWS Client VPN bills hourly | Fails: Discord cannot join a VPN | No |
| CloudFront signed cookies | Good, but we must build the login | Awkward | No |
| **ALB + Cognito login** | Strong, no app code, invite-only with MFA | Fails: the login redirect does not suit an iframe | **Yes, for browsers** |
| **Separate Discord app + allow-list** | Not applicable | Works | **Yes, for Discord** |

Dev therefore has two doors:

1. **`dev.<domain>`** requires a Cognito login at the ALB before any page or socket opens. Accounts are created by invitation only.
2. **`activity.dev.<domain>`** is for Discord. It uses a second Discord application that is never published, so it appears only to its owner and team members. The server then checks the Discord ID against a developer list before giving a session (not built). As an extra layer, Discord's URL mapping can point to a long random path, and the ALB refuses every other path. Whether Discord and the ALB handle this correctly for sockets must be tested in stage 4.

The pipeline enters through door 1 with a short-lived secret cookie checked by an ALB rule.

One accepted gap: dev files under `/assets/*` can be downloaded without a login. They are art and scripts from a public repository. Accounts, rooms and the API stay closed.

### Review tools

The accounts plan needs an admin tool for human reviews. It gets its own address, `admin.<domain>`, behind the same ALB and Cognito login pattern with required MFA, in a user pool separate from dev. The server also checks the reviewer's role on every action.

### Secrets

| Secret | Notes |
|---|---|
| Session signing key | Different in dev and prod. The same for both slots, so players stay signed in. Not needed after the move to database sessions |
| Database login | The game uses a limited database user, not the administrator. IAM login with short-lived tokens is preferred over a password |
| Discord client secret | One per Discord application |
| Origin header secret | Shared by CloudFront and the ALB |

Student variant: SSM Parameter Store `SecureString`, free for standard parameters. Full variant: Secrets Manager at $0.40 per secret, for planned rotation. ECS injects them when the task starts. Secrets never go into the image, GitHub or Terraform files. Terraform creates empty entries and a person fills them in once. The exception is the origin header secret: CloudFront and the ALB need its value, so it is stored in the Terraform state, which is encrypted and private.

### IAM roles

| Role | May do | May not do |
|---|---|---|
| Task role (the game) | Log in to the database as the game user, protect its own task, send metrics | Anything else |
| Execution role (ECS) | Pull the image, write logs, read the listed secrets | Read player data |
| `gha-plan` | Read, for Terraform plans | Change anything |
| `gha-deploy` | Push images and files, update the two services, change the slot rules | Edit IAM or data |
| `gha-infra` | Apply Terraform, under a permissions boundary | Create roles stronger than itself |

### GitHub to AWS without stored keys

GitHub gives each job a short-lived signed token (OIDC), and AWS swaps it for temporary credentials. Each deploy role trusts only one repository **and** one GitHub environment, `dev` or `prod`. The read-only `gha-plan` role also accepts pull requests from this repository, but not from forks.

GitHub changed the token format: repositories created after 15 July 2026 include numeric owner and repository IDs in the subject. Check which format this repository sends before writing the trust policy.

## 10. CI/CD: one push does everything

```mermaid
flowchart TB
  PR["Pull request"] --> T1["Checks: types, unit, integration, hidden cards"]
  T1 --> T2["Container and browser tests, Terraform plan"]
  T2 --> M["Push or merge to main"]
  M --> T3["All checks again"]
  T3 --> BI["Build one Arm image, scan it, sign it"]
  BI --> DD["Dev: apply Terraform, migrate, deploy"]
  DD --> DT["Dev: smoke, four-player match, reconnect, drain"]
  DT --> AP{"Prod approval"}
  AP --> CP["Copy the same digest to prod"]
  CP --> PD["Prod: apply Terraform, migrate, deploy to the idle slot"]
  PD --> SM["Smoke tests on the idle slot"]
  SM --> FL["Make it active, watch for 10 minutes"]
  FL -- "healthy" --> DR["Drain the old slot"]
  FL -- "alarm" --> RB["Return to the old slot"]
```

### Rules

- **Build once.** The image is identified by its digest, a hash of its contents. Prod receives a copy of the exact digest tested in dev. If one byte changed, the digest would differ. A dev administrator therefore cannot swap the image unnoticed.
- **Proof of origin.** GitHub signs the image. The prod job checks the signature and digest before deploying.
- **Approval.** GitHub's `prod` environment needs one click by default. Required reviewers are free for public repositories. Turning this off makes one push fully automatic.
- **Forks get no AWS access.** Pull requests from forks run tests only.
- **One deployment at a time** per environment, never cancelled halfway.
- **Pinned tools.** Pin actions to a commit. The current workflow installs `playwright@latest`; pin that too.

### Tests

| When | Test | State |
|---|---|---|
| Pull request | Types, engine rules, message checks, turn timers, hidden cards | Exists |
| Pull request | Container health, phone and desktop browser run | Exists |
| Pull request | Terraform format, validate, security scan and plan | Not built |
| Pull request | Database tests against a PostgreSQL container | Not built |
| Dev | Four clients finish a match over real WebSockets | Not built |
| Dev | One player disconnects and returns to the same seat | Not built |
| Dev | **Release during a match:** it finishes on the old slot while a new one starts on the new slot | Not built |
| Dev | Without a login, every dev page and socket is refused | Not built |
| Weekly in dev | Load test: how many tables fit in one task | Not built |
| Prod | Health, version, page load, one private bot match | Not built |

### Rollback

| Problem | Action |
|---|---|
| New task does not start | The ECS circuit breaker stops it. Players never saw it |
| Smoke test fails | Stop. The active slot was never changed |
| Alarm within 10 minutes of release | Pipeline makes the old slot active again, automatically |
| Problem found later | Run the workflow with the previous digest. No rebuild |
| Bad infrastructure change | Revert the commit and apply again |

During the watch period the old slot stays ready, so returning to it only changes routing.

### Database changes

Old and new versions run together for up to 90 minutes, so every change must work with both:

1. **Expand:** add the new field. Old code ignores it.
2. **Migrate:** run a one-off ECS task from the same image, using a separate database user and a lock so only one runs. Take a snapshot first in prod.
3. **Contract:** remove the old field in a *later* release.

Rolling back the application never rolls back data.

## 11. Data store

[accounts-and-ranked.md](accounts-and-ranked.md) recommends PostgreSQL. I compared the hosting side and agree.

| | PostgreSQL on RDS | DynamoDB |
|---|---|---|
| Cost at this size | About $17 a month (`db.t4g.micro`, 20 GB, one zone) | Under $1 |
| Network | Private subnets, security group | Free gateway endpoint, access by IAM |
| Good at | Transactions, unique rules, review questions nobody planned for | Lookup by key, expiring rooms |
| Weak at | Fixed cost, upgrades, connection limits | Each new kind of query needs an index |
| Sleeping dev | Can be stopped, but AWS restarts it after seven days | Nothing to stop |

**Recommendation: PostgreSQL, as the only database.** Ranking needs transactions, and reviewers need free-form queries. Using DynamoDB just for the room directory would add a second system for a few small rows.

**If $17 a month is too much, choose DynamoDB.** The student variant then costs about $47. This design still works because it assumes only that:

- the server reaches data through the interfaces in the accounts plan
- a match result is saved once, using its match ID
- no turn waits for the database.

This plan adds two small tables: `rooms` (code, slot, owner, expiry) and `runtime` (active slot). The room code is unique in the database, so two slots can never claim the same one. Each slot keeps a small connection pool, because both slots are connected during a release.

## 12. Backups and recovery

| Data | Protection |
|---|---|
| Accounts and rankings | RDS automatic backups with point-in-time recovery (14 days, 35 is the maximum) and deletion protection |
| Regional disaster | Weekly encrypted snapshot copy to a second Region |
| Terraform state | S3 with versioning and locking (`use_lockfile`) |
| Images | Keep the last 20 releases in ECR |
| Live tables | Not backed up until stage 8 |

**Targets (proposed):** lose at most 5 minutes of account data, and be back within 2 hours. After losing a whole Region, lose at most 7 days and be back within a day.

**Restore test, every three months:** restore to a new database instance in prod, compare counts and sample records, record the time taken, delete the copy. Deletion requests made after the backup must be applied again, as the accounts plan requires. A backup that has never been restored is only a hope.

## 13. Observability

Logs are JSON with a match ID, room, slot and version. They never contain cards, seeds, tokens or passwords. Keep 30 days in prod and 7 in dev.

| Metric (not built) | Why | Alarm |
|---|---|---|
| Live rooms and connected players | Load, and safe release times | No alarm |
| **Stuck tables** | A turn deadline passed over 15 seconds ago and nothing happened. Ignore tables without a turn limit | Any, for 2 minutes |
| **Matches lost** | The number this design exists to keep at zero | Any |
| Reconnect success | Routing problems appear here first | Under 95% for 10 minutes |
| Event loop delay | Shows overload before CPU does | Over 100 ms for 5 minutes |
| ALB 5xx, unhealthy tasks | Basic health | Over 1% for 5 minutes; any |
| Database storage, CPU credits, connections | A small instance runs out quietly | Under 20% storage or credits left; over 80% of connections |
| Results waiting to be saved | Matches finished but not recorded | Any, for 5 minutes |
| Drain time left | A release that will end matches | Under 10 minutes with rooms live |
| Failed Discord sign-ins | Discord problem or expired secret | Over 20% for 10 minutes |

- **Dashboard:** one per environment, with a line marking each release. CloudWatch gives three free.
- **Alerts:** SNS email. Only act-now alarms notify a person.
- **Outside view:** the full variant runs a scripted check every 5 minutes.
- **Budgets:** alerts at 50%, 80% and 100% of the monthly limit, plus a forecast alert, in each account. Budget alerts are free, but they arrive late and do not stop spending.

## 14. Cost

Frankfurt, US dollars, 730 hours a month, on-demand prices without tax or credits. Published AWS price data read on 22 December 2026.

**Unit prices:** Fargate Arm $0.03725 per vCPU-hour and $0.00409 per GB-hour · ALB $0.027 per hour and $0.008 per LCU-hour · public IPv4 $0.005 per hour · NAT gateway $0.052 per hour and per GB · RDS PostgreSQL `db.t4g.micro` $0.019 per hour ($0.037 in two zones) and gp3 storage $0.137 per GB-month ($0.274 in two zones) · logs $0.63 per GB · WAF $5 per ACL, $1 per rule, $0.60 per million requests.

### Student variant

Prod always on. Dev wakes on each push and sleeps at night, assumed 60 hours a month.

| Item | Prod | Dev |
|---|---:|---:|
| Fargate, one task, 0.25 vCPU and 0.5 GB | 8.29 | 0.68 |
| ALB with light traffic | 20.29 | 1.67 |
| Public IPv4: two for the ALB, one for the task | 10.95 | 0.90 |
| CloudFront Free plan with WAF | 0.00 | 0.00 |
| PostgreSQL, one zone, 20 GB (stopped while dev sleeps) | 16.61 | 3.88 |
| Logs, metrics, alarms | 2.15 | 0.45 |
| Images, files, DNS zone | 0.65 | 0.65 |
| **Total** | **about 59** | **about 8** |

**Together: about $67 a month**, plus the domain. With DynamoDB instead of PostgreSQL: about $47. With PostgreSQL and dev always on: about $117.

### Full production variant

| Item | Prod | Dev (always on) |
|---|---:|---:|
| Fargate, 0.5 vCPU and 1 GB: two tasks in prod, one in dev | 33.16 | 16.58 |
| NAT gateways with addresses: two in prod, one in dev | 84.26 | 42.11 |
| Internal ALB | 22.63 | 20.31 |
| CloudFront pay-as-you-go, inside the free allowance | 0.00 | 0.00 |
| WAF with five rules | 11.80 | 10.60 |
| PostgreSQL, 20 GB: two zones in prod, one in dev | 32.49 | 16.61 |
| Secrets Manager, four secrets | 1.60 | 1.60 |
| Logs, metrics, alarms | 14.30 | 8.00 |
| Scripted check every 5 minutes | 14.02 | 0.00 |
| Audit logs, GuardDuty, images (estimate) | 6.00 | 3.00 |
| **Total** | **about 220** | **about 119** |

**Together: about $339 a month.** Two prod tasks require the cells from section 7.

Usage-based lines are estimates. During a release both slots run, which adds about one cent an hour in the student variant.

### Spending less

- **Park it.** Remove the ALB and tasks between demos, and replace the databases with snapshots: a few dollars a month for snapshots, images and DNS.
- **Credits.** New AWS customers can get up to $200 over six months. An account on the Free Tier plan cannot use the CloudFront Free plan.
- **One EC2 server** (`t4g.small`, about $18 with its address and disk) replaces the ALB and Fargate, but loses managed draining, two zones and most of the learning value.

## 15. Decisions for the owner

| # | Decision | Recommendation |
|---|---|---|
| 1 | Region | Frankfurt now, confirmed by stage 0 measurements. Review Saudi Arabia after launch |
| 2 | Cost variant | Student, with the full variant as Terraform settings |
| 3 | AWS accounts | Three: management, dev, prod |
| 4 | Prod approval | One click at first. Automatic after about ten clean releases |
| 5 | Database | PostgreSQL, the same answer as the accounts plan. DynamoDB saves about $20 a month if cost matters more |
| 6 | Longest drain | 90 minutes, then cancel without affecting ranking |
| 7 | Is it acceptable to lose matches in a crash at launch? | Yes. They are void and change no rating. Do stage 8 only if the "matches lost" metric shows a need |
| 8 | Dev schedule | Wake on push, sleep at night |
| 9 | Domain name | Buy one in Route 53 or move an existing one. Needed by stage 3 |
| 10 | Browser play in prod | `DISCORD_ONLY` defaults to true in production. Keep it until website sign-in from the accounts plan exists |
| 11 | Monthly limit | $80 across all accounts for the student variant |

## 16. Building it

### Terraform layout (proposed)

```text
infra/
  bootstrap/          state bucket and GitHub OIDC, applied once per account
  org/                accounts, organization policies, Identity Center
  modules/
    network/          VPC, subnets, S3 endpoint, optional NAT
    edge/             CloudFront, WAF, certificates, DNS, static bucket
    load_balancer/    ALB, listener, slot rules, optional Cognito login
    game_service/     cluster, blue and green services, task roles
    data/             RDS PostgreSQL and backups
    observability/    logs, alarms, dashboard, budget
    ci_roles/         GitHub deployment roles
  envs/
    dev/              persistent/ and runtime/
    prod/             persistent/ and runtime/
```

- Dev and prod use the same modules with different settings, so dev is a real copy.
- `persistent` holds data, DNS, images and CloudFront. `runtime` holds the ALB and tasks. The sleep job also stops the dev database. Dev can then sleep without losing data.
- Each has its own state file, so a mistake in one cannot delete the other.

### Build order

Each stage ends with something that can be shown working. Run teardown from the folder named, against dev first. Read the plan before typing yes.

| Stage | Build | Finished when | Teardown |
|---|---|---|---|
| **0. Measure** | Latency tests from Saudi networks | Region confirmed with real numbers | Nothing to remove |
| **1. Foundations** | Accounts, Identity Center, budgets, state buckets, OIDC | A workflow gets temporary credentials with no stored key, and a test budget alert arrives | `terraform -chdir=infra/bootstrap destroy` (empty the state bucket first; closing accounts is manual) |
| **2. Make the app ready** | Steps 1 and 2 of the accounts plan, JSON logs, metrics, `/api/health` with version, empty Discord build value | All tests pass with a PostgreSQL container; restarting the game keeps accounts | Revert the commits |
| **3. Dev online** | Network, data, ALB, one slot, CloudFront | A match can be played at the dev address | `terraform -chdir=infra/envs/dev/runtime destroy` |
| **4. Lock dev** | Cognito, second Discord application, developer list | A stranger is refused, and a developer plays in both browser and Discord | `terraform -chdir=infra/envs/dev/runtime destroy` |
| **5. Pipeline to dev** | Build, scan, sign, deploy, tests | One push updates dev and a broken commit is stopped | Disable the workflow, then as stage 3 |
| **6. Slots and drain** | Room directory, `/r/<slot>` routing, task protection, load test | A release during a match does not interrupt it | As stage 3 |
| **7. Prod** | Same modules, approval, alarms, rollback, backups | A deliberately bad release rolls itself back, and a restore test passes | `terraform -chdir=infra/envs/prod/runtime destroy` |
| **8. Crash recovery (optional)** | Saved tables with one owner | Killing the task mid-match resumes the same cards | Turn off the setting; as stage 7 |
| **9. Grow** | Cells, full variant settings | The load test passes with two cells | Set the cell count back to 1 |

To remove an environment completely, destroy `runtime`, cancel the CloudFront plan, turn off deletion protection on purpose, then destroy `persistent`. **This permanently deletes player data.** Take a backup first.

### Main risks

| Risk | Response |
|---|---|
| Task protection behaves differently from the documents when the count is 0 | Prove it in stage 6 before prod exists |
| Discord's proxy changes headers, paths or addresses | Test every release in dev through a real Activity |
| CloudFront Free plan limits are exceeded | AWS does not bill extra but may slow delivery. Watch usage and move to the $15 plan |
| Too much to build for one student | Stages 0 to 5 are already a complete, explainable project |

### Explaining this in an interview

**In 30 seconds:** "It is a real-time card game whose matches live in server memory. A normal deploy would kill them. I run two versions side by side, send each player to the version that owns their table, and let the old one finish. One push tests, builds one image, proves it in dev and promotes the same image to prod."

Say "designed" until a stage is built, and "built" only for finished stages.

| Question | Short answer |
|---|---|
| Why not Lambda? | Games need timers and ordered moves in one place. Lambda would turn each move into loading and saving state |
| Why not just add Redis? | The Socket.IO adapter shares messages, not game state. The table still belongs to one process |
| Why Frankfurt for Saudi players? | Bahrain and the UAE lost capacity in 2026, and the Saudi Region was not open. A turn-based game can accept about 90 ms |
| Why public subnets? | It saves about $38 a month per NAT gateway. Inbound traffic is still limited to the ALB. The full variant uses private subnets |
| How do you know prod runs what you tested? | The same digest, and a signature check |
| What is the weakest point? | Until stage 8, a crash loses the matches on that task. No rating changes, and I measure how often it happens |
| What would you do with more money? | Private subnets with NAT, two cells, outside checks, then a second Region |

**AWS SAA topics covered:** multi-account design, VPC and endpoints, ALB routing, CloudFront origins, ECS, IAM roles and OIDC, RDS, backup targets, high availability and cost trade-offs.

## 17. Sources

All read on 22 December 2026. Prices come from the public data files that AWS's own pricing pages load, published between 3 and 22 December 2026.

**Region status**
- [AWS Regions list](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html) · [AWS Global Infrastructure](https://aws.amazon.com/about-aws/global-infrastructure/regions_az/) · [AWS Health Dashboard](https://health.aws.amazon.com/health/status) (could not be read automatically; check it by hand)
- [Help Net Security, 17 Sep 2026: Bahrain and UAE](https://www.helpnetsecurity.com/2026/09/17/aws-middle-east-outage-permanent-data-loss-bahrain-uae/) · [Amazon: Saudi Region announcement](https://www.aboutamazon.com/news/aws/aws-cloud-region-saudi-arabia)
- Latency: [WonderNetwork, Riyadh](https://wondernetwork.com/pings/Riyadh) · [PingCloud, Saudi Arabia, Nov 2026](https://pingcloud.io/best-region-by-country/saudi-arabia/) · [PingCloud, Bahrain](https://pingcloud.io/best-region-by-country/bahrain/). Small samples: use them only as a hint

**Prices**
- [Fargate](https://aws.amazon.com/fargate/pricing/) · [Load balancing](https://aws.amazon.com/elasticloadbalancing/pricing/) · [VPC, IPv4 and NAT](https://aws.amazon.com/vpc/pricing/) · [CloudFront plans](https://aws.amazon.com/cloudfront/pricing/) · [CloudFront pay-as-you-go](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/) · [WAF](https://aws.amazon.com/waf/pricing/)
- [RDS for PostgreSQL](https://aws.amazon.com/rds/postgresql/pricing/) · [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/) · [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [Systems Manager](https://aws.amazon.com/systems-manager/pricing/) · [Budgets](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/) · [Free Tier](https://aws.amazon.com/free/)

**Behaviour and limits**
- ECS: [task protection](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-scale-in-protection.html) · [stop timeout](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) · [blue/green](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-type-blue-green.html) · [Fargate maintenance](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-maintenance.html) · [Express Mode](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-overview.html)
- [App Runner availability change](https://docs.aws.amazon.com/apprunner/latest/dg/apprunner-availability-change.html) · [API Gateway WebSocket limits](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-execution-service-websocket-limits-table.html)
- ALB: [target groups and stickiness](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-target-group-attributes.html) · [login](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/listener-authenticate-users.html) · [path rewrites](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/rule-transforms.html) · [limits](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-limits.html)
- RDS: [stopping an instance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_StopInstance.html) · [point-in-time recovery](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html) · [backup retention](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_WorkingWithAutomatedBackups.BackupRetention.html)
- CloudFront: [flat-rate plans](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html) · [WebSockets](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/distribution-working-with.websockets.html) · [VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html) · [quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) · [edge locations](https://aws.amazon.com/cloudfront/features/)
- GitHub: [environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) · [OIDC with AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws) · [image signatures](https://docs.github.com/en/actions/concepts/security/artifact-attestations)
- Discord: [networking and cookies](https://docs.discord.com/developers/activities/development-guides/networking) · [local development and URL mapping](https://docs.discord.com/developers/activities/development-guides/local-development)
- [Socket.IO Redis adapter](https://socket.io/docs/v4/redis-adapter/) · [Terraform S3 state locking](https://developer.hashicorp.com/terraform/language/backend/s3)
