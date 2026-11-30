// Reads the last seven days of each Health Connect type the ingestion takes
// and returns them as one document, unchanged
// (read-health-connect-on-the-device design decisions 3 and 4). It talks to
// Health Connect only through the client port, so it runs without a device.

export const RECORD_TYPES = [
  'Steps',
  'HeartRate',
  'ExerciseSession',
  'SleepSession',
  'RestingHeartRate',
] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

export type ReadPermission = { accessType: 'read'; recordType: RecordType };
export type Page = { records: unknown[]; pageToken?: string };

export type HealthConnectClient = {
  // Whether Health Connect is installed and can be initialised.
  isAvailable(): Promise<boolean>;
  // Asks for the permissions and answers those granted.
  requestRead(permissions: ReadPermission[]): Promise<ReadPermission[]>;
  readPage(
    recordType: RecordType,
    options: { startTime: Date; endTime: Date; pageToken?: string },
  ): Promise<Page>;
  aggregateStepsPerDay(range: {
    startTime: Date;
    endTime: Date;
  }): Promise<unknown[]>;
  // The version of the library the implementation reads through.
  libraryVersion?: string;
};

export const LIBRARY_NAME = 'react-native-health-connect';

export type Outcome =
  | { status: 'read'; records: unknown[] }
  | { status: 'denied' }
  | { status: 'failed'; message: string };

export type DailyTotals =
  { status: 'read'; totals: unknown[] } | { status: 'failed'; message: string };

export type ExportDocument = {
  exportedAt: string;
  range: { start: string; end: string };
  library: { name: string; version: string };
  types: Record<RecordType, Outcome & { dailyTotals?: DailyTotals }>;
};

export class HealthConnectUnavailable extends Error {
  constructor() {
    super('Health Connect is not available on this device.');
  }
}

const DAY = 86_400_000;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const readAll = async (
  client: HealthConnectClient,
  recordType: RecordType,
  startTime: Date,
  endTime: Date,
): Promise<unknown[]> => {
  const records: unknown[] = [];
  let pageToken: string | undefined;
  do {
    const page = await client.readPage(recordType, {
      startTime,
      endTime,
      ...(pageToken ? { pageToken } : {}),
    });
    records.push(...page.records);
    pageToken = page.pageToken || undefined;
  } while (pageToken);
  return records;
};

const readTotals = async (
  client: HealthConnectClient,
  start: Date,
  end: Date,
): Promise<DailyTotals> => {
  // Whole local days, from midnight of the range's first day to the export.
  const firstMidnight = new Date(start);
  firstMidnight.setHours(0, 0, 0, 0);
  try {
    const totals = await client.aggregateStepsPerDay({
      startTime: firstMidnight,
      endTime: end,
    });
    return { status: 'read', totals };
  } catch (error) {
    return { status: 'failed', message: messageOf(error) };
  }
};

export const exportHealthConnect = async ({
  client,
  now,
}: {
  client: HealthConnectClient;
  now: Date;
}): Promise<ExportDocument> => {
  let available: boolean;
  try {
    available = await client.isAvailable();
  } catch {
    available = false;
  }
  if (!available) throw new HealthConnectUnavailable();

  const end = new Date(now);
  const start = new Date(end.getTime() - 7 * DAY);
  const granted = new Set(
    (
      await client.requestRead(
        RECORD_TYPES.map((recordType) => ({
          accessType: 'read' as const,
          recordType,
        })),
      )
    ).map((permission) => permission.recordType),
  );

  const types = {} as ExportDocument['types'];
  for (const recordType of RECORD_TYPES) {
    if (!granted.has(recordType)) {
      types[recordType] = { status: 'denied' };
      continue;
    }
    let outcome: Outcome;
    try {
      outcome = {
        status: 'read',
        records: await readAll(client, recordType, start, end),
      };
    } catch (error) {
      outcome = { status: 'failed', message: messageOf(error) };
    }
    types[recordType] =
      recordType === 'Steps'
        ? { ...outcome, dailyTotals: await readTotals(client, start, end) }
        : outcome;
  }

  return {
    exportedAt: end.toISOString(),
    range: { start: start.toISOString(), end: end.toISOString() },
    library: {
      name: LIBRARY_NAME,
      version: client.libraryVersion ?? 'unknown',
    },
    types,
  };
};
