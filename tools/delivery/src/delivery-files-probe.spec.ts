// Derived from openspec/changes/probe-the-database-before-delivery/specs/api-delivery/spec.md
// before implementation: the scenarios that read
// `.github/actions/deliver-api/action.yml`, `.github/workflows/deploy.yml` and
// `.github/workflows/promote.yml` ("The probe precedes delivery"; "Both
// workflows pass the Environment's secret"; "The key reaches the probe
// through env"; "The deploy key does not probe"). The action input is
// `probe-ssh-key` (design decision 5); the probe step is the one running
// `probe-database` (design decision 1). Provenance of each assertion, and the
// project questions these checks assume answers to, are recorded in the
// change's test-plan.md.
//
// Each check is a function returning the problems it finds, applied to the
// repository's files and, beside them, to inline fixtures that must fail, so
// that a check which reads nothing cannot pass unnoticed.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = join(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

const DEPLOY = '.github/workflows/deploy.yml';
const PROMOTE = '.github/workflows/promote.yml';
const ACTION = '.github/actions/deliver-api/action.yml';

const SECRET = 'BASIS_API_PROBE_SSH_KEY';
const INPUT = 'probe-ssh-key';
const PASSWORD_INPUT = 'database-password';

// --- Reading the files ----------------------------------------------------
// Declared locally (see "Missing shared arrangement" in test-plan.md; the
// same reading is declared in delivery-files-migrate.spec.ts).

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  shell?: string;
  env?: Record<string, unknown>;
  with?: Record<string, unknown>;
}
const stepsOf = (text: string): Step[] => {
  const doc = (parse(text) ?? {}) as {
    jobs?: Record<string, { steps?: Step[] }>;
    runs?: { steps?: Step[] };
  };
  return [
    ...Object.values(doc.jobs ?? {}).flatMap((job) => job.steps ?? []),
    ...(doc.runs?.steps ?? []),
  ];
};
const inputsOf = (text: string) =>
  Object.keys(
    ((parse(text) ?? {}) as { inputs?: Record<string, unknown> }).inputs ?? {},
  );

const isTailnet = (step: Step) =>
  String(step.uses ?? '').startsWith('tailscale/');
const isProbe = (step: Step) =>
  String(step.run ?? '').includes('probe-database');
