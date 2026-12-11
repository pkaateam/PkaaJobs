"""UX-R13: restore reviewed create/edit drafts on cancel, without saving."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LOCALES = [
    ('en','Load / refresh alerts','Create paused alert','Review edit','Cancel'),
    ('km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','បោះបង់'),
    ('zh-Hans','加载 / 刷新提醒','创建暂停的提醒','审核编辑','取消'),
]
def run():
    fixture=runpy.run_path(str(ROOT/'tests/candidate-alert-host-layout-ux.py'))
    shell,script=fixture['fixture']()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,edit,cancel in LOCALES:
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
                    def load():
                        btn(refresh).click()
                        expect(root.locator('article')).to_have_count(3)
                    def draft(control,scope,values):
                        fields=scope.locator('input')
                        for i,value in enumerate(values):
                            fields.nth(i).fill(value)
                        scope.locator('select').first.select_option('weekly')
                        control.click()
                        expect(root.locator('dl dt')).to_have_count(6)
                        btn(cancel).click()
                        expect(root.locator('dl')).to_have_count(0)
                        expect(control).to_be_focused()
                        for i,value in enumerate(values):
                            expect(fields.nth(i)).to_have_value(value.strip())
                        expect(scope.locator('select').first).to_have_value('weekly')
                    load()
                    # The initiating form is the direct parent of its submit button.
                    create_form=btn(create).locator('..')
                    draft(btn(create),create_form,['  Engineer draft  ','Construction','Phnom Penh','3 years'])
                    first=root.locator('article').first
                    draft(first.get_by_role('button',name=edit,exact=True),first,['Edited engineer','Civil','Kandal','5 years'])
                    expect(first.locator('h3')).to_have_text('A'*120)
                    expect(root.locator('article').nth(1).locator('input').first).to_have_value('Engineer 1')
                    assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                    load()
                    expect(btn(create).locator('..').locator('input').first).to_have_value('')
                    expect(first.locator('input').first).to_have_value('A'*120)
                    draft(btn(create),btn(create).locator('..'),['Discard on close','','',''])
                    # DOM hiding can precede the queued native close event. Await both
                    # before reopening so the original close handler cannot reset the new view.
                    assert page.evaluate("""() => new Promise(resolve => {
                        const dialog=document.getElementById('pkaiTools');
                        dialog.addEventListener('close',()=>resolve(!dialog.open),{once:true});
                        fixture.close();
                    })""") is True
                    expect(root).to_have_attribute('hidden','')
                    expect(root.locator(':scope > *')).to_have_count(0)
                    assert page.evaluate('fixture.counts()')=={'reads':2,'writes':0}
                    page.evaluate('(lang)=>fixture.open(lang)',locale)
                    root.wait_for(state='visible')
                    expect(btn(refresh)).to_be_enabled()
                    load()
                    expect(btn(create).locator('..').locator('input').first).to_have_value('')
                    assert page.evaluate('fixture.counts()')=={'reads':3,'writes':0}
                    page.evaluate('fixture.logout()')
                    expect(root).to_have_attribute('hidden','')
                    expect(root.locator(':scope > *')).to_have_count(0)
                    assert not errors,errors
                    print(f'PASS UX-R13 {locale}: create/edit draft restoration, trimmed values, focus, no writes, refresh and close cleanup')
                finally:
                    context.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
