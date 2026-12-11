// Disposable CI only. Never accepts a remote connection string.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
export async function openDisputePhysicalClient(container,review=false){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/develop/adm-r07-dispute-management');
 assert.match(container,/^[a-f0-9]{64}$/);
 const p=spawn('docker',['exec','-i',container,'psql','-X','-At','-U','postgres','-d','pkaa_dispute_fixture','-v','ON_ERROR_STOP=1'],{stdio:['pipe','pipe','pipe']});
 let pending,buffer='',closed=false;
 const done=new Promise(resolve=>p.once('close',(code,signal)=>resolve({code,signal})));
 const fail=()=>{closed=true;if(pending){const q=pending;pending=null;clearTimeout(q.timer);q.reject(Error('Physical dispute connection failed'));}};
 p.on('error',fail);p.on('close',fail);p.stdin.on('error',fail);p.stderr.resume();
 p.stdout.setEncoding('utf8');p.stdout.on('data',chunk=>{buffer+=chunk;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);if(!pending)continue;if(line===pending.marker){const q=pending;pending=null;clearTimeout(q.timer);q.resolve(q.lines);}else pending.lines.push(line);}});
 function run(s){if(closed||pending)throw Error('Physical connection unavailable');return new Promise((resolve,reject)=>{const marker='END_'+randomUUID().replaceAll('-','');const timer=setTimeout(()=>{fail();p.kill();},10000);pending={marker,timer,resolve,reject,lines:[]};p.stdin.write(s+';\n\\echo '+marker+'\n');});}
 try{await run(review==='audit'?'set session authorization pkaa_dispute_audit_reader_fixture;set role pkaa_dispute_audit_reader;set standard_conforming_strings=on':review==='reconcile'?'set session authorization pkaa_dispute_reconcile_fixture;set role pkaa_dispute_reconcile;set standard_conforming_strings=on':review==='decision'?'set session authorization pkaa_dispute_decision_fixture;set role pkaa_dispute_decision;set standard_conforming_strings=on':review?'set session authorization pkaa_dispute_review_fixture;set role pkaa_dispute_review;set standard_conforming_strings=on':'set session authorization pkaa_dispute_fixture;set role pkaa_dispute_intake;set standard_conforming_strings=on');}catch{p.kill();await done;throw Error('Fixture checkout failed');}
 return {
 async induceFailedTransaction(){
  await run("\\set ON_ERROR_STOP off\nselect 1");
  await run("select 1/0");
  // Keep psql alive in the aborted state until the adapter rejects it.
  // ON_ERROR_STOP remains off only on this disposable contaminated client.
 },
 async query(s,params=[]){
  assert.ok(!s.includes(';'));
  const statement=s.replace(/\$(\d+)/g,(_,n)=>{const v=params[Number(n)-1];assert.equal(typeof v,'string');assert.ok(!/[\u0000\r\n]/.test(v));return "'"+v.replaceAll("'","''")+"'";});
  if(/^select /i.test(statement)){const lines=await run("select coalesce(json_agg(row_to_json(q)),'[]'::json) from ("+statement+") q");assert.equal(lines.length,1);return {rows:JSON.parse(lines[0])};}
  assert.match(statement,/^(begin|commit|rollback)$/);const lines=await run(statement);assert.equal(lines.length,1);return {command:lines[0]};
 },
 async release(discard){if(discard)p.kill();else p.stdin.end();const result=await done;if(!discard)assert.equal(result.code,0);}
 };
}
