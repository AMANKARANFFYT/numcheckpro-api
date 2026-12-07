'use strict';

const fs = require('fs');
const path = require('path');
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');

let carriers = {};
try {
  carriers = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'carriers.json'), 'utf8'));
} catch (_) { /* optional */ }

// Main time zones per country. Countries with several zones list them all.
const TZ = {
  IN: ['Asia/Kolkata'], PK: ['Asia/Karachi'], BD: ['Asia/Dhaka'], NP: ['Asia/Kathmandu'],
  LK: ['Asia/Colombo'], AE: ['Asia/Dubai'], SA: ['Asia/Riyadh'], QA: ['Asia/Qatar'],
  KW: ['Asia/Kuwait'], OM: ['Asia/Muscat'], BH: ['Asia/Bahrain'], SG: ['Asia/Singapore'],
  MY: ['Asia/Kuala_Lumpur'], TH: ['Asia/Bangkok'], VN: ['Asia/Ho_Chi_Minh'],
  PH: ['Asia/Manila'], CN: ['Asia/Shanghai'], HK: ['Asia/Hong_Kong'], JP: ['Asia/Tokyo'],
  KR: ['Asia/Seoul'], ID: ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'],
  GB: ['Europe/London'], IE: ['Europe/Dublin'], FR: ['Europe/Paris'], DE: ['Europe/Berlin'],
  IT: ['Europe/Rome'], ES: ['Europe/Madrid'], NL: ['Europe/Amsterdam'], TR: ['Europe/Istanbul'],
  EG: ['Africa/Cairo'], NG: ['Africa/Lagos'], ZA: ['Africa/Johannesburg'], KE: ['Africa/Nairobi'],
  US: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'],
  CA: ['America/Toronto', 'America/Winnipeg', 'America/Edmonton', 'America/Vancouver', 'America/Halifax', 'America/St_Johns'],
  AU: ['Australia/Sydney', 'Australia/Adelaide', 'Australia/Brisbane', 'Australia/Perth', 'Australia/Darwin'],
  BR: ['America/Sao_Paulo', 'America/Manaus', 'America/Fortaleza'],
  MX: ['America/Mexico_City', 'America/Tijuana', 'America/Chihuahua'],
  NZ: ['Pacific/Auckland'],
};

function utcOffset(zone) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(new Date());
    const v = parts.find((p) => p.type === 'timeZoneName').value;
    return v === 'GMT' ? 'UTC+00:00' : v.replace('GMT', 'UTC');
  } catch (_) {
    return null;
  }
}

function timezoneInfo(country) {
  const zones = TZ[country] || [];
  return {
    zones,
    utcOffsets: zones.map(utcOffset),
    approximate: zones.length > 1, // the exact zone depends on region inside the country
  };
}

function lookupCarrier(callingCode, national) {
  const table = carriers[callingCode];
  if (!table || typeof table !== 'object') return null;
  for (let n = Math.min(national.length, 8); n >= 2; n--) {
    const hit = table[national.slice(0, n)];
    if (typeof hit === 'string') return hit;
  }
  return null;
}

function patternFlags(d) {
  const flags = [];
  const len = d.length;
  if (len < 4) return { patterns: flags, fancy: false };

  if (/^(\d)\1+$/.test(d)) flags.push('all_same_digits');
  if (/(\d)\1{3,}$/.test(d)) flags.push('repeating_tail');
  if (/0{4,}$/.test(d)) flags.push('trailing_zeros');

  for (let p = 2; p <= len / 2; p++) {
    if (len % p === 0 && d.slice(0, p).repeat(len / p) === d && !/^(\d)\1+$/.test(d)) {
      flags.push('repeated_block');
      break;
    }
  }

  let asc = 1, desc = 1, bestAsc = 1, bestDesc = 1;
  for (let i = 1; i < len; i++) {
    const diff = Number(d[i]) - Number(d[i - 1]);
    asc = diff === 1 ? asc + 1 : 1;
    desc = diff === -1 ? desc + 1 : 1;
    bestAsc = Math.max(bestAsc, asc);
    bestDesc = Math.max(bestDesc, desc);
  }
  const best = Math.max(bestAsc, bestDesc);
  if (best === len) flags.push('sequential');
  else if (best >= 4) flags.push('sequential_run');

  if (len >= 6 && d === d.split('').reverse().join('')) flags.push('palindrome');

  return { patterns: flags, fancy: flags.length > 0 };
}

// Clean up raw input. Returns { value } or { error }.
function normalize(raw, country) {
  if (typeof raw !== 'string') return { error: 'Number must be a string' };
  const leadingSpace = /^\s/.test(raw);
  let s = raw.trim();
  if (!s) return { error: 'Number is empty' };
  if (s.length > 40) return { error: 'Number is too long' };
  if (!/^[+\d\s().-]+$/.test(s)) return { error: 'Number has invalid characters' };
  // In URLs a "+" turns into a space, so " 9196..." really means "+9196..."
  if (!country && leadingSpace && !s.startsWith('+')) s = '+' + s;
  if (!country && s.startsWith('00')) s = '+' + s.slice(2);
  return { value: s };
}

const EMPTY_FORMATS = { e164: null, international: null, national: null, rfc3966: null };
const DEFAULT_COUNTRY = (process.env.DEFAULT_COUNTRY || 'IN').toUpperCase();

function analyze(raw, country, pro) {
  const n = normalize(raw, country);
  if (n.error) return { input: String(raw).slice(0, 40), valid: false, error: n.error, formats: EMPTY_FORMATS };

  const cc = country || (n.value.startsWith('+') ? undefined : DEFAULT_COUNTRY);
  if (!n.value.startsWith('+') && !cc) {
    return { input: n.value, valid: false, error: 'Start the number with + and country code, or pass a country (e.g. IN)', formats: EMPTY_FORMATS };
  }

  let p;
  try {
    p = parsePhoneNumberFromString(n.value, cc);
  } catch (_) {
    p = undefined;
  }
  if (!p) return { input: n.value, valid: false, error: 'Could not parse number', formats: EMPTY_FORMATS };

  const e164 = p.number;
  const national = String(p.nationalNumber);
  const res = {
    input: n.value,
    number: e164,
    valid: p.isValid(),
    possible: p.isPossible(),
    country: p.country || null,
    countryCallingCode: '+' + p.countryCallingCode,
    lineType: p.getType() || 'UNKNOWN',
    formats: {
      e164,
      international: p.formatInternational(),
      national: p.formatNational(),
      rfc3966: p.getURI(),
    },
  };

  if (pro) {
    res.carrier = lookupCarrier(String(p.countryCallingCode), national);
    res.timezone = p.country ? timezoneInfo(p.country) : { zones: [], utcOffsets: [], approximate: false };
    res.flags = patternFlags(national);
    res.links = {
      whatsapp: 'https://wa.me/' + e164.slice(1),
      telegram: 'https://t.me/' + e164,
    };
  }
  return res;
}

module.exports = { analyze, patternFlags, normalize };
