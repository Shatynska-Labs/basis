// Derived from openspec/changes/ingest-health-connect-metrics/specs/api-persistence/spec.md
// (the MODIFIED "The migration history starts with a baseline") and design
// decision 4, before implementation. Provenance of each assertion is recorded
// in that change's test-plan.md; each test name carries it.
//
// The migration process is run as migrate.integration.spec.ts runs it,
// `node dist/migrate.js` from the API's package (the `integration` target
// depends on `build`), against a fresh database of the spec's own. The
// migration record's schema is `drizzle` (add-persistence-skeleton design
// decision 4). The scenario "Identity's tables are in its schema" as it stood
// before this change is asserted by
// identity-profiles-migration.integration.spec.ts, listed as an obsolete
// candidate in test-plan.md.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { freshDatabase, withClient } from '@basis/shared-testing';
import { beforeAll, describe, expect, inject, it } from 'vitest';

const apiRoot = fileURLToPath(new URL('../../', import.meta.url));

// --- Declared locally (see "Missing shared arrangement" in test-plan.md) ---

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

/** The tables outside the system schemas and the migration record's, as `schema.table`, sorted. Found in migration-schemas.integration.spec.ts. */
const tablesOutsideRecord = (url: string) =>
  withClient(url, async (client) =>
    (
      await client.query<{ name: string }>(
        `select table_schema || '.' || table_name as name
           from information_schema.tables
          where table_schema not in ('drizzle', 'pg_catalog', 'information_schema')
          order by 1`,
      )
    ).rows.map((row) => row.name),
  );

/** Rows of `text`, on a client of the spec's own. Found in health-connect-intake.integration.spec.ts. */
const query = <R extends Record<string, unknown>>(url: string, text: string) =>
  withClient(url, async (client) => (await client.query<R>(text)).rows);

// ---------------------------------------------------------------------------

