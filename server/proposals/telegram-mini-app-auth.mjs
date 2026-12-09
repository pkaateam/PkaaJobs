// UI-07 inactive server-side Telegram Mini App identity validation proposal.
// Reference: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
import {createHmac,timingSafeEqual} from 'node:crypto';
export function validateTelegramInitData(raw,{botToken,now=Date.now(),maxAgeSeconds=300}={}){
 const deny=()=>null;
 if(typeof raw!=='string'||raw.length===0||Buffer.byteLength(raw)>8192||typeof botToken!=='string'||botToken.length<20||!Number.isFinite(now)||!Number.isSafeInteger(maxAgeSeconds)||maxAgeSeconds<1||maxAgeSeconds>600)return deny();
 const fields=new URLSearchParams(raw),seen=new Set();
 for(const [k,v] of fields){if(seen.has(k)||! /^[a-z_][a-z0-9_]*$/.test(k)||/[\r\n]/.test(v))return deny();seen.add(k);}
 const hash=fields.get('hash'),date=fields.get('auth_date');
 if(!hash||!/^[0-9a-f]{64}$/.test(hash)||!date||!/^\d{1,12}$/.test(date))return deny();
 const age=Math.floor(now/1000)-Number(date);
 if(age< -30||age>maxAgeSeconds)return deny();
 const signed=[...fields].filter(([k])=>k!=='hash').sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('\n');
 const key=createHmac('sha256','WebAppData').update(botToken).digest();
 const actual=createHmac('sha256',key).update(signed).digest();
 if(!timingSafeEqual(actual,Buffer.from(hash,'hex')))return deny();
 let user;try{user=JSON.parse(fields.get('user')||'null');}catch{return deny();}
 if(!user||!Number.isSafeInteger(user.id)||user.id<=0||user.is_bot===true)return deny();
 const language=typeof user.language_code==='string'?user.language_code:'';
 const locale=/^km(?:-|$)/i.test(language)?'km':/^zh(?:-|$)/i.test(language)?'zh-Hans':'en';
 return Object.freeze({telegramUserId:String(user.id),locale,authDate:Number(date),replayKey:hash});
}
// An authenticated Telegram identity is NOT a PkaaJobs account or administrator role.
// ReplayKey must be atomically consumed in a durable server-side store before issuing
// any application session. This proposal intentionally issues no sessions.
