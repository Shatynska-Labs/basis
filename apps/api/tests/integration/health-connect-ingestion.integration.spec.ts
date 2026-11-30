// Derived from openspec/changes/ingest-health-connect-metrics/specs/health-connect-ingestion/spec.md,
// specs/metric-records/spec.md and specs/health-connect-intake/spec.md (the
// MODIFIED "The intake route accepts deliveries up to 10 MB"), and design
// decisions 2 to 8, before implementation. Provenance of each assertion is
// recorded in that change's test-plan.md; each test name carries it.
//
// The API is exercised over HTTP against a migrated database of the spec's
// own, migrated by running the migration process (`node dist/migrate.js`;
// the `integration` target depends on `build`), following
// health-connect-intake.integration.spec.ts. The application is the API's
// own `AppModule`, with the body parsers `useBodyParsers(app)` applies as
// `main.ts` applies them; it listens on a free local port and is requested
// with `fetch`. A caller signs in through `POST /auth/google`; only
// `identity`'s `GoogleIdTokenVerifier` is replaced, so no test reaches
// Google, and every metrics adapter is the real one.
//
// Stored records are read through the table and column names design decision
// 4 gives (`metrics.metric_records`: `user_id`, `metric`, `start`, `end`,
// `start_offset_seconds`, `end_offset_seconds`, `value`, `payload`, `source`,
// `source_record_id`, `source_modified_at`). Storage is made to fail by a
// check constraint this spec adds after migrating, refusing any row whose
// `source_record_id` begins with `fail-`: a request holding such a record
// fails in the database at that row, after any rows before it.
//
// Records are the recorded fixture's, as `react-native-health-connect` 4.1.3
// returned them on the reference device; its step daily totals are given the
// offset in effect on the device, +02:00 in January, as the client will
// (design decision 2).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { GoogleIdTokenVerifier } from '@basis/identity-application';
import { failure, success } from '@basis/shared-core';
import { DomainError } from '@basis/shared-domain';
import { freshDatabase, withClient } from '@basis/shared-testing';
import { type INestApplication, type LoggerService } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { AppModule } from '../../src/app.module.js';
import { useBodyParsers } from '../../src/http/body-parsers.js';

const apiRoot = fileURLToPath(new URL('../../', import.meta.url));

const CLIENT_ID = '1-web.apps.googleusercontent.com';
const MIB = 1024 * 1024;
const MARKER = 'com.example.marker';
const SHEALTH = 'com.sec.android.app.shealth';
const INVALID = 'metrics.invalid-health-connect-record';

// --- Declared locally (see "Missing shared arrangement" in test-plan.md) ---

type Json = Record<string, unknown>;

