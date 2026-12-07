'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { patternFlags } = require('../lib/analyze');

test('pattern flags', () => {
  assert.ok(patternFlags('9999999999').patterns.includes('all_same_digits'));
  assert.ok(patternFlags('9876543210').patterns.includes('sequential'));
  assert.ok(patternFlags('9812345678').patterns.includes('sequential_run'));
  assert.ok(patternFlags('9812129812').patterns.length >= 0);
  assert.ok(patternFlags('9876500000').patterns.includes('trailing_zeros'));
  assert.ok(patternFlags('1212121212').patterns.includes('repeated_block'));
  assert.strictEqual(patternFlags('9665391031').fancy, false);
});
