import {prepareCandidateGuidance} from './ai-candidate-preparation.mjs';
import {prepareEmployerGuidance} from './ai-employer-preparation.mjs';

// Weekly counts of distinct published vacancies, supplied oldest first.
// Compare a four-week mean with a last-observation baseline on rolling holdouts.
export function forecastVacancies(counts) {
  if (!Array.isArray(counts) || counts.length < 12 || counts.length > 104 ||
      Array.from(counts).some(n => !Number.isSafeInteger(n) || n < 0 || n > 10000000)) {
    throw Error('Enter 12–104 consecutive weekly vacancy counts.');
  }
  const meanAt = i => counts.slice(i-4,i).reduce((sum,n)=>sum+n,0)/4;
  const errors = [];
  let baseline = 0;
  for (let i=4; i<counts.length; i++) {
    errors.push(Math.abs(counts[i]-meanAt(i)));
    baseline += Math.abs(counts[i]-counts[i-1]);
  }
  const mae = errors.reduce((sum,n)=>sum+n,0)/errors.length;
  const baselineMae = baseline/errors.length;
  const estimate = meanAt(counts.length);
  const result = {mae,baselineMae,holdouts:errors.length};
  if (estimate === 0 || mae >= baselineMae || mae > estimate/3) return {...result,forecast:null};
  const error = errors.sort((a,b)=>a-b)[Math.ceil(errors.length*0.9)-1];
  return {...result,forecast:Math.round(estimate),low:Math.max(0,Math.floor(estimate-error)),high:Math.ceil(estimate+error)};
}

const copy = {
  en:['Career plan','Prepare interview criteria','Use local guidance for this task','Start','Complete step','Clear','Finished'],
  km:['ផែនការអាជីព','រៀបចំលក្ខណៈវិនិច្ឆ័យសម្ភាសន៍','ប្រើការណែនាំក្នុងឧបករណ៍សម្រាប់ភារកិច្ចនេះ','ចាប់ផ្តើម','បញ្ចប់ជំហាន','សម្អាត','រួចរាល់'],
  zh:['职业计划','准备面试标准','同意在本机使用本次指导','开始','完成此步','清除','已完成']
};

export function mountGuidance(root,{roles,locale,isCurrent}) {
  const language = locale()==='zh-Hans'?'zh':locale();
  const labels = copy[language] || copy.en;
  function add(parent,tag,text=''){
    const node=document.createElement(tag);
    node.textContent=text;
    parent.append(node);
    return node;
  }
  for(const role of ['candidate','employer']){
    if(!roles.includes(role)) continue;
    const candidate=role==='candidate';
    const goals=candidate?['requirements','evidence','practice']:['duties','conditions','inclusive-wording'];
    const prepare=candidate?prepareCandidateGuidance:prepareEmployerGuidance;
    const panel=add(root,'details');
    add(panel,'summary',labels[candidate?0:1]);
    const label=add(panel,'label',labels[2]);
    const consent=add(label,'input');
    consent.type='checkbox';
    const output=add(panel,'p');
    output.setAttribute('role','status');
    const next=add(panel,'button',labels[3]);
    const cancel=add(panel,'button',labels[5]);
    let step=0;
    function clear(){
      consent.checked=false;
      next.disabled=true;
      next.textContent=labels[3];
      output.textContent='';
      step=0;
    }
    clear();
    cancel.onclick=clear;
    consent.onchange=()=>{if(consent.checked) next.disabled=false; else clear();};
    next.onclick=()=>{
      if(!isCurrent() || !consent.checked) return clear();
      if(step===goals.length){
        clear();
        output.textContent=labels[6];
        return;
      }
      const result=prepare({locale:language,goal:goals[step],consent:true});
      if(!result.text) return clear();
      step++;
      output.textContent=step+'/3 · '+result.text;
      next.textContent=labels[4];
    };
  }
  if(!roles.includes('moderator') && !roles.includes('admin')) return;
  const panel=add(root,'details');
  add(panel,'summary','Weekly vacancy forecast');
  const label=add(panel,'label','Distinct published vacancies per complete week, oldest first. Use 12–104 consecutive weeks for one market.');
  const input=add(label,'textarea');
  input.placeholder='Comma-separated counts';
  input.maxLength=1200;
  const calculate=add(panel,'button','Estimate next week');
  const output=add(panel,'p');
  output.setAttribute('role','status');
  input.oninput=()=>{output.textContent='';};
  calculate.onclick=()=>{
    output.textContent='';
    if(!isCurrent()) return;
    try{
      const counts=input.value.split(',').map(s=>/^\d+$/.test(s.trim())?Number(s):NaN);
      const r=forecastVacancies(counts);
      const message=r.forecast===null?'Forecast withheld due to weak evidence.':
        'Next week · '+r.forecast+' vacancies. Historical error range '+r.low+'–'+r.high+'.';
      output.textContent=message+' Average absolute error over '+r.holdouts+' weeks · '+r.mae.toFixed(2)+' vs '+r.baselineMae.toFixed(2)+' using the previous week.';
    }catch(error){output.textContent=error.message;}
  };
}
