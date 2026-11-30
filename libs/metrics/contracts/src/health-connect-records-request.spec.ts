// Derived from openspec/changes/ingest-health-connect-metrics/specs/health-connect-ingestion/spec.md
// ("A signed-in caller's Health Connect records are ingested", "The ingestion
// refuses a malformed request whole", "Steps come from daily totals") and
// design decision 2, before implementation. Provenance of each assertion is
// recorded in that change's test-plan.md; each test name carries it.
//
// `HealthConnectRecordsRequest` is the Zod schema design decision 9 places in
// `@basis/metrics-contracts`; it is assumed exported from this library's
// `src/index.ts` (an unresolved project question in test-plan.md). The same
// behaviour is observed over HTTP in
// apps/api/tests/integration/health-connect-ingestion.integration.spec.ts.
//
// The records are the recorded fixture's, as `react-native-health-connect`
// 4.1.3 returned them on the reference device. Its step daily totals are
// local date-times without an offset; as design decision 2 says the client
// will, these tests add the offset in effect on the device, +02:00 in
// January in its zone (the fixture's own records carry `+02:00`).
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { HealthConnectRecordsRequest } from './index.js';

// --- Declared locally (see "Missing shared arrangement" in test-plan.md) ---

type Json = Record<string, unknown>;

