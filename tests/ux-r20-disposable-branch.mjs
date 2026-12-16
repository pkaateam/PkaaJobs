// Test-only exact branch admission. Existing local-origin and fixture checks remain mandatory.
export function isUxR20DisposablePush(env){
 return env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY==='pkaateam/PkaaJobs'&&env.GITHUB_EVENT_NAME==='push'&&['refs/heads/develop/ux-r20-final-acceptance','refs/heads/develop/ux-r58-int-r01-authoritative-recovery'].includes(env.GITHUB_REF);
}
