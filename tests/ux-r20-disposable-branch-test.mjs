import assert from 'node:assert/strict';
import {isUxR20DisposablePush} from './ux-r20-disposable-branch.mjs';
const allowed={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'pkaateam/PkaaJobs',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/develop/ux-r20-final-acceptance'};
assert.equal(isUxR20DisposablePush(allowed),true);
for(const [key,values] of Object.entries({GITHUB_ACTIONS:['false',''],GITHUB_REPOSITORY:['other/PkaaJobs',''],GITHUB_EVENT_NAME:['pull_request','workflow_dispatch',''],GITHUB_REF:['refs/heads/main','refs/heads/develop/ux-r20-final-acceptance-other','refs/tags/v1.0','']})){
 for(const value of values)assert.equal(isUxR20DisposablePush({...allowed,[key]:value}),false);
}
assert.equal(isUxR20DisposablePush({}),false);
console.log('PASS exact UX-R20 disposable CI branch admission and rejection matrix');
