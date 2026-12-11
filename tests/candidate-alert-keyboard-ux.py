"""UX-R12 keyboard focus checks in the existing read-only offline host fixture."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LOCALES = [
    ('en','Load / refresh alerts','Create paused alert','Review edit','Resume','Pause','Delete','Confirm change','Cancel'),
    ('km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','បន្ត','ផ្អាក','លុប','បញ្ជាក់ការផ្លាស់ប្តូរ','បោះបង់'),
    ('zh-Hans','加载 / 刷新提醒','创建暂停的提醒','审核编辑','恢复','暂停','删除','确认变更','取消'),
]

def run():
    fixture = runpy.run_path(str(ROOT/'tests/candidate-alert-host-layout-ux.py'))
    shell,script = fixture['fixture']()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,edit,resume,pause,delete,confirm,cancel in LOCALES:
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
                    frequency=root.locator('select').first
                    frequency.evaluate('node=>{node.selectedIndex=-1}')
                    btn(create).focus()
                    btn(create).press('Enter')
                    expect(frequency).to_be_focused()
                    expect(frequency).to_have_attribute('aria-invalid','true')
                    expect(root.locator('dl')).to_have_count(0)
                    frequency.select_option('daily')
                    cards=root.locator('article')
                    for control in [btn(create),cards.nth(0).get_by_role('button',name=edit,exact=True),cards.nth(1).get_by_role('button',name=resume,exact=True),cards.nth(0).get_by_role('button',name=pause,exact=True),cards.nth(2).get_by_role('button',name=delete,exact=True)]:
                        control.focus()
                        control.press('Enter')
                        heading=root.get_by_role('heading',name=confirm,exact=True)
                        expect(heading).to_be_focused()
                        expect(heading).to_have_attribute('tabindex','-1')
                        expect(root.locator('dl dt')).to_have_count(6)
                        page.keyboard.press('Tab')
                        expect(btn(confirm)).to_be_focused()
                        page.keyboard.press('Tab')
                        expect(btn(cancel)).to_be_focused()
                        page.keyboard.press('Enter')
                        expect(root.locator('dl')).to_have_count(0)
                        expect(control).to_be_focused()
                        assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                    page.evaluate('fixture.logout()')
                    expect(root).to_have_attribute('hidden','')
                    expect(root.locator(':scope > *')).to_have_count(0)
                    assert not errors,errors
                    print(f'PASS UX-R12 {locale}: invalid field focus, five review headings, tab navigation, cancellation focus and reset')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
