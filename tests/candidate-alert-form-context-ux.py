"""UX-R23: distinct localized accessible form names and filtering."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=[
 ('en','Load / refresh alerts','Create paused alert','Review edit','Cancel','Paused only','All alerts'),
 ('km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','បោះបង់','ផ្អាកប៉ុណ្ណោះ','ការជូនដំណឹងទាំងអស់'),
 ('zh-Hans','加载 / 刷新提醒','创建暂停的提醒','审核编辑','取消','仅暂停','全部提醒'),
]
def run():
    fixture=runpy.run_path(str(ROOT/'tests/candidate-alert-host-layout-ux.py'))
    shell,script=fixture['fixture']()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,edit,cancel,paused,all_label in LOCALES:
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
                    expect(root.get_by_role('form')).to_have_count(0)
                    root.get_by_role('button',name=refresh,exact=True).click()
                    expect(root.get_by_role('form')).to_have_count(4)
                    create_form=root.get_by_role('form',name=create,exact=True)
                    expect(create_form).to_have_count(1)
                    expect(create_form.locator('input,select')).to_have_count(5)
                    cards=root.locator('article')
                    names=[]
                    for i in range(3):
                        card=cards.nth(i)
                        title=card.locator('h3').inner_text()
                        name=f'{edit} {i+1}: {title}'
                        names.append(name)
                        form=card.get_by_role('form',name=name,exact=True)
                        expect(form).to_have_count(1)
                        expect(form.locator('input,select')).to_have_count(5)
                        expect(form.get_by_role('button',name=edit,exact=True)).to_have_count(1)
                    assert len(set(names+[create]))==4
                    root.get_by_role('button',name=paused,exact=True).click()
                    expect(root.get_by_role('form')).to_have_count(2)
                    expect(create_form).to_be_visible()
                    root.get_by_role('button',name=all_label,exact=True).click()
                    expect(root.get_by_role('form')).to_have_count(4)
                    for name in names:
                        expect(root.get_by_role('form',name=name,exact=True)).to_be_visible()
                    edit_btn=root.get_by_role('form',name=names[0],exact=True).get_by_role('button',name=edit,exact=True)
                    edit_btn.click()
                    expect(root.locator('dl dd')).to_have_count(6)
                    root.get_by_role('button',name=cancel,exact=True).click()
                    expect(edit_btn).to_be_focused()
                    expect(root.get_by_role('form')).to_have_count(4)
                    assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                    page.evaluate('fixture.logout()')
                    expect(root.locator(':scope > *')).to_have_count(0)
                    expect(root.get_by_role('form',include_hidden=True)).to_have_count(0)
                    assert not errors,errors
                    print(f'PASS UX-R23 {locale}: distinct named forms, filter visibility, confirmation focus and cleanup')
                finally:
                    context.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
