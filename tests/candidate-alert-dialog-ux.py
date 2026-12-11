"""UX-R14: queued native close after immediate reopen, with actual host mount."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LOCALES = [
    ('en','Load / refresh alerts','Create paused alert','Confirm change'),
    ('km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','បង្កើតការជូនដំណឹងដែលផ្អាក','បញ្ជាក់ការផ្លាស់ប្តូរ'),
    ('zh-Hans','加载 / 刷新提醒','创建暂停的提醒','确认变更'),
]

# Close and reopen in the same JavaScript turn. Observe the real native close
# event after the application listener runs, rather than simulating an event.
REOPEN = """({lang,logout})=>new Promise((resolve,reject)=>{
    const dialog=document.getElementById('pkaiTools');
    if(!dialog.open){reject(Error('Expected open dialog'));return;}
    const root=document.getElementById('candidateCloudAlertRoot');
    const old=root.firstElementChild;
    const deadline=setTimeout(()=>reject(Error('Native close event deadline')),5000);
    dialog.addEventListener('close',()=>{
        clearTimeout(deadline);
        resolve({open:dialog.open,oldDetached:!old.isConnected,hidden:root.hidden});
    },{once:true});
    fixture.close();
    if(logout)fixture.logout();
    fixture.open(lang);
})"""

def run():
    fixture=runpy.run_path(str(ROOT/'tests/candidate-alert-host-layout-ux.py'))
    shell,script=fixture['fixture']()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,confirm in LOCALES:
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
                    btn=lambda label:root.get_by_role('button',name=label,exact=True)
                    btn(refresh).click()
                    expect(root.locator('article')).to_have_count(3)
                    btn(create).locator('..').locator('input').first.fill('Discarded review')
                    btn(create).click()
                    expect(btn(confirm)).to_be_visible()
                    before=page.evaluate('fixture.counts()')
                    assert before=={'reads':1,'writes':0}
                    assert page.evaluate(REOPEN,{'lang':locale,'logout':False})=={
                        'open':True,'oldDetached':True,'hidden':False}
                    expect(root).to_be_visible()
                    expect(root.locator('article')).to_have_count(0)
                    expect(root.locator('input')).to_have_count(0)
                    expect(btn(confirm)).to_have_count(0)
                    expect(btn(refresh)).to_be_enabled()
                    assert page.evaluate('fixture.counts()')==before
                    btn(refresh).click()
                    expect(root.locator('article')).to_have_count(3)
                    expect(btn(create).locator('..').locator('input').first).to_have_value('')
                    assert page.evaluate('fixture.counts()')=={'reads':2,'writes':0}
                    assert page.evaluate(REOPEN,{'lang':locale,'logout':True})=={
                        'open':True,'oldDetached':True,'hidden':True}
                    expect(root).to_have_attribute('hidden','')
                    expect(root.locator(':scope > *')).to_have_count(0)
                    assert page.evaluate('fixture.counts()')=={'reads':2,'writes':0}
                    assert not errors,errors
                    print(f'PASS UX-R14 {locale}: queued native close, immediate reopen, review cleanup, explicit refresh and logout gate')
                finally:
                    context.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
