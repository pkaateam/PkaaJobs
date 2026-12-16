"""UX-R37. Use the actual application editor and handlers with an in-memory draft API."""
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

HTML = (Path(__file__).resolve().parents[1] / 'index.html').read_text(encoding='utf-8')


def section(start, end):
    pos = HTML.index(start)
    return HTML[pos:HTML.index(end, pos)]


def line(marker):
    return next(row for row in HTML.splitlines() if marker in row)


MARKUP = (line('<p id="cloudStatus"') + section('<section id="smartCV"', '</div></section>')
          + '</div></section><div id="applicationsList"></div><div id="profileAvatarPreview"></div>')

HANDLERS = '\n'.join([
    line('function tr(en,km,zh)'), line('function hasVerifiedRole('),
    line('function canApplyAsCandidate('), line('const cloudAuthTranslations='),
    line('function cloudAuthText('), line('const status=message=>'),
    section('function clearAccountApplications(){', 'function openApplicationsModal()'),
    section(' function handle(id,fn){', ' let savedCloudLock='),
    section(' function currentVacancyExpiry(', ' function vacancyAfter('),
    section(' function selectedCloudJob(){', ' async function verifyApplicationVacancy('),
    section(' function loadCatalog(){', ' function parseCsv('),
    section(" const stop=new Set('and the for with", ' function savedRecommendationSkills('),
    section(" el('smartCompare').onclick=", ' function currentRecommendationPreferences('),
    section(' function draftContext(){', " handle('cloudSubmit'"),
    line("document.querySelectorAll('[data-profile-en]').forEach(label=>"),
    "el('smartCV').hidden=false;loadCatalog();",
])

FIXTURE = """
const el=id=>document.getElementById(id),$=el,locale=window.testLanguage,chinese={};
const jobs=[],imported=()=>[],isExpired=()=>false,serverSearchRows=[];
const sharedJobs=['a','b'].map(id=>({id,title:'Engineer '+id,company:'Example '+id,
  location:'Kampot',approved:true,status:'approved',expires_at:null,skills:'Excel, AutoCAD'}));
const user=id=>({id,email:id+'@example.invalid',rolesVerified:true,verifiedRoles:['candidate']});
let currentUser=user('first'),account={user:currentUser},catalog=[],sessionGeneration=1;
let applyFormRevision=0,myApplications=[],savedJobIds=[],showingOnlySaved=false;
const closeModal=()=>{},resetCompanyWorkspace=null,resetSharedVacancies=()=>loadCatalog();
const records=new Map(),calls=[];
let pause=false,resume=null;
async function api(path,method='GET',body,mode){
  const url=new URL(path,'https://fixture.invalid');
  if(url.pathname!=='/rest/v1/pk_drafts')throw Error('Unexpected operation');
  const q=url.searchParams;
  const owner=method==='POST'?body.owner_id:q.get('owner_id')?.slice(3);
  const job=method==='POST'?body.job_id:q.get('job_id')?.slice(3);
  if(owner!==account.user.id||job!==selectedCloudJob().cloudId)throw Error('Wrong draft scope');
  if(method!=='POST'&&(q.get('owner_id')!=='eq.'+owner||q.get('job_id')!=='eq.'+job))throw Error('Missing scope');
  const key=owner+'/'+job;
  calls.push(method+' '+key);
  if(method==='POST'){
    if(q.get('on_conflict')!=='owner_id,job_id'||mode!=='resolution=merge-duplicates')throw Error('Wrong save');
    records.set(key,{cv:body.cv,message:body.message});return;
  }
  if(method==='DELETE'){records.delete(key);return;}
  if(method!=='GET')throw Error('Unexpected method');
  const row=records.get(key);
  if(pause){pause=false;await new Promise(resolve=>{resume=resolve;});}
  return row?[q.get('select')==='job_id'?{job_id:job}:row]:[];
}
"""

CASES = [
    ('en','Compare and draft','Private draft saved.','No saved draft','Saved draft removed'),
    ('km','ប្រៀបធៀប និងរៀបចំសេចក្ដីព្រាង','បានរក្សាទុកសេចក្ដីព្រាងឯកជន។','មិនមានសេចក្ដីព្រាង','បានលុបសេចក្ដីព្រាង'),
    ('zh-Hans','比较并起草','私人草稿已保存。','此职位暂无','已删除保存的草稿'),
]


