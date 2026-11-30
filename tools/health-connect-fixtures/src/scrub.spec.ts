// Derived from openspec/changes/read-health-connect-on-the-device/specs/health-connect-fixtures/spec.md
// before implementation. The document's form is the design's decision 4; the
// function `scrub(document, { count })` and the entry point
// `node tools/health-connect-fixtures/src/scrub.ts <export> <excerpt> [--count N]`
// are the design's decision 6. Every document here is synthetic, shaped like
// react-native-health-connect 4.1.3's records; none is real data. The
// change's test-plan.md records the provenance of each assertion and the
// project questions these tests assume an answer to.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { scrub } from './scrub.ts';

const script = fileURLToPath(new URL('./scrub.ts', import.meta.url));

type Json = Record<string, unknown>;

// --- Arrangement, declared locally (see "Missing shared arrangement" in
// test-plan.md): builders of a synthetic export document.

const SHEALTH = 'com.sec.android.app.shealth';
const DEVICE_TYPE_WATCH = 1;

let serial = 0;
const metadata = (lastModifiedTime: string): Json => {
  serial += 1;
  return {
    id: `0f3c9a2e-real-id-${serial}`,
    dataOrigin: SHEALTH,
    lastModifiedTime,
    clientRecordId: `client-record-${serial}`,
    clientRecordVersion: 7,
    recordingMethod: 2,
    device: {
      manufacturer: 'AcmeManufacturer',
      model: 'AcmeModel-X9',
      type: DEVICE_TYPE_WATCH,
    },
  };
};

const heartRate = (startTime: string, endTime: string, bpm = 70): Json => ({
  startTime,
  endTime,
  samples: [{ time: startTime, beatsPerMinute: bpm }],
  metadata: metadata(endTime),
});

const steps = (startTime: string, endTime: string, count = 100): Json => ({
  startTime,
  endTime,
  count,
  metadata: metadata(endTime),
});

const sleep = (startTime: string, endTime: string, extra: Json = {}): Json => ({
  startTime,
  endTime,
  stages: [{ startTime, endTime, stage: 4 }],
  metadata: metadata(endTime),
  ...extra,
});

const exercise = (
  startTime: string,
  endTime: string,
  extra: Json = {},
): Json => ({
  startTime,
  endTime,
  exerciseType: 56,
  metadata: metadata(endTime),
  ...extra,
});

const restingHeartRate = (time: string, bpm = 55): Json => ({
  time,
  beatsPerMinute: bpm,
  metadata: metadata(time),
});

const dailyTotal = (startTime: string, endTime: string, total: number) => ({
  result: { COUNT_TOTAL: total, dataOrigins: [SHEALTH] },
  startTime,
  endTime,
});

// A document whose earliest instant is `start` (no instant in it is earlier),
// whose daily totals failed unless given, and whose types are read with the
// records given.
const exportDocument = ({
  start = '2026-11-23T08:00:00Z',
  end = '2026-11-30T08:00:00Z',
  types = {} as Json,
  dailyTotals = {
    status: 'failed',
    message: 'aggregation unavailable',
  } as Json,
} = {}): Json => ({
  exportedAt: end,
  range: { start, end },
  library: { name: 'react-native-health-connect', version: '4.1.3' },
  types: {
    Steps: { status: 'read', records: [], dailyTotals },
    HeartRate: { status: 'read', records: [] },
    ExerciseSession: { status: 'read', records: [] },
    SleepSession: { status: 'read', records: [] },
    RestingHeartRate: { status: 'read', records: [] },
    ...types,
  },
});

// Reads an ISO 8601 timestamp into its local date-time and its offset, so a
// comparison holds offset and local time of day without depending on the
// tool's formatting of seconds or fractions.
const parts = (timestamp: unknown) => {
  const match =
    /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?(Z|[+-]\d\d:\d\d)?$/.exec(
      String(timestamp),
    );
  if (!match) return { unparsed: timestamp };
  const [, date, hh, mm, ss = '00', fraction = '0', offset] = match;
  return {
    local: `${date}T${hh}:${mm}:${ss}.${fraction.padEnd(3, '0').slice(0, 3)}`,
    offset: offset === undefined ? 'none' : offset === 'Z' ? '+00:00' : offset,
  };
};

