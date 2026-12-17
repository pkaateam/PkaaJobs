// Disposable acceptance context only; never use for production admission.
export function isAuthR16IntegratedRuntime(ref,env=process.env){
 return env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='pkaateam/PkaaJobs'&&
  env.GITHUB_EVENT_NAME==='push'&&ref==='refs/heads/develop/auth-r16-integrated-acceptance'&&
  env.GITHUB_REF===ref&&
  env.GITHUB_WORKFLOW_REF==='pkaateam/PkaaJobs/.github/workflows/auth-r16-integrated-acceptance.yml@refs/heads/develop/auth-r16-integrated-acceptance'&&
  env.GITHUB_JOB==='runtime';
}
