"""UX-R16: asynchronous operation feedback and conditional keyboard focus recovery."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOADING={'en':'Loading…','km':'កំពុងផ្ទុក…','zh-Hans':'加载中…'}
LOADED={'en':'Alerts loaded. Review your preferences below.','km':'បានផ្ទុកការជូនដំណឹង។ សូមពិនិត្យចំណូលចិត្តខាងក្រោម។','zh-Hans':'提醒已加载。请查看下方偏好设置。'}

def fixture():
    prior=runpy.run_path(str(ROOT/'tests/candidate-alert-host-interactions-ux.py'))
    shell,script=prior['fixture']()
    anchor='const api=async(path,method,body)=>{'
    assert script.count(anchor)==1
    script=script.replace(anchor,'''
let holdNext=false,releaseHeld=null,failRead=false;
const api=async(path,method,body)=>{
 if(holdNext){holdNext=false;await new Promise(resolve=>{releaseHeld=resolve;});}
 if(method==='GET'&&failRead){failRead=false;reads++;throw Error('Synthetic read failure');}
 return apiImpl(path,method,body);
};
const apiImpl=async(path,method,body)=>{
''',1)
    script+='''
fixture.hold=()=>{holdNext=true;};
fixture.waiting=()=>releaseHeld!==null;
fixture.release=()=>{const resume=releaseHeld;if(!resume)throw Error('No held operation');releaseHeld=null;resume();};
fixture.failRead=()=>{failRead=true;};
'''
    return shell,script,prior['LOCALES']

def run():
    shell,script,locales=fixture()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,edit,resume,pause,delete,confirm,cancel,success,failure in locales:
                context=browser.new_context(viewport={'width':390,'height':844},offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content(shell)
                    page.add_script_tag(content=script)
                    root=page.locator('#candidateCloudAlertRoot')
                    root.wait_for(state='attached')
                    page.evaluate('(lang)=>fixture.open(lang)',locale)
                    root.wait_for(state='visible')
                    btn=lambda name:root.get_by_role('button',name=name,exact=True)
                    status=lambda message:root.get_by_role('status').filter(has_text=message)
                    def start(control):
                        page.evaluate('fixture.hold()')
                        control.focus()
                        control.press('Enter')
                        loading=status(LOADING[locale])
                        expect(loading).to_be_visible()
                        expect(loading).to_be_focused()
                        expect(loading).to_have_attribute('aria-atomic','true')
                        expect(btn(refresh)).to_be_disabled()
                        expect(root.locator('article')).to_have_count(0)
                        assert page.evaluate('fixture.waiting()') is True
                    def finish(message,focus=True):
                        page.evaluate('fixture.release()')
                        expect(status(message)).to_be_visible()
                        expect(btn(refresh)).to_be_enabled()
                        if focus:
                            expect(btn(refresh)).to_be_focused()
                    # Successful read, failed read and no focus stealing.
                    start(btn(refresh))
                    finish(LOADED[locale])
                    expect(root.locator('article')).to_have_count(3)
                    page.evaluate('fixture.failRead()')
                    start(btn(refresh))
                    finish(failure)
                    expect(root.locator('article')).to_have_count(0)
                    start(btn(refresh))
                    outside=page.locator('#cloudSettings > summary')
                    outside.focus()
                    finish(LOADED[locale],focus=False)
                    expect(outside).to_be_focused()
                    # Explicit confirmed create; success and failure both recover focus.
                    btn(create).locator('..').locator('input').first.fill('Operation feedback')
                    btn(create).click()
                    start(btn(confirm))
                    finish(success)
                    expect(root.locator('article')).to_have_count(0)
                    start(btn(refresh))
                    finish(LOADED[locale])
                    expect(root.locator('article')).to_have_count(4)
                    page.evaluate('fixture.failNext()')
                    card=root.locator('article').filter(has=page.get_by_role('heading',name='Operation feedback',exact=True))
                    card.get_by_role('button',name=delete,exact=True).click()
                    start(btn(confirm))
                    finish(failure)
                    assert page.evaluate('fixture.counts()')=={'reads':4,'writes':2}
                    assert len(page.evaluate('fixture.snapshot()'))==4
                    # An interrupted refresh cannot recover focus or repopulate after logout.
                    start(btn(refresh))
                    page.evaluate('fixture.logout()')
                    expect(root).to_have_attribute('hidden','')
                    outside.focus()
                    page.evaluate("""async()=>{fixture.release();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));}""")
                    expect(root.locator(':scope > *')).to_have_count(0)
                    expect(outside).to_be_focused()
                    assert page.evaluate('fixture.counts()')=={'reads':5,'writes':2}
                    assert not errors,errors
                    print(f'PASS UX-R16 {locale}: loading feedback, success/failure focus, external focus preservation, explicit refresh and interrupted operation cleanup')
                finally:
                    context.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
