# Architecture

Status: Phase 3. This document describes the target design. Anything marked **(Phase N)** is designed but not built.

## Intent

Let an authorized user upload an Android APK, run static and dynamic security analysis on it, and get findings with
evidence, confidence, remediation and limitations.

- **Goals:** isolate untrusted APKs, keep an auditable record of who was authorized to test what, report honestly.
- **Non-goals:** analysing apps without authorization, certifying an app as safe, iOS, bypassing protections of
  third-party services.
- **Would count as failure:** an APK reaching the internet or our database, a failed scan that looks like a clean one,
  or a secret from an APK shown unredacted in a report.

## Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| Everything on one machine | Simplest, but MobSF + emulator + database need more memory than the dev PC has, and hostile code sits beside user data | Development only, without the heavy parts |
| **Control host + separate analysis host, joined by the queue** | One more machine to run; heavy and hostile work is kept away from user data | **Chosen** |
| Managed device farm / cloud sandbox | Least to operate, but APKs leave your control and Frida/network control is limited | Rejected |

## Components

```
 Android phone                CONTROL HOST                              ANALYSIS HOST (Ubuntu + KVM)
┌──────────────┐  HTTPS  ┌──────────────────────┐                 ┌───────────────────────────────────┐
│ apps/mobile  │────────▶│ services/api         │                 │ services/worker (trusted)         │
│ Expo / RN    │         │ auth, upload, reads  │                 │  takes jobs, launches sandboxes,  │
└──────────────┘         └───┬─────────┬────────┘                 │  validates and stores results     │
                             │         │                          └──┬─────────────┬──────────────────┘
                       ┌─────▼───┐ ┌───▼────┐    private link        │             │
                       │Postgres │ │ Redis  │◀──(WireGuard/TLS)──────┤     ┌───────▼────────────────┐
                       └─────────┘ │ BullMQ │                        │     │ services/analyzer      │
                             ▲     └────────┘                        │     │ one container per job  │
                             └───────────────────────────────────────┤     └───────┬────────────────┘
                       ┌─────────────────┐                           │     ┌───────▼───────┐ ┌──────▼───────┐
                       │ APK/report store│◀──────────────────────────┘     │ MobSF (Ph. 4) │ │Emulator (Ph5)│
                       └─────────────────┘                                 └───────────────┘ └──────────────┘
```

| Part | Responsibility | Never does |
|---|---|---|
| `apps/mobile` | UI for users | Holds server secrets, parses APKs |
| `services/api` | Authentication, roles, upload intake, enqueueing, reads, audit log | Unpacks or runs an APK |
| `services/worker` | Job lifecycle, sandbox launch, timeouts, validating results, persistence, cleanup | Parses an APK in its own process |
| `services/analyzer` | Orchestrates tools and normalizes findings | Sees database, Redis or user credentials |
| `packages/shared` | The scan, finding and job contract (Zod), exported as JSON Schema | |
| `packages/db` | SQL migrations and the migration runner | |

**Worker to analyzer contract.** One JSON document on stdin, one on stdout, versioned by `contractVersion`. The worker
treats the output as untrusted and validates it. The same contract works for a local process (development) and a
container (production), so the runner can change without touching the analyzer.

**Storage.** Files are addressed by a server-generated UUID key, never by the uploaded filename. Local disk on a single
host; with two hosts, an S3-compatible store with short-lived per-object credentials **(Phase 4)**.

**App to API contract.** `packages/shared/src/api.ts` defines every message the app uses. The app validates each
answer and shows an error rather than data it does not understand. Routes:

| Route | Purpose |
|---|---|
| `POST /v1/auth/login`, `/connect`, `/refresh`, `/logout`, `/change-password` | Session |
| `GET /v1/users/me` | Profile |
| `GET`, `POST /v1/users`, `PATCH /v1/users/:id`, `POST /v1/users/:id/reset-password` | Accounts (admin) |
| `GET /v1/audit-logs?cursor=` | Audit log (admin) |
| `POST /v1/apks` | Upload: multipart `authorization` JSON, then the `apk` file |
| `POST /v1/scans`, `GET /v1/scans?cursor=`, `GET /v1/scans/:id` | Start, list and follow scans |
| `GET /v1/scans/:id/findings`, `GET /v1/scans/:id/reports` | Results (findings answer 409 until an analysis succeeded, so not before Phase 4; reports Phase 6) |
| `GET /v1/reports/:id/file` | Report download **(Phase 6)** |

## Accounts and sessions

| Role | Can |
|---|---|
| `admin` | See all scans, upload, manage accounts, read the audit log |
| `analyst` | Upload and scan; see only their own scans |
| `viewer` | Read all scans; cannot upload |

- Accounts are created by an administrator with a temporary password, which must be replaced before anything else works.
- A phone can also sign in with a QR code from `npm run connect` on the server. It holds a random one-time code, valid
  for 10 minutes and stored only as a hash. The app shows the server's address and asks before connecting, because any
  website can open the same link.
- Access tokens last 15 minutes, but every request also checks the database, so signing out, disabling an account or
  changing a role applies immediately.
