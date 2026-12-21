import {mountGuidance} from './guidance-analytics.mjs';
import {internationalVacancy} from './international-vacancy.mjs';

const actions = {
  grant_talent: ['Share a skill for 30 days', ['company','skill']],
  revoke_talent: ['Stop sharing with a company', ['company']],
  search_talent: ['Search shared skills', ['company','skill']],
  post: ['Submit community post', ['text']],
  review: ['Submit review', ['application','stars','text']],
  feed: ['Read community posts and reviews', []],
  my_posts: ['View my submissions', []],
  moderation: ['View moderation queue', []],
  report: ['Report a post or review', ['id']],
  withdraw: ['Withdraw my submission', ['id']],
  approve: ['Publish submission', ['id']],
  reject: ['Reject submission', ['id']],
  localize_job: ['Save international vacancy details', ['job','country','currency','monthly_pay','en','km','zh-Hans','sponsorship']],
  international: ['Browse international vacancies', []],
};
const fieldLabels = {job:'Approved job ID',country:'Country code (KH, TH or SG)',currency:'Currency code',monthly_pay:'Monthly pay',en:'English title',km:'Khmer title (optional)', 'zh-Hans':'Chinese title (optional)',sponsorship:'Sponsorship (offered, unavailable or unknown)',company:'Company ID',application:'Completed application ID',id:'Submission ID',skill:'Skill',text:'Text',stars:'Rating from 1 to 5'};

export function mountMilestoneWorkflows(root,{request,locale,roles,isCurrent}) {
  const form = document.createElement('form');
  const select = document.createElement('select');
  select.setAttribute('aria-label','Community or recruitment action');
  const fields = document.createElement('div');
  const submit = document.createElement('button');
  submit.textContent='Run action';
  const status = document.createElement('p');
  status.setAttribute('role','status');
  const results = document.createElement('ul');
  const available = ['international'];
  if (roles.includes('candidate')) available.push('grant_talent','revoke_talent','post','review','feed','my_posts','report','withdraw');
  if (roles.includes('employer')) available.push('search_talent');
  if (roles.includes('moderator')) available.push('moderation','approve','reject','localize_job');
  for(const action of available) select.add(new Option(actions[action][0],action));
  function showFields(){
    fields.replaceChildren();
    results.replaceChildren();
    status.textContent='';
    for(const name of actions[select.value][1]){
      const label=document.createElement('label');
      label.textContent=fieldLabels[name];
      const input=document.createElement(name==='text'?'textarea':'input');
      input.name=name;
      input.required=!['km','zh-Hans'].includes(name);
      input.maxLength=name==='text'?1000:80;
      if(name==='stars'){input.type='number';input.min='1';input.max='5';}
      label.append(input);
      fields.append(label);
    }
  }
  select.onchange=showFields;
  form.append(select,fields,submit);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(!isCurrent()) return;
    const action=select.value;
    const data=Object.fromEntries(new FormData(form));
    if(data.stars) data.stars=Number(data.stars);
    submit.disabled=select.disabled=true;
    results.replaceChildren();
    status.textContent='Working…';
    try{
      const response=await request(action,data);
      if(!isCurrent()) return;
      if(Array.isArray(response)){
        for(const record of response){
          const item=document.createElement('li');
          if(action==='international'){
            const card=internationalVacancy({published:true,country:record.country,currency:record.currency,monthlyPay:record.monthly_pay,titles:record.titles,sponsorship:record.sponsorship},locale());
            item.textContent=[card.title+' ('+card.titleLocale+')',card.country,card.monthlyPay, 'Sponsorship '+card.sponsorship, record.job].join(' · ');
          }else{
            item.textContent=[record.body,record.alias,record.skill,record.stars && record.stars+'/5',record.state,record.id].filter(Boolean).join(' · ');
          }
          results.append(item);
        }
        status.textContent=response.length+' results';
      }else status.textContent=response?.id?'Submitted for moderation. ID '+response.id:'Saved.';
    }catch{
      if(isCurrent()) status.textContent='The action is unavailable or the input could not be accepted.';
    }finally{
      submit.disabled=select.disabled=false;
    }
  };
  showFields();
  root.replaceChildren(form,status,results);
  mountGuidance(root,{roles,locale,isCurrent});
}
