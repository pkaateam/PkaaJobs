"""UX-R29: offline regression of actual career preference markup and reset handler."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','Clear current search filters','Current search filters cleared. Saved preferences are unchanged.'),
    ('km','សម្អាតតម្រងស្វែងរកបច្ចុប្បន្ន','បានសម្អាតតម្រងស្វែងរកបច្ចុប្បន្ន។ ចំណូលចិត្តដែលបានរក្សាទុកមិនផ្លាស់ប្ដូរ។'),
    ('zh-Hans','清除当前搜索筛选','已清除当前搜索筛选，已保存的偏好不变。'),
)

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<fieldset id="smartPreferenceScope"')
    end=html.index('<div id="smartDraftBox"',start)
    markup=html[start:end]
    start=html.index(' function clearCareerSearchScope(){')
    end=html.index(' function preferenceStorageKey(',start)
    source=html[start:end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,button,status in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(markup+'<textarea id="smartResume">Private CV</textarea><textarea id="smartDraft">Existing draft</textarea>')
                    page.evaluate("""lang=>{window.el=id=>document.getElementById(id);window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;const key=lang==='km'?'profileKm':lang==='zh-Hans'?'profileZh':'profileEn';document.querySelectorAll('[data-profile-en]').forEach(n=>n.textContent=n.dataset[key]);window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};}""",lang)
                    page.add_script_tag(content=source)
                    for group,help_id in [('smartPreferenceScope','smartPreferenceScopeHelp'),('smartAccountPreferenceScope','smartAccountPreferenceHelp'),('smartSearchPreferenceScope','smartSearchPreferenceHelp')]:
                        expect(page.locator('#'+group+' > legend')).to_be_visible()
                        expect(page.locator('#'+group+' #'+help_id)).to_be_visible()
                    expect(page.locator('#smartRecommendationGuidance')).to_be_visible()
                    page.evaluate("""()=>{el('smartPreferLocation').value='Phnom Penh';el('smartPreferType').value='Full-time';el('smartPreferMode').value='Remote';el('smartCareerAlerts').checked=true;el('smartPreferIndustry').value='Engineering';el('smartPreferLevel').value='Senior';el('smartRecommendResults').textContent='Old search';el('smartCareerResults').textContent='Account feed';}""")
                    page.get_by_role('button',name=button,exact=True).click()
                    for field,value in [('smartPreferIndustry',''),('smartPreferLevel',''),('smartPreferLocation','Phnom Penh'),('smartPreferType','Full-time'),('smartPreferMode','Remote'),('smartResume','Private CV'),('smartDraft','Existing draft')]:
                        expect(page.locator('#'+field)).to_have_value(value)
                    expect(page.locator('#smartCareerAlerts')).to_be_checked()
                    expect(page.locator('#smartRecommendResults')).to_be_empty()
                    expect(page.locator('#smartCareerResults')).to_have_text('Account feed')
                    expect(page.locator('#smartRecommendStatus')).to_have_text(status)
                    assert page.evaluate('()=>writes===0')
                    print(f'PASS UX-R29 {lang}: preference scope guidance, explicit temporary reset, preserved CV, draft and account feed, no writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
