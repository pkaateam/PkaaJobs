// Review-only ingestion planning. No network, database writes or publication.
// Source registry and existing records must be supplied by an authorized server.
import {createHash} from 'node:crypto';
export const vacancyDigest=v=>createHash('sha256').update(v,'utf8').digest('hex');
const urlKey=r=>r.sourceUrlDigest??vacancyDigest(r.sourceUrl);
const clean=(v,max)=>typeof v==='string' && v.length<=max && !/[\u0000-\u001f\u007f-\u009f]/u.test(v) ? v.normalize('NFC').trim().replace(/\s+/gu,' ') : '';
const fold=v=>v.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
function day(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+'T00:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
function link(value,origins){
  if(typeof value!=='string'||value.length>2048||/[\s\\]/u.test(value))return null;
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.username||u.password||!origins.includes(u.origin))return null;
    u.hash='';
    // Keep query parameters: they may be part of the vacancy identity.
    return u.href;
  }catch{return null;}
}
function identity(r){return JSON.stringify([r.sourceId,r.externalId]);}
function fingerprint(r){return JSON.stringify([r.title,r.company,r.location,r.closingDate,urlKey(r)]);}
function similarity(r){return JSON.stringify([r.title,r.company,r.location].map(fold));}
export function planVacancyImport({rows,sources,existing=[],asOf}){
  if(!Array.isArray(rows)||rows.length>200||!Array.isArray(existing)||!(sources instanceof Map)||!day(asOf))throw new TypeError('invalid import context');
  const byId=new Map(),byUrl=new Map(),bySimilarity=new Map();
  function index(r){
    const key=identity(r);
    if(!byId.has(key))byId.set(key,[]);
    byId.get(key).push(r);
    if(!byUrl.has(urlKey(r)))byUrl.set(urlKey(r),[]);
    byUrl.get(urlKey(r)).push(r);
    if(!bySimilarity.has(similarity(r)))bySimilarity.set(similarity(r),[]);
    bySimilarity.get(similarity(r)).push(r);
  }
  // Existing input must be normalized records from a trusted review store.
  for(const r of existing){
    if(!r||!['sourceId','externalId','title','company','location','closingDate'].every(k=>typeof r[k]==='string'&&r[k])||!(typeof r.sourceUrl==='string'&&r.sourceUrl||/^[0-9a-f]{64}$/.test(r.sourceUrlDigest??'')))throw new TypeError('invalid existing record');
    index(r);
  }
  return rows.map((raw,indexInBatch)=>{
    const reject=reason=>({index:indexInBatch,status:'rejected',reason});
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return reject('invalid-row');
    const sourceId=clean(raw.sourceId,100),externalId=clean(raw.externalId,200);
    const source=sources.get(sourceId);
    if(!source||source.importAllowed!==true||!day(source.permissionThrough)||source.permissionThrough<asOf||!Array.isArray(source.origins))return reject('source-not-authorized');
    const sourceUrl=link(raw.sourceUrl,source.origins);
    if(!sourceUrl)return reject('invalid-source-url');
    const title=clean(raw.title,200),company=clean(raw.company,200),location=clean(raw.location,200);
    if(!externalId||!title||!company||!location)return reject('missing-or-invalid-fields');
    if(!day(raw.closingDate))return reject('invalid-closing-date');
    if(raw.closingDate<asOf)return reject('expired');
    const record={sourceId,externalId,sourceUrl,title,company,location,closingDate:raw.closingDate};
    const sameId=byId.get(identity(record))||[];
    const sameUrl=byUrl.get(urlKey(record))||[];
    const similar=bySimilarity.get(similarity(record))||[];
    let status='pending-review',reason='new';
    if(sameId.length){
      if(sameId.every(r=>fingerprint(r)===fingerprint(record))){status='duplicate';reason='exact-source-replay';}
      else {status='conflict-review';reason='source-identity-conflict';}
    }else if(sameUrl.length){status='possible-duplicate-review';reason='shared-source-url';}
    else if(similar.length){status='possible-duplicate-review';reason='similar-vacancy';}
    // Preserve conflicting evidence and do not merge or publish automatically.
    if(status!=='duplicate')index(record);
    return {index:indexInBatch,status,reason,record};
  });
}
