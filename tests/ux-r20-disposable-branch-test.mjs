import assert from 'node:assert/strict';
import {isUxR20DisposablePush} from './ux-r20-disposable-branch.mjs';
const base={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'pkaateam/PkaaJobs',GITHUB_EVENT_NAME:'push'};
const accepted=['refs/heads/develop/ux-r20-final-acceptance','refs/heads/develop/ux-r58-int-r01-authoritative-recovery'];
for(const ref of accepted)assert.equal(isUxR20DisposablePush({...base,GITHUB_REF:ref}),true);
for(const [key,values] of Object.entries({GITHUB_ACTIONS:['false',''],GITHUB_REPOSITORY:['other/PkaaJobs',''],GITHUB_EVENT_NAME:['pull_request','workflow_dispatch',''],GITHUB_REF:['refs/heads/main','refs/heads/develop/ux-r20-final-acceptance-other','refs/heads/develop/ux-r58-int-r01-authoritative-recovery-other','refs/heads/develop/ux-r58-int-r01-authoritative-recovery/subbranch','refs/tags/v1.0','']})){
 for(const value of values)assert.equal(isUxR20DisposablePush({...base,GITHUB_REF:accepted[0],[key]:value}),false);
 for(const value of values)assert.equal(isUxR20DisposablePush({...base,GITHUB_REF:accepted[1],[key]:value}),false);
}
assert.equal(isUxR20DisposablePush({}),false);
console.log('PASS exact UX-R20 and UX-R58 disposable CI branch admission and rejection matrix');
