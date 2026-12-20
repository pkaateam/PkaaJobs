import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
function extract(start,end){
 const i=html.indexOf(start),j=html.indexOf(end,i+start.length);
 assert.ok(i>=0&&j>i,'Expected actual native source section');
 assert.equal(html.indexOf(start,i+1),-1,'Ambiguous source anchor');
 return html.slice(i,j);
}
const vacancyExpiry=extract(' function vacancyPublicationKey(', ' function vacancyAfter(');
const published=extract(' getPublishedQuickOptions=()=>{',' openPublishedQuickApply=async');
const matcher=extract('function matches(a,source=active(),published=false){','function renderAlerts(){');
test('CAN-R07 uses the existing published contract and shared preference matcher',()=>{
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const base={title:'Site Engineer',company:'Synthetic company',location:'Phnom Penh',description:'Concrete projects',skills:'Engineering',industry:'Construction',experience:'2–5 years',status:'approved',approved:true,expires_at:'2099-01-01T00:00:00Z'};
 const catalog=[
  {...base,cloudId:id(1)},
  {...base,cloudId:id(2),expires_at:'2000-01-01T00:00:00Z'},
  {...base,cloudId:id(3),status:'pending'},
  {...base,cloudId:id(4),approved:false},
  {...base,cloudId:id(5),expires_at:'invalid'},
  {...base,cloudId:id(6)}, {...base,cloudId:id(6)},
  {...base,cloudId:id(7),title:'Accountant',industry:'Finance',description:'Accounting',skills:'Bookkeeping'},
  {...base,cloudId:id(8),expires_at:null,location:'Siem Reap'},
  {...base,cloudId:id(9),expires_at:null,experience:'Entry level'},
  {...base,cloudId:'not-authoritative'},
  {...base}
 ];
 const results=runInNewContext(
  'let getPublishedQuickOptions=null,getPublishedAlertOptions=null;\n'+vacancyExpiry+published+matcher+
  '\nconst snapshot=getPublishedAlertOptions(); ({snapshot,matched:matches(preferences,snapshot.items,true),samples:matches(preferences)})',
  {catalog,preferences:{keyword:'engineer',industry:'Construction',location:'Phnom Penh',experience:'2–5 years'},active:()=>[{...base,title:'Sample Engineer'}],title:j=>j.title,place:j=>j.location}
 );
 assert.equal(results.snapshot.items.length,4);
 assert.equal(results.matched.length,1);
 assert.equal(results.matched[0].title,'Site Engineer');
 assert.equal(results.samples.length,1);
 assert.equal(results.samples[0].title,'Sample Engineer');
 assert.equal(results.snapshot.truncated,false);
});
test('device results stay distinct from published results and delivery remains gated',()=>{
 assert.match(html,/Loaded published matches/);
 assert.match(html,/current sample matches/);
 assert.match(html,/const candidateCloudAlertsReleased=false;/);
 assert.match(html,/if\(!row\.paused\)\{/);
 assert.match(html,/published\.truncated/);
});
