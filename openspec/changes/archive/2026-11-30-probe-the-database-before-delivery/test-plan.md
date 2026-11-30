# Test plan: probe-the-database-before-delivery

Derived by `change-test-writer` from `specs/api-delivery/spec.md` (ADDED requirements only) before implementation. Read this before implementing; it is not an OpenSpec artifact, so `openspec instructions apply` does not list it.

## Files written

- `tools/delivery/src/probe-database.spec.ts`: `probeRequest`, `judgeProbe`, and the entry point run with `node` against a fake `ssh` first on `PATH`.
- `tools/delivery/src/delivery-files-probe.spec.ts`: static checks over `.github/actions/deliver-api/action.yml`, `.github/workflows/deploy.yml` and `.github/workflows/promote.yml`, each check also applied to inline fixtures that must fail (fixture-driven discriminators).

Selecting a test: `pnpm nx run delivery:test -- <file> -t "<describe> <it>"`, e.g. `pnpm nx run delivery:test -- src/probe-database.spec.ts -t "a refusing token"`. The names below are `<file> > <describe> > <it>`; `%s` stands for each `it.each` case.

## Baseline

Scoped to the `delivery` project (the only project the change's code and tests touch), before any test was written: `pnpm nx run delivery:test --skip-nx-cache` - 11 files, 209 tests, all passing.

After this pass: 13 files, 7 failed / 227 passed in what loaded, plus `probe-database.spec.ts`, which fails to load.

- `probe-database.spec.ts` fails as a whole with `Cannot find module './probe-database.ts'`: **target absent**. None of its assertions has executed; whether they discriminate is unverified until `probe-database.ts` exists. `delivery:typecheck` fails for the same reason (TS2307), which is expected until task 1.1.
- `delivery-files-probe.spec.ts`: its 18 discriminator tests pass (each check passes the well-formed fixture and fails every falsifying one). Its 7 repository checks are red on the property they assert: no step runs `probe-database` (`0 probe steps` / `no probe step`), no `probe-ssh-key` input, the workflows neither pass nor mention `BASIS_API_PROBE_SSH_KEY`, the first step admits an empty probe key. The same checks did find the tailnet step and a step delivering over `ssh` in the current action, so they read the real file. Each should go green as tasks 2.1 and 2.2 land.
- All 209 pre-existing tests still pass.

## Tests per task

- **1.1** (`probeRequest`, `judgeProbe`): `probe-database.spec.ts` > `the request`, `characters JSON would otherwise interpret`, `an empty database`, `a populated database`, `a refusing token`, `an answer that only contains a token`, `a failed probe`.
- **1.2** (entry point): `probe-database.spec.ts` > `the probe step delivers on empty or populated`, `the probe step refuses a refusing token`, `the probe step refuses an answer that only contains a token`, `the probe step refuses a failed probe`, `the probe is asked on standard input alone, with the probe key`, `the password is not printed`.
- **2.1** (action): `delivery-files-probe.spec.ts` > `the probe precedes delivery` (both), `the key reaches the probe through env` (both), `the deploy key does not probe`.
- **2.2** (workflows): `delivery-files-probe.spec.ts` > `both workflows pass the Environment's secret > %s passes secrets.BASIS_API_PROBE_SSH_KEY as probe-ssh-key and mentions it nowhere else` (deploy.yml, promote.yml).
- **3.x** (documentation): no tests; documentation is not tested in this project.

## Scenarios

12 scenarios in the delta specs; 12 accounted for below, all covered.

### Requirement: A delivery probes its database before delivering

1. **An empty database** - covered.
   - `probe-database.spec.ts > an empty database > judgeProbe delivers on status 0 and "empty"`
   - `probe-database.spec.ts > the probe step delivers on empty or populated > the entry point exits 0 when the probe prints empty`
2. **A populated database** - covered.
   - `probe-database.spec.ts > a populated database > judgeProbe delivers on status 0 and "populated" followed by a newline`
   - `probe-database.spec.ts > the probe step delivers on empty or populated > the entry point exits 0 when the probe prints populated`
3. **A refusing token** - covered (each of the four tokens).
   - `probe-database.spec.ts > a refusing token > judgeProbe refuses on status 0 and "%s", naming the token and what it means`
   - `probe-database.spec.ts > the probe step refuses a refusing token > the entry point exits 1 when the probe prints %s, naming it in an error`
4. **An answer that only contains a token** - covered (each of the six answers the scenario names).
   - `probe-database.spec.ts > an answer that only contains a token > judgeProbe refuses %s as not recognised`
   - `probe-database.spec.ts > an answer that only contains a token > judgeProbe refuses a token followed by two newlines as not recognised`
   - `probe-database.spec.ts > the probe step refuses an answer that only contains a token > the entry point exits 1 on %s, saying the answer was not recognised`
   - `probe-database.spec.ts > the probe step refuses an answer that only contains a token > the entry point does not echo the unrecognised answer %s`
5. **A failed probe** - covered.
   - `probe-database.spec.ts > a failed probe > judgeProbe refuses status %s whatever it printed (%j), naming the status`
   - `probe-database.spec.ts > a failed probe > judgeProbe refuses a null status as a probe that could not be run`
   - `probe-database.spec.ts > the probe step refuses a failed probe > the entry point exits 1 when ssh exits %s (printing %j), naming the status`
   - `probe-database.spec.ts > the probe step refuses a failed probe > the entry point exits 1 when ssh is killed, saying the probe could not be run`
6. **The probe precedes delivery** - covered.
   - `delivery-files-probe.spec.ts > the probe precedes delivery > .github/actions/deliver-api/action.yml probes the database after joining the tailnet and before every step delivering over ssh`
   - discriminators: `delivery-files-probe.spec.ts > the checks themselves discriminate > the order check fails a fixture with %s`, `the action checks pass a well-formed fixture`

"Nothing is delivered" in scenarios 3-5 is covered by the refusal (`deliver: false`, entry point exits 1, failing the step) together with scenario 6's ordering: a failed step before every step delivering over `ssh` stops the composite action before any of them runs.

### Requirement: The probe is asked about the migration history with the database password

7. **The request** - covered.
   - `probe-database.spec.ts > the request > is a JSON object whose password is the password and whose table is drizzle.__drizzle_migrations`
   - `probe-database.spec.ts > the probe is asked on standard input alone, with the probe key > ssh receives the request on standard input`
   - `probe-database.spec.ts > the probe is asked on standard input alone, with the probe key > nothing follows the destination on the command line, and no argument holds the password or the table`
   - `delivery-files-probe.spec.ts > the probe precedes delivery > .github/actions/deliver-api/action.yml's probe step takes the database password from database-password through its env` (discriminator: `the password check fails a probe step without the database password`)
8. **Characters JSON would otherwise interpret** - covered.
   - `probe-database.spec.ts > characters JSON would otherwise interpret > parsing the request gives back a password holding ", \ and a newline unchanged`
9. **The password is not printed** - covered at the entry point (see deliberately untested, below, for the step's own bash).
   - `probe-database.spec.ts > the password is not printed > when the probe answers %s, neither stdout nor stderr contains the password`

### Requirement: The probe key reaches a delivery from the Environment alone

10. **Both workflows pass the Environment's secret** - covered.
    - `delivery-files-probe.spec.ts > both workflows pass the Environment's secret > %s passes secrets.BASIS_API_PROBE_SSH_KEY as probe-ssh-key and mentions it nowhere else`
    - discriminators: `the workflow check passes a well-formed fixture`, `the workflow check fails a fixture with %s`
11. **The key reaches the probe through env** - covered.
    - `delivery-files-probe.spec.ts > the key reaches the probe through env > .github/actions/deliver-api/action.yml declares probe-ssh-key, interpolates it in no run body, passes it to the probe step's env, and to no other step but the first`
    - `delivery-files-probe.spec.ts > the key reaches the probe through env > .github/actions/deliver-api/action.yml's first step, before the tailnet, refuses an empty probe-ssh-key, naming it`
    - discriminators: `the probe key check fails a fixture with %s`, `the refusal check fails a first step that admits an empty probe key`
12. **The deploy key does not probe** - covered.
    - `delivery-files-probe.spec.ts > the deploy key does not probe > .github/actions/deliver-api/action.yml's probe step's env holds no other key, and the delivering step's env does not hold probe-ssh-key`
    - `probe-database.spec.ts > the probe is asked on standard input alone, with the probe key > ssh uses only the probe key, the host's known_hosts and batch mode`
    - discriminators: `the key separation check fails a fixture with %s`

## Assertion provenance

**Specified** (traces to the delta spec):

- `empty` and `populated` (status 0, at most one trailing newline) deliver; the four refusing tokens, the six named unrecognised answers, and any non-zero status refuse (`deliver: false`; entry point exit status non-zero).
- A refusal for a refusing token names the token; an unrecognised answer is reported as not recognised; a failed probe is reported as failed.
- The request parses to `password` and `table: drizzle.__drizzle_migrations`; a password with `"`, `\` and a newline survives; the request reaches `ssh` on standard input; neither the password nor the table appears in `ssh`'s arguments and nothing follows the destination; the password appears in neither stdout nor stderr.
- The action's ordering (tailnet < probe < delivering); `probe-ssh-key` in no `run:` body as `${{ }}`, in the probe step's `env:`, in no other step but the first; the first step refuses it empty, before the tailnet; the probe step's `env:` holds no deploy key; the delivering step's `env:` holds no probe key; each workflow passes `${{ secrets.BASIS_API_PROBE_SSH_KEY }}` as the probe key and mentions it nowhere else.

**Derived** (from the design, not the spec; reconsiderable, never as a repair):

- The exact reason strings and the `{ deliver: true, token }` / `{ deliver: false, reason }` shapes (design decisions 1, 2), including `The database probe failed (exit status <n>).`, `The database probe could not be run.` for a `null` status, and `The database probe's answer was not recognised.`.
- The entry point exits exactly `1` on refusal, prints `::error::<reason> Nothing was delivered.`, and prints `The database probe answered <token>.` on success (design decision 1). Output is checked over stdout and stderr combined, not on a particular stream.
- An unrecognised answer is not echoed (design decision 2), tested with `unpopulated` and `POPULATED`; and on a refusal the output does not claim `The database probe answered …`.
- `populated\n\n` is not recognised ("at most one trailing `\n` removed", design decision 1; the spec's "less one trailing newline" implies it).
- `JSON.parse(probeRequest(…))` equals exactly `{ password, table }` (no further keys).
- `ssh` arguments: `-i <PROBE_KEY_FILE>`, `-o IdentitiesOnly=yes`, `-o StrictHostKeyChecking=yes`, `-o UserKnownHostsFile=<KNOWN_HOSTS>`, `-o BatchMode=yes`, last argument `deploy@<DEPLOY_HOST>` (design decisions 1, 4).
- The probe step's `env:` `DATABASE_PASSWORD` is exactly `${{ inputs.database-password }}` (design decision 4).
- The refusal of an empty probe key names it as `probe-ssh-key`/`PROBE_SSH_KEY` (case and separator free), and the first step precedes the tailnet step (design decision 5).
- Identification rules the static checks rely on: the probe step is the one whose `run` contains `probe-database`; the tailnet step `uses: tailscale/…`; a delivering step is any other step whose `run` invokes `ssh` itself (not `ssh-keyscan`); the deploy key is any input other than `probe-ssh-key` whose name contains `key`.

**Deliberately untested:**

- The probe step's own bash body is not executed (writing the key with `umask 077`, `ssh-keyscan`), so "the password is not printed" is established for the entry point and by the static rule that the password reaches the step through `env:`, not for, say, a `set -x` in that body. Executing it needs `ssh-keyscan` and a host; the entry point is where the password is handled.
- The entry point with `DEPLOY_HOST`, `DATABASE_PASSWORD`, `PROBE_KEY_FILE` or `KNOWN_HOSTS` missing: no requirement states the behaviour; the first step already refuses missing inputs.
- "Without retrying": not tested directly. The fake `ssh` is not checked for being called exactly once; the requirement is satisfied structurally by a single `spawnSync`, and asserting a call count would be derived. Recorded so the absence is visible.
- The key reaching `ssh` through the file named in `PROBE_KEY_FILE` from the secret: the step writes it, which is not executed (above).

## Obsolete tests

Not applicable: the change carries only `ADDED` requirements, no `MODIFIED`, `REMOVED` or `RENAMED` delta, so no existing behaviour is superseded. No existing test in `tools/delivery/src/` was found to conflict with the new probe step (none restricts `database-password` to the rendering step alone).

## Unresolved project questions

1. **Backticks in the refusal messages.** Design decision 2's table shows `` `basis-api` ``, `` `infrastructure` ``, `` `docs/onboard-an-application.md` `` and `` `BASIS_API_DATABASE_PASSWORD` `` in code formatting; whether the backticks are part of the message is not stated. Assumption: either is acceptable; the tests compare with backticks removed. Depends: `probe-database.spec.ts > a refusing token > *`, `the probe step refuses a refusing token > *`.
2. **The deploy key's input name** is not in this change's artifacts or the current spec, and the action file was not read (it is the implementation under test). Assumption: it is an input other than `probe-ssh-key` whose name contains `key`. Depends: `delivery-files-probe.spec.ts > the deploy key does not probe > *`. If the deploy key reaches the action under a name without `key`, that check would pass without discriminating.
3. **How the delivering step is recognised.** Assumption: the step delivering to the host has a `run:` invoking `ssh` (as design's Context describes: pipes the files over `ssh`). Verified against the current action: the check finds one. Depends: `the probe precedes delivery > … before every step delivering over ssh`, `the deploy key does not probe > *`.
4. **Stack skill.** The library carries no TypeScript/Vitest skill; the tests follow the existing `tools/delivery/src` specs and the `testing` floor alone.

## Missing shared arrangement

The dispatch named `libs/shared/testing` (`@basis/shared-testing`); it was not read beyond its file listing (`boundaries.spec.ts`, `index.ts`, `lib/`), and per `AGENTS.md` it holds the Testcontainers PostgreSQL helpers and generic helpers only, with fakes of ports staying in the spec that uses them. No near-miss there was identified for the entries below.

1. **`runProbe`** (fake `ssh` + entry-point runner), declared in `tools/delivery/src/probe-database.spec.ts`. Stands in for: the host's probe behind `ssh` (the `deploy-probe` forced command), via a bash script named `ssh` first on `PATH` recording its arguments and standard input and answering with a given stdout and exit status (or killing itself). Used by: every test under `probe-database.spec.ts > the probe step …`, `the probe is asked on standard input alone, with the probe key`, `the password is not printed`. Near-miss in shared arrangement: none. Found in another test module: no (`render-env*.spec.ts` declare a similar `spawnSync` runner, `runCommand`, without a fake on `PATH`). Proposed home: none to propose - it is a fake of a host port specific to the delivery tool, which `AGENTS.md` keeps in the spec that uses it.
   - Disposition: **kept** local. It is a fake of a port (the host's probe behind `ssh`), and `AGENTS.md`'s Testing Strategy keeps such a fake in the spec that uses it until a change decides where fakes live; no other spec uses it.
2. **`Step`, `stepsOf`, `inputsOf`, `workflowSecretProblems`** (reading a workflow or composite action's steps and its secret passing), declared in `tools/delivery/src/delivery-files-probe.spec.ts`. Stands in for: a reader of GitHub Actions YAML. Used by: every test in `delivery-files-probe.spec.ts`. Near-miss in shared arrangement: none. Found in another test module: yes, `delivery-files-migrate.spec.ts` (`Step`, `stepsOf`, `workflowSecretProblems` for `BASIS_API_DATABASE_PASSWORD`) and `delivery-files-identity.spec.ts`; re-declared here, parameterised on the probe key, rather than imported. Proposed home: none in `libs/shared/testing` (it depends on `yaml` and is delivery-specific); a delivery-local test helper module would be the natural place if one is created.
   - Disposition: **kept** local. `libs/shared/testing` holds generic helpers only and depends on no workspace library, and no delivery-local helper module exists; creating one is a decision about the testing strategy, not this change's. The copies in `delivery-files-*.spec.ts` are the kind `docs/backlog/consolidate-spec-helpers.md` already records for consolidation, and this change's archive sweep names this copy there.
3. **`runFirstStepWithoutProbeKey`** (executes the action's first step with every input `x` but the probe key empty), declared in `tools/delivery/src/delivery-files-probe.spec.ts`. Stands in for: the composite action's runner for its first step. Used by: `delivery-files-probe.spec.ts > the key reaches the probe through env > …'s first step, before the tailnet, refuses an empty probe-ssh-key, naming it` and `the checks themselves discriminate > the action checks pass a well-formed fixture`, `the refusal check fails a first step that admits an empty probe key`. Near-miss in shared arrangement: none. Found in another test module: yes, `delivery-files-migrate.spec.ts` (`runFirstStepWithoutPassword`, fixed to `database-password`). Proposed home: as entry 2.
   - Disposition: **kept** local, for the reason given for entry 2; the sweep names it in `consolidate-spec-helpers` beside `runFirstStepWithoutPassword`.

## What implementation must make pass

All tests in `tools/delivery/src/probe-database.spec.ts` and `tools/delivery/src/delivery-files-probe.spec.ts`, with the 209 existing `delivery` tests staying green: `pnpm nx run delivery:test`.
