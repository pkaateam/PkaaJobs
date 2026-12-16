"""UX-R30: offline browser regression for explicitly discarding the local draft."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','Discard current draft','Current draft discarded. Your CV and selected vacancy are unchanged.'),
    ('km','បោះបង់សេចក្ដីព្រាងបច្ចុប្បន្ន','បានបោះបង់សេចក្ដីព្រាងបច្ចុប្បន្ន។ CV និងការងារដែលបានជ្រើសនៅដដែល។'),
    ('zh-Hans','放弃当前草稿','已放弃当前草稿。简历和所选职位保持不变。'),
)

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<div id="smartDraftBox"')
    end=html.index('</div></section>',start)+len('</div>')
    markup=html[start:end]
    start=html.index(' function clearDraft(){')
    end=html.index(" el('smartResume').oninput=",start)
    source=html[start:end]
    fixture='<textarea id="smartResume">Private CV</textarea><select id="smartJob"><option value="synthetic">Synthetic vacancy</option></select><button id="smartCompare">Compare</button><p id="smartMatch" role="status">Comparison</p><details id="smartPreparation" open><summary>Preparation</summary><p id="smartPreparationText">Advice</p></details><div id="smartRecommendResults">Recommendations</div><div id="smartCareerResults">Account feed</div>'
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,label,status in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(fixture+markup)
                    page.evaluate("""lang=>{window.el=id=>document.getElementById(id);window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;const key=lang==='km'?'profileKm':lang==='zh-Hans'?'profileZh':'profileEn';document.querySelectorAll('[data-profile-en]').forEach(n=>n.textContent=n.dataset[key]);window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};el('smartDraftBox').hidden=false;el('smartDraft').value='Working draft';}""",lang)
                    page.add_script_tag(content=source)
                    discard=page.get_by_role('button',name=label,exact=True)
                    expect(page.locator('#smartDiscardDraftHelp')).to_be_visible()
                    assert discard.get_attribute('aria-describedby')=='smartDiscardDraftHelp'
                    page.once('dialog',lambda d:d.dismiss())
                    discard.click()
                    expect(page.locator('#smartDraft')).to_have_value('Working draft')
                    expect(page.locator('#smartMatch')).to_have_text('Comparison')
                    expect(page.locator('#smartPreparationText')).to_have_text('Advice')
                    expect(page.locator('#smartDraftBox')).to_be_visible()
                    page.once('dialog',lambda d:d.accept())
                    discard.click()
                    expect(page.locator('#smartDraft')).to_have_value('')
                    expect(page.locator('#smartDraftBox')).to_be_hidden()
                    expect(page.locator('#smartPreparation')).to_be_hidden()
                    expect(page.locator('#smartPreparationText')).to_be_empty()
                    expect(page.locator('#smartMatch')).to_have_text(status)
                    expect(page.locator('#smartResume')).to_have_value('Private CV')
                    expect(page.locator('#smartJob')).to_have_value('synthetic')
                    expect(page.locator('#smartCompare')).to_be_focused()
                    expect(page.locator('#smartRecommendResults')).to_have_text('Recommendations')
                    expect(page.locator('#smartCareerResults')).to_have_text('Account feed')
                    assert page.evaluate('()=>discardCurrentApplicationDraft()===false&&writes===0')
                    print(f'PASS UX-R30 {lang}: explicit draft discard confirmation, cancellation, comparison cleanup, preserved CV and vacancy, focus recovery and no writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