/** The recorded fixture, read as data from `tools/health-connect-fixtures/recorded/`. */
const fixture = JSON.parse(
  readFileSync(
    new URL(
      '../../../../tools/health-connect-fixtures/recorded/reference-device.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as {
  types: {
    Steps: {
      dailyTotals: {
        totals: {
          startTime: string;
          endTime: string;
          result: { COUNT_TOTAL: number };
        }[];
      };
    };
    HeartRate: { records: Json[] };
    ExerciseSession: { records: Json[] };
    SleepSession: { records: Json[] };
  };
};

/** The fixture as the client sends it: its daily totals with +02:00 on each instant. */
const fixtureRequest = () => ({
  stepsDailyTotals: fixture.types.Steps.dailyTotals.totals.map((total) => ({
    startTime: `${total.startTime}+02:00`,
    endTime: `${total.endTime}+02:00`,
    count: total.result.COUNT_TOTAL,
  })),
  heartRate: structuredClone(fixture.types.HeartRate.records),
  exerciseSessions: structuredClone(fixture.types.ExerciseSession.records),
  sleepSessions: structuredClone(fixture.types.SleepSession.records),
});

const firstOf = (records: Json[]) => structuredClone(records[0]) as Json;

// ---------------------------------------------------------------------------

describe('health-connect-ingestion: HealthConnectRecordsRequest accepts the client library’s shapes', () => {
  it('elements take the client library’s shapes: the recorded fixture, daily totals with an offset on both instants, is accepted (specified)', () => {
    const result = HealthConnectRecordsRequest.safeParse(fixtureRequest());

    expect(result.error).toBeUndefined();
    expect(result.success).toBe(true);
  });

  it('an empty request {} is accepted (specified)', () => {
    expect(HealthConnectRecordsRequest.safeParse({}).success).toBe(true);
  });

  it('a request holding only some of the four arrays is accepted (specified: "any of the arrays")', () => {
    const result = HealthConnectRecordsRequest.safeParse({
      exerciseSessions: [firstOf(fixture.types.ExerciseSession.records)],
    });

    expect(result.success).toBe(true);
  });

  it('a daily total on a day with a clock change, its two instants carrying different offsets, is accepted (specified)', () => {
    const result = HealthConnectRecordsRequest.safeParse({
      stepsDailyTotals: [
        {
          startTime: '2026-03-29T00:00:00+02:00',
          endTime: '2026-03-30T00:00:00+03:00',
          count: 5000,
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it('step records, resting heart rate and other unknown keys do not refuse the request (specified)', () => {
    const result = HealthConnectRecordsRequest.safeParse({
      steps: [{ count: 6 }],
      restingHeartRate: [{ beatsPerMinute: 55 }],
      somethingElse: true,
    });

    expect(result.success).toBe(true);
  });

  it('unknown keys are stripped from the parsed request (derived from design decision 2)', () => {
    const result = HealthConnectRecordsRequest.safeParse({
      steps: [{ count: 6 }],
      restingHeartRate: [{ beatsPerMinute: 55 }],
      heartRate: [],
    });

    expect(result.success).toBe(true);
    expect(Object.keys(result.data as Json)).not.toContain('steps');
    expect(Object.keys(result.data as Json)).not.toContain('restingHeartRate');
  });
});

describe('health-connect-ingestion: HealthConnectRecordsRequest refuses a malformed request whole', () => {
  it.each([
    ['a JSON array', []],
    ['null', null],
    ['a string', 'records'],
  ] as const)(
    'a body that is not a JSON object is refused: %s (specified)',
    (_case, body) => {
      expect(HealthConnectRecordsRequest.safeParse(body).success).toBe(false);
    },
  );

  it.each([
    ['stepsDailyTotals', {}],
    ['heartRate', 'samples'],
    ['exerciseSessions', 1],
    ['sleepSessions', { stages: [] }],
  ] as const)(
    'a member that is not an array is refused: %s (specified)',
    (member, value) => {
      expect(
        HealthConnectRecordsRequest.safeParse({ [member]: value }).success,
      ).toBe(false);
    },
  );

  it('one malformed element refuses the request: two valid heart-rate records and an exercise session without exerciseType (specified)', () => {
    const session = firstOf(fixture.types.ExerciseSession.records);
    delete session['exerciseType'];

    const result = HealthConnectRecordsRequest.safeParse({
      heartRate: fixture.types.HeartRate.records.slice(0, 2),
      exerciseSessions: [session],
    });

    expect(result.success).toBe(false);
  });

  it.each([
    [
      'metadata.id',
      (record: Json) => delete (record['metadata'] as Json)['id'],
    ],
    [
      'metadata.dataOrigin',
      (record: Json) => delete (record['metadata'] as Json)['dataOrigin'],
    ],
    [
      'metadata.lastModifiedTime',
      (record: Json) => delete (record['metadata'] as Json)['lastModifiedTime'],
    ],
    ['startTime', (record: Json) => delete record['startTime']],
    ['endTime', (record: Json) => delete record['endTime']],
    ['samples', (record: Json) => delete record['samples']],
  ] as const)(
    'a heart-rate record missing %s, a field the translation reads, is refused (specified)',
    (_field, remove) => {
      const record = firstOf(fixture.types.HeartRate.records);
      remove(record);

      expect(
        HealthConnectRecordsRequest.safeParse({ heartRate: [record] }).success,
      ).toBe(false);
    },
  );

  it('a sleep session whose stage lacks its stage code is refused (specified: a field the translation reads)', () => {
    const session = firstOf(fixture.types.SleepSession.records);
    const stages = session['stages'] as Json[];
    delete (stages[0] as Json)['stage'];

    expect(
      HealthConnectRecordsRequest.safeParse({ sleepSessions: [session] })
        .success,
    ).toBe(false);
  });

  it.each(['yesterday', '2026-13-45T00:00:00Z', 1767225600000])(
    'an instant that is not an ISO date-time is refused: startTime %s (specified)',
    (startTime) => {
      const session = firstOf(fixture.types.ExerciseSession.records);
      session['startTime'] = startTime;

      expect(
        HealthConnectRecordsRequest.safeParse({ exerciseSessions: [session] })
          .success,
      ).toBe(false);
    },
  );

  it.each([-1, 1.5, '2411'])(
    'a negative count is refused, and so is any count that is not a non-negative integer: %s (specified)',
    (count) => {
      const result = HealthConnectRecordsRequest.safeParse({
        stepsDailyTotals: [
          {
            startTime: '2026-01-05T00:00:00+02:00',
            endTime: '2026-01-06T00:00:00+02:00',
            count,
          },
        ],
      });

      expect(result.success).toBe(false);
    },
  );

  it.each([-1, 70.5, '76'])(
    'beats per minute that are not a non-negative integer are refused: %s (specified)',
    (beatsPerMinute) => {
      const record = firstOf(fixture.types.HeartRate.records);
      record['samples'] = [
        { time: '2026-01-07T16:10:29.237Z', beatsPerMinute },
      ];

      expect(
        HealthConnectRecordsRequest.safeParse({ heartRate: [record] }).success,
      ).toBe(false);
    },
  );

  it('a count of 0 is accepted (derived: the inclusive bound of "non-negative")', () => {
    const result = HealthConnectRecordsRequest.safeParse({
      stepsDailyTotals: [
        {
          startTime: '2026-01-05T00:00:00+02:00',
          endTime: '2026-01-06T00:00:00+02:00',
          count: 0,
        },
      ],
    });

    expect(result.success).toBe(true);
  });
});
