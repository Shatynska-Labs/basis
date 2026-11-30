// Turns a Health Connect export from the mobile app into an excerpt fit for
// this public repository (read-health-connect-on-the-device design decision
// 6; reach-the-calibration-period decision 5). Every field path has one
// handling and nothing is kept by default: a path the table does not name
// refuses the whole export, so a field nobody has looked at cannot reach a
// commit.
//
// It runs as `node tools/health-connect-fixtures/src/scrub.ts <export>
// <excerpt> [--count N]`, so it imports Node built-ins only and uses erasable
// syntax only.

import { readFileSync, writeFileSync } from 'node:fs';

type Handling = 'keep' | 'shift' | 'synthesize' | 'origin' | 'drop';
type Table = Record<string, Handling>;
type Json = Record<string, unknown>;

const TYPES = [
  'Steps',
  'HeartRate',
  'ExerciseSession',
  'SleepSession',
  'RestingHeartRate',
] as const;
type RecordType = (typeof TYPES)[number];

// Fields every record carries (react-native-health-connect 4.1.3).
const METADATA: Table = {
  'metadata.id': 'synthesize',
  'metadata.dataOrigin': 'origin',
  'metadata.lastModifiedTime': 'shift',
  'metadata.clientRecordId': 'drop',
  'metadata.clientRecordVersion': 'drop',
  'metadata.recordingMethod': 'keep',
  'metadata.device.manufacturer': 'drop',
  'metadata.device.model': 'drop',
  'metadata.device.type': 'keep',
  'metadata.manufacturer': 'drop',
  'metadata.model': 'drop',
};

const INTERVAL: Table = {
  startTime: 'shift',
  endTime: 'shift',
  'startZoneOffset.id': 'keep',
  'startZoneOffset.totalSeconds': 'keep',
  'endZoneOffset.id': 'keep',
  'endZoneOffset.totalSeconds': 'keep',
};

// Free text and location are always dropped (design decision 6).
const RECORDS: Record<RecordType, Table> = {
  Steps: { ...METADATA, ...INTERVAL, count: 'keep' },
  HeartRate: {
    ...METADATA,
    ...INTERVAL,
    'samples[].time': 'shift',
    'samples[].beatsPerMinute': 'keep',
  },
  ExerciseSession: {
    ...METADATA,
    ...INTERVAL,
    exerciseType: 'keep',
    title: 'drop',
    notes: 'drop',
    exerciseRoute: 'drop',
    'segments[].startTime': 'shift',
    'segments[].endTime': 'shift',
    'segments[].segmentType': 'keep',
    'segments[].repetitions': 'keep',
    'laps[].startTime': 'shift',
    'laps[].endTime': 'shift',
  },
  SleepSession: {
    ...METADATA,
    ...INTERVAL,
    title: 'drop',
    notes: 'drop',
    'stages[].startTime': 'shift',
    'stages[].endTime': 'shift',
    'stages[].stage': 'keep',
  },
  RestingHeartRate: {
    ...METADATA,
    time: 'shift',
    'zoneOffset.id': 'keep',
    'zoneOffset.totalSeconds': 'keep',
    beatsPerMinute: 'keep',
  },
};

const DOCUMENT: Table = {
  exportedAt: 'shift',
  'range.start': 'shift',
  'range.end': 'shift',
  'library.name': 'keep',
  'library.version': 'keep',
};

// A type's entry, outside its records.
const TYPE_ENTRY: Table = { status: 'keep', message: 'keep' };

// Steps' daily totals, kept in full rather than limited by the count.
const DAILY_TOTALS: Table = {
  status: 'keep',
  message: 'keep',
  'totals[].startTime': 'shift',
  'totals[].endTime': 'shift',
  'totals[].zoneOffset': 'keep',
  'totals[].result.COUNT_TOTAL': 'keep',
  'totals[].result.dataOrigins[]': 'origin',
};

const TIMESTAMP =
  /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(\.\d+)?)?(Z|[+-]\d\d:\d\d)?$/;
const DAY = 86_400_000;
// The week every excerpt is moved into, reckoned in UTC.
const TARGET_MONDAY = Date.UTC(2026, 0, 5);

