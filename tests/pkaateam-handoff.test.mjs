import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCvHandoff, validateCvHandoff, buildHireHandoff, validateHireHandoff,
  parseHandoff, HandoffError, CV_SCHEMA, HIRE_SCHEMA, HANDOFF_VERSION,
  MAX_HANDOFF_BYTES, HANDOFF_TTL_MS, MAX_CLOCK_SKEW_MS, MAX_CV_ITEMS,
  CV_PROFILE_LIMITS, CV_EXPERIENCE_LIMITS, CV_EDUCATION_LIMITS,
} from '../integrations/pkaateam/handoff-v1.mjs';

const NOW = '2026-12-15T09:00:00.000Z';
const clock = { now: new Date(NOW) };
const ID = '11111111-1111-4111-8111-111111111111';
const TENANT = '22222222-2222-4222-8222-222222222222';
const ACTOR = '33333333-3333-4333-8333-333333333333';
const CANDIDATE = '44444444-4444-4444-8444-444444444444';
const APPLICATION = '55555555-5555-4555-8555-555555555555';
const JOB = '66666666-6666-4666-8666-666666666666';
const CONSENT = '77777777-7777-4777-8777-777777777777';
const OTHER = '88888888-8888-4888-8888-888888888888';

function cvProfile() {
  return {
    fullName: 'សុខា Dara', headline: 'Software engineer', email: 'private@example.invalid',
    phone: '+855 00 000 000', location: 'Phnom Penh', summary: 'Builds reliable applications.',
    skills: 'JavaScript, SQL',
    experiences: [{ title: 'Engineer', company: 'Example', period: '2024–2026', details: 'Reviewed APIs.' }],
    education: [{ qualification: 'BSc', institution: 'Example University', year: '2024' }],
  };
}

function cv() { return buildCvHandoff({ profile: cvProfile(), consentConfirmed: true, id: ID, ...clock }); }
function hireInputs() {
  return {
    application: {
      id: APPLICATION, jobId: JOB, candidateId: CANDIDATE, tenantId: TENANT,
      status: 'hired', candidateName: 'សុខា Dara', jobTitle: 'Software engineer',
    },
    principal: { id: ACTOR, tenantId: TENANT, role: 'employer', verified: true },
    candidateConsent: {
      reference: CONSENT, confirmedAt: '2026-12-15T08:00:00.000Z',
      applicationId: APPLICATION, candidateId: CANDIDATE, tenantId: TENANT, granted: true,
    },
    approvedByHuman: true, id: ID, ...clock,
  };
}
function hire() { return buildHireHandoff(hireInputs()); }
function rejects(fn, code) {
  assert.throws(fn, error => error instanceof HandoffError && (!code || error.code === code));
}

test('CV export explicitly targets a candidate draft and never includes account or hidden fields', () => {
  const profile = cvProfile();
  profile.role = 'administrator';
  profile.ownerId = OTHER;
  profile.accessToken = 'private-token';
  profile.internal = { medical: 'private' };
  profile.experiences[0].salary = 'private-salary';
  profile.education[0].certificate = 'private-certificate';
  profile.toJSON = () => { throw Error('Must not execute imported serialization'); };
  const result = buildCvHandoff({ profile, consentConfirmed: true, id: ID, ...clock });
  assert.equal(result.schema, CV_SCHEMA);
  assert.equal(result.version, HANDOFF_VERSION);
  assert.equal(result.source, 'PkaaCV');
  assert.equal(result.audience, 'PkaaJobs');
  assert.equal(result.purpose, 'candidate-profile-draft');
  assert.equal(Date.parse(result.expiresAt) - Date.parse(result.issuedAt), HANDOFF_TTL_MS);
  assert.deepEqual(Object.keys(result.profile), [...Object.keys(CV_PROFILE_LIMITS), 'experiences', 'education']);
  assert.deepEqual(Object.keys(result.profile.experiences[0]), Object.keys(CV_EXPERIENCE_LIMITS));
  assert.deepEqual(Object.keys(result.profile.education[0]), Object.keys(CV_EDUCATION_LIMITS));
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.deepEqual(parseHandoff(JSON.stringify(result), clock), result);
});

