# Design

## Context

`deploy.yml` (staging) and `promote.yml` (production) both deliver through the composite action `.github/actions/deliver-api/action.yml`. That action refuses missing inputs, joins the tailnet, renders `.env`, checks what Compose resolves, then pipes `docker-compose.yml` and `.env` over `ssh` with the deploy key to the host's forced command, and waits for `/health` to name the commit. Its logic lives in `tools/delivery/src/*.ts`: Node scripts run as `node <file>.ts`, importing Node built-ins only, each exporting pure functions its spec tests and running only under `import.meta.main`.

The host's probe contract is `Shatynska-Labs/infrastructure` `docs/onboard-an-application.md` §4.5. The probe key's `authorized_keys` entry forces `/usr/local/bin/deploy-probe basis-api`, so nothing is sent on the command line. It reads one JSON object on standard input with `password` and `table`, an optionally schema-qualified identifier. It answers exactly one of six tokens on standard output, and exits 0 if and only if it printed one. The application's migration record is `drizzle.__drizzle_migrations` (`apps/api/src/migrate.ts`, `migrationsSchema: 'drizzle'`, drizzle's default table name), which holds a row once the baseline has been applied.

Both hosts declare `basis-api`'s probe public key (`infrastructure` `ansible/inventory/host_vars/main-{staging,production}.yml`). The operator checked the private halves' fingerprints against those declarations and stored them as `BASIS_API_PROBE_SSH_KEY` in each Environment on 2026-11-30.

## Goals / Non-Goals

**Goals:**

- No delivery reaches a host whose `basis-api` database is absent, whose password is stale, whose instance is unreachable, or which is in a declared maintenance window, and the job says which of these it was.
- The probe cannot be mistaken for success by a loose match or an unknown answer.

**Non-Goals:**

- Retrying, or waiting out a maintenance window (decision 3).
- Alerting on a refused delivery beyond the failed job.
- Probing from anywhere but a delivery, for example on a schedule.
- Production after `move-to-durable-data-storage`: that change narrows the probe to staging.

## Decisions

**1. One script, `tools/delivery/src/probe-database.ts`, with two pure functions and a thin entry point.** `probeRequest(password)` returns the request with `JSON.stringify({ password, table: 'drizzle.__drizzle_migrations' })`, so any character survives. `judgeProbe({ status, stdout })` returns either `{ deliver: true, token }` or `{ deliver: false, reason }`:

- A `status` other than `0`, including `null` (`ssh` could not be started or was killed by a signal), is a failed probe, whatever `stdout` holds.
- Otherwise, `stdout` with at most one trailing `\n` removed is compared for equality with the six tokens.
- `empty` and `populated` deliver. The four refusing tokens carry their own reasons.
- Anything else is not recognised.

The entry point reads `DEPLOY_HOST`, `DATABASE_PASSWORD`, `PROBE_KEY_FILE` (the private key's path) and `KNOWN_HOSTS` (the `known_hosts` file's path) from its environment, and runs `ssh -i "$PROBE_KEY_FILE" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$KNOWN_HOSTS" -o BatchMode=yes "deploy@$DEPLOY_HOST"`, found on `PATH`, with `spawnSync`, passing the request as `input`. It reads `stdout` and `status`, capturing stdout and letting stderr pass through, then prints `::error::<reason> Nothing was delivered.` and exits 1 on a refusal, or prints `The database probe answered <token>.` on success. The password reaches `ssh` only on standard input, and the script never prints the request. Testing the entry point against a fake `ssh` placed first on `PATH` covers the step's real path, including the exit status and the printed output, without a host. A bash `case` over the six tokens would also match the whole output, but a judgement in TypeScript is tested beside the other delivery tools and shares their form.

**2. Each refusal names the token and says what the operator does next**, after §4.5's table. The reason for a refusing token is `The database probe answered <token>: <message>`, with the message:

| Token                | Message                                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `window-open`        | A maintenance window is declared on the host; re-run once it ends.                                                                               |
| `unreachable`        | The shared PostgreSQL instance could not be reached; re-run, and raise it with the infrastructure repository if it persists.                     |
| `absent`             | The `basis-api` role or database does not exist; it needs re-provisioning (`infrastructure` `docs/onboard-an-application.md` §3.2), not a retry. |
| `credential-refused` | `BASIS_API_DATABASE_PASSWORD` was refused; rotate it through the same recipe.                                                                    |

A failed probe's reason is `The database probe failed (exit status <status>).`, since 255 is `ssh` itself failing, or `The database probe could not be run.` where `status` is `null`. An unrecognised answer's reason is `The database probe's answer was not recognised.`, without echoing it.

**3. No retry** (operator, 2026-11-30). The job fails at once and the operator re-runs it. A retry loop would hold the staging deploy's concurrency group through a maintenance window. `window-open` and `unreachable` are the only answers a retry could change, and both are rare.

**4. The probe runs right after joining the tailnet**, before `.env` is rendered. A refused probe then stops the delivery before anything is written, and the probe needs nothing the later steps produce. The probe step writes its key to `$RUNNER_TEMP/probe_key` with `umask 077`, separate from the deploy key's file, and runs `ssh-keyscan` for its own `known_hosts`. The `ssh` options match the delivery's (`IdentitiesOnly=yes`, `StrictHostKeyChecking=yes`), with `BatchMode=yes` so a prompt can never hang the job. The key reaches only that step's `env:`, as `PROBE_SSH_KEY`, and the first step's check for missing inputs. The step's `env:` also carries `DEPLOY_HOST` and `DATABASE_PASSWORD` from the action's inputs, and the step passes the two file paths to the entry point as `PROBE_KEY_FILE` and `KNOWN_HOSTS`.

**5. A new required input, `probe-ssh-key`.** Both workflows pass `${{ secrets.BASIS_API_PROBE_SSH_KEY }}`, as they pass the deploy key. The first step's list of required names gains `PROBE_SSH_KEY`, so a missing secret is refused before the tailnet is joined, naming it.

**6. Both hosts, until production moves.** Production's `basis-api` is in its shared instance today, so `promote.yml` probes too. `move-to-durable-data-storage` points production at a database the probe does not cover, and from then the probe would answer about the wrong database, so that change narrows the probe to staging. Its backlog entry is updated to say so (ADR-0014 already does).

## Risks / Trade-offs

- **A wrong key in an Environment** (the deploy key stored as the probe key, or the reverse) makes the probe fail with `ssh` refusing or the forced command differing → the operator checked the fingerprints before storing them. A failed probe names `ssh`'s exit status, and the first staging deploy after the merge shows it.
- **Every rollback is probed too**, because `promote.yml` runs `main`'s action → intended. A rollback into an absent database would fail in `migrate` anyway; now it fails earlier and says why.
- **The probe holds no lock**: the database could vanish between the probe and `migrate` → accepted. The window is seconds, and `migrate` still fails in that case.
- **`empty` delivers**: a database reset into an empty one is indistinguishable from a first deploy → that is §4.5's contract. `migrate` then rebuilds the schema, and the data was loss-tolerable by the shared instance's rule.
