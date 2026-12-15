import test from 'node:test';
import assert from 'node:assert/strict';
import {createSupabaseCredentialVerifier,createDisposableSupabaseCredentialVerifier} from '../server/proposals/supabase-credential-verifier.mjs';
import {createSupabaseVerifiedLocalAdvisory} from '../server/proposals/ai-supabase-runtime.mjs';
const auth={getClaims:async()=>({error:true}),getUser:async()=>({error:true})};
test('hosted verifier rejects loopback and arbitrary issuers',()=>{
 for(const issuer of ['http://127.0.0.1:54321/auth/v1','https://example.invalid/auth/v1','https://fixture.supabase.co/auth/v1/'])assert.throws(()=>createSupabaseCredentialVerifier({auth,issuer}),/Trusted Auth/);
 assert.equal(typeof createSupabaseCredentialVerifier({auth,issuer:'https://fixture.supabase.co/auth/v1'}),'function');
});
test('disposable verifier requires explicit fixture opt-in',()=>{
 const old=process.env.PK_AI_AUTH_OPT_IN;delete process.env.PK_AI_AUTH_OPT_IN;
 try{assert.throws(()=>createDisposableSupabaseCredentialVerifier({auth,issuer:'http://127.0.0.1:54321/auth/v1'}),/Disposable Auth/);}
 finally{if(old!==undefined)process.env.PK_AI_AUTH_OPT_IN=old;}
});
test('hosted composition disabled by default',async()=>{
 let calls=0;const advise=createSupabaseVerifiedLocalAdvisory({connect:async()=>{calls++;throw Error('unexpected');}});
 assert.deepEqual(await advise('synthetic',{}),{status:'unavailable',advice:null});assert.equal(calls,0);
});
test('enabled composition denies unverified credential before acquisition',async()=>{
 let calls=0;const advise=createSupabaseVerifiedLocalAdvisory({enabled:true,auth,issuer:'https://fixture.supabase.co/auth/v1',connect:async()=>{calls++;}});
 assert.deepEqual(await advise('a.b.c',{}),{status:'unavailable',advice:null});assert.equal(calls,0);
});
