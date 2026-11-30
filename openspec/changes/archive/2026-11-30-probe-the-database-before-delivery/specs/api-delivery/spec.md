## ADDED Requirements

### Requirement: A delivery probes its database before delivering

Before anything is delivered to a host, each delivery SHALL ask that host's probe whether the `basis-api` database is present, and SHALL deliver only when the probe exits with status 0 and its whole standard output, less one trailing newline, is exactly `empty` or `populated`. Every other answer SHALL fail the delivery before anything is delivered, without retrying, with a message saying which answer it was.

#### Scenario: An empty database

- **WHEN** the probe exits 0 and prints `empty`
- **THEN** the delivery proceeds

#### Scenario: A populated database

- **WHEN** the probe exits 0 and prints `populated` followed by a newline
- **THEN** the delivery proceeds

#### Scenario: A refusing token

- **WHEN** the probe exits 0 and prints `window-open`, `unreachable`, `absent` or `credential-refused`
- **THEN** the delivery fails, naming that token and what it means, and nothing is delivered

#### Scenario: An answer that only contains a token

- **WHEN** the probe exits 0 and prints `unpopulated`, ` populated`, `populated populated`, `POPULATED`, `populated` followed by a second line, or nothing
- **THEN** the delivery fails, saying the probe's answer was not recognised, and nothing is delivered

#### Scenario: A failed probe

- **WHEN** the probe exits with a non-zero status, whether or not it printed `populated`
- **THEN** the delivery fails, saying the probe failed, and nothing is delivered

#### Scenario: The probe precedes delivery

- **WHEN** `.github/actions/deliver-api/action.yml` is read
- **THEN** a step probing the database comes after joining the tailnet and before the step that delivers to the host

### Requirement: The probe is asked about the migration history with the database password

The probe's request SHALL be one JSON object on its standard input holding `password`, the target's database password, and `table`, `drizzle.__drizzle_migrations`, and SHALL pass nothing on the command line. The password SHALL NOT appear in the delivery's output.

#### Scenario: The request

- **WHEN** the request is built for the password `n0t-a-real-pa55word`
- **THEN** it is a JSON object whose `password` is `n0t-a-real-pa55word` and whose `table` is `drizzle.__drizzle_migrations`

#### Scenario: Characters JSON would otherwise interpret

- **WHEN** the request is built for a password holding `"`, `\` and a newline
- **THEN** parsing the request gives back that password unchanged

#### Scenario: The password is not printed

- **WHEN** the probe step runs for the password `n0t-a-real-pa55word`, whatever the probe answers
- **THEN** neither its standard output nor its standard error contains `n0t-a-real-pa55word`

### Requirement: The probe key reaches a delivery from the Environment alone

Each delivery SHALL take the probe key from the secret `BASIS_API_PROBE_SSH_KEY` of the Environment it deploys in, pass it to the probe step only through that step's `env:`, and refuse before joining the tailnet when it is empty. The probe SHALL use only the probe key, and the delivery SHALL use only the deploy key.

#### Scenario: Both workflows pass the Environment's secret

- **WHEN** `.github/workflows/deploy.yml` and `.github/workflows/promote.yml` are read
- **THEN** each passes `${{ secrets.BASIS_API_PROBE_SSH_KEY }}` as the delivery's probe key, and neither mentions the secret elsewhere

#### Scenario: The key reaches the probe through env

- **WHEN** `.github/actions/deliver-api/action.yml` is read
- **THEN** the probe key input appears in no `run:` body as `${{ }}` text, reaches the probe step through its `env:`, reaches no other step but the first, and is among the inputs whose absence the first step refuses

#### Scenario: The deploy key does not probe

- **WHEN** `.github/actions/deliver-api/action.yml` is read
- **THEN** the probe step's `env:` does not hold the deploy key, and the delivering step's `env:` does not hold the probe key
