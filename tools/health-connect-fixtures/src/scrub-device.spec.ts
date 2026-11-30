// Shapes the reference device's export showed that the derived spec did not
// (read-health-connect-on-the-device design decision 6, completed against the
// export): zone offsets as objects, a record's manufacturer and model on its
// metadata, absent devices, Health Connect's own step counter writing under a
// per-device package name, and daily totals bounded by local times without an
// offset. Every document here is synthetic.
import { describe, expect, it } from 'vitest';

import { scrub } from './scrub.ts';

type Json = Record<string, unknown>;

const PHONE =
  'com.android.healthconnect.phone.jd0000000000000000000000000000000';
const SHEALTH = 'com.sec.android.app.shealth';
const offset = { id: '+02:00', totalSeconds: 7200 };

const phoneSteps: Json = {
  startTime: '2026-11-24T08:00:00.000Z',
  endTime: '2026-11-24T08:01:00.000Z',
  startZoneOffset: offset,
  endZoneOffset: offset,
  count: 42,
  metadata: {
    id: 'real-id-1',
    dataOrigin: PHONE,
    lastModifiedTime: '2026-11-24T08:02:00.000Z',
    clientRecordId: null,
    clientRecordVersion: 0,
    recordingMethod: 2,
    manufacturer: 'AcmeManufacturer',
    model: 'AcmeModel-X9',
    device: {
      manufacturer: 'AcmeManufacturer',
      model: 'AcmeModel-X9',
      type: 2,
    },
  },
};

const watchHeartRate: Json = {
  startTime: '2026-11-24T09:00:00.000Z',
  endTime: '2026-11-24T09:00:00.000Z',
  startZoneOffset: offset,
  endZoneOffset: offset,
  samples: [{ time: '2026-11-24T09:00:00.000Z', beatsPerMinute: 61 }],
  metadata: {
    id: 'real-id-2',
    dataOrigin: SHEALTH,
    lastModifiedTime: '2026-11-24T09:01:00.000Z',
    clientRecordId: null,
    clientRecordVersion: 0,
    recordingMethod: 0,
    manufacturer: null,
    model: null,
    device: null,
  },
};

const document = (): Json => ({
  exportedAt: '2026-11-30T16:00:00.000Z',
  range: { start: '2026-11-23T16:00:00.000Z', end: '2026-11-30T16:00:00.000Z' },
  library: { name: 'react-native-health-connect', version: '4.1.3' },
  types: {
    Steps: {
      status: 'read',
      records: [phoneSteps],
      dailyTotals: {
        status: 'read',
        totals: [
          {
            startTime: '2026-11-23T00:00',
            endTime: '2026-11-24T00:00',
            result: { COUNT_TOTAL: 2411, dataOrigins: [PHONE, SHEALTH] },
          },
        ],
      },
    },
    HeartRate: { status: 'read', records: [watchHeartRate] },
    ExerciseSession: { status: 'read', records: [] },
    SleepSession: { status: 'read', records: [] },
    RestingHeartRate: { status: 'read', records: [] },
  },
});

const excerpt = () =>
  scrub(document(), { count: 5 }) as Json & {
    types: Record<string, Json>;
  };
const first = (type: string) =>
  (excerpt().types[type]?.records as Json[])[0] as Json;

describe("the reference device's shapes", () => {
  it("replaces the per-device hash in Health Connect's own step counter, keeping its package", () => {
    expect((first('Steps').metadata as Json).dataOrigin).toBe(
      'com.android.healthconnect.phone.device',
    );
    const totals = (excerpt().types.Steps?.dailyTotals as Json)
      .totals as Json[];
    expect((totals[0]?.result as Json).dataOrigins).toEqual([
      'com.android.healthconnect.phone.device',
      SHEALTH,
    ]);
    expect(JSON.stringify(excerpt())).not.toContain(PHONE);
    expect(JSON.stringify(excerpt())).not.toContain('jd0000');
  });

  it("keeps another app's package name unchanged", () => {
    expect((first('HeartRate').metadata as Json).dataOrigin).toBe(SHEALTH);
  });

  it("drops the manufacturer and model on a record's metadata as well as on its device", () => {
    const meta = first('Steps').metadata as Json;
    expect(meta).not.toHaveProperty('manufacturer');
    expect(meta).not.toHaveProperty('model');
    expect(meta.device).toEqual({ type: 2 });
    expect(JSON.stringify(excerpt())).not.toMatch(/Acme/);
  });

  it('keeps an absent device as null', () => {
    expect((first('HeartRate').metadata as Json).device).toBeNull();
  });

  it('keeps zone offsets as written', () => {
    expect(first('Steps').startZoneOffset).toEqual(offset);
    expect(first('Steps').endZoneOffset).toEqual(offset);
  });

  it("shifts a daily total's local bounds by the same days, still without an offset", () => {
    const totals = (excerpt().types.Steps?.dailyTotals as Json)
      .totals as Json[];
    // 2026-11-23 is a Monday: the earliest instant's week moves to 2026-01-05.
    expect(totals[0]?.startTime).toBe('2026-01-05T00:00:00');
    expect(totals[0]?.endTime).toBe('2026-01-06T00:00:00');
  });
});
