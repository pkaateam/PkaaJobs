/**
 * Fail-closed preflight for future PkaaJobs RLS acceptance runs.
 * This validates declared target metadata only; it does not connect to Supabase.
 */
export const FOUNDATION_MAIN_PROJECT_REF = 'oqpnpmlhmkrdrncczjgp';

export function validateIsolatedSupabaseTarget({
  projectRef,
  branchId,
  branchName,
  branchIsDefault,
  explicitTarget,
}) {
  const errors = [];

  if (typeof projectRef !== 'string' || projectRef.trim() === '') {
    errors.push('A non-empty isolated project reference is required.');
  } else if (projectRef.trim() === FOUNDATION_MAIN_PROJECT_REF) {
    errors.push('The shared Foundation main project is prohibited for RLS fixtures.');
  }
  if (typeof branchId !== 'string' || branchId.trim() === '') {
    errors.push('A provider-issued database branch ID is required.');
  }
  if (typeof branchName !== 'string' || branchName.trim() === '') {
    errors.push('A database branch name is required.');
  } else if (branchName.trim().toLowerCase() === 'main') {
    errors.push('The main database branch is prohibited for RLS fixtures.');
  }
  if (branchIsDefault !== false) {
    errors.push('The target must be explicitly confirmed as a non-default branch.');
  }
  if (explicitTarget !== 'isolated') {
    errors.push('Set PKJOBS_RLS_TEST_TARGET=isolated only after verifying the disposable target.');
  }
  return { ok: errors.length === 0, errors };
}

export function validateEnvironment(env = process.env) {
  return validateIsolatedSupabaseTarget({
    projectRef: env.SUPABASE_PROJECT_REF,
    branchId: env.SUPABASE_BRANCH_ID,
    branchName: env.SUPABASE_BRANCH_NAME,
    branchIsDefault: env.SUPABASE_BRANCH_IS_DEFAULT === 'false' ? false : undefined,
    explicitTarget: env.PKJOBS_RLS_TEST_TARGET,
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = validateEnvironment();
  if (!result.ok) {
    process.stderr.write(`RLS preflight blocked:\n${result.errors.map((e) => `- ${e}`).join('\n')}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write('RLS preflight passed: target metadata meets the isolation gate.\n');
  }
}
