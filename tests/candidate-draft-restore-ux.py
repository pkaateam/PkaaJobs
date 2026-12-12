"""UX-R33: restoring a different CV invalidates only its dependent results."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
HTML = (ROOT / 'index.html').read_text(encoding='utf-8')
CONTEXT = HTML[HTML.index(' function draftContext(){'):HTML.index(" handle('cloudSave',")]
RESTORE = HTML[HTML.index(" handle('cloudLoad',"):HTML.index(" handle('cloudDeleteDraft',")]
FIXTURE = """
<textarea id="smartResume">Original CV</textarea>
<div id="smartDraftBox" hidden><textarea id="smartDraft">Original message</textarea></div>
<p id="smartMatch">Comparison</p>
<details id="smartPreparation" open><summary>Advice</summary><p id="smartPreparationText">Advice</p></details>
<div id="smartRecommendResults"><button>Old result</button></div>
<p id="smartRecommendStatus">One result</p>
<div id="smartCareerResults">Account feed</div>
<input id="smartPreferLocation" value="Kampot">
<p role="status" id="cloudStatus"></p>
"""
HARNESS = """
const el=id=>document.getElementById(id);
const account={user:{id:'fixture'}},currentUser=account.user;
const selectedCloudJob=()=>({cloudId:'vacancy'}),canApplyAsCandidate=()=>true;
let sessionGeneration=1;
const tr=(en,km,zh)=>language==='km'?km:language==='zh-Hans'?zh:en;
const status=text=>el('cloudStatus').textContent=text;
const handle=(id,fn)=>{window[id]=fn;};
const api=(url,method='GET')=>{
 if(method!=='GET'||!url.startsWith('/rest/v1/pk_drafts?'))throw Error('Unexpected operation');
 return new Promise(resolve=>{window.reply=resolve;});
};
"""

def check(page, lang, prompt):
    page.set_content(FIXTURE)
    page.evaluate('lang=>window.language=lang', lang)
    page.add_script_tag(content=HARNESS + CONTEXT + RESTORE)
    # Simulate an edit while the saved draft is loading.
    page.evaluate("""async()=>{
      const pending=cloudLoad();
      el('smartDraft').value='New edit';
      reply([{cv:'Stale CV',message:'Stale message'}]);
      await pending;
    }""")
    expect(page.locator('#smartDraft')).to_have_value('New edit')
    expect(page.locator('#smartResume')).to_have_value('Original CV')
    expect(page.locator('#cloudStatus')).to_be_empty()
    expect(page.locator('#smartDraftBox')).to_be_hidden()
    restore = """async cv=>{
      const pending=cloudLoad();
      reply([{cv,message:'Saved message'}]);
      await pending;
    }"""
    dialogs=[]
    def decide(dialog):
        dialogs.append((dialog.type,dialog.message))
        if len(dialogs)<=2:
            dialog.dismiss()
        else:
            dialog.accept()
    page.on('dialog',decide)
    page.evaluate("el('smartDraftBox').hidden=false")
    page.evaluate(restore, 'Different CV')
    expect(page.locator('#smartResume')).to_be_focused()
    expect(page.locator('#smartResume')).to_have_value('Original CV')
    expect(page.locator('#smartDraft')).to_have_value('New edit')
    expect(page.locator('#smartPreparationText')).to_be_visible()
    expect(page.locator('#smartRecommendResults button')).to_be_visible()
    cancelled={'en':'Restore cancelled','km':'បានបោះបង់ការស្ដារ','zh-Hans':'已取消恢复'}[lang]
    expect(page.get_by_role('status')).to_contain_text(cancelled)
    page.evaluate(restore, 'Original CV')
    expect(page.locator('#smartDraft')).to_be_focused()
    expect(page.locator('#smartDraft')).to_have_value('New edit')
    expect(page.locator('#smartMatch')).to_have_text('Comparison')
    page.evaluate(restore, 'Original CV')
    expect(page.locator('#smartDraft')).to_have_value('Saved message')
    expect(page.locator('#smartMatch')).to_have_text('Comparison')
    expect(page.locator('#smartPreparationText')).to_be_visible()
    expect(page.locator('#smartRecommendResults button')).to_be_visible()
    expect(page.locator('#smartRecommendStatus')).to_have_text('One result')
    page.evaluate(restore, 'Restored CV')
    expect(page.locator('#smartResume')).to_have_value('Restored CV')
    expect(page.locator('#smartDraft')).to_have_value('Saved message')
    expect(page.locator('#smartDraft')).to_be_visible()
    for field in ('smartMatch','smartPreparationText','smartRecommendResults','smartRecommendStatus'):
        expect(page.locator('#'+field)).to_be_empty()
    expect(page.locator('#smartPreparation')).to_be_hidden()
    expect(page.locator('#smartPreparation')).to_have_js_property('open',False)
    expect(page.locator('#smartCareerResults')).to_have_text('Account feed')
    expect(page.locator('#smartPreferLocation')).to_have_value('Kampot')
    expect(page.get_by_role('status')).to_contain_text(prompt)
    warning={'en':'Unsaved changes','km':'មិនទាន់រក្សាទុក','zh-Hans':'未保存的更改'}[lang]
    assert len(dialogs)==4
    for kind,text in dialogs:
        assert kind=='confirm' and warning in text
        assert all(value not in text for value in ('New edit','Original CV','Saved message','Restored CV'))
    # Identical content, an empty message and a fully empty editor need no consent.
    page.evaluate(restore, 'Restored CV')
    page.evaluate("el('smartDraft').value=''")
    page.evaluate(restore, 'Restored CV')
    expect(page.locator('#smartDraft')).to_have_value('Saved message')
    page.evaluate("()=>{el('smartResume').value='';el('smartDraft').value='';}")
    page.evaluate(restore, 'Fresh CV')
    expect(page.locator('#smartResume')).to_have_value('Fresh CV')
    expect(page.locator('#smartDraft')).to_have_value('Saved message')
    assert len(dialogs)==4
    print(f'PASS UX-R34 {lang}: localized overwrite confirmation, cancellation, editor focus and empty or identical content')
    print(f'PASS UX-R33 {lang}: stale restore ignored, message-only results retained, changed CV results cleared and preferences preserved')

if __name__ == '__main__':
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True)
        try:
            for lang,prompt in [('en','Compare the restored CV'),('km','សូមប្រៀបធៀប'),('zh-Hans','请重新比较')]:
                page=browser.new_page(offline=True,service_workers='block')
                try:
                    check(page,lang,prompt)
                finally:
                    page.close()
        finally:
            browser.close()
