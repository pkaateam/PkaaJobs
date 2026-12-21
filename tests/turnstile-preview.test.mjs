import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const src=html.slice(html.indexOf(' let captchaWidget='),html.indexOf(" handle('cloudForgot'"));
function fixture(){
  const status={dataset:{}}, retry={hidden:true,addEventListener(_,fn){this.click=fn;}};
  const state={retry,status,resets:0};
  const window={turnstile:{
    render(_,opts){state.opts=opts;return 'widget';},
    reset(id){assert.equal(id,'widget');state.resets++;}
  }};
  const document={createElement:()=>({}),head:{append(script){state.script=script;}}};
  state.submit=runInNewContext(src+';withCaptcha',{window,document,cloudAuthText:t=>t,
    el:id=>id==='captchaRetry'?retry:status});
  state.script.onload();
  return state;
}
test('unauthorized hostname clears a previous response and stops retries',async()=>{
  const f=fixture();
  f.opts.callback('fixture');
  assert.equal(f.opts.retry,'never');
  assert.equal(f.opts['error-callback']('110200'),true);
  assert.match(f.status.textContent,/110200/);
  assert.equal(f.retry.hidden,true);
  await assert.rejects(f.submit(assert.fail),/Complete security/);
});
for(const event of ['expired-callback','timeout-callback','error-callback']){
  test(event+' requires a fresh verification after retry',async()=>{
    const f=fixture();
    f.opts.callback('old');
    f.opts[event]('300030');
    assert.equal(f.retry.hidden,false);
    f.retry.click();
    assert.equal(f.resets,1);
    await assert.rejects(f.submit(assert.fail),/Complete security/);
    f.opts.callback('fresh');
    await f.submit(body=>assert.equal(body.gotrue_meta_security.captcha_token,'fresh'));
    assert.equal(f.resets,2);
    await assert.rejects(f.submit(assert.fail),/Complete security/);
  });
}
