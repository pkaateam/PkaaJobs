import { parseHandoff, validateCvHandoff, MAX_HANDOFF_BYTES } from '../integrations/pkaateam/handoff-v1.mjs';

// This module edits an unsaved form only. The host owns authentication and saving.
const FIELD_MAP = Object.freeze({
  full_name: ['Full name', 'ឈ្មោះពេញ', '姓名', 'profName', 120],
  phone: ['Phone', 'ទូរស័ព្ទ', '电话', 'profPhone', 40],
  location: ['Location', 'ទីតាំង', '地点', 'profLocation', 120],
  bio: ['Biography', 'ជីវប្រវត្តិ', '个人简介', 'profBio', 1000],
  skills: ['Skills', 'ជំនាញ', '技能', 'prof_skills', 1000],
  education: ['Education', 'ការអប់រំ', '教育经历', 'prof_education', 2000],
  employment_history: ['Employment history', 'ប្រវត្តិការងារ', '工作经历', 'prof_employment_history', 4000],
});
const WORKPLACE_REVIEW_TTL_MS = 5 * 60 * 1000;
let workplaceBridge = null, activeWorkplaceView = null, workplaceLoading = false;

function connectPrivateWorkplace(win) {
  if (workplaceLoading || !win || win.parent === win || !['https:', 'http:'].includes(win.location.protocol)) return;
  workplaceLoading = true;
  // A fixed optional same-origin runtime is deployed only by the workplace.
  // No parent account, access token or CV payload is persisted by this adapter.
  const bridgePath = '/products/pkaateam-bridge.mjs';
  import(bridgePath).then(({ createChildProductBridge }) => {
    workplaceBridge = createChildProductBridge({ window: win, product: 'jobs',
      validateText: (text, options) => validateCvHandoff(parseHandoff(text, options), options),
      canReview: () => activeWorkplaceView?.canReview() === true,
      onReview: (text, options) => activeWorkplaceView?.reviewText(text, options) === true,
      onClear: () => activeWorkplaceView?.reset(),
    });
    // Remain registered when the native profile UI is closed or remounted.
    // These events contain no identity data forwarded to the parent.
    const reset = () => workplaceBridge?.contextReset();
    for (const event of ['pkaa-business-reset', 'pkaa-business-auth-change', 'pkaa-auth-locale']) win.addEventListener(event, reset);
    win.addEventListener('pagehide', () => {
      for (const event of ['pkaa-business-reset', 'pkaa-business-auth-change', 'pkaa-auth-locale']) win.removeEventListener(event, reset);
      workplaceBridge?.destroy(); workplaceBridge = null;
    }, { once: true });
  }).catch(() => { /* Standalone file import remains available. */ });
}

export function mapCvProfileToJobsDraft(profile) {
  const proposed = {
    full_name: profile.fullName,
    phone: profile.phone,
    location: profile.location,
    bio: profile.summary,
    skills: profile.skills,
    education: profile.education.map(row => [row.qualification, row.institution, row.year].filter(Boolean).join(' — ')).join('\n\n'),
    employment_history: profile.experiences.map(row => [
      [row.title, row.company, row.period].filter(Boolean).join(' — '), row.details,
    ].filter(Boolean).join('\n')).join('\n\n'),
  };
  const fields = {}, warnings = [];
  for (const [name, value] of Object.entries(proposed)) {
    if (!value) continue; // Empty source fields never clear an existing profile.
    if (value.length > FIELD_MAP[name][4]) warnings.push({ field: name, limit: FIELD_MAP[name][4] });
    else fields[name] = value;
  }
  return { fields, warnings };
}

/** readIdentity must return the SAME authenticated session object until auth changes,
 * or null unless the verified candidate's profile has loaded. File metadata is never
 * used as an account, a role, or proof of the source application's identity. */
