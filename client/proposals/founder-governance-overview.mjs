// Founder governance overview: navigation and configured gate status only.
// This is not a live health, compliance or release-acceptance report.
const modules=Object.freeze([
 ['executiveFinancial','executiveFinancialHeading',['Executive financial review','ការពិនិត្យហិរញ្ញវត្ថុស្ថាបនិក','高管财务审核']],
 ['privacy','founderRetentionHeading',['Privacy governance','អភិបាលកិច្ចឯកជនភាព','隐私治理']],
 ['performance','adminBusinessPerformanceHeading',['Business performance','លទ្ធផលអាជីវកម្ម','业务表现']],
 ['financial','adminBusinessDirectoryHeading',['Financial and service review','ការពិនិត្យហិរញ្ញវត្ថុ និងសេវា','财务与服务审核']],
 ['pricing','founderPricingHeading',['Private pricing','តម្លៃឯកជន','私有定价']],
 ['publication','founderPublicationHeading',['Quotation publication','ការផ្សព្វផ្សាយសម្រង់តម្លៃ','报价发布']],
 ['subscription','founderSubscriptionHeading',['Subscription review','ការពិនិត្យការជាវ','订阅审核']],
 ['entitlement','founderEntitlementHeading',['Service entitlement review','ការពិនិត្យសិទ្ធិសេវា','服务权益审核']],
 ['notifications','founderNoticeHistoryHeading',['Notification audit','សវនកម្មការជូនដំណឹង','通知审计']],
 ['trends','adminQuotationTrendsHeading',['Quotation trends','និន្នាការសម្រង់តម្លៃ','报价趋势']]
]);
const words={
 heading:['Founder Control Center','មជ្ឈមណ្ឌលគ្រប់គ្រងស្ថាបនិក','创始人控制中心'],
 notice:['Configured access gates only. Live service readiness is not verified.','បង្ហាញតែការកំណត់ច្រកចូល។ មិនទាន់ផ្ទៀងផ្ទាត់សេវាផ្ទាល់។','仅显示访问门控配置，未核实实时服务就绪情况。'],
 closed:['Inactive','មិនសកម្ម','未启用'],
 configured:['Configured, not verified','បានកំណត់ មិនទាន់ផ្ទៀងផ្ទាត់','已配置，未经验证'],
 nav:['Founder management modules','មុខងារគ្រប់គ្រងស្ថាបនិក','创始人管理模块']
};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function mountFounderGovernanceOverview({enabled=false,founderId,document,root,getSession,getGates,getLocale=()=> 'en'}={}){
 if(enabled!==true)return Object.freeze({sync(){},reset(){},destroy(){}});
 if(!uuid(founderId)||!root||[getSession,getGates,getLocale].some(f=>typeof f!=='function'))throw Error('Trusted founder overview configuration required');
 let destroyed=false,blockedIdentity=null,version=0;
 const current=()=>{const s=getSession();return !destroyed&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;};
 const lang=()=>getLocale()==='km'?1:['zh','zh-Hans','zh-Hant','zh-CN','zh-TW'].includes(getLocale())?2:0;
 function sync(){
  const v=++version,identity=current();root.replaceChildren();
  if(!identity||identity===blockedIdentity)return;
  const i=lang(),add=(parent,tag,text)=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;};
  const heading=add(root,'h3',words.heading[i]);heading.id='founderGovernanceOverviewTitle';
  add(root,'p',words.notice[i]);const nav=add(root,'nav','');nav.setAttribute('aria-label',words.nav[i]);
  const list=add(nav,'ul','');let gates;try{gates=getGates();}catch{gates=null;}
  for(const [key,target,title] of modules){
   const row=add(list,'li',''),configured=gates&&Object.hasOwn(gates,key)&&gates[key]===true;
   const section=document.getElementById(target);
   if(configured&&section&&!section.closest('[hidden]')){
    const button=add(row,'button',title[i]);button.type='button';
    button.addEventListener('click',()=>{if(v!==version||current()!==identity||blockedIdentity===identity)return;let fresh;try{fresh=getGates();}catch{return;}if(!fresh||!Object.hasOwn(fresh,key)||fresh[key]!==true||section.closest('[hidden]'))return;section.tabIndex=-1;section.focus();section.scrollIntoView({block:'start'});});
   }else add(row,'span',title[i]);
   add(row,'span',' — '+words[configured?'configured':'closed'][i]);
  }
 }
 sync();return Object.freeze({sync,reset(){blockedIdentity=current();++version;root.replaceChildren();},destroy(){destroyed=true;++version;root.replaceChildren();}});
}
