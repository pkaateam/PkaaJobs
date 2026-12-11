"""UX-R28: offline DOM coverage of the actual saved profile summary and skills navigation."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=[
    ('en','Saved professional profile fields','These fields are optional. Completeness is not a skills assessment.','Edit professional skills'),
    ('km','ព័ត៌មានវិជ្ជាជីវៈដែលបានរក្សាទុក','ព័ត៌មានទាំងនេះជាជម្រើស។ ភាពពេញលេញមិនមែនជាការវាយតម្លៃជំនាញទេ។','កែសម្រួលជំនាញវិជ្ជាជីវៈ'),
    ('zh-Hans','已保存的职业资料字段','这些字段为选填项。资料完整度不代表技能评估。','编辑专业技能'),
]

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('function profileCompletenessPercent(values){')
    end=html.index('function updateProfileCompleteness(){',start)
    source=html[start:end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,label,guidance,button in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content('<dialog id="pkaiTools"><div id="candidateProfileCompleteness"></div></dialog><input id="profName"><textarea id="prof_skills"></textarea>')
                    page.evaluate("""lang=>{window.$=id=>document.getElementById(id);window.currentUser={id:'synthetic',profileLoaded:true};window.allowed=true;window.opened=0;window.canApplyAsCandidate=()=>allowed;window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;window.openProfileModal=()=>{opened++};}""",lang)
                    page.add_script_tag(content=source+'\nwindow.renderFixture=renderCandidateProfileCompleteness;')
                    out=page.locator('#candidateProfileCompleteness')
                    page.evaluate('()=>renderFixture()')
                    expect(out.locator('p').nth(1)).to_have_text(label+' — 0/7')
                    expect(out.locator('p').nth(2)).to_have_text(guidance)
                    page.evaluate("""()=>{Object.assign(currentUser,{skills:'Synthetic skills private value',education:' ',job_preferences:'Full-time'});renderFixture()}""")
                    expect(out.locator('p').nth(1)).to_have_text(label+' — 2/7')
                    assert 'Synthetic skills private value' not in out.inner_text()
                    expect(out.locator('p').first).to_contain_text('18%')
                    page.evaluate("""()=>{for(const key of ['discipline','exp','education','employment_history','skills','qualifications','job_preferences'])currentUser[key]='filled';renderFixture();$('pkaiTools').showModal()}""")
                    expect(out.locator('p').nth(1)).to_have_text(label+' — 7/7')
                    shortcut=out.get_by_role('button',name=button,exact=True)
                    shortcut.click()
                    expect(page.locator('#prof_skills')).to_be_focused()
                    assert page.evaluate('()=>opened===1&&!$("pkaiTools").open')
                    page.evaluate("""()=>{window.previousShortcut=$('candidateProfileCompleteness').querySelectorAll('button')[1];currentUser={id:'other',profileLoaded:false};previousShortcut.click();renderFixture()}""")
                    expect(out).to_be_empty()
                    assert page.evaluate('()=>opened===1')
                    page.evaluate("""()=>{currentUser={id:'other',profileLoaded:true};allowed=false;renderFixture()}""")
                    expect(out).to_be_empty()
                    print(f'PASS UX-R28 {lang}: saved professional field counts, optional guidance, skills focus, account and role cleanup')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