// The same timestamp moved by whole days, its offset and local time kept.
const shiftedBy = (timestamp: string, days: number) => {
  const { local, offset } = parts(timestamp) as {
    local: string;
    offset: string;
  };
  const moved = new Date(Date.parse(`${local}Z`) + days * 86_400_000);
  return { local: moved.toISOString().slice(0, 23), offset };
};

// Typed as present: an absent entry fails the assertion that reads it.
type Records = [Json, Json, ...Json[]];
const typeOf = (excerpt: unknown, type: string) =>
  (excerpt as { types: Record<string, Json> }).types[type] as Json;
const recordsOf = (excerpt: unknown, type: string) =>
  (typeOf(excerpt, type).records ?? []) as Records;

// 2026-11-23 (Monday) back to Monday 2026-01-05 is 46 whole weeks.
const SHIFT_FROM_WEEK_OF_NOV_23 = -322;

// --- Excerpt size

describe('an excerpt keeps a few records per type', () => {
  it('keeps the first 5 of 40 Heart rate records when the count is 5', () => {
    const records = Array.from({ length: 40 }, (_, n) => {
      const minute = String(n).padStart(2, '0');
      return heartRate(
        `2026-11-24T10:${minute}:00+02:00`,
        `2026-11-24T10:${minute}:30+02:00`,
        60 + n,
      );
    });
    const excerpt = scrub(
      exportDocument({ types: { HeartRate: { status: 'read', records } } }),
      { count: 5 },
    );

    const kept = recordsOf(excerpt, 'HeartRate');
    expect(kept).toHaveLength(5);
    expect(kept.map((r) => (r.samples as [Json])[0].beatsPerMinute)).toEqual([
      60, 61, 62, 63, 64,
    ]);
  });

  it('marks a denied type as denied and holds none of its records', () => {
    const excerpt = scrub(
      exportDocument({ types: { SleepSession: { status: 'denied' } } }),
      { count: 5 },
    );

    expect(typeOf(excerpt, 'SleepSession').status).toBe('denied');
    expect(recordsOf(excerpt, 'SleepSession')).toEqual([]);
  });
});

// --- Shifting

describe('timestamps are shifted by whole days with their offsets kept', () => {
  it('moves a Sleep record crossing midnight to the week of Monday 2026-01-05', () => {
    const excerpt = scrub(
      exportDocument({
        types: {
          SleepSession: {
            status: 'read',
            records: [
              sleep('2026-11-24T23:10:00+02:00', '2026-11-25T06:40:00+02:00'),
            ],
          },
        },
      }),
      { count: 5 },
    );

    const [record] = recordsOf(excerpt, 'SleepSession');
    expect(parts(record.startTime)).toEqual(parts('2026-01-06T23:10:00+02:00'));
    expect(parts(record.endTime)).toEqual(parts('2026-01-07T06:40:00+02:00'));
  });

  it('keeps two records 3 hours and 12 minutes apart', () => {
    const excerpt = scrub(
      exportDocument({
        types: {
          HeartRate: {
            status: 'read',
            records: [
              heartRate(
                '2026-11-25T07:05:00+02:00',
                '2026-11-25T07:06:00+02:00',
              ),
              heartRate(
                '2026-11-25T10:17:00+02:00',
                '2026-11-25T10:18:00+02:00',
              ),
            ],
          },
        },
      }),
      { count: 5 },
    );

    const [first, second] = recordsOf(excerpt, 'HeartRate');
    expect(
      Date.parse(String(second.startTime)) -
        Date.parse(String(first.startTime)),
    ).toBe((3 * 60 + 12) * 60_000);
  });

  it('shifts every instant of a record, nested ones included, by the same days', () => {
    const record = heartRate(
      '2026-11-26T05:30:00-05:00',
      '2026-11-26T05:31:00-05:00',
    );
    const excerpt = scrub(
      exportDocument({
        types: { HeartRate: { status: 'read', records: [record] } },
      }),
      { count: 5 },
    );

    const [scrubbed] = recordsOf(excerpt, 'HeartRate');
    expect(parts(scrubbed.startTime)).toEqual(
      shiftedBy('2026-11-26T05:30:00-05:00', SHIFT_FROM_WEEK_OF_NOV_23),
    );
    expect(parts((scrubbed.samples as [Json])[0].time)).toEqual(
      shiftedBy('2026-11-26T05:30:00-05:00', SHIFT_FROM_WEEK_OF_NOV_23),
    );
  });
});

