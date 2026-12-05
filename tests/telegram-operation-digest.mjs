import assert from 'node:assert/strict';
import {telegramOperationDigest as digest} from '../server/proposals/telegram-operation-digest.mjs';
const userId='00000000-0000-4000-8000-000000000001',sessionId='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003';
const scope={userId,sessionId,role:'candidate'};
const link={...scope,operation:'link',telegramUserId:'123456',replayKey:'a'.repeat(64),authDate:1796256000};
const unlink={...scope,operation:'unlink'};
const preferences={...scope,operation:'preferences',enabled:true,locale:'km'};
const cases=[link,unlink,preferences,{...link,telegramUserId:'9007199254740991'},{...link,authDate:0},{...link,authDate:999999999999},{...link,replayKey:'b'.repeat(64)},{...link,userId:other},{...link,sessionId:other},{...link,role:'employer'},...['en','km','zh'].flatMap(locale=>[true,false].map(enabled=>({...scope,operation:'preferences',locale,enabled}))).filter(v=>v.locale!=='km'||!v.enabled)];
assert.equal(new Set(cases.map(digest)).size,cases.length);
for(const v of cases){assert.match(digest(v),/^[0-9a-f]{64}$/);assert.equal(digest(Object.fromEntries(Object.entries(v).reverse())),digest(v));}
for(const v of [null,[],{...scope,operation:'unknown'},{...unlink,role:'admin'},{...unlink,userId:'00000000-0000-4000-8000-00000000000A'},{...unlink,enabled:false},{...link,telegramUserId:'01'},{...link,telegramUserId:'9007199254740992'},{...link,telegramUserId:123},{...link,replayKey:'A'.repeat(64)},{...link,authDate:-1},{...link,authDate:1.5},{...link,authDate:1000000000000},{...preferences,enabled:1},{...preferences,locale:'fr'}])assert.throws(()=>digest(v));
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const args=v=>[quote(v.userId)+'::uuid',quote(v.sessionId)+'::uuid',quote(v.role),quote(v.operation),v.telegramUserId??'null',v.replayKey?quote(v.replayKey):'null',v.authDate??'null',v.enabled===undefined?'null':String(v.enabled),v.locale?quote(v.locale):'null'].join(',');
if(process.argv.includes('--emit-sql')){
 console.log('DO $parity$ BEGIN');
 for(const v of cases)console.log("IF private.telegram_operation_digest("+args(v)+") IS DISTINCT FROM "+quote(digest(v))+" THEN RAISE EXCEPTION 'Telegram digest parity mismatch'; END IF;");
 for(const v of [{...link,telegramUserId:'9007199254740992'},{...link,authDate:-1},{...link,replayKey:'A'.repeat(64)},{...unlink,enabled:true},{...preferences,locale:'fr'},{...unlink,role:'admin'}])console.log("BEGIN PERFORM private.telegram_operation_digest("+args(v)+"); RAISE EXCEPTION 'Invalid digest accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;");
 console.log('END $parity$;');
}else console.log('PASS Telegram operation digest synthetic regression tests');
