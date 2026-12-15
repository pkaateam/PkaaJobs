import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const requiredStrings=[
  'capture_id','environment','project_reference','operator_role',
  'core_capture_file_revision','redaction_reviewer','raw_export_location'
];
const forbiddenKey=/(password|passwd|secret|token|api[_-]?key|connection[_-]?string|private[_-]?key)/i;

function validUtcTimestamp(value){
  if(typeof value!=='string') return false;
  const match=value.match(/^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2}):(\\d{2})(?:\\.(\\d+))?Z$/);
  if(!match || !Number.isFinite(Date.parse(value))) return false;
  const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]);
  const hour=Number(match[4]),minute=Number(match[5]),second=Number(match[6]);
  const date=new Date(Date.parse(value));
  return date.getUTCFullYear()===year && date.getUTCMonth()+1===month &&
    date.getUTCDate()===day && date.getUTCHours()===hour &&
    date.getUTCMinutes()===minute && date.getUTCSeconds()===second;
}
function validDateOnly(value){
  if(typeof value!=='string' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parts=value.split('-').map(Number),date=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]));
  return date.getUTCFullYear()===parts[0] && date.getUTCMonth()+1===parts[1] && date.getUTCDate()===parts[2];
}
export function validateCaptureManifest(manifest){
  const errors=[];
  const add=(condition,message)=>{if(!condition)errors.push(message);};
  add(manifest && typeof manifest==='object' && !Array.isArray(manifest),'Manifest must be a JSON object');
  if(!manifest || typeof manifest!=='object' || Array.isArray(manifest)) return errors;
  for(const key of requiredStrings){
    add(typeof manifest[key]==='string' && manifest[key].trim().length>0,'Missing required field: '+key);
  }
  add(/^DEV-088-FND-\d{8}-\d{2,}$/.test(manifest.capture_id||''),'capture_id must match DEV-088-FND-YYYYMMDD-NN');
  add(['preview','staging','production','other'].includes(manifest.environment),'environment must be preview, staging, production or other');
  add(/^[0-9a-f]{40}$/i.test(manifest.core_capture_file_revision||''),'core_capture_file_revision must be a full 40-character commit SHA');
  add(typeof manifest.capture_date_time_utc==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(manifest.capture_date_time_utc) && Number.isFinite(Date.parse(manifest.capture_date_time_utc)),'capture_date_time_utc must be a valid UTC ISO 8601 timestamp');
  add(manifest.core_transaction_read_only==='yes','core_transaction_read_only must be yes');
  add(Array.isArray(manifest.core_result_files) && manifest.core_result_files.length>0 && manifest.core_result_files.every(x=>typeof x==='string' && x.trim()),'core_result_files must list every exported core result file');
  add(['both_present','one_or_both_absent'].includes(manifest.storage_preflight),'storage_preflight must be both_present or one_or_both_absent; query_failed is not review-ready');
  add(typeof manifest.storage_capture_run==='boolean','storage_capture_run must be boolean');
  add(Array.isArray(manifest.storage_result_files),'storage_result_files must be an array');
  if(manifest.storage_preflight==='both_present'){
    add(manifest.storage_capture_run===true,'Storage capture is required when both managed relations exist');
    add(Array.isArray(manifest.storage_result_files) && manifest.storage_result_files.length>0,'Storage result files are required when capture ran');
  }
  if(manifest.storage_preflight==='one_or_both_absent'){
    add(manifest.storage_capture_run===false,'Storage capture must not run when either managed relation is absent');
    add(Array.isArray(manifest.storage_result_files) && manifest.storage_result_files.length===0,'Storage result files must be empty when preflight finds a missing relation');
  }
  add(typeof manifest.redaction_review_date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(manifest.redaction_review_date) && Number.isFinite(Date.parse(manifest.redaction_review_date)),'redaction_review_date must be YYYY-MM-DD');
  add(Array.isArray(manifest.errors_or_omissions) && manifest.errors_or_omissions.length===0,'errors_or_omissions must be empty for a review-ready capture');
  add(!/https?:\/\//i.test(manifest.raw_export_location||''),'raw_export_location must be a restricted-storage reference, not a public URL');
  const scan=(value,path='manifest')=>{
    if(Array.isArray(value)){value.forEach((item,index)=>scan(item,path+'['+index+']'));return;}
    if(value && typeof value==='object'){
      for(const [key,item] of Object.entries(value)){
        if(forbiddenKey.test(key)) errors.push('Sensitive credential-like field name is prohibited: '+path+'.'+key);
        scan(item,path+'.'+key);
      }
    }
  };
  scan(manifest);
  return [...new Set(errors)];
}

if(process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g,'/'))){
  const file=process.argv[2];
  if(!file){
    console.error('Usage: node tests/dev-088-capture-manifest.mjs <manifest.json>');
    process.exitCode=2;
  }else{
    let manifest;
    try{manifest=JSON.parse(readFileSync(file,'utf8'));}
    catch(error){console.error('Manifest JSON could not be read: '+error.message);process.exit(1);}
    const errors=validateCaptureManifest(manifest);
    if(errors.length){
      console.error('Capture manifest is NOT review-ready:');
      for(const error of errors) console.error('- '+error);
      process.exitCode=1;
    }else{
      console.log('PASS capture manifest is structurally complete and review-ready for metadata reconciliation');
    }
  }
}
