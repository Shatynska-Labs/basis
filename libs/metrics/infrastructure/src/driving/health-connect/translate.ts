import type { MetricRecord } from '@basis/metrics-application';
import type {
  HealthConnectExerciseSession,
  HealthConnectHeartRateRecord,
  HealthConnectRecordsRequest,
  HealthConnectSleepSession,
  HealthConnectStepsDailyTotal,
} from '@basis/metrics-contracts';
import { failure, type Result, success } from '@basis/shared-core';

// The Health Connect anti-corruption layer (ADR-0012 §1;
// ingest-health-connect-metrics design decision 3): a pure translation of the
// request into normalized metric records. Nothing of Health Connect's format
// passes beyond it.

export const INVALID_HEALTH_CONNECT_RECORD =
  'metrics.invalid-health-connect-record';

/** A record the sender got wrong; its detail names the record, never a value from it. */
export interface InvalidHealthConnectRecord {
  code: typeof INVALID_HEALTH_CONNECT_RECORD;
  detail: string;
}

const SOURCE = 'health_connect';

const WORKOUT_TYPES: Readonly<Record<number, string>> = {
  79: 'walking',
  56: 'running',
  57: 'running',
  70: 'strength',
  81: 'strength',
  13: 'strength',
  8: 'biking',
  9: 'biking',
};

const STAGE_NAMES = [
  'unknown',
  'awake',
  'sleeping',
  'out-of-bed',
  'light',
  'deep',
  'rem',
] as const;

const ASLEEP_STAGES: ReadonlySet<number> = new Set([2, 4, 5, 6]);

class Refused extends Error {
  constructor(readonly detail: string) {
    super(detail);
  }
}

/** The offset written on an ISO date-time, in seconds east of UTC. */
const offsetOf = (dateTime: string): number => {
  const match = /([+-])(\d{2}):(\d{2})$/.exec(dateTime);
  if (!match) return 0;
  const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60;
  return match[1] === '-' ? -seconds : seconds;
};

const wholeSeconds = (milliseconds: number) => Math.floor(milliseconds / 1000);

const interval = (
  what: string,
  startTime: string,
  endTime: string,
): { start: Date; end: Date } => {
  const start = new Date(startTime);
  const end = new Date(endTime);
  if (end < start) throw new Refused(`${what} ends before it starts.`);
  return { start, end };
};

const healthConnectRecord = (
  what: string,
  record:
    | HealthConnectHeartRateRecord
    | HealthConnectExerciseSession
    | HealthConnectSleepSession,
) => ({
  ...interval(what, record.startTime, record.endTime),
  startOffsetSeconds: record.startZoneOffset?.totalSeconds ?? null,
  endOffsetSeconds: record.endZoneOffset?.totalSeconds ?? null,
  source: SOURCE,
  sourceRecordId: record.metadata.id,
  sourceModifiedAt: new Date(record.metadata.lastModifiedTime),
});

const steps = (
  total: HealthConnectStepsDailyTotal,
  index: number,
): MetricRecord => {
  // The local date as Health Connect aggregated it, written before the offset.
  const date = total.startTime.slice(0, 10);
  return {
    metric: 'steps',
    ...interval(`stepsDailyTotals[${index}]`, total.startTime, total.endTime),
    startOffsetSeconds: offsetOf(total.startTime),
    endOffsetSeconds: offsetOf(total.endTime),
    value: total.count,
    payload: { date },
    source: SOURCE,
    sourceRecordId: `steps-daily:${date}`,
    sourceModifiedAt: null,
  };
};

const heartRate = (
  record: HealthConnectHeartRateRecord,
  index: number,
): MetricRecord => ({
  metric: 'heart_rate',
  ...healthConnectRecord(`heartRate[${index}]`, record),
  value: null,
  payload: {
    writer: record.metadata.dataOrigin,
    samples: record.samples.map((sample) => ({
      time: new Date(sample.time).toISOString(),
      bpm: sample.beatsPerMinute,
    })),
  },
});

const workout = (
  session: HealthConnectExerciseSession,
  index: number,
): MetricRecord => {
  const base = healthConnectRecord(`exerciseSessions[${index}]`, session);
  return {
    metric: 'workout',
    ...base,
    value: wholeSeconds(base.end.getTime() - base.start.getTime()),
    payload: {
      writer: session.metadata.dataOrigin,
      type: WORKOUT_TYPES[session.exerciseType] ?? 'other',
      exerciseType: session.exerciseType,
    },
  };
};

/** Milliseconds covered by the intervals, overlaps counted once. */
const covered = (intervals: { start: number; end: number }[]): number => {
  let total = 0;
  let reach = -Infinity;
  for (const { start, end } of [...intervals].sort(
    (a, b) => a.start - b.start,
  )) {
    const from = Math.max(start, reach);
    if (end > from) total += end - from;
    reach = Math.max(reach, end);
  }
  return total;
};

const sleep = (
  session: HealthConnectSleepSession,
  index: number,
): MetricRecord => {
  const what = `sleepSessions[${index}]`;
  const base = healthConnectRecord(what, session);
  const sessionStart = base.start.getTime();
  const sessionEnd = base.end.getTime();
  const stages = (session.stages ?? []).map((stage, stageIndex) => ({
    code: stage.stage,
    ...interval(
      `${what}.stages[${stageIndex}]`,
      stage.startTime,
      stage.endTime,
    ),
  }));
  const asleep =
    stages.length === 0
      ? sessionEnd - sessionStart
      : covered(
          stages
            .filter((stage) => ASLEEP_STAGES.has(stage.code))
            .map((stage) => ({
              start: Math.max(stage.start.getTime(), sessionStart),
              end: Math.min(stage.end.getTime(), sessionEnd),
            })),
        );
  return {
    metric: 'sleep',
    ...base,
    value: wholeSeconds(asleep),
    payload: {
      writer: session.metadata.dataOrigin,
      stages: stages.map((stage) => ({
        stage: STAGE_NAMES[stage.code] ?? 'unknown',
        start: stage.start.toISOString(),
        end: stage.end.toISOString(),
      })),
    },
  };
};

/** The request's records as metric records, or the first record the sender got wrong. */
export const translateHealthConnectRecords = (
  request: HealthConnectRecordsRequest,
): Result<InvalidHealthConnectRecord, MetricRecord[]> => {
  try {
    return success([
      ...(request.stepsDailyTotals ?? []).map(steps),
      ...(request.heartRate ?? []).map(heartRate),
      ...(request.exerciseSessions ?? []).map(workout),
      ...(request.sleepSessions ?? []).map(sleep),
    ]);
  } catch (error) {
    if (error instanceof Refused) {
      return failure({
        code: INVALID_HEALTH_CONNECT_RECORD,
        detail: error.detail,
      });
    }
    throw error;
  }
};