- Refresh tokens last 30 days, change on each use and are stored only as hashes. Using an old one again ends that
  session, because it may have been stolen. The app keeps its token in Android's Keystore-backed storage, tied to the
  server that issued it.
- If Redis is down, rate limits cannot be checked, so the API refuses requests instead of allowing them unlimited.
- Failed sign-ins are limited per account as well as per address. The trade-off: someone who knows an email address can
  temporarily block sign-in for that account.

## Data flow

1. The user signs in and states the authorization basis for the APK: owner, or written authorization with a reference.
2. The API streams the upload to quarantine with a size cap, computes SHA-256 while streaming, and checks the ZIP/APK
   structure without extracting it.
3. The API inserts the scan, its stages and an audit entry in one transaction, then enqueues a job holding IDs, the
   storage key and the hash. No file content or secrets go in Redis.
4. The worker re-checks authorization, copies the APK to a per-job directory, and the analyzer re-checks the hash.
5. Each stage runs in its own sandbox. Results are validated, secrets redacted, and findings stored.
6. Reports are rendered from stored findings only **(Phase 6)**.
7. The per-job directory and sandbox are destroyed whatever the outcome. APKs expire after a retention period.

## Scan lifecycle

```
queued ──▶ running ──▶ completed   every requested stage succeeded
   │          ├──────▶ partial     at least one succeeded, at least one did not
   │          ├──────▶ failed      nothing usable was produced
   └──────────┴──────▶ cancelled
```

- Stages are `intake → static → dynamic → report`. Each is `pending`, `running`, `succeeded`, `failed`, `skipped` or
  `not_implemented`, and a stage that did not succeed always carries a reason.
- Terminal scan states never change. A re-run is a new scan.
- **No findings is only meaningful for a stage that succeeded.** Clients show the stage status beside every count.
  A `not_implemented` or `failed` analyzer result has no `findings` field at all.
- Retries are for infrastructure failures only, with backoff and a limit. Invalid input and timeouts do not retry.
- If a worker dies, BullMQ detects the stalled job; a reaper removes leftover sandboxes **(Phase 4)**.
- The database is the source of truth. A reconciler runs every 5 minutes: it re-enqueues scans left `queued` if Redis
  loses a job, and fails scans whose worker disappeared.

## Isolation

### Static jobs (Phase 4)

One disposable container per job on the analysis host, using rootless Docker, with gVisor where compatible:
non-root user, read-only root filesystem, all capabilities dropped, `no-new-privileges`, default seccomp profile,
`--network none`, limits on memory, CPU, processes and time, size-limited `tmpfs` for scratch, and the APK mounted
read-only. The development Compose file already applies these flags to the analyzer container.

MobSF is a long-running service, so it cannot use `--network none`. It sits on an internal network with no route out,
reachable only by its orchestrator, and is recreated with empty storage on a schedule. Dependency vulnerability data is
fetched by a separate updater that never sees APKs.

The process that starts containers effectively controls that host. This is why the worker lives on the analysis host,
which holds no user database, and why the Docker socket is never mounted in the API or analyzer.

### Dynamic jobs (Phase 5)

- One emulator per job in its own network namespace, started from a clean read-only system image and discarded after.
- KVM is required. Only the emulator container gets `/dev/kvm`.
- A rootable image (AOSP or `google_apis`) is needed for Frida server. Play Store images do not allow root.
- ADB, Appium and Frida ports exist only inside the job's namespace.
- One dynamic job at a time per host by default.

### Network restriction

Default is **deny**. For a dynamic scan, traffic can leave only through a recording proxy, and only to hosts listed in
that APK's authorization record. Firewall rules on the host, outside the emulator, enforce it:

- private, link-local, loopback and cloud metadata addresses are always blocked, checked after DNS resolution
- DNS goes only to the job's resolver, which answers only for allowed hosts
- UDP/QUIC and everything not proxied is dropped and counted; blocked attempts are recorded as observations

## Security controls and where they land

| Control | Design | Phase |
|---|---|---|
| File validation | Size cap, magic bytes, manifest present, entry count and expansion ratio limits, path traversal check | 3, **built** |
| SHA-256 | On upload, re-checked by the analyzer | 1, 3, **built** |
| Authentication | Argon2id passwords, short access tokens, rotating refresh tokens stored as hashes | 3, **built** |
| Roles | `admin`, `analyst`, `viewer`; ownership checked on every object | 3, **built** |
| Audit log | Append-only table, written with the action | 1, 3, **built** |
| Rate limiting | Redis-backed, per user and IP; tighter for login and upload; concurrent scan quota | 3, **built** |
| Isolation and limits | As above | 4, 5 |
| Cleanup | `finally` cleanup, reaper, retention expiry (**expiry and abandoned uploads built**) | 3, 4 |
| Secret handling | Redacted in the analyzer before leaving the sandbox; evidence stores location and masked value | 4 |
| Production hardening | TLS, separate database roles, backups, monitoring, image scanning | 7 |

## Honest reporting

Every finding needs evidence, confidence, remediation and limitations; the schema rejects one without them. Every
completed result carries its overall limitations. Reports state which stages ran, tool versions and that automated
analysis cannot prove an app is safe or find every vulnerability.
