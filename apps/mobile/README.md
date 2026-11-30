# Mobile

Basis's Expo app for Android (ADR-0002). For now it has one screen, which exports the last seven days of Health Connect data from the device to a JSON file and hands it to the share sheet (`read-health-connect-on-the-device`). It sends nothing over the network.

It runs only as a development build, because Health Connect is a native module that Expo Go does not include.

## Link the project to EAS (once)

The EAS project belongs to the Expo account `shatynskas-team`. From `apps/mobile`, with the workspace's pinned `eas-cli`, log in and link:

```bash
pnpm exec eas login
pnpm exec eas init
```

It writes `extra.eas.projectId` into `app.json`. Commit that change; the ID is not a secret.

## Build and install the development APK

```bash
pnpm nx run mobile:eas-build -- --profile development --platform android
```

The build runs in EAS's cloud on the free plan, so it may queue. When it finishes, EAS prints a link and a QR code: open it on the phone and install the APK (allow installing from that source when Android asks).

Rebuild only when the native side changes: a dependency with native code, a permission, or `app.json`. JavaScript changes reach the installed build from the dev server.

## Run the dev server

```bash
cd apps/mobile && npx expo start --dev-client --tunnel
```

Open the installed Basis app on the phone; it connects to the dev server. `--tunnel` is needed because a phone usually cannot reach WSL 2's network directly.

## Export

Tap **Export the last 7 days**, grant the permissions Health Connect asks for, and choose where to share the file. The file is real health data: keep it outside this repository. `.gitignore` refuses `basis-health-connect-*.json` as a guard. `tools/health-connect-fixtures` turns it into an excerpt that may be committed.
