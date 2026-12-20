import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCvHandoff, MAX_HANDOFF_BYTES } from '../integrations/pkaateam/handoff-v1.mjs';
import { createCvImportController, mapCvProfileToJobsDraft, mountPkaaCvImport } from '../client/pkaateam-cv-import.mjs';

const initialTime = new Date('2026-12-15T09:00:00.000Z');
const profile = {
  fullName: 'Synthetic Candidate', headline: 'Engineer', email: 'synthetic@example.invalid', phone: '012345678',
  location: 'Phnom Penh', summary: 'Synthetic profile for integration tests.', skills: 'JavaScript, Khmer',
  experiences: [{ title: 'Engineer', company: 'Example', period: '2024–2026', details: 'Built test systems.' }],
  education: [{ qualification: 'BSc', institution: 'Example College', year: '2023' }],
};
function envelope(overrides = {}) { return buildCvHandoff({ profile: { ...profile, ...overrides }, consentConfirmed: true, now: initialTime }); }
function fixture() {
  let identity = { id: '11111111-1111-4111-8111-111111111111', email: 'current@example.invalid' }, time = initialTime, writes = 0;
  const fields = { full_name: 'Existing Name', phone: 'old', location: '', bio: '', skills: '', education: '', employment_history: '', email: 'current@example.invalid', role: 'candidate' };
  const controller = createCvImportController({ readIdentity: () => identity, readFields: () => fields, writeFields: patch => { writes++; Object.assign(fields, patch); }, now: () => time });
  return { controller, fields, writes: () => writes, setIdentity: value => { identity = value; }, setTime: value => { time = value; } };
}
test('PkaaCV export becomes only selected, unsaved profile fields; identity is unchanged', () => {
  const f = fixture(), review = f.controller.reviewText(JSON.stringify(envelope()));
  assert.equal(review.fields.full_name, profile.fullName);
  assert.equal(review.fields.education, 'BSc — Example College — 2023');
  assert.equal(review.fields.employment_history, 'Engineer — Example — 2024–2026\nBuilt test systems.');
  assert.equal(f.writes(), 0);
  f.controller.apply({ confirmed: true, selectedFields: ['full_name', 'skills'] });
  assert.equal(f.fields.full_name, profile.fullName);
  assert.equal(f.fields.skills, profile.skills);
  assert.equal(f.fields.phone, 'old');
  assert.equal(f.fields.email, 'current@example.invalid');
  assert.equal(f.fields.role, 'candidate');
  assert.equal(f.writes(), 1);
});
test('explicit recipient confirmation is required', () => {
  const f = fixture(); f.controller.reviewText(JSON.stringify(envelope()));
  assert.throws(() => f.controller.apply({ confirmed: false, selectedFields: ['full_name'] }), /REVIEW_REQUIRED/);
  assert.equal(f.writes(), 0);
});
test('a file cannot select account email, role or arbitrary properties', () => {
  const f = fixture(); f.controller.reviewText(JSON.stringify(envelope()));
  for (const selectedFields of [['email'], ['role'], ['__proto__'], ['full_name', 'full_name'], []]) assert.throws(() => f.controller.apply({ confirmed: true, selectedFields }), /INVALID_SELECTION/);
  const tampered = envelope(); tampered.profile.role = 'admin';
  assert.throws(() => f.controller.reviewText(JSON.stringify(tampered)));
  assert.equal(f.writes(), 0);
});
test('a fresh session object, including the same user ID, invalidates approval', () => {
  const f = fixture(); f.controller.reviewText(JSON.stringify(envelope()));
  f.setIdentity({ id: '11111111-1111-4111-8111-111111111111' });
  assert.throws(() => f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }), /ACCOUNT_CHANGED/);
  assert.equal(f.writes(), 0);
});
test('signout or closed dialog denies review and apply', () => {
  const f = fixture(); f.setIdentity(null);
  assert.throws(() => f.controller.reviewText(JSON.stringify(envelope())), /SIGN_IN_REQUIRED/);
  assert.equal(f.writes(), 0);
});
test('editing the native profile while preview is open prevents overwriting edits', () => {
  const f = fixture(); f.controller.reviewText(JSON.stringify(envelope())); f.fields.phone = 'changed by candidate';
  assert.throws(() => f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }), /FORM_CHANGED/);
  assert.equal(f.fields.phone, 'changed by candidate'); assert.equal(f.writes(), 0);
});
test('review is single-use and clear cancels it', () => {
  const f = fixture(); f.controller.reviewText(JSON.stringify(envelope()));
  f.controller.apply({ confirmed: true, selectedFields: ['full_name'] });
  assert.throws(() => f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }), /REVIEW_REQUIRED/);
  f.controller.reviewText(JSON.stringify(envelope())); f.controller.clear();
  assert.throws(() => f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }), /REVIEW_REQUIRED/);
  assert.equal(f.writes(), 1);
});
test('an envelope expiring after preview cannot be applied', () => {
  const f = fixture(), value = envelope(); f.controller.reviewText(JSON.stringify(value));
  f.setTime(new Date(value.expiresAt));
  assert.throws(() => f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }));
  assert.equal(f.writes(), 0);
});
test('long aggregate fields are reported and omitted without truncation', () => {
  const value = envelope({ summary: 's'.repeat(1200),
    experiences: Array.from({ length: 4 }, () => ({ title: 'A', company: 'B', period: 'C', details: 'd'.repeat(1200) })),
    education: Array.from({ length: 20 }, () => ({ qualification: 'q'.repeat(140), institution: 'i'.repeat(140), year: '2026' })),
  });
  const result = mapCvProfileToJobsDraft(value.profile);
  assert.deepEqual(result.warnings.map(w => w.field).sort(), ['bio', 'education', 'employment_history']);
  for (const field of ['bio', 'education', 'employment_history']) assert.equal(Object.hasOwn(result.fields, field), false);
  assert.equal(result.fields.full_name, profile.fullName);
});
test('empty source fields never erase native profile fields', () => {
  const f = fixture(), review = f.controller.reviewText(JSON.stringify(envelope({ phone: '', skills: '', summary: '', education: [], experiences: [] })));
  for (const field of ['phone', 'skills', 'bio', 'education', 'employment_history']) assert.equal(Object.hasOwn(review.fields, field), false);
  f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }); assert.equal(f.fields.phone, 'old');
});
test('oversized file is rejected before reading its contents', async () => {
  const f = fixture(); let reads = 0;
  await assert.rejects(f.controller.reviewFile({ size: MAX_HANDOFF_BYTES + 1, text() { reads++; return Promise.resolve('{}'); } }), /INVALID_FILE/);
  assert.equal(reads, 0);
});
test('pending file read cannot survive account change or clear', async () => {
  for (const change of ['account', 'clear']) {
    const f = fixture(); let resolve;
    const pending = f.controller.reviewFile({ size: 1000, text: () => new Promise(done => { resolve = done; }) });
    if (change === 'account') f.setIdentity(null); else f.controller.clear();
    resolve(JSON.stringify(envelope()));
    await assert.rejects(pending, /ACCOUNT_CHANGED/); assert.equal(f.writes(), 0);
  }
});
test('newer file review supersedes an older asynchronous read', async () => {
  const f = fixture(); let resolve;
  const older = f.controller.reviewFile({ size: 1000, text: () => new Promise(done => { resolve = done; }) });
  f.controller.reviewText(JSON.stringify(envelope({ fullName: 'Latest Synthetic Candidate' })));
  resolve(JSON.stringify(envelope())); await assert.rejects(older, /ACCOUNT_CHANGED/);
  f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }); assert.equal(f.fields.full_name, 'Latest Synthetic Candidate');
});
test('legacy raw backup and foreign product contracts are not implicitly imported', () => {
  const f = fixture();
  assert.throws(() => f.controller.reviewText(JSON.stringify({ version: 2, data: profile })));
  const wrong = envelope(); wrong.audience = 'PkaaHR'; assert.throws(() => f.controller.reviewText(JSON.stringify(wrong)));
  assert.equal(f.writes(), 0);
});

