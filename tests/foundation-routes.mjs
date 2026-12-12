import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const routes=source.slice(source.indexOf(' const dashboardRoutes='),source.indexOf(' // Supabase implicit recovery'));
const roles=source.slice(source.indexOf(' let roleSyncRevision='),source.indexOf('\n }',source.indexOf(' async function syncAccountRoles'))+3);
const helpers=['hasVerifiedRole','canApplyAsCandidate','canPostAsEmployer'].map(name=>source.split('\n').find(line=>line.startsWith('function '+name+'('))).join('\n');
assert.match(source,/status\('Signed in as '\+account.user.email\);\s*if\(dashboardRoutes.has\(location.hash\)\)await navigateDashboard\(false\)/);
function fixture(hash){
 const nodes={},events={};
 const el=id=>nodes[id]??={hidden:id==='cloudReset',open:false,focus(){this.focused=true},scrollIntoView(){},querySelector(){return this},addEventListener(k,f){events[k]=f},showModal(){this.open=true},close(){this.open=false;events.close()}};
 const c={el,location:{hash,pathname:'/',search:''},history:{replaceState(){c.location.hash=''}},window:{addEventListener(k,f){events[k]=f}},currentUser:null,account:null,sessionGeneration:0,lockLocalAdmin(){},updateAuthUI(){},status(s){c.message=s},tr:s=>s,openAdministratorCenter(){c.admin=true;return true}};
 runInNewContext([helpers,roles,routes].join('\n'),c);
 function login(role){
   c.account={user:{id:'owner'}};
   c.currentUser={id:'owner',email:'test@example.invalid',role:'admin',verifiedRoles:[role],rolesVerified:true};
   c.api=async path=>{assert.equal(path,'/rest/v1/user_roles?select=role&user_id=eq.owner');return [{role}]};
 }
 return {c,login,events,el};
}
for(const role of ['candidate','employer','admin']){
 const {c,el,login,events}=fixture('#/'+role);
 await c.navigateDashboard(false);
 assert.ok(el('cloudEmail').focused);
 login(role);
 await c.navigateDashboard(false);
 assert.ok(role==='admin'?c.admin:el(role+'Dashboard').open);
 c.account=null;events['pkaa-business-auth-change']();
 assert.equal(c.location.hash,'');
 assert.equal(el(role+'Dashboard').open,false);
 const denied=fixture('#/'+role);
 denied.login(role);
 denied.c.api=async()=>[{role:role==='candidate'?'employer':'candidate'}];
 await denied.c.navigateDashboard();
 assert.match(denied.c.message,/could not be verified/);
 assert.ok(!denied.c.admin&&!denied.el(role+'Dashboard').open);
}
for(const hash of ['','#/admin?next=https://example.invalid','#type=recovery','#/unknown']){
 const {c,el}=fixture(hash);
 await c.navigateDashboard();
 assert.equal(el('pkaiTools').open,false);
}
for(const change of ['back','logout','close','error']){
 const {c,el,login,events}=fixture('#/candidate');
 login('candidate');
 let finish;
 c.api=()=>new Promise(resolve=>finish=resolve);
 const pending=c.navigateDashboard();
 if(change==='back'){c.location.hash='';events.hashchange()}
 if(change==='logout'){c.sessionGeneration++;c.account=null;events['pkaa-business-auth-change']()}
 if(change==='close')events.close();
 finish(change==='error'?null:[{role:'candidate'}]);
 await pending;
 assert.equal(el('candidateDashboard').open,false);
}
console.log('PASS guest sign-in, role checks, session reset, navigation races, invalid roles and callback isolation');
