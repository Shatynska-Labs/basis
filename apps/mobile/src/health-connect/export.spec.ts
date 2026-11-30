// Derived from openspec/changes/read-health-connect-on-the-device/specs/mobile-health-connect-export/spec.md
// before implementation. The module, `exportHealthConnect({ client, now })`,
// and its client port (`isAvailable`, `requestRead`, `readPage`,
// `aggregateStepsPerDay`) are the design's decision 3; the document's form is
// its decision 4. The port's method signatures are not stated anywhere; the
// ones the fake below assumes are unresolved project questions in the
// change's test-plan.md, which also records the provenance of each assertion.
import { exportHealthConnect } from './export';

type Json = Record<string, unknown>;

const TYPES = [
  'Steps',
  'HeartRate',
  'ExerciseSession',
  'SleepSession',
  'RestingHeartRate',
] as const;
type RecordType = (typeof TYPES)[number];

const DAY = 86_400_000;
const NOW = new Date('2026-11-30T08:00:00.000Z');

// --- Arrangement, declared locally (see "Missing shared arrangement" in
// test-plan.md): a fake of the client port.
//
// Assumed signatures:
//   isAvailable(): Promise<boolean>
//   requestRead(types): Promise<granted>, where `types` are record type names
//     or `{ accessType: 'read', recordType }` permissions, and `granted` is the
//     subset of what was passed, in the same form
//   readPage(recordType, { startTime, endTime, pageToken? })
//     : Promise<{ records, pageToken? }>
//   aggregateStepsPerDay({ startTime, endTime }): Promise<totals[]>
type Page = { records: Json[]; pageToken?: string };
type FakeOptions = {
  available?: boolean | Error;
  denied?: RecordType[];
  pages?: Partial<Record<RecordType, Page[] | Error>>;
  totals?: Json[] | Error;
};

const recordTypeOf = (permission: unknown) =>
  typeof permission === 'string'
    ? permission
    : (permission as { recordType: string }).recordType;

const fakeClient = (options: FakeOptions = {}) => {
  const calls = {
    isAvailable: 0,
    requestRead: [] as unknown[][],
    readPage: [] as { type: string; options: Json }[],
    aggregateStepsPerDay: [] as Json[],
  };
  const client = {
    isAvailable: async () => {
      calls.isAvailable += 1;
      if (options.available instanceof Error) throw options.available;
      return options.available ?? true;
    },
    requestRead: async (permissions: unknown[]) => {
      calls.requestRead.push(permissions);
      const denied = new Set<string>(options.denied ?? []);
      return permissions.filter((p) => !denied.has(recordTypeOf(p)));
    },
    readPage: async (type: RecordType, readOptions: Json = {}) => {
      calls.readPage.push({ type, options: readOptions });
      const pages = options.pages?.[type] ?? [{ records: [] }];
      if (pages instanceof Error) throw pages;
      const index = readOptions.pageToken
        ? pages.findIndex(
            (_, n) => pages[n - 1]?.pageToken === readOptions.pageToken,
          )
        : 0;
      return pages[index] ?? { records: [] };
    },
    aggregateStepsPerDay: async (range: Json) => {
      calls.aggregateStepsPerDay.push(range);
      if (options.totals instanceof Error) throw options.totals;
      return options.totals ?? [];
    },
  };
  return {
    client: client as unknown as Parameters<
      typeof exportHealthConnect
    >[0]['client'],
    calls,
  };
};

const record = (type: string, n: number): Json => ({
  startTime: new Date(NOW.getTime() - DAY + n * 60_000).toISOString(),
  endTime: new Date(NOW.getTime() - DAY + n * 60_000 + 30_000).toISOString(),
  metadata: { id: `${type}-synthetic-${n}`, dataOrigin: 'com.example.writer' },
});

const run = async (options: FakeOptions = {}) => {
  const fake = fakeClient(options);
  const document = (await exportHealthConnect({
    client: fake.client,
    now: NOW,
  })) as unknown as Json & {
    types: Record<RecordType, Json>;
    range: Json;
  };
  return { document, calls: fake.calls };
};

const time = (value: unknown) => new Date(value as string | Date).getTime();

// --- Permissions

describe('the export asks for read access to the five types', () => {
  it('requests read access to exactly the five types and no write access', async () => {
    const { calls } = await run();

    expect(calls.requestRead).toHaveLength(1);
    const requested = calls.requestRead[0] as unknown[];
    for (const permission of requested) {
      if (typeof permission !== 'string') {
        expect(permission).toMatchObject({ accessType: 'read' });
      }
    }
    expect(requested.map(recordTypeOf).sort()).toEqual([...TYPES].sort());
  });
});

// --- Availability

describe('Health Connect must be available', () => {
  it.each([
    ['is not available', false],
    ['cannot be initialised', new Error('initialisation failed')],
  ] as const)(
    'requests no permission and reads nothing when Health Connect %s',
    async (_, available) => {
      const fake = fakeClient({ available });

      await exportHealthConnect({ client: fake.client, now: NOW }).catch(
        () => undefined,
      );

      expect(fake.calls.requestRead).toHaveLength(0);
      expect(fake.calls.readPage).toHaveLength(0);
      expect(fake.calls.aggregateStepsPerDay).toHaveLength(0);
    },
  );
});

// --- Reading

