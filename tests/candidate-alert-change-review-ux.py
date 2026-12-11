"""UX-R24: localized before/after review, unchanged values and explicit writes."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
WORDS={
 'en':('Changes to saved alert','Current','Proposed','No preferences changed.','Job keywords','Frequency','Daily','Weekly','Status','Active','Paused'),
 'km':('ការផ្លាស់ប្តូរការជូនដំណឹងដែលបានរក្សាទុក','បច្ចុប្បន្ន','ស្នើថ្មី','មិនមានការផ្លាស់ប្តូរចំណូលចិត្តទេ។','ពាក្យគន្លឹះការងារ','ប្រេកង់','ប្រចាំថ្ងៃ','ប្រចាំសប្តាហ៍','ស្ថានភាព','សកម្ម','ផ្អាក'),
 'zh-Hans':('已保存提醒的变更','当前','拟修改为','偏好没有变更。','职位关键词','频率','每日','每周','状态','启用','已暂停'),
}
def run():
    fixture=runpy.run_path(str(ROOT/'tests/candidate-alert-host-interactions-ux.py'))
    shell,script=fixture['fixture']()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,edit,resume,pause,delete,confirm,cancel,success,failure in fixture['LOCALES']:
                heading,current,proposed,no_changes,keywords,frequency,daily,weekly,status,active,paused=WORDS[locale]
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
                    btn=lambda name:root.get_by_role('button',name=name,exact=True)
                    btn(refresh).click()
                    expect(root.locator('article')).to_have_count(3)
                    before=page.evaluate('fixture.snapshot()')
                    card=root.locator('article').first
                    edit_btn=card.get_by_role('button',name=edit,exact=True)
                    region=root.get_by_role('region',name=heading,exact=True)
                    edit_btn.click()
                    expect(region).to_be_visible()
                    expect(region.get_by_text(no_changes,exact=True)).to_be_visible()
                    expect(region.locator('li')).to_have_count(0)
                    btn(cancel).click()
                    expect(region).to_have_count(0)
                    edit_btn.click()
                    btn(cancel).click()
                    form=edit_btn.locator('..')
                    old_keyword=form.locator('input').first.input_value()
                    old_frequency=form.locator('select').input_value()
                    chosen='weekly' if old_frequency!='weekly' else 'daily'
                    assert old_frequency in ('daily','weekly')
                    old_label=daily if old_frequency=='daily' else weekly
                    new_label=weekly if chosen=='weekly' else daily
                    form.locator('input').first.fill('  Reviewed engineer  ')
                    form.locator('select').select_option(chosen)
                    edit_btn.click()
                    expect(root.locator('dl dd')).to_have_count(6)
                    expect(root.locator('dl dd').first).to_have_text('Reviewed engineer')
                    expect(region.locator('li')).to_have_count(2)
                    for i,label,old,new in [(0,keywords,old_keyword,'Reviewed engineer'),(1,frequency,old_label,new_label)]:
                        item=region.locator('li').nth(i)
                        expect(item.locator('strong')).to_have_text(label)
                        expect(item.locator('p').nth(0)).to_have_text(current+': '+old)
                        expect(item.locator('p').nth(1)).to_have_text(proposed+': '+new)
                    assert page.evaluate('fixture.snapshot()')==before
                    assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                    btn(cancel).click()
                    expect(region).to_have_count(0)
                    expect(edit_btn).to_be_focused()
                    expect(form.locator('input').first).to_have_value('Reviewed engineer')
                    card.get_by_role('button',name=pause,exact=True).click()
                    expect(region.locator('li')).to_have_count(1)
                    expect(region.locator('li strong')).to_have_text(status)
                    expect(region.locator('li p').nth(0)).to_have_text(current+': '+active)
                    expect(region.locator('li p').nth(1)).to_have_text(proposed+': '+paused)
                    btn(cancel).click()
                    btn(create).click()
                    expect(region).to_have_count(0)
                    btn(cancel).click()
                    card.get_by_role('button',name=delete,exact=True).click()
                    expect(region).to_have_count(0)
                    btn(cancel).click()
                    assert page.evaluate('fixture.snapshot()')==before
                    assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                    form.locator('input').first.fill('Confirmed engineer')
                    edit_btn.click()
                    expect(region.locator('li')).to_have_count(1)
                    btn(confirm).click()
                    expect(root.get_by_role('status').filter(has_text=success)).to_be_visible()
                    after=page.evaluate('fixture.snapshot()')
                    expected=[dict(row,keyword='Confirmed engineer') if row['id']==before[0]['id'] else row for row in before]
                    assert after==expected
                    assert page.evaluate('fixture.counts()')=={'reads':1,'writes':1}
                    page.evaluate('fixture.logout()')
                    expect(root.locator(':scope > *')).to_have_count(0)
                    assert not errors,errors
                    print(f'PASS UX-R24 {locale}: exact change comparison, no-change review, pause, cancel and confirmed update')
                finally:
                    context.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
