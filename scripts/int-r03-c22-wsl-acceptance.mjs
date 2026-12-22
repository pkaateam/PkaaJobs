// Dedicated WSL2 only. Operator supplies exact SHA and explicit opt-in.
// No install, hosted access, CI impersonation, or production migration.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,statSync} from 'node:fs';
import {release,tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {authorizeLocal,network,validateStatus,validateTopology} from '../tests/int-r03-c22-wsl-guard.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const env={PATH:process.env.PATH,HOME:process.env.HOME,LANG:'C.UTF-8',CHROME_BIN:process.env.CHROME_BIN||'/usr/bin/chromium'};
const run=(exe,args,{cwd=root,input,timeout=60000}={})=>execFileSync(exe,args,{env,cwd,input,timeout,maxBuffer:16*1024*1024,stdio:['pipe','pipe','pipe']});
const git=(...args)=>run('git',args).toString().trim();
const docker=(...args)=>run('docker',args).toString().trim();
function safeStep(exe,args,options={}){
 // Child runners emit fixed PASS/FAIL labels; never copy raw errors, keys, archive or provider output.
 const r=spawnSync(exe,args,{...options,env:{...env,...options.env},cwd:options.cwd||root,encoding:'utf8',timeout:options.timeout||180000,maxBuffer:16*1024*1024});
 for(const line of (r.stdout||'').split('\n'))if(/^PASS [A-Za-z0-9 ,().;:/_-]{1,240}$/.test(line))console.log(line);
 for(const line of (r.stderr||'').split('\n'))if(/^FAIL (C22|native browser assertion stage):? [A-Za-z0-9 ,().;:/_-]{1,160}$/.test(line))console.error(line);
 assert.equal(r.status,0,'Acceptance subprocess failed or timed out');
}
async function freePort(port){
 const server=createServer();
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 await new Promise(resolve=>server.close(resolve));
}
let phase='local authorization',dir,networkId,statusPath,started=false,failed=false,clean=false;
try{
 authorizeLocal(process.env,revision,release());
 assert.equal(git('status','--porcelain'),'','Clean exact source required');
 assert.equal(git('rev-parse','--verify','HEAD'),revision);
 phase='native browser prerequisites';
 assert.ok(/^Chromium|^Google Chrome/.test(run(env.CHROME_BIN,['--version']).toString().trim()));
 run('python3',['-c','import playwright.sync_api']);
 phase='native C20 and C21 DOM acceptance';
 for(const file of ['tests/int-r03-c20-native-tracker.py','tests/int-r03-c21-native-tracker.py'])safeStep('python3',[file]);
 phase='dedicated local Docker prerequisites';
 assert.ok(statSync('/var/run/docker.sock').isSocket());
 assert.equal(docker('context','show'),'default');
 const context=JSON.parse(docker('context','inspect','default'));
 assert.equal(context.length,1);assert.equal(context[0].Endpoints.docker.Host,'unix:///var/run/docker.sock');
 assert.equal(docker('ps','-aq'),'','Dedicated Docker daemon must have no existing containers');
 assert.equal(docker('network','ls','--filter','name=^'+network+'$','--format','{{.ID}}'),'');
 assert.equal(run('supabase',['--version']).toString().trim(),'2.122.1','Use previously pinned local CLI');
 for(const port of [54321,54322,54323,54324,54325,54326,54327,54328,54329])await freePort(port);
 phase='fresh owned local project';
 dir=mkdtempSync(join(tmpdir(),'pkaa-c22-'));
 run('supabase',['init'],{cwd:dir});
 networkId=docker('network','create','-o','com.docker.network.bridge.host_binding_ipv4=127.0.0.1',network);
 assert.match(networkId,/^[a-f0-9]{64}$/);
 started=true;
 run('supabase',['start','--network-id',network],{cwd:dir,timeout:900000});
 phase='owned gateway and database proof';
 const [net]=JSON.parse(docker('network','inspect',networkId));
 const ids=Object.keys(net.Containers);
 assert.deepEqual(docker('ps','-aq','--no-trunc').split('\n').sort(),ids.sort(),'Unexpected other Docker workload');
 const containers=JSON.parse(docker('inspect',...ids));
 const dbs=containers.filter(c=>/^\/supabase_db_/.test(c.Name));
 assert.equal(dbs.length,1);
 const db=dbs[0].Id.slice(0,12);
 validateTopology(net,containers,networkId,db);
 const status=JSON.parse(run('supabase',['status','-o','json'],{cwd:dir}).toString());
 // CLI versions can report localhost; normalize ONLY the exact expected local endpoint.
 for(const key of ['API_URL','DB_URL']){
  const parsed=new URL(status[key]);
  if(parsed.hostname==='localhost'){parsed.hostname='127.0.0.1';status[key]=parsed.href;}
 }
 validateStatus(status);
 statusPath=join(dir,'status.private.json');
 writeFileSync(statusPath,JSON.stringify(status),{mode:0o600,flag:'wx'});
 const sql=q=>run('docker',['exec','-i',db,'psql','-X','-qAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{input:q}).toString().trim();
 assert.equal(sql("select current_database(),current_user,to_regclass('public.profiles') is null,(select count(*) from auth.users),(select count(*) from storage.objects)"),'postgres|postgres|t|0|0');
 phase='reviewed Foundation fixture installation';
 const candidate=run(process.execPath,['tests/foundation-schema-reference.mjs','--emit-review-sql']);
 sql(candidate);
 const marker=randomUUID();
 sql("BEGIN; CREATE TABLE private.pkaajobs_local_acceptance_marker(singleton boolean PRIMARY KEY CHECK(singleton),marker uuid NOT NULL); ALTER TABLE private.pkaajobs_local_acceptance_marker ENABLE ROW LEVEL SECURITY; REVOKE ALL ON private.pkaajobs_local_acceptance_marker FROM PUBLIC,anon,authenticated,service_role; INSERT INTO private.pkaajobs_local_acceptance_marker VALUES(true,'"+marker+"'); NOTIFY pgrst,'reload schema'; COMMIT;");
 // Temporary read-only service-role RPC binds the API to the owned database.
 // The guarded real runner verifies it BEFORE creating accounts; the stack is disposable.
 sql("CREATE FUNCTION public.pkaa_c22_marker_probe() RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$select marker from private.pkaajobs_local_acceptance_marker where singleton$$; REVOKE ALL ON FUNCTION public.pkaa_c22_marker_probe() FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.pkaa_c22_marker_probe() TO service_role; NOTIFY pgrst,'reload schema';");
 phase='real Auth recruitment preferences storage and archive restoration';
 safeStep(process.execPath,['tests/int-r03-c22-local-recruitment.mjs',statusPath,db],{env:{PK_C22_LOCAL_OPT_IN:process.env.PK_C22_LOCAL_OPT_IN,PK_C22_EXPECTED_SHA:revision,PK_C22_NETWORK_ID:networkId,PK_C22_DB_ID:db,PK_LOCAL_DB_MARKER:marker},timeout:600000});
 assert.equal(git('status','--porcelain'),'');
}catch{failed=true;console.error('FAIL C22 phase: '+phase);}
finally{
 if(statusPath)rmSync(statusPath,{force:true});
 if(networkId){
  try{
   if(started)run('supabase',['stop','--no-backup'],{cwd:dir,timeout:180000});
   const remaining=docker('network','ls','--no-trunc','--filter','id='+networkId,'--format','{{.ID}}');
   if(remaining){assert.equal(remaining,networkId);assert.equal(docker('ps','-aq','--filter','network='+networkId),'');docker('network','rm',networkId);}
   assert.equal(docker('network','ls','--no-trunc','--filter','id='+networkId,'--format','{{.ID}}'),'');
   assert.equal(docker('ps','-aq'),'');
   clean=true;console.log('PASS owned disposable stack stopped and network removed');
  }catch{failed=true;console.error('FAIL C22 cleanup; preserve isolated project for operator inspection; do not retry');}
 }
 if(dir&&(!networkId||clean))rmSync(dir,{recursive:true,force:true});
}
console.log(JSON.stringify({revision,localPhysicalAcceptance:!failed&&clean,hostedCI:false,authoritativeMdmVerified:false,cleanupConfirmed:clean,phase}));
if(failed||!clean)process.exitCode=1;
