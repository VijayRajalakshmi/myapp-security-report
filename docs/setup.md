# Development setup

Needs Node.js 24.7+, Python 3.12+ and Docker with Compose.

```
npm install
npm run setup:python
npm run env:init
```

`env:init` writes `.env` with random local passwords. Run it again after an update: it adds missing settings and never
changes existing ones.

## Run

```
npm run dev:infra      # PostgreSQL on 5433, Redis on 6380 (first run downloads both images)
npm run db:migrate
npm run user:create -- you@example.com admin "Your Name"
npm run dev:api        # http://127.0.0.1:4000/health/ready
npm run dev:worker     # in a second terminal
npm run dev:mobile     # in a third terminal
```

`user:create` prints a temporary password once. You choose your own at first sign-in. There is no open registration: an
administrator creates the other accounts through `POST /v1/users`, or with the same command. The role is `admin`,
`analyst` or `viewer`.

### Connect a phone without a password

```
npm run connect              # or: npm run connect -- <email>, if there are several accounts
```

Scan the QR code with the phone's camera and tap "Open the app". The code works once, for 10 minutes, and a new one
replaces it. If there is no account yet, this creates an administrator. Run it again when this computer's address
changes. The API must run with `API_HOST=0.0.0.0`, and both devices must be on the same network.

Uploaded APKs are kept in `var/storage`, which Git ignores, and deleted after `APK_RETENTION_DAYS`.

The app reaches the API at `http://10.0.2.2:4000` from the Android emulator. For a physical phone, set
`EXPO_PUBLIC_API_URL` to this computer's address and `API_HOST=0.0.0.0`, on a trusted network only.

### On the Android emulator with Expo Go

Expo Go runs the app without building it. Install the version that matches the project's Expo SDK (58), start an
emulator, then run `npm run dev:mobile` and press `a`. With only a few GB of memory free, start the emulator with
`-no-window -memory 2048` or close other programs first.

Expo Go is a stand-in: it does not test the installable app, its permissions or its HTTPS-only rule.

### Installable test version

The "Test APK" workflow on GitHub builds an APK when a tag starting with `test-apk-` is pushed, or when started by hand
from the Actions page. The APK is attached to the run as a download for 14 days.

It is called "APK Analyzer TEST" and accepts `http://` servers, so passwords can cross the network unencrypted: use it
only on a trusted network. It is signed with React Native's public debug key, so never distribute it as the real app.

To sign in on a phone, see "Connect a phone without a password".

## Look at the screens without a phone

The real API has no findings or reports to show yet. To see those screens filled in, start a small server with **invented sample data** and open the app in a browser:

```
npm run preview:server
npm run preview:web      # in a second terminal, then open http://localhost:8081
```

On the sign-in screen, set the server address to `http://localhost:4099` and sign in with any email and password. Nothing shown there is a real scan. The
browser version exists only for this preview; the product is the Android app.

## Check

```
npm run check                                    # lint, types and tests for everything
npm run bundle:check -w @apk-analyzer/mobile     # full Android JavaScript bundle
```

Tests need no Docker: migrations run against PGlite, which is PostgreSQL compiled to WebAssembly.

Python types are checked with Pyright, which runs on Node. mypy was tried first, but the Windows Application Control
policy on the development PC blocks its compiled library.

## Changing things

- **Shared contract:** edit `packages/shared/src`, run `npm run schema:generate`, then update
  `services/analyzer/src/apk_analyzer/models.py`. Tests fail if they disagree.
- **Database:** add a new numbered file in `packages/db/migrations`. Never edit one that has been applied.
- **Feature status:** update `packages/shared/src/features.ts` in the change that ships the feature.

## Current limits

- The worker runs the analyzer as an ordinary process without isolation, and refuses to start with
  `NODE_ENV=production`. No APK content is parsed yet.
- The API has no HTTPS of its own, so passwords would cross the network unencrypted. Keep it on `127.0.0.1` or a
  trusted network until Phase 7 adds the proxy.
- Accounts have no management screen in the app, and there is no "forgot password" email. An administrator resets
  passwords through `POST /v1/users/:id/reset-password`.
