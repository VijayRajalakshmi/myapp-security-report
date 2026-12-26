# APK Security Analyzer

Upload an Android APK you own or are authorized to test, and get security findings with evidence, confidence,
remediation and limitations.

> **Status: Phase 3 of 7. It cannot analyze anything yet.** You can sign in, upload an APK and submit a scan, but the
> scan ends as failed with "not implemented". Nothing returns sample findings.

| Phase | Scope | State |
|---|---|---|
| 1 | Architecture and repository structure | Built |
| 2 | React Native UI | Built; not yet tested on Android |
| 3 | Backend and authentication | Built |
| 4 | MobSF integration | Not started |
| 5 | Android emulator automation | Not started |
| 6 | Report generation | Not started |
| 7 | Security hardening and deployment | Not started |

## Layout

```
apps/mobile          Expo / React Native app (Android)
services/api         Express API
services/worker      BullMQ worker that runs analysis jobs
services/analyzer    Python analysis orchestration
packages/shared      Scan, finding and job types shared by all parts
packages/db          PostgreSQL migrations
infra/docker         Container images
docs                 Design and guides
```

## Documentation

- [Setup](docs/setup.md)
- [Architecture](docs/architecture.md)
- [Threat model](docs/threat-model.md)
- [Deployment outline](docs/deployment.md)
- [Development PC inspection](docs/environment.md)

## Limits

Automated analysis cannot prove that an app is safe and will not find every vulnerability. Only analyze apps you own
or have written permission to test.
# myapp-security-report
