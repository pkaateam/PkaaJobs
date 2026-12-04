// Explicit host composition. Caller must provide distinct roots and sync every auth/locale change.
import {startVacancyImportAdmin} from './vacancy-import-admin-view.mjs';
import {startVacancyMarket} from './vacancy-market-view.mjs';
export function startRecruitmentAdmin({enabled=false,features={},importRoot,marketRoot,...deps}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!features||typeof features!=='object'||Array.isArray(features)||Object.keys(features).some(k=>!['imports','market'].includes(k)||typeof features[k]!=='boolean'))throw Error('Invalid recruitment features');
 const imports=Object.hasOwn(features,'imports')&&features.imports===true,market=Object.hasOwn(features,'market')&&features.market===true;
 if(imports&&!importRoot||market&&!marketRoot||imports&&market&&importRoot===marketRoot)throw Error('Distinct dashboard roots required');
 const views=[];
 try{
  if(imports)views.push(startVacancyImportAdmin({...deps,enabled:true,root:importRoot}));
  if(market)views.push(startVacancyMarket({...deps,enabled:true,root:marketRoot}));
 }catch(e){for(const view of views)view.destroy();throw e;}
 let dead=false;
 return Object.freeze({sync:()=>!dead&&views.map(v=>v.sync()).some(Boolean),destroy:()=>{if(dead)return;dead=true;for(const v of views)v.destroy();}});
}
