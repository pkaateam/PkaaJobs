"""UX-R56: real received tracker and stage control, synthetic offline API."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
 ('en','This application no longer matches the active status filter. Refresh applications to update the results.','Refresh applications','No applications on this page.'),
 ('km','ពាក្យសុំនេះលែងត្រូវនឹងតម្រងស្ថានភាពបច្ចុប្បន្ន។ សូមធ្វើបច្ចុប្បន្នភាពពាក្យសុំ ដើម្បីធ្វើបច្ចុប្បន្នភាពលទ្ធផល។','ធ្វើបច្ចុប្បន្នភាពពាក្យសុំ','មិនមានពាក្យសុំនៅទំព័រនេះទេ។'),
 ('zh-Hans','此申请已不符合当前状态筛选条件。请刷新申请以更新结果。','刷新申请','本页暂无申请。'),
)
FIXTURE="""
let locale='en',sessionGeneration=1,account={user:{id:'fixture'}},currentUser=account.user;
let stored='submitted',calls=[],network=0,fail=false,refreshes=0;
const hiringStages=['submitted','reviewing','shortlisted','interview','hired','rejected'];
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const applicationStageLabel=value=>value;
const canPostAsEmployer=()=>true,canApplyAsCandidate=()=>false;
const integratedCommunicationReleased=false,applicationConversation=()=>null;
const status=()=>{},requireUser=()=>{},el=id=>document.getElementById(id);
const refreshApplicationDashboards=()=>{refreshes++;};
const id='11111111-1111-4111-8111-111111111111';
const api=async(path,method,body)=>{
 calls.push({path,method,body});
 if(method==='PATCH'){
   if(fail)return [];
   stored=body.status;return [{id,status:stored}];
 }
 const query=new URL('https://fixture.invalid'+path).searchParams;
 if(query.get('jobs.companies.owner_id')!=='eq.fixture')throw Error('Missing received owner filter');
 if(query.getAll('status').some(value=>value.startsWith('eq.')&&value!=='eq.'+stored))return [];
 return [{id,applicant_id:'candidate',status:stored,applied_at:'2026-12-01T00:00:00Z',jobs:{title:'Fixture job',companies:{name:'Fixture company',owner_id:'fixture'}},application_documents:[]}];
};
window.fetch=()=>{network++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{network++;throw Error('Unexpected storage write');};
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index(' function displayApplication(')
    end=html.index(' async function reviewUnlinkedCvAttachments',start)
    tracker_start=html.index(' async function openApplicationHistory(')
    tracker_end=html.index(' function clearCandidateHistoryIfRevoked(',tracker_start)
    source=html[start:end]+'\n'+html[tracker_start:tracker_end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,warning,refresh,empty in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content('<main id="cloudRecords"></main>')
                    page.add_script_tag(content=FIXTURE+'\n'+source)
                    page.evaluate("async lang=>{locale=lang;await openApplicationHistory('submitted','received');}",lang)
                    card=page.locator('article')
                    stage=card.locator('select')
                    save=card.locator('button')
                    notice=card.locator('[data-received-filter-notice]')
                    expect(notice).to_be_hidden()
                    stage.select_option('reviewing')
                    page.evaluate('fail=true')
                    save.click()
                    expect(notice).to_be_hidden()
                    expect(stage).to_have_value('submitted')
                    page.evaluate('fail=false')
                    stage.select_option('reviewing')
                    save.click()
                    expect(notice).to_have_text(warning)
                    expect(notice).to_be_visible()
                    assert page.evaluate("stored==='reviewing'&&refreshes===2&&calls.length===4&&calls[2].method==='GET'")
                    stage.select_option('shortlisted')
                    expect(notice).to_be_visible()
                    page.evaluate('fail=true')
                    save.click()
                    expect(stage).to_have_value('reviewing')
                    expect(notice).to_be_visible()
                    page.evaluate('fail=false')
                    stage.select_option('submitted')
                    save.click()
                    expect(notice).to_be_hidden()
                    stage.select_option('reviewing')
                    save.click()
                    expect(notice).to_be_visible()
                    page.get_by_role('button',name=refresh,exact=True).click()
                    expect(card).to_have_count(0)
                    expect(page.get_by_text(empty,exact=True)).to_be_visible()
                    expect(page.locator('#cloudRecords select')).to_have_value('submitted')
                    assert page.evaluate("calls.at(-1).path.includes('status=eq.submitted')&&stored==='reviewing'&&network===0")
                    page.evaluate("async()=>{await openApplicationHistory('','received');}")
                    expect(card).to_have_count(1)
                    expect(card.locator('[data-received-filter-notice]')).to_have_count(0)
                    assert not errors, errors
                    print(f'PASS UX-R56 {lang}: received status filter mismatch guidance after confirmed save, failure retention, return to matching status, explicit refresh and unfiltered view')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
