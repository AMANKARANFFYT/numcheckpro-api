'use strict';

const { PLANS } = require('./plans');
const { loadKeys, lookup } = require('./keys');
const { consume, peek, badKey } = require('./limits');
const { analyze } = require('./analyze');

const keys = loadKeys();
if (keys.size === 0) {
  console.warn('[numcheck] No API keys configured. Set API_KEYS or create keys.json (npm run genkey).');
}

const MAX_BODY = 20 * 1024;
const COUNTRY_RE = /^[A-Za-z]{2}$/;

class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra || {};
  }
}

function send(res, status, body, headers) {
  const data = JSON.stringify(body);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'x-api-key, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'X-Content-Type-Options': 'nosniff',
  }, headers || {}));
  res.end(data);
}

function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
    try { return Promise.resolve(JSON.parse(String(req.body))); }
    catch (_) { return Promise.reject(new HttpError(400, 'invalid_json', 'Body must be valid JSON')); }
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'body_too_large', 'Body is too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return reject(new HttpError(400, 'invalid_body', 'Send a JSON body like {"numbers":["+919876543210"]}'));
      try { resolve(JSON.parse(text)); }
      catch (_) { reject(new HttpError(400, 'invalid_json', 'Body must be valid JSON')); }
    });
    req.on('error', () => reject(new HttpError(400, 'invalid_body', 'Could not read body')));
  });
}

function clientIp(req) {
  const xf = req.headers['x-forwarded-for'];
  if (xf) return String(xf).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function authenticate(req, url) {
  const found = lookup(keys, require('./extractkey')(req, url));
  if (!found) {
    if (badKey(clientIp(req))) throw new HttpError(429, 'too_many_bad_keys', 'Too many invalid key attempts. Try again in a minute.', { retryAfter: 60 });
    throw new HttpError(401, 'invalid_api_key', 'Missing or invalid x-api-key header');
  }
  return { id: found.id, plan: PLANS[found.plan] };
}

function limitHeaders(usage, extra) {
  return Object.assign({
    'X-RateLimit-Limit-Day': String(usage.dailyLimit),
    'X-RateLimit-Remaining-Day': String(usage.remainingToday),
    'X-RateLimit-Limit-Minute': String(usage.perMinuteLimit),
  }, extra || {});
}

function takeQuota(auth, units) {
  const r = consume(auth.id, auth.plan, units);
  if (!r.ok) {
    const msg = r.code === 'rate_limited'
      ? 'Too many requests this minute'
      : 'Daily quota used up';
    throw new HttpError(429, r.code, msg, { retryAfter: r.retryAfter, usage: r.usage });
  }
  return r.usage;
}

function parseCountry(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !COUNTRY_RE.test(value)) {
    throw new HttpError(400, 'invalid_country', 'country must be a 2-letter code like IN or US');
  }
  return value.toUpperCase();
}

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let p = url.searchParams.has('__p') ? '/' + url.searchParams.get('__p') : url.pathname;
  url.searchParams.delete('__p');
  p = p.replace(/\/+$/, '') || '/';
  if (p.startsWith('/api/')) p = p.slice(4);
  const method = req.method;

  if (method === 'OPTIONS') return send(res, 204, {}, {});
  if (p === '/' || p === '/health') {
    return send(res, 200, {
      name: 'NUMCHECK API',
      status: 'ok',
      debug: { keysLoaded: keys.size, keyEnvNames: Object.keys(process.env).filter((k) => /KEY/i.test(k)), apiKeysEnvLength: (process.env.API_KEYS || '').length },
      debug: { keysLoaded: keys.size, keyEnvNames: Object.keys(process.env).filter((k) => /KEY/i.test(k)), apiKeysEnvLength: (process.env.API_KEYS || '').length },
      endpoints: ['GET /v1/scan?number=+919876543210', 'POST /v1/bulk', 'GET /v1/usage'],
      auth: 'Send your key in the x-api-key header',
    });
  }

  if (p === '/v1/scan') {
    if (method !== 'GET') throw new HttpError(405, 'method_not_allowed', 'Use GET');
    const auth = authenticate(req, url);
    const number = url.searchParams.get('number');
    if (!number) throw new HttpError(400, 'missing_number', 'Query parameter "number" is required');
    const country = parseCountry(url.searchParams.get('country'));
    const usage = takeQuota(auth, 1);
    const result = analyze(number, country, auth.plan.pro);
    return send(res, 200, { result, usage }, limitHeaders(usage));
  }

  if (p === '/v1/bulk') {
    if (method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST');
    const auth = authenticate(req, url);
    const body = await readBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new HttpError(400, 'invalid_body', 'Body must be a JSON object');
    }
    const list = body.numbers;
    if (!Array.isArray(list) || list.length === 0) {
      throw new HttpError(400, 'invalid_numbers', '"numbers" must be a non-empty array');
    }
    if (list.length > auth.plan.bulkMax) {
      throw new HttpError(400, 'bulk_limit', `Your ${auth.plan.name} plan allows up to ${auth.plan.bulkMax} numbers per bulk request`, { bulkMax: auth.plan.bulkMax });
    }
    const country = parseCountry(body.country);
    const usage = takeQuota(auth, list.length);
    const results = list.map((n) => analyze(n, country, auth.plan.pro));
    return send(res, 200, { count: results.length, results, usage }, limitHeaders(usage));
  }

  if (p === '/v1/usage') {
    if (method !== 'GET') throw new HttpError(405, 'method_not_allowed', 'Use GET');
    const auth = authenticate(req, url);
    const usage = peek(auth.id, auth.plan);
    return send(res, 200, { usage, bulkMax: auth.plan.bulkMax }, limitHeaders(usage));
  }

  throw new HttpError(404, 'not_found', 'Unknown endpoint');
}

module.exports = async function handler(req, res) {
  try {
    await route(req, res);
  } catch (e) {
    if (e instanceof HttpError) {
      const headers = {};
      if (e.extra.retryAfter) headers['Retry-After'] = String(e.extra.retryAfter);
      if (e.extra.usage) Object.assign(headers, limitHeaders(e.extra.usage));
      const err = { code: e.code, message: e.message };
      if (e.extra.retryAfter) err.retryAfter = e.extra.retryAfter;
      if (e.extra.bulkMax) err.bulkMax = e.extra.bulkMax;
      return send(res, e.status, { error: err }, headers);
    }
    console.error('[numcheck] unexpected error:', e);
    if (!res.headersSent) send(res, 500, { error: { code: 'internal_error', message: 'Something went wrong' } });
  }
};
