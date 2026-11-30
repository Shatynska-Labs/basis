import type { MetricRecord, StoredMetricRecord } from './metric-record.js';

// metrics' ports for the temporary Health Connect intake
// (validate-health-connect-data design decision 6). Each abstract class is
// its own injection token; the composition root binds the adapters.

/** A stored HC Webhook delivery: when it arrived, and its body unchanged. */
export interface StoredHealthConnectDelivery {
  receivedAt: Date;
  payload: unknown;
}

export abstract class HealthConnectDeliveryRepository {
  /** Stores a delivery for the user; the database records its arrival. */
  abstract add(userId: string, payload: Record<string, unknown>): Promise<void>;
}

export abstract class HealthConnectDeliveryReader {
  /** Every delivery the user has sent, oldest first. */
  abstract deliveriesOf(userId: string): Promise<StoredHealthConnectDelivery[]>;
}

// The ingestion's ports (ingest-health-connect-metrics design decisions 5
// and 6).

export abstract class MetricRecordRepository {
  /**
   * Stores the user's records, each replacing the stored record with its
   * source and source record identifier unless both carry a modification
   * time and the stored one is later. All or none are stored.
   */
  abstract upsert(
    userId: string,
    records: readonly MetricRecord[],
  ): Promise<void>;
}

export abstract class MetricRecordReader {
  /** The user's records starting at or after `from` and before `to`, by start then metric. */
  abstract recordsOf(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<StoredMetricRecord[]>;
}
