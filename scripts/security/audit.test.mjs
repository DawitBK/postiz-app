import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { judge } from './audit.mjs';

const exceptions = JSON.parse(readFileSync(new URL('./audit-exceptions.json', import.meta.url), 'utf8'));
const finding = (id, name, version, severity = 'high') => ({
  github_advisory_id: id,
  module_name: name,
  severity,
  findings: [{ version }],
});
const report = (...list) => ({
  advisories: Object.fromEntries(list.map((a, i) => [i, a])),
  metadata: { vulnerabilities: { high: list.filter((a) => a.severity === 'high').length, critical: 0 } },
});
const three = [
  finding('GHSA-wp8c-jm64-5g84', 'parse5', '7.3.0'),
  finding('GHSA-42h4-gpjh-8xhf', 'domutils', '3.2.2'),
  finding('GHSA-67qx-9g9r-35qr', 'domutils', '3.2.2'),
];
const fails = (list, today = '2026-12-27') => judge(report(...list), exceptions, today).failed;

test('the three named findings pass, up to and including the review date', () => {
  assert.deepEqual(fails(three), []);
  assert.deepEqual(fails(three, '2027-03-26'), []);
});

test('all three fail again the day after the review date', () => {
  assert.equal(fails(three, '2027-03-27').length, 3);
});

test('a new high or critical advisory fails, also next to the accepted ones', () => {
  assert.equal(fails([...three, finding('GHSA-aaaa-bbbb-cccc', 'left-pad', '1.0.0')]).length, 1);
  assert.equal(fails([finding('GHSA-aaaa-bbbb-cccc', 'parse5', '7.3.0', 'critical')]).length, 1);
});

test('an exception does not cover another package or another version', () => {
  assert.equal(fails([finding('GHSA-wp8c-jm64-5g84', 'parse5', '8.0.1')]).length, 1);
  assert.equal(fails([finding('GHSA-42h4-gpjh-8xhf', 'other', '3.2.2')]).length, 1);
  const twoCopies = { ...three[0], findings: [{ version: '7.3.0' }, { version: '7.2.0' }] };
  assert.equal(fails([twoCopies]).length, 1);
});

test('moderate and low findings pass, as before', () => {
  assert.deepEqual(fails([finding('GHSA-aaaa-bbbb-cccc', 'left-pad', '1.0.0', 'moderate')]), []);
});

test('a report that cannot be trusted fails', () => {
  assert.throws(() => judge({ error: { code: 'ERR_PNPM_AUDIT_BAD_RESPONSE' } }, exceptions, '2026-12-27'));
  assert.throws(() => judge({}, exceptions, '2026-12-27'));
  const hidden = { advisories: {}, metadata: { vulnerabilities: { high: 2 } } };
  assert.equal(judge(hidden, exceptions, '2026-12-27').failed.length, 1);
  assert.throws(() => judge(report(...three), [{ ...exceptions[0], reviewBy: 'later' }], '2026-12-27'));
});
