/**
 * PKAATEAM handoff contract v1. No network, storage, credentials or dependencies.
 *
 * These are unsigned, user-editable data envelopes. Validation establishes shape,
 * bounded size and declared freshness ONLY. `source`, IDs, consent and approval
 * are statements, not proof of authentication, authorization or consent. A
 * receiving product must independently verify its current actor and permissions,
 * reconfirm the intended operation, and resolve trusted records before writing.
 * Never create an employee or submit an application from this module alone.
 */

export const HANDOFF_VERSION = 1;
export const CV_SCHEMA = 'pkaateam.cv-handoff';
export const HIRE_SCHEMA = 'pkaateam.hire-handoff';
export const MAX_HANDOFF_BYTES = 128 * 1024;
export const HANDOFF_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
export const MAX_CV_ITEMS = 20;
export const CV_PROFILE_LIMITS = Object.freeze({
  fullName: 100, headline: 120, phone: 40, location: 120,
  summary: 1200, skills: 1000,
});
export const CV_EXPERIENCE_LIMITS = Object.freeze({
  title: 120, company: 120, period: 80, details: 1600,
});
export const CV_EDUCATION_LIMITS = Object.freeze({
  qualification: 140, institution: 140, year: 30,
});
export const HIRE_NAME_LIMIT = 120;
export const HIRE_JOB_TITLE_LIMIT = 160;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CV_FIELDS = [...Object.keys(CV_PROFILE_LIMITS), 'experiences', 'education'];
const COMMON_FIELDS = ['schema', 'version', 'id', 'issuedAt', 'expiresAt', 'source', 'audience', 'purpose'];
const CV_FIELDS_ALL = [...COMMON_FIELDS, 'consent', 'profile'];
const HIRE_FIELDS_ALL = [...COMMON_FIELDS, 'tenantId', 'applicationId', 'jobId', 'candidateId', 'approval', 'consent', 'candidate', 'job'];
const encoder = new TextEncoder();

export class HandoffError extends TypeError {
  constructor(code, message) {
    super(message);
    this.name = 'HandoffError';
    this.code = code;
  }
}

function fail(code, message) { throw new HandoffError(code, message); }

function record(value, fields, path, { allowExtra = false, required = fields } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('INVALID_OBJECT', `${path} must be an ordinary data object.`);
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    fail('INVALID_OBJECT', `${path} must not have a custom prototype.`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || ['__proto__', 'prototype', 'constructor'].includes(key)) {
      fail('UNKNOWN_FIELD', `${path} contains a prohibited field.`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) {
      fail('INVALID_OBJECT', `${path} must contain only enumerable data fields.`);
    }
    if (!allowExtra && !fields.includes(key)) {
      fail('UNKNOWN_FIELD', `${path} contains an unsupported field.`);
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) fail('MISSING_FIELD', `${path}.${key} is required.`);
  }
  return value;
}

function string(value, limit, path, { nonempty = false } = {}) {
  if (typeof value !== 'string' || value.length > limit || (nonempty && !value.trim())) {
    fail('INVALID_TEXT', `${path} must be text within its permitted length.`);
  }
  return value;
}

function uuid(value, path) {
  if (typeof value !== 'string' || !UUID.test(value)) {
    fail('INVALID_ID', `${path} must be a canonical lowercase UUID.`);
  }
  return value;
}

function timestamp(value, path) {
  if (typeof value !== 'string') fail('INVALID_TIME', `${path} must be a canonical UTC timestamp.`);
  const result = Date.parse(value);
  if (!Number.isFinite(result) || new Date(result).toISOString() !== value) {
    fail('INVALID_TIME', `${path} must be a canonical UTC timestamp.`);
  }
  return result;
}

function clock(now = new Date()) {
  const value = now instanceof Date ? Date.prototype.getTime.call(now)
    : typeof now === 'string' ? timestamp(now, 'now') : now;
  if (!Number.isSafeInteger(value) || !Number.isFinite(new Date(value).getTime())) {
    fail('INVALID_TIME', 'now must be a valid Date, canonical UTC timestamp or integer epoch milliseconds.');
  }
  return value;
}

function identifier(id) {
  if (id !== undefined) return uuid(id, 'id');
  if (typeof globalThis.crypto?.randomUUID !== 'function') {
    fail('ID_REQUIRED', 'Provide a UUID when cryptographic UUID generation is unavailable.');
  }
  return globalThis.crypto.randomUUID();
}