export function createCvImportController({ readIdentity, readFields, writeFields, now = () => new Date() }) {
  let review = null, generation = 0;
  const fail = code => { throw new Error(code); };
  function requireIdentity() {
    const identity = readIdentity();
    if (!identity || typeof identity.id !== 'string' || !identity.id) fail('SIGN_IN_REQUIRED');
    return identity;
  }
  function prepare(text, identity, currentGeneration, { expiresAt } = {}) {
    if (generation !== currentGeneration || readIdentity() !== identity) fail('ACCOUNT_CHANGED');
    const currentTime = now();
    if (expiresAt !== undefined && (!Number.isSafeInteger(expiresAt) || expiresAt <= currentTime.getTime() || expiresAt > currentTime.getTime() + WORKPLACE_REVIEW_TTL_MS)) fail('INVALID_REVIEW_EXPIRY');
    const envelope = validateCvHandoff(parseHandoff(text, { now: currentTime }), { now: currentTime });
    if (expiresAt !== undefined && expiresAt > Date.parse(envelope.expiresAt)) fail('INVALID_REVIEW_EXPIRY');
    const mapped = mapCvProfileToJobsDraft(envelope.profile);
    review = { envelope, identity, expiresAt: expiresAt ?? null, original: JSON.stringify(readFields()), ...mapped };
    return { fields: { ...mapped.fields }, warnings: mapped.warnings.map(row => ({ ...row })), id: envelope.id };
  }
  return {
    clear() { generation++; review = null; },
    reviewText(text, options = {}) {
      const identity = requireIdentity();
      const currentGeneration = ++generation;
      review = null;
      return prepare(text, identity, currentGeneration, options);
    },
    async reviewFile(file) {
      const identity = requireIdentity();
      const currentGeneration = ++generation;
      review = null;
      if (!file || !Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_HANDOFF_BYTES || typeof file.text !== 'function') fail('INVALID_FILE');
      const text = await file.text();
      return prepare(text, identity, currentGeneration);
    },
    apply({ confirmed, selectedFields }) {
      if (!review || confirmed !== true) fail('REVIEW_REQUIRED');
      if (readIdentity() !== review.identity) { review = null; fail('ACCOUNT_CHANGED'); }
      const currentTime = now();
      if (review.expiresAt !== null && review.expiresAt <= currentTime.getTime()) { review = null; fail('TRANSFER_EXPIRED'); }
      validateCvHandoff(review.envelope, { now: currentTime });
      if (JSON.stringify(readFields()) !== review.original) { review = null; fail('FORM_CHANGED'); }
      if (!Array.isArray(selectedFields) || selectedFields.length === 0 || new Set(selectedFields).size !== selectedFields.length || selectedFields.some(key => !Object.hasOwn(review.fields, key))) fail('INVALID_SELECTION');
      const patch = Object.fromEntries(selectedFields.map(key => [key, review.fields[key]]));
      // Consume the review before writing. Retrying requires a fresh preview.
      review = null;
      writeFields(patch);
      return { ...patch };
    },
  };
}

