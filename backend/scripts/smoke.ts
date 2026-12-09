// End-to-end smoke test against a running server. Read-only: spends no CoinGecko credits in read-only mode.
// Usage: bun scripts/smoke.ts [baseUrl=http://localhost:3700]
const base = (process.argv[2] ?? 'http://localhost:3700').replace(/\/+$/, '');
let failed = 0;

async function check(name: string, fn: () => Promise<string>): Promise<void> {
  try {
    console.log(`ok   ${name}: ${await fn()}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function json(path: string, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, init);
  const body = (await res.json()) as Record<string, any>;
  if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(body).slice(0, 160)}`);
  return body;
}

const assert = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(msg);
};

let mint = '';
let snapshotId = '';

await check('health', async () => {
  const { data } = await json('/health');
  assert(data.db === true, 'database not reachable');
  return `mode=${data.mode}`;
});

await check('leaderboard', async () => {
  const { data } = await json('/token');
  assert(Array.isArray(data) && data.length > 0, 'no tokens');
  mint = data[0].mint;
  return `${data.length} tokens`;
});

await check('walls', async () => {
  const { data } = await json(`/token/${mint}/walls?mode=full`);
  assert(data.sha256 && data.distribution, 'missing distribution');
  snapshotId = data.id;
  return `coverage=${(data.distribution.coverage * 100).toFixed(1)}% walls=${data.distribution.walls.length}`;
});

await check('snapshot verify (hash + chain)', async () => {
  const { data } = await json(`/snapshot/${snapshotId}/verify`);
  assert(data.payloadMatches === true, 'payload hash mismatch');
  return data.attestation ? `attestation ${data.attestation} onchainMatches=${data.onchainMatches}` : 'not attested';
});

await check('pooled study', async () => {
  const { data } = await json('/reports/study');
  assert(data.tokens > 0 && data.ratio > 0, 'empty study');
  return `${data.tokens} tokens ratio=${data.ratio.toFixed(2)} ci=${data.ci ? data.ci.map((x: number) => x.toFixed(2)).join('..') : 'n/a'}`;
});

await check('weekly report', async () => {
  const { data } = await json('/reports/latest');
  return `${data.week} attestation=${data.attestation ?? 'none'}`;
});

await check('share card', async () => {
  const res = await fetch(`${base}/og/token/${mint}.png`);
  assert(res.ok && res.headers.get('content-type') === 'image/png', `HTTP ${res.status}`);
  return `${(await res.arrayBuffer()).byteLength} bytes`;
});

await check('blink metadata + CORS preflight', async () => {
  const { links } = await json(`/api/actions/walls/${mint}`);
  assert(links?.actions?.length, 'no linked actions');
  const pre = await fetch(`${base}/api/actions/walls/${mint}/sign`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://dial.to', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  assert(pre.headers.get('access-control-allow-origin') === '*', 'preflight not open');
  return `${links.actions.length} actions, preflight ok`;
});

await check('errors stay generic', async () => {
  const res = await fetch(`${base}/no-such-route`);
  const body = (await res.json()) as Record<string, any>;
  assert(res.status === 404 && !JSON.stringify(body).includes('stack'), 'unexpected error body');
  return '404 without internals';
});

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
