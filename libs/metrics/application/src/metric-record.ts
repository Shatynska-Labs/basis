// A normalized, source-agnostic metric record (docs/product/04-domain-model.md
// §1; ingest-health-connect-metrics design decisions 3 and 4). A source's own
// format never reaches here: its driving adapter translates it.

export type MetricType = 'steps' | 'heart_rate' | 'workout' | 'sleep';

export interface MetricRecord {
  metric: MetricType;
  start: Date;
  end: Date | null;
  /** The offsets the source gave beside its instants, in seconds east of UTC. */
  startOffsetSeconds: number | null;
  endOffsetSeconds: number | null;
  value: number | null;
  payload: Record<string, unknown> | null;
  source: string;
  /** The source's identifier for the record; with the user and source, its identity. */
  sourceRecordId: string;
  /** When the source last modified it, where the source says. */
  sourceModifiedAt: Date | null;
}

/** A stored metric record as it is read back. */
export interface StoredMetricRecord {
  metric: string;
  start: Date;
  end: Date | null;
  value: number | null;
  payload: unknown;
  source: string;
}
