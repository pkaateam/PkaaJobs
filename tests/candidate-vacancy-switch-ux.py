"""UX-R35 exercises production vacancy selection handlers with offline synthetic listings."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

html = (Path(__file__).resolve().parents[1] / 'index.html').read_text(encoding='utf-8')

def fragment(start, end):
    i = html.index(start)
    return html[i:html.index(end, i)]

source = (
    fragment(' function loadCatalog(){', ' function parseCsv(')
    + fragment(' function clearDraft(){', ' function savedRecommendationSkills(')
    + fragment(' const cardSnapshot=JSON.stringify(eligible.find', "const bookmark=document.createElement('button')")
)
fixture = """
<select id="smartJob"></select><textarea id="smartResume">Private CV</textarea>
<div id="smartDraftBox"><textarea id="smartDraft"></textarea></div>
<p role="status" id="smartMatch"></p><details id="smartPreparation"><p id="smartPreparationText"></p></details>
<button id="smartDiscardDraft">Discard</button><div id="card"><button id="select">Open</button></div>
"""
setup = """
const el=id=>document.getElementById(id),tr=(en,km,zh)=>language==='km'?km:language==='zh-Hans'?zh:en;
const jobs=[],imported=()=>[],isExpired=()=>false,serverSearchRows=[],serverRows=null;
const a={id:'a',title:'Engineer',company:'A',location:'Kampot',approved:true,status:'approved',expires_at:null};
const b={...a,id:'b',title:'Designer',company:'B'};
let sharedJobs=[a,b],catalog=[],sessionGeneration=1;
const currentVacancyExpiry=v=>v===null||Date.parse(v)>Date.now();
const card=el('card'),select=el('select'),row=b,eligible=sharedJobs;
const choose=()=>{},out={},renderSharedVacancyCards=()=>{};
const seed=()=>{
 el('smartDraft').value='Private message';
 el('smartDraftBox').hidden=false;
 el('smartMatch').textContent='Comparison';
 el('smartPreparation').hidden=false;
 el('smartPreparation').open=true;
 el('smartPreparationText').textContent='Advice';
};
loadCatalog();seed();
"""
def check(page, lang, warning, notice):
    page.set_content(fixture+'<dialog id="pkaiTools" open></dialog>')
    page.evaluate('lang=>window.language=lang',lang)
    page.add_script_tag(content=setup+source)
    prompts=[]
    def respond(dialog):
        prompts.append(dialog.message)
        if len(prompts) in (3,4):
            dialog.accept()
        else:
            dialog.dismiss()
    page.on('dialog',respond)
    picker=page.locator('#smartJob')
    draft=page.locator('#smartDraft')
    card=page.locator('#select')
    picker.focus()
    picker.press('ArrowDown')
    expect(picker).to_be_focused()
    expect(picker).to_have_value('0')
    card.click()
    expect(card).to_be_focused()
    expect(picker).to_have_value('0')
    expect(draft).to_have_value('Private message')
    expect(page.locator('#smartMatch')).to_have_text('Comparison')
    expect(page.locator('#smartPreparationText')).to_be_visible()
    card.click()
    expect(picker).to_have_value('1')
    expect(picker).to_be_focused()
    expect(draft).to_have_value('')
    expect(draft).to_be_hidden()
    expect(page.locator('#smartPreparation')).to_be_hidden()
    page.evaluate('seed()')
    card.click()
    expect(draft).to_have_value('Private message')
    assert len(prompts)==3
    picker.select_option('0')
    expect(draft).to_have_value('')
    expect(picker).to_have_value('0')
    expect(page.locator('#smartResume')).to_have_value('Private CV')
    assert len(prompts)==4 and all(warning in p and 'Private' not in p for p in prompts)
    page.evaluate('()=>{seed();sharedJobs=[b,a];loadCatalog()}')
    expect(picker).to_have_value('1')
    expect(page.locator('#smartMatch')).to_have_text('Comparison')
    for rows in ('[b]', '[a,{...a}]', '[{...a,title:"Changed"}]', '[{...a,expires_at:"2000-01-01"}]'):
        page.evaluate('()=>{el("smartDraft").value="";sharedJobs=[a,b];loadCatalog();el("smartJob").value="0";seed();sharedJobs='+rows+';loadCatalog()}')
        expect(picker).to_have_value('')
        expect(draft).to_be_visible()
        expect(draft).to_have_value('Private message')
        expect(page.get_by_role('status')).to_contain_text(notice)
        expect(page.locator('#smartPreparation')).to_be_hidden()
        page.evaluate('()=>{sharedJobs=[a,b];loadCatalog()}')
        expect(picker).to_have_value('')
    assert len(prompts)==4
    picker.select_option('1')
    expect(picker).to_have_value('')
    expect(draft).to_have_value('Private message')
    assert len(prompts)==5
    # The listing expires while the user is deciding.
    page.evaluate("()=>{window.confirm=()=>{b.expires_at='2000-01-01';return true}}")
    picker.select_option('1')
    expect(picker).to_have_value('')
    expect(draft).to_have_value('Private message')
    print(f'PASS UX-R35 {lang}: dropdown and card consent, focus, catalogue refresh, detached draft and expiry')

if __name__=='__main__':
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True)
        try:
            for args in [('en','Switch vacancies','without a selected vacancy'),('km','ប្ដូរការងារ','សេចក្ដីព្រាង'),('zh-Hans','切换职位','未选择职位')]:
                page=browser.new_page(offline=True,service_workers='block')
                try:
                    check(page,*args)
                finally:
                    page.close()
        finally:
            browser.close()