function bounded(value) {
  if (encoder.encode(JSON.stringify(value)).byteLength > MAX_HANDOFF_BYTES) {
    fail('TOO_LARGE', `Handoff exceeds the ${MAX_HANDOFF_BYTES}-byte limit.`);
  }
  return value;
}

function list(value, path, map) {
  if (!Array.isArray(value) || value.length > MAX_CV_ITEMS) {
    fail('INVALID_LIST', `${path} must be an array of at most ${MAX_CV_ITEMS} entries.`);
  }
  if (![Array.prototype, null].includes(Object.getPrototypeOf(value))) {
    fail('INVALID_LIST', `${path} must not have a custom prototype.`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (key === 'length') continue;
    if (typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length) {
      fail('INVALID_LIST', `${path} must not contain additional properties.`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) {
      fail('INVALID_LIST', `${path} must contain ordinary array entries.`);
    }
  }
  const result = [];
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) fail('INVALID_LIST', `${path} must not contain missing entries.`);
    result.push(map(value[i], `${path}[${i}]`));
  }
  return result;
}

function textRecord(value, limits, path, { allowExtra = false, fillOptional = false, nonempty = [] } = {}) {
  const keys = Object.keys(limits);
  record(value, keys, path, { allowExtra, required: fillOptional ? nonempty : keys });
  const result = {};
  for (const [key, max] of Object.entries(limits)) {
    const item = Object.hasOwn(value, key) ? value[key] : '';
    result[key] = string(item, max, `${path}.${key}`, { nonempty: nonempty.includes(key) });
  }
  return result;
}

function profile(value, { builder = false } = {}) {
  record(value, CV_FIELDS, 'profile', { allowExtra: builder, required: builder ? ['fullName'] : CV_FIELDS });
  const result = textRecord(value, CV_PROFILE_LIMITS, 'profile', {
    allowExtra: true, fillOptional: builder, nonempty: ['fullName'],
  });
  result.experiences = list(Object.hasOwn(value, 'experiences') ? value.experiences : [], 'profile.experiences',
    (item, path) => textRecord(item, CV_EXPERIENCE_LIMITS, path, { allowExtra: builder, fillOptional: builder }));
  result.education = list(Object.hasOwn(value, 'education') ? value.education : [], 'profile.education',
    (item, path) => textRecord(item, CV_EDUCATION_LIMITS, path, { allowExtra: builder, fillOptional: builder }));
  return result;
}

function common(value, schema, now) {
  const type = schema === CV_SCHEMA
    ? { source: 'PkaaCV', audience: 'PkaaJobs', purpose: 'candidate-profile-draft' }
    : { source: 'PkaaJobs', audience: 'PkaaHR', purpose: 'employee-intake-review' };
  if (value.schema !== schema || value.version !== HANDOFF_VERSION ||
      value.source !== type.source || value.audience !== type.audience || value.purpose !== type.purpose) {
    fail('WRONG_CONTRACT', 'Handoff schema, version, source, audience or purpose is unsupported.');
  }
  const issued = timestamp(value.issuedAt, 'issuedAt');
  const expires = timestamp(value.expiresAt, 'expiresAt');
  if (issued > now + MAX_CLOCK_SKEW_MS) fail('FUTURE_HANDOFF', 'Handoff was issued too far in the future.');
  if (expires <= issued || expires > issued + HANDOFF_TTL_MS) {
    fail('INVALID_EXPIRY', 'Handoff expiry must be after issue and no more than 24 hours later.');
  }
  if (expires <= now) fail('EXPIRED_HANDOFF', 'Handoff has expired. Create and review a new export.');
  return {
    schema, version: HANDOFF_VERSION, id: uuid(value.id, 'id'),
    issuedAt: value.issuedAt, expiresAt: value.expiresAt, ...type,
  };
}

function notAfterIssue(value, issuedAt, path) {
  if (timestamp(value, path) > timestamp(issuedAt, 'issuedAt')) {
    fail('INVALID_TIME', `${path} cannot be later than the handoff issue time.`);
  }
  return value;
}

