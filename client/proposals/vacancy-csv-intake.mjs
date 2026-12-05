// Strict UTF-8 CSV intake, no publication or network access.
export const vacancyCsvHeader=Object.freeze(['sourceId','externalId','sourceUrl','title','company','location','closingDate']);
const limits=[100,200,2048,200,200,200,10];
const bytes=s=>new TextEncoder().encode(s).length;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function parseVacancyCsv(text){
 if(typeof text!=='string'||text.length>65536||bytes(text)>65536)throw Error('CSV size invalid');
 if(text.startsWith('\uFEFF'))text=text.slice(1);
 const records=[];let row=[],field='',state='start';
 const pushField=()=>{if(row.length>=7||field.length>2048)throw Error('CSV field limit');row.push(field);field='';state='start';};
 const pushRow=()=>{pushField();if(row.length!==7||records.length>=201)throw Error('CSV row limit or width');records.push(row);row=[];};
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(state==='quoted'){
   if(ch==='"'){if(text[i+1]==='"'){field+='"';i++;}else state='closed';}
   else {if(/[\r\n]/.test(ch))throw Error('Multiline vacancy fields unsupported');field+=ch;}
   continue;
  }
  if(ch==='\r'||ch==='\n'){if(ch==='\r'){if(text[i+1]!=='\n')throw Error('Invalid line ending');i++;}pushRow();continue;}
  if(ch===','){pushField();continue;}
  if(state==='closed')throw Error('Invalid quoted field');
  if(ch==='"'){if(state!=='start')throw Error('Unexpected quote');state='quoted';continue;}
  field+=ch;state='plain';
 }
 if(state==='quoted')throw Error('Unclosed quote');
 if(row.length||field.length||state!=='start')pushRow();
 if(records.length<2||records[0].some((x,i)=>x!==vacancyCsvHeader[i]))throw Error('Invalid CSV header');
 return records.slice(1).map(r=>Object.fromEntries(vacancyCsvHeader.map((key,i)=>{
  const s=r[i];if(!s.trim()||s.length>limits[i]||/[\u0000-\u001f\u007f-\u009f\uFEFF]/u.test(s))throw Error('Invalid field');
  return [key,s];
 })));
}
export function prepareVacancyCsvBatch(text,batchId){
 if(!uuid(batchId))throw Error('Invalid batch identity');
 const rows=parseVacancyCsv(text),batch={batchId,rows};
 if(bytes(JSON.stringify(batch))>65536)throw Error('Batch exceeds request limit');
 return batch;
}
export async function readVacancyCsvFile(file,batchId){
 if(!file||!Number.isSafeInteger(file.size)||file.size<1||file.size>65536||typeof file.arrayBuffer!=='function')throw Error('Invalid file size');
 const buffer=await file.arrayBuffer();if(!(buffer instanceof ArrayBuffer)||buffer.byteLength!==file.size)throw Error('Incomplete file');
 return prepareVacancyCsvBatch(new TextDecoder('utf-8',{fatal:true}).decode(buffer),batchId);
}
