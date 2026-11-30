import { describe, expect, it } from 'vitest';

import { HealthConnectRecordsRequest } from './index.js';

// A string the ingestion stores may not hold NUL, which PostgreSQL refuses
// in text and jsonb: such a request is a sender's defect, refused with 400
// rather than failing in storage (code review of ingest-health-connect-metrics).
const session = (metadata: Record<string, string>) => ({
  exerciseSessions: [
    {
      metadata: {
        id: 'ExerciseSession-1',
        dataOrigin: 'com.sec.android.app.shealth',
        lastModifiedTime: '2026-01-08T19:36:14.408Z',
        ...metadata,
      },
      startTime: '2026-01-08T19:20:55.992Z',
      endTime: '2026-01-08T19:34:48.177Z',
      exerciseType: 79,
    },
  ],
});

describe('HealthConnectRecordsRequest refuses NUL in a stored string', () => {
  it('accepts the session without NUL', () => {
    expect(HealthConnectRecordsRequest.safeParse(session({})).success).toBe(
      true,
    );
  });

  it.each(['id', 'dataOrigin'])('refuses NUL in metadata.%s', (field) => {
    expect(
      HealthConnectRecordsRequest.safeParse(session({ [field]: 'a\u0000b' }))
        .success,
    ).toBe(false);
  });
});
