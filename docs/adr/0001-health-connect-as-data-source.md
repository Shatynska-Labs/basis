# ADR-0001: Health Connect as the wearable data source

**Status:** accepted · **Date:** 2026-10-17

## Context

Steps, heart rate, workouts, and sleep must be obtained automatically from wearables; the reference device is a Galaxy Watch. Samsung Health has no public cloud API. The Samsung Health Data SDK requires a Samsung partnership to distribute an app; without approval it works only in developer mode.

## Decision

Read data from **Health Connect** on Android. Samsung Health syncs its data there (a toggle in Samsung Health settings). In Phase 0, use an existing bridge (HC Webhook, open source) to validate the data; afterwards, our own Expo client with `react-native-health-connect` and background sync. Health Connect access lives behind an anti-corruption layer in the `metrics` context.

## Alternatives considered

- Samsung Health Data SDK directly — requires a partnership, ties the product to one brand.
- Built-in Health Connect export (ZIP to cloud storage) — too slow for daily tracking.
- Aggregators (Terra, Sahha, Junction) — paid and unnecessary complexity.

## Consequences

- Independence from the wearable brand (Pixel Watch and others that write to Health Connect).
- No Samsung partnership needed.
  − Background reads require a separate permission; Samsung battery optimization may throttle sync.
  − The data set is limited to what Samsung writes to Health Connect (validate in Phase 0).

## Phase 0 findings

**Confirmed** on 2026-10-25 (`record-phase-0-findings`). HC Webhook closed whenever its type list was edited, so heart rate, sleep and exercise never reached the temporary intake; the findings come instead from the operator's inspection of Health Connect's own data view (Data and access, and each type's entries) on the reference device, covering about one week of data.

| Domain-model metric (§1) | Health Connect type | Observed                                                                                     | Writer         |
| ------------------------ | ------------------- | -------------------------------------------------------------------------------------------- | -------------- |
| `steps`                  | Steps               | present                                                                                      | —              |
| `hr_zone_minutes`        | Heart rate          | present; sample density not inspected                                                        | —              |
| `workout`                | Exercise            | present: 3 sessions in a week (2 walking, 1 running), each with exercise type, start and end | Samsung Health |
| `sleep`                  | Sleep               | present, with stages (light, deep, …; the full set not noted)                                | —              |
| `resting_hr`             | Resting heart rate  | not inspected                                                                                | —              |

A dash means the writer was not noted. An exercise session carries no heart rate: `hr_zone_minutes` is computed from the heart-rate records overlapping the interval.

**Single-read points** (record shapes, heart-rate sample density, resting heart rate, the writer per type, the full set of sleep stages): answered by the device read below.

## Device read findings

**Confirmed** on 2026-11-30 (`read-health-connect-on-the-device`), from one export of seven days (2026-11-23 to 2026-11-30) read on the reference device through `react-native-health-connect` 4.1.3. A scrubbed excerpt is `tools/health-connect-fixtures/recorded/reference-device.json`.

| Health Connect type | Records                                     | Shape                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Writer                    |
| ------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| Steps               | 537, and Health Connect's daily totals      | Interval records with a `count`. Health Connect's own step counter (`com.android.healthconnect.phone.<per-device hash>`, device type phone, recorded automatically) writes short intervals, mostly under a minute; Samsung Health writes one record per whole day, with no device. The two count the same steps: on 2026-11-26 their records sum to 12,632 against a daily total of 12,098, so steps come from Health Connect's daily totals, never from summing records (§1). | phone and Samsung Health  |
| Heart rate          | 303 records, 3,539 samples, from 2026-11-25 | A record holds 1 to 759 samples (`time`, `beatsPerMinute`). Density: about one sample every 20 seconds overnight, one every 3–4 minutes in the day, one per second in bursts.                                                                                                                                                                                                                                                                                                  | Samsung Health, no device |
| Exercise            | 3 sessions                                  | Exercise type 79 (walking), 12–17 minutes, no route, laps or segments; title and notes empty.                                                                                                                                                                                                                                                                                                                                                                                  | Samsung Health, no device |
| Sleep               | 4 sessions                                  | Stages 1 (awake), 4 (light), 5 (deep) and 6 (REM). No session for the night of 2026-11-27, and the last one ends after 1.4 hours.                                                                                                                                                                                                                                                                                                                                              | Samsung Health, no device |
| Resting heart rate  | none                                        | Absent over the week.                                                                                                                                                                                                                                                                                                                                                                                                                                                          | —                         |

Every record carries its instants in UTC with its zone offset beside them (`{ id: "+02:00", totalSeconds: 7200 }`); the daily totals' bounds are local date-times without an offset.

**Unverified**, owed by `sync-health-connect-from-the-mobile-app`, which needs sync over time: whether strength workouts are detected automatically or only when started on the watch (open question 2); whether resting heart rate is ever written; why a night's sleep is missing or cut short (the watch not worn, or sync latency); resend behaviour; and sync latency.
