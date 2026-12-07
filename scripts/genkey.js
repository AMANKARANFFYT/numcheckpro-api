'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const plan = (process.argv[2] || 'free').toLowerCase();
if (!['free', 'pro'].includes(plan)) {
  console.error('Usage: npm run genkey -- <free|pro> [name]');
  process.exit(1);
}
const name = process.argv[3] || plan;
const key = 'nc_' + crypto.randomBytes(18).toString('hex');

const file = path.join(__dirname, '..', 'keys.json');
let data = { keys: [] };
try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
data.keys = data.keys || [];
data.keys.push({ key, plan, name });
fs.writeFileSync(file, JSON.stringify(data, null, 2));

console.log(`New ${plan} key: ${key}`);
console.log('Saved to keys.json. On Vercel put it in the API_KEYS env var instead: ' + key + ':' + plan);
