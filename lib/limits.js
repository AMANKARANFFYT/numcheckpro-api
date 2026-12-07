'use strict';

const fs = require('fs');
const path = require('path');

const dir = process.env.DATA_DIR || (process.env.VERCEL ? '/tmp' : path.join(__dirname, '..', 'data'));
const file = path.join(dir, 'usage.json');

const state = new Map(); // keyId -> { day, used, minute, mUsed }
let timer = null;

const dayOf = (now) => new Date(now).toISOString().slice(0, 10);

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const today = dayOf(Date.now());
    for (const [id, s] of Object.entries(j)) {
      if (s && s.day === today && Number.isFinite(s.used)) {
        state.set(id, { day: s.day, used: s.used, minute: 0, mUsed: 0 });
      }
    }
  } catch (_) { /* first run */ }
}

function scheduleSave() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const out = {};
      for (const [id, s] of state) out[id] = { day: s.day, used: s.used };
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(out));
      fs.renameSync(tmp, file);
    } catch (_) { /* read-only disk: counters stay in memory */ }
  }, 3000);
  if (timer.unref) timer.unref();
}

function fresh(id, now) {
  const day = dayOf(now);
  const minute = Math.floor(now / 60000);
  let s = state.get(id);
  if (!s) { s = { day, used: 0, minute, mUsed: 0 }; state.set(id, s); }
  if (s.day !== day) { s.day = day; s.used = 0; }
  if (s.minute !== minute) { s.minute = minute; s.mUsed = 0; }
  return s;
}

function snapshot(plan, s, now) {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return {
    plan: plan.name,
    dailyLimit: plan.daily,
    usedToday: s.used,
    remainingToday: Math.max(0, plan.daily - s.used),
    perMinuteLimit: plan.perMinute,
    resetsAt: next.toISOString(),
  };
}

// Read-only view (does not count)
function peek(id, plan, now = Date.now()) {
  return snapshot(plan, fresh(id, now), now);
}

// Counts 1 request against the per-minute window and `units` against the daily quota.
function consume(id, plan, units, now = Date.now()) {
  const s = fresh(id, now);
  const retryMinute = Math.max(1, Math.ceil(((s.minute + 1) * 60000 - now) / 1000));
  if (s.mUsed >= plan.perMinute) {
    return { ok: false, code: 'rate_limited', retryAfter: retryMinute, usage: snapshot(plan, s, now) };
  }
  if (s.used + units > plan.daily) {
    const next = new Date(now); next.setUTCHours(24, 0, 0, 0);
    return {
      ok: false, code: 'quota_exceeded',
      retryAfter: Math.max(1, Math.ceil((next - now) / 1000)),
      usage: snapshot(plan, s, now),
    };
  }
  s.mUsed += 1;
  s.used += units;
  scheduleSave();
  return { ok: true, usage: snapshot(plan, s, now) };
}

// Throttle repeated bad keys per IP (30 / minute)
const bad = new Map();
function badKey(ip, now = Date.now()) {
  const m = Math.floor(now / 60000);
  let b = bad.get(ip);
  if (!b || b.m !== m) { b = { m, n: 0 }; bad.set(ip, b); }
  b.n += 1;
  if (bad.size > 5000) for (const [k, v] of bad) if (v.m !== m) bad.delete(k);
  return b.n > 30;
}

load();
module.exports = { consume, peek, badKey };
