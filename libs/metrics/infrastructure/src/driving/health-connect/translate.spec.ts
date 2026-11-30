// Derived from openspec/changes/ingest-health-connect-metrics/specs/health-connect-ingestion/spec.md
// ("Steps come from daily totals", "A daily total's instants carry their own
// offsets", "Heart rate is stored as samples", "Exercise sessions become
// workouts with a normalized type", "Sleep counts asleep stages only",
// "Overlapping and unknown sleep stages", "A record is stored once per source
// record", "The ingestion refuses a malformed request whole") and design
// decision 3, before implementation. Provenance of each assertion is recorded
// in that change's test-plan.md; each test name carries it.
//
// The translation is the pure function design decision 3 places in
// `translate.ts`, from the request to `MetricRecord[]`, tested against the
// recorded fixture without a database (AGENTS.md, Testing Strategy: ACL
// translation). Assumed, and listed as unresolved project questions in
// test-plan.md:
//   - it is exported as `translateHealthConnectRecords(request)`;
//   - it answers either the records, or a `Result` (`@basis/shared-core`)
//     whose success is the records and whose failure carries `code`, or it
//     throws an error carrying `code`; `outcome` below reads all three, so
//     the tests do not fix which;
//   - a `MetricRecord`'s instants are `Date`s or ISO strings (compared as
//     instants), and a field the source does not give is `null` or absent
//     (compared through `?? null`);
//   - payloads are compared as JSON, the form in which they are stored.
//
// The fixture's step daily totals are local date-times without an offset; as
// design decision 2 says the client will, these tests add the offset in
// effect on the device, +02:00 in January in its zone.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { translateHealthConnectRecords } from './translate.js';

// --- Declared locally (see "Missing shared arrangement" in test-plan.md) ---

type Json = Record<string, unknown>;

/** The recorded fixture, read as data from `tools/health-connect-fixtures/recorded/`. */
const fixture = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../../tools/health-connect-fixtures/recorded/reference-device.json',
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

const dailyTotals = () =>
  fixture.types.Steps.dailyTotals.totals.map((total) => ({
    startTime: `${total.startTime}+02:00`,
    endTime: `${total.endTime}+02:00`,
    count: total.result.COUNT_TOTAL,
  }));

const fixtureRecord = (type: keyof typeof fixture.types, index = 0) =>
  structuredClone(
    (fixture.types[type] as { records: Json[] }).records[index],
  ) as Json;

/** The parts of a `MetricRecord` these tests read. */
interface Translated {
  metric: string;
  start: unknown;
  end?: unknown;
  startOffsetSeconds?: number | null;
  endOffsetSeconds?: number | null;
  value?: number | null;
  payload?: unknown;
  sourceRecordId: string;
  sourceModifiedAt?: unknown;
}

type Outcome =
  | { records: Translated[]; failure?: undefined }
  | { records?: undefined; failure: { code?: unknown } };

/** Runs the translation, reading its answer whether records, a `Result`, or a thrown error. */
const outcome = (request: Json): Outcome => {
  let answer: unknown;
  try {
    answer = translateHealthConnectRecords(request as never);
  } catch (error) {
    return { failure: error as { code?: unknown } };
  }
  if (Array.isArray(answer)) return { records: answer as Translated[] };
  const result = answer as {
    isSuccess?: () => boolean;
    value: unknown;
  };
  if (typeof result?.isSuccess === 'function') {
    return result.isSuccess()
      ? { records: result.value as Translated[] }
      : { failure: result.value as { code?: unknown } };
  }
  throw new Error(`unexpected translation answer: ${String(answer)}`);
};

const translate = (request: Json): Translated[] => {
  const result = outcome(request);
  if (!result.records) {
    throw new Error(
      `the translation refused the request: ${String(result.failure.code)}`,
    );
  }
  return result.records;
};

const only = (request: Json): Translated => {
  const records = translate(request);
  expect(records).toHaveLength(1);
  return records[0] as Translated;
};

/** An instant as an ISO string, whether given as a `Date` or a string; `null` and `undefined` become `null`. */
const instant = (value: unknown) =>
  value === null || value === undefined
    ? null
    : new Date(value as string | Date).toISOString();

/** A payload as it is stored: through JSON. */
const asJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as Json;

const SHEALTH = 'com.sec.android.app.shealth';

