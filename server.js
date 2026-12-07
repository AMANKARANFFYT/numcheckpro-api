'use strict';

// Minimal .env loader (no extra dependency)
try {
  for (const line of require('fs').readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch (_) { /* no .env file */ }

const http = require('http');
const handler = require('./lib/app');

const port = Number(process.env.PORT) || 3000;
const server = http.createServer(handler);
server.headersTimeout = 15000;
server.requestTimeout = 15000;
server.listen(port, '0.0.0.0', () => console.log(`NUMCHECK API running on http://localhost:${port}`));

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
