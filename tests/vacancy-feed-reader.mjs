import assert from 'node:assert/strict';
import {createVacancyFeedReader,publicFeedIPv4} from '../server/proposals/vacancy-feed-reader.mjs';
for(const ip of ['0.0.0.0','127.0.0.1','10.1.2.3','169.254.169.254','172.16.0.1','192.168.1.1','100.64.0.1','198.18.0.1','192.0.2.1','198.51.100.1','203.0.113.1','224.1.1.1','::1','::ffff:127.0.0.1'])assert.equal(publicFeedIPv4(ip),false,ip);
assert.equal(publicFeedIPv4('93.184.216.34'),true);
const source={sourceId:'fixture',origin:'https://jobs.example',feedUrl:'https://jobs.example/feed.json',permissionReference:'fixture-only',permissionThrough:'2026-12-31',importAllowed:true,retrievalAllowed:true};
let current={...source},allowed=true,ips=['93.184.216.34'],calls=0,revoke=false;
const row={externalId:'1',sourceUrl:'https://jobs.example/1',title:'工程师',company:'Example',location:'Phnom Penh',closingDate:'2026-12-31',sourceId:'spoof',private:'secret'};
let body=JSON.stringify({vacancies:[row,row]});
const deps={loadAuthorizedSource:async()=>({...current}),verifyPermission:async()=>allowed,resolveHost:async()=>ips,now:()=>Date.parse('2026-12-03T00:00:00Z'),transport:async({url,ip,signal})=>{assert.equal(url.href,source.feedUrl);assert.equal(ip,'93.184.216.34');assert.equal(signal.aborted,false);calls++;if(revoke)current.retrievalAllowed=false;return body;}};
await assert.rejects(createVacancyFeedReader(deps)('fixture'));
const run=createVacancyFeedReader({...deps,enabled:true});
allowed=false;await assert.rejects(run('fixture'));allowed=true;
ips=['93.184.216.34','127.0.0.1'];await assert.rejects(run('fixture'));ips=['93.184.216.34'];
current.feedUrl='https://evil.example/feed.json';await assert.rejects(run('fixture'));current={...source};
assert.equal(calls,0);
const result=await run('fixture');assert.deepEqual(result.results.map(r=>r.status),['pending-review','duplicate']);assert.equal(result.rows[0].sourceId,'fixture');assert.equal(result.rows[0].private,undefined);assert.equal(result.persisted,false);assert.equal(result.publicationEnabled,false);
body='x'.repeat(524289);await assert.rejects(run('fixture'));
body=JSON.stringify({vacancies:Array(201).fill(row)});await assert.rejects(run('fixture'));
body=JSON.stringify({vacancies:[row]});revoke=true;await assert.rejects(run('fixture'));
console.log('PASS disabled feed reader, permission checks, public IPv4 policy, bounded schema and revocation fixtures; no live network');

// Fail closed immediately before transport; never perform live network I/O.
current={...source};revoke=false;allowed=true;const previousCalls=calls;
for(const guard of [async()=>false,async()=>undefined,async()=>{throw Error('fixture denied');}]){
 await assert.rejects(createVacancyFeedReader({...deps,enabled:true,beforeTransport:guard})('fixture'));
 assert.equal(calls,previousCalls);
}
let authorized=0;
const admitted=await createVacancyFeedReader({...deps,enabled:true,beforeTransport:async config=>{assert.ok(Object.isFrozen(config));assert.equal(config.sourceId,'fixture');authorized++;return true;}})('fixture');
assert.equal(authorized,1);assert.equal(calls,previousCalls+1);assert.equal(admitted.publicationEnabled,false);
console.log('PASS final transport guard denial and explicit authorization');