// Health Connect's own step counter writes as a package whose last segment is
// a per-device hash: an install identifier, so it is replaced and the rest of
// the package name kept (reach-the-calibration-period decision 5).
const PHONE_ORIGIN = /^(com\.android\.healthconnect\.phone)\.[^.]+$/;
const originOf = (value: unknown): unknown =>
  typeof value === 'string' ? value.replace(PHONE_ORIGIN, '$1.device') : value;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasBeneath = (table: Table, path: string): boolean =>
  Object.keys(table).some(
    (key) => key.startsWith(`${path}.`) || key.startsWith(`${path}[]`),
  );

const instantOf = (value: unknown): number => {
  const text = String(value);
  if (!TIMESTAMP.test(text)) {
    throw new Error(`'${text}' is not an ISO 8601 timestamp.`);
  }
  // A timestamp without an offset, such as a daily total's local bounds, is
  // read as UTC, as it is written back.
  const instant = Date.parse(
    /(Z|[+-]\d\d:\d\d)$/.test(text) ? text : `${text}Z`,
  );
  if (Number.isNaN(instant)) {
    throw new Error(`'${text}' is not a valid timestamp.`);
  }
  return instant;
};

// Moves a timestamp by whole days, keeping its offset and its local time of
// day as written. A timestamp without an offset is read and written as UTC.
const shiftTimestamp = (value: unknown, days: number): string => {
  const match = TIMESTAMP.exec(String(value));
  if (!match) throw new Error(`'${String(value)}' is not a timestamp.`);
  const [, y, mo, d, h, mi, s = '00', fraction = '', offset = ''] = match;
  const local = new Date(
    Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)) +
      days * DAY,
  );
  const date = local.toISOString().slice(0, 10);
  return `${date}T${h}:${mi}:${s}${fraction}${offset}`;
};