test('direct workplace review expires at five minutes even if background timer never runs', () => {
  const f = fixture(), text = JSON.stringify(envelope()), deadline = initialTime.getTime() + 300_000;
  const review = f.controller.reviewText(text, { expiresAt: deadline });
  assert.equal(review.fields.full_name, profile.fullName);
  assert.equal(f.writes(), 0);
  f.setTime(new Date(deadline));
  assert.throws(() => f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }), /TRANSFER_EXPIRED/);
  assert.throws(() => f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }), /REVIEW_REQUIRED/);
  assert.equal(f.writes(), 0);
  assert.equal(f.fields.full_name, 'Existing Name');
});

test('direct review rejects past, malformed or extended deadlines without weakening legacy file review', async () => {
  const text = JSON.stringify(envelope()), base = initialTime.getTime();
  for (const expiresAt of [base, base - 1, base + 300_001, Infinity, '2026-12-15T09:05:00.000Z', null]) {
    const f = fixture();
    assert.throws(() => f.controller.reviewText(text, { expiresAt }), /INVALID_REVIEW_EXPIRY/);
    assert.throws(() => f.controller.apply({ confirmed: true, selectedFields: ['full_name'] }), /REVIEW_REQUIRED/);
    assert.equal(f.writes(), 0);
  }
  const f = fixture();
  await f.controller.reviewFile({ size: Buffer.byteLength(text), text: async () => text });
  f.setTime(new Date(base + 3600_000));
  f.controller.apply({ confirmed: true, selectedFields: ['full_name'] });
  assert.equal(f.writes(), 1);
});

