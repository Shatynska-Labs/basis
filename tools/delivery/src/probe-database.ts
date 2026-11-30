// Asks the host's read-only probe whether basis-api's database is present
// before anything is delivered (probe-the-database-before-delivery design
// decisions 1 and 2; Shatynska-Labs/infrastructure
// docs/onboard-an-application.md §4.5). Only `empty` and `populated` deliver;
// every other answer fails the delivery at once, without retrying (design
// decision 3).
//
// It runs as `node tools/delivery/src/probe-database.ts`, so it imports Node
// built-ins only and uses erasable syntax only.

import { spawnSync } from 'node:child_process';

const TABLE = 'drizzle.__drizzle_migrations';

const DELIVERING = ['empty', 'populated'] as const;

const REFUSING: Record<string, string> = {
  'window-open':
    'A maintenance window is declared on the host; re-run once it ends.',
  unreachable:
    'The shared PostgreSQL instance could not be reached; re-run, and raise it with the infrastructure repository if it persists.',
  absent:
    'The basis-api role or database does not exist; it needs re-provisioning (infrastructure docs/onboard-an-application.md §3.2), not a retry.',
  'credential-refused':
    'BASIS_API_DATABASE_PASSWORD was refused; rotate it through the same recipe.',
};

export type ProbeJudgement =
  { deliver: true; token: string } | { deliver: false; reason: string };

// The probe's request: one JSON object on standard input, so the password
// never reaches a command line.
export const probeRequest = (password: string): string =>
  JSON.stringify({ password, table: TABLE });

// Reads the exit status first: the probe exits 0 if and only if it printed a
// token. The whole answer, less one trailing newline, must equal a token; it
// is never searched for one.
export const judgeProbe = ({
  status,
  stdout,
}: {
  status: number | null;
  stdout: string;
}): ProbeJudgement => {
  if (status === null) {
    return { deliver: false, reason: 'The database probe could not be run.' };
  }
  if (status !== 0) {
    return {
      deliver: false,
      reason: `The database probe failed (exit status ${status}).`,
    };
  }
  const answer = stdout.endsWith('\n') ? stdout.slice(0, -1) : stdout;
  if ((DELIVERING as readonly string[]).includes(answer)) {
    return { deliver: true, token: answer };
  }
  if (Object.hasOwn(REFUSING, answer)) {
    return {
      deliver: false,
      reason: `The database probe answered ${answer}: ${REFUSING[answer]}`,
    };
  }
  return {
    deliver: false,
    reason: "The database probe's answer was not recognised.",
  };
};

if (import.meta.main) {
  const host = process.env['DEPLOY_HOST'] ?? '';
  const result = spawnSync(
    'ssh',
    [
      '-i',
      process.env['PROBE_KEY_FILE'] ?? '',
      '-o',
      'IdentitiesOnly=yes',
      '-o',
      'StrictHostKeyChecking=yes',
      '-o',
      `UserKnownHostsFile=${process.env['KNOWN_HOSTS'] ?? ''}`,
      '-o',
      'BatchMode=yes',
      `deploy@${host}`,
    ],
    {
      input: probeRequest(process.env['DATABASE_PASSWORD'] ?? ''),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  );
  const judgement = judgeProbe({
    status: result.status,
    stdout: result.stdout ?? '',
  });
  if (!judgement.deliver) {
    console.log(`::error::${judgement.reason} Nothing was delivered.`);
    process.exit(1);
  }
  console.log(`The database probe answered ${judgement.token}.`);
}
