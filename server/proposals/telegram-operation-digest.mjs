// Review-only canonical encoding. No authorization or proof issuance by itself.
import {createHash} from 'node:crypto';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export function telegramOperationDigest(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid Telegram operation');
 const {userId,sessionId,role,operation}=input;
 if(!uuid(userId)||!uuid(sessionId)||!['candidate','employer'].includes(role))throw Error('Invalid Telegram account scope');
 const fields=['pkaajobs.telegram.account.v1',userId,sessionId,role,operation];
 let expected=['userId','sessionId','role','operation'];
 switch(operation){
 case 'link': {
  const {telegramUserId,replayKey,authDate}=input;
  if(typeof telegramUserId!=='string'||!/^[1-9][0-9]{0,15}$/.test(telegramUserId)||BigInt(telegramUserId)>9007199254740991n||!hex(replayKey)||!Number.isSafeInteger(authDate)||authDate<0||authDate>999999999999)throw Error('Invalid Telegram identity');
  fields.push(telegramUserId,replayKey,String(authDate));expected.push('telegramUserId','replayKey','authDate');break;
 }
 case 'unlink': break;
 case 'preferences':
  if(typeof input.enabled!=='boolean'||!['en','km','zh'].includes(input.locale))throw Error('Invalid Telegram preferences');
  fields.push(input.enabled?'true':'false',input.locale);expected.push('enabled','locale');break;
 default:throw Error('Invalid Telegram operation');
 }
 const keys=Reflect.ownKeys(input);
 if(keys.length!==expected.length||expected.some(k=>!Object.hasOwn(input,k))||keys.some(k=>typeof k!=='string'||!expected.includes(k)))throw Error('Unexpected Telegram operation fields');
 return createHash('sha256').update(fields.join('\n'),'utf8').digest('hex');
}
// Values are strictly typed ASCII; newline framing is unambiguous.
// SQL transaction wrappers must recompute the same versioned digest from
// verified identity and actual mutation arguments, then atomically consume proof.
// Do not accept a client digest as evidence of authorization.