/** Validate an unsigned CV export and return a fresh, whitelisted data copy. */
export function validateCvHandoff(value, { now = new Date() } = {}) {
  record(value, CV_FIELDS_ALL, 'handoff');
  const output = common(value, CV_SCHEMA, clock(now));
  record(value.consent, ['confirmed', 'confirmedAt'], 'consent');
  if (value.consent.confirmed !== true) fail('CONSENT_REQUIRED', 'Explicit export consent is required.');
  output.consent = {
    confirmed: true,
    confirmedAt: notAfterIssue(value.consent.confirmedAt, output.issuedAt, 'consent.confirmedAt'),
  };
  output.profile = profile(value.profile);
  return bounded(output);
}

/**
 * Build a local, user-approved export. Email and all unsupported profile fields
 * are deliberately omitted. This is not a shared-account or login credential.
 */
export function buildCvHandoff({ profile: input, consentConfirmed, now = new Date(), id } = {}) {
  if (consentConfirmed !== true) fail('CONSENT_REQUIRED', 'Confirm export to PkaaJobs before creating a handoff.');
  const time = clock(now);
  const issuedAt = new Date(time).toISOString();
  return validateCvHandoff({
    schema: CV_SCHEMA, version: HANDOFF_VERSION, id: identifier(id),
    issuedAt, expiresAt: new Date(time + HANDOFF_TTL_MS).toISOString(),
    source: 'PkaaCV', audience: 'PkaaJobs', purpose: 'candidate-profile-draft',
    consent: { confirmed: true, confirmedAt: issuedAt },
    profile: profile(input, { builder: true }),
  }, { now: time });
}

/** Validate unsigned intake data. Authenticity and tenant authorization are external obligations. */
export function validateHireHandoff(value, { now = new Date() } = {}) {
  record(value, HIRE_FIELDS_ALL, 'handoff');
  const output = common(value, HIRE_SCHEMA, clock(now));
  for (const key of ['tenantId', 'applicationId', 'jobId', 'candidateId']) output[key] = uuid(value[key], key);
  record(value.approval, ['reviewedBy', 'reviewedAt'], 'approval');
  output.approval = {
    reviewedBy: uuid(value.approval.reviewedBy, 'approval.reviewedBy'),
    reviewedAt: notAfterIssue(value.approval.reviewedAt, output.issuedAt, 'approval.reviewedAt'),
  };
  record(value.consent, ['reference', 'confirmedAt'], 'consent');
  output.consent = {
    reference: uuid(value.consent.reference, 'consent.reference'),
    confirmedAt: notAfterIssue(value.consent.confirmedAt, output.issuedAt, 'consent.confirmedAt'),
  };
  output.candidate = textRecord(value.candidate, { fullName: HIRE_NAME_LIMIT }, 'candidate', { nonempty: ['fullName'] });
  output.job = textRecord(value.job, { title: HIRE_JOB_TITLE_LIMIT }, 'job', { nonempty: ['title'] });
  return bounded(output);
}

/**
 * Called by a trusted application adapter AFTER authentication, current tenant
 * authorization, human review, and consent/revocation checks. The boolean and
 * principal supplied here are not substitutes for those checks.
 */
