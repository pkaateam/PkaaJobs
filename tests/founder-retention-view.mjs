import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessRetentionGovernance} from '../server/proposals/privacy-retention-governance.mjs';
import {projectRetentionDashboard,mountFounderRetentionView} from '../client/proposals/founder-retention-view.mjs';
const founderId='92000000-0000-4000-8000-000000000001',other='92000000-0000-4000-8000-000000000002';
const assessment=assessRetentionGovernance(JSON.parse(readFileSync(new URL('../docs/privacy-retention-governance.json',import.meta.url),'utf8')));
const report={assessment,inventory:{scope:'privacy-review-metadata-only',retentionApproved:false,deletionEnabled:false,pendingRequests:7,underReviewRequests:2,closedRequests:1,reviewEvents:4,previousIntakeBuckets:3,previousReadBuckets:2,private:'DO-NOT-DISPLAY'},private:'DO-NOT-DISPLAY'};
assert.equal(projectRetentionDashboard(report).counts.pendingRequests,7);
assert.ok(!JSON.stringify(projectRetentionDashboard(report)).includes('DO-NOT-DISPLAY'));
for(const mutate of [r=>r.assessment.releaseReady=true,r=>r.assessment.categories.pop(),r=>r.assessment.categories[1]=r.assessment.categories[0],r=>r.assessment.completeDraftCategories=12,r=>r.assessment.categories[0].missing=['unexpected'],r=>r.inventory.pendingRequests=-1,r=>r.inventory.deletionEnabled=true,r=>r.inventory.scope='all-users']){
 const r=structuredClone(report);mutate(r);assert.throws(()=>projectRetentionDashboard(r));
}
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.events={};}
 append(n){this.children.push(n);}replaceChildren(){this.children=[];}
 addEventListener(event,fn){this.events[event]=fn;}setAttribute(){}
}
const document={createElement:tag=>new Element(tag)},root=new Element('root');
let session={owner:founderId,verifiedAdmin:true,generation:1},locale='en',calls=0,resolve,signal;
const options={founderId,document,root,getSession:()=>session,getLocale:()=>locale,loadReport:args=>{calls++;signal=args.signal;return new Promise(r=>{resolve=r;});}};
mountFounderRetentionView(options).sync();assert.equal(root.children.length,0);assert.equal(calls,0);
const view=mountFounderRetentionView({...options,enabled:true});
const button=()=>root.children.find(n=>n.tag==='button');
const output=()=>root.children.map(n=>n.textContent).join('\n');
const settle=()=>new Promise(r=>setImmediate(r));
const stale=button();button().events.click();assert.equal(calls,1);resolve(report);await settle();
assert.ok(output().includes('Pending requests: 7'));assert.ok(!output().includes('DO-NOT-DISPLAY'));assert.ok(output().includes('Draft categories with evidence: 0 / 12'));
stale.events.click();assert.equal(calls,1);
locale='km';view.sync();assert.match(output(),/\p{Script=Khmer}/u);
locale='zh-Hant';view.sync();assert.match(output(),/\p{Script=Han}/u);
button().events.click();assert.equal(calls,2);const pending=resolve;
session={owner:other,verifiedAdmin:true,generation:2};view.sync();assert.equal(signal.aborted,true);assert.equal(root.children.length,0);
pending(report);await settle();assert.equal(root.children.length,0);
session={owner:founderId,verifiedAdmin:true,generation:3};view.sync();assert.ok(!output().includes('Pending requests: 7'));
button().events.click();resolve({...report,inventory:{...report.inventory,deletionEnabled:true}});await settle();assert.ok(!output().includes('Pending requests: 7'));
view.destroy();assert.equal(root.children.length,0);
console.log('PASS founder retention dashboard: minimized aggregate projection, closed gate, session isolation, cancellation and trilingual labels');