describe('each permitted type is read in full over the last seven days', () => {
  it('holds the records of both Heart rate pages, in the order returned', async () => {
    const first = [record('HeartRate', 1), record('HeartRate', 2)];
    const second = [record('HeartRate', 3)];
    const { document, calls } = await run({
      pages: {
        HeartRate: [
          { records: first, pageToken: 'page-2' },
          { records: second },
        ],
      },
    });

    expect(document.types.HeartRate.status).toBe('read');
    expect(document.types.HeartRate.records).toStrictEqual([
      ...first,
      ...second,
    ]);
    const heartRateReads = calls.readPage.filter((c) => c.type === 'HeartRate');
    expect(heartRateReads).toHaveLength(2);
    expect(heartRateReads[1]?.options.pageToken).toBe('page-2');
  });

  it('reads every type from seven days before the start to the start', async () => {
    const { calls } = await run();

    expect(new Set(calls.readPage.map((c) => c.type))).toEqual(new Set(TYPES));
    for (const { options } of calls.readPage) {
      expect(time(options.startTime)).toBe(NOW.getTime() - 7 * DAY);
      expect(time(options.endTime)).toBe(NOW.getTime());
    }
  });
});

// --- Daily step totals

describe("Steps carries Health Connect's daily totals", () => {
  it('reads the totals from local midnight of the first day to the start, and holds them beside the records', async () => {
    const totals = Array.from({ length: 8 }, (_, n) => ({
      result: { COUNT_TOTAL: 1000 + n, dataOrigins: ['com.example.writer'] },
      startTime: `2026-11-${23 + n}T00:00`,
      endTime: n === 7 ? '2026-11-30T10:00' : `2026-11-${24 + n}T00:00`,
    }));
    const steps = [record('Steps', 1)];
    const { document, calls } = await run({
      pages: { Steps: [{ records: steps }] },
      totals,
    });

    expect(calls.aggregateStepsPerDay).toHaveLength(1);
    const range = calls.aggregateStepsPerDay[0] as Json;
    const firstMidnight = new Date(NOW.getTime() - 7 * DAY);
    firstMidnight.setHours(0, 0, 0, 0);
    expect(time(range.startTime)).toBe(firstMidnight.getTime());
    expect(time(range.endTime)).toBe(NOW.getTime());

    expect(document.types.Steps).toMatchObject({
      status: 'read',
      records: steps,
      dailyTotals: { status: 'read', totals },
    });
  });

  it('keeps the Steps records and marks the totals failed with the message when the totals throw', async () => {
    const steps = [record('Steps', 1)];
    const { document } = await run({
      pages: { Steps: [{ records: steps }] },
      totals: new Error('aggregation refused'),
    });

    expect(document.types.Steps.status).toBe('read');
    expect(document.types.Steps.records).toStrictEqual(steps);
    expect(document.types.Steps.dailyTotals).toMatchObject({
      status: 'failed',
      message: 'aggregation refused',
    });
  });

  it('does not read the totals when Steps is denied', async () => {
    const { calls } = await run({ denied: ['Steps'] });

    expect(calls.aggregateStepsPerDay).toHaveLength(0);
  });
});

// --- Per-type outcome

describe('a type that cannot be read does not stop the others', () => {
  it('marks Sleep denied, holds no Sleep records and the records of the four others', async () => {
    const pages = Object.fromEntries(
      TYPES.map((type) => [type, [{ records: [record(type, 1)] }]]),
    ) as FakeOptions['pages'];
    const { document, calls } = await run({ denied: ['SleepSession'], pages });

    expect(document.types.SleepSession.status).toBe('denied');
    expect(document.types.SleepSession.records ?? []).toEqual([]);
    expect(calls.readPage.some((c) => c.type === 'SleepSession')).toBe(false);
    for (const type of TYPES.filter((t) => t !== 'SleepSession')) {
      expect(document.types[type]).toMatchObject({
        status: 'read',
        records: [record(type, 1)],
      });
    }
  });

  it('marks Exercise failed with the message and holds the records of the others', async () => {
    const pages = Object.fromEntries(
      TYPES.map((type) => [type, [{ records: [record(type, 1)] }]]),
    ) as FakeOptions['pages'];
    const { document } = await run({
      pages: { ...pages, ExerciseSession: new Error('read refused') },
    });

    expect(document.types.ExerciseSession).toMatchObject({
      status: 'failed',
      message: 'read refused',
    });
    for (const type of TYPES.filter((t) => t !== 'ExerciseSession')) {
      expect(document.types[type]).toMatchObject({
        status: 'read',
        records: [record(type, 1)],
      });
    }
  });
});

// --- The document

describe('the export is one JSON document', () => {
  it('holds the time, the range and an entry read for each of the five types, through JSON', async () => {
    const pages = Object.fromEntries(
      TYPES.map((type) => [type, [{ records: [record(type, 1)] }]]),
    ) as FakeOptions['pages'];
    const { document } = await run({ pages });

    const parsed = JSON.parse(JSON.stringify(document)) as typeof document;
    expect(time(parsed.exportedAt)).toBe(NOW.getTime());
    expect(time(parsed.range.start)).toBe(NOW.getTime() - 7 * DAY);
    expect(time(parsed.range.end)).toBe(NOW.getTime());
    expect(Object.keys(parsed.types).sort()).toEqual([...TYPES].sort());
    for (const type of TYPES) {
      expect(parsed.types[type]).toMatchObject({
        status: 'read',
        records: [record(type, 1)],
      });
    }
  });

  it('names the library it read through', async () => {
    const { document } = await run();

    expect(document.library).toMatchObject({
      name: 'react-native-health-connect',
    });
  });

  it('calls no network API (fetch) during the export', async () => {
    const fetchSpy = jest.fn(() => {
      throw new Error('fetch must not be called');
    });
    const original = globalThis.fetch;
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    try {
      await run();
    } finally {
      globalThis.fetch = original;
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