export function buildHireHandoff({ application, principal, candidateConsent, approvedByHuman, now = new Date(), id } = {}) {
  if (approvedByHuman !== true) fail('HUMAN_REVIEW_REQUIRED', 'A person must review and approve the exact hiring handoff.');
  record(principal, ['id', 'tenantId', 'role', 'verified'], 'principal', { allowExtra: true });
  if (principal.verified !== true || principal.role !== 'employer') {
    fail('AUTHORIZATION_REQUIRED', 'A verified employer principal is required.');
  }
  uuid(principal.id, 'principal.id');
  uuid(principal.tenantId, 'principal.tenantId');
  record(application, ['id', 'jobId', 'candidateId', 'tenantId', 'status', 'candidateName', 'jobTitle'], 'application', { allowExtra: true });
  if (application.status !== 'hired') fail('HIRE_REQUIRED', 'Only an already recorded hire can be prepared for HR review.');
  for (const key of ['id', 'jobId', 'candidateId', 'tenantId']) uuid(application[key], `application.${key}`);
  if (application.tenantId !== principal.tenantId) fail('TENANT_MISMATCH', 'The employer and application must belong to the same tenant.');
  record(candidateConsent, ['reference', 'confirmedAt', 'applicationId', 'candidateId', 'tenantId', 'granted'], 'candidateConsent', { allowExtra: true });
  if (candidateConsent.granted !== true) fail('CONSENT_REQUIRED', 'Current candidate consent is required.');
  if (candidateConsent.applicationId !== application.id || candidateConsent.candidateId !== application.candidateId ||
      candidateConsent.tenantId !== application.tenantId) {
    fail('CONSENT_MISMATCH', 'Candidate consent must match this tenant, application and candidate.');
  }
  const time = clock(now);
  const issuedAt = new Date(time).toISOString();
  return validateHireHandoff({
    schema: HIRE_SCHEMA, version: HANDOFF_VERSION, id: identifier(id),
    issuedAt, expiresAt: new Date(time + HANDOFF_TTL_MS).toISOString(),
    source: 'PkaaJobs', audience: 'PkaaHR', purpose: 'employee-intake-review',
    tenantId: application.tenantId, applicationId: application.id,
    jobId: application.jobId, candidateId: application.candidateId,
    approval: { reviewedBy: principal.id, reviewedAt: issuedAt },
    consent: { reference: candidateConsent.reference, confirmedAt: candidateConsent.confirmedAt },
    candidate: { fullName: application.candidateName }, job: { title: application.jobTitle },
  }, { now: time });
}

/**
 * Reject duplicate object keys in the original JSON text before accepting the
 * parsed object. JSON.parse otherwise silently keeps the last occurrence.
 * Keys are compared after JSON string escape decoding.
 */
function rejectDuplicateJsonKeys(source) {
  let index = 0;
  const whitespace = () => {
    while (index < source.length && /[\t\n\r ]/.test(source[index])) index++;
  };
  const stringToken = () => {
    const start = index++;
    while (index < source.length) {
      const character = source[index++];
      if (character === '"') return JSON.parse(source.slice(start, index));
      if (character === '\\') {
        if (index < source.length) {
          const escaped = source[index++];
          if (escaped === 'u') index += 4;
        }
      }
    }
    return '';
  };
  const value = (depth = 0) => {
    if (depth > 64) fail('INVALID_JSON', 'JSON nesting exceeds the supported limit.');
    whitespace();
    const character = source[index];
    if (character === '{') {
      index++;
      whitespace();
      const keys = new Set();
      if (source[index] === '}') { index++; return; }
      while (index < source.length) {
        whitespace();
        if (source[index] !== '"') return;
        const key = stringToken();
        if (keys.has(key)) fail('DUPLICATE_FIELD', 'JSON contains a duplicate object field.');
        keys.add(key);
        whitespace();
        if (source[index++] !== ':') return;
        value(depth + 1);
        whitespace();
        if (source[index] === '}') { index++; return; }
        if (source[index++] !== ',') return;
      }
      return;
    }
    if (character === '[') {
      index++;
      whitespace();
      if (source[index] === ']') { index++; return; }
      while (index < source.length) {
        value(depth + 1);
        whitespace();
        if (source[index] === ']') { index++; return; }
        if (source[index++] !== ',') return;
      }
      return;
    }
    if (character === '"') { stringToken(); return; }
    while (index < source.length && !/[\s,}\]]/.test(source[index])) index++;
  };
  value();
}

/** Parse bounded UTF-8 JSON; no fallback to legacy or unknown schemas. */
export function parseHandoff(text, options = {}) {
  if (typeof text !== 'string') fail('INVALID_JSON', 'Handoff input must be JSON text.');
  if (text.length > MAX_HANDOFF_BYTES || encoder.encode(text).byteLength > MAX_HANDOFF_BYTES) {
    fail('TOO_LARGE', `Handoff exceeds the ${MAX_HANDOFF_BYTES}-byte limit.`);
  }
  let value;
  try { value = JSON.parse(text); } catch { fail('INVALID_JSON', 'Handoff is not valid JSON.'); }
  rejectDuplicateJsonKeys(text);
  // Inspect the parsed value without reading properties from an unknown prototype.
  record(value, [], 'handoff', { allowExtra: true, required: [] });
  if (value.schema === CV_SCHEMA) return validateCvHandoff(value, options);
  if (value.schema === HIRE_SCHEMA) return validateHireHandoff(value, options);
  fail('WRONG_CONTRACT', 'Handoff schema is unsupported.');
}
