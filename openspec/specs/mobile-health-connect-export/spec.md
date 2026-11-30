# mobile-health-connect-export Specification

## Purpose

The mobile app's reading of Health Connect on the device: the read access it asks for, the seven days it reads of each type and Health Connect's daily step totals, and the one JSON document it hands to the share sheet without sending anything over the network.

## Requirements

### Requirement: The export asks for read access to the five types

When the user starts an export, the app SHALL request read permission for Steps, Heart rate, Exercise, Sleep and Resting heart rate, and for no write permission and no other type.

#### Scenario: The permissions requested

- **WHEN** the user starts an export
- **THEN** the app requests read access to exactly Steps, HeartRate, ExerciseSession, SleepSession and RestingHeartRate, and requests no write access

### Requirement: Health Connect must be available

When Health Connect is not available on the device, or cannot be initialised, the app SHALL say so and SHALL NOT request permissions, read or export.

#### Scenario: Health Connect unavailable

- **WHEN** the user starts an export on a device where Health Connect is not available
- **THEN** the app shows that Health Connect is not available, and nothing is read or shared

### Requirement: Each permitted type is read in full over the last seven days

For each of the five types the user granted, the app SHALL read every record whose interval falls within the seven days ending when the export started, following the page token until none is returned, and SHALL keep each record exactly as the library returned it.

#### Scenario: Records over several pages

- **WHEN** Health Connect returns Heart rate records in two pages, the first carrying a page token
- **THEN** the export holds the records of both pages for Heart rate, in the order returned

#### Scenario: The range read

- **WHEN** an export starts at a given instant
- **THEN** every type is read with a time range from seven days before that instant to that instant

### Requirement: Steps carries Health Connect's daily totals

When Steps is granted, the app SHALL also read Health Connect's step totals aggregated per local calendar day, from local midnight of the day holding the range's start to the range's end, and SHALL record a failure of those totals apart from the Steps records.

#### Scenario: Daily step totals

- **WHEN** Steps is granted
- **THEN** the export holds, beside the Steps records, Health Connect's step totals for each local calendar day from the range's first day to the export's own day, the last partial

#### Scenario: The totals fail

- **WHEN** reading the daily step totals throws an error and the Steps records were read
- **THEN** the export holds the Steps records with status `read`, and marks the daily totals as failed with that error's message

### Requirement: A type that cannot be read does not stop the others

A type the user did not grant SHALL be marked denied, and a type whose read fails SHALL be marked failed with the error's message; every other type SHALL still be read and exported.

#### Scenario: One type denied

- **WHEN** the user grants every type but Sleep
- **THEN** the export marks Sleep as denied, holds no Sleep records, and holds the records of the four other types

#### Scenario: One read fails

- **WHEN** reading Exercise throws an error
- **THEN** the export marks Exercise as failed with that error's message and holds the records of the other granted types

### Requirement: The export is one JSON document handed to the share sheet

The app SHALL write the export as one JSON document recording when it was made, the range read, and for each of the five types its status (`read`, `denied` or `failed`) and its records, and SHALL hand that file to the Android share sheet. It SHALL make no network request carrying health data, SHALL NOT sign in, and SHALL keep no copy of the records once the file has been handed over beyond the file itself.

#### Scenario: The document's shape

- **WHEN** an export completes with every type granted
- **THEN** the shared file parses as JSON holding the export's time, the range's start and end, and an entry for each of the five types with status `read` and its records

#### Scenario: Shared, not sent

- **WHEN** an export completes
- **THEN** the file is offered through the share sheet, and the app has called no network API (`fetch`) during the export
