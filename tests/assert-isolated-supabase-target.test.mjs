import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUNDATION_MAIN_PROJECT_REF,
  validateEnvironment,
  validateIsolatedSupabaseTarget,
} from '../scripts/assert-isolated-supabase-target.mjs';

const safeTarget = {
  projectRef: 'isolated-preview-ref-123',
  branchId: 'provider-branch-id-456',
  branchName: 'rls-acceptance-disposable',
  branchIsDefault: false,
  explicitTarget: 'isolated',
};

test('accepts complete non-default isolated target metadata', () => {
  assert.deepEqual(validateIsolatedSupabaseTarget(safeTarget), { ok: true, errors: [] });
});
test('rejects the shared Foundation project reference', () => {
  const result = validateIsolatedSupabaseTarget({ ...safeTarget, projectRef: FOUNDATION_MAIN_PROJECT_REF });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /shared Foundation main project/);
});
test('rejects whitespace-padded shared Foundation project reference', () => {
  const result = validateIsolatedSupabaseTarget({ ...safeTarget, projectRef: `  ${FOUNDATION_MAIN_PROJECT_REF}  ` });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /shared Foundation main project/);
});
test('rejects main branch by name', () => {
  const result = validateIsolatedSupabaseTarget({ ...safeTarget, branchName: 'main' });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /main database branch/);
});
test('rejects default branch metadata even with a different branch name', () => {
  const result = validateIsolatedSupabaseTarget({ ...safeTarget, branchIsDefault: true });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /non-default branch/);
});
test('rejects missing or unknown default-branch status', () => {
  const result = validateIsolatedSupabaseTarget({ ...safeTarget, branchIsDefault: undefined });
  assert.equal(result.ok, false);
});
test('requires a provider-issued branch ID', () => {
  const result = validateIsolatedSupabaseTarget({ ...safeTarget, branchId: '' });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /branch ID/);
});
test('requires explicit isolated-target opt-in', () => {
  const result = validateIsolatedSupabaseTarget({ ...safeTarget, explicitTarget: 'production' });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /PKJOBS_RLS_TEST_TARGET=isolated/);
});
test('environment adapter accepts complete metadata and blocks missing metadata', () => {
  const result = validateEnvironment({
    SUPABASE_PROJECT_REF: 'isolated-preview-ref-123',
    SUPABASE_BRANCH_ID: 'provider-branch-id-456',
    SUPABASE_BRANCH_NAME: 'rls-acceptance-disposable',
    SUPABASE_BRANCH_IS_DEFAULT: 'false',
    PKJOBS_RLS_TEST_TARGET: 'isolated',
  });
  assert.equal(result.ok, true);
  assert.equal(validateEnvironment({}).ok, false);
});
