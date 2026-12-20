import test from 'node:test';
import assert from 'node:assert/strict';
import { createPkaaTeamHireExport } from '../server/proposals/pkaateam-hire-export.mjs';
import { MAX_HANDOFF_BYTES, validateHireHandoff } from '../integrations/pkaateam/handoff-v1.mjs';

const NOW = '2026-12-15T09:00:00.000Z';
const URL = 'https://jobs.example.invalid/pkaateam/hire-export';
const ORIGIN = 'https://jobs.example.invalid';
const ids = Object.freeze({
  employer: '10000000-0000-4000-8000-000000000001',
  tenant: '20000000-0000-4000-8000-000000000001',
  foreign: '20000000-0000-4000-8000-000000000002',
  application: '30000000-0000-4000-8000-000000000001',
  job: '40000000-0000-4000-8000-000000000001',
  candidate: '50000000-0000-4000-8000-000000000001',
  consent: '60000000-0000-4000-8000-000000000001',
});
const principal = Object.freeze({ id: ids.employer, tenantId: ids.tenant, role: 'employer', verified: true });
const application = Object.freeze({
  id: ids.application, jobId: ids.job, candidateId: ids.candidate, tenantId: ids.tenant,
  status: 'hired', candidateName: 'Synthetic Candidate', jobTitle: 'Synthetic Engineer',
});
const consent = Object.freeze({
  reference: ids.consent, confirmedAt: '2026-12-15T08:00:00.000Z',
  applicationId: ids.application, candidateId: ids.candidate, tenantId: ids.tenant, granted: true,
});
const approvedBody = Object.freeze({ applicationId: ids.application, approvedByHuman: true });

function request(body = approvedBody, options = {}) {
  const method = options.method || 'POST';
  const headers = { origin: ORIGIN, 'content-type': 'application/json', ...options.headers };
  for (const key of Object.keys(headers)) if (headers[key] === null) delete headers[key];
  const init = { method, headers };
  if (!['GET', 'HEAD'].includes(method)) init.body = options.raw ?? JSON.stringify(body);
  if (init.body instanceof ReadableStream) init.duplex = 'half';
  return new Request(URL, init);
}
function setup(overrides = {}) {
  const calls = { authorize: 0, application: 0, consent: 0, clock: 0 };
  const handler = createPkaaTeamHireExport({
    enabled: true,
    authorize: async req => { calls.authorize++; assert.ok(req instanceof Request); return principal; },
    readApplication: async input => {
      calls.application++;
      assert.equal(input.applicationId, ids.application);
      assert.deepEqual(input.principal, principal);
      assert.equal(Object.isFrozen(input.principal), true);
      return application;
    },
    readCandidateConsent: async input => {
      calls.consent++;
      assert.deepEqual(input.application, application);
      assert.deepEqual(input.principal, principal);
      assert.equal(Object.isFrozen(input.application), true);
      return consent;
    },
    now: () => { calls.clock++; return new Date(NOW); },
    ...overrides,
  });
  return { handler, calls };
}
function headersArePrivate(response) {
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal([...response.headers.keys()].some(key => key.startsWith('access-control-')), false);
}

test('exports only a trusted recorded hire with current consent after explicit approval', async () => {
  const { handler, calls } = setup();
  const response = await handler(request());
  assert.equal(response.status, 200);
  headersArePrivate(response);
  const exported = await response.json();
  assert.deepEqual(validateHireHandoff(exported, { now: NOW }), exported);
  assert.equal(exported.tenantId, ids.tenant);
  assert.equal(exported.applicationId, ids.application);
  assert.equal(exported.approval.reviewedBy, ids.employer);
  assert.equal(exported.consent.reference, ids.consent);
  assert.deepEqual(exported.candidate, { fullName: application.candidateName });
  assert.equal(exported.expiresAt, '2026-12-16T09:00:00.000Z');
  assert.deepEqual(calls, { authorize: 2, application: 1, consent: 2, clock: 2 });
});

test('disabled or incompletely configured proposals stay unavailable without callbacks', async () => {
  assert.equal((await createPkaaTeamHireExport()(request())).status, 503);
  for (const config of [{ enabled: false }, { enabled: 'true' }, { authorize: undefined }, { readApplication: undefined }, { readCandidateConsent: undefined }, { now: null }]) {
    const { handler, calls } = setup(config);
    const result = await handler(request());
    assert.equal(result.status, 503);
    headersArePrivate(result);
    assert.deepEqual(calls, { authorize: 0, application: 0, consent: 0, clock: 0 });
  }
});