test('CV export rejects absent, false and truthy nonboolean consent', () => {
  for (const consentConfirmed of [undefined, false, 'true', 1, {}]) {
    rejects(() => buildCvHandoff({ profile: cvProfile(), consentConfirmed, id: ID, ...clock }), 'CONSENT_REQUIRED');
  }
});

test('CV builder fills optional blank fields but requires a nonempty name', () => {
  const result = buildCvHandoff({ profile: { fullName: 'Dara' }, consentConfirmed: true, id: ID, ...clock });
  assert.equal(result.profile.summary, '');
  assert.deepEqual(result.profile.experiences, []);
  for (const profile of [{}, { fullName: '' }, { fullName: '  \n ' }, { fullName: 20 }]) {
    rejects(() => buildCvHandoff({ profile, consentConfirmed: true, id: ID, ...clock }));
  }
});

test('CV validation returns a detached copy without modifying its input', () => {
  const input = cv();
  const original = structuredClone(input);
  const result = validateCvHandoff(input, clock);
  assert.deepEqual(input, original);
  assert.notEqual(result, input);
  assert.notEqual(result.profile, input.profile);
  assert.notEqual(result.profile.experiences[0], input.profile.experiences[0]);
  result.profile.experiences[0].title = 'Changed locally';
  result.consent.confirmedAt = 'changed';
  assert.deepEqual(input, original);
});

test('CV validation rejects altered contract version, source, audience, purpose and ID', () => {
  for (const [key, value] of [
    ['schema', HIRE_SCHEMA], ['version', '1'], ['version', 2], ['source', 'PkaaHR'],
    ['audience', 'PkaaHR'], ['purpose', 'submit-application'], ['id', 'not-a-uuid'],
    ['id', '11111111-1111-4111-8111-11111111111A'],
  ]) {
    const input = cv(); input[key] = value;
    rejects(() => validateCvHandoff(input, clock));
  }
});

test('received CV envelope rejects unknown fields at every object boundary', () => {
  const changes = [
    value => { value.accessToken = 'no'; },
    value => { value.profile.email = 'not-account-identity@example.invalid'; },
    value => { value.profile.role = 'employer'; },
    value => { value.consent.actorId = ACTOR; },
    value => { value.profile.experiences[0].salary = 500; },
    value => { value.profile.education[0].secret = true; },
  ];
  for (const change of changes) {
    const input = cv(); change(input);
    rejects(() => validateCvHandoff(input, clock), 'UNKNOWN_FIELD');
  }
});

test('received CV envelope requires every declared field rather than silently filling them', () => {
  for (const remove of [
    value => { delete value.id; },
    value => { delete value.consent.confirmedAt; },
    value => { delete value.profile.phone; },
    value => { delete value.profile.education; },
    value => { delete value.profile.experiences[0].company; },
  ]) {
    const input = cv(); remove(input);
    rejects(() => validateCvHandoff(input, clock), 'MISSING_FIELD');
  }
});

test('text limits use UTF-16 units consistently with existing form maxlength values', () => {
  for (const [key, limit] of Object.entries(CV_PROFILE_LIMITS)) {
    const input = cv(); input.profile[key] = 'ក'.repeat(limit);
    assert.equal(validateCvHandoff(input, clock).profile[key].length, limit);
    input.profile[key] += 'ក';
    rejects(() => validateCvHandoff(input, clock), 'INVALID_TEXT');
  }
  const emoji = cv(); emoji.profile.fullName = '🌸'.repeat(50);
  assert.equal(validateCvHandoff(emoji, clock).profile.fullName.length, 100);
  emoji.profile.fullName += '🌸';
  rejects(() => validateCvHandoff(emoji, clock), 'INVALID_TEXT');
});

