import { z } from 'zod';

// The ingestion's request (ingest-health-connect-metrics design decision 2):
// Health Connect records in the shapes `react-native-health-connect` 4.1.3
// returns, validated for the fields the translation reads; unknown keys are
// stripped. A step daily total is the one shape that is not Health
// Connect's: its instants carry the offset in effect on the device.

const Instant = z.iso.datetime({ offset: true });

const ZoneOffset = z
  .object({ id: z.string(), totalSeconds: z.number().int() })
  .nullish();

const NonNegativeInteger = z.number().int().nonnegative();

// PostgreSQL refuses NUL in text and jsonb, so a string the ingestion stores
// is refused here, as a sender's defect, rather than failing in storage.
const StoredText = z.string().refine((text) => !text.includes('\u0000'), {
  message: 'must not contain NUL',
});

const Metadata = z.object({
  id: StoredText.refine((text) => text.length > 0, {
    message: 'must not be empty',
  }),
  dataOrigin: StoredText,
  lastModifiedTime: Instant,
});

const IntervalRecord = {
  metadata: Metadata,
  startTime: Instant,
  endTime: Instant,
  startZoneOffset: ZoneOffset,
  endZoneOffset: ZoneOffset,
};

export const HealthConnectStepsDailyTotal = z.object({
  startTime: Instant,
  endTime: Instant,
  count: NonNegativeInteger,
});
export type HealthConnectStepsDailyTotal = z.infer<
  typeof HealthConnectStepsDailyTotal
>;

export const HealthConnectHeartRateRecord = z.object({
  ...IntervalRecord,
  samples: z.array(
    z.object({ time: Instant, beatsPerMinute: NonNegativeInteger }),
  ),
});
export type HealthConnectHeartRateRecord = z.infer<
  typeof HealthConnectHeartRateRecord
>;

export const HealthConnectExerciseSession = z.object({
  ...IntervalRecord,
  exerciseType: z.number().int(),
});
export type HealthConnectExerciseSession = z.infer<
  typeof HealthConnectExerciseSession
>;

export const HealthConnectSleepSession = z.object({
  ...IntervalRecord,
  stages: z
    .array(
      z.object({
        stage: z.number().int(),
        startTime: Instant,
        endTime: Instant,
      }),
    )
    .optional(),
});
export type HealthConnectSleepSession = z.infer<
  typeof HealthConnectSleepSession
>;

export const HealthConnectRecordsRequest = z.object({
  stepsDailyTotals: z.array(HealthConnectStepsDailyTotal).optional(),
  heartRate: z.array(HealthConnectHeartRateRecord).optional(),
  exerciseSessions: z.array(HealthConnectExerciseSession).optional(),
  sleepSessions: z.array(HealthConnectSleepSession).optional(),
});
export type HealthConnectRecordsRequest = z.infer<
  typeof HealthConnectRecordsRequest
>;
