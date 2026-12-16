// Disposable acceptance context only. Never use this predicate for production admission.
export function isCanR07IntegratedRuntime(ref, env=process.env){
 return env.GITHUB_ACTIONS==='true' &&
  env.GITHUB_REPOSITORY==='pkaateam/PkaaJobs' &&
  env.GITHUB_EVENT_NAME==='push' &&
  ref==='refs/heads/develop/can-r07-integrated-acceptance' &&
  env.GITHUB_REF===ref &&
  env.GITHUB_WORKFLOW_REF==='pkaateam/PkaaJobs/.github/workflows/local-acceptance-runtime.yml@refs/heads/develop/can-r07-integrated-acceptance' &&
  env.GITHUB_JOB==='runtime';
}
