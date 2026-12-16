import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
test('host release gate remains disabled',()=>{assert.equal((html.match(/const candidateCloudAlertsReleased=false;/g)||[]).length,1);assert.match(html,/if\(candidateCloudAlertsReleased===true\)/);});
test('host adapter retains accepted lifecycle bindings',()=>{const block=html.split('// CAN-R07-C03: isolated candidate cloud preferences; never activate on hosted builds.')[1].split('const sharedNotificationCenterReleased')[0];for(const marker of ['pkaa-business-reset','pkaa-business-auth-change','pkaa-auth-locale','sessionGeneration','canApplyAsCandidate()','currentUser?.id===owner','workspace?.reset()','candidate-alert-workspace.mjs'])assert.ok(block.includes(marker),marker);});
test('responsive alert styling preserves touch targets and focus',()=>{assert.match(html,/#candidateCloudAlertRoot :is\(input,select,button\)\{[^}]*min-height:44px/);assert.match(html,/@media\(max-width:600px\)\{#candidateCloudAlertRoot button/);assert.match(html,/#candidateCloudAlertRoot[^\n]*:focus-visible[^\n]*outline:3px/);});
