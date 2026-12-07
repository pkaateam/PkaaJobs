// Server-side only. No automatic polling, deployment, or secret storage.
const labels=Object.freeze({pending_companies:'Pending company reviews',pending_vacancies:'Pending vacancy reviews',security_incidents:'Open security incidents'});
export async function sendFounderSummary({chatId,token,metrics,enabled=false,fetchImpl=globalThis.fetch}){
 if(enabled!==true)return {status:'disabled'};
 if(typeof chatId!=='string'||! /^[1-9][0-9]{0,19}$/.test(chatId)||typeof token!=='string'||! /^\d+:[A-Za-z0-9_-]+$/.test(token))throw Error('Invalid founder bot configuration');
 if(!metrics||Object.keys(labels).some(k=>!Number.isSafeInteger(metrics[k])||metrics[k]<0))throw Error('Invalid founder summary');
 const text=['PkaaJobs — Founder summary',...Object.keys(labels).map(k=>labels[k]+': '+metrics[k])].join('\n');
 let response;
 try{response=await fetchImpl('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,text,protect_content:true}),redirect:'error',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error();const result=await response.json();if(result?.ok!==true||String(result.result?.chat?.id)!==chatId||result.result?.chat?.type!=='private')throw Error();}catch{throw Error('Founder notification not confirmed');}
 return {status:'sent'};
}