/** A sleep session from the fixture's first, with its bounds and stages replaced. */
const sleepSession = (
  startTime: string,
  endTime: string,
  stages: { stage: number; startTime: string; endTime: string }[],
) => ({
  ...fixtureRecord('SleepSession'),
  startTime,
  endTime,
  stages,
});

/** An exercise session from the fixture's first, with its type replaced. */
const exerciseOfType = (exerciseType: number) => ({
  ...fixtureRecord('ExerciseSession'),
  exerciseType,
});

// ---------------------------------------------------------------------------

describe('health-connect-ingestion: the translation of the recorded fixture', () => {
  const request = () => ({
    stepsDailyTotals: dailyTotals(),
    heartRate: fixture.types.HeartRate.records,
    exerciseSessions: fixture.types.ExerciseSession.records,
    sleepSessions: fixture.types.SleepSession.records,
  });

  it('every element becomes one metric record: 8 steps, 30 heart_rate, 3 workout and 4 sleep (specified: "translate every element into a metric record")', () => {
    const records = translate(request());

    const counts: Record<string, number> = {};
    for (const record of records)
      counts[record.metric] = (counts[record.metric] ?? 0) + 1;
    expect(counts).toEqual({ steps: 8, heart_rate: 30, workout: 3, sleep: 4 });
  });

  it('every Health Connect record is identified by its metadata.id and modified at its metadata.lastModifiedTime (specified)', () => {
    const records = translate(request()).filter((r) => r.metric !== 'steps');
    const sources = [
      ...fixture.types.HeartRate.records,
      ...fixture.types.ExerciseSession.records,
      ...fixture.types.SleepSession.records,
    ].map((r) => r['metadata'] as { id: string; lastModifiedTime: string });

    expect(
      records
        .map((r) => ({
          id: r.sourceRecordId,
          modified: instant(r.sourceModifiedAt),
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    ).toEqual(
      sources
        .map((m) => ({ id: m.id, modified: instant(m.lastModifiedTime) }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    );
  });

  it('each daily total is identified as steps-daily:<its local date>, with no modification time (specified)', () => {
    const steps = translate(request()).filter((r) => r.metric === 'steps');

    expect(steps.map((r) => r.sourceRecordId).sort()).toEqual([
      'steps-daily:2026-01-05',
      'steps-daily:2026-01-06',
      'steps-daily:2026-01-07',
      'steps-daily:2026-01-08',
      'steps-daily:2026-01-09',
      'steps-daily:2026-01-10',
      'steps-daily:2026-01-11',
      'steps-daily:2026-01-12',
    ]);
    for (const record of steps)
      expect(instant(record.sourceModifiedAt)).toBeNull();
  });

  it('each daily total keeps its count as value (specified)', () => {
    const steps = translate(request()).filter((r) => r.metric === 'steps');

    expect(
      Object.fromEntries(steps.map((r) => [r.sourceRecordId, r.value])),
    ).toEqual({
      'steps-daily:2026-01-05': 2411,
      'steps-daily:2026-01-06': 4917,
      'steps-daily:2026-01-07': 1099,
      'steps-daily:2026-01-08': 12098,
      'steps-daily:2026-01-09': 3452,
      'steps-daily:2026-01-10': 11176,
      'steps-daily:2026-01-11': 13473,
      'steps-daily:2026-01-12': 769,
    });
  });

  it('each heart-rate record keeps all its samples, in the order received (specified)', () => {
    const records = translate(request()).filter(
      (r) => r.metric === 'heart_rate',
    );

    for (const source of fixture.types.HeartRate.records) {
      const id = (source['metadata'] as { id: string }).id;
      const translated = records.find((r) => r.sourceRecordId === id);
      const samples = (
        source['samples'] as { time: string; beatsPerMinute: number }[]
      ).map((s) => ({ time: instant(s.time), bpm: s.beatsPerMinute }));
      const payload = asJson(translated?.payload) as {
        writer: string;
        samples: { time: string; bpm: number }[];
      };
      expect(payload.writer, id).toBe(SHEALTH);
      expect(
        payload.samples.map((s) => ({ time: instant(s.time), bpm: s.bpm })),
        id,
      ).toEqual(samples);
    }
  });

  it("the reference device's walks are workouts of 832, 734 and 1034 seconds, each walking (specified: the duration rounded down, 79 → walking)", () => {
    const workouts = translate(request()).filter((r) => r.metric === 'workout');

    expect(
      Object.fromEntries(
        workouts.map((r) => [
          r.sourceRecordId,
          [r.value, (asJson(r.payload) as Json)['type']],
        ]),
      ),
    ).toEqual({
      'ExerciseSession-1': [832, 'walking'],
      'ExerciseSession-2': [734, 'walking'],
      'ExerciseSession-3': [1034, 'walking'],
    });
  });

  it("the reference device's nights count only their light, deep and REM stages: 26910, 24300, 25830 and 4830 seconds (specified: the rule applied to the fixture)", () => {
    const sleeps = translate(request()).filter((r) => r.metric === 'sleep');

    expect(
      Object.fromEntries(sleeps.map((r) => [r.sourceRecordId, r.value])),
    ).toEqual({
      'SleepSession-1': 26910,
      'SleepSession-2': 24300,
      'SleepSession-3': 25830,
      'SleepSession-4': 4830,
    });
  });

  it("each night keeps all its stages, the fixture's codes 1, 4, 5 and 6 named awake, light, deep and rem (specified: the names; the code-to-name pairing derived from design decision 3)", () => {
    const sleeps = translate(request()).filter((r) => r.metric === 'sleep');
    const names: Record<number, string> = {
      1: 'awake',
      4: 'light',
      5: 'deep',
      6: 'rem',
    };

    for (const source of fixture.types.SleepSession.records) {
      const id = (source['metadata'] as { id: string }).id;
      const translated = sleeps.find((r) => r.sourceRecordId === id);
      const stages = (asJson(translated?.payload) as { stages: Json[] }).stages;
      const expected = (
        source['stages'] as {
          stage: number;
          startTime: string;
          endTime: string;
        }[]
      ).map((s) => ({
        stage: names[s.stage],
        start: instant(s.startTime),
        end: instant(s.endTime),
      }));
      expect(
        stages.map((s) => ({
          stage: s['stage'],
          start: instant(s['start']),
          end: instant(s['end']),
        })),
        id,
      ).toEqual(expected);
      expect((asJson(translated?.payload) as Json)['writer'], id).toBe(SHEALTH);
    }
  });

  it("every Health Connect record keeps its bounds and its zone offsets (specified: the record's bounds; the offsets derived from design decisions 3 and 4)", () => {
    const records = translate(request()).filter((r) => r.metric !== 'steps');
    const sources = [
      ...fixture.types.HeartRate.records,
      ...fixture.types.ExerciseSession.records,
      ...fixture.types.SleepSession.records,
    ];

    for (const source of sources) {
      const id = (source['metadata'] as { id: string }).id;
      const translated = records.find((r) => r.sourceRecordId === id);
      expect(
        {
          start: instant(translated?.start),
          end: instant(translated?.end),
          startOffsetSeconds: translated?.startOffsetSeconds,
          endOffsetSeconds: translated?.endOffsetSeconds,
        },
        id,
      ).toEqual({
        start: instant(source['startTime']),
        end: instant(source['endTime']),
        startOffsetSeconds: 7200,
        endOffsetSeconds: 7200,
      });
    }
  });
});

describe('health-connect-ingestion: steps come from daily totals', () => {
  it('a daily total becomes a day’s steps: 2026-01-05T00:00:00+02:00 to 2026-01-06T00:00:00+02:00, 2411 (specified)', () => {
    const record = only({
      stepsDailyTotals: [
        {
          startTime: '2026-01-05T00:00:00+02:00',
          endTime: '2026-01-06T00:00:00+02:00',
          count: 2411,
        },
      ],
    });

    expect(record.metric).toBe('steps');
    expect(instant(record.start)).toBe('2026-01-04T22:00:00.000Z');
    expect(instant(record.end)).toBe('2026-01-05T22:00:00.000Z');
    expect(record.value).toBe(2411);
    expect(asJson(record.payload)).toEqual({ date: '2026-01-05' });
    expect(record.sourceRecordId).toBe('steps-daily:2026-01-05');
  });

  it('a daily total keeps its offsets: 7200 seconds on both instants (derived from design decisions 3 and 4)', () => {
    const record = only({
      stepsDailyTotals: [
        {
          startTime: '2026-01-05T00:00:00+02:00',
          endTime: '2026-01-06T00:00:00+02:00',
          count: 2411,
        },
      ],
    });

    expect(record.startOffsetSeconds).toBe(7200);
    expect(record.endOffsetSeconds).toBe(7200);
  });

  it('step records and resting heart rate are ignored: { steps: [{ count: 6 }], restingHeartRate: [...] } translates to nothing (specified)', () => {
    expect(
      translate({
        steps: [{ count: 6 }],
        restingHeartRate: [{ beatsPerMinute: 55 }],
      }),
    ).toEqual([]);
  });

  it('an empty request translates to nothing (specified: "An empty request stores nothing")', () => {
    expect(translate({})).toEqual([]);
  });
});

describe("health-connect-ingestion: a daily total's instants carry their own offsets", () => {
  it('a day with a clock change keeps both offsets: 2026-03-29T00:00:00+02:00 to 2026-03-30T00:00:00+03:00 (specified)', () => {
    const record = only({
      stepsDailyTotals: [
        {
          startTime: '2026-03-29T00:00:00+02:00',
          endTime: '2026-03-30T00:00:00+03:00',
          count: 5000,
        },
      ],
    });

    expect(instant(record.start)).toBe('2026-03-28T22:00:00.000Z');
    expect(instant(record.end)).toBe('2026-03-29T21:00:00.000Z');
    expect(asJson(record.payload)).toEqual({ date: '2026-03-29' });
    expect(record.value).toBe(5000);
    // Specified: "the stored record keeps both"; the field names are design decision 3's.
    expect(record.startOffsetSeconds).toBe(7200);
    expect(record.endOffsetSeconds).toBe(10800);
  });
});

describe('health-connect-ingestion: heart rate is stored as samples', () => {
  it('samples are kept: 76 bpm at 16:10:29.237Z and 81 bpm at 16:10:49.237Z from com.sec.android.app.shealth (specified)', () => {
    const record = only({
      heartRate: [
        {
          ...fixtureRecord('HeartRate'),
          endTime: '2026-01-07T16:10:49.237Z',
          samples: [
            { time: '2026-01-07T16:10:29.237Z', beatsPerMinute: 76 },
            { time: '2026-01-07T16:10:49.237Z', beatsPerMinute: 81 },
          ],
        },
      ],
    });

    expect(record.metric).toBe('heart_rate');
    expect(asJson(record.payload)).toEqual({
      writer: 'com.sec.android.app.shealth',
      samples: [
        { time: '2026-01-07T16:10:29.237Z', bpm: 76 },
        { time: '2026-01-07T16:10:49.237Z', bpm: 81 },
      ],
    });
    expect(record.value ?? null).toBeNull();
    expect(instant(record.start)).toBe('2026-01-07T16:10:29.237Z');
    expect(instant(record.end)).toBe('2026-01-07T16:10:49.237Z');
  });

  it('samples are kept in the order received, not sorted (specified)', () => {
    const record = only({
      heartRate: [
        {
          ...fixtureRecord('HeartRate'),
          endTime: '2026-01-07T16:10:49.237Z',
          samples: [
            { time: '2026-01-07T16:10:49.237Z', beatsPerMinute: 81 },
            { time: '2026-01-07T16:10:29.237Z', beatsPerMinute: 76 },
          ],
        },
      ],
    });

    expect(
      (asJson(record.payload) as { samples: { bpm: number }[] }).samples.map(
        (s) => s.bpm,
      ),
    ).toEqual([81, 76]);
  });
});

describe('health-connect-ingestion: exercise sessions become workouts with a normalized type', () => {
  it('a walk from the reference device: type 79 from 19:20:55.992Z to 19:34:48.177Z is value 832, walking, 79 (specified)', () => {
    const record = only({
      exerciseSessions: [fixtureRecord('ExerciseSession')],
    });

    expect(record.metric).toBe('workout');
    expect(record.value).toBe(832);
    expect(asJson(record.payload)).toEqual({
      writer: SHEALTH,
      type: 'walking',
      exerciseType: 79,
    });
    expect(instant(record.start)).toBe('2026-01-08T19:20:55.992Z');
    expect(instant(record.end)).toBe('2026-01-08T19:34:48.177Z');
  });

  it.each([
    [79, 'walking'],
    [56, 'running'],
    [57, 'running'],
    [70, 'strength'],
    [81, 'strength'],
    [13, 'strength'],
    [8, 'biking'],
    [9, 'biking'],
    [0, 'other'],
    [999, 'other'],
  ] as const)(
    'exercise type %i is %s, the code kept (specified)',
    (exerciseType, type) => {
      const record = only({ exerciseSessions: [exerciseOfType(exerciseType)] });

      expect(asJson(record.payload)).toMatchObject({ type, exerciseType });
    },
  );
});

describe('health-connect-ingestion: sleep counts asleep stages only', () => {
  it('awake time is not counted: light 22:00–22:20, awake 22:20–22:30, deep 22:30–23:00 is 3000, three stages, the second awake (specified)', () => {
    const record = only({
      sleepSessions: [
        sleepSession('2026-01-07T22:00:00Z', '2026-01-07T23:00:00Z', [
          {
            stage: 4,
            startTime: '2026-01-07T22:00:00Z',
            endTime: '2026-01-07T22:20:00Z',
          },
          {
            stage: 1,
            startTime: '2026-01-07T22:20:00Z',
            endTime: '2026-01-07T22:30:00Z',
          },
          {
            stage: 5,
            startTime: '2026-01-07T22:30:00Z',
            endTime: '2026-01-07T23:00:00Z',
          },
        ]),
      ],
    });

    expect(record.metric).toBe('sleep');
    expect(record.value).toBe(3000);
    const stages = (asJson(record.payload) as { stages: Json[] }).stages;
    expect(stages.map((s) => s['stage'])).toEqual(['light', 'awake', 'deep']);
    expect((asJson(record.payload) as Json)['writer']).toBe(SHEALTH);
  });

  it('a session without stages counts its length: 22:00Z to 06:00Z is 28800 (specified)', () => {
    const record = only({
      sleepSessions: [
        sleepSession('2026-01-07T22:00:00Z', '2026-01-08T06:00:00Z', []),
      ],
    });

    expect(record.value).toBe(28800);
  });

  it('the sleeping stage (2) counts as asleep, and out-of-bed (3) and unknown (0) do not (specified)', () => {
    const record = only({
      sleepSessions: [
        sleepSession('2026-01-07T22:00:00Z', '2026-01-07T23:00:00Z', [
          {
            stage: 2,
            startTime: '2026-01-07T22:00:00Z',
            endTime: '2026-01-07T22:10:00Z',
          },
          {
            stage: 3,
            startTime: '2026-01-07T22:10:00Z',
            endTime: '2026-01-07T22:20:00Z',
          },
          {
            stage: 0,
            startTime: '2026-01-07T22:20:00Z',
            endTime: '2026-01-07T22:30:00Z',
          },
          {
            stage: 6,
            startTime: '2026-01-07T22:30:00Z',
            endTime: '2026-01-07T22:35:00Z',
          },
        ]),
      ],
    });

    expect(record.value).toBe(900);
  });

  it('asleep seconds are rounded down to whole seconds (specified)', () => {
    const record = only({
      sleepSessions: [
        sleepSession('2026-01-07T22:00:00Z', '2026-01-07T23:00:00Z', [
          {
            stage: 4,
            startTime: '2026-01-07T22:00:00.000Z',
            endTime: '2026-01-07T22:00:10.900Z',
          },
        ]),
      ],
    });

    expect(record.value).toBe(10);
  });

  it.each([
    [0, 'unknown'],
    [1, 'awake'],
    [2, 'sleeping'],
    [3, 'out-of-bed'],
    [4, 'light'],
    [5, 'deep'],
    [6, 'rem'],
  ] as const)(
    'stage code %i is named %s (specified: the names; the pairing derived from design decision 3)',
    (code, name) => {
      const record = only({
        sleepSessions: [
          sleepSession('2026-01-07T22:00:00Z', '2026-01-07T23:00:00Z', [
            {
              stage: code,
              startTime: '2026-01-07T22:00:00Z',
              endTime: '2026-01-07T22:30:00Z',
            },
          ]),
        ],
      });

      const stages = (asJson(record.payload) as { stages: Json[] }).stages;
      expect(stages.map((s) => s['stage'])).toEqual([name]);
    },
  );
});

describe('health-connect-ingestion: overlapping and unknown sleep stages', () => {
  it('overlapping and overhanging stages are counted once, within the session: light 21:50–22:30 and deep 22:20–22:40 in 22:00–23:00 is 2400 (specified)', () => {
    const record = only({
      sleepSessions: [
        sleepSession('2026-01-07T22:00:00Z', '2026-01-07T23:00:00Z', [
          {
            stage: 4,
            startTime: '2026-01-07T21:50:00Z',
            endTime: '2026-01-07T22:30:00Z',
          },
          {
            stage: 5,
            startTime: '2026-01-07T22:20:00Z',
            endTime: '2026-01-07T22:40:00Z',
          },
        ]),
      ],
    });

    expect(record.value).toBe(2400);
  });

  it('an unknown stage code is not asleep: light 22:00–22:30 and stage 9 22:30–23:00 is 1800, the second stage unknown (specified)', () => {
    const record = only({
      sleepSessions: [
        sleepSession('2026-01-07T22:00:00Z', '2026-01-07T23:00:00Z', [
          {
            stage: 4,
            startTime: '2026-01-07T22:00:00Z',
            endTime: '2026-01-07T22:30:00Z',
          },
          {
            stage: 9,
            startTime: '2026-01-07T22:30:00Z',
            endTime: '2026-01-07T23:00:00Z',
          },
        ]),
      ],
    });

    expect(record.value).toBe(1800);
    const stages = (asJson(record.payload) as { stages: Json[] }).stages;
    expect(stages[1]?.['stage']).toBe('unknown');
  });
});

describe('health-connect-ingestion: an interval ending before it starts is refused', () => {
  const INVALID = 'metrics.invalid-health-connect-record';

  it('a sleep session whose endTime is before its startTime is refused with metrics.invalid-health-connect-record (specified)', () => {
    const result = outcome({
      sleepSessions: [
        sleepSession('2026-01-08T06:00:00Z', '2026-01-07T22:00:00Z', []),
      ],
    });

    expect(result.records).toBeUndefined();
    expect(result.failure?.code).toBe(INVALID);
  });

  it('a sleep stage whose end is before its start is refused with metrics.invalid-health-connect-record (specified)', () => {
    const result = outcome({
      sleepSessions: [
        sleepSession('2026-01-07T22:00:00Z', '2026-01-07T23:00:00Z', [
          {
            stage: 4,
            startTime: '2026-01-07T22:30:00Z',
            endTime: '2026-01-07T22:00:00Z',
          },
        ]),
      ],
    });

    expect(result.records).toBeUndefined();
    expect(result.failure?.code).toBe(INVALID);
  });

  it.each([
    [
      'an exercise session',
      () => ({
        exerciseSessions: [
          {
            ...fixtureRecord('ExerciseSession'),
            startTime: '2026-01-08T19:34:48.177Z',
            endTime: '2026-01-08T19:20:55.992Z',
          },
        ],
      }),
    ],
    [
      'a heart-rate record',
      () => ({
        heartRate: [
          {
            ...fixtureRecord('HeartRate', 21),
            startTime: '2026-01-07T21:59:59.999Z',
            endTime: '2026-01-07T21:00:00Z',
          },
        ],
      }),
    ],
    [
      'a step daily total',
      () => ({
        stepsDailyTotals: [
          {
            startTime: '2026-01-06T00:00:00+02:00',
            endTime: '2026-01-05T00:00:00+02:00',
            count: 1,
          },
        ],
      }),
    ],
  ] as const)(
    '%s whose end is before its start is refused with metrics.invalid-health-connect-record (specified: "an interval record")',
    (_case, request) => {
      const result = outcome(request());

      expect(result.records).toBeUndefined();
      expect(result.failure?.code).toBe(INVALID);
    },
  );

  it('one refused element refuses the whole request: nothing is translated beside it (specified)', () => {
    const result = outcome({
      exerciseSessions: [fixtureRecord('ExerciseSession')],
      sleepSessions: [
        sleepSession('2026-01-08T06:00:00Z', '2026-01-07T22:00:00Z', []),
      ],
    });

    expect(result.records).toBeUndefined();
  });

  it('a record whose end equals its start is not refused (derived: "before" is strict; the fixture holds such heart-rate records)', () => {
    const result = outcome({ heartRate: [fixtureRecord('HeartRate')] });

    expect(result.failure).toBeUndefined();
    expect(result.records).toHaveLength(1);
  });
});
