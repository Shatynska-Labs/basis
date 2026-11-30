import { z } from 'zod';

// Reading the caller's metric records (ingest-health-connect-metrics design
// decision 6): a bounded interval in, records starting in it out.

const MAX_INTERVAL_MS = 31 * 24 * 60 * 60 * 1000;

const Instant = z.iso.datetime({ offset: true });

export const MetricRecordsQuery = z
  .object({ from: Instant, to: Instant })
  .refine(({ from, to }) => Date.parse(from) < Date.parse(to), {
    message: 'from must be before to',
    path: ['to'],
  })
  .refine(
    ({ from, to }) => Date.parse(to) - Date.parse(from) <= MAX_INTERVAL_MS,
    {
      message: 'from and to must be at most 31 days apart',
      path: ['to'],
    },
  );
export type MetricRecordsQuery = z.infer<typeof MetricRecordsQuery>;

export const MetricRecordsResponse = z.object({
  records: z.array(
    z.object({
      metric: z.string(),
      /** ISO 8601, in UTC. */
      start: z.string(),
      end: z.string().nullable(),
      value: z.number().nullable(),
      payload: z.unknown(),
      source: z.string(),
    }),
  ),
});
export type MetricRecordsResponse = z.infer<typeof MetricRecordsResponse>;