test('experience and education limits reject oversized values without truncation', () => {
  for (const [listName, limits] of [['experiences', CV_EXPERIENCE_LIMITS], ['education', CV_EDUCATION_LIMITS]]) {
    for (const [key, limit] of Object.entries(limits)) {
      const input = cv(); input.profile[listName][0][key] = 'x'.repeat(limit);
      assert.equal(validateCvHandoff(input, clock).profile[listName][0][key].length, limit);
      input.profile[listName][0][key] += 'x';
      rejects(() => validateCvHandoff(input, clock), 'INVALID_TEXT');
    }
  }
});

test('list counts, item types, arrays with properties and sparse arrays are bounded', () => {
  for (const key of ['experiences', 'education']) {
    const input = cv(); const entry = input.profile[key][0];
    input.profile[key] = Array.from({ length: MAX_CV_ITEMS }, () => ({ ...entry }));
    assert.equal(validateCvHandoff(input, clock).profile[key].length, MAX_CV_ITEMS);
    input.profile[key].push({ ...entry });
    rejects(() => validateCvHandoff(input, clock), 'INVALID_LIST');
    input.profile[key] = [null];
    rejects(() => validateCvHandoff(input, clock), 'INVALID_OBJECT');
    input.profile[key] = new Array(1);
    rejects(() => validateCvHandoff(input, clock), 'INVALID_LIST');
    input.profile[key] = [{ ...entry }]; input.profile[key].private = 'no';
    rejects(() => validateCvHandoff(input, clock), 'INVALID_LIST');
    input.profile[key] = {};
    rejects(() => validateCvHandoff(input, clock), 'INVALID_LIST');
  }
});

test('prototype keys and nondata properties cannot execute or affect validation', () => {
  const text = JSON.stringify(cv()).replace('"profile":{', '"profile":{"__proto__":{"polluted":true},');
  rejects(() => parseHandoff(text, clock), 'UNKNOWN_FIELD');
  assert.equal({}.polluted, undefined);
  const constructor = cv(); Object.defineProperty(constructor.profile, 'constructor', { value: {}, enumerable: true });
  rejects(() => validateCvHandoff(constructor, clock), 'UNKNOWN_FIELD');
  const custom = cv(); Object.setPrototypeOf(custom.profile, { ownerId: ACTOR });
  rejects(() => validateCvHandoff(custom, clock), 'INVALID_OBJECT');
  const getter = cv(); let reads = 0;
  Object.defineProperty(getter.profile, 'summary', { get() { reads++; return 'unexpected'; }, enumerable: true });
  rejects(() => validateCvHandoff(getter, clock), 'INVALID_OBJECT');
  assert.equal(reads, 0);
  const symbol = cv(); symbol.profile[Symbol('secret')] = 'no';
  rejects(() => validateCvHandoff(symbol, clock), 'UNKNOWN_FIELD');
  const hidden = cv(); Object.defineProperty(hidden.profile, 'secret', { value: 'no' });
  rejects(() => validateCvHandoff(hidden, clock), 'INVALID_OBJECT');
  const arrayGetter = cv(); let arrayReads = 0;
  Object.defineProperty(arrayGetter.profile.education, 0, { get() { arrayReads++; return {}; }, enumerable: true });
  rejects(() => validateCvHandoff(arrayGetter, clock), 'INVALID_LIST');
  assert.equal(arrayReads, 0);
  const arrayProto = cv(); Object.setPrototypeOf(arrayProto.profile.education, { 0: {} });
  rejects(() => validateCvHandoff(arrayProto, clock), 'INVALID_LIST');
});

test('expiry boundaries reject stale and overlong envelopes while allowing short validity', () => {
  const expiresNow = cv(); expiresNow.issuedAt = '2026-12-15T08:00:00.000Z';
  expiresNow.consent.confirmedAt = expiresNow.issuedAt; expiresNow.expiresAt = NOW;
  rejects(() => validateCvHandoff(expiresNow, clock), 'EXPIRED_HANDOFF');
  const tooLong = cv(); tooLong.expiresAt = new Date(Date.parse(NOW) + HANDOFF_TTL_MS + 1).toISOString();
  rejects(() => validateCvHandoff(tooLong, clock), 'INVALID_EXPIRY');
  const inverted = cv(); inverted.expiresAt = inverted.issuedAt;
  rejects(() => validateCvHandoff(inverted, clock), 'INVALID_EXPIRY');
  const short = cv(); short.expiresAt = new Date(Date.parse(NOW) + 1).toISOString();
  assert.deepEqual(validateCvHandoff(short, clock), short);
});