test('a fresh direct review still rechecks account, form and recipient confirmation before selected unsaved writes', () => {
  const f = fixture(), expiresAt = initialTime.getTime() + 300_000;
  f.controller.reviewText(JSON.stringify(envelope()), { expiresAt });
  assert.throws(() => f.controller.apply({ confirmed: false, selectedFields: ['full_name'] }), /REVIEW_REQUIRED/);
  f.setTime(new Date(expiresAt - 1));
  f.controller.apply({ confirmed: true, selectedFields: ['full_name'] });
  assert.equal(f.writes(), 1);
  assert.equal(f.fields.phone, 'old');
  assert.equal(f.fields.email, 'current@example.invalid');
  assert.equal(f.fields.role, 'candidate');
});


class FakeElement {
  constructor(tag, document) { this.tagName = tag; this.document = document; this.children = []; this.style = {}; this.attributes = {}; this.value = ''; this.checked = false; this.disabled = false; this.files = []; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = value; }
  set id(value) { this._id = value; }
  get id() { return this._id; }
}
class FakeDocument {
  constructor(fields) { this.fields = fields; this.defaultView = null; }
  createElement(tag) { return new FakeElement(tag, this); }
  getElementById(id) {
    if (Object.hasOwn(this.fields, id)) return this.fields[id];
    const visit = node => { if (node?.id === id) return node; for (const child of node?.children ?? []) { const found = visit(child); if (found) return found; } return null; };
    return visit(this.root);
  }
}
function findElements(root, predicate, found = []) {
  if (predicate(root)) found.push(root);
  for (const child of root.children ?? []) findElements(child, predicate, found);
  return found;
}
function mountedFixture({ now = () => new Date(initialTime) } = {}) {
  const fields = Object.fromEntries([
    ['profName', 'Existing Name'], ['profPhone', 'old phone'], ['profLocation', 'Old location'],
    ['profBio', 'Old bio'], ['prof_skills', 'Old skills'], ['prof_education', 'Old education'],
    ['prof_employment_history', 'Old employment'], ['email', 'current@example.invalid'], ['role', 'candidate'],
  ]);
  const documentFields = Object.fromEntries(Object.entries(fields).map(([id, value]) => {
    const node = new FakeElement('input', null); node.id = id; node.value = value; return [id, node];
  }));
  const document = new FakeDocument(documentFields), root = new FakeElement('section', document);
  document.root = root;
  let identity = { id: '11111111-1111-4111-8111-111111111111', email: 'current@example.invalid' };
  let changed = 0;
  const view = mountPkaaCvImport({ root, document, readIdentity: () => identity, onChanged: () => { changed++; }, now });
  return { root, document, fields: documentFields, view, changed: () => changed, setIdentity: value => { identity = value; } };
}
async function reviewMountedFile(f) {
  const input = f.document.getElementById('pkaateamCvFile');
  input.files = [{ size: Buffer.byteLength(JSON.stringify(envelope())), text: async () => JSON.stringify(envelope()) }];
  await input.onchange();
  return input;
}


