'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'));
process.env.KEYS_FILE = path.join(process.env.DATA_DIR, 'none.json');
process.env.API_KEYS = 'free_key:free,pro_key:pro';
const handler = require('../lib/app');

let server, base;
test.before(async () => {
  server = http.createServer(handler);
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

const call = async (p, opts = {}) => {
  const r = await fetch(base + p, opts);
  return { status: r.status, body: await r.json(), headers: r.headers };
};
const H = (k) => ({ 'x-api-key': k });

test('health needs no key', async () => {
  assert.strictEqual((await call('/')).status, 200);
});

test('missing / wrong key -> 401', async () => {
  assert.strictEqual((await call('/v1/scan?number=%2B919665391031')).status, 401);
  assert.strictEqual((await call('/v1/scan?number=%2B919665391031', { headers: H('nope') })).status, 401);
});

test('free scan hides pro fields', async () => {
  const r = await call('/v1/scan?number=%2B919665391031', { headers: H('free_key') });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.result.valid, true);
  assert.strictEqual(r.body.result.country, 'IN');
  assert.strictEqual(r.body.result.carrier, undefined);
  assert.strictEqual(r.body.result.links, undefined);
});

test('unencoded + (space) still works', async () => {
  const r = await call('/v1/scan?number=+919665391031', { headers: H('pro_key') });
  assert.strictEqual(r.body.result.number, '+919665391031');
});

test('pro scan has extra fields', async () => {
  const r = await call('/v1/scan?number=%2B919665391031', { headers: H('pro_key') });
  assert.strictEqual(r.body.result.links.whatsapp, 'https://wa.me/919665391031');
  assert.deepStrictEqual(r.body.result.timezone.zones, ['Asia/Kolkata']);
  assert.ok('carrier' in r.body.result);
  assert.ok(Array.isArray(r.body.result.flags.patterns));
});

test('country param works for local numbers', async () => {
  const r = await call('/v1/scan?number=9665391031&country=in', { headers: H('free_key') });
  assert.strictEqual(r.body.result.number, '+919665391031');
});

test('bad input handled', async () => {
  assert.strictEqual((await call('/v1/scan', { headers: H('free_key') })).status, 400);
  assert.strictEqual((await call('/v1/scan?number=abc', { headers: H('free_key') })).body.result.valid, false);
  assert.strictEqual((await call('/v1/scan?number=1&country=XYZ', { headers: H('free_key') })).status, 400);
});

test('bulk limits per plan', async () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => '+91966539103' + (i % 10));
  const post = (k, n) => call('/v1/bulk', { method: 'POST', headers: { ...H(k), 'content-type': 'application/json' }, body: JSON.stringify({ numbers: mk(n) }) });
  assert.strictEqual((await post('free_key', 5)).status, 200);
  assert.strictEqual((await post('free_key', 6)).status, 400);
  assert.strictEqual((await post('pro_key', 20)).status, 200);
  assert.strictEqual((await post('pro_key', 21)).status, 400);
});

test('bulk invalid bodies', async () => {
  const bad = (body) => call('/v1/bulk', { method: 'POST', headers: { ...H('pro_key'), 'content-type': 'application/json' }, body });
  assert.strictEqual((await bad('{oops')).status, 400);
  assert.strictEqual((await bad('{"numbers":[]}')).status, 400);
  assert.strictEqual((await bad('[1]')).status, 400);
  assert.strictEqual((await call('/v1/bulk', { method: 'POST', headers: H('pro_key') })).status, 400);
});

test('usage does not consume quota', async () => {
  const a = await call('/v1/usage', { headers: H('pro_key') });
  const b = await call('/v1/usage', { headers: H('pro_key') });
  assert.strictEqual(a.body.usage.usedToday, b.body.usage.usedToday);
  assert.strictEqual(a.body.usage.dailyLimit, 5000);
});

test('free per-minute limit (20) returns 429 with Retry-After', async () => {
  let last;
  for (let i = 0; i < 25; i++) last = await call('/v1/scan?number=%2B919665391031', { headers: H('free_key') });
  assert.strictEqual(last.status, 429);
  assert.ok(last.headers.get('retry-after'));
});

test('unknown route 404, wrong method 405', async () => {
  assert.strictEqual((await call('/nope')).status, 404);
  assert.strictEqual((await call('/v1/bulk', { headers: H('pro_key') })).status, 405);
});