export function mountPkaaCvImport({ root, document, readIdentity, translate = (en) => en, onChanged = () => {}, now = () => new Date() }) {
  const t = (...labels) => translate(...labels);
  const make = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const readFields = () => Object.fromEntries(Object.entries(FIELD_MAP).map(([key, meta]) => [key, document.getElementById(meta[3])?.value ?? '']));
  const controller = createCvImportController({
    readIdentity, readFields, now,
    writeFields(patch) {
      const targets = Object.keys(patch).map(key => document.getElementById(FIELD_MAP[key][3]));
      if (targets.some(node => !node)) throw new Error('FORM_UNAVAILABLE');
      Object.entries(patch).forEach(([key, value]) => { document.getElementById(FIELD_MAP[key][3]).value = value; });
      onChanged();
    },
  });
  let checkboxes = [], uiGeneration = 0;
  const heading = make('h3', t('Import from PkaaCV', 'នាំចូលពី PkaaCV', '从 PkaaCV 导入'));
  const note = make('p', t(
    'Choose the PkaaJobs handoff file you exported in PkaaCV. Review selected fields before adding them to this form. Save your profile separately.',
    'ជ្រើសឯកសារដែលបាននាំចេញពី PkaaCV សម្រាប់ PkaaJobs។ ពិនិត្យព័ត៌មានមុននាំចូល ហើយរក្សាទុកប្រវត្តិរូបដោយឡែក។',
    '选择在 PkaaCV 中导出的 PkaaJobs 交接文件。确认所选字段后填入表单，再单独保存个人资料。',
  ));
  const label = make('label', t('PkaaCV handoff file (JSON)', 'ឯកសារផ្ទេរ PkaaCV (JSON)', 'PkaaCV 交接文件（JSON）'));
  const input = make('input'); input.type = 'file'; input.accept = '.json,application/json'; input.id = 'pkaateamCvFile'; label.htmlFor = input.id;
  const status = make('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const preview = make('div');
  const approvalLabel = make('label');
  const approval = make('input'); approval.type = 'checkbox'; approval.id = 'pkaateamCvConfirm';
  approvalLabel.append(approval, make('span', t(' I confirm this is my information and want to replace the selected fields in this account.', ' ខ្ញុំបញ្ជាក់ថានេះជាព័ត៌មានរបស់ខ្ញុំ ហើយយល់ព្រមជំនួសព័ត៌មានដែលបានជ្រើស។', ' 我确认这些是我的资料，并同意替换当前账户中选定的字段。')));
  const apply = make('button', t('Add selected fields to form', 'បញ្ចូលព័ត៌មានដែលបានជ្រើស', '将所选字段填入表单')); apply.type = 'button'; apply.disabled = true;
  const clear = make('button', t('Clear import review', 'សម្អាតការពិនិត្យ', '清除导入预览')); clear.type = 'button';
  const controls = make('div'); controls.className = 'candidate-cv-actions'; controls.append(apply, clear);
  root.replaceChildren(heading, note, label, input, status, preview, approvalLabel, controls);
  function reset() { uiGeneration++; controller.clear(); workplaceBridge?.forgetReview(); checkboxes = []; preview.replaceChildren(); input.value = ''; approval.checked = false; apply.disabled = true; status.textContent = ''; }
  const refresh = () => { apply.disabled = !(approval.checked && checkboxes.some(box => box.checked)); };
  approval.onchange = refresh;
  clear.onclick = reset;
  function renderReview(result) {
      for (const [key, value] of Object.entries(result.fields)) {
        const row = make('div'), rowLabel = make('label'), check = make('input');
        check.type = 'checkbox'; check.value = key; check.checked = true; check.onchange = refresh;
        rowLabel.append(check, make('strong', ' ' + t(...FIELD_MAP[key].slice(0, 3))));
        const text = make('pre', value); text.style.whiteSpace = 'pre-wrap'; text.style.overflowWrap = 'anywhere';
        row.append(rowLabel, text); preview.append(row); checkboxes.push(check);
      }
      for (const warning of result.warnings) preview.append(make('p', t(...FIELD_MAP[warning.field].slice(0, 3)) + ': ' + t('not imported; shorten this field in PkaaCV. Maximum characters: ', 'មិនបាននាំចូល៖ សូមកាត់បន្ថយអត្ថបទក្នុង PkaaCV។ ចំនួនតួអក្សរអតិបរមា៖ ', '未导入，请先在 PkaaCV 中缩短此字段。字符上限：') + warning.limit));
      const identity = readIdentity();
      status.textContent = t('Review for account: ', 'ពិនិត្យសម្រាប់គណនី៖ ', '确认导入账户：') + (identity?.email || identity?.id || '') + '. ' + t('Account email, role, sign-in details and PDF are not changed. This file is user-provided; its source is not authenticated.', 'អ៊ីមែល តួនាទី ព័ត៌មានចូលគណនី និង PDF មិនផ្លាស់ប្តូរទេ។ ប្រភពឯកសារមិនបានផ្ទៀងផ្ទាត់។', '账户邮箱、角色、登录信息及 PDF 均保持不变。文件由用户提供，来源尚未经认证。');
  }
  input.onchange = async () => {
    const generation = ++uiGeneration;
    workplaceBridge?.forgetReview();
    approval.checked = false; apply.disabled = true; preview.replaceChildren(); checkboxes = [];
    try {
      const result = await controller.reviewFile(input.files?.[0]);
      if (generation !== uiGeneration) return;
      renderReview(result);
    } catch {
      if (generation !== uiGeneration) return;
      controller.clear();
      status.textContent = t('Could not review this file. Sign in as a candidate and use a current PkaaCV handoff JSON file, up to 128 KiB.', 'មិនអាចពិនិត្យឯកសារនេះ។ សូមចូលជាបេក្ខជន ហើយប្រើឯកសារ PkaaCV JSON ថ្មី អតិបរមា 128 KiB។', '无法预览文件。请以求职者身份登录，并选择最新的 PkaaCV 交接 JSON 文件（最大 128 KiB）。');
    }
  };
  apply.onclick = () => {
    try {
      controller.apply({ confirmed: approval.checked, selectedFields: checkboxes.filter(box => box.checked).map(box => box.value) });
      reset();
      status.textContent = t('Selected fields added to the form. Review and use Save Profile to save them.', 'បានបញ្ចូលព័ត៌មាន។ សូមពិនិត្យ រួចចុចរក្សាទុកប្រវត្តិរូប។', '已填入所选字段。请核对后使用“保存个人资料”保存。');
    } catch {
      reset();
      status.textContent = t('Import was not applied. The account, form or file may have changed. Review the file again.', 'មិនបាននាំចូល។ គណនី ទម្រង់ ឬឯកសារអាចបានផ្លាស់ប្ដូរ។ សូមពិនិត្យម្តងទៀត។', '未应用导入。账户、表单或文件可能已变更，请重新预览。');
    }
  };
  const view = {
    reset,
    canReview() { const identity = readIdentity(); return Boolean(identity && typeof identity.id === 'string' && identity.id); },
    reviewText(text, options = {}) {
      reset();
      try {
        const result = controller.reviewText(text, options);
        renderReview(result);
        // Prepared means only an account-specific native preview. Applying
        // selected fields and Save Profile still require separate human actions.
        return true;
      } catch { reset(); return false; }
    },
    destroy() { reset(); if (activeWorkplaceView === view) activeWorkplaceView = null; root.replaceChildren(); },
  };
  activeWorkplaceView = view;
  connectPrivateWorkplace(document.defaultView);
  return view;
}
