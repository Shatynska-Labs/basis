## ADDED Requirements

### Requirement: A signed-in caller's Health Connect records are ingested

The API SHALL accept `POST /health-connect/records` from a caller with a valid session, with a JSON object holding any of the arrays `stepsDailyTotals`, `heartRate`, `exerciseSessions`, and `sleepSessions`. It SHALL translate every element into a metric record of the caller with source `health_connect`, store them, and answer `204` with no body. Keys it does not know SHALL be ignored.

#### Scenario: Elements take the client library's shapes

- **WHEN** a signed-in user posts records exactly as `react-native-health-connect` 4.1.3 returned them in the recorded fixture, and step daily totals as `{ startTime, endTime, count }` with an offset on both instants
- **THEN** the response is `204`

#### Scenario: Records of every type are stored for the caller

- **WHEN** a signed-in user posts a step daily total, a heart-rate record, an exercise session and a sleep session taken from the recorded fixture
- **THEN** the response is `204` with no body, and the user has exactly one `steps`, one `heart_rate`, one `workout` and one `sleep` record, each with source `health_connect`

#### Scenario: An empty request stores nothing

- **WHEN** a signed-in user posts `{}`
- **THEN** the response is `204` and no record is stored

#### Scenario: Records belong to their caller

- **WHEN** user A posts a heart-rate record and user B reads their metric records over its interval
- **THEN** B's records do not include it

### Requirement: The ingestion refuses a malformed request whole

A body that is not a JSON object, one of the four members that is not an array, an element missing a field the translation reads, an instant that is not an ISO date-time, a count or beats per minute that is not a non-negative integer, or an interval record or sleep stage whose end is before its start SHALL be answered `400`, and nothing of the request SHALL be stored. Without a valid session the route SHALL be answered `401`, as every non-public route is, storing nothing.

#### Scenario: One malformed element refuses the request

- **WHEN** a signed-in user posts two valid heart-rate records and an exercise session without `exerciseType`
- **THEN** the response is `400` and no record is stored

#### Scenario: An interval ending before it starts is refused

- **WHEN** a signed-in user posts a sleep session whose `endTime` is before its `startTime`
- **THEN** the response is `400` with `code` `metrics.invalid-health-connect-record`, and no record is stored

#### Scenario: A negative count is refused

- **WHEN** a signed-in user posts a step daily total with `count` `-1`
- **THEN** the response is `400` and no record is stored

#### Scenario: Records without a session are refused

- **WHEN** records are posted with no `Authorization` header
- **THEN** the response is `401` and no record is stored

### Requirement: A request is stored whole or not at all

Where storing any record of a request fails, none of the request's records SHALL be stored, however many records it holds.

#### Scenario: A large request failing in storage stores nothing

- **WHEN** a signed-in user posts 2,500 heart-rate records and storing one of them fails in the database
- **THEN** the response is `500` and none of the 2,500 records is stored

### Requirement: A record is stored once per source record

Each metric record SHALL be identified by its user, its source and its source record identifier: a Health Connect record's `metadata.id`, or `steps-daily:<date>` for a step daily total, where the date is the local date of its `startTime`. A record sent again SHALL replace the stored one, unless both carry a modification time (`metadata.lastModifiedTime`) and the one sent is older than the one stored, in which case nothing changes.

#### Scenario: A resend does not duplicate

- **WHEN** a signed-in user posts the same exercise session twice
- **THEN** the user has one `workout` record for it

#### Scenario: A modified record replaces the stored one

- **WHEN** a heart-rate record is stored, and the same `metadata.id` is posted with a later `lastModifiedTime` and an added sample
- **THEN** the stored `heart_rate` record holds the added sample

#### Scenario: A stale resend changes nothing

- **WHEN** a sleep session is stored with `lastModifiedTime` `2026-01-08T05:31:07Z`, and the same `metadata.id` is posted with `lastModifiedTime` `2026-01-08T05:00:00Z` and different stages
- **THEN** the stored `sleep` record keeps the stages of the first

#### Scenario: A day's step total is replaced as it grows

- **WHEN** a daily total of `2026-01-05T00:00:00+02:00` to `2026-01-06T00:00:00+02:00` with count `1200` is posted, then the same day with count `2411`
- **THEN** the user has one `steps` record for `2026-01-05`, with value `2411`

#### Scenario: The same identifier for two users is two records

- **WHEN** users A and B each post an exercise session with `metadata.id` `ExerciseSession-1`
- **THEN** each has their own `workout` record

### Requirement: Duplicates within a request are collapsed

Of the elements of one request with the same identifier, the one with the latest modification time SHALL be kept, else the last.

#### Scenario: Duplicates within a request are collapsed

- **WHEN** one request holds two heart-rate elements with the same `metadata.id`, the second with the earlier `lastModifiedTime`
- **THEN** the response is `204` and the stored record is the first element

### Requirement: Steps come from daily totals

A step daily total SHALL become a `steps` record whose start and end are its instants, whose value is its count and whose payload holds `date`, the local date of its `startTime`. Step records SHALL NOT be stored, since the phone and Samsung Health count the same steps and Health Connect's daily totals de-duplicate them: a `steps` member is ignored like any unknown key, as is a `restingHeartRate` member.

#### Scenario: A daily total becomes a day's steps

- **WHEN** a daily total `{ "startTime": "2026-01-05T00:00:00+02:00", "endTime": "2026-01-06T00:00:00+02:00", "count": 2411 }` is posted
- **THEN** a `steps` record is stored with start `2026-01-04T22:00:00Z`, end `2026-01-05T22:00:00Z`, value `2411` and payload `date` `2026-01-05`

#### Scenario: Step records are ignored