// Walks a value against a table: collects the paths the table does not name,
// and the instants of the paths it shifts.
const inspect = (
  value: unknown,
  table: Table,
  path: string,
  where: string,
  unknown: string[],
  instants: number[],
): void => {
  if (Array.isArray(value)) {
    const elementPath = `${path}[]`;
    const handling = table[elementPath];
    for (const element of value) {
      if (handling !== undefined) {
        if (handling === 'shift') instants.push(instantOf(element));
      } else if (hasBeneath(table, elementPath)) {
        inspect(element, table, elementPath, where, unknown, instants);
      } else {
        unknown.push(`${where}: ${elementPath}`);
      }
    }
    return;
  }
  if (!isObject(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const childPath = path === '' ? key : `${path}.${key}`;
    const handling = table[childPath];
    if (handling === 'drop') continue;
    if (handling === 'shift') {
      instants.push(instantOf(child));
    } else if (handling === undefined) {
      if (child === null && hasBeneath(table, childPath)) {
        // An absent group, such as a record with no device, is kept as null.
      } else if (
        (isObject(child) || Array.isArray(child)) &&
        hasBeneath(table, childPath)
      ) {
        inspect(child, table, childPath, where, unknown, instants);
      } else {
        unknown.push(`${where}: ${childPath}`);
      }
    }
  }
};

// Builds the scrubbed copy of a value the table has fully named.
const rewrite = (
  value: unknown,
  table: Table,
  path: string,
  days: number,
  synthetic: string,
): unknown => {
  if (Array.isArray(value)) {
    const elementPath = `${path}[]`;
    const handling = table[elementPath];
    return value.map((element) =>
      handling === 'shift'
        ? shiftTimestamp(element, days)
        : handling === 'keep'
          ? element
          : handling === 'origin'
            ? originOf(element)
            : rewrite(element, table, elementPath, days, synthetic),
    );
  }
  if (!isObject(value)) return value;
  const out: Json = {};
  for (const [key, child] of Object.entries(value)) {
    const childPath = path === '' ? key : `${path}.${key}`;
    const handling = table[childPath];
    if (handling === 'drop') continue;
    if (handling === 'keep') out[key] = child;
    else if (handling === 'shift') out[key] = shiftTimestamp(child, days);
    else if (handling === 'synthesize') out[key] = synthetic;
    else if (handling === 'origin') out[key] = originOf(child);
    else out[key] = rewrite(child, table, childPath, days, synthetic);
  }
  return out;
};

const splitType = (entry: Json, type: RecordType) => {
  const { records, dailyTotals, ...rest } = entry;
  if (records !== undefined && !Array.isArray(records)) {
    throw new Error(`${type}: records is not an array.`);
  }
  return {
    records: (records ?? []) as unknown[],
    dailyTotals: type === 'Steps' ? dailyTotals : undefined,
    strayTotals: type !== 'Steps' && dailyTotals !== undefined,
    rest,
  };
};

export const scrub = (
  document: unknown,
  { count }: { count: number },
): Json => {
  if (!isObject(document)) throw new Error('The export is not a JSON object.');
  const { types, ...top } = document;
  if (!isObject(types)) throw new Error('The export has no types.');

  const unknown: string[] = [];
  const instants: number[] = [];
  inspect(top, DOCUMENT, '', 'document', unknown, instants);
  for (const name of Object.keys(types)) {
    if (!(TYPES as readonly string[]).includes(name)) {
      unknown.push(`document: types.${name}`);
    }
  }
  for (const type of TYPES) {
    const entry = types[type];
    if (entry === undefined) continue;
    if (!isObject(entry)) throw new Error(`${type} is not an object.`);
    const { records, dailyTotals, strayTotals, rest } = splitType(entry, type);
    inspect(rest, TYPE_ENTRY, '', type, unknown, instants);
    if (strayTotals) unknown.push(`${type}: dailyTotals`);
    if (dailyTotals !== undefined) {
      inspect(
        dailyTotals,
        DAILY_TOTALS,
        '',
        `${type} dailyTotals`,
        unknown,
        instants,
      );
    }
    for (const record of records) {
      inspect(record, RECORDS[type], '', type, unknown, instants);
    }
  }
  if (unknown.length > 0) {
    throw new Error(
      `The export holds fields with no handling, so nothing was written:\n${unknown
        .map((entry) => `  ${entry}`)
        .join('\n')}`,
    );
  }
  if (instants.length === 0) throw new Error('The export holds no instant.');

  const earliest = new Date(Math.min(...instants));
  const day = Date.UTC(
    earliest.getUTCFullYear(),
    earliest.getUTCMonth(),
    earliest.getUTCDate(),
  );
  const monday = day - ((earliest.getUTCDay() + 6) % 7) * DAY;
  const days = Math.round((TARGET_MONDAY - monday) / DAY);

  const excerpt = rewrite(top, DOCUMENT, '', days, '') as Json;
  const scrubbedTypes: Json = {};
  for (const type of TYPES) {
    const entry = types[type];
    if (entry === undefined) continue;
    const { records, dailyTotals, rest } = splitType(entry as Json, type);
    const out = rewrite(rest, TYPE_ENTRY, '', days, '') as Json;
    if ((entry as Json).records !== undefined) {
      out.records = records
        .slice(0, count)
        .map((record, n) =>
          rewrite(record, RECORDS[type], '', days, `${type}-${n + 1}`),
        );
    }
    if (dailyTotals !== undefined) {
      out.dailyTotals = rewrite(dailyTotals, DAILY_TOTALS, '', days, '');
    }
    scrubbedTypes[type] = out;
  }
  excerpt.types = scrubbedTypes;
  return excerpt;
};

if (import.meta.main) {
  const args = process.argv.slice(2);
  const countAt = args.indexOf('--count');
  const count = countAt === -1 ? 5 : Number(args[countAt + 1]);
  const [input, output] = args.filter(
    (_, n) => countAt === -1 || (n !== countAt && n !== countAt + 1),
  );
  if (!input || !output || !Number.isInteger(count) || count < 1) {
    console.error(
      'Usage: node tools/health-connect-fixtures/src/scrub.ts <export> <excerpt> [--count N]',
    );
    process.exit(2);
  }
  let excerpt: Json;
  try {
    excerpt = scrub(JSON.parse(readFileSync(input, 'utf8')), { count });
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
  writeFileSync(output, `${JSON.stringify(excerpt, null, 2)}\n`);
  console.log(`Wrote ${output}.`);
}
