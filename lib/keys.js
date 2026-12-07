'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PLANS } = require('./plans');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Returns Map<sha256(key), { id, plan, name }>
function loadKeys() {
  const map = new Map();
  const add = (key, plan, name) => {
    key = String(key || '').trim();
    plan = String(plan || 'free').trim().toLowerCase();
    if (!key || !PLANS[plan]) return;
    const h = sha(key);
    map.set(h, { id: h.slice(0, 16), plan, name: name || plan });
  };

  const env = process.env.API_KEYS;
  if (env) {
    for (const part of env.split(',')) {
      const i = part.lastIndexOf(':');
      if (i < 1) continue;
      add(part.slice(0, i), part.slice(i + 1));
    }
  }

  const file = process.env.KEYS_FILE || path.join(__dirname, '..', 'keys.json');
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const k of j.keys || []) add(k.key, k.plan, k.name);
  } catch (_) { /* file is optional */ }

  return map;
}

function lookup(map, provided) {
  if (typeof provided !== 'string' || !provided || provided.length > 200) return null;
  return map.get(sha(provided)) || null;
}

module.exports = { loadKeys, lookup };
