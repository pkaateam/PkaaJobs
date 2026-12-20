// Disposable CI psql adapter only. Never use for production queries or credentials.
// One physical connection per checkout; executes actual SQL, not mock rows.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {isUxR58RecoveryRuntime} from './ux-r20-disposable-branch.mjs';
import {isCanR07IntegratedRuntime} from './can-r07-runtime-context.mjs';
const literal=v=>{
 if(v===null)return 'NULL';
 // Preserve typed boolean parameters for disposable preference transactions.
 if(typeof v==='boolean')return v?'TRUE':'FALSE';
 if(Number.isSafeInteger(v))return String(v);
 if(Array.isArray(v))return 'ARRAY['+v.map(literal).join(',')+']';
 if(typeof v==='string'&&!/[\u0000\r\n]/.test(v))return "'"+v.replaceAll("'","''")+"'";
 throw Error('Invalid synthetic fixture parameter');
};
export function assertDisposableCommunicationBranch(ref,env=process.env){
 assert.ok(['refs/heads/develop/build-006-authentication','refs/heads/develop/adm-r01-control-center'].includes(ref)||isCanR07IntegratedRuntime(ref,env)||isUxR58RecoveryRuntime(ref,env),'Unapproved disposable communication branch');
}
export async function connectFixturePsql(container,kind,{localMarker=null,localPassword=null}={}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 const local=localMarker!==null;
 assert.match(container,local?/^[a-f0-9]{12}$/:/^[a-f0-9]{64}$/);
 if(local){
  assertDisposableCommunicationBranch(process.env.GITHUB_REF);
  assert.match(localMarker,/^[0-9a-f-]{36}$/);
  assert.equal(localMarker,process.env.PK_LOCAL_DB_MARKER);
 }
 const roles={
  telegramAccount:['pkaa_fixture_tg_account_adapter','pkaa_telegram_account'],
  participant:['pkaa_fixture_comm_participant','pkaa_communication_participant'],
  moderator:['pkaa_fixture_comm_moderator','pkaa_communication_moderator'],
  authorityRevoke:['pkaa_fixture_tg_authority_revoke','pkaa_telegram_authority_revoke'],
  authorityReceipt:['pkaa_fixture_tg_authority_receipt','pkaa_telegram_authority_receipt'],
  authorityReserve:['pkaa_fixture_tg_authority_reserve','pkaa_telegram_authority_reserve']
 };
 assert.ok(Object.hasOwn(roles,kind));
 assert.ok(!local||['participant','moderator','telegramAccount'].includes(kind),'Authority fixtures are standalone only');
 const [loginName,capabilityName]=roles[kind];
 // Local Supabase must use a dedicated login, never privileged impersonation.
 if(local)assert.match(localPassword??'',/^[a-f0-9]{64}$/,'Dedicated disposable login required');
 else assert.equal(localPassword,null,'Local credentials not permitted for standalone fixture');
 const direct=local;
 if(direct){
  assert.match(localPassword,/^[a-f0-9]{64}$/);
  // Marker verification runs on a separate privileged fixture connection,
  // never by granting marker access to the restricted login.
  const count=execFileSync('docker',['exec','-i',container,'psql','-X','-At','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:"select count(*) from private.pkaajobs_local_acceptance_marker where singleton and marker="+literal(localMarker)+"::uuid;\n",encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:5000}).trim();
  assert.equal(count,'1','Local communication database marker mismatch');
 }
 const child=spawn('docker',['exec','-i',...(direct?['-e','PGPASSWORD']:[]),container,'psql','-X','-At',...(direct?['-h','127.0.0.1','-w']:[]),'-U',direct?loginName:'postgres','-d',local?'postgres':'pkaa_communication_fixture','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{stdio:['pipe','pipe','pipe'],...(direct?{env:{PATH:process.env.PATH,HOME:process.env.HOME,PGPASSWORD:localPassword}}:{})});
 let pending=null,buffer='',closed=false;
 const done=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
 child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{
  buffer+=chunk;
  let i;while((i=buffer.indexOf('\n'))>=0){
   const line=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);
   if(!pending)continue;
   if(line===pending.marker){const p=pending;pending=null;clearTimeout(p.timer);p.resolve(p.lines);}
   else pending.lines.push(line);
  }
 });
 // Emit only fixed operation names and SQLSTATEs; never raw provider text,
 // SQL statements, parameters, credentials, identities or message contents.
 let diagnostics='',lastOperation='checkout';
 child.stderr.setEncoding('utf8');
 child.stderr.on('data',chunk=>{
  diagnostics+=chunk;let i;
  while((i=diagnostics.indexOf('\n'))>=0){
   const line=diagnostics.slice(0,i);diagnostics=diagnostics.slice(i+1);
   const match=line.match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/);
   if(match&&local){
    // Classify only allowlisted error categories; never echo raw database text.
    let category='unclassified';
    if(match[1]==='42501'){
     if(/new row violates row-level security policy/i.test(line))category='row-policy';
     else if(/permission denied for (table|relation) application_message_reads\b/i.test(line))category='read-marker-table';
     else if(/permission denied for (table|relation) application_messages\b/i.test(line))category='message-table';
     else if(/permission denied for function mark_application_messages_read\b/i.test(line))category='read-marker-function';
     else if(/permission denied for schema\b/i.test(line)){
      const known=line.match(/permission denied for schema (public|private|auth|extensions|pg_catalog|storage|vault)\s*$/i)?.[1]?.toLowerCase();
      category=known?'schema-'+known:'schema-other';
     }
     else if(/permission denied for (function|table|relation)\b/i.test(line))category='other-object';
     else if(/:\s+Conversation unavailable\s*$/i.test(line))category='conversation-authorization';
     else if(/:\s+Messages unavailable\s*$/i.test(line))category='message-authorization';
    }
    console.error('Local communication database failure kind='+kind+' operation='+lastOperation+' sqlstate='+match[1]+' category='+category);
   }
  }
  if(diagnostics.length>4096)diagnostics='';
 });
 child.stdin.on('error',()=>{});
 const fail=()=>{closed=true;if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error('Fixture database operation failed'));}};
 child.once('error',fail);child.once('close',fail);
 function run(statement){
  if(closed||pending)throw Error('Fixture connection unavailable');
  return new Promise((resolve,reject)=>{
   const marker='DONE_'+randomUUID().replaceAll('-','');
   const timer=setTimeout(()=>{fail();child.kill();},12000);
   pending={marker,lines:[],resolve,reject,timer};child.stdin.write(statement+';\n\\echo '+marker+'\n');
  });
 }
 try{
  if(!direct){lastOperation='fixture-session-authorization';await run("set session authorization "+loginName);}
  lastOperation='login-identity';
  const login=await run("select session_user::text,current_user::text");
  assert.deepEqual(login,[loginName+'|'+loginName],'Dedicated database login identity unconfirmed');
  lastOperation='capability-role';await run("set role "+capabilityName);
  lastOperation='capability-identity';
  const capability=await run("select session_user::text,current_user::text");
  assert.deepEqual(capability,[loginName+'|'+capabilityName],'Dedicated database capability identity unconfirmed');
  lastOperation='connection-configuration';await run("set standard_conforming_strings=on");
 }catch{if(local)console.error('Local communication checkout unconfirmed kind='+kind+' stage='+lastOperation);child.kill();await done;throw Error('Fixture communication checkout unavailable');}
 return {
  async query(source,params=[]){
   if(typeof source!=='string'||source.includes(';')||source.includes('\n')&&params.length)throw Error('Unsupported fixture SQL');
   lastOperation=/^select /i.test(source)?'select':/^insert /i.test(source)?'insert':/^delete /i.test(source)?'delete':/^begin$/i.test(source)?'begin':/^commit$/i.test(source)?'commit':/^rollback$/i.test(source)?'rollback':/^set /i.test(source)?'configuration':'other';
   const operations=[
    ['private.communication_lock_participant_session(','participant-session'],
    ['private.communication_lock_application(','application-lock'],
    ['private.communication_lock_moderator_session(','moderator-session'],
    ['private.communication_lock_report(','report-lock'],
    ['private.can_access_application_message(','participant-access'],
    ['private.record_application_message(','record-message'],
    ['private.communication_message_receipt(','receipt-lookup'],
    ['private.mark_application_messages_read(','mark-read'],
    ['private.application_message_inbox_for_role(','inbox-list'],
    ['private.application_message_report_evidence(','moderation-evidence'],
    ['private.resolve_application_message_report(','moderation-resolution']
   ];
   const named=operations.find(([prefix])=>source.includes(prefix));
   if(named)lastOperation=named[1];
   else if(source.includes('from public.application_messages'))lastOperation='thread-read';
   const text=source.replace(/\$(\d+)/g,(_,n)=>{assert.ok(Number(n)<=params.length);return literal(params[Number(n)-1]);});
   if(/^select /i.test(text)){
    const lines=await run("select coalesce(json_agg(row_to_json(q)),'[]'::json) from ("+text+") q");
    assert.equal(lines.length,1);return {rows:JSON.parse(lines[0])};
   }
   if(/^insert /i.test(text)&&/ returning /i.test(text)){
    const lines=await run("with q as ("+text+") select coalesce(json_agg(row_to_json(q)),'[]'::json) from q");
    assert.equal(lines.length,1);return {rows:JSON.parse(lines[0])};
   }
   assert.match(text,/^(begin|commit|rollback|set |insert |delete )/i);
   const lines=await run(text);assert.equal(lines.length,1);
   return {rows:[],command:lines[0].split(' ')[0]};
  },
  async release(discard){
   if(discard){child.kill();await done;return;}
   // A graceful release must confirm the physical psql process exited
   // normally. Do not report success for an already failed connection.
   child.stdin.end();
   const result=await done;
   if(result.code!==0||result.signal!==null)throw Error('Fixture database release unconfirmed');
  }
 };
}
