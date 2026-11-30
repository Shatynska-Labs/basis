// Derived from openspec/changes/ingest-health-connect-metrics/specs/metric-records/spec.md
// ("The interval is bounded") and design decision 6, before implementation.
// Provenance of each assertion is recorded in that change's test-plan.md;
// each test name carries it.
//
// `MetricRecordsQuery` is the Zod schema of `GET /metrics/records`'s query
// that design decision 9 places in `@basis/metrics-contracts`; it is assumed
// exported from this library's `src/index.ts` and to take the query as the
// strings a query string carries, `{ from, to }` (unresolved project questions
// in test-plan.md). The same behaviour is observed over HTTP in
// apps/api/tests/integration/health-connect-ingestion.integration.spec.ts.
import { describe, expect, it } from 'vitest';

import { MetricRecordsQuery } from './index.js';

describe('metric-records: MetricRecordsQuery bounds the interval', () => {
  it('an interval of a week with offsets is accepted (specified: the scenario "Records in the interval are answered in order")', () => {
    expect(
      MetricRecordsQuery.safeParse({
        from: '2026-01-05T00:00:00+02:00',
        to: '2026-01-12T00:00:00+02:00',
      }).success,
    ).toBe(true);
  });

  it('an interval in UTC, written with Z, is accepted (specified: the scenarios use Z bounds)', () => {
    expect(
      MetricRecordsQuery.safeParse({
        from: '2026-01-05T00:00:00Z',
        to: '2026-01-06T00:00:00Z',
      }).success,
    ).toBe(true);
  });

  it.each([
    ['to is missing', { from: '2026-01-05T00:00:00Z' }],
    ['from is missing', { to: '2026-01-05T00:00:00Z' }],
    ['both are missing', {}],
  ] as const)('a missing bound is refused: %s (specified)', (_case, query) => {
    expect(MetricRecordsQuery.safeParse(query).success).toBe(false);
  });

  it('a reversed interval is refused: from 2026-01-06T00:00:00Z, to 2026-01-05T00:00:00Z (specified)', () => {
    expect(
      MetricRecordsQuery.safeParse({
        from: '2026-01-06T00:00:00Z',
        to: '2026-01-05T00:00:00Z',
      }).success,
    ).toBe(false);
  });

  it('an empty interval, from equal to to, is refused (specified: "from before to")', () => {
    expect(
      MetricRecordsQuery.safeParse({
        from: '2026-01-05T00:00:00Z',
        to: '2026-01-05T00:00:00Z',
      }).success,
    ).toBe(false);
  });

  it('an interval over 31 days is refused: from 2026-01-01T00:00:00Z, to 2026-02-02T00:00:00Z (specified)', () => {
    expect(
      MetricRecordsQuery.safeParse({
        from: '2026-01-01T00:00:00Z',
        to: '2026-02-02T00:00:00Z',
      }).success,
    ).toBe(false);
  });

  it('an interval of exactly 31 days is accepted (specified: "at most 31 days apart")', () => {
    expect(
      MetricRecordsQuery.safeParse({
        from: '2026-01-01T00:00:00Z',
        to: '2026-02-01T00:00:00Z',
      }).success,
    ).toBe(true);
  });

  it.each([
    ['a local date-time without an offset', '2026-01-05T00:00:00'],
    ['a date alone', '2026-01-05'],
    ['not a date-time', 'yesterday'],
  ] as const)(
    'a bound that is not an ISO date-time with an offset is refused: %s (specified)',
    (_case, from) => {
      expect(
        MetricRecordsQuery.safeParse({ from, to: '2026-01-06T00:00:00Z' })
          .success,
      ).toBe(false);
    },
  );
});
