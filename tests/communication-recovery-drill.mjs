// Actual review-schema recovery, synthetic PostgreSQL fixture only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
const source='pkaa_communication_fixture',target='pkaa_communication_recovery_fixture';
const relations=['public.application_messages','public.application_message_blocks','public.application_message_reports','public.application_message_report_events','private.application_message_requests','private.application_message_reads','private.application_message_quota','private.communication_admission'];
export function verifyCommunicationRecovery({container,candidate,employer,admin,candidateSession,adminSession,applicationId,requestId}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.match(container,/^[a-f0-9]{64}$/);assert.equal(container,process.env.FIXTURE_CONTAINER);
 for(const v of [candidate,employer,admin,candidateSession,adminSession,applicationId,requestId])assert.match(v,/^[0-9a-f-]{36}$/);
 const run=(args,input)=>execFileSync('docker',['exec','-i',container,...args],{input,timeout:30000,maxBuffer:8*1024*1024,stdio:['pipe','pipe','pipe']});
 const sql=(db,input)=>run(['psql','-X','-qAt','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1'],input).toString().trim();
 const snapshot=db=>sql(db,relations.map(r=>"select '"+r+"',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) from "+r+" t;").join('\n'));
 assert.equal(sql(source,"select count(*) from auth.users where id in ('"+candidate+"','"+employer+"','"+admin+"');"),'3');
 assert.equal(sql(source,'select count(*) from auth.users;'),'3');
 assert.equal(sql(source,"select count(*) from pg_database where datname='"+target+"';"),'0');
 for(const r of ['public.application_messages','public.application_message_report_events','private.application_message_reads'])assert.ok(Number(sql(source,'select count(*) from '+r+';'))>0);
 const before=snapshot(source),hash=b=>createHash('sha256').update(b).digest('hex');
 const t0=performance.now(),dump=run(['pg_dump','-U','postgres','-d',source,'--format=custom']);
 const dumpMs=Math.round(performance.now()-t0),checksum=hash(dump);
 assert.ok(dump.length>0);assert.notEqual(hash(Buffer.concat([dump,Buffer.from('synthetic-corruption')])),checksum);
 const toc=run(['pg_restore','--list'],dump).toString();
 for(const r of relations)assert.ok(toc.includes('TABLE DATA '+r.replace('.',' ')),'Missing recovery relation');
 let created=false;
 try{
  run(['createdb','-U','postgres','-T','template0',target]);created=true;assert.equal(hash(dump),checksum);
  const t1=performance.now();
  run(['pg_restore','-U','postgres','-d',target,'--exit-on-error','--single-transaction'],dump);
  const restoreMs=Math.round(performance.now()-t1),t2=performance.now();
  assert.equal(snapshot(target),before,'Restored communication state mismatch');
  for(const r of relations)assert.equal(sql(target,"select relrowsecurity from pg_class where oid='"+r+"'::regclass;"),'t');
  // Verify all direct table privileges, including non-DML capabilities, after restore.
  for(const role of ['anon','authenticated','service_role'])for(const r of relations)assert.equal(sql(target,"select has_table_privilege('"+role+"','"+r+"','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');"),'f');
  // Restored authorization must not depend on surviving application connections.
  for(const role of ['pkaa_communication_participant','pkaa_communication_moderator']){
   assert.equal(sql(target,"select rolcanlogin or rolsuper or rolbypassrls from pg_roles where rolname='"+role+"';"),'f');
   for(const apiRole of ['anon','authenticated','service_role'])assert.equal(sql(target,"select pg_has_role('"+apiRole+"','"+role+"','MEMBER');"),'f');
  }
  for(const role of ['pkaa_communication_participant','pkaa_communication_moderator'])assert.equal(sql(target,"select has_table_privilege('"+role+"','private.communication_admission','SELECT,INSERT,UPDATE,DELETE');"),'f');
  const scope=(actor,sid,role)=>"begin;set local role pkaa_communication_"+(role==='admin'?'moderator':'participant')+";select set_config('request.jwt.claims','"+JSON.stringify({sub:actor,session_id:sid,role:'authenticated',is_anonymous:false})+"',true);select set_config('request.jwt.claim.sub','"+actor+"',true);";
  const receipt=JSON.parse(sql(target,scope(candidate,candidateSession,'candidate')+"select private.communication_message_receipt('"+candidateSession+"','candidate','"+applicationId+"','"+requestId+"');rollback;").split('\n').at(-1));
  assert.equal(receipt.status,'recorded');assert.equal(receipt.applicationId,applicationId);assert.equal(receipt.requestId,requestId);assert.equal(receipt.deliveryConfirmed,false);assert.equal(receipt.readConfirmed,false);
  assert.ok(sql(target,scope(admin,adminSession,'admin')+"select private.communication_admit_moderator('"+adminSession+"','application-moderation-evidence');rollback;").endsWith('f'));
  assert.throws(()=>sql(target,"begin;set local role authenticated;select count(*) from public.application_messages;rollback;"));
  assert.throws(()=>sql(target,"begin;set local role pkaa_communication_participant;select count(*) from private.communication_admission;rollback;"));
  assert.equal(snapshot(target),before);assert.equal(snapshot(source),before);
  console.log('PASS actual communication schema dump/restore: eight relation fingerprints, RLS and direct-access denial, recorded receipt and quota preserved; archive_bytes='+dump.length+' dump_ms='+dumpMs+' restore_ms='+restoreMs+' verification_ms='+Math.round(performance.now()-t2)+' scope=synthetic-only');
 }finally{if(created)run(['dropdb','-U','postgres',target]);}
 assert.equal(sql(source,"select count(*) from pg_database where datname='"+target+"';"),'0');
}