test('mounted import UI previews a JSON file, applies only checked fields, and leaves native save separate', async () => {
  const f = mountedFixture();
  await reviewMountedFile(f);
  const input = f.document.getElementById('pkaateamCvFile');
  assert.equal(input.accept, '.json,application/json');
  const preview = f.root.children[5];
  const fieldChecks = findElements(preview, node => node.type === 'checkbox');
  assert.ok(fieldChecks.length >= 3);
  for (const check of fieldChecks) check.checked = check.value === 'full_name';
  const approval = f.document.getElementById('pkaateamCvConfirm');
  approval.checked = true; approval.onchange();
  const controls = f.root.children[7], apply = controls.children[0];
  assert.equal(apply.disabled, false);
  apply.onclick();
  assert.equal(f.fields.profName.value, profile.fullName);
  assert.equal(f.fields.profPhone.value, 'old phone');
  assert.equal(f.fields.prof_skills.value, 'Old skills');
  assert.equal(f.fields.email.value, 'current@example.invalid');
  assert.equal(f.fields.role.value, 'candidate');
  assert.equal(f.changed(), 1);
  assert.match(f.root.children[4].textContent, /use Save Profile to save them/i);
  const remainingChecks = findElements(f.root, node => node.type === 'checkbox');
  assert.equal(remainingChecks.length, 1);
  assert.equal(remainingChecks[0].id, 'pkaateamCvConfirm');
  assert.equal(remainingChecks[0].checked, false);
});

test('mounted import UI clears review and rejects apply after authenticated identity changes', async () => {
  const f = mountedFixture();
  await reviewMountedFile(f);
  const preview = f.root.children[5];
  assert.ok(findElements(preview, node => node.type === 'checkbox').length > 0);
  f.setIdentity({ id: '22222222-2222-4222-8222-222222222222', email: 'other@example.invalid' });
  f.document.getElementById('pkaateamCvConfirm').checked = true;
  f.document.getElementById('pkaateamCvConfirm').onchange();
  f.root.children[7].children[0].onclick();
  assert.equal(f.fields.profName.value, 'Existing Name');
  assert.equal(f.fields.profPhone.value, 'old phone');
  assert.equal(f.changed(), 0);
  assert.equal(f.document.getElementById('pkaateamCvFile').value, '');
  assert.equal(f.root.children[5].children.length, 0);
  assert.match(f.root.children[4].textContent, /Import was not applied/i);
});


test('mounted import UI discards a pending file read when the authenticated session changes', async () => {
  const f = mountedFixture();
  const input = f.document.getElementById('pkaateamCvFile');
  let resolveFile;
  const text = JSON.stringify(envelope());
  input.files = [{ size: Buffer.byteLength(text), text: () => new Promise(resolve => { resolveFile = resolve; }) }];
  const pendingReview = input.onchange();
  assert.equal(typeof resolveFile, 'function');
  f.setIdentity({ id: '22222222-2222-4222-8222-222222222222', email: 'other@example.invalid' });
  resolveFile(text);
  await pendingReview;
  assert.equal(f.root.children[5].children.length, 0);
  assert.equal(f.root.children[7].children[0].disabled, true);
  assert.match(f.root.children[4].textContent, /Could not review this file/i);
  assert.equal(f.fields.profName.value, 'Existing Name');
  assert.equal(f.changed(), 0);
});

