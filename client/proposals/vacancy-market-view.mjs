// Inactive, read-only market intelligence browser client and view.
const occupations=["Accounting & finance","Administration & office support","Agriculture, fishing & forestry","Architecture, engineering & design","Arts, media & creative work","Automotive & vehicle repair","Banking & insurance","Beauty & personal care","Cleaning & household services","Community, NGO & development","Construction & skilled trades","Customer service & call centres","Driving, delivery & transport","Education & training","Food, beverage & restaurants","Government & public services","Healthcare & caregiving","Hotels, tourism & travel","Human resources & recruitment","IT, software & telecommunications","Legal & compliance","Logistics, purchasing & warehousing","Management & business operations","Manufacturing, garments & production","Marketing, sales & communications","Mining, energy & utilities","Real estate & property","Retail & merchandising","Science, research & environment","Security, safety & emergency services","Sports, fitness & events","Translation & language services","General labour & maintenance","Other occupations"];
const provinces=["Banteay Meanchey","Battambang","Kampong Cham","Kampong Chhnang","Kampong Speu","Kampong Thom","Kampot","Kandal","Kep","Koh Kong","Kratie","Mondulkiri","Oddar Meanchey","Pailin","Phnom Penh","Preah Sihanouk","Preah Vihear","Prey Veng","Pursat","Ratanakiri","Siem Reap","Stung Treng","Svay Rieng","Takeo","Tboung Khmum"];

