// Read-only executable capability probe. No install, login, mutation or network.
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
const probe=(command,args)=>{const r=spawnSync(command,args,{encoding:'utf8',timeout:5000,stdio:['ignore','pipe','pipe']});return {available:r.status===0&&!r.error,exitStatus:r.status,error:r.error?.code??null};};
const browser=process.env.CHROME_BIN||'/usr/bin/chromium';
const result={chromium:probe(browser,['--version']),pythonPlaywright:probe('python',['-c','import playwright.sync_api']),docker:probe('docker',['--version']),postgres:probe('psql',['--version']),supabase:probe('supabase',['--version']),localDockerSocketPresent:existsSync('/var/run/docker.sock')};
const browserReady=result.chromium.available&&result.pythonPlaywright.available;
const databaseRuntimeReady=result.docker.available&&result.localDockerSocketPresent&&result.supabase.available;
// A local psql binary is not required when the disposable container provides it.
console.log(JSON.stringify({result,browserReady,databaseRuntimeReady,authoritativeMdmVerified:false,acceptanceExecuted:false},null,2));
if(!browserReady||!databaseRuntimeReady)process.exitCode=1;
