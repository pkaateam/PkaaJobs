"""UX-R15: review-state controls, cancellation and exact confirmed values."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]

def run():
    fixture=runpy.run_path(str(ROOT/'tests/candidate-alert-host-interactions-ux.py'))
    shell,script=fixture['fixture']()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,edit,resume,pause,delete,confirm,cancel,success,failure in fixture['LOCALES']:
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
                    btn(refresh).click()
                    expect(root.locator('article')).to_have_count(3)
                    fields=root.locator('input,select')
                    expect(fields).to_have_count(20)
                    initial=page.evaluate('fixture.snapshot()')
                    cards=root.locator('article')
                    for control in [btn(create),cards.nth(0).get_by_role('button',name=edit,exact=True),cards.nth(1).get_by_role('button',name=resume,exact=True),cards.nth(0).get_by_role('button',name=pause,exact=True),cards.nth(2).get_by_role('button',name=delete,exact=True)]:
                        control.click()
                        expect(root.locator('dl dt')).to_have_count(6)
                        expect(root.locator('input:disabled,select:disabled')).to_have_count(20)
                        expect(btn(confirm)).to_be_enabled()
                        expect(btn(cancel)).to_be_enabled()
                        expect(root.get_by_role('heading',name=confirm,exact=True)).to_be_focused()
                        page.keyboard.press('Tab')
                        expect(btn(confirm)).to_be_focused()
                        page.keyboard.press('Tab')
                        expect(btn(cancel)).to_be_focused()
                        page.keyboard.press('Enter')
                        expect(root.locator('dl')).to_have_count(0)
                        expect(root.locator('input:enabled,select:enabled')).to_have_count(20)
                        expect(control).to_be_focused()
                        assert page.evaluate('fixture.snapshot()')==initial
                        assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                    # Confirm a real fixture mutation only after reviewing exact values.
                    form=btn(create).locator('..')
                    form.locator('input').first.fill('Reviewed engineering alert')
                    form.locator('select').select_option('weekly')
                    btn(create).click()
                    expect(root.locator('input:disabled,select:disabled')).to_have_count(20)
                    expect(root.locator('dl dd').first).to_have_text('Reviewed engineering alert')
                    btn(confirm).click()
                    expect(root.get_by_role('status').filter(has_text=success)).to_be_visible()
                    saved=page.evaluate('fixture.snapshot()')
                    assert len(saved)==4
                    row=next(r for r in saved if r['keyword']=='Reviewed engineering alert')
                    assert row['frequency']=='weekly' and row['paused'] is True
                    assert page.evaluate('fixture.counts()')=={'reads':1,'writes':1}
                    btn(refresh).click()
                    expect(root.locator('article')).to_have_count(4)
                    expect(root.locator('input:enabled,select:enabled')).to_have_count(25)
                    page.evaluate('fixture.logout()')
                    expect(root).to_have_attribute('hidden','')
                    expect(root.locator(':scope > *')).to_have_count(0)
                    assert not errors,errors
                    print(f'PASS UX-R15 {locale}: all review fields locked, five cancellation paths, exact confirmed preferences and cleanup')
                finally:
                    context.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