test('method, origin, media type and request shape fail before authorization', async () => {
  const cases = [
    [request(undefined, { method: 'GET' }), 405],
    [request(undefined, { method: 'OPTIONS' }), 405],
    [request(undefined, { headers: { origin: 'https://foreign.example.invalid' } }), 403],
    [request(undefined, { headers: { origin: null } }), 403],
    [request(undefined, { headers: { origin: 'null' } }), 403],
    [request(undefined, { headers: { 'content-type': 'text/plain' } }), 415],
    [request(undefined, { headers: { 'content-type': null } }), 415],
    [request({ ...approvedBody, tenantId: ids.foreign }), 400],
    [request({ ...approvedBody, principal }), 400],
    [request({ ...approvedBody, candidateName: 'Injected candidate' }), 400],
    [request({ ...approvedBody, approvedByHuman: false }), 400],
    [request({ applicationId: ids.application }), 400],
    [request({ ...approvedBody, applicationId: "x' OR true" }), 400],
    [request([]), 400], [request(null), 400],
    [request(undefined, { raw: '{broken' }), 400],
    [request(undefined, { raw: new Uint8Array([0xc3, 0x28]) }), 400],
  ];
  for (const [input, status] of cases) {
    const { handler, calls } = setup();
    const result = await handler(input);
    assert.equal(result.status, status);
    headersArePrivate(result);
    assert.deepEqual(calls, { authorize: 0, application: 0, consent: 0, clock: 0 });
  }
});

test('bounds actual streamed UTF-8 bytes and declared size before callbacks', async () => {
  let canceled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(' '.repeat(MAX_HANDOFF_BYTES)));
      controller.enqueue(new TextEncoder().encode('界'));
    },
    cancel() { canceled = true; },
  });
  for (const input of [
    request(undefined, { raw: stream }),
    request(undefined, { headers: { 'content-length': String(MAX_HANDOFF_BYTES + 1) } }),
    request(undefined, { raw: ' '.repeat(MAX_HANDOFF_BYTES + 1), headers: { 'content-length': '1' } }),
  ]) {
    const { handler, calls } = setup();
    assert.equal((await handler(input)).status, 413);
    assert.deepEqual(calls, { authorize: 0, application: 0, consent: 0, clock: 0 });
  }
  assert.equal(canceled, true);
});

test('denied or unverified principals cannot read an application or consent', async () => {
  for (const [value, status] of [
    [null, 401], [{ ...principal, role: 'candidate' }, 403],
    [{ ...principal, verified: false }, 403], [{ ...principal, tenantId: '' }, 403],
    [{ ...principal, id: { toString() { throw Error('Should not stringify'); } } }, 403],
  ]) {
    let authorized = 0;
    const { handler, calls } = setup({ authorize: async () => { authorized++; return value; } });
    assert.equal((await handler(request())).status, status);
    assert.equal(authorized, 1);
    assert.equal(calls.application, 0); assert.equal(calls.consent, 0);
  }
});

test('wrong tenant, wrong application, unavailable or not-hired records never read consent', async () => {
  for (const [value, status] of [
    [null, 404], [{ ...application, tenantId: ids.foreign }, 403],
    [{ ...application, id: ids.foreign }, 403], [{ ...application, status: 'offered' }, 403],
    [{ ...application, candidateName: '' }, 503], [{ ...application, candidateId: 'invalid' }, 503],
  ]) {
    let reads = 0;
    const { handler, calls } = setup({ readApplication: async () => { reads++; return value; } });
    assert.equal((await handler(request())).status, status);
    assert.equal(reads, 1); assert.equal(calls.authorize, 1); assert.equal(calls.consent, 0);
  }
});

test('consent must be explicitly granted, matched, unrevoked and current', async () => {
  for (const value of [
    null, { ...consent, granted: false }, { ...consent, granted: 'true' },
    { ...consent, tenantId: ids.foreign }, { ...consent, candidateId: ids.foreign },
    { ...consent, applicationId: ids.foreign }, { ...consent, reference: '' },
    { ...consent, revokedAt: '2026-12-15T08:30:00.000Z' },
    { ...consent, revokedAt: '2026-12-16T08:30:00.000Z' }, { ...consent, revokedAt: 'invalid' },
    { ...consent, expiresAt: NOW }, { ...consent, expiresAt: '2026-12-15T08:30:00.000Z' },
    { ...consent, expiresAt: 'invalid' }, { ...consent, confirmedAt: '2026-12-15T09:01:00.000Z' },
  ]) {
    const { handler, calls } = setup({ readCandidateConsent: async () => value });
    const result = await handler(request());
    assert.equal(result.status, 403);
    headersArePrivate(result);
    assert.equal(calls.authorize, 1); assert.equal(calls.application, 1);
    assert.deepEqual(await result.json(), { error: 'Export is not permitted.' });
  }
});

test('caps output expiry at consent expiry and permits explicitly unrevoked consent', async () => {
  const expiry = '2026-12-15T09:10:00.000Z';
  const { handler } = setup({ readCandidateConsent: async () => ({ ...consent, expiresAt: expiry, revokedAt: null }) });
  const result = await handler(request());
  assert.equal(result.status, 200);
  const exported = await result.json();
  assert.equal(exported.expiresAt, expiry);
  assert.deepEqual(validateHireHandoff(exported, { now: NOW }), exported);
});