test('clock skew is bounded and timestamps must be canonical UTC', () => {
  const future = cv();
  future.issuedAt = new Date(Date.parse(NOW) + MAX_CLOCK_SKEW_MS).toISOString();
  future.consent.confirmedAt = future.issuedAt;
  assert.equal(validateCvHandoff(future, clock).issuedAt, future.issuedAt);
  future.issuedAt = new Date(Date.parse(NOW) + MAX_CLOCK_SKEW_MS + 1).toISOString();
  future.consent.confirmedAt = future.issuedAt;
  rejects(() => validateCvHandoff(future, clock), 'FUTURE_HANDOFF');
  for (const issuedAt of ['2026-12-15T09:00:00Z', '2026-12-15T16:00:00+07:00', 'invalid', 0]) {
    const input = cv(); input.issuedAt = issuedAt;
    rejects(() => validateCvHandoff(input, clock), 'INVALID_TIME');
  }
  for (const now of [NaN, Infinity, new Date('invalid'), {}, null, 1.5]) {
    rejects(() => validateCvHandoff(cv(), { now }), 'INVALID_TIME');
  }
  assert.deepEqual(validateCvHandoff(cv(), { now: NOW }), cv());
  assert.deepEqual(validateCvHandoff(cv(), { now: Date.parse(NOW) }), cv());
});

test('consent cannot be false, missing or dated after the handoff', () => {
  const future = cv(); future.consent.confirmedAt = '2026-12-15T09:00:00.001Z';
  rejects(() => validateCvHandoff(future, clock), 'INVALID_TIME');
  const denied = cv(); denied.consent.confirmed = false;
  rejects(() => validateCvHandoff(denied, clock), 'CONSENT_REQUIRED');
});

test('wire limit measures UTF-8 bytes and also applies to direct object validation', () => {
  const input = cv();
  for (const [key, limit] of Object.entries(CV_PROFILE_LIMITS)) input.profile[key] = 'ក'.repeat(limit);
  input.profile.experiences = Array.from({ length: MAX_CV_ITEMS }, () => Object.fromEntries(
    Object.entries(CV_EXPERIENCE_LIMITS).map(([key, limit]) => [key, 'ក'.repeat(limit)])));
  input.profile.education = Array.from({ length: MAX_CV_ITEMS }, () => Object.fromEntries(
    Object.entries(CV_EDUCATION_LIMITS).map(([key, limit]) => [key, 'ក'.repeat(limit)])));
  const text = JSON.stringify(input);
  assert.ok(text.length < MAX_HANDOFF_BYTES);
  assert.ok(Buffer.byteLength(text, 'utf8') > MAX_HANDOFF_BYTES);
  rejects(() => validateCvHandoff(input, clock), 'TOO_LARGE');
  rejects(() => parseHandoff(text, clock), 'TOO_LARGE');
  rejects(() => parseHandoff(JSON.stringify(cv()) + ' '.repeat(MAX_HANDOFF_BYTES), clock), 'TOO_LARGE');
});

test('wire input exactly at the byte limit remains valid while one additional byte is rejected', () => {
  const envelope = cv();
  const encoded = JSON.stringify(envelope);
  const atLimit = encoded + ' '.repeat(MAX_HANDOFF_BYTES - Buffer.byteLength(encoded, 'utf8'));
  assert.equal(Buffer.byteLength(atLimit, 'utf8'), MAX_HANDOFF_BYTES);
  assert.deepEqual(parseHandoff(atLimit, clock), envelope);
  rejects(() => parseHandoff(atLimit + ' ', clock), 'TOO_LARGE');
});