// A step invoking `ssh` itself (not `ssh-keyscan` or `ssh-keygen`).
const SSH_CALL = /(^|[\s|;&(`])ssh(?=\s|$)/m;
const isDelivering = (step: Step) =>
  !isProbe(step) && SSH_CALL.test(String(step.run ?? ''));

const inputRefsOf = (value: unknown) =>
  [...String(value).matchAll(/\$\{\{[^}]*?inputs\.([\w-]+)[^}]*\}\}/g)].map(
    (m) => m[1] ?? '',
  );
const envInputsOf = (step: Step) =>
  Object.values(step.env ?? {}).flatMap(inputRefsOf);

const exactInput = (name: string) =>
  new RegExp(`^\\$\\{\\{\\s*inputs\\.${name}\\s*\\}\\}$`);

// --- The checks -----------------------------------------------------------

const probeOrderProblems = (text: string): string[] => {
  const steps = stepsOf(text);
  const problems: string[] = [];
  const tailnet = steps.findIndex(isTailnet);
  const probes = steps.flatMap((s, i) => (isProbe(s) ? [i] : []));
  const delivering = steps.flatMap((s, i) => (isDelivering(s) ? [i] : []));
  if (tailnet === -1) problems.push('no step joins the tailnet');
  if (probes.length !== 1) problems.push(`${probes.length} probe steps`);
  if (delivering.length === 0) problems.push('no step delivers over ssh');
  const probe = probes[0] ?? -1;
  if (probe !== -1 && tailnet !== -1 && probe < tailnet)
    problems.push('the probe precedes joining the tailnet');
  for (const index of delivering)
    if (probe !== -1 && index < probe)
      problems.push(`step ${index} delivers before the probe`);
  return problems;
};

const probeKeyProblems = (text: string): string[] => {
  const steps = stepsOf(text);
  const problems: string[] = [];
  if (!inputsOf(text).includes(INPUT)) problems.push(`no input ${INPUT}`);
  for (const step of steps)
    if (typeof step.run === 'string' && inputRefsOf(step.run).includes(INPUT))
      problems.push(`a run body interpolates ${INPUT}`);
  const probe = steps.find(isProbe);
  if (!probe) problems.push('no probe step');
  else if (
    !Object.values(probe.env ?? {}).some((v) =>
      exactInput(INPUT).test(String(v)),
    )
  )
    problems.push(`the probe step's env does not take ${INPUT}`);
  steps.forEach((step, index) => {
    if (index === 0 || isProbe(step)) return;
    if (JSON.stringify(step).includes(INPUT))
      problems.push(`step ${index} (${step.name ?? step.uses}) takes ${INPUT}`);
  });
  return problems;
};

const probePasswordProblems = (text: string): string[] => {
  const probe = stepsOf(text).find(isProbe);
  if (!probe) return ['no probe step'];
  return exactInput(PASSWORD_INPUT).test(
    String(probe.env?.DATABASE_PASSWORD ?? ''),
  )
    ? []
    : [`the probe step does not take DATABASE_PASSWORD from ${PASSWORD_INPUT}`];
};

// The deploy key's input name is not in this change's artifacts: any input
// other than the probe key whose name mentions a key is taken to be it.
const isOtherKey = (name: string) => name !== INPUT && /key/i.test(name);

const keySeparationProblems = (text: string): string[] => {
  const steps = stepsOf(text);
  const problems: string[] = [];
  const probe = steps.find(isProbe);
  if (!probe) problems.push('no probe step');
  else
    for (const name of envInputsOf(probe).filter(isOtherKey))
      problems.push(`the probe step's env holds ${name}`);
  const delivering = steps.filter(isDelivering);
  if (delivering.length === 0) problems.push('no step delivers over ssh');
  for (const step of delivering)
    if (envInputsOf(step).includes(INPUT))
      problems.push(`the delivering step's env holds ${INPUT}`);
  return problems;
};

const SECRET_EXPRESSION = new RegExp(
  `^\\$\\{\\{\\s*secrets\\.${SECRET}\\s*\\}\\}$`,
);

const workflowSecretProblems = (text: string): string[] => {
  const deliveries = stepsOf(text).filter((step) =>
    String(step.uses ?? '').includes('deliver-api'),
  );
  const problems: string[] = [];
  if (deliveries.length === 0) problems.push('no delivery step');
  for (const step of deliveries)
    if (!SECRET_EXPRESSION.test(String(step.with?.[INPUT] ?? '')))
      problems.push(
        `a delivery passes ${JSON.stringify(step.with?.[INPUT])} as ${INPUT}`,
      );
  const mentions = text.split(SECRET).length - 1;
  if (mentions !== deliveries.length)
    problems.push(`${SECRET} is mentioned ${mentions} times`);
  return problems;
};

// Declared locally (see "Missing shared arrangement" in test-plan.md; the
// same runner is declared in delivery-files-migrate.spec.ts for another
// input): executes the action's first step as a composite step's bash would,
// with every `${{ inputs.<name> }}` substituted: `x` for each declared input,
// and the empty string for the probe key.
const runFirstStepWithoutProbeKey = (text: string) => {
  const declared = inputsOf(text);
  const first = stepsOf(text)[0];
  if (!first || typeof first.run !== 'string')
    return { status: -1, output: 'the first step is not a shell step' };
  const values = Object.fromEntries(
    declared.map((name) => [name, name === INPUT ? '' : 'x']),
  );
  const substitute = (value: unknown) => {
    const out = String(value).replace(
      /\$\{\{\s*inputs\.([\w-]+)\s*\}\}/g,
      (_m, name: string) => {
        if (!(name in values)) throw new Error(`undeclared input ${name}`);
        return values[name] ?? '';
      },
    );
    if (out.includes('${{'))
      throw new Error(`unsupported expression in the first step: ${out}`);
    return out;
  };
  const dir = mkdtempSync(join(tmpdir(), 'deliver-api-probe-'));
  try {
    const scriptPath = join(dir, 'step.sh');
    writeFileSync(scriptPath, substitute(first.run));
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '',
      GITHUB_OUTPUT: join(dir, 'output'),
      GITHUB_ENV: join(dir, 'env'),
      GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    };
    for (const [key, value] of Object.entries(first.env ?? {}))
      env[key] = substitute(value);
    const result = spawnSync(
      'bash',
      ['--noprofile', '--norc', '-eo', 'pipefail', scriptPath],
      { encoding: 'utf8', timeout: 10_000, cwd: dir, env },
    );
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const firstStepRefusalProblems = (text: string): string[] => {
  const problems: string[] = [];
  const tailnet = stepsOf(text).findIndex(isTailnet);
  if (tailnet <= 0)
    problems.push('the first step does not precede the tailnet');
  const run = runFirstStepWithoutProbeKey(text);
  if (run.status === 0)
    problems.push('the first step admits an empty probe key');
  if (!/probe[-_ ]ssh[-_ ]key/i.test(run.output))
    problems.push('the refusal does not name the probe key');
  return problems;
};

// --- The checks applied to fixtures that must fail ------------------------

describe('the checks themselves discriminate', () => {
  const goodAction = `
inputs:
  deploy-host:
    required: true
  ssh-key:
    required: true
  ${PASSWORD_INPUT}:
    required: true
  ${INPUT}:
    required: true
runs:
  using: composite
  steps:
    - name: Refuse missing inputs
      shell: bash
      env:
        DEPLOY_HOST: \${{ inputs.deploy-host }}
        SSH_KEY: \${{ inputs.ssh-key }}
        DATABASE_PASSWORD: \${{ inputs.${PASSWORD_INPUT} }}
        PROBE_SSH_KEY: \${{ inputs.${INPUT} }}
      run: |
        for name in DEPLOY_HOST SSH_KEY DATABASE_PASSWORD PROBE_SSH_KEY; do
          [ -n "\${!name}" ] || { echo "::error::$name is required"; exit 1; }
        done
    - name: Join the tailnet
      uses: tailscale/github-action@v3
    - name: Probe the database
      shell: bash
      env:
        DEPLOY_HOST: \${{ inputs.deploy-host }}
        DATABASE_PASSWORD: \${{ inputs.${PASSWORD_INPUT} }}
        PROBE_SSH_KEY: \${{ inputs.${INPUT} }}
      run: |
        (umask 077; printf '%s\\n' "$PROBE_SSH_KEY" > "$RUNNER_TEMP/probe_key")
        ssh-keyscan "$DEPLOY_HOST" > "$RUNNER_TEMP/probe_known_hosts"
        PROBE_KEY_FILE="$RUNNER_TEMP/probe_key" KNOWN_HOSTS="$RUNNER_TEMP/probe_known_hosts" node tools/delivery/src/probe-database.ts
    - name: Render
      shell: bash
      env:
        DATABASE_PASSWORD: \${{ inputs.${PASSWORD_INPUT} }}
      run: node tools/delivery/src/render-env.ts
    - name: Deliver
      shell: bash
      env:
        DEPLOY_HOST: \${{ inputs.deploy-host }}
        SSH_KEY: \${{ inputs.ssh-key }}
      run: |
        printf '%s\\n' "$SSH_KEY" > "$RUNNER_TEMP/key"
        tar -c docker-compose.yml .env | ssh -i "$RUNNER_TEMP/key" "deploy@$DEPLOY_HOST"
`;
  const probeBlock =
    /( {4}- name: Probe the database\n[\s\S]*?)(?= {4}- name: Render)/;
  const probeStep = goodAction.match(probeBlock)?.[1] ?? '';

  it('the action checks pass a well-formed fixture', () => {
    expect(probeStep).not.toBe('');
    expect(probeOrderProblems(goodAction)).toEqual([]);
    expect(probeKeyProblems(goodAction)).toEqual([]);
    expect(probePasswordProblems(goodAction)).toEqual([]);
    expect(keySeparationProblems(goodAction)).toEqual([]);
    expect(firstStepRefusalProblems(goodAction)).toEqual([]);
  });

  it.each([
    ['no probe step', goodAction.replace(probeBlock, '')],
    [
      'the probe before the tailnet',
      goodAction
        .replace(probeBlock, '')
        .replace(
          '    - name: Join the tailnet',
          `${probeStep}    - name: Join the tailnet`,
        ),
    ],
    [
      'the probe after delivering',
      `${goodAction.replace(probeBlock, '')}${probeStep}`,
    ],
    [
      'no tailnet',
      goodAction.replace(
        / {4}- name: Join the tailnet\n {6}uses: [^\n]*\n/,
        '',
      ),
    ],
  ])('the order check fails a fixture with %s', (_name, text) => {
    expect(probeOrderProblems(text)).not.toEqual([]);
  });

  it.each([
    ['no input', goodAction.replace(`  ${INPUT}:\n    required: true\n`, '')],
    [
      'the key interpolated in the probe run body',
      goodAction.replace(
        '"$PROBE_SSH_KEY" > "$RUNNER_TEMP/probe_key"',
        `'\${{ inputs.${INPUT} }}' > "$RUNNER_TEMP/probe_key"`,
      ),
    ],
    [
      'the probe step without the key in env',
      goodAction.replace(
        `        PROBE_SSH_KEY: \${{ inputs.${INPUT} }}\n      run: |\n        (umask`,
        '      run: |\n        (umask',
      ),
    ],
    [
      'the key reaching the rendering',
      goodAction.replace(
        `        DATABASE_PASSWORD: \${{ inputs.${PASSWORD_INPUT} }}\n      run: node`,
        `        DATABASE_PASSWORD: \${{ inputs.${PASSWORD_INPUT} }}\n        PROBE_SSH_KEY: \${{ inputs.${INPUT} }}\n      run: node`,
      ),
    ],
  ])('the probe key check fails a fixture with %s', (_name, text) => {
    expect(probeKeyProblems(text)).not.toEqual([]);
  });

  it('the password check fails a probe step without the database password', () => {
    const text = goodAction.replace(
      probeBlock,
      probeStep.replace(/ {8}DATABASE_PASSWORD: [^\n]*\n/, ''),
    );
    expect(probePasswordProblems(text)).not.toEqual([]);
  });

  it.each([
    [
      'the deploy key in the probe step',
      goodAction.replace(
        probeBlock,
        probeStep.replace(
          '        DEPLOY_HOST:',
          '        SSH_KEY: ${{ inputs.ssh-key }}\n        DEPLOY_HOST:',
        ),
      ),
    ],
    [
      'the probe key in the delivering step',
      goodAction.replace(
        '        SSH_KEY: ${{ inputs.ssh-key }}\n      run: |\n        printf',
        `        SSH_KEY: \${{ inputs.${INPUT} }}\n      run: |\n        printf`,
      ),
    ],
  ])('the key separation check fails a fixture with %s', (_name, text) => {
    expect(keySeparationProblems(text)).not.toEqual([]);
  });

  it('the refusal check fails a first step that admits an empty probe key', () => {
    const permissive = goodAction.replace(
      'DATABASE_PASSWORD PROBE_SSH_KEY; do',
      'DATABASE_PASSWORD; do',
    );
    expect(firstStepRefusalProblems(permissive)).not.toEqual([]);
  });

  const goodWorkflow = `
jobs:
  deliver:
    steps:
      - uses: actions/checkout@v5
      - uses: ./.github/actions/deliver-api
        with:
          ${PASSWORD_INPUT}: \${{ secrets.BASIS_API_DATABASE_PASSWORD }}
          ${INPUT}: \${{ secrets.${SECRET} }}
`;
  it('the workflow check passes a well-formed fixture', () => {
    expect(workflowSecretProblems(goodWorkflow)).toEqual([]);
  });
  it.each([
    ['no probe key', goodWorkflow.replace(/ {10}probe-ssh-key:[^\n]*\n/, '')],
    [
      'another secret',
      goodWorkflow.replace(`secrets.${SECRET}`, 'secrets.DEPLOY_SSH_KEY'),
    ],
    ['a variable', goodWorkflow.replace(`secrets.${SECRET}`, `vars.${SECRET}`)],
    [
      'a further mention',
      `${goodWorkflow}      - run: echo "\${{ secrets.${SECRET} }}"\n`,
    ],
  ])('the workflow check fails a fixture with %s', (_name, text) => {
    expect(workflowSecretProblems(text)).not.toEqual([]);
  });
});

// --- The checks applied to the repository's files -------------------------

describe('the probe precedes delivery', () => {
  it(`${ACTION} probes the database after joining the tailnet and before every step delivering over ssh`, () => {
    expect(probeOrderProblems(read(ACTION))).toEqual([]);
  });

  it(`${ACTION}'s probe step takes the database password from ${PASSWORD_INPUT} through its env`, () => {
    expect(probePasswordProblems(read(ACTION))).toEqual([]);
  });
});

describe("both workflows pass the Environment's secret", () => {
  it.each([DEPLOY, PROMOTE])(
    `%s passes secrets.${SECRET} as ${INPUT} and mentions it nowhere else`,
    (path) => {
      expect(workflowSecretProblems(read(path))).toEqual([]);
    },
  );
});

describe('the key reaches the probe through env', () => {
  it(`${ACTION} declares ${INPUT}, interpolates it in no run body, passes it to the probe step's env, and to no other step but the first`, () => {
    expect(probeKeyProblems(read(ACTION))).toEqual([]);
  });

  it(`${ACTION}'s first step, before the tailnet, refuses an empty ${INPUT}, naming it`, () => {
    expect(firstStepRefusalProblems(read(ACTION))).toEqual([]);
  });
});

describe('the deploy key does not probe', () => {
  it(`${ACTION}'s probe step's env holds no other key, and the delivering step's env does not hold ${INPUT}`, () => {
    expect(keySeparationProblems(read(ACTION))).toEqual([]);
  });
});
