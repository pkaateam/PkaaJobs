"""UX-R22: field-specific localized error descriptions in offline host forms."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=[
 ('en','Load / refresh alerts','Create paused alert','Review edit','Cancel','Use at most 120 characters, without control characters.','Select a listed frequency.'),
 ('km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','បោះបង់','ប្រើតួអក្សរមិនលើស ១២០ ដោយគ្មានតួអក្សរបញ្ជា។','សូមជ្រើសរើសប្រេកង់ក្នុងបញ្ជី។'),
 ('zh-Hans','加载 / 刷新提醒','创建暂停的提醒','审核编辑','取消','最多输入 120 个字符，不得包含控制字符。','请选择列表中的频率。'),
]

def description(root,field,message):
    expect(field).to_have_attribute('aria-invalid','true')
    identifier=field.get_attribute('aria-describedby')
    assert identifier and identifier.startswith('pj-alert-validation-')
    error=root.locator('[id="'+identifier+'"]')
    expect(error).to_have_count(1)
    expect(error).to_be_visible()
    expect(error).to_have_text(message)
    return identifier

def cleared(root,field,identifier):
    expect(field).to_have_attribute('aria-invalid','false')
    assert field.get_attribute('aria-describedby') is None
    expect(root.locator('[id="'+identifier+'"]')).to_be_hidden()
    expect(root.locator('[id="'+identifier+'"]')).to_have_text('')

def run():
    fixture=runpy.run_path(str(ROOT/'tests/candidate-alert-host-layout-ux.py'))
    shell,script=fixture['fixture']()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,edit,cancel,keyword_error,frequency_error in LOCALES:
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
                    root.get_by_role('button',name=refresh,exact=True).click()
                    expect(root.locator('article')).to_have_count(3)
                    create_btn=root.get_by_role('button',name=create,exact=True)
                    create_form=create_btn.locator('..')
                    edit_btn=root.locator('article').first.get_by_role('button',name=edit,exact=True)
                    edit_form=edit_btn.locator('..')
                    keyword=create_form.locator('input').first
                    frequency=create_form.locator('select')
                    edit_frequency=edit_form.locator('select')
                    keyword.evaluate("node=>{node.value='A'.repeat(121)}")
                    frequency.evaluate('node=>{node.selectedIndex=-1}')
                    create_btn.click()
                    expect(keyword).to_be_focused()
                    keyword_id=description(root,keyword,keyword_error)
                    frequency_id=description(root,frequency,frequency_error)
                    assert keyword_id!=frequency_id
                    expect(create_form.get_by_role('alert')).to_contain_text(keyword_error)
                    expect(create_form.get_by_role('alert')).to_contain_text(frequency_error)
                    assert edit_frequency.get_attribute('aria-describedby') is None
                    edit_frequency.evaluate('node=>{node.selectedIndex=-1}')
                    edit_btn.click()
                    edit_id=description(root,edit_frequency,frequency_error)
                    assert len({keyword_id,frequency_id,edit_id})==3
                    expect(edit_frequency).to_be_focused()
                    keyword.fill('Engineering')
                    cleared(root,keyword,keyword_id)
                    expect(create_form.get_by_role('alert')).not_to_contain_text(keyword_error)
                    description(root,frequency,frequency_error)
                    description(root,edit_frequency,frequency_error)
                    frequency.select_option('weekly')
                    cleared(root,frequency,frequency_id)
                    expect(create_form.get_by_role('alert')).to_have_text('')
                    description(root,edit_frequency,frequency_error)
                    edit_frequency.select_option('daily')
                    cleared(root,edit_frequency,edit_id)
                    expect(edit_form.get_by_role('alert')).to_have_text('')
                    assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                    expect(root.locator('dl')).to_have_count(0)
                    create_btn.click()
                    expect(root.locator('dl dd')).to_have_count(6)
                    expect(root.locator('dl dd').first).to_have_text('Engineering')
                    root.get_by_role('button',name=cancel,exact=True).click()
                    expect(create_btn).to_be_focused()
                    expect(root.locator('dl')).to_have_count(0)
                    assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                    page.evaluate('fixture.logout()')
                    expect(root.locator(':scope > *')).to_have_count(0)
                    assert not errors,errors
                    print(f'PASS UX-R22 {locale}: localized field descriptions, independent forms, correction, review and cleanup')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
