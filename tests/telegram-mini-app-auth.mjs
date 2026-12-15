import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {validateTelegramInitData as validate} from '../server/proposals/telegram-mini-app-auth.mjs';
const botToken='123456:synthetic-token-not-a-real-credential',now=1796256000000;
const options={botToken,now};
function sign(overrides={}){
 const p=new URLSearchParams({user:JSON.stringify({id:123456,language_code:'km',first_name:'Synthetic',is_bot:false}),auth_date:String(now/1000),query_id:'synthetic-query',...overrides});
 const data=[...p].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('\n');
 const secret=createHmac('sha256','WebAppData').update(botToken).digest();
 p.set('hash',createHmac('sha256',secret).update(data).digest('hex'));return p.toString();
}
const raw=sign();const identity=validate(raw,options);
assert.equal(identity.telegramUserId,'123456');assert.equal(identity.locale,'km');
assert.deepEqual(Object.keys(identity).sort(),['authDate','locale','replayKey','telegramUserId']);
assert.equal(validate(raw.replace('synthetic-query','tampered'),options),null);
assert.equal(validate(raw+'&auth_date=123',options),null);
assert.equal(validate(raw,{...options,botToken:'another-synthetic-invalid-token'}),null);
assert.equal(validate(sign({auth_date:String(now/1000-301)}),options),null);
assert.equal(validate(sign({auth_date:String(now/1000+31)}),options),null);
assert.equal(validate(sign({user:'not-json'}),options),null);
assert.equal(validate(sign({user:JSON.stringify({id:1,is_bot:true})}),options),null);
assert.equal(validate(sign({user:JSON.stringify({id:-1})}),options),null);
assert.equal(validate('x'.repeat(8193),options),null);
assert.equal(validate(sign({user:JSON.stringify({id:123,language_code:'zh-CN'})}),options).locale,'zh-Hans');
assert.equal(validate(sign({signature:'synthetic-signed-extra-field'}),options).telegramUserId,'123456');
console.log('PASS Telegram Mini App signed synthetic identity validation; no live sessions or account linking');
