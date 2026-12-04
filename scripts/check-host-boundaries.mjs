// Read-only hosting checks. Run only against an authorized PkaaJobs origin.
import {pathToFileURL} from 'node:url';
const paths = Object.freeze([
  '/database/review/business-administration.sql',
  '/tests/local-backup-restore.sh',
  '/server/proposals/business-administration-router.mjs',
  '/.git/config',
  '/.github/workflows/auth-verification.yml',
  '/docs/final-release-acceptance.md',
  '/scripts/package-preview.mjs',
  '/.env',
  '/.env.local',
  '/database/reference/foundation-current-environment.json',
  '/server/proposals/supabase-credential-verifier.mjs',
  '/tests/local-fixture-provisioning.mjs',
  '/server/proposals/recruitment-admin-router.mjs',
  '/server/proposals/integrated-communication.mjs',
  '/server/proposals/vacancy-sync-recovery.mjs',
  '/client/proposals/recruitment-admin-bootstrap.mjs',
  '/client/proposals/application-communication-mount.mjs',
  '/client/proposals/vacancy-source-health-view.mjs',
  '/tests/communication-db-concurrency.mjs',
  '/database/review/communication-admission.sql',
  '/server/proposals/communication-admission.mjs',
  '/server/proposals/telegram-founder-bot.mjs',
  '/server/proposals/telegram-founder-github-summary.mjs',
  '/server/proposals/telegram-intent.mjs',
  '/tests/telegram-founder-bot.mjs',
  '/tests/telegram-founder-github-summary.mjs',
  '/tests/telegram-intent.mjs'
]);
function validateOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash)
    throw new Error('An explicit HTTPS root origin is required');
  return url.origin;
}
// Conservative restricted-preview policy, not a general HTTP cache parser.
// Allow only the explicit no-store baseline plus common non-cacheable directives.
function restrictedCacheControl(value){
 const directives=(value||'').toLowerCase().split(',').map(x=>x.trim());
 return directives.filter(x=>x==='no-store').length===1 &&
  directives.every(x=>/^(?:no-store|no-cache|private|must-revalidate|proxy-revalidate|max-age\s*=\s*0|s-maxage\s*=\s*0)$/.test(x));
}
export function observePreviewHeaders(headers){
 return {
          nosniff: headers.get('x-content-type-options')?.toLowerCase() === 'nosniff',
          hsts: /(?:^|;)\s*max-age\s*=\s*[1-9]\d*/i.test(headers.get('strict-transport-security') || ''),
          framePolicyPresent: Boolean(headers.get('x-frame-options') ||
            /(?:^|;)\s*frame-ancestors\s+/i.test(headers.get('content-security-policy') || '')),
          referrerPolicyPresent: Boolean(headers.get('referrer-policy')),
          // An enforced CSP frame-ancestors directive can take precedence over XFO.
          // Conservatively require every declared directive to deny all ancestors.
          denyFraming: headers.get('x-frame-options')?.trim().toLowerCase() === 'deny' &&
            (headers.get('content-security-policy') || '').split(/[;,]/)
              .map(x=>x.trim()).filter(x=>/^frame-ancestors(?:\s|$)/i.test(x))
              .every(x=>/^frame-ancestors\s+'none'$/i.test(x)),
          noReferrer: headers.get('referrer-policy')?.trim().toLowerCase() === 'no-referrer',
          noStore: restrictedCacheControl(headers.get('cache-control')),
          // The restricted static preview must not issue cookies or report a
          // positive cache age on either HTML route. Record booleans only.
          noResponseCookie: !headers.has('set-cookie'),
          noPositiveCacheAge: !headers.has('age') ||
            /^0+$/.test(headers.get('age').trim()),
          // Reject conflicting indexing directives even when noindex is present.
          noIndex: (()=>{const directives=(headers.get('x-robots-tag')||'').toLowerCase().split(',').map(x=>x.trim());return directives.includes('noindex')&&directives.every(x=>['noindex','nofollow','noarchive','nosnippet','noimageindex','notranslate','none'].includes(x));})(),
          restrictedPermissions: ['camera','microphone','geolocation','payment','usb'].every(feature => {
            const directives = (headers.get('permissions-policy') || '').split(',').map(x=>x.trim());
            const matches = directives.filter(x=>x.split('=')[0].trim()===feature);
            return matches.length===1 && matches[0].replace(/\s/g,'')===feature+'=()';
          })
        };
}
export function previewHeadersPassed(observation){
 return ['nosniff','denyFraming','noReferrer','noStore','noIndex','restrictedPermissions','noResponseCookie','noPositiveCacheAge'].every(key=>observation[key]===true);
}
export async function checkHostBoundaries(origin, fetcher = fetch) {
  const base = validateOrigin(origin);
  async function probe(path) {
    const started = performance.now();
    const response = await fetcher(base + path, {
      method: 'GET', redirect: 'error', credentials: 'omit',
      cache: 'no-store', signal: AbortSignal.timeout(15000)
    });
    try {
      if (response.redirected || (response.url && response.url !== base + path))
        throw new Error('Unexpected response origin or redirect');
      return {
        status: response.status,
        responseHeaderMs: Math.max(0,Math.round(performance.now()-started)),
        html: /^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') || ''),
        headers: observePreviewHeaders(response.headers)
      };
    } finally {
      await response.body?.cancel();
    }
  }
  const root = await probe('/');
  if (root.status !== 200 || !root.html) throw new Error('Public homepage check failed');
  // Verify both public HTML entry points. This is the documented preview baseline,
  // not a claim of CSP, HSTS, hosted authentication or production certification.
  const entry = await probe('/index.html');
  if (entry.status !== 200 || !entry.html) throw new Error('Public index check failed');
  const previewHeaderBaselinePassed = [root,entry].every(x=>previewHeadersPassed(x.headers));
  const internal = [];
  for (const path of paths) {
    try {
      const result = await probe(path);
      internal.push({path, status: result.status, responseHeaderMs:result.responseHeaderMs, denied: [403,404,410].includes(result.status)});
    } catch (error) {
      // Never print raw network errors, response content or credentials.
      // A transport failure is unknown, not evidence that the route is protected.
      internal.push({path,status:null,responseHeaderMs:null,denied:false,
        failure: error?.name==='TimeoutError'||error?.name==='AbortError'?'timeout-or-abort':'probe-failed'});
    }
  }
  const failedProbes=internal.filter(x=>x.status===null).length;
  const unexpectedStatuses=internal.filter(x=>x.status!==null&&!x.denied).length;
  // Keep operational failure categories distinct from confirmed denial.
  // A 2xx response may be a generic SPA fallback, not proven file disclosure.
  const incidents=internal.filter(x=>!x.denied).map(x=>({
    path:x.path,status:x.status,category:x.status===null?'transport-unknown':
      x.status>=500?'service-error':x.status>=200&&x.status<300?'unexpected-success':
      x.status>=300&&x.status<400?'unexpected-redirect':'unexpected-status'
  }));
  const health=failedProbes||unexpectedStatuses||!previewHeaderBaselinePassed?'attention-required':'baseline-passed';
  return {origin:base, homepageReachable:true, headerObservations:root.headers,
    operationalHealth:{status:health,headerBaselineFailed:!previewHeaderBaselinePassed,incidentCount:incidents.length,incidents,
      scope:'one-shot-restricted-preview-observation',continuousMonitoring:false},
    availability:{homepageResponseHeaderMs:root.responseHeaderMs,indexResponseHeaderMs:entry.responseHeaderMs,
      attemptedProbes:internal.length+2,failedProbes,unexpectedStatuses,complete:failedProbes===0},
    internal, boundaryPassed:internal.every(x=>x.denied),
    indexHeaderObservations:entry.headers, previewHeaderBaselinePassed,
    productionApproved:false,
    limitation:'Fixed-path checks only. A 200 SPA fallback requires manual review; response-header timings are one-shot observations, not uptime, end-to-end latency or an SLA; cookie and cache-age observations are limited to these responses and do not prove cache isolation or session security; the preview header baseline is not full hosted security certification.'};
}
async function selfTest() {
  const assert = (await import('node:assert/strict')).default;
  const responses = [];
  const fake = async (url, options) => {
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    responses.push(url);
    return (url.endsWith('/') || url.endsWith('/index.html')) ? new Response(null,{status:200,headers:{
      'content-type':'text/html; charset=utf-8','x-content-type-options':'nosniff',
      'x-frame-options':'DENY','referrer-policy':'no-referrer','cache-control':'no-store',
      'x-robots-tag':'noindex','permissions-policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    }}) : new Response(null,{status:404});
  };
  const report = await checkHostBoundaries('https://preview.example',fake);
  assert.equal(report.boundaryPassed,true);
  assert.equal(report.productionApproved,false);
  assert.equal(report.headerObservations.nosniff,true);
  assert.equal(report.headerObservations.noResponseCookie,true);
  assert.equal(report.headerObservations.noPositiveCacheAge,true);
  assert.equal(responses.length,paths.length+2);
  assert.equal(report.previewHeaderBaselinePassed,true);
  assert.equal(report.availability.complete,true);
  assert.equal(report.availability.attemptedProbes,paths.length+2);
  assert.equal(report.availability.failedProbes,0);
  assert.deepEqual(report.operationalHealth,{status:'baseline-passed',headerBaselineFailed:false,incidentCount:0,incidents:[],scope:'one-shot-restricted-preview-observation',continuousMonitoring:false});
  assert.ok(Number.isFinite(report.availability.homepageResponseHeaderMs));
  const degraded=await checkHostBoundaries('https://preview.example',async(url,opts)=>{
    if(url.endsWith('/.git/config'))throw new DOMException('private diagnostic','TimeoutError');
    if(url.endsWith('/.env'))return new Response(null,{status:503});
    return fake(url,opts);
  });
  assert.equal(degraded.boundaryPassed,false);
  assert.equal(degraded.availability.complete,false);
  assert.equal(degraded.availability.failedProbes,1);
  assert.equal(degraded.availability.unexpectedStatuses,1);
  assert.equal(degraded.internal.length,paths.length);
  assert.equal(degraded.internal.find(x=>x.path==='/.git/config').failure,'timeout-or-abort');
  assert.equal(degraded.internal.find(x=>x.path==='/.env').denied,false);
  assert.ok(!JSON.stringify(degraded).includes('private diagnostic'));
  assert.equal(degraded.operationalHealth.status,'attention-required');
  assert.deepEqual(degraded.operationalHealth.incidents,[
    {path:'/.git/config',status:null,category:'transport-unknown'},
    {path:'/.env',status:503,category:'service-error'}
  ]);
  const exposure=await checkHostBoundaries('https://preview.example',async(url,opts)=>url.endsWith('/.git/config')?new Response(null,{status:200}):fake(url,opts));
  assert.deepEqual(exposure.operationalHealth.incidents,[{path:'/.git/config',status:200,category:'unexpected-success'}]);
  assert.equal(exposure.operationalHealth.status,'attention-required');
  for (const [key,value] of Object.entries({'x-content-type-options':'invalid','x-frame-options':'SAMEORIGIN','referrer-policy':'unsafe-url','cache-control':'public, max-age=3600','x-robots-tag':'index','permissions-policy':'camera=*, microphone=(), geolocation=(), payment=(), usb=()'})) {
    for (const path of ['/','/index.html']) {
      const result=await checkHostBoundaries('https://preview.example',async(url,opts)=>{
        const res=await fake(url,opts);
        if(new URL(url).pathname!==path)return res;
        const headers=new Headers(res.headers);headers.set(key,value);
        return new Response(null,{status:res.status,headers});
      });
      assert.equal(result.previewHeaderBaselinePassed,false,key+' '+path);
      assert.equal(result.boundaryPassed,true);
      assert.equal(result.operationalHealth.status,'attention-required');
      assert.equal(result.operationalHealth.headerBaselineFailed,true);
      assert.equal(result.operationalHealth.incidentCount,0);
    }
  }
  for(const [key,value,expected] of [
    ['set-cookie','synthetic_fixture=private-value; Secure; HttpOnly',false],
    ['age','60',false],
    ['age','invalid',false],
    ['age','0, 60',false],
    ['age','0',true],
    ['x-robots-tag','noindex, nofollow',true],
    ['x-robots-tag','noindex, index',false],
    ['x-robots-tag','noindex, all',false],
    ['x-robots-tag','noindex, googlebot: index',false],
    ['cache-control','no-store, private, max-age=0, must-revalidate',true],
    ['cache-control','NO-STORE, no-cache, s-maxage=0',true],
    ['cache-control','no-store, public',false],
    ['cache-control','no-store, max-age=3600',false],
    ['cache-control','no-store, s-maxage=60',false],
    ['cache-control','no-store, stale-while-revalidate=60',false],
    ['cache-control','no-store, immutable',false],
    ['cache-control','no-store, no-store',false],
    ['cache-control','no-store, max-age=0, max-age=60',false]
  ]){
    for(const path of ['/','/index.html']){
      const result=await checkHostBoundaries('https://preview.example',async(url,opts)=>{
        const res=await fake(url,opts);
        if(new URL(url).pathname!==path)return res;
        const headers=new Headers(res.headers);headers.set(key,value);
        return new Response(null,{status:res.status,headers});
      });
      assert.equal(result.previewHeaderBaselinePassed,expected,key+' '+path);
      assert.ok(!JSON.stringify(result).includes('private-value'));
    }
  }
  for(const [policy,expected] of [
    ["default-src 'self'; frame-ancestors 'none'",true],
    ["default-src 'self'; frame-ancestors 'self'",false],
    ["frame-ancestors *",false],
    ["frame-ancestors 'none'; frame-ancestors *",false],
    ["frame-ancestors 'none', frame-ancestors https://other.example",false],
    ["frame-ancestors",false],
    ["default-src 'self'",true]
  ]){
    for(const path of ['/','/index.html']){
      const result=await checkHostBoundaries('https://preview.example',async(url,opts)=>{
        const res=await fake(url,opts);
        if(new URL(url).pathname!==path)return res;
        const headers=new Headers(res.headers);headers.set('content-security-policy',policy);
        return new Response(null,{status:res.status,headers});
      });
      assert.equal(result.previewHeaderBaselinePassed,expected,policy+' '+path);
    }
  }
  await assert.rejects(()=>checkHostBoundaries('https://preview.example',async(url,opts)=>
    url.endsWith('/index.html')?new Response(null,{status:404}):fake(url,opts)));
  assert.equal((await checkHostBoundaries('https://preview.example',async(url,opts)=>
    url.endsWith('/.git/config')?new Response(null,{status:200}):fake(url,opts))).boundaryPassed,false);
  // Restricted preview contains only the static asset allowlist, not review modules.
  // Exercise exposure denial for every inventoried private path, including future additions.
  for(const exposed of paths){
    const result=await checkHostBoundaries('https://preview.example',async(url,opts)=>
      new URL(url).pathname===exposed?new Response(null,{status:200,headers:{'content-type':'text/javascript'}}):fake(url,opts));
    assert.equal(result.boundaryPassed,false,exposed);
    assert.equal(result.internal.find(x=>x.path===exposed)?.denied,false);
    assert.equal(result.previewHeaderBaselinePassed,true);
  }
  for (const origin of ['http://preview.example','https://u:p@preview.example','https://preview.example/private','https://preview.example/?q=1'])
    await assert.rejects(()=>checkHostBoundaries(origin,fake));
  await assert.rejects(()=>checkHostBoundaries('https://preview.example',async()=>new Response(null,{status:503})));
  await assert.rejects(()=>checkHostBoundaries('https://preview.example',async()=>new Response(null,{status:200,headers:{'content-type':'application/json'}})));
  await assert.rejects(()=>checkHostBoundaries('https://preview.example',async()=>{throw new Error('network failure')}));
  console.log('Hosted boundary monitoring synthetic tests passed');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
if (process.argv[2] === '--self-test' && process.argv.length === 3) await selfTest();
else if (process.argv[2] === '--check' && process.argv.length === 4) {
  try {
    const result=await checkHostBoundaries(process.argv[3]);
    console.log(JSON.stringify(result,null,2));
    if (!result.boundaryPassed || !result.previewHeaderBaselinePassed) process.exitCode=1;
  } catch {
    console.error('Hosted boundary check failed; inspect the authorized hosting configuration.');
    process.exitCode=1;
  }
} else {
  console.error('Usage: node scripts/check-host-boundaries.mjs --self-test | --check https://authorized-origin');
  process.exitCode=1;
}
}