const states=['expired','permission-blocked','review-rejected','duplicate-or-conflict','closing-soon','open-date'];
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const active=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const count=v=>{if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid count');return v;};
const sum=values=>count(values.reduce((a,b)=>a+count(b),0));
const buckets=(v,keys)=>Object.fromEntries(keys.map(k=>[k,count(v?.[k])]));
function dates(v){if(!v||Object.keys(v).sort().join(',')!=='from,through'||!day(v.from)||!day(v.through)||v.from>v.through||(Date.parse(v.through)-Date.parse(v.from))/86400000>=366)throw Error('Invalid dates');return v;}
export function validateMarketReport(report,input){
 const {from,through}=dates(input),t=report?.trend,f=report?.freshness;
 if(report?.from!==from||report.through!==through||report.publicationEnabled!==false||report.snapshot!=='separate-verified-read-transactions'||t?.scope!=='private-new-import-candidates-by-review-date'||f?.scope!=='private-nonrejected-import-rows'||!day(f.asOf)||f.asOf<through||f.closingSoonDays!==7||['forecast','industry','skillsDemand','salary','employment'].some(k=>report.availability?.[k]!==false))throw Error('Unconfirmed report');
 const total=count(t.total),unknownOccupation=count(t.unknownOccupation),unknownLocation=count(t.unknownLocation),freshTotal=count(f.total);
 const occupation=buckets(t.occupations,occupations),province=buckets(t.provinces,provinces),freshness=buckets(f.counts,states);
 const length=(Date.parse(through)-Date.parse(from))/86400000+1;
 if(!Array.isArray(t.series)||t.series.length!==length)throw Error('Incomplete series');
 const series=t.series.map((r,i)=>{const date=new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10);if(r?.date!==date)throw Error('Invalid date');return {date,records:count(r.records)};});
 if(sum(series.map(r=>r.records))!==total||sum([...Object.values(occupation),unknownOccupation])!==total||sum([...Object.values(province),unknownLocation])!==total||sum(Object.values(freshness))!==freshTotal)throw Error('Inconsistent totals');
 return {from,through,total,unknownOccupation,unknownLocation,series,occupation,province,freshness,freshTotal,asOf:f.asOf};
}
export function createVacancyMarketClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted configuration required');
 return async(input,signal)=>{
  if(enabled!==true)throw Error('Market intelligence unavailable');dates(input);
  const start=getSession();if(!active(start))throw Error('Administrator required');
  const {owner,generation}=start;
  const guard=()=>{const s=getSession();if(signal?.aborted||!active(s)||s.owner!==owner||s.generation!==generation)throw Error('Session changed');return s;};
  await ensureSession();const token=guard().accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  const response=await fetchImpl(origin+'/vacancy-import/market-intelligence',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(input),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  guard();if(response.status!==200||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!response.body)throw Error('Request failed');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>131072)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
  const payload=JSON.parse(raw);guard();if(payload?.status!=='ok')throw Error('Unconfirmed report');
  return validateMarketReport(payload.report,input);
 };
}
const labels={
 title:['Market intelligence','ព័ត៌មានទីផ្សារការងារ','劳动力市场信息'],from:['From date (UTC)','ចាប់ពីថ្ងៃ (UTC)','开始日期 (UTC)'],through:['Through date (UTC)','ដល់ថ្ងៃ (UTC)','结束日期 (UTC)'],load:['Load report','ផ្ទុករបាយការណ៍','加载报告'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],error:['Report unavailable. Check dates or refresh.','មិនអាចផ្ទុករបាយការណ៍។ សូមពិនិត្យកាលបរិច្ឆេទ។','报告不可用，请核对日期或刷新。'],
 scope:['Private import records, not unique live vacancies or national labour demand. Reports are separate snapshots.','កំណត់ត្រានាំចូលឯកជន មិនមែនការងារផ្សាយ ឬតម្រូវការទីផ្សារជាតិទេ។ របាយការណ៍មានពេលវេលាផ្សេងគ្នា។','仅为私有导入记录，不代表唯一在招职位或全国劳动力需求。报告来自独立快照。'],
 total:['New import candidates','កំណត់ត្រាថ្មីសម្រាប់ពិនិត្យ','新增导入候选记录'],daily:['Daily recorded imports','កំណត់ត្រានាំចូលប្រចាំថ្ងៃ','每日导入记录'],geography:['Province labels','ទីតាំងខេត្ត','省级位置标签'],occupation:['Occupation labels','ប្រភេទមុខរបរ','职业标签'],unknown:['Unclassified','មិនបានចាត់ថ្នាក់','未分类'],fresh:['Freshness of nonrejected import rows','ភាពថ្មីនៃកំណត់ត្រានាំចូល','未被验证拒绝的导入记录时效'],asOf:['As of (UTC)','គិតត្រឹមថ្ងៃ (UTC)','截至 (UTC)'],unavailable:['Forecasts, industry, skills demand, salary and employment-type statistics are not available.','មិនមានទិន្នន័យព្យាករណ៍ វិស័យ ជំនាញ ប្រាក់ខែ និងប្រភេទការងារ។','预测、行业、技能需求、薪资及雇佣类型统计尚不可用。'],
 expired:['Expired','ផុតកំណត់','已过期'],'permission-blocked':['Permission blocked','ការអនុញ្ញាតត្រូវបានរារាំង','权限受限'],'review-rejected':['Review rejected','ការពិនិត្យបដិសេធ','审核拒绝'],'duplicate-or-conflict':['Duplicate or conflict','ស្ទួន ឬទំនាស់','重复或冲突'],'closing-soon':['Closing within 7 days','ជិតផុតកំណត់ក្នុង ៧ ថ្ងៃ','七日内截止'],'open-date':['Open closing date','ថ្ងៃផុតកំណត់នៅមាន','截止日期尚未到达']
};
export function startVacancyMarket({enabled=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('Dashboard container unavailable');
 const request=createVacancyMarketClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let dead=false,identity=null,pending=null,report=null,busy=false,status='',from='',through='';
 const current=()=>{const s=getSession();return !dead&&active(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=String(text);return el;};
 function clear(){pending?.abort();pending=null;report=null;busy=false;status='';from=through='';}
 function sync(){const next=current();if(!next||next!==identity){clear();identity=next;}render();return Boolean(next);}
 function render(){
  root.replaceChildren();if(!identity||current()!==identity)return;
  root.append(node('h3',tr('title')),node('p',tr('scope')));
  const controls=node('div');
  for(const [k,value,set] of [['from',from,v=>from=v],['through',through,v=>through=v]]){
   const input=node('input');input.type='date';input.value=value;input.disabled=busy;
   input.addEventListener('change',()=>{if(current()!==identity||busy)return;set(input.value);report=null;status='';render();});
   const label=node('label',tr(k)+' ');label.append(input);controls.append(label);
  }
  const button=node('button',tr('load'));button.type='button';button.disabled=busy;button.addEventListener('click',load);controls.append(button);root.append(controls);
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
  if(!report)return;
  root.append(node('p',report.from+' — '+report.through),node('h4',tr('total')+': '+report.total));
  const section=(title,entries)=>{
   const details=node('details');details.open=true;details.append(node('summary',tr(title)));
   const list=node('ul'),max=Math.max(1,...entries.map(r=>r[1]));
   for(const [key,value] of entries){const li=node('li'),meter=node('meter');meter.min=0;meter.max=max;meter.value=value;meter.setAttribute('aria-label',key+': '+value);li.append(node('span',key+': '+value+' '),meter);list.append(li);}
   details.append(list);root.append(details);
  };
  section('daily',report.series.map(r=>[r.date,r.records]));
  section('geography',[...Object.entries(report.province),[tr('unknown'),report.unknownLocation]]);
  section('occupation',[...Object.entries(report.occupation),[tr('unknown'),report.unknownOccupation]]);
  root.append(node('h4',tr('fresh')+': '+report.freshTotal),node('p',tr('asOf')+': '+report.asOf));
  section('fresh',Object.entries(report.freshness).map(([k,v])=>[tr(k),v]));
  root.append(node('p',tr('unavailable')));
 }
 async function load(){
  if(busy||!identity||current()!==identity)return;
  const input={from,through},before=identity,controller=new AbortController();pending=controller;busy=true;report=null;status='loading';render();
  const fresh=()=>pending===controller&&current()===before&&!controller.signal.aborted;
  try{const result=await request(input,controller.signal);if(fresh()){report=result;status='';}}catch{if(fresh()){report=null;status='error';}}finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
