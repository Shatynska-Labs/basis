## ADDED Requirements

### Requirement: The caller's metric records can be read over an interval

`GET /metrics/records?from=<ISO>&to=<ISO>` SHALL answer `200` with `{ records }`, the caller's metric records whose start is at or after `from` and before `to`, ordered by start and then by metric, each as `{ metric, start, end, value, payload, source }` with instants in UTC and `end` and `value` `null` where absent. It SHALL require a session like every non-public route.

#### Scenario: Records in the interval are answered in order

- **WHEN** a user has a `steps` record starting `2026-01-04T22:00:00Z`, a `workout` starting `2026-01-08T19:20:55.992Z` and a `heart_rate` record starting `2026-01-12T06:00:00Z`, and requests `from=2026-01-05T00:00:00+02:00&to=2026-01-12T00:00:00+02:00`
- **THEN** the response is `200` with the `steps` and `workout` records, in that order

#### Scenario: Only the caller's records are answered

- **WHEN** user A has records and user B requests the same interval
- **THEN** B's response holds none of A's records

#### Scenario: Reading needs a session

- **WHEN** `GET /metrics/records` is requested without a valid session
- **THEN** the response is `401`

### Requirement: The interval is bounded

`from` and `to` SHALL be ISO date-times with an offset, `from` before `to`, and at most 31 days apart; otherwise the request SHALL be answered `400`.

#### Scenario: A missing bound is refused

- **WHEN** a signed-in user requests `GET /metrics/records?from=2026-01-05T00:00:00Z`
- **THEN** the response is `400`

#### Scenario: A reversed interval is refused

- **WHEN** `from` is `2026-01-06T00:00:00Z` and `to` is `2026-01-05T00:00:00Z`
- **THEN** the response is `400`

#### Scenario: An interval over 31 days is refused

- **WHEN** `from` is `2026-01-01T00:00:00Z` and `to` is `2026-02-02T00:00:00Z`
- **THEN** the response is `400`
