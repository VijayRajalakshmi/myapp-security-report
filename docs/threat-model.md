# Threat model

Status: Phase 3. "Planned" mitigations are not in place yet; see the phase in [architecture.md](architecture.md).

## What we protect

User accounts and tokens; uploaded APKs (often confidential, unreleased code); findings (a map of weaknesses);
authorization and audit records; the hosts and the networks they sit on.

## Trust boundaries

| # | Boundary | Rule |
|---|---|---|
| 1 | Phone → API | Everything from a client is untrusted, including its claimed role and file metadata |
| 2 | API → database, Redis, storage | Private network, authenticated, least privilege |
| 3 | Control host → analysis host | The analysis host is assumed breachable; it gets only what a job needs |
| 4 | Worker → analyzer sandbox | The APK is hostile, so the analyzer's output is untrusted as well |
| 5 | Emulator → outside | Denied unless the host is in the authorization record |

## Threats

| Threat | Example | Mitigation | State |
|---|---|---|---|
| Malicious file | ZIP bomb, path traversal, parser exploit | Checks before extraction; parse only in a limited sandbox | Checks built; sandbox planned 4 |
| Sandbox escape | Kernel or runtime bug | Separate host, rootless, gVisor, no capabilities, patching | Planned 4, 7 |
| Malware reaches out | Command server, LAN scan, metadata endpoint | Default-deny egress enforced outside the guest | Planned 5 |
| Scanning without permission | User uploads someone else's app | Authorization record required by the database for every scan; audit entry; admin can disable the account | Built |
| Reading another user's scan | Guessing an ID | Random UUIDs plus ownership check per object | Built |
| Stolen session | Token theft | Short tokens, rotation with reuse detection, secure device storage | Built |
| Password guessing | Trying common passwords | Argon2id, limits per account and address, same answer for unknown emails | Built |
| Stolen connect code | Someone photographs the QR code | One use, 10 minutes, newest only, sign-in audited | Built |
| Malicious connect link | A website points the app at its own server | The app shows the address and asks first | Built |
| Forged results | Hostile APK influences analyzer output | Strict schema validation; output size cap; text escaped in UI and PDF | Validation and cap built |
| Credentials leak into sandbox | Analyzer reads `DATABASE_URL` | Analyzer gets a minimal environment | Built (local runner) |
| Secret exposed in report | Embedded API key printed in full | Redaction before results leave the sandbox | Planned 4 |
| Denial of service | Many huge uploads | Size caps, quotas, rate limits, timeouts | Built, except sandbox limits (4) |
| Tampering with history | Admin edits audit log | Append-only trigger; separate DB role; off-host copy | Trigger built; rest planned 7 |
| Supply chain | Compromised package or image | Lockfile, pinned digests, image scanning, SBOM | Lockfile built; rest planned 7 |
| False assurance | "0 findings" after a failed scan | Failed and unbuilt results cannot carry findings | Contract built |

## Limits we accept

- Someone who knows an email address can temporarily block sign-in for that account by guessing wrong passwords.
- We can record a claim of authorization, not prove it is true.
- Containers share the host kernel. gVisor and a separate host reduce the risk, not remove it.
- Apps may detect the emulator, a proxy or Frida and behave differently.
- Certificate pinning, native code, obfuscation, server-side flaws and code loaded later may go unseen.
- ARM-only apps may not run on an x86_64 emulator.
