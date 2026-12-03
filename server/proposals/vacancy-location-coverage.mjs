// Conservative exact-label geographic classification for private import reporting.
const names=['Banteay Meanchey','Battambang','Kampong Cham','Kampong Chhnang','Kampong Speu','Kampong Thom','Kampot','Kandal','Kep','Koh Kong','Kratie','Mondulkiri','Oddar Meanchey','Pailin','Phnom Penh','Preah Sihanouk','Preah Vihear','Prey Veng','Pursat','Ratanakiri','Siem Reap','Stung Treng','Svay Rieng','Takeo','Tboung Khmum'];
export const provinceCatalog=Object.freeze(names);
const districts=['Sen Sok','Meanchey','Chamkar Mon','Doun Penh','Toul Kork'];
export const supportedCapitalDistricts=Object.freeze(districts);
const alias={'Phnom Penh':['ភ្នំពេញ','金边'],'Siem Reap':['សៀមរាប','暹粒'],'Battambang':['បាត់ដំបង','马德望'],'Sen Sok':['សែនសុខ','森速'],'Kandal':['កណ្ដាល','干拉'],'Preah Sihanouk':['Sihanoukville']};
const norm=v=>v.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
const lookup=new Map();
for(const name of [...names,...districts])for(const a of [name,...(alias[name]||[])])lookup.set(norm(a),name);
export function classifyImportLocation(value){
 const unknown={province:null,district:null,status:'unclassified'};
 if(typeof value!=='string'||!value.trim()||value.length>400||/[\u0000-\u001f\u007f-\u009f]/u.test(value))return unknown;
 const parts=value.split(/[,，]/u).map(norm);
 if(parts.length>3||parts.some(v=>!v))return unknown;
 if(parts.at(-1)==='cambodia'||parts.at(-1)==='កម្ពុជា'||parts.at(-1)==='柬埔寨')parts.pop();
 if(!parts.length)return unknown;
 const matched=parts.map(v=>lookup.get(v));
 if(matched.some(v=>!v))return unknown;
 if(matched.length===1){
  const m=matched[0];return districts.includes(m)?{province:'Phnom Penh',district:m,status:'district-alias'}:{province:m,district:null,status:'province-alias'};
 }
 if(matched.length===2&&matched.includes('Phnom Penh')&&matched.some(v=>districts.includes(v)))return {province:'Phnom Penh',district:matched.find(v=>districts.includes(v)),status:'capital-district'};
 return {...unknown,status:'ambiguous'};
}
const count=v=>{if(typeof v==='string'&&/^\d+$/.test(v))v=Number(v);if(!Number.isSafeInteger(v)||v<1)throw Error('Invalid count');return v;};
export function summarizeImportCoverage(groups){
 if(!Array.isArray(groups)||groups.length>10000)throw Error('Incomplete geographic groups');
 const provinces=Object.fromEntries(names.map(n=>[n,0])),capitalDistricts=Object.fromEntries(districts.map(n=>[n,0]));
 let total=0,unclassified=0,ambiguous=0,capitalDistrictUnknown=0;const seen=new Set();
 for(const row of groups){
  if(typeof row?.location!=='string'||seen.has(row.location))throw Error('Invalid geographic group');
  seen.add(row.location);const n=count(row.total),m=classifyImportLocation(row.location);total+=n;if(!Number.isSafeInteger(total))throw Error('Invalid total');
  if(!m.province){unclassified+=n;if(m.status==='ambiguous')ambiguous+=n;continue;}
  provinces[m.province]+=n;if(m.district)capitalDistricts[m.district]+=n;else if(m.province==='Phnom Penh')capitalDistrictUnknown+=n;
 }
 return {provinces,capitalDistricts,capitalDistrictUnknown,total,unclassified,ambiguous,classified:total-unclassified,provincesWithRecords:Object.values(provinces).filter(n=>n>0).length,provinceCatalogSize:names.length,supportedCapitalDistrictCount:districts.length,scope:'private-import-location-labels',publicationEnabled:false};
}
