// Read-only hosting checks. Run only against an authorized PkaaJobs origin.
const paths = Object.freeze([
  '/database/review/business-administration.sql',
  '/tests/local-backup-restore.sh',
  '/server/proposals/business-administration-router.mjs',
  '/.git/config',
  '/.github/workflows/auth-verification.yml',
  '/docs/final-release-acceptance.md',
  '/scripts/package-preview.mjs'
]);
function validateOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash)
    throw new Error('An explicit HTTPS root origin is required');
  return url.origin;
}
export async function checkHostBoundaries(origin, fetcher = fetch) {
  const base = validateOrigin(origin);
  async function probe(path) {
    const response = await fetcher(base + path, {
      method: 'GET', redirect: 'error', credentials: 'omit',
      cache: 'no-store', signal: AbortSignal.timeout(15000)
    });
    try {
      if (response.redirected || (response.url && response.url !== base + path))
        throw new Error('Unexpected response origin or redirect');
      return {
        status: response.status,
        html: /^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') || ''),
        headers: {
          nosniff: response.headers.get('x-content-type-options')?.toLowerCase() === 'nosniff',
          hsts: /(?:^|;)\s*max-age\s*=\s*[1-9]\d*/i.test(response.headers.get('strict-transport-security') || ''),
          framePolicyPresent: Boolean(response.headers.get('x-frame-options') ||
            /(?:^|;)\s*frame-ancestors\s+/i.test(response.headers.get('content-security-policy') || '')),
          referrerPolicyPresent: Boolean(response.headers.get('referrer-policy'))
        }
      };
    } finally {
      await response.body?.cancel();
    }
  }
  const root = await probe('/');
  if (root.status !== 200 || !root.html) throw new Error('Public homepage check failed');
  const internal = [];
  for (const path of paths) {
    const result = await probe(path);
    internal.push({path, status: result.status, denied: [403,404,410].includes(result.status)});
  }
  return {origin:base, homepageReachable:true, headerObservations:root.headers,
    internal, boundaryPassed:internal.every(x=>x.denied),
    productionApproved:false,
    limitation:'Fixed-path checks only. A 200 SPA fallback requires manual review; header presence does not establish policy correctness.'};
}
async function selfTest() {
  const assert = (await import('node:assert/strict')).default;
  const responses = [];
  const fake = async (url, options) => {
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    responses.push(url);
    return url.endsWith('/') ? new Response(null,{status:200,headers:{
      'content-type':'text/html; charset=utf-8','x-content-type-options':'nosniff'
    }}) : new Response(null,{status:404});
  };
  const report = await checkHostBoundaries('https://preview.example',fake);
  assert.equal(report.boundaryPassed,true);
  assert.equal(report.productionApproved,false);
  assert.equal(report.headerObservations.nosniff,true);
  assert.equal(responses.length,paths.length+1);
  assert.equal((await checkHostBoundaries('https://preview.example',async(url,opts)=>
    url.endsWith('/.git/config')?new Response(null,{status:200}):fake(url,opts))).boundaryPassed,false);
  for (const origin of ['http://preview.example','https://u:p@preview.example','https://preview.example/private','https://preview.example/?q=1'])
    await assert.rejects(()=>checkHostBoundaries(origin,fake));
  await assert.rejects(()=>checkHostBoundaries('https://preview.example',async()=>new Response(null,{status:503})));
  await assert.rejects(()=>checkHostBoundaries('https://preview.example',async()=>new Response(null,{status:200,headers:{'content-type':'application/json'}})));
  await assert.rejects(()=>checkHostBoundaries('https://preview.example',async()=>{throw new Error('network failure')}));
  console.log('Hosted boundary monitoring synthetic tests passed');
}
if (process.argv[2] === '--self-test' && process.argv.length === 3) await selfTest();
else if (process.argv[2] === '--check' && process.argv.length === 4) {
  try {
    const result=await checkHostBoundaries(process.argv[3]);
    console.log(JSON.stringify(result,null,2));
    if (!result.boundaryPassed) process.exitCode=1;
  } catch {
    console.error('Hosted boundary check failed; inspect the authorized hosting configuration.');
    process.exitCode=1;
  }
} else {
  console.error('Usage: node scripts/check-host-boundaries.mjs --self-test | --check https://authorized-origin');
  process.exitCode=1;
}
