// Derived from openspec/changes/probe-the-database-before-delivery/specs/api-delivery/spec.md
// before implementation: "A delivery probes its database before delivering"
// (its answer scenarios) and "The probe is asked about the migration history
// with the database password". The interface is design decisions 1 and 2:
// `probeRequest(password)`, `judgeProbe({ status, stdout })`, and an entry
// point reading DEPLOY_HOST, DATABASE_PASSWORD, PROBE_KEY_FILE and
// KNOWN_HOSTS that runs `ssh` found on PATH. A fake `ssh` placed first on
// PATH stands in for the host. Provenance of each assertion, and the project
// questions these tests assume answers to, are recorded in the change's
// test-plan.md.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { judgeProbe, probeRequest } from './probe-database.ts';

const script = fileURLToPath(new URL('./probe-database.ts', import.meta.url));

const PASSWORD = 'n0t-a-real-pa55word';
const TABLE = 'drizzle.__drizzle_migrations';
const HOST = 'host.example';

// Design decision 2's table. Whether the backticks there are part of the
// message or Markdown formatting is not stated, so the messages are compared
// with backticks removed (an unresolved question in test-plan.md).
const REFUSING = {
  'window-open':
    'A maintenance window is declared on the host; re-run once it ends.',
  unreachable:
    'The shared PostgreSQL instance could not be reached; re-run, and raise it with the infrastructure repository if it persists.',
  absent:
    'The basis-api role or database does not exist; it needs re-provisioning (infrastructure docs/onboard-an-application.md §3.2), not a retry.',
  'credential-refused':
    'BASIS_API_DATABASE_PASSWORD was refused; rotate it through the same recipe.',
} as const;
const REFUSING_TOKENS = Object.keys(REFUSING) as (keyof typeof REFUSING)[];

const NOT_RECOGNISED = "The database probe's answer was not recognised.";

const UNRECOGNISED_ANSWERS: [string, string][] = [
  ['unpopulated', 'unpopulated'],
  ['a leading space', ' populated'],
  ['a token twice', 'populated populated'],
  ['upper case', 'POPULATED'],
  ['a second line', 'populated\nsecond'],
  ['nothing', ''],
];

const withoutBackticks = (text: string) => text.replaceAll('`', '');

type Judgement = { deliver: boolean; token?: string; reason?: string };
const judge = (status: number | null, stdout: string) =>
  judgeProbe({ status, stdout }) as Judgement;

// --- The request ----------------------------------------------------------

describe('the request', () => {
  it('is a JSON object whose password is the password and whose table is drizzle.__drizzle_migrations', () => {
    expect(JSON.parse(probeRequest(PASSWORD))).toEqual({
      password: PASSWORD,
      table: TABLE,
    });
  });
});

describe('characters JSON would otherwise interpret', () => {
  it('parsing the request gives back a password holding ", \\ and a newline unchanged', () => {
    const password = 'a"b\\c\nd';
    expect(JSON.parse(probeRequest(password)).password).toBe(password);
  });
});

// --- The judgement --------------------------------------------------------

describe('an empty database', () => {
  it('judgeProbe delivers on status 0 and "empty"', () => {
    expect(judge(0, 'empty')).toEqual({ deliver: true, token: 'empty' });
  });
});

describe('a populated database', () => {
  it('judgeProbe delivers on status 0 and "populated" followed by a newline', () => {
    expect(judge(0, 'populated\n')).toEqual({
      deliver: true,
      token: 'populated',
    });
  });
});

describe('a refusing token', () => {
  it.each(REFUSING_TOKENS)(
    'judgeProbe refuses on status 0 and "%s", naming the token and what it means',
    (token) => {
      const judgement = judge(0, `${token}\n`);
      expect(judgement.deliver).toBe(false);
      expect(withoutBackticks(String(judgement.reason))).toBe(
        `The database probe answered ${token}: ${REFUSING[token]}`,
      );
    },
  );
});

