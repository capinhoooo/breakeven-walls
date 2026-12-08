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