test('parsing rejects invalid JSON, primitives, unknown schemas and raw legacy backup', () => {
  for (const value of [null, {}, 0, Buffer.from('{}')]) rejects(() => parseHandoff(value, clock), 'INVALID_JSON');
  rejects(() => parseHandoff('{', clock), 'INVALID_JSON');
  for (const text of ['null', 'false', '1', '[]', '"text"']) rejects(() => parseHandoff(text, clock), 'INVALID_OBJECT');
  rejects(() => parseHandoff('{"schema":"unknown"}', clock), 'WRONG_CONTRACT');
  rejects(() => parseHandoff(JSON.stringify({ version: 2, data: cvProfile() }), clock), 'WRONG_CONTRACT');
});

test('a reviewed hire produces minimal HR intake data without employment decisions or sensitive payload', () => {
  const args = hireInputs();
  args.application.salary = 500;
  args.application.medical = 'private';
  args.application.cvFile = 'private';
  args.principal.accessToken = 'private';
  const result = buildHireHandoff(args);
  assert.equal(result.schema, HIRE_SCHEMA);
  assert.equal(result.source, 'PkaaJobs');
  assert.equal(result.audience, 'PkaaHR');
  assert.equal(result.purpose, 'employee-intake-review');
  assert.equal(result.tenantId, TENANT);
  assert.equal(result.applicationId, APPLICATION);
  assert.equal(result.candidateId, CANDIDATE);
  assert.equal(result.approval.reviewedBy, ACTOR);
  assert.equal(result.consent.reference, CONSENT);
  assert.deepEqual(result.candidate, { fullName: 'សុខា Dara' });
  assert.deepEqual(result.job, { title: 'Software engineer' });
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.deepEqual(parseHandoff(JSON.stringify(result), clock), result);
});

test('hire builder requires a verified employer principal and explicit human approval', () => {
  for (const value of [false, undefined, 'true', 1]) {
    const args = hireInputs(); args.approvedByHuman = value;
    rejects(() => buildHireHandoff(args), 'HUMAN_REVIEW_REQUIRED');
  }
  for (const [key, value] of [['verified', false], ['verified', 'true'], ['role', 'candidate'], ['role', 'admin']]) {
    const args = hireInputs(); args.principal[key] = value;
    rejects(() => buildHireHandoff(args), 'AUTHORIZATION_REQUIRED');
  }
  const invalid = hireInputs(); invalid.principal.id = 'asserted-actor';
  rejects(() => buildHireHandoff(invalid), 'INVALID_ID');
});

test('hire builder never changes another recruitment stage into a hire', () => {
  for (const status of ['submitted', 'shortlisted', 'interview', 'rejected', 'withdrawn', 'Hired', null]) {
    const args = hireInputs(); args.application.status = status;
    rejects(() => buildHireHandoff(args), 'HIRE_REQUIRED');
    assert.equal(args.application.status, status);
  }
});

test('hire builder binds employer and consent to exact tenant, application and candidate', () => {
  const crossTenant = hireInputs(); crossTenant.principal.tenantId = OTHER;
  rejects(() => buildHireHandoff(crossTenant), 'TENANT_MISMATCH');
  for (const key of ['tenantId', 'applicationId', 'candidateId']) {
    const args = hireInputs(); args.candidateConsent[key] = OTHER;
    rejects(() => buildHireHandoff(args), 'CONSENT_MISMATCH');
  }
  for (const granted of [false, 'true', 1, null]) {
    const args = hireInputs(); args.candidateConsent.granted = granted;
    rejects(() => buildHireHandoff(args), 'CONSENT_REQUIRED');
  }
  const absent = hireInputs(); absent.candidateConsent = null;
  rejects(() => buildHireHandoff(absent), 'INVALID_OBJECT');
  const reference = hireInputs(); reference.candidateConsent.reference = '';
  rejects(() => buildHireHandoff(reference), 'INVALID_ID');
  const future = hireInputs(); future.candidateConsent.confirmedAt = '2026-12-15T09:00:00.001Z';
  rejects(() => buildHireHandoff(future), 'INVALID_TIME');
});