def exercise(page, lang, compare, saved, missing, removed):
    errors, dialogs, decisions = [], [], []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def respond(dialog):
        dialogs.append(dialog.message)
        if decisions and decisions.pop(0):
            dialog.accept()
        else:
            dialog.dismiss()

    page.on('dialog', respond)
    page.set_content(MARKUP)
    page.evaluate('lang=>window.testLanguage=lang', lang)
    page.add_script_tag(content=FIXTURE + HANDLERS)
    assert not errors, errors
    field = lambda name: page.locator('#'+name)
    cv, draft, picker, status = map(field, ('smartResume','smartDraft','smartJob','cloudStatus'))
    cv.fill('Excel synthetic CV')
    page.get_by_role('button',name=compare,exact=True).press('Enter')
    expect(draft).to_be_visible()
    for name in ('cloudLoad','cloudDeleteDraft','smartDiscardDraft','cloudSave'):
        button=field(name)
        expect(button).to_have_accessible_name(button.get_attribute('data-profile-'+('zh' if lang=='zh-Hans' else lang)))
        expect(button).to_have_accessible_description(field(button.get_attribute('aria-describedby')).text_content())
    assert 'Engineer a' in draft.input_value() and 'synthetic CV' not in draft.input_value()
    draft.fill('First message')
    field('cloudSave').click()
    expect(status).to_have_text(saved)
    assert page.evaluate("records.get('first/a')")=={'cv':'Excel synthetic CV','message':'First message'}
    cv.fill('New CV')
    draft.fill('Unsent edit')
    decisions.extend([False,True,False,True,False,True])
    field('cloudLoad').click()
    expect(cv).to_be_focused()
    expect(cv).to_have_value('New CV')
    expect(draft).to_have_value('Unsent edit')
    field('cloudLoad').click()
    expect(cv).to_have_value('Excel synthetic CV')
    expect(draft).to_have_value('First message')
    picker.select_option('1')
    expect(picker).to_have_value('0')
    expect(draft).to_have_value('First message')
    picker.select_option('1')
    expect(draft).to_be_hidden()
    field('cloudLoad').click()
    expect(status).to_contain_text(missing)
    expect(draft).to_have_value('')
    picker.select_option('0')
    field('cloudLoad').click()
    expect(draft).to_have_value('First message')
    field('cloudDeleteDraft').click()
    assert page.evaluate("records.has('first/a')")
    field('cloudDeleteDraft').click()
    expect(status).to_contain_text(removed)
    expect(draft).to_have_value('First message')
    expect(cv).to_have_value('Excel synthetic CV')
    assert page.evaluate("records.size===0 && calls.slice(-2).join(',')==='DELETE first/a,GET first/a'")
    assert not decisions and len(dialogs)==6
    assert all('First message' not in text and 'Unsent edit' not in text for text in dialogs)

    # Change accounts after the original read starts but before it completes.
    field('cloudSave').click()
    expect(status).to_have_text(saved)
    page.evaluate('()=>{pause=true}')
    field('cloudLoad').click()
    expect(field('cloudLoad')).to_be_disabled()
    page.evaluate("""()=>{
      sessionGeneration++;account=null;currentUser=null;clearAccountApplications();
      currentUser=user('second');account={user:currentUser};resume();
    }""")
    expect(field('cloudLoad')).to_be_enabled()
    expect(status).to_be_empty()
    expect(cv).to_have_value('')
    expect(draft).to_have_value('')
    expect(draft).to_be_hidden()
    field('cloudLoad').click()
    expect(status).to_contain_text(missing)
    assert page.evaluate("calls.at(-1)==='GET second/a' && records.size===1 && records.has('first/a')")
    assert not errors and len(dialogs)==6
    print(f'PASS UX-R37 {lang}: create, edit, save, restore, switch, delete, late response isolation and accessible labels')


if __name__=='__main__':
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True)
        try:
            for case in CASES:
                page=browser.new_page(offline=True,service_workers='block')
                try:
                    exercise(page,*case)
                finally:
                    page.close()
        finally:
            browser.close()
