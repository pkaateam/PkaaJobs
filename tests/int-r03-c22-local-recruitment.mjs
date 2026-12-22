// Independent C22 WSL2-only runtime, derived from C20. No hosted service or CI identity.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {release} from 'node:os';
import {runLocalNative} from './int-r03-c22-local-native.mjs';
import {authorizeRuntime,validateTopology,validateStatus,network,uuid} from './int-r03-c22-wsl-guard.mjs';
const [statusPath,container]=process.argv.slice(2);
const env=process.env, revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
authorizeRuntime(env,revision,release(),container);
assert.equal(env.PK_C22_DB_ID,container);
assert.equal(execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim(),'','Clean exact committed source required');
assert.ok(statusPath);
const status=JSON.parse(readFileSync(statusPath,'utf8'));validateStatus(status);
const dockerEnv={PATH:env.PATH,HOME:env.HOME};
const docker=(args,input)=>execFileSync('docker',args,{env:dockerEnv,input,timeout:30000,maxBuffer:8*1024*1024,stdio:['pipe','pipe','pipe']});
assert.ok(statSync('/var/run/docker.sock').isSocket());
assert.equal(docker(['context','show']).toString().trim(),'default');
const ctx=JSON.parse(docker(['context','inspect','default']).toString());
assert.equal(ctx.length,1);assert.equal(ctx[0].Endpoints.docker.Host,'unix:///var/run/docker.sock');
assert.equal(docker(['ps','--filter','network='+network,'--filter','name=supabase_db_','--format','{{.ID}}']).toString().trim(),container);
const net=JSON.parse(docker(['network','inspect',network]).toString());
assert.equal(net.length,1);
assert.deepEqual(docker(['ps','-aq','--no-trunc']).toString().trim().split('\n').sort(),Object.keys(net[0].Containers).sort());
validateTopology(net[0],JSON.parse(docker(['inspect',...Object.keys(net[0].Containers)]).toString()),env.PK_C22_NETWORK_ID,container);
const sql=q=>docker(['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],q).toString().trim();
const id=x=>{assert.match(x,uuid);return "'"+x+"'::uuid";};
const marker=env.PK_LOCAL_DB_MARKER;
const owned=()=>assert.equal(sql("select current_database(),current_user,(select count(*) from private.pkaajobs_local_acceptance_marker where singleton and marker="+id(marker)+")"),'postgres|postgres|1');
owned();
const names=['applications','application_status_history','application_documents','jobs','companies','user_roles','notification_preferences','profiles','notifications'];
for(const n of names){assert.equal(sql('select count(*) from public.'+n),'0');assert.equal(sql("select relrowsecurity from pg_class where oid='public."+n+"'::regclass"),'t');}
assert.equal(sql("select count(*) from auth.users"),'0');
assert.equal(sql("select count(*) from storage.objects where bucket_id='application-documents'"),'0');
assert.equal(sql("select count(*) from storage.buckets where id='application-documents' and public=false"),'1');
const app=randomUUID(),job=randomUUID(),company=randomUUID(),accounts=[],sessions=new Set();
let path=null,archive=null,phase='setup',failure=false,cleanupFailed=false;
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n','ascii');
async function req(route,{method='GET',token=status.ANON_KEY,key=status.ANON_KEY,body,bytes=false,prefer='return=representation'}={}){
 const url=new URL(route,'http://127.0.0.1:54321');
 assert.equal(url.origin,'http://127.0.0.1:54321');assert.match(url.pathname,/^\/(auth|rest|storage)\/v1\//);
 const response=await fetch(url,{method,headers:{apikey:key,Authorization:'Bearer '+token,Prefer:prefer,...(body===undefined?{}:{'Content-Type':bytes?'application/pdf':'application/json'})},body:body===undefined?undefined:bytes?body:JSON.stringify(body),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)});
 const buffer=Buffer.from(await response.arrayBuffer());let data;try{data=JSON.parse(buffer.toString());}catch{data=null;}
 return {ok:response.ok,status:response.status,data,buffer};
}
async function account(role){
 owned();const email='pkaa-ai-candidate-'+randomUUID()+'@example.invalid',password=randomBytes(32).toString('hex')+'aA1!';
 const r=await req('/auth/v1/admin/users',{method:'POST',key:status.SERVICE_ROLE_KEY,token:status.SERVICE_ROLE_KEY,body:{email,password,email_confirm:true}});
 assert.ok(r.ok);const a={id:r.data.id??r.data.user?.id,email,password};id(a.id);accounts.push(a);
 assert.ok(['candidate','employer'].includes(role));
 sql('delete from public.user_roles where user_id='+id(a.id)+" and role<>'"+role+"'; insert into public.user_roles(user_id,role) values ("+id(a.id)+", '"+role+"') on conflict(user_id,role) do nothing;");
 assert.equal(sql('select role from public.user_roles where user_id='+id(a.id)),role);
 return a;
}
async function login(a){
 const r=await req('/auth/v1/token?grant_type=password',{method:'POST',body:{email:a.email,password:a.password}});
 assert.equal(r.status,200);assert.equal(r.data.user.id,a.id);assert.ok(r.data.access_token);sessions.add(r.data.access_token);return r.data.access_token;
}
async function logout(t){const r=await req('/auth/v1/logout?scope=local',{method:'POST',token:t});assert.ok(r.ok);sessions.delete(t);}
const route='/rest/v1/applications?id=eq.'+app+'&select=id,applicant_id,status,jobs(title,companies(owner_id)),application_documents(owner_id,storage_path)';
const history='/rest/v1/application_status_history?application_id=eq.'+app+'&select=old_status,new_status,changed_by&order=created_at.asc,id.asc';
const prefRoute=a=>'/rest/v1/notification_preferences?user_id=eq.'+a.id+'&select=user_id,email_enabled,push_enabled,in_app_enabled';
async function setPreferences(a,token){
 const r=await req('/rest/v1/notification_preferences',{method:'POST',token,prefer:'return=representation,resolution=merge-duplicates',body:{user_id:a.id,email_enabled:false,push_enabled:false,in_app_enabled:false}});
 assert.ok(r.ok);assert.equal(r.data.length,1);
}
async function verifyPreferences(a,token,outsider){
 const r=await req(prefRoute(a),{token});assert.equal(r.status,200);assert.deepEqual(r.data,[{user_id:a.id,email_enabled:false,push_enabled:false,in_app_enabled:false}]);
 for(const t of [outsider,status.ANON_KEY]){const x=await req(prefRoute(a),{token:t});assert.ok([401,403,404].includes(x.status)||(x.status===200&&Array.isArray(x.data)&&x.data.length===0));}
 const denied=await req(prefRoute(a),{method:'PATCH',token:outsider,body:{email_enabled:false}});assert.ok([401,403,404].includes(denied.status)||(denied.status===200&&Array.isArray(denied.data)&&denied.data.length===0));
 const confirm=await req(prefRoute(a),{token});assert.deepEqual(confirm.data,r.data);
}
const snapshot=()=>sql("select jsonb_build_object('applications',(select coalesce(jsonb_agg(to_jsonb(a) order by id),'[]'::jsonb) from public.applications a),'history',(select coalesce(jsonb_agg(to_jsonb(h) order by id),'[]'::jsonb) from public.application_status_history h),'documents',(select coalesce(jsonb_agg(to_jsonb(d) order by id),'[]'::jsonb) from public.application_documents d),'preferences',(select coalesce(jsonb_agg(to_jsonb(p) order by user_id),'[]'::jsonb) from public.notification_preferences p))");
const structure=()=>sql("select jsonb_agg(jsonb_build_object('relation',c.relname,'rls',c.relrowsecurity,'acl',c.relacl,'constraints',(select jsonb_agg(pg_get_constraintdef(k.oid) order by k.conname) from pg_constraint k where k.conrelid=c.oid),'policies',(select jsonb_agg(to_jsonb(p) order by p.policyname) from pg_policies p where p.schemaname='public' and p.tablename=c.relname)) order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('applications','application_status_history','application_documents','notification_preferences')");
async function verify(candidate,employer,outsider){
 for(const token of [candidate,employer]){const r=await req(route,{token});assert.equal(r.status,200);assert.equal(r.data.length,1);assert.equal(r.data[0].id,app);assert.equal(r.data[0].status,'reviewing');assert.equal(r.data[0].application_documents[0].storage_path,path);
 const h=await req(history,{token});assert.equal(h.status,200);assert.deepEqual(h.data.map(x=>x.new_status),['submitted','reviewing']);
 const file=await req('/storage/v1/object/authenticated/application-documents/'+path,{token});assert.ok(file.ok);assert.equal(hash(file.buffer),hash(blob));}
 for(const token of [outsider,status.ANON_KEY]){for(const url of [route,history]){const r=await req(url,{token});assert.ok([401,403,404].includes(r.status)||(r.status===200&&Array.isArray(r.data)&&r.data.length===0));}const file=await req('/storage/v1/object/authenticated/application-documents/'+path,{token});assert.ok([400,401,403,404].includes(file.status));}
}
try{
 phase='owned loopback API marker binding';
 let bound=false;
 for(let i=0;i<30;i++){
  const result=await req('/rest/v1/rpc/pkaa_c22_marker_probe',{method:'POST',token:status.SERVICE_ROLE_KEY,key:status.SERVICE_ROLE_KEY,body:{}});
  if(result.status===200){assert.equal(result.data,marker);bound=true;break;}
  await new Promise(r=>setTimeout(r,500));
 }
 assert.ok(bound);
 const denied=await req('/rest/v1/rpc/pkaa_c22_marker_probe',{method:'POST',body:{}});
 assert.ok([401,403,404].includes(denied.status));
 owned();
 console.log('PASS owned loopback API and physical PostgreSQL marker binding');
 const candidate=await account('candidate'),employer=await account('employer'),other=await account('candidate');
 owned();
 // Seed ONLY the isolated fixture; this does not test or alter employer approval.
 sql("insert into public.companies(id,owner_id,name,verification_status) values ("+id(company)+","+id(employer.id)+",'Synthetic C20 company','verified');insert into public.jobs(id,company_id,created_by,title,description,status,expires_at) values ("+id(job)+","+id(company)+","+id(employer.id)+",'Synthetic C20 vacancy','Synthetic only','approved',now()+interval '1 day');");
 phase='real login and private PDF upload';
 const c=await login(candidate),e=await login(employer),o=await login(other);
 path=candidate.id+'/'+app+'/cv.pdf';
 const upload=await req('/storage/v1/object/application-documents/'+path,{method:'POST',token:c,body:blob,bytes:true});assert.ok(upload.ok);
 phase='real persistent application and employer status update';
 const submit=await req('/rest/v1/rpc/submit_application_with_cv',{method:'POST',token:c,body:{p_job_id:job,p_application_id:app,p_cover_letter:'Synthetic C20 tracking only'}});
 assert.equal(submit.status,200);assert.equal(submit.data,app);
 const review=await req('/rest/v1/applications?id=eq.'+app,{method:'PATCH',token:e,body:{status:'reviewing'}});assert.equal(review.status,200);assert.equal(review.data.length,1);assert.equal(review.data[0].status,'reviewing');
 await verify(c,e,o);await setPreferences(candidate,c);await verifyPreferences(candidate,c,o);await logout(c);await logout(e);await logout(o);
 phase='native full host Auth and participant tracking';
 const browserActor=(a,role,expectRows)=>({...a,role,expectRows,app});
 await runLocalNative({key:status.ANON_KEY,first:browserActor(candidate,'candidate',true),second:browserActor(employer,'employer',true)});
 await runLocalNative({key:status.ANON_KEY,first:browserActor(candidate,'candidate',true),second:browserActor(other,'candidate',false)});
 console.log('PASS actual full-page browser login, candidate and employer tracking, unrelated candidate isolation and logout');
 const c2=await login(candidate),e2=await login(employer),o2=await login(other);await verify(c2,e2,o2);await verifyPreferences(candidate,c2,o2);
 console.log('PASS real preference persistence and unrelated owner denial');
 console.log('PASS real application persistence, participant history, private PDF, unrelated access denial and fresh authentication');
 phase='verified PostgreSQL data archive and restoration';
 owned();const before=snapshot(),schema=structure();assert.equal(JSON.parse(before).applications.length,1);assert.equal(JSON.parse(before).history.length,2);assert.equal(JSON.parse(before).documents.length,1);
 archive=docker(['exec',container,'pg_dump','-U','postgres','-d','postgres','-Fc','--data-only','-t','public.applications','-t','public.application_status_history','-t','public.application_documents','-t','public.notification_preferences']);
 assert.equal(archive.subarray(0,5).toString(),'PGDMP');const checksum=hash(archive);
 const toc=docker(['exec','-i',container,'pg_restore','--list'],archive).toString();for(const n of ['applications','application_status_history','application_documents','notification_preferences'])assert.ok(toc.includes('TABLE DATA public '+n+' '));
 const corrupt=Buffer.from(archive);corrupt.fill(0,0,16);assert.notEqual(hash(corrupt),checksum);assert.throws(()=>docker(['exec','-i',container,'pg_restore','--list'],corrupt));corrupt.fill(0);
 owned();assert.equal(snapshot(),before);assert.equal(structure(),schema);assert.equal(hash(archive),checksum);
 sql('delete from public.applications where id='+id(app)+';delete from public.notification_preferences;');assert.equal(sql('select count(*) from public.applications'),'0');assert.equal(sql('select count(*) from public.notification_preferences'),'0');
 assert.equal(hash(archive),checksum);docker(['exec','-i',container,'pg_restore','-U','postgres','-d','postgres','--data-only','--exit-on-error','--single-transaction'],archive);
 assert.equal(snapshot(),before);assert.equal(structure(),schema);await verify(c2,e2,o2);await verifyPreferences(candidate,c2,o2);
 await logout(c2);await logout(e2);await logout(o2);
 console.log('PASS physical PostgreSQL data archive restoration, exact records and unchanged RLS/ACL/constraints, post-restore access');
}catch{failure=true;console.error('FAIL C22 disposable runtime phase: '+phase);}
finally{
 archive?.fill(0);
 try{
  owned();
  if(accounts.length===0&&!path){console.log('PASS no synthetic account or application writes occurred');}
  for(const token of [...sessions])await logout(token);
  if(path){const r=await req('/storage/v1/object/application-documents',{method:'DELETE',key:status.SERVICE_ROLE_KEY,token:status.SERVICE_ROLE_KEY,body:{prefixes:[path]}});assert.ok(r.ok);assert.equal(sql("select count(*) from storage.objects where bucket_id='application-documents' and name='"+path+"'"),'0');}
  if(accounts.length)sql('delete from public.applications where id='+id(app)+';delete from public.jobs where id='+id(job)+';delete from public.companies where id='+id(company)+';');
  for(const a of accounts){const r=await req('/auth/v1/admin/users/'+a.id,{method:'DELETE',key:status.SERVICE_ROLE_KEY,token:status.SERVICE_ROLE_KEY});assert.ok(r.ok);}
  for(const n of names)assert.equal(sql('select count(*) from public.'+n),'0');
  assert.equal(sql('select count(*) from auth.users'),'0');assert.equal(sql('select count(*) from auth.sessions'),'0');assert.equal(sql('select count(*) from auth.identities'),'0');
  console.log('PASS synthetic application, history, PDF, fixture accounts and sessions removed');
 }catch{cleanupFailed=true;console.error('FAIL C22 synthetic cleanup; destroy owned disposable stack before further work');}
}
if(failure||cleanupFailed)process.exitCode=1;