// --- Identifiers and devices

describe('identifiers are replaced and devices are not named', () => {
  it("replaces a record's id, drops client and device names, keeps the writer and device type", () => {
    const original = heartRate(
      '2026-11-24T09:00:00+02:00',
      '2026-11-24T09:01:00+02:00',
    );
    const originalId = (original.metadata as Json).id;
    const excerpt = scrub(
      exportDocument({
        types: { HeartRate: { status: 'read', records: [original] } },
      }),
      { count: 5 },
    );

    const meta = recordsOf(excerpt, 'HeartRate')[0].metadata as Json;
    expect(meta.id).toBeDefined();
    expect(meta.id).not.toBe(originalId);
    expect(meta).not.toHaveProperty('clientRecordId');
    expect(meta.dataOrigin).toBe(SHEALTH);
    expect(meta.device).toEqual({ type: DEVICE_TYPE_WATCH });
  });

  it('derives the synthetic id from the type and the position', () => {
    const excerpt = scrub(
      exportDocument({
        types: {
          HeartRate: {
            status: 'read',
            records: [
              heartRate(
                '2026-11-24T09:00:00+02:00',
                '2026-11-24T09:01:00+02:00',
              ),
              heartRate(
                '2026-11-24T09:02:00+02:00',
                '2026-11-24T09:03:00+02:00',
              ),
            ],
          },
        },
      }),
      { count: 5 },
    );

    const ids = recordsOf(excerpt, 'HeartRate').map(
      (r) => (r.metadata as Json).id,
    );
    for (const id of ids) expect(id).toMatch(/^HeartRate-\d+$/);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('drops the client record version', () => {
    const excerpt = scrub(
      exportDocument({
        types: {
          RestingHeartRate: {
            status: 'read',
            records: [restingHeartRate('2026-11-24T06:00:00+02:00')],
          },
        },
      }),
      { count: 5 },
    );

    const meta = recordsOf(excerpt, 'RestingHeartRate')[0].metadata as Json;
    expect(meta).not.toHaveProperty('clientRecordVersion');
  });
});

// --- The handling table

describe('every field has a stated handling', () => {
  const withUnknownField = () => {
    const record = heartRate(
      '2026-11-24T09:00:00+02:00',
      '2026-11-24T09:01:00+02:00',
    );
    record.mysteryField = 'not in the table';
    return exportDocument({
      types: { HeartRate: { status: 'read', records: [record] } },
    });
  };

  it('refuses an export whose Heart rate record carries an unknown field, naming it', () => {
    expect(() => scrub(withUnknownField(), { count: 5 })).toThrow(
      /mysteryField/,
    );
    expect(() => scrub(withUnknownField(), { count: 5 })).toThrow(
      /HeartRate|Heart rate/i,
    );
  });

  it('leaves none of the known identifiers, device manufacturer or model anywhere', () => {
    const records = [
      steps('2026-11-24T09:00:00+02:00', '2026-11-24T09:15:00+02:00'),
      steps('2026-11-24T10:00:00+02:00', '2026-11-24T10:15:00+02:00'),
    ];
    const heart = [
      heartRate('2026-11-24T11:00:00+02:00', '2026-11-24T11:01:00+02:00'),
    ];
    const resting = [restingHeartRate('2026-11-24T06:00:00+02:00')];
    const personal = [...records, ...heart, ...resting].flatMap((r) => {
      const meta = r.metadata as Json;
      return [String(meta.id), String(meta.clientRecordId)];
    });

    const text = JSON.stringify(
      scrub(
        exportDocument({
          types: {
            Steps: {
              status: 'read',
              records,
              dailyTotals: { status: 'failed', message: 'no totals' },
            },
            HeartRate: { status: 'read', records: heart },
            RestingHeartRate: { status: 'read', records: resting },
          },
        }),
        { count: 5 },
      ),
    );

    for (const value of [...personal, 'AcmeManufacturer', 'AcmeModel-X9']) {
      expect(text).not.toContain(value);
    }
  });

  it('drops the title, notes and route of Exercise and the title and notes of Sleep', () => {
    const excerpt = scrub(
      exportDocument({
        types: {
          ExerciseSession: {
            status: 'read',
            records: [
              exercise(
                '2026-11-25T17:00:00+02:00',
                '2026-11-25T17:45:00+02:00',
                {
                  title: 'Evening run by the river',
                  notes: 'Knee hurt after 3 km',
                  exerciseRoute: {
                    route: [
                      {
                        time: '2026-11-25T17:01:00+02:00',
                        latitude: 50.4501234,
                        longitude: 30.5234567,
                        altitude: 179.5,
                      },
                    ],
                  },
                },
              ),
            ],
          },
          SleepSession: {
            status: 'read',
            records: [
              sleep('2026-11-24T23:10:00+02:00', '2026-11-25T06:40:00+02:00', {
                title: 'Night at the cottage',
                notes: 'Woke up at 3 because of the dog',
              }),
            ],
          },
        },
      }),
      { count: 5 },
    );

    const [run] = recordsOf(excerpt, 'ExerciseSession');
    const [night] = recordsOf(excerpt, 'SleepSession');
    for (const field of ['title', 'notes', 'exerciseRoute']) {
      expect(run).not.toHaveProperty(field);
    }
    for (const field of ['title', 'notes']) {
      expect(night).not.toHaveProperty(field);
    }
    const text = JSON.stringify(excerpt);
    for (const value of [
      'Evening run by the river',
      'Knee hurt after 3 km',
      '50.4501234',
      '30.5234567',
      'Night at the cottage',
      'Woke up at 3 because of the dog',
    ]) {
      expect(text).not.toContain(value);
    }
  });
});

// --- The document's own fields

describe("the document's own fields are carried over", () => {
  it('holds all eight daily totals shifted, the shifted time and range, and the library unchanged', () => {
    // From local midnight of 2026-11-24 (+02:00), that is 2026-11-23T22:00Z,
    // a Monday in UTC: the earliest instant, in the week of 2026-11-23.
    const totals = Array.from({ length: 8 }, (_, n) => {
      const day = new Date(Date.UTC(2026, 10, 24 + n))
        .toISOString()
        .slice(0, 10);
      const next = new Date(Date.UTC(2026, 10, 25 + n))
        .toISOString()
        .slice(0, 10);
      const end = n === 7 ? `${day}T10:00:00+02:00` : `${next}T00:00:00+02:00`;
      return dailyTotal(`${day}T00:00:00+02:00`, end, 1000 + n);
    });
    const document = exportDocument({
      start: '2026-11-24T08:00:00Z',
      end: '2026-12-01T08:00:00Z',
      dailyTotals: { status: 'read', totals },
    });

    const excerpt = scrub(document, { count: 5 }) as Json & {
      range: Json;
      library: Json;
    };

    const kept = (typeOf(excerpt, 'Steps').dailyTotals as Json)
      .totals as Json[];
    expect(kept).toHaveLength(8);
    kept.forEach((total, n) => {
      expect(parts(total.startTime)).toEqual(
        shiftedBy(
          (totals[n] as ReturnType<typeof dailyTotal>).startTime,
          SHIFT_FROM_WEEK_OF_NOV_23,
        ),
      );
      expect(parts(total.endTime)).toEqual(
        shiftedBy(
          (totals[n] as ReturnType<typeof dailyTotal>).endTime,
          SHIFT_FROM_WEEK_OF_NOV_23,
        ),
      );
      expect((total.result as Json).COUNT_TOTAL).toBe(1000 + n);
    });
    expect(parts(excerpt.exportedAt)).toEqual(
      shiftedBy('2026-12-01T08:00:00Z', SHIFT_FROM_WEEK_OF_NOV_23),
    );
    expect(parts(excerpt.range.start)).toEqual(
      shiftedBy('2026-11-24T08:00:00Z', SHIFT_FROM_WEEK_OF_NOV_23),
    );
    expect(parts(excerpt.range.end)).toEqual(
      shiftedBy('2026-12-01T08:00:00Z', SHIFT_FROM_WEEK_OF_NOV_23),
    );
    expect(excerpt.library).toEqual({
      name: 'react-native-health-connect',
      version: '4.1.3',
    });
  });

  it("keeps a failed type's message", () => {
    const excerpt = scrub(
      exportDocument({
        types: {
          ExerciseSession: { status: 'failed', message: 'SecurityException' },
        },
      }),
      { count: 5 },
    );

    expect(typeOf(excerpt, 'ExerciseSession')).toMatchObject({
      status: 'failed',
      message: 'SecurityException',
    });
  });
});

// --- The entry point

// Declared locally (see "Missing shared arrangement" in test-plan.md; the
// same shape is declared in tools/delivery/src/render-env-database.spec.ts):
// runs the command in a fresh directory over a given export and returns its
// result, whether the excerpt exists afterwards, and its content.
const runCommand = (document: Json, extraArgs: string[] = []) => {
  const dir = mkdtempSync(join(tmpdir(), 'scrub-'));
  try {
    const input = join(dir, 'export.json');
    const output = join(dir, 'excerpt.json');
    writeFileSync(input, JSON.stringify(document));
    const result = spawnSync(
      process.execPath,
      [script, input, output, ...extraArgs],
      { encoding: 'utf8', timeout: 10_000, cwd: dir },
    );
    const written = existsSync(output);
    return {
      result,
      written,
      excerpt: written
        ? (JSON.parse(readFileSync(output, 'utf8')) as Json)
        : undefined,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('the entry point', () => {
  it('exits with an error naming the unknown field and Heart rate, and writes no excerpt', () => {
    const record = heartRate(
      '2026-11-24T09:00:00+02:00',
      '2026-11-24T09:01:00+02:00',
    );
    record.mysteryField = 'not in the table';
    const { result, written } = runCommand(
      exportDocument({
        types: { HeartRate: { status: 'read', records: [record] } },
      }),
    );

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/mysteryField/);
    expect(result.stderr).toMatch(/HeartRate|Heart rate/i);
    expect(written).toBe(false);
  });

  it('writes the excerpt scrub produces for the given count', () => {
    const records = Array.from({ length: 4 }, (_, n) =>
      heartRate(
        `2026-11-24T12:0${n}:00+02:00`,
        `2026-11-24T12:0${n}:30+02:00`,
        80 + n,
      ),
    );
    const document = exportDocument({
      types: { HeartRate: { status: 'read', records } },
    });

    const { result, excerpt } = runCommand(document, ['--count', '2']);

    expect(result.status).toBe(0);
    expect(excerpt).toEqual(scrub(document, { count: 2 }));
    expect(recordsOf(excerpt, 'HeartRate')).toHaveLength(2);
  });
});