/** Runs the migration process with exactly the environment given beyond PATH. Found in migrate.integration.spec.ts. */
const migrate = (env: Record<string, string>) => {
  const result = spawnSync(process.execPath, ['dist/migrate.js'], {
    cwd: apiRoot,
    encoding: 'utf8',
    timeout: 60_000,
    env: { PATH: process.env.PATH ?? '', ...env },
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
};

/** Rows of `text` with `values`, on a client of the spec's own. Found in health-connect-intake.integration.spec.ts. */
const query = <R extends Record<string, unknown>>(
  url: string,
  text: string,
  values: unknown[] = [],
) =>
  withClient(url, async (client) => (await client.query<R>(text, values)).rows);

interface LogEntry {
  level: string;
  args: unknown[];
}

/** A LoggerService that records every entry, with its level. Found in health-connect-intake.integration.spec.ts. */
const capturingLogger = () => {
  const entries: LogEntry[] = [];
  const at =
    (level: string) =>
    (...args: unknown[]) => {
      entries.push({ level, args });
    };
  const logger: LoggerService = {
    log: at('log'),
    error: at('error'),
    warn: at('warn'),
    debug: at('debug'),
    verbose: at('verbose'),
    fatal: at('fatal'),
  };
  return { logger, entries };
};

/** An entry's arguments as text, with any `Error` spelled out, its cause included. Found in health-connect-intake.integration.spec.ts. */
const serialize = (entry: LogEntry): string =>
  JSON.stringify(entry.args, (_key, value: unknown) =>
    value instanceof Error
      ? {
          name: value.name,
          message: value.message,
          stack: value.stack,
          cause: value.cause,
        }
      : value,
  );

/** Everything written to standard output and standard error while installed. Found in health-connect-intake.integration.spec.ts. */
const captureOutput = () => {
  let written = '';
  const record = (chunk: unknown) => {
    written += typeof chunk === 'string' ? chunk : String(chunk);
    return true;
  };
  const stdout = vi
    .spyOn(process.stdout, 'write')
    .mockImplementation(record as typeof process.stdout.write);
  const stderr = vi
    .spyOn(process.stderr, 'write')
    .mockImplementation(record as typeof process.stderr.write);
  return {
    written: () => written,
    restore: () => {
      stdout.mockRestore();
      stderr.mockRestore();
    },
  };
};

/** The Google account a verified ID token yields (add-identity-authentication design decision 1). */
interface GoogleAccount {
  subject: string;
  email: string;
  displayName: string | null;
}

/** The failure the fake verifier returns for an unknown token. Found in health-connect-intake.integration.spec.ts. */
class RefusedIdToken extends DomainError {
  readonly kind = 'unauthenticated' as const;
  readonly code = 'identity.invalid-id-token';
}

/** A fake `GoogleIdTokenVerifier`: tokens it was told about verify; any other is refused. Found in health-connect-intake.integration.spec.ts. */
const fakeVerifier = () => {
  const accounts = new Map<string, GoogleAccount>();
  return {
    accounts,
    verify: async (idToken: string) => {
      const account = accounts.get(idToken);
      return account
        ? success(account)
        : failure(new RefusedIdToken('The ID token is invalid.'));
    },
  };
};

/** A valid HC Webhook delivery whose JSON is at least `bytes` long. Found in health-connect-intake.integration.spec.ts. */
const deliveryOfSize = (bytes: number) => {
  const record = {
    bpm: 61,
    time: '2026-10-22T08:00:00Z',
    metadata: {
      id: '00000000-0000-0000-0000-000000000000',
      data_origin: 'com.sec.android.app.shealth',
      recording_method: 'automatically_recorded',
      device: { manufacturer: 'Samsung', model: 'SM-R960', type: 'WATCH' },
      last_modified_time: '2026-10-22T08:05:00Z',
    },
  };
  const perRecord = JSON.stringify(record).length + 1;
  return {
    timestamp: '2026-10-22T08:10:00Z',
    app_version: '1.9.25',
    timezone: 'UTC',
    heart_rate: Array.from(
      { length: Math.ceil(bytes / perRecord) },
      () => record,
    ),
  };
};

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

const fixtureRecord = (
  type: 'HeartRate' | 'ExerciseSession' | 'SleepSession',
  index = 0,
) => structuredClone(fixture.types[type].records[index]) as Json;

/** The fixture's daily totals as the client sends them: +02:00 on each instant. */
const dailyTotals = () =>
  fixture.types.Steps.dailyTotals.totals.map((total) => ({
    startTime: `${total.startTime}+02:00`,
    endTime: `${total.endTime}+02:00`,
    count: total.result.COUNT_TOTAL,
  }));

/** A record from the fixture with its metadata changed. */
const withMetadata = (record: Json, metadata: Json): Json => ({
  ...record,
  metadata: { ...(record['metadata'] as Json), ...metadata },
});

/** A heart-rate record in the fixture's shape, identified by `id`. */
const heartRate = (id: string, extra: Json = {}): Json => {
  const { metadata, ...fields } = extra;
  return withMetadata(
    { ...fixtureRecord('HeartRate'), ...fields },
    { id, ...((metadata as Json | undefined) ?? {}) },
  );
};

/** A sleep session from the fixture's first, with its bounds and stages replaced. */
const sleepSession = (
  startTime: string,
  endTime: string,
  stages: { stage: number; startTime: string; endTime: string }[],
): Json => ({ ...fixtureRecord('SleepSession'), startTime, endTime, stages });

// ---------------------------------------------------------------------------

const problemContentType = /^application\/problem\+json\s*(;|$)/i;

const ENV_NAMES = [
  'DATABASE_URL',
  'PORT',
  'APP_VERSION',
  'GOOGLE_CLIENT_IDS',
  'SIGNUP_ALLOWED_EMAILS',
];

const EMAIL_DOMAIN = 'example.org';
const SUBJECTS = Array.from({ length: 80 }, (_, i) => `hci-${i + 1}`);
const ALLOWLIST = SUBJECTS.map((s) => `${s}@${EMAIL_DOMAIN}`).join(',');

interface Caller {
  token: string;
  userId: string;
}

interface StoredRecord {
  metric: string;
  start: Date;
  end: Date | null;
  start_offset_seconds: number | null;
  end_offset_seconds: number | null;
  value: number | null;
  payload: unknown;
  source: string;
  source_record_id: string;
  source_modified_at: Date | null;
}

interface AnsweredRecord {
  metric: string;
  start: string;
  end: string | null;
  value: number | null;
  payload: unknown;
  source: string;
}

describe('health-connect-ingestion (against a migrated database)', () => {
  let url: string;
  let app: INestApplication;
  let baseUrl: string;
  /** Whether the check constraint that makes storage fail could be added (it needs the table). */
  let failProbeReady = false;
  const verifier = fakeVerifier();
  const captured = capturingLogger();
  const saved: Record<string, string | undefined> = {};

  beforeAll(async () => {
    for (const name of ENV_NAMES) saved[name] = process.env[name];

    url = await freshDatabase(inject('postgresUrl'));
    const run = migrate({ DATABASE_URL: url });
    expect(run.status, run.output).toBe(0);
    failProbeReady = await query(
      url,
      `alter table metrics.metric_records
         add constraint test_fail_probe check (source_record_id not like 'fail-%')`,
    ).then(
      () => true,
      () => false,
    );

    process.env['DATABASE_URL'] = url;
    delete process.env['PORT'];
    process.env['APP_VERSION'] = '3f2c9e1';
    process.env['GOOGLE_CLIENT_IDS'] = CLIENT_ID;
    process.env['SIGNUP_ALLOWED_EMAILS'] = ALLOWLIST;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GoogleIdTokenVerifier)
      .useValue(verifier)
      .compile();
    app = moduleRef.createNestApplication({ logger: captured.logger });
    useBodyParsers(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  beforeEach(() => {
    captured.entries.length = 0;
  });

  // --- Helpers over HTTP and the table -------------------------------------

  let subjectIndex = 0;
  /** Signs a new user in, failing unless it answers 200, and returns the session token and user id. */
  const newCaller = async (): Promise<Caller> => {
    const subject = SUBJECTS[subjectIndex];
    subjectIndex += 1;
    if (!subject) throw new Error('add subjects to SUBJECTS');
    const idToken = `id-token-${subject}`;
    verifier.accounts.set(idToken, {
      subject,
      email: `${subject}@${EMAIL_DOMAIN}`,
      displayName: null,
    });
    const response = await fetch(`${baseUrl}/auth/google`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    const body = (await response.json()) as { token?: unknown };
    expect(response.status, JSON.stringify(body)).toBe(200);
    const [user] = await query<{ id: string }>(
      url,
      'select id::text as id from identity.users where google_subject = $1',
      [subject],
    );
    expect(user?.id).toBeTypeOf('string');
    return { token: body.token as string, userId: user?.id as string };
  };

  const postRecords = (caller: Caller | undefined, body: unknown) =>
    fetch(`${baseUrl}/health-connect/records`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(caller ? { authorization: `Bearer ${caller.token}` } : {}),
      },
      body: JSON.stringify(body),
    });

  /** Posts and expects 204, failing with the answer's text otherwise. */
  const ingest = async (caller: Caller, body: unknown) => {
    const response = await postRecords(caller, body);
    const text = await response.text();
    expect(response.status, text).toBe(204);
  };

  const readRecords = (caller: Caller | undefined, search: string) =>
    fetch(`${baseUrl}/metrics/records${search}`, {
      headers: caller ? { authorization: `Bearer ${caller.token}` } : {},
    });

  const interval = (from: string, to: string) =>
    `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

  const recordsOf = (userId: string) =>
    query<StoredRecord & Record<string, unknown>>(
      url,
      `select metric, start, "end", start_offset_seconds, end_offset_seconds,
              value, payload, source, source_record_id, source_modified_at
         from metrics.metric_records
        where user_id::text = $1
        order by start, metric, source_record_id`,
      [userId],
    );

  const recordCount = async () =>
    Number(
      (
        await query<{ count: string }>(
          url,
          'select count(*)::text as count from metrics.metric_records',
        )
      )[0]?.count ?? 0,
    );

  const only = async (userId: string, metric: string) => {
    const records = (await recordsOf(userId)).filter(
      (r) => r.metric === metric,
    );
    expect(records).toHaveLength(1);
    return records[0] as StoredRecord;
  };

  const stageNames = (record: StoredRecord) =>
    ((record.payload as { stages: { stage: string }[] }).stages ?? []).map(
      (s) => s.stage,
    );

  // --- Ingesting -------------------------------------------------------------

  describe("a signed-in caller's Health Connect records are ingested", () => {
    it('elements take the client library’s shapes: the recorded fixture, daily totals with an offset on both instants, is 204 (specified)', async () => {
      const caller = await newCaller();

      const response = await postRecords(caller, {
        stepsDailyTotals: dailyTotals(),
        heartRate: fixture.types.HeartRate.records,
        exerciseSessions: fixture.types.ExerciseSession.records,
        sleepSessions: fixture.types.SleepSession.records,
      });
      const text = await response.text();

      expect(response.status, text).toBe(204);
      // Specified by the requirement text ("translate every element … store them"):
      // 8 daily totals, 30 heart-rate records, 3 exercise and 4 sleep sessions.
      expect(await recordsOf(caller.userId)).toHaveLength(45);
    });

    it('records of every type are stored for the caller: 204 with no body, one steps, heart_rate, workout and sleep record, each from health_connect (specified)', async () => {
      const caller = await newCaller();

      const response = await postRecords(caller, {
        stepsDailyTotals: dailyTotals().slice(0, 1),
        heartRate: [fixtureRecord('HeartRate')],
        exerciseSessions: [fixtureRecord('ExerciseSession')],
        sleepSessions: [fixtureRecord('SleepSession')],
      });
      const text = await response.text();

      expect(response.status).toBe(204);
      expect(text).toBe('');
      const stored = await recordsOf(caller.userId);
      expect(stored.map((r) => r.metric).sort()).toEqual([
        'heart_rate',
        'sleep',
        'steps',
        'workout',
      ]);
      expect(stored.map((r) => r.source)).toEqual([
        'health_connect',
        'health_connect',
        'health_connect',
        'health_connect',
      ]);
    });

    it('an empty request stores nothing: {} is 204 (specified)', async () => {
      const caller = await newCaller();

      const response = await postRecords(caller, {});
      await response.text();

      expect(response.status).toBe(204);
      expect(await recordsOf(caller.userId)).toEqual([]);
    });

    it("records belong to their caller: A posts a heart-rate record, B's records over its interval do not include it (specified)", async () => {
      const a = await newCaller();
      const b = await newCaller();
      await ingest(a, { heartRate: [fixtureRecord('HeartRate', 21)] });

      const response = await readRecords(
        b,
        interval('2026-01-07T21:00:00Z', '2026-01-07T22:00:00Z'),
      );
      const body = (await response.json()) as { records: AnsweredRecord[] };

      expect(response.status).toBe(200);
      expect(body.records).toEqual([]);
      // Derived control: A reads it over the same interval.
      const own = (await (
        await readRecords(
          a,
          interval('2026-01-07T21:00:00Z', '2026-01-07T22:00:00Z'),
        )
      ).json()) as { records: AnsweredRecord[] };
      expect(own.records.map((r) => r.metric)).toEqual(['heart_rate']);
    });
  });

  // --- Refusing --------------------------------------------------------------

  describe('the ingestion refuses a malformed request whole', () => {
    it('one malformed element refuses the request: two valid heart-rate records and an exercise session without exerciseType is 400, nothing stored (specified)', async () => {
      const caller = await newCaller();
      const session = fixtureRecord('ExerciseSession');
      delete session['exerciseType'];

      const response = await postRecords(caller, {
        heartRate: [
          fixtureRecord('HeartRate', 0),
          fixtureRecord('HeartRate', 1),
        ],
        exerciseSessions: [session],
      });
      await response.text();

      expect(response.status).toBe(400);
      // Derived: answered as a problem document (api-http-errors).
      expect(response.headers.get('content-type')).toMatch(problemContentType);
      expect(await recordsOf(caller.userId)).toEqual([]);
    });

    it('an interval ending before it starts is refused: a sleep session ending before it starts is 400 with code metrics.invalid-health-connect-record, nothing stored (specified)', async () => {
      const caller = await newCaller();

      const response = await postRecords(caller, {
        heartRate: [fixtureRecord('HeartRate')],
        sleepSessions: [
          sleepSession('2026-01-08T06:00:00Z', '2026-01-07T22:00:00Z', []),
        ],
      });
      const body = (await response.json()) as Json;

      expect(response.status).toBe(400);
      expect(body['code']).toBe(INVALID);
      expect(await recordsOf(caller.userId)).toEqual([]);
    });

    it('a sleep stage ending before it starts is 400 with code metrics.invalid-health-connect-record, nothing stored (specified by the requirement text)', async () => {
      const caller = await newCaller();

      const response = await postRecords(caller, {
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
      const body = (await response.json()) as Json;

      expect(response.status).toBe(400);
      expect(body['code']).toBe(INVALID);
      expect(await recordsOf(caller.userId)).toEqual([]);
    });

    it('a negative count is refused: a daily total with count -1 is 400, nothing stored (specified)', async () => {
      const caller = await newCaller();

      const response = await postRecords(caller, {
        stepsDailyTotals: [
          {
            startTime: '2026-01-05T00:00:00+02:00',
            endTime: '2026-01-06T00:00:00+02:00',
            count: -1,
          },
        ],
      });
      await response.text();

      expect(response.status).toBe(400);
      expect(await recordsOf(caller.userId)).toEqual([]);
    });

    it('records without a session are refused: no Authorization header is 401, nothing stored (specified)', async () => {
      const before = await recordCount();

      const response = await postRecords(undefined, {
        heartRate: [fixtureRecord('HeartRate')],
      });
      await response.text();

      expect(response.status).toBe(401);
      expect(await recordCount()).toBe(before);
    });
  });

  // --- Whole or nothing ------------------------------------------------------

  describe('a request is stored whole or not at all', () => {
    const manyHeartRates = (count: number, lastId: string) =>
      Array.from({ length: count }, (_, i) =>
        heartRate(i === count - 1 ? lastId : `HeartRate-many-${i + 1}`),
      );

    it('a large request failing in storage stores nothing: 2,500 heart-rate records, the last failing in the database, is 500 and none is stored (specified)', async () => {
      expect(failProbeReady, 'metrics.metric_records must exist').toBe(true);
      const caller = await newCaller();

      const response = await postRecords(caller, {
        heartRate: manyHeartRates(2500, 'fail-2500'),
      });
      await response.text();

      expect(response.status).toBe(500);
      expect(await recordsOf(caller.userId)).toEqual([]);
    });

    it('the same 2,500 records with nothing failing are 204 and all stored (derived: control for the scenario above)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
        heartRate: manyHeartRates(2500, 'HeartRate-many-2500'),
      });

      expect(await recordsOf(caller.userId)).toHaveLength(2500);
    });
  });

  // --- Idempotency -----------------------------------------------------------

  describe('a record is stored once per source record', () => {
    it('a resend does not duplicate: the same exercise session posted twice is one workout record (specified)', async () => {
      const caller = await newCaller();
      const body = { exerciseSessions: [fixtureRecord('ExerciseSession')] };

      await ingest(caller, body);
      await ingest(caller, body);

      const workouts = (await recordsOf(caller.userId)).filter(
        (r) => r.metric === 'workout',
      );
      expect(workouts).toHaveLength(1);
      expect(workouts[0]?.source_record_id).toBe('ExerciseSession-1');
    });

    it('a modified record replaces the stored one: the same metadata.id with a later lastModifiedTime and an added sample (specified)', async () => {
      const caller = await newCaller();
      const original = fixtureRecord('HeartRate');
      await ingest(caller, { heartRate: [original] });

      const modified = withMetadata(
        {
          ...original,
          endTime: '2026-01-07T16:10:49.237Z',
          samples: [
            { beatsPerMinute: 76, time: '2026-01-07T16:10:29.237Z' },
            { beatsPerMinute: 81, time: '2026-01-07T16:10:49.237Z' },
          ],
        },
        { lastModifiedTime: '2026-01-07T21:00:00.000Z' },
      );
      await ingest(caller, { heartRate: [modified] });

      const stored = await only(caller.userId, 'heart_rate');
      expect(
        (stored.payload as { samples: { bpm: number }[] }).samples.map(
          (s) => s.bpm,
        ),
      ).toEqual([76, 81]);
    });

    it('a stale resend changes nothing: a sleep session stored at 2026-01-08T05:31:07Z, resent at 05:00:00Z with different stages, keeps the first stages (specified)', async () => {
      const caller = await newCaller();
      const first = withMetadata(
        sleepSession('2026-01-07T22:00:00Z', '2026-01-07T23:00:00Z', [
          {
            stage: 4,
            startTime: '2026-01-07T22:00:00Z',
            endTime: '2026-01-07T23:00:00Z',
          },
        ]),
        { id: 'SleepSession-1', lastModifiedTime: '2026-01-08T05:31:07Z' },
      );
      const stale = withMetadata(
        sleepSession('2026-01-07T22:00:00Z', '2026-01-07T23:00:00Z', [
          {
            stage: 1,
            startTime: '2026-01-07T22:00:00Z',
            endTime: '2026-01-07T22:30:00Z',
          },
          {
            stage: 6,
            startTime: '2026-01-07T22:30:00Z',
            endTime: '2026-01-07T23:00:00Z',
          },
        ]),
        { id: 'SleepSession-1', lastModifiedTime: '2026-01-08T05:00:00Z' },
      );

      await ingest(caller, { sleepSessions: [first] });
      await ingest(caller, { sleepSessions: [stale] });

      const stored = await only(caller.userId, 'sleep');
      expect(stageNames(stored)).toEqual(['light']);
      // Derived: the value is the first's too.
      expect(stored.value).toBe(3600);
    });

    it('a resend with the same lastModifiedTime replaces the stored record (derived from design decision 5: ">=")', async () => {
      const caller = await newCaller();
      const original = fixtureRecord('HeartRate');
      await ingest(caller, { heartRate: [original] });

      await ingest(caller, {
        heartRate: [
          {
            ...original,
            samples: [{ beatsPerMinute: 99, time: '2026-01-07T16:10:29.237Z' }],
          },
        ],
      });

      const stored = await only(caller.userId, 'heart_rate');
      expect(
        (stored.payload as { samples: { bpm: number }[] }).samples.map(
          (s) => s.bpm,
        ),
      ).toEqual([99]);
    });

    it("a day's step total is replaced as it grows: 1200 then 2411 for 2026-01-05 is one steps record, value 2411 (specified)", async () => {
      const caller = await newCaller();
      const total = (count: number) => ({
        stepsDailyTotals: [
          {
            startTime: '2026-01-05T00:00:00+02:00',
            endTime: '2026-01-06T00:00:00+02:00',
            count,
          },
        ],
      });

      await ingest(caller, total(1200));
      await ingest(caller, total(2411));

      const stored = await only(caller.userId, 'steps');
      expect(stored.value).toBe(2411);
      expect(stored.payload).toEqual({ date: '2026-01-05' });
      expect(stored.source_record_id).toBe('steps-daily:2026-01-05');
    });

    it('the same identifier for two users is two records: A and B each post ExerciseSession-1 and each has their own workout (specified)', async () => {
      const a = await newCaller();
      const b = await newCaller();
      const body = { exerciseSessions: [fixtureRecord('ExerciseSession')] };

      await ingest(a, body);
      await ingest(b, body);

      expect((await only(a.userId, 'workout')).source_record_id).toBe(
        'ExerciseSession-1',
      );
      expect((await only(b.userId, 'workout')).source_record_id).toBe(
        'ExerciseSession-1',
      );
    });
  });

  describe('duplicates within a request are collapsed', () => {
    it('two heart-rate elements with the same metadata.id, the second with the earlier lastModifiedTime: 204, the first is stored (specified)', async () => {
      const caller = await newCaller();
      const first = heartRate('HeartRate-dup', {
        samples: [{ beatsPerMinute: 76, time: '2026-01-07T16:10:29.237Z' }],
        metadata: { lastModifiedTime: '2026-01-07T20:38:57.996Z' },
      });
      const second = heartRate('HeartRate-dup', {
        samples: [{ beatsPerMinute: 99, time: '2026-01-07T16:10:29.237Z' }],
        metadata: { lastModifiedTime: '2026-01-07T20:00:00.000Z' },
      });

      const response = await postRecords(caller, {
        heartRate: [first, second],
      });
      await response.text();

      expect(response.status).toBe(204);
      const stored = await only(caller.userId, 'heart_rate');
      expect(stored.payload).toEqual({
        writer: SHEALTH,
        samples: [{ time: '2026-01-07T16:10:29.237Z', bpm: 76 }],
      });
      expect(stored.source_modified_at?.toISOString()).toBe(
        '2026-01-07T20:38:57.996Z',
      );
    });
  });

  // --- Translation, as stored ------------------------------------------------

  describe('steps come from daily totals', () => {
    it('a daily total becomes a day’s steps: start 2026-01-04T22:00:00Z, end 2026-01-05T22:00:00Z, value 2411, payload date 2026-01-05 (specified)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
        stepsDailyTotals: [
          {
            startTime: '2026-01-05T00:00:00+02:00',
            endTime: '2026-01-06T00:00:00+02:00',
            count: 2411,
          },
        ],
      });

      const stored = await only(caller.userId, 'steps');
      expect(stored.start.toISOString()).toBe('2026-01-04T22:00:00.000Z');
      expect(stored.end?.toISOString()).toBe('2026-01-05T22:00:00.000Z');
      expect(stored.value).toBe(2411);
      expect(stored.payload).toEqual({ date: '2026-01-05' });
    });

    it('step records are ignored: { "steps": [{ "count": 6 }] } is 204 and nothing is stored (specified)', async () => {
      const caller = await newCaller();

      const response = await postRecords(caller, { steps: [{ count: 6 }] });
      await response.text();

      expect(response.status).toBe(204);
      expect(await recordsOf(caller.userId)).toEqual([]);
    });

    it('a restingHeartRate member is ignored: 204 and nothing is stored (specified by the requirement text)', async () => {
      const caller = await newCaller();

      const response = await postRecords(caller, {
        restingHeartRate: [{ beatsPerMinute: 55 }],
      });
      await response.text();

      expect(response.status).toBe(204);
      expect(await recordsOf(caller.userId)).toEqual([]);
    });
  });

  describe("a daily total's instants carry their own offsets", () => {
    it('a day with a clock change keeps both offsets: 2026-03-29T00:00:00+02:00 to 2026-03-30T00:00:00+03:00 (specified)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
        stepsDailyTotals: [
          {
            startTime: '2026-03-29T00:00:00+02:00',
            endTime: '2026-03-30T00:00:00+03:00',
            count: 5000,
          },
        ],
      });

      const stored = await only(caller.userId, 'steps');
      expect(stored.start.toISOString()).toBe('2026-03-28T22:00:00.000Z');
      expect(stored.end?.toISOString()).toBe('2026-03-29T21:00:00.000Z');
      expect(stored.payload).toEqual({ date: '2026-03-29' });
      // Specified: "the stored record keeps both"; the column names are design decision 4's.
      expect(stored.start_offset_seconds).toBe(7200);
      expect(stored.end_offset_seconds).toBe(10800);
    });
  });

  describe('heart rate is stored as samples', () => {
    it('samples are kept: the payload is exactly the writer and its two samples (specified)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
        heartRate: [
          heartRate('HeartRate-samples', {
            endTime: '2026-01-07T16:10:49.237Z',
            samples: [
              { beatsPerMinute: 76, time: '2026-01-07T16:10:29.237Z' },
              { beatsPerMinute: 81, time: '2026-01-07T16:10:49.237Z' },
            ],
          }),
        ],
      });

      const stored = await only(caller.userId, 'heart_rate');
      expect(stored.payload).toEqual({
        writer: 'com.sec.android.app.shealth',
        samples: [
          { time: '2026-01-07T16:10:29.237Z', bpm: 76 },
          { time: '2026-01-07T16:10:49.237Z', bpm: 81 },
        ],
      });
      expect(stored.value).toBeNull();
      expect(stored.start.toISOString()).toBe('2026-01-07T16:10:29.237Z');
      expect(stored.end?.toISOString()).toBe('2026-01-07T16:10:49.237Z');
    });
  });

  describe('exercise sessions become workouts with a normalized type', () => {
    it('a walk from the reference device: type 79 from 19:20:55.992Z to 19:34:48.177Z is value 832, type walking, exerciseType 79 (specified)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
        exerciseSessions: [fixtureRecord('ExerciseSession')],
      });

      const stored = await only(caller.userId, 'workout');
      expect(stored.value).toBe(832);
      expect(stored.payload).toMatchObject({
        type: 'walking',
        exerciseType: 79,
      });
      // Specified by the requirement text: the writer, and the session's bounds.
      expect(stored.payload).toMatchObject({ writer: SHEALTH });
      expect(stored.start.toISOString()).toBe('2026-01-08T19:20:55.992Z');
      expect(stored.end?.toISOString()).toBe('2026-01-08T19:34:48.177Z');
    });

    it('an unknown code is kept as other: type 999 is type other, exerciseType 999 (specified)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
        exerciseSessions: [
          { ...fixtureRecord('ExerciseSession'), exerciseType: 999 },
        ],
      });

      const stored = await only(caller.userId, 'workout');
      expect(stored.payload).toMatchObject({
        type: 'other',
        exerciseType: 999,
      });
    });
  });

  describe('sleep counts asleep stages only', () => {
    it('awake time is not counted: light, awake, deep in 22:00–23:00 is 3000, three stages, the second awake (specified)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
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

      const stored = await only(caller.userId, 'sleep');
      expect(stored.value).toBe(3000);
      expect(stageNames(stored)).toEqual(['light', 'awake', 'deep']);
    });

    it('a session without stages counts its length: 22:00Z to 06:00Z is 28800 (specified)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
        sleepSessions: [
          sleepSession('2026-01-07T22:00:00Z', '2026-01-08T06:00:00Z', []),
        ],
      });

      expect((await only(caller.userId, 'sleep')).value).toBe(28800);
    });
  });

  describe('overlapping and unknown sleep stages', () => {
    it('overlapping and overhanging stages are counted once, within the session: 2400 (specified)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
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

      expect((await only(caller.userId, 'sleep')).value).toBe(2400);
    });

    it('an unknown stage code is not asleep: light 22:00–22:30 and stage 9 22:30–23:00 is 1800, the second stage unknown (specified)', async () => {
      const caller = await newCaller();

      await ingest(caller, {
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

      const stored = await only(caller.userId, 'sleep');
      expect(stored.value).toBe(1800);
      expect(stageNames(stored)[1]).toBe('unknown');
    });
  });

  // --- Logs ----------------------------------------------------------------

  describe("a request's contents are not logged", () => {
    let output: ReturnType<typeof captureOutput> | undefined;

    afterEach(() => {
      output?.restore();
      output = undefined;
    });

    const everythingLogged = () =>
      `${captured.entries.map(serialize).join('\n')}\n${output?.written() ?? ''}`;

    const marked = (record: Json, id?: string) =>
      withMetadata(record, { dataOrigin: MARKER, ...(id ? { id } : {}) });

    it('a stored request leaves no trace of its values in the logs: 204, and no entry contains com.example.marker (specified)', async () => {
      const caller = await newCaller();
      output = captureOutput();

      const response = await postRecords(caller, {
        heartRate: [marked(fixtureRecord('HeartRate'))],
      });
      await response.text();
      output.restore();

      expect(response.status).toBe(204);
      expect(everythingLogged()).not.toContain(MARKER);
    });

    it.each([
      [
        'an exercise session without exerciseType',
        () => {
          const session = marked(fixtureRecord('ExerciseSession'));
          delete session['exerciseType'];
          return { exerciseSessions: [session] };
        },
      ],
      [
        'a sleep session ending before it starts',
        () => ({
          sleepSessions: [
            marked(
              sleepSession('2026-01-08T06:00:00Z', '2026-01-07T22:00:00Z', []),
            ),
          ],
        }),
      ],
    ] as const)(
      'a refused request leaves no trace of its values in the logs: %s is 400, and no entry contains com.example.marker (specified)',
      async (_case, body) => {
        const caller = await newCaller();
        output = captureOutput();

        const response = await postRecords(caller, body());
        const text = await response.text();
        output.restore();

        expect(response.status).toBe(400);
        expect(everythingLogged()).not.toContain(MARKER);
        // Derived from design decisions 3 and 8: the problem names the record, never a value from it.
        expect(text).not.toContain(MARKER);
      },
    );

    it('a request that fails to be stored leaves no trace of its values in the logs: 500, an error entry, and no entry contains com.example.marker (specified)', async () => {
      expect(failProbeReady, 'metrics.metric_records must exist').toBe(true);
      const caller = await newCaller();
      output = captureOutput();

      const response = await postRecords(caller, {
        heartRate: [marked(fixtureRecord('HeartRate'), 'fail-marker')],
      });
      const text = await response.text();
      output.restore();

      expect(response.status).toBe(500);
      const errors = captured.entries.filter((e) => e.level === 'error');
      expect(errors.length).toBeGreaterThanOrEqual(1);
      expect(everythingLogged()).not.toContain(MARKER);
      // Derived from design decision 8: the answer discloses nothing of the request either.
      expect(text).not.toContain(MARKER);
    });
  });

  // --- Size ----------------------------------------------------------------

  describe('the ingestion route accepts requests up to 10 MB', () => {
    it('a large request reaches the ingestion: a valid 2 MB request is 204 (specified)', async () => {
      const caller = await newCaller();
      const records = Array.from({ length: 7000 }, (_, i) =>
        heartRate(`HeartRate-large-${i + 1}`),
      );
      const body = { heartRate: records };
      expect(JSON.stringify(body).length).toBeGreaterThanOrEqual(2 * MIB);

      const response = await postRecords(caller, body);
      const text = await response.text();

      expect(response.status, text).toBe(204);
    });
  });

  // --- Reading -------------------------------------------------------------

  describe("metric-records: the caller's metric records can be read over an interval", () => {
    it('records in the interval are answered in order: steps from 2026-01-04T22:00:00Z and the workout, not the heart_rate record of 2026-01-12T06:00:00Z (specified)', async () => {
      const caller = await newCaller();
      await ingest(caller, {
        stepsDailyTotals: dailyTotals().slice(0, 1),
        exerciseSessions: [fixtureRecord('ExerciseSession')],
        heartRate: [
          heartRate('HeartRate-later', {
            startTime: '2026-01-12T06:00:00Z',
            endTime: '2026-01-12T06:00:00Z',
            samples: [{ beatsPerMinute: 60, time: '2026-01-12T06:00:00Z' }],
          }),
        ],
      });

      const response = await readRecords(
        caller,
        interval('2026-01-05T00:00:00+02:00', '2026-01-12T00:00:00+02:00'),
      );
      const body = (await response.json()) as { records: AnsweredRecord[] };

      expect(response.status).toBe(200);
      expect(body.records.map((r) => r.metric)).toEqual(['steps', 'workout']);
      const [steps, workout] = body.records;
      // Specified: each as { metric, start, end, value, payload, source }, instants in UTC.
      expect(Object.keys(steps ?? {}).sort()).toEqual([
        'end',
        'metric',
        'payload',
        'source',
        'start',
        'value',
      ]);
      expect(steps?.start).toMatch(/Z$/);
      expect(new Date(steps?.start ?? '').toISOString()).toBe(
        '2026-01-04T22:00:00.000Z',
      );
      expect(new Date(steps?.end ?? '').toISOString()).toBe(
        '2026-01-05T22:00:00.000Z',
      );
      expect(steps).toMatchObject({
        value: 2411,
        payload: { date: '2026-01-05' },
        source: 'health_connect',
      });
      expect(workout?.start).toMatch(/Z$/);
      expect(new Date(workout?.start ?? '').toISOString()).toBe(
        '2026-01-08T19:20:55.992Z',
      );
      expect(workout).toMatchObject({
        value: 832,
        payload: { writer: SHEALTH, type: 'walking', exerciseType: 79 },
        source: 'health_connect',
      });
    });

    it('records starting together are ordered by metric (specified: "ordered by start and then by metric")', async () => {
      const caller = await newCaller();
      await ingest(caller, {
        exerciseSessions: [
          {
            ...fixtureRecord('ExerciseSession'),
            startTime: '2026-01-07T21:00:00Z',
            endTime: '2026-01-07T21:30:00Z',
          },
        ],
        heartRate: [fixtureRecord('HeartRate', 21)],
      });

      const body = (await (
        await readRecords(
          caller,
          interval('2026-01-07T00:00:00Z', '2026-01-08T00:00:00Z'),
        )
      ).json()) as { records: AnsweredRecord[] };

      expect(body.records.map((r) => r.metric)).toEqual([
        'heart_rate',
        'workout',
      ]);
    });

    it('a record starting exactly at from is answered, and one starting exactly at to is not (specified: "at or after from and before to")', async () => {
      const caller = await newCaller();
      await ingest(caller, {
        stepsDailyTotals: [
          {
            startTime: '2026-01-05T00:00:00+02:00',
            endTime: '2026-01-06T00:00:00+02:00',
            count: 1,
          },
          {
            startTime: '2026-01-06T00:00:00+02:00',
            endTime: '2026-01-07T00:00:00+02:00',
            count: 2,
          },
        ],
      });

      const body = (await (
        await readRecords(
          caller,
          interval('2026-01-04T22:00:00Z', '2026-01-05T22:00:00Z'),
        )
      ).json()) as { records: AnsweredRecord[] };

      expect(body.records.map((r) => r.value)).toEqual([1]);
    });

    it('a heart_rate record is answered with value null (specified: "end and value null where absent")', async () => {
      const caller = await newCaller();
      await ingest(caller, { heartRate: [fixtureRecord('HeartRate', 21)] });

      const body = (await (
        await readRecords(
          caller,
          interval('2026-01-07T21:00:00Z', '2026-01-07T22:00:00Z'),
        )
      ).json()) as { records: AnsweredRecord[] };

      expect(body.records).toHaveLength(1);
      expect(body.records[0]?.value).toBeNull();
      expect(new Date(body.records[0]?.end ?? '').toISOString()).toBe(
        '2026-01-07T21:59:59.999Z',
      );
    });

    it("only the caller's records are answered: A has records, B's answer over the same interval holds none of them (specified)", async () => {
      const a = await newCaller();
      const b = await newCaller();
      await ingest(a, {
        stepsDailyTotals: dailyTotals(),
        exerciseSessions: fixture.types.ExerciseSession.records,
      });

      const response = await readRecords(
        b,
        interval('2026-01-05T00:00:00+02:00', '2026-01-12T00:00:00+02:00'),
      );
      const body = (await response.json()) as { records: AnsweredRecord[] };

      expect(response.status).toBe(200);
      expect(body.records).toEqual([]);
    });

    it('reading needs a session: GET /metrics/records without a valid session is 401 (specified)', async () => {
      const response = await readRecords(
        { token: 'not-a-session', userId: '' },
        interval('2026-01-05T00:00:00Z', '2026-01-06T00:00:00Z'),
      );
      await response.text();

      expect(response.status).toBe(401);
    });
  });

  describe('metric-records: the interval is bounded', () => {
    it.each([
      ['a missing bound', '?from=2026-01-05T00:00:00Z'],
      [
        'a reversed interval',
        `?from=${encodeURIComponent('2026-01-06T00:00:00Z')}&to=${encodeURIComponent('2026-01-05T00:00:00Z')}`,
      ],
      [
        'an interval over 31 days',
        `?from=${encodeURIComponent('2026-01-01T00:00:00Z')}&to=${encodeURIComponent('2026-02-02T00:00:00Z')}`,
      ],
    ] as const)('%s is refused: 400 (specified)', async (_case, search) => {
      const caller = await newCaller();

      const response = await readRecords(caller, search);
      await response.text();

      expect(response.status).toBe(400);
      // Derived: answered as a problem document (api-http-errors).
      expect(response.headers.get('content-type')).toMatch(problemContentType);
    });
  });

  // --- The intake, as revised ----------------------------------------------

  describe('health-connect-intake: the intake route accepts deliveries up to 10 MB (as revised)', () => {
    it('a large delivery reaches the intake route: a valid 2 MB delivery is 204 (specified)', async () => {
      const caller = await newCaller();
      const large = deliveryOfSize(2 * MIB);
      expect(JSON.stringify(large).length).toBeGreaterThanOrEqual(2 * MIB);

      const response = await fetch(`${baseUrl}/health-connect/deliveries`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${caller.token}`,
        },
        body: JSON.stringify(large),
      });
      await response.text();

      expect(response.status).toBe(204);
    });
  });
});