- **WHEN** a signed-in user posts `{ "steps": [{ "count": 6 }] }`
- **THEN** the response is `204` and no record is stored

### Requirement: A daily total's instants carry their own offsets

Each instant of a step daily total SHALL carry the offset in effect at that instant in the device's zone, so the two offsets differ on a day a clock change falls in, and the stored record keeps both.

#### Scenario: A day with a clock change keeps both offsets

- **WHEN** a daily total `{ "startTime": "2026-03-29T00:00:00+02:00", "endTime": "2026-03-30T00:00:00+03:00", "count": 5000 }` is posted
- **THEN** a `steps` record is stored with start `2026-03-28T22:00:00Z`, end `2026-03-29T21:00:00Z` and payload `date` `2026-03-29`

### Requirement: Heart rate is stored as samples

A heart-rate record SHALL become a `heart_rate` record with the record's bounds, no value, and a payload holding `writer`, its `metadata.dataOrigin`, and `samples`, each `{ time, bpm }` from the record's `time` and `beatsPerMinute`, in the order received. Zone minutes SHALL NOT be computed at ingestion.

#### Scenario: Samples are kept

- **WHEN** a heart-rate record from `com.sec.android.app.shealth` with samples of 76 bpm at `2026-01-07T16:10:29.237Z` and 81 bpm at `2026-01-07T16:10:49.237Z` is posted
- **THEN** its `heart_rate` record's payload is `{ "writer": "com.sec.android.app.shealth", "samples": [{ "time": "2026-01-07T16:10:29.237Z", "bpm": 76 }, { "time": "2026-01-07T16:10:49.237Z", "bpm": 81 }] }`

### Requirement: Exercise sessions become workouts with a normalized type

An exercise session SHALL become a `workout` record with the session's bounds, its duration in whole seconds, rounded down, as value, and a payload holding `writer`, `exerciseType`, the Health Connect code, and `type`: `walking` for 79; `running` for 56 and 57; `strength` for 70, 81 and 13; `biking` for 8 and 9; `other` for every other code.

#### Scenario: A walk from the reference device

- **WHEN** an exercise session of type 79 from `2026-01-08T19:20:55.992Z` to `2026-01-08T19:34:48.177Z` is posted
- **THEN** its `workout` record has value `832` and payload `type` `walking` and `exerciseType` `79`

#### Scenario: An unknown code is kept as other

- **WHEN** an exercise session of type 999 is posted
- **THEN** its `workout` record has payload `type` `other` and `exerciseType` `999`

### Requirement: Sleep counts asleep stages only

A sleep session SHALL become a `sleep` record with the session's bounds, and as value the whole seconds, rounded down, covered by the stages sleeping (2), light (4), deep (5) and REM (6), clipped to the session; a session without stages SHALL count its whole length. Its payload SHALL hold `writer` and `stages`, each `{ stage, start, end }` with `stage` one of `unknown`, `awake`, `sleeping`, `out-of-bed`, `light`, `deep`, `rem`.

#### Scenario: Awake time is not counted

- **WHEN** a sleep session from 22:00Z to 23:00Z holds stages light 22:00–22:20, awake 22:20–22:30 and deep 22:30–23:00
- **THEN** its `sleep` record has value `3000` and three stages, the second `awake`

#### Scenario: A session without stages counts its length

- **WHEN** a sleep session from 22:00Z to 06:00Z with no stages is posted
- **THEN** its `sleep` record has value `28800`

### Requirement: Overlapping and unknown sleep stages

Time covered by overlapping asleep stages SHALL be counted once. A stage code outside 0 to 6 SHALL be `unknown`, which does not count as asleep.

#### Scenario: Overlapping and overhanging stages are counted once, within the session

- **WHEN** a sleep session from 22:00Z to 23:00Z holds stages light 21:50–22:30 and deep 22:20–22:40
- **THEN** its `sleep` record has value `2400`

#### Scenario: An unknown stage code is not asleep

- **WHEN** a sleep session from 22:00Z to 23:00Z holds stages light 22:00–22:30 and stage 9 22:30–23:00
- **THEN** its `sleep` record has value `1800` and its second stage is `unknown`

### Requirement: A request's contents are not logged

The API SHALL NOT write a request's body, or any value from it, to its logs, whether the request is stored, refused, or fails to be stored.

#### Scenario: A stored request leaves no trace of its values in the logs

- **WHEN** a signed-in user posts a heart-rate record whose `metadata.dataOrigin` is `com.example.marker`
- **THEN** the response is `204`, and no log entry contains `com.example.marker`

#### Scenario: A refused request leaves no trace of its values in the logs

- **WHEN** a signed-in user posts an exercise session without `exerciseType` whose `metadata.dataOrigin` is `com.example.marker`, or a sleep session ending before it starts with that `dataOrigin`
- **THEN** the response is `400`, and no log entry contains `com.example.marker`

#### Scenario: A request that fails to be stored leaves no trace of its values in the logs

- **WHEN** a signed-in user posts a heart-rate record whose `metadata.dataOrigin` is `com.example.marker` and storing it fails in the database
- **THEN** the response is `500`, an `error` entry is logged, and no log entry contains `com.example.marker`

### Requirement: The ingestion route accepts requests up to 10 MB

The API SHALL accept a JSON body of up to 10 MB at `POST /health-connect/records`, and SHALL answer a larger one `413`.

#### Scenario: A large request reaches the ingestion

- **WHEN** a signed-in user posts a valid request of 2 MB
- **THEN** the response has status `204`

#### Scenario: A request over 10 MB is refused

- **WHEN** a body of 11 MB is posted to `POST /health-connect/records`
- **THEN** the response has status `413`
