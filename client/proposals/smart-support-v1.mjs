// Generated from PkaaSmart Smart Support contract v1. Do not edit independently.
// Development-only intent builder. No identity claims, transport, or live operations.
export const product="PkaaJobs";
export const operations=Object.freeze(["candidate","employer","administrator","matching","subscription","job-alerts","applications","account","downloads","integration","privacy","language","performance","automation","feedback","other"]);
const impacts=Object.freeze(["question","degraded","blocked","security"]);
const locales=Object.freeze(["en","km","zh-Hans"]);
const credentials=new RegExp("(?:\\b(?:password|passcode|api[-_ ]?key|access[-_ ]?token|session[-_ ]?token|private[-_ ]?key)\\s*[:=]\\s*\\S+|\\b(?:sk-[a-zA-Z0-9_-]{16,}|sb_secret_[a-zA-Z0-9_-]{8,})\\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]+\\b)",'i');
const fields=["description","impact","locale","operation","requestId"];
export function prepareSupportIntent(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join('|')!==fields.join('|'))throw new TypeError('invalid-intent-fields');
 if(typeof input.requestId!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(input.requestId)||!operations.includes(input.operation)||!impacts.includes(input.impact)||!locales.includes(input.locale)||typeof input.description!=='string')throw new TypeError('invalid-intent');
 const description=input.description.trim();
 if(description.length<10||description.length>600||credentials.test(description))throw new TypeError('invalid-description');
 return Object.freeze({schema:1,type:'support.requested',product,requestId:input.requestId,operation:input.operation,impact:input.impact,description,locale:input.locale});
}
