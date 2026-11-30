# health-connect-fixtures Specification

## Purpose

Turning a Health Connect export from the device into an excerpt that may be committed to this public repository: a few records per type, timestamps shifted by whole days, identifiers replaced or removed, every field given a stated handling, and the document's own fields carried over.

## Requirements

### Requirement: An excerpt keeps a few records per type

Given an export and a count, the scrubbing tool SHALL write an excerpt holding, for each type the export read, at most that many of its records, taken in the export's order, and each type's status as the export recorded it.

#### Scenario: More records than the count

- **WHEN** an export holds 40 Heart rate records and the count is 5
- **THEN** the excerpt holds the first 5 Heart rate records

#### Scenario: A type not read

- **WHEN** the export marks Sleep as denied
- **THEN** the excerpt marks Sleep as denied and holds no Sleep records

### Requirement: Timestamps are shifted by whole days with their offsets kept

The tool SHALL shift every instant in the excerpt, including the export's time, its range and the daily step totals, by the same whole number of days, chosen so that, in UTC, the export's earliest instant falls in the week beginning Monday 2026-01-05 on the same weekday as before. It SHALL keep each timestamp's time zone offset and local time of day unchanged.

#### Scenario: A record crossing midnight

- **WHEN** the export's earliest instant is `2026-11-23T08:00:00Z` (a Monday) and a Sleep record starts at `2026-11-24T23:10:00+02:00` and ends at `2026-11-25T06:40:00+02:00`
- **THEN** in the excerpt that record starts at `2026-01-06T23:10:00+02:00` and ends at `2026-01-07T06:40:00+02:00`

#### Scenario: Intervals are preserved

- **WHEN** two records in the export start 3 hours and 12 minutes apart
- **THEN** they start 3 hours and 12 minutes apart in the excerpt

### Requirement: Identifiers are replaced and devices are not named

The tool SHALL replace each record's identifier with a synthetic one derived from its type and position, SHALL remove client record identifiers and any device manufacturer or model, and SHALL keep the writing application's package name and the device type, except that the per-device last segment of Health Connect's own step-counter package (`com.android.healthconnect.phone.<hash>`) SHALL be replaced with `device`.

#### Scenario: A record's metadata

- **WHEN** a record's metadata holds an id, a client record id, `com.sec.android.app.shealth` as its data origin, and a device of type watch with a manufacturer and a model
- **THEN** in the excerpt its id is synthetic, it has no client record id, its data origin is `com.sec.android.app.shealth`, and its device holds only the type watch

#### Scenario: Health Connect's own step counter

- **WHEN** a Steps record and a daily total name `com.android.healthconnect.phone.jd0000` as their data origin
- **THEN** in the excerpt both name `com.android.healthconnect.phone.device`, and `jd0000` appears nowhere

### Requirement: Every field has a stated handling

The tool SHALL hold, for each field path of each type and of the document, one handling: keep, shift, synthesize or drop. No path SHALL be kept without an entry saying so. The tool SHALL refuse an export holding a path with no entry, naming each such path and its type and writing nothing. Free-text and location fields SHALL be dropped.

#### Scenario: A field the tool does not know

- **WHEN** a Heart rate record carries a field the tool does not know
- **THEN** the tool exits with an error naming that field and Heart rate, and writes no excerpt

#### Scenario: Nothing personal survives

- **WHEN** an export's records carry known identifiers, a device manufacturer and model
- **THEN** none of those values appears anywhere in the excerpt

#### Scenario: Free text and location are dropped

- **WHEN** an Exercise record carries a title, notes and a route, and a Sleep record carries a title and notes
- **THEN** none of those fields, and none of their values, appears in the excerpt

### Requirement: The document's own fields are carried over

The excerpt SHALL hold the export's time and range, shifted; the library's name and version, kept; each `failed` type's message, kept; and Steps' daily totals in full, not limited by the count, each shifted.

#### Scenario: Daily totals and the document's fields

- **WHEN** an export holds eight daily step totals and the count is 5
- **THEN** the excerpt holds all eight totals with shifted instants, the export's shifted time and range, and the library's name and version unchanged
