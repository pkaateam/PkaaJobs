// Inactive, read-only exact-revision CI summary adapter. No credentials are returned.
const base='https://api.github.com/repos/pkaateam/PkaaJobs';
const branch='develop/build-006-authentication';
const expected=new Set(['Authentication verification','Exact layout acceptance','Isolated Supabase runtime smoke']);
const unavailable=()=>({status:'unavailable'});
const shaPattern=/^[0-9a-f]{40}$/;
export function createFounderGithubSummary({enabled=false,token,fetchImpl}={}){
 return async ({intent}={})=>{
  if(!enabled||typeof fetchImpl!=='function'||typeof token!=='string'||!/^[A-Za-z0-9_-]{20,300}$/.test(token)||!['platform','development','security','release'].includes(intent))return unavailable();
  async function get(path){
   const res=await fetchImpl(base+path,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(!res.ok||res.redirected)throw Error('Unavailable');
   const raw=await res.text();if(Buffer.byteLength(raw)>2097152)throw Error('Unavailable');
   return JSON.parse(raw);
  }
  try{
   const readHead=async()=>{const v=await get('/branches/'+encodeURIComponent(branch));if(v.name!==branch||!shaPattern.test(v.commit?.sha||''))throw Error('Unavailable');return v.commit.sha;};
   const revision=await readHead();
   const v=await get('/actions/runs?head_sha='+revision+'&event=push&per_page=100');
   if(!Array.isArray(v.workflow_runs)||!Number.isSafeInteger(v.total_count)||v.total_count!==v.workflow_runs.length||v.total_count>100)throw Error('Unavailable');
   const latest=new Map();
   for(const run of v.workflow_runs){
    if(!expected.has(run.name))continue;
    if(run.head_sha!==revision||run.head_branch!==branch||run.event!=='push'||!Number.isSafeInteger(run.run_number)||run.run_number<1||!Number.isSafeInteger(run.run_attempt)||run.run_attempt<1)throw Error('Unavailable');
    const old=latest.get(run.name);
    if(!old||run.run_number>old.run_number||(run.run_number===old.run_number&&run.run_attempt>old.run_attempt))latest.set(run.name,run);
    else if(run.run_number===old.run_number&&run.run_attempt===old.run_attempt)throw Error('Ambiguous');
   }
   if(await readHead()!==revision)return unavailable();
   let passed=0,failed=0,pending=0;
   for(const name of expected){
    const r=latest.get(name);
    if(!r||r.status!=='completed')pending++;
    else if(r.conclusion==='success')passed++;
    else if(['failure','timed_out','action_required','startup_failure'].includes(r.conclusion))failed++;
    else pending++;
   }
   return {status:passed===expected.size?'verified':'pending',revision,passed,failed,pending};
  }catch{return unavailable();}
 };
}
