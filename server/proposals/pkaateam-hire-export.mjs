import {
  buildHireHandoff, validateHireHandoff, MAX_HANDOFF_BYTES,
  HIRE_NAME_LIMIT, HIRE_JOB_TITLE_LIMIT,
} from '../../integrations/pkaateam/handoff-v1.mjs';

/**
 * Unmounted server proposal. Disabled unless explicitly enabled and all trusted
 * callbacks are supplied. No candidate-consent store or hosted route is provided
 * by this module, and enabling it does not authorize production deployment.
 *
 * authorize(request) must authenticate a current employer and verify current
 * membership/permission for its tenant. readApplication must query trusted data
 * scoped to that principal. readCandidateConsent must resolve current, revocable
 * consent from an authoritative store. Browser fields and the unsigned output
 * envelope are never proof of role, tenancy, hiring status or candidate consent.
 * Authorization and consent are resolved again after the initial asynchronous
 * reads; the second consent snapshot is checked against a fresh clock reading.
 *
 * The result is a user-reviewed JSON download only: no database writes, employee
 * creation, network delivery to PkaaHR, credentials, or CORS are implemented.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const JSON_TYPE = /^application\/json(?:\s*;\s*charset=utf-8)?$/i;
const RESPONSE_HEADERS = Object.freeze({
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
});
const ERROR_MESSAGES = Object.freeze({
  400: 'Invalid export request.',
  401: 'Authentication required.',
  403: 'Export is not permitted.',
  404: 'Export source is unavailable.',
  405: 'Method is not permitted.',
  413: 'Export request is too large.',
  415: 'JSON content is required.',
  503: 'Export is unavailable.',
});

function response(status, value, headers = {}) {
  return new Response(JSON.stringify(value), { status, headers: { ...RESPONSE_HEADERS, ...headers } });
}
function denied(status) {
  return response(status, { error: ERROR_MESSAGES[status] }, status === 405 ? { allow: 'POST' } : {});
}
function plain(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function fields(value, required, optional = []) {
  if (!plain(value)) return null;
  const result = {};
  for (const key of [...required, ...optional]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) { if (required.includes(key)) return null; else continue; }
    if (!Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) return null;
    result[key] = descriptor.value;
  }
  return Object.freeze(result);
}
function text(value, limit) { return typeof value === 'string' && value.trim().length > 0 && value.length <= limit; }
function timestamp(value) {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : null;
}
function currentTime(value) {
  const time = value instanceof Date ? Date.prototype.getTime.call(value)
    : typeof value === 'string' ? timestamp(value) : value;
  if (!Number.isSafeInteger(time) || !Number.isFinite(new Date(time).getTime())) throw new Error('Invalid clock');
  return time;
}
function consentForApplication(value, application) {
  const consent = fields(value, ['reference', 'confirmedAt', 'applicationId', 'candidateId', 'tenantId', 'granted'], ['expiresAt', 'revokedAt']);
  if (!consent || consent.granted !== true || typeof consent.reference !== 'string' || !UUID.test(consent.reference) ||
      consent.applicationId !== application.id || consent.candidateId !== application.candidateId || consent.tenantId !== application.tenantId ||
      (consent.revokedAt !== undefined && consent.revokedAt !== null)) return null;
  return consent;
}
function currentConsentExpiry(consent, time) {
  const confirmed = timestamp(consent.confirmedAt);
  const hasExpiry = consent.expiresAt !== undefined && consent.expiresAt !== null;
  const expires = hasExpiry ? timestamp(consent.expiresAt) : null;
  if (confirmed === null || confirmed > time ||
      (hasExpiry && (expires === null || expires <= time || expires <= confirmed))) return undefined;
  return expires;
}
class BodyError extends Error {
  constructor(status) { super('Invalid request body'); this.status = status; }
}
async function boundedJson(request) {
  const declared = request.headers.get('content-length');
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) throw new BodyError(400);
    if (Number(declared) > MAX_HANDOFF_BYTES) throw new BodyError(413);
  }
  if (!request.body) throw new BodyError(400);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new BodyError(400);
      size += value.byteLength;
      if (size > MAX_HANDOFF_BYTES) {
        try { await reader.cancel(); } catch { /* Best-effort local stream cleanup. */ }
        throw new BodyError(413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new BodyError(400); }
}

export function createPkaaTeamHireExport({
  enabled = false, authorize, readApplication, readCandidateConsent,
  now = () => new Date(),
} = {}) {
  const configured = enabled === true && [authorize, readApplication, readCandidateConsent, now].every(callback => typeof callback === 'function');
  return async function exportHire(request) {
    if (!configured) return denied(503);
    if (!(request instanceof Request)) return denied(400);
    if (request.method !== 'POST') return denied(405);
    const url = new URL(request.url);
    if (!['http:', 'https:'].includes(url.protocol) || request.headers.get('origin') !== url.origin) return denied(403);
    if (!JSON_TYPE.test(request.headers.get('content-type') || '')) return denied(415);

    let body;
    try { body = await boundedJson(request); }
    catch (error) { return denied(error instanceof BodyError ? error.status : 400); }
    if (!plain(body) || Object.keys(body).length !== 2 ||
        !Object.hasOwn(body, 'applicationId') || !Object.hasOwn(body, 'approvedByHuman') ||
        typeof body.applicationId !== 'string' || !UUID.test(body.applicationId) || body.approvedByHuman !== true) return denied(400);

    try {
      const authenticated = await authorize(request);
      if (!authenticated) return denied(401);
      const principal = fields(authenticated, ['id', 'tenantId', 'role', 'verified']);
      if (!principal || principal.verified !== true || principal.role !== 'employer' ||
          !['id', 'tenantId'].every(key => typeof principal[key] === 'string' && UUID.test(principal[key]))) return denied(403);

      const record = await readApplication({ applicationId: body.applicationId, principal });
      if (!record) return denied(404);
      const application = fields(record, ['id', 'jobId', 'candidateId', 'tenantId', 'status', 'candidateName', 'jobTitle']);
      if (!application || !['id', 'jobId', 'candidateId', 'tenantId'].every(key => typeof application[key] === 'string' && UUID.test(application[key])) ||
          !text(application.candidateName, HIRE_NAME_LIMIT) || !text(application.jobTitle, HIRE_JOB_TITLE_LIMIT)) return denied(503);
      if (application.id !== body.applicationId || application.tenantId !== principal.tenantId || application.status !== 'hired') return denied(403);

      const initialConsent = consentForApplication(await readCandidateConsent({ application, principal }), application);
      if (!initialConsent || currentConsentExpiry(initialConsent, currentTime(now())) === undefined) return denied(403);

      // Source and consent reads can outlive the authorization that started them.
      const currentPrincipal = fields(await authorize(request), ['id', 'tenantId', 'role', 'verified']);
      if (!currentPrincipal || ['id', 'tenantId', 'role', 'verified'].some(key => currentPrincipal[key] !== principal[key])) return denied(403);
      const consent = consentForApplication(await readCandidateConsent({ application, principal: currentPrincipal }), application);
      if (!consent) return denied(403);
      const time = currentTime(now());
      const expires = currentConsentExpiry(consent, time);
      if (expires === undefined) return denied(403);

      const envelope = buildHireHandoff({ application, principal: currentPrincipal, candidateConsent: consent, approvedByHuman: true, now: time });
      // A transferable envelope must not outlive the consent that authorized it.
      if (expires !== null && expires < Date.parse(envelope.expiresAt)) envelope.expiresAt = new Date(expires).toISOString();
      return response(200, validateHireHandoff(envelope, { now: time }));
    } catch { return denied(503); }
  };
}