describe('api-persistence: the migration history starts with a baseline (as revised by ingest-health-connect-metrics)', () => {
  let url: string;

  beforeAll(async () => {
    url = await freshDatabase(inject('postgresUrl'));
    const run = migrate({ DATABASE_URL: url });
    expect(run.status, run.output).toBe(0);
  }, 120_000);

  it("identity's tables are in its schema: the tables outside the migration record are exactly identity.profiles, identity.sessions, identity.users, metrics.health_connect_deliveries and metrics.metric_records (specified)", async () => {
    expect(await tablesOutsideRecord(url)).toEqual([
      'identity.profiles',
      'identity.sessions',
      'identity.users',
      'metrics.health_connect_deliveries',
      'metrics.metric_records',
    ]);
  });

  it('the baseline creates nothing: no table in public, and every table outside the migration record is in identity or metrics (specified)', async () => {
    const tables = await tablesOutsideRecord(url);

    expect(tables.filter((table) => table.startsWith('public.'))).toEqual([]);
    expect(
      tables.filter(
        (table) =>
          !table.startsWith('identity.') && !table.startsWith('metrics.'),
      ),
    ).toEqual([]);
  });

  describe('metrics.metric_records (derived from design decision 4)', () => {
    it('has the columns design decision 4 names, with their types and nullability', async () => {
      const columns = await query<{
        column_name: string;
        data_type: string;
        is_nullable: string;
      }>(
        url,
        `select column_name, data_type, is_nullable
           from information_schema.columns
          where table_schema = 'metrics' and table_name = 'metric_records'
          order by column_name`,
      );

      expect(columns).toEqual([
        {
          column_name: 'end',
          data_type: 'timestamp with time zone',
          is_nullable: 'YES',
        },
        {
          column_name: 'end_offset_seconds',
          data_type: 'integer',
          is_nullable: 'YES',
        },
        { column_name: 'id', data_type: 'uuid', is_nullable: 'NO' },
        { column_name: 'metric', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'payload', data_type: 'jsonb', is_nullable: 'YES' },
        {
          column_name: 'recorded_at',
          data_type: 'timestamp with time zone',
          is_nullable: 'NO',
        },
        { column_name: 'source', data_type: 'text', is_nullable: 'NO' },
        {
          column_name: 'source_modified_at',
          data_type: 'timestamp with time zone',
          is_nullable: 'YES',
        },
        {
          column_name: 'source_record_id',
          data_type: 'text',
          is_nullable: 'NO',
        },
        {
          column_name: 'start',
          data_type: 'timestamp with time zone',
          is_nullable: 'NO',
        },
        {
          column_name: 'start_offset_seconds',
          data_type: 'integer',
          is_nullable: 'YES',
        },
        { column_name: 'user_id', data_type: 'uuid', is_nullable: 'NO' },
        {
          column_name: 'value',
          data_type: 'double precision',
          is_nullable: 'YES',
        },
      ]);
    });

    it('is keyed by id', async () => {
      const keys = await query<{ column_name: string }>(
        url,
        `select kcu.column_name
           from information_schema.table_constraints tc
           join information_schema.key_column_usage kcu
             on kcu.constraint_schema = tc.constraint_schema
            and kcu.constraint_name = tc.constraint_name
          where tc.table_schema = 'metrics' and tc.table_name = 'metric_records'
            and tc.constraint_type = 'PRIMARY KEY'`,
      );

      expect(keys.map((row) => row.column_name)).toEqual(['id']);
    });

    it('is unique on (user_id, source, source_record_id)', async () => {
      const unique = await query<{ columns: string }>(
        url,
        `select string_agg(a.attname, ',' order by k.ordinality) as columns
           from pg_index i
           join pg_class t on t.oid = i.indrelid
           join pg_namespace n on n.oid = t.relnamespace
           cross join lateral unnest(i.indkey) with ordinality as k(attnum, ordinality)
           join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
          where n.nspname = 'metrics' and t.relname = 'metric_records'
            and i.indisunique and not i.indisprimary
          group by i.indexrelid`,
      );

      expect(unique.map((row) => row.columns)).toEqual([
        'user_id,source,source_record_id',
      ]);
    });

    it('has an index on (user_id, metric, start)', async () => {
      const indexes = await query<{ columns: string }>(
        url,
        `select string_agg(a.attname, ',' order by k.ordinality) as columns
           from pg_index i
           join pg_class t on t.oid = i.indrelid
           join pg_namespace n on n.oid = t.relnamespace
           cross join lateral unnest(i.indkey) with ordinality as k(attnum, ordinality)
           join pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
          where n.nspname = 'metrics' and t.relname = 'metric_records'
          group by i.indexrelid`,
      );

      expect(indexes.map((row) => row.columns)).toContain(
        'user_id,metric,start',
      );
    });

    it('carries no foreign key, to identity.users or elsewhere (derived: tables reference users by identifier only, as metrics.health_connect_deliveries does)', async () => {
      const foreignKeys = await query<{ constraint_name: string }>(
        url,
        `select constraint_name
           from information_schema.table_constraints
          where table_schema = 'metrics' and table_name = 'metric_records'
            and constraint_type = 'FOREIGN KEY'`,
      );

      // The table must exist, or the empty list below would hold vacuously.
      expect(await tablesOutsideRecord(url)).toContain(
        'metrics.metric_records',
      );
      expect(foreignKeys).toEqual([]);
    });

    it('generates its id and its recorded_at in the database', async () => {
      const [row] = await query<{ id: string; recorded_at: Date }>(
        url,
        `insert into metrics.metric_records
           (user_id, metric, start, source, source_record_id)
         values ('00000000-0000-0000-0000-000000000001', 'steps', now(), 'health_connect', 'steps-daily:2026-01-05')
         returning id::text as id, recorded_at`,
      );

      expect(row?.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(row?.recorded_at).toBeInstanceOf(Date);
    });
  });
});