test('mounted import UI preserves candidate edits made after preview instead of overwriting them', async () => {
  const f = mountedFixture();
  await reviewMountedFile(f);
  const preview = f.root.children[5];
  for (const check of findElements(preview, node => node.type === 'checkbox')) {
    check.checked = check.value === 'full_name';
  }
  const approval = f.document.getElementById('pkaateamCvConfirm');
  approval.checked = true; approval.onchange();
  f.fields.profPhone.value = 'candidate edit after preview';
  f.root.children[7].children[0].onclick();
  assert.equal(f.fields.profName.value, 'Existing Name');
  assert.equal(f.fields.profPhone.value, 'candidate edit after preview');
  assert.equal(f.changed(), 0);
  assert.match(f.root.children[4].textContent, /Import was not applied/i);
  assert.equal(f.root.children[5].children.length, 0);
});


test('mounted import cancellation clears consent and a reopened review requires fresh approval', async () => {
  const f = mountedFixture();
  await reviewMountedFile(f);
  const input = f.document.getElementById('pkaateamCvFile');
  const approval = f.document.getElementById('pkaateamCvConfirm');
  const preview = f.root.children[5];
  assert.ok(preview.children.length > 0);
  approval.checked = true; approval.onchange();
  assert.equal(f.root.children[7].children[0].disabled, false);

  f.root.children[7].children[1].onclick();
  assert.equal(input.value, '');
  assert.equal(preview.children.length, 0);
  assert.equal(approval.checked, false);
  assert.equal(f.root.children[7].children[0].disabled, true);
  assert.equal(f.changed(), 0);

  await reviewMountedFile(f);
  assert.ok(preview.children.length > 0);
  assert.equal(approval.checked, false);
  assert.equal(f.root.children[7].children[0].disabled, true);
  assert.equal(f.changed(), 0);
});

test('mounted import UI disables apply after consuming the reviewed handoff once', async () => {
  const f = mountedFixture();
  await reviewMountedFile(f);
  const preview = f.root.children[5];
  for (const check of findElements(preview, node => node.type === 'checkbox')) {
    check.checked = check.value === 'full_name';
  }
  const approval = f.document.getElementById('pkaateamCvConfirm');
  approval.checked = true; approval.onchange();
  const apply = f.root.children[7].children[0];
  assert.equal(apply.disabled, false);

  apply.onclick();
  assert.equal(f.fields.profName.value, profile.fullName);
  assert.equal(f.changed(), 1);
  assert.equal(f.root.children[5].children.length, 0);
  assert.equal(approval.checked, false);
  assert.equal(apply.disabled, true);
  assert.match(f.root.children[4].textContent, /use Save Profile to save them/i);
});



test('mounted import rejects an expired handoff at apply time and preserves native fields', async () => {
  let time = new Date(initialTime);
  const f = mountedFixture({ now: () => time });
  await reviewMountedFile(f);
  const preview = f.root.children[5];
  assert.ok(preview.children.length > 0);
  const approval = f.document.getElementById('pkaateamCvConfirm');
  approval.checked = true; approval.onchange();
  const apply = f.root.children[7].children[0];
  assert.equal(apply.disabled, false);

  time = new Date(initialTime.getTime() + 24 * 60 * 60 * 1000);
  apply.onclick();

  assert.equal(f.fields.profName.value, 'Existing Name');
  assert.equal(f.fields.profPhone.value, 'old phone');
  assert.equal(f.changed(), 0);
  assert.equal(preview.children.length, 0);
  assert.equal(approval.checked, false);
  assert.equal(apply.disabled, true);
  assert.match(f.root.children[4].textContent, /review the file again/i);
});