test('hire validator rejects additional fields, altered destination, malformed IDs and future approval', () => {
  for (const mutate of [
    value => { value.employeeId = OTHER; },
    value => { value.candidate.email = 'private@example.invalid'; },
    value => { value.job.salary = 500; },
    value => { value.approval.automatic = true; },
    value => { value.consent.token = 'private'; },
  ]) {
    const input = hire(); mutate(input);
    rejects(() => validateHireHandoff(input, clock), 'UNKNOWN_FIELD');
  }
  const destination = hire(); destination.audience = 'PkaaJobs';
  rejects(() => validateHireHandoff(destination, clock), 'WRONG_CONTRACT');
  for (const key of ['tenantId', 'applicationId', 'jobId', 'candidateId']) {
    const input = hire(); input[key] = '';
    rejects(() => validateHireHandoff(input, clock), 'INVALID_ID');
  }
  const future = hire(); future.approval.reviewedAt = '2026-12-15T09:00:00.001Z';
  rejects(() => validateHireHandoff(future, clock), 'INVALID_TIME');
});

test('hire names and titles are bounded and returned records are detached', () => {
  const input = hire(); input.candidate.fullName = 'ក'.repeat(120); input.job.title = 'x'.repeat(160);
  const result = validateHireHandoff(input, clock);
  assert.equal(result.candidate.fullName.length, 120);
  assert.equal(result.job.title.length, 160);
  result.approval.reviewedBy = OTHER;
  result.candidate.fullName = 'Different';
  assert.equal(input.approval.reviewedBy, ACTOR);
  assert.equal(input.candidate.fullName.length, 120);
  input.job.title += 'x';
  rejects(() => validateHireHandoff(input, clock), 'INVALID_TEXT');
  input.job.title = ''; rejects(() => validateHireHandoff(input, clock), 'INVALID_TEXT');
});

test('display text remains literal data; validation never interprets embedded markup as code', () => {
  const input = cv(); input.profile.summary = '<img src=x onerror=alert(1)> & plain text';
  const result = parseHandoff(JSON.stringify(input), clock);
  assert.equal(result.profile.summary, input.profile.summary);
  // Receiving UIs must use textContent/form values, never innerHTML for these strings.
});

test('JSON parsing rejects duplicate keys at every object depth, including escaped-equivalent keys', () => {
  const topLevel = JSON.stringify(cv()).replace(
    '"schema":"pkaateam.cv-handoff"',
    '"schema":"pkaateam.cv-handoff","schema":"pkaateam.hire-handoff"',
  );
  rejects(() => parseHandoff(topLevel, clock), 'DUPLICATE_FIELD');

  const escapedEquivalent = JSON.stringify(cv()).replace(
    '"fullName":"សុខា Dara"',
    '"fullName":"សុខា Dara","\\u0066ullName":"Changed identity"',
  );
  rejects(() => parseHandoff(escapedEquivalent, clock), 'DUPLICATE_FIELD');

  const nested = JSON.stringify(cv()).replace(
    '"title":"Engineer"',
    '"title":"Engineer","title":"Different title"',
  );
  rejects(() => parseHandoff(nested, clock), 'DUPLICATE_FIELD');
});

test('duplicate-key scanning bounds nesting depth before recursive stack exhaustion', () => {
  const deeplyNested = '{"schema":"unknown","nested":' + '['.repeat(70) + '0' + ']'.repeat(70) + '}';
  rejects(() => parseHandoff(deeplyNested, clock), 'INVALID_JSON');
});

test('duplicate-key scanning accepts escaped strings, nested arrays and ordinary whitespace', () => {
  const input = cv();
  input.profile.summary = 'Quoted "text", braces { } and brackets [ ] with a backslash \\ and escaped newline';
  const text = JSON.stringify(input).replaceAll(',', ', ' + String.fromCharCode(10) + '  ');
  assert.deepEqual(parseHandoff(text, clock), input);
});
