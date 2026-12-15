import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCvHandoff as buildPkaaCvHandoff,
  parseHandoff as parsePkaaCvHandoff,
  validateCvHandoff as validatePkaaCvHandoff,
  MAX_HANDOFF_BYTES as PKAACV_MAX_HANDOFF_BYTES,
} from '../.cross-repo/PkaaCV/integrations/pkaateam/handoff-v1.mjs';
import {
  parseHandoff as parsePkaaJobsHandoff,
  validateCvHandoff as validatePkaaJobsCvHandoff,
  MAX_HANDOFF_BYTES as PKAAJOBS_MAX_HANDOFF_BYTES,
} from '../integrations/pkaateam/handoff-v1.mjs';

const NOW = new Date('2026-12-16T00:00:00.000Z');
const ID = '11111111-1111-4111-8111-111111111111';
const PROFILE = {
  fullName: 'Synthetic Cross-Repository Candidate',
  headline: 'Integration Test Engineer',
  email: 'synthetic@example.invalid',
  phone: '+855 12 345 678',
  location: 'Phnom Penh',
  summary: 'Synthetic only; no real person or account.',
  skills: 'JavaScript, Khmer, integration testing',
  experiences: [{
    title: 'Test Engineer', company: 'Example Systems', period: '2024–2026',
    details: 'Built deterministic contract tests.',
  }],
  education: [{ qualification: 'BSc Computer Science', institution: 'Example College', year: '2023' }],
};

function sourceEnvelope() {
  return buildPkaaCvHandoff({ profile: PROFILE, consentConfirmed: true, now: NOW, id: ID });
}

test('PkaaCV pinned exporter v1 output is accepted identically by both pinned product validators', () => {
  const exported = sourceEnvelope();
  const cvAccepted = validatePkaaCvHandoff(parsePkaaCvHandoff(JSON.stringify(exported), { now: NOW }), { now: NOW });
  const jobsAccepted = validatePkaaJobsCvHandoff(parsePkaaJobsHandoff(JSON.stringify(exported), { now: NOW }), { now: NOW });
  assert.deepEqual(jobsAccepted, cvAccepted);
  assert.equal(jobsAccepted.schema, 'pkaateam.cv-handoff');
  assert.equal(jobsAccepted.version, 1);
  assert.equal(jobsAccepted.audience, 'PkaaJobs');
  assert.equal(jobsAccepted.profile.fullName, PROFILE.fullName);
  assert.equal(jobsAccepted.profile.experiences[0].details, PROFILE.experiences[0].details);
  assert.equal(jobsAccepted.profile.education[0].institution, PROFILE.education[0].institution);
});

test('both pinned products agree on the CV handoff byte limit', () => {
  assert.equal(PKAAJOBS_MAX_HANDOFF_BYTES, PKAACV_MAX_HANDOFF_BYTES);
  assert.equal(PKAAJOBS_MAX_HANDOFF_BYTES, 128 * 1024);
});

test('both pinned products reject wrong audience and unsupported source fields', () => {
  const wrongAudience = sourceEnvelope();
  wrongAudience.audience = 'PkaaHR';
  assert.throws(() => parsePkaaCvHandoff(JSON.stringify(wrongAudience), { now: NOW }));
  assert.throws(() => parsePkaaJobsHandoff(JSON.stringify(wrongAudience), { now: NOW }));

  const unsupported = sourceEnvelope();
  unsupported.profile.role = 'admin';
  assert.throws(() => parsePkaaCvHandoff(JSON.stringify(unsupported), { now: NOW }));
  assert.throws(() => parsePkaaJobsHandoff(JSON.stringify(unsupported), { now: NOW }));
});

test('both pinned products reject duplicate keys before accepting JSON.parse last-key-wins semantics', () => {
  const ordinary = JSON.stringify(sourceEnvelope());
  const duplicate = ordinary.replace(
    '"schema":"pkaateam.cv-handoff"',
    '"schema":"pkaateam.cv-handoff","schema":"pkaateam.hire-handoff"',
  );
  assert.throws(() => parsePkaaCvHandoff(duplicate, { now: NOW }), error => error.code === 'DUPLICATE_FIELD');
  assert.throws(() => parsePkaaJobsHandoff(duplicate, { now: NOW }), error => error.code === 'DUPLICATE_FIELD');

  const escapedEquivalent = ordinary.replace(
    '"fullName":"Synthetic Cross-Repository Candidate"',
    '"fullName":"Synthetic Cross-Repository Candidate","\\u0066ullName":"Spoofed Candidate"',
  );
  assert.throws(() => parsePkaaCvHandoff(escapedEquivalent, { now: NOW }), error => error.code === 'DUPLICATE_FIELD');
  assert.throws(() => parsePkaaJobsHandoff(escapedEquivalent, { now: NOW }), error => error.code === 'DUPLICATE_FIELD');
});
