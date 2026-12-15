import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseHandoff,
  validateCvHandoff,
  MAX_HANDOFF_BYTES,
} from '../integrations/pkaateam/handoff-v1.mjs';

// Contract provenance: PkaaCV integrations/pkaateam/handoff-v1.mjs
// at 2493dd7172f5b3fdda1dce1dc5dae4cca909ddcf.
// PkaaCV is private; CI intentionally consumes only this synthetic wire fixture,
// never checks out or vendors the private implementation.
const NOW = new Date('2026-12-16T00:00:00.000Z');
const fixtureText = readFileSync(new URL('./fixtures/pkaacv-handoff-v1.synthetic.json', import.meta.url), 'utf8');

test('synthetic fixture matching the pinned PkaaCV v1 exporter contract is accepted by PkaaJobs', () => {
  const accepted = validateCvHandoff(parseHandoff(fixtureText, { now: NOW }), { now: NOW });
  assert.equal(accepted.schema, 'pkaateam.cv-handoff');
  assert.equal(accepted.version, 1);
  assert.equal(accepted.source, 'PkaaCV');
  assert.equal(accepted.audience, 'PkaaJobs');
  assert.equal(accepted.purpose, 'candidate-profile-draft');
  assert.equal(accepted.profile.fullName, 'Synthetic Cross-Repository Candidate');
  assert.equal(accepted.profile.experiences[0].details, 'Built deterministic contract tests.');
  assert.equal(accepted.profile.education[0].institution, 'Example College');
  assert.equal(Object.hasOwn(accepted.profile, 'email'), false);
});

test('receiver enforces the pinned 128 KiB v1 handoff bound', () => {
  assert.equal(MAX_HANDOFF_BYTES, 128 * 1024);
  assert.ok(Buffer.byteLength(fixtureText, 'utf8') <= MAX_HANDOFF_BYTES);
});

test('receiver rejects wrong destination and unsupported profile identity fields', () => {
  const wrongAudience = JSON.parse(fixtureText);
  wrongAudience.audience = 'PkaaHR';
  assert.throws(() => parseHandoff(JSON.stringify(wrongAudience), { now: NOW }));

  const unsupported = JSON.parse(fixtureText);
  unsupported.profile.role = 'admin';
  assert.throws(() => parseHandoff(JSON.stringify(unsupported), { now: NOW }));
});

test('receiver rejects duplicate top-level and escape-equivalent profile keys', () => {
  const duplicate = fixtureText.replace(
    '"schema": "pkaateam.cv-handoff"',
    '"schema": "pkaateam.cv-handoff", "schema": "pkaateam.hire-handoff"',
  );
  assert.throws(() => parseHandoff(duplicate, { now: NOW }), error => error.code === 'DUPLICATE_FIELD');

  const escapedEquivalent = fixtureText.replace(
    '"fullName": "Synthetic Cross-Repository Candidate"',
    '"fullName": "Synthetic Cross-Repository Candidate", "\\u0066ullName": "Spoofed Candidate"',
  );
  assert.throws(() => parseHandoff(escapedEquivalent, { now: NOW }), error => error.code === 'DUPLICATE_FIELD');
});