describe('an answer that only contains a token', () => {
  it.each(UNRECOGNISED_ANSWERS)(
    'judgeProbe refuses %s as not recognised',
    (_name, stdout) => {
      expect(judge(0, stdout)).toEqual({
        deliver: false,
        reason: NOT_RECOGNISED,
      });
    },
  );

  it('judgeProbe refuses a token followed by two newlines as not recognised', () => {
    expect(judge(0, 'populated\n\n')).toEqual({
      deliver: false,
      reason: NOT_RECOGNISED,
    });
  });
});

describe('a failed probe', () => {
  it.each([
    [1, 'populated\n'],
    [1, 'empty'],
    [255, ''],
    [2, 'absent\n'],
  ])(
    'judgeProbe refuses status %s whatever it printed (%j), naming the status',
    (status, stdout) => {
      expect(judge(status, stdout)).toEqual({
        deliver: false,
        reason: `The database probe failed (exit status ${status}).`,
      });
    },
  );

  it('judgeProbe refuses a null status as a probe that could not be run', () => {
    expect(judge(null, 'populated\n')).toEqual({
      deliver: false,
      reason: 'The database probe could not be run.',
    });
  });
});

// --- The entry point against a fake ssh -----------------------------------

// Declared locally (see "Missing shared arrangement" in test-plan.md): a fake
// `ssh` first on PATH that records its arguments and standard input, prints
// the given answer and exits with the given status, or kills itself.
const runProbe = (answer: string, exit: number | 'killed') => {
  const dir = mkdtempSync(join(tmpdir(), 'probe-database-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(join(dir, 'answer'), answer);
    const keyFile = join(dir, 'probe_key');
    const knownHosts = join(dir, 'known_hosts');
    writeFileSync(keyFile, 'not a key\n');
    writeFileSync(knownHosts, '');
    const fake = join(bin, 'ssh');
    writeFileSync(
      fake,
      [
        '#!/usr/bin/env bash',
        `dir='${dir}'`,
        'printf \'%s\\0\' "$@" > "$dir/args"',
        'cat > "$dir/stdin"',
        'cat "$dir/answer"',
        exit === 'killed' ? 'kill -KILL $$' : `exit ${exit}`,
        '',
      ].join('\n'),
    );
    chmodSync(fake, 0o755);
    const result = spawnSync(process.execPath, [script], {
      encoding: 'utf8',
      timeout: 10_000,
      cwd: dir,
      env: {
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        DEPLOY_HOST: HOST,
        DATABASE_PASSWORD: PASSWORD,
        PROBE_KEY_FILE: keyFile,
        KNOWN_HOSTS: knownHosts,
      },
    });
    const argsFile = join(dir, 'args');
    const stdinFile = join(dir, 'stdin');
    return {
      result,
      output: `${result.stdout}${result.stderr}`,
      keyFile,
      knownHosts,
      called: existsSync(argsFile),
      args: existsSync(argsFile)
        ? readFileSync(argsFile, 'utf8').split('\0').slice(0, -1)
        : [],
      stdin: existsSync(stdinFile) ? readFileSync(stdinFile, 'utf8') : '',
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('the probe step delivers on empty or populated', () => {
  it.each([
    ['empty', 'empty'],
    ['populated', 'populated\n'],
  ])('the entry point exits 0 when the probe prints %s', (token, answer) => {
    const run = runProbe(answer, 0);
    expect(run.called).toBe(true);
    expect(run.result.status).toBe(0);
    expect(run.output).toContain(`The database probe answered ${token}.`);
    expect(run.output).not.toContain('::error::');
  });
});

describe('the probe step refuses a refusing token', () => {
  it.each(REFUSING_TOKENS)(
    'the entry point exits 1 when the probe prints %s, naming it in an error',
    (token) => {
      const run = runProbe(`${token}\n`, 0);
      expect(run.called).toBe(true);
      expect(run.result.status).toBe(1);
      expect(withoutBackticks(run.output)).toContain(
        `::error::The database probe answered ${token}: ${REFUSING[token]} Nothing was delivered.`,
      );
    },
  );
});

describe('the probe step refuses an answer that only contains a token', () => {
  it.each(UNRECOGNISED_ANSWERS)(
    'the entry point exits 1 on %s, saying the answer was not recognised',
    (_name, answer) => {
      const run = runProbe(answer, 0);
      expect(run.called).toBe(true);
      expect(run.result.status).toBe(1);
      expect(run.output).toContain(
        `::error::${NOT_RECOGNISED} Nothing was delivered.`,
      );
      expect(run.output).not.toMatch(/The database probe answered/);
    },
  );

  it.each(['unpopulated', 'POPULATED'])(
    'the entry point does not echo the unrecognised answer %s',
    (answer) => {
      expect(runProbe(answer, 0).output).not.toContain(answer);
    },
  );
});

describe('the probe step refuses a failed probe', () => {
  it.each([
    [1, 'populated\n'],
    [255, ''],
  ])(
    'the entry point exits 1 when ssh exits %s (printing %j), naming the status',
    (status, answer) => {
      const run = runProbe(answer, status);
      expect(run.called).toBe(true);
      expect(run.result.status).toBe(1);
      expect(run.output).toContain(
        `::error::The database probe failed (exit status ${status}). Nothing was delivered.`,
      );
      expect(run.output).not.toContain('The database probe answered');
    },
  );

  it('the entry point exits 1 when ssh is killed, saying the probe could not be run', () => {
    const run = runProbe('populated\n', 'killed');
    expect(run.called).toBe(true);
    expect(run.result.status).toBe(1);
    expect(run.output).toContain(
      '::error::The database probe could not be run. Nothing was delivered.',
    );
  });
});

describe('the probe is asked on standard input alone, with the probe key', () => {
  it('ssh receives the request on standard input', () => {
    const run = runProbe('populated\n', 0);
    expect(JSON.parse(run.stdin)).toEqual({ password: PASSWORD, table: TABLE });
  });

  it('nothing follows the destination on the command line, and no argument holds the password or the table', () => {
    const run = runProbe('populated\n', 0);
    expect(run.args.at(-1)).toBe(`deploy@${HOST}`);
    for (const arg of run.args) {
      expect(arg).not.toContain(PASSWORD);
      expect(arg).not.toContain('drizzle');
    }
  });

  it("ssh uses only the probe key, the host's known_hosts and batch mode", () => {
    const run = runProbe('populated\n', 0);
    const flagValue = (flag: string) => run.args[run.args.indexOf(flag) + 1];
    expect(flagValue('-i')).toBe(run.keyFile);
    const options = run.args.filter((_, i) => run.args[i - 1] === '-o');
    expect(options).toEqual(
      expect.arrayContaining([
        'IdentitiesOnly=yes',
        'StrictHostKeyChecking=yes',
        `UserKnownHostsFile=${run.knownHosts}`,
        'BatchMode=yes',
      ]),
    );
  });
});

describe('the password is not printed', () => {
  it.each([
    ['empty', 'empty\n', 0],
    ['populated', 'populated\n', 0],
    ['absent', 'absent\n', 0],
    ['credential-refused', 'credential-refused\n', 0],
    ['an unrecognised answer', 'unpopulated', 0],
    ['a failed probe', '', 255],
  ] as const)(
    'when the probe answers %s, neither stdout nor stderr contains the password',
    (_name, answer, status) => {
      const run = runProbe(answer, status);
      // Shows the password was sent, so its absence below is not vacuous.
      expect(run.stdin).toContain(PASSWORD);
      expect(run.result.stdout).not.toContain(PASSWORD);
      expect(run.result.stderr).not.toContain(PASSWORD);
    },
  );
});