test('dependency failures are generic and stop all later callbacks', async () => {
  const privateMessage = 'private candidate, credential, and database diagnostics';
  for (const failed of ['authorize', 'readApplication', 'readCandidateConsent', 'now']) {
    const { handler, calls } = setup({ [failed]: () => { throw new Error(privateMessage); } });
    const result = await handler(request());
    assert.equal(result.status, 503);
    headersArePrivate(result);
    assert.deepEqual(await result.json(), { error: 'Export is unavailable.' });
    if (failed === 'authorize') { assert.equal(calls.application, 0); assert.equal(calls.consent, 0); }
    if (failed === 'readApplication') assert.equal(calls.consent, 0);
    assert.equal(calls.clock, 0);
  }
});

function gate() {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  return { wait, release };
}

test('reauthorizes after async reads and denies changed identity, tenant, role or verification', async () => {
  for (const changed of [
    null, { ...principal, id: ids.foreign }, { ...principal, tenantId: ids.foreign },
    { ...principal, role: 'candidate' }, { ...principal, verified: false },
  ]) {
    const entered = gate(), resume = gate();
    let current = principal, authorizations = 0, consentReads = 0;
    const { handler, calls } = setup({
      authorize: async () => { authorizations++; return current; },
      readCandidateConsent: async () => {
        consentReads++;
        entered.release(); await resume.wait;
        return consent;
      },
    });
    const pending = handler(request());
    await entered.wait;
    current = changed; resume.release();
    const result = await pending;
    assert.equal(result.status, 403);
    assert.deepEqual(await result.json(), { error: 'Export is not permitted.' });
    assert.equal(authorizations, 2); assert.equal(consentReads, 1);
    assert.equal(calls.application, 1);
  }
});

test('refetches consent after reauthorization and denies revocation during the final read', async () => {
  const entered = gate(), resume = gate();
  let current = consent, consentReads = 0;
  const { handler, calls } = setup({
    readCandidateConsent: async () => {
      consentReads++;
      if (consentReads === 2) { entered.release(); await resume.wait; }
      return current;
    },
  });
  const pending = handler(request());
  await entered.wait;
  current = { ...consent, revokedAt: NOW }; resume.release();
  const result = await pending;
  assert.equal(result.status, 403);
  assert.deepEqual(await result.json(), { error: 'Export is not permitted.' });
  assert.equal(calls.authorize, 2); assert.equal(consentReads, 2);
});

test('uses a fresh clock and denies a grant that expires while the final consent read waits', async () => {
  const entered = gate(), resume = gate();
  const expiresAt = '2026-12-15T09:00:01.000Z';
  let time = NOW, clockReads = 0, consentReads = 0;
  const { handler, calls } = setup({
    readCandidateConsent: async () => {
      consentReads++;
      if (consentReads === 2) { entered.release(); await resume.wait; }
      return { ...consent, expiresAt };
    },
    now: () => { clockReads++; return new Date(time); },
  });
  const pending = handler(request());
  await entered.wait;
  time = expiresAt; resume.release();
  const result = await pending;
  assert.equal(result.status, 403);
  assert.deepEqual(await result.json(), { error: 'Export is not permitted.' });
  assert.equal(calls.authorize, 2); assert.equal(consentReads, 2); assert.equal(clockReads, 2);
});

test('uses the refreshed consent reference and expiry at the final issue time', async () => {
  let consentReads = 0, clockReads = 0;
  const issuedAt = '2026-12-15T09:05:00.000Z';
  const expiresAt = '2026-12-15T09:10:00.000Z';
  const { handler, calls } = setup({
    readCandidateConsent: async () => ++consentReads === 1 ? consent
      : { ...consent, reference: ids.foreign, expiresAt },
    now: () => new Date(++clockReads === 1 ? NOW : issuedAt),
  });
  const result = await handler(request());
  assert.equal(result.status, 200);
  const exported = await result.json();
  assert.equal(exported.issuedAt, issuedAt);
  assert.equal(exported.expiresAt, expiresAt);
  assert.equal(exported.consent.reference, ids.foreign);
  assert.deepEqual(validateHireHandoff(exported, { now: issuedAt }), exported);
  assert.equal(calls.authorize, 2); assert.equal(consentReads, 2); assert.equal(clockReads, 2);
});

test('failures in final authorization, consent or clock resolution return generic unavailable responses', async () => {
  for (const failed of ['authorize', 'readCandidateConsent', 'now']) {
    let attempts = 0;
    const initial = failed === 'authorize' ? principal : failed === 'readCandidateConsent' ? consent : new Date(NOW);
    const { handler } = setup({
      [failed]: () => {
        if (++attempts === 2) throw new Error('Sensitive final dependency diagnostics');
        return initial;
      },
    });
    const result = await handler(request());
    assert.equal(result.status, 503);
    headersArePrivate(result);
    assert.deepEqual(await result.json(), { error: 'Export is unavailable.' });
    assert.equal(attempts, 2);
  }
});
