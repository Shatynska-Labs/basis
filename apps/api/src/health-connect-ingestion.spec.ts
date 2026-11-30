// Derived from openspec/changes/ingest-health-connect-metrics/specs/health-connect-ingestion/spec.md
// ("The ingestion refuses a malformed request whole", "The ingestion route
// accepts requests up to 10 MB"), specs/metric-records/spec.md ("The caller's
// metric records can be read over an interval") and
// specs/health-connect-intake/spec.md (the MODIFIED "The intake route accepts
// deliveries up to 10 MB"), and design decision 7, before implementation.
// Provenance of each assertion is recorded in that change's test-plan.md;
// each test name carries it.
//
// These are the scenarios observable without a database, following
// health-connect-intake.spec.ts: a request without a session is refused
// before any session is looked up, and the body parser runs before the guard.
// The application is the API's own `AppModule`, with the body parsers
// `useBodyParsers(app)` applies as `main.ts` applies them, listening on a free
// local port and requested with `fetch`. No database is reachable: the pool
// opens no connection until a query.
import { type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from './app.module.js';
import { useBodyParsers } from './http/body-parsers.js';

const DB_URL = 'postgres://basis:n0t-a-real-pa55word@127.0.0.1:9/basis';
const MIB = 1024 * 1024;

// --- Declared locally (see "Missing shared arrangement" in test-plan.md) ---

/** A heart-rate record in `react-native-health-connect` 4.1.3's shape, as the recorded fixture holds them. */
const heartRateRecord = (index: number) => ({
  metadata: {
    recordingMethod: 0,
    device: null,
    dataOrigin: 'com.sec.android.app.shealth',
    lastModifiedTime: '2026-01-08T05:30:37.743Z',
    id: `HeartRate-size-${index}`,
  },
  samples: [{ beatsPerMinute: 76, time: '2026-01-07T16:10:29.237Z' }],
  startTime: '2026-01-07T16:10:29.237Z',
  endTime: '2026-01-07T16:10:29.237Z',
  startZoneOffset: { totalSeconds: 7200, id: '+02:00' },
  endZoneOffset: { totalSeconds: 7200, id: '+02:00' },
});

/** A valid `HealthConnectRecordsRequest` whose JSON is at least `bytes` long: heart-rate records with distinct ids. */
const recordsOfSize = (bytes: number) => {
  const perRecord = JSON.stringify(heartRateRecord(0)).length + 1;
  return JSON.stringify({
    heartRate: Array.from({ length: Math.ceil(bytes / perRecord) }, (_, i) =>
      heartRateRecord(i),
    ),
  });
};

/** A JSON object whose text is at least `bytes` long. Found in health-connect-intake.spec.ts. */
const jsonOfSize = (bytes: number) =>
  JSON.stringify({ filler: 'x'.repeat(bytes) });

// ---------------------------------------------------------------------------

describe('health-connect-ingestion: the API without a database', () => {
  let app: INestApplication;
  let baseUrl: string;
  const saved: Record<string, string | undefined> = {};

  beforeAll(async () => {
    for (const key of [
      'DATABASE_URL',
      'PORT',
      'APP_VERSION',
      'GOOGLE_CLIENT_IDS',
      'SIGNUP_ALLOWED_EMAILS',
    ]) {
      saved[key] = process.env[key];
    }
    process.env['DATABASE_URL'] = DB_URL;
    delete process.env['PORT'];
    process.env['APP_VERSION'] = '3f2c9e1';
    process.env['GOOGLE_CLIENT_IDS'] = '1-web.apps.googleusercontent.com';
    process.env['SIGNUP_ALLOWED_EMAILS'] = 'ann@example.org';

    app = await NestFactory.create(AppModule, {
      logger: false,
      abortOnError: false,
    });
    useBodyParsers(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const post = (path: string, body: string) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });

  describe('the ingestion refuses a malformed request whole', () => {
    it('records without a session are refused: POST /health-connect/records with no Authorization header is 401 (specified)', async () => {
      const response = await post('/health-connect/records', '{}');
      await response.text();

      expect(response.status).toBe(401);
    });
  });

  describe("the caller's metric records can be read over an interval", () => {
    it('reading needs a session: GET /metrics/records with no Authorization header is 401 (specified)', async () => {
      const response = await fetch(
        `${baseUrl}/metrics/records?from=2026-01-05T00:00:00Z&to=2026-01-06T00:00:00Z`,
      );
      await response.text();

      expect(response.status).toBe(401);
    });
  });

  describe('the ingestion route accepts requests up to 10 MB', () => {
    it('a request over 10 MB is refused: a body of 11 MB posted to POST /health-connect/records is 413 (specified)', async () => {
      const response = await post(
        '/health-connect/records',
        jsonOfSize(11 * MIB),
      );
      await response.text();

      expect(response.status).toBe(413);
    });

    it('a valid 2 MB request without a session reaches the guard: 401, not 413 (derived: control for the refusal above, and the 10 MB parser applies to this route)', async () => {
      const body = recordsOfSize(2 * MIB);
      expect(body.length).toBeGreaterThanOrEqual(2 * MIB);

      const response = await post('/health-connect/records', body);
      await response.text();

      expect(response.status).toBe(401);
    });
  });

  describe('health-connect-intake: the intake route accepts deliveries up to 10 MB (as revised)', () => {
    it('a delivery over 10 MB is refused: a body of 11 MB posted to the intake route is 413 (specified)', async () => {
      const response = await post(
        '/health-connect/deliveries',
        jsonOfSize(11 * MIB),
      );
      await response.text();

      expect(response.status).toBe(413);
    });

    it('other routes keep their limit: a JSON body of 2 MB posted to POST /auth/google is 413 (specified)', async () => {
      const response = await post('/auth/google', jsonOfSize(2 * MIB));
      await response.text();

      expect(response.status).toBe(413);
    });

    it('a POST of 2 MB to the read route /metrics/records keeps the 100 kB limit: 413 (specified: "every route other than" the two)', async () => {
      const response = await post('/metrics/records', jsonOfSize(2 * MIB));
      await response.text();

      expect(response.status).toBe(413);
    });
  });
});
