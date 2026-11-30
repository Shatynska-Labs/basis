// Derived from openspec/changes/ingest-health-connect-metrics/specs/health-connect-ingestion/spec.md
// ("Duplicates within a request are collapsed", "A record is stored once per
// source record") and design decision 5, before implementation. Provenance of
// each assertion is recorded in that change's test-plan.md; each test name
// carries it.
//
// A unit spec of the `RecordMetrics` handler with an in-memory fake of the
// write port (AGENTS.md, Testing Strategy), following handlers.spec.ts. The
// same behaviour is observed over HTTP against PostgreSQL in
// apps/api/tests/integration/health-connect-ingestion.integration.spec.ts.
//
// Assumed, and listed as unresolved project questions in test-plan.md:
//   - the command lives in `commands/record-metrics/`, named as metrics'
//     existing command is: `new RecordMetrics(userId, records)` and
//     `new RecordMetricsHandler(metricRecordRepository)`;
//   - `MetricRecordRepository.upsert(userId, records)` is called once per
//     command, with the records left after duplicates are collapsed;
//   - a `MetricRecord`'s `sourceModifiedAt` is a `Date`, or `null` where the
//     source carries none (a step daily total).
// What `execute` resolves to is not asserted.
import { describe, expect, it } from 'vitest';

import { RecordMetrics } from './commands/record-metrics/record-metrics.command.js';
import { RecordMetricsHandler } from './commands/record-metrics/record-metrics.handler.js';

// --- Declared locally (see "Missing shared arrangement" in test-plan.md) ---

/** The parts of `MetricRecord` (design decision 3) these tests build and read. */
interface Record_ {
  metric: string;
  start: Date;
  end: Date | null;
  startOffsetSeconds: number | null;
  endOffsetSeconds: number | null;
  value: number | null;
  payload: unknown;
  source: string;
  sourceRecordId: string;
  sourceModifiedAt: Date | null;
}

/** An in-memory fake of `MetricRecordRepository`, recording every `upsert`. */
const recordingRepository = () => {
  const calls: { userId: string; records: Record_[] }[] = [];
  return {
    calls,
    upsert: async (userId: string, records: readonly Record_[]) => {
      calls.push({ userId, records: [...records] });
    },
  };
};

/** A heart-rate `MetricRecord` with one sample, identified by `id`, modified at `modifiedAt`. */
const heartRate = (
  id: string,
  modifiedAt: string | null,
  bpm: number,
): Record_ => ({
  metric: 'heart_rate',
  start: new Date('2026-01-07T16:10:29.237Z'),
  end: new Date('2026-01-07T16:10:29.237Z'),
  startOffsetSeconds: 7200,
  endOffsetSeconds: 7200,
  value: null,
  payload: {
    writer: 'com.sec.android.app.shealth',
    samples: [{ time: '2026-01-07T16:10:29.237Z', bpm }],
  },
  source: 'health_connect',
  sourceRecordId: id,
  sourceModifiedAt: modifiedAt === null ? null : new Date(modifiedAt),
});

// ---------------------------------------------------------------------------

const record = async (userId: string, records: Record_[]) => {
  const repository = recordingRepository();
  await new RecordMetricsHandler(repository as never).execute(
    new RecordMetrics(userId, records as never),
  );
  return repository.calls;
};

describe('RecordMetrics: duplicates within a request are collapsed', () => {
  it('of two elements with the same identifier, the second with the earlier lastModifiedTime, the first is kept (specified)', async () => {
    const first = heartRate('HeartRate-1', '2026-01-07T20:38:57.996Z', 76);
    const second = heartRate('HeartRate-1', '2026-01-07T20:00:00.000Z', 99);

    const calls = await record('user-a', [first, second]);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.records).toEqual([first]);
  });

  it('of two elements with the same identifier, the second with the later lastModifiedTime, the second is kept (specified: "the latest modification time")', async () => {
    const first = heartRate('HeartRate-1', '2026-01-07T20:00:00.000Z', 76);
    const second = heartRate('HeartRate-1', '2026-01-07T20:38:57.996Z', 99);

    const calls = await record('user-a', [first, second]);

    expect(calls[0]?.records).toEqual([second]);
  });

  it('of elements with the same identifier and no modification time, the last is kept (specified: "else the last")', async () => {
    const steps = (count: number): Record_ => ({
      metric: 'steps',
      start: new Date('2026-01-04T22:00:00Z'),
      end: new Date('2026-01-05T22:00:00Z'),
      startOffsetSeconds: 7200,
      endOffsetSeconds: 7200,
      value: count,
      payload: { date: '2026-01-05' },
      source: 'health_connect',
      sourceRecordId: 'steps-daily:2026-01-05',
      sourceModifiedAt: null,
    });

    const calls = await record('user-a', [
      steps(1200),
      steps(2411),
      steps(1800),
    ]);

    expect(calls[0]?.records).toEqual([steps(1800)]);
  });

  it('of three elements with the same identifier, the one with the latest modification time is kept wherever it stands (specified)', async () => {
    const early = heartRate('HeartRate-1', '2026-01-07T19:00:00.000Z', 70);
    const latest = heartRate('HeartRate-1', '2026-01-07T21:00:00.000Z', 80);
    const middle = heartRate('HeartRate-1', '2026-01-07T20:00:00.000Z', 90);

    const calls = await record('user-a', [early, latest, middle]);

    expect(calls[0]?.records).toEqual([latest]);
  });

  it('elements with different identifiers are all kept, for the caller (specified: a record is stored once per source record)', async () => {
    const one = heartRate('HeartRate-1', '2026-01-07T20:38:57.996Z', 76);
    const two = heartRate('HeartRate-2', '2026-01-07T20:38:57.996Z', 81);

    const calls = await record('user-b', [one, two]);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.userId).toBe('user-b');
    expect(calls[0]?.records).toHaveLength(2);
    expect(calls[0]?.records).toEqual(expect.arrayContaining([one, two]));
  });
});
