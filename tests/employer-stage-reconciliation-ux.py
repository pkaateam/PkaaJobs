"""UX-R58: reconcile uncertain employer decisions without replaying a write."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LOCALES = (
    ('en', 'Checking the current hiring stage…', 'Refresh hiring stage', 'Application refreshed. Current status: '),
    ('km', 'កំពុងពិនិត្យដំណាក់កាលជ្រើសរើសបច្ចុប្បន្ន…', 'ធ្វើបច្ចុប្បន្នភាពដំណាក់កាលជ្រើសរើស', 'បានធ្វើបច្ចុប្បន្នភាពពាក្យសុំ។ ស្ថានភាពបច្ចុប្បន្ន៖ '),
    ('zh-Hans', '正在核对当前招聘阶段…', '刷新招聘阶段', '申请已刷新。当前状态：'),
)
FIXTURE = """
let locale='en',sessionGeneration=1,account={user:{id:'employer'}},currentUser=account.user;
let allowed=true,readResult,resolveRead,delayed=true,network=0,refreshes=0,historyReads=0;
const calls=[],messages=[];
const hiringStages=['submitted','reviewing','shortlisted','interview','hired','rejected'];
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const applicationStageLabel=value=>value;
const canPostAsEmployer=()=>allowed,canApplyAsCandidate=()=>false;
const integratedCommunicationReleased=false,applicationConversation=()=>null;
const status=message=>messages.push(message);
const refreshApplicationDashboards=()=>{refreshes++;};
const row={id:'one',company_id:'company',applicant_id:'candidate',status:'submitted',
  applied_at:'2026-12-01T00:00:00Z',jobs:{title:'Job',companies:{owner_id:'employer'}}};
const snapshot=value=>({...row,status:value});
const api=async(path,method='GET',body)=>{
  if(path.startsWith('/rest/v1/application_status_history?')){
    historyReads++;
    return [{application_id:row.id,old_status:'submitted',new_status:row.status,created_at:row.applied_at}];
  }
  calls.push({path,method,body});
  if(method==='PATCH')throw Error('Lost response');
  if(delayed)return new Promise(resolve=>{resolveRead=resolve;});
  if(readResult===undefined)throw Error('Read unavailable');
  return readResult;
};
window.fetch=()=>{network++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{network++;throw Error('Unexpected storage write');};
"""

def exercise(page, lang, checking, retry, refreshed):
    page.evaluate("""lang=>{
        locale=lang;
        document.querySelector('main').append(displayApplication(row,'employer',1,null,'submitted'));
    }""", lang)
    card = page.locator('article')
    stage = card.locator('select')
    save = card.locator('button').first
    notice = card.locator('[role=status]').first
    warning = card.locator('[data-received-filter-notice]')
    reload_stage = card.get_by_role('button', name=retry, exact=True)
    history = card.locator('details').nth(1)
    history.locator('summary').click()
    expect(history.locator('li')).to_contain_text('submitted')

    stage.select_option('reviewing')
    save.click()
    expect(notice).to_have_text(checking)
    expect(stage).to_have_value('submitted')
    expect(stage).to_be_disabled()
    expect(save).to_be_disabled()
    expect(warning).to_be_hidden()
    save.evaluate('button=>button.onclick()')
    assert page.evaluate("""()=>{
        const q=new URL(calls[1].path,'https://fixture.invalid').searchParams;
        return calls.length===2 && calls[0].method==='PATCH' && calls[1].method==='GET' &&
          calls[1].body===undefined && calls[1].path.startsWith('/rest/v1/applications?') &&
          q.get('id')==='eq.one' && q.get('company_id')==='eq.company' &&
          q.get('jobs.companies.owner_id')==='eq.employer' && q.get('status')==='neq.draft' &&
          q.get('select')==='id,applicant_id,company_id,status,jobs!inner(companies!inner(owner_id))' &&
          row.status==='submitted' && refreshes===0 && messages.length===0;
    }""")

    # The write committed but the response was lost. Read back without a second PATCH.
    page.evaluate("()=>resolveRead([snapshot('reviewing')])")
    expect(notice).to_have_text(refreshed+'reviewing')
    expect(stage).to_have_value('reviewing')
    expect(stage).to_be_enabled()
    expect(save).to_be_enabled()
    expect(warning).to_be_visible()
    expect(history.locator('li')).to_contain_text('reviewing')
    assert page.evaluate("refreshes===1 && historyReads===2 && calls.length===2 && row.status==='reviewing'")

    # A failed read must never enable another write, even for a direct handler call.
    page.evaluate('delayed=false')
    stage.select_option('interview')
    save.click()
    expect(reload_stage).to_be_visible()
    assert page.evaluate("calls.length===4 && calls[2].path.includes('status=eq.reviewing')")
    for response in ("[]", "[snapshot('draft')]", "[snapshot('invalid')]", "[snapshot('hired'),snapshot('rejected')]",
                     "[{...row,id:'other'}]", "[{...row,company_id:'other'}]", "[{...row,applicant_id:'other'}]",
                     "[{...row,jobs:{companies:{owner_id:'other'}}}]"):
        page.evaluate('readResult='+response)
        reload_stage.click()
        expect(stage).to_be_disabled()
        expect(stage).to_have_value('reviewing')
        expect(save).to_be_disabled()
        expect(reload_stage).to_be_enabled()
        save.evaluate('button=>button.onclick()')
        assert page.evaluate("row.status==='reviewing' && refreshes===1 && calls.filter(c=>c.method==='PATCH').length===2")

    # A different confirmed result wins. Ignore repeated clicks during the read.
    page.evaluate('delayed=true')
    reload_stage.click()
    expect(reload_stage).to_be_disabled()
    count = page.evaluate('calls.length')
    reload_stage.evaluate('button=>button.onclick()')
    assert page.evaluate('calls.length') == count
    page.evaluate("()=>resolveRead([snapshot('submitted')])")
    expect(notice).to_have_text(refreshed+'submitted')
    expect(reload_stage).to_have_count(0)
    expect(warning).to_be_hidden()
    expect(stage).to_have_value('submitted')
    expect(save).to_be_enabled()
    assert page.evaluate('refreshes===2 && historyReads===3')

    # A concurrent candidate withdrawal is visible but never editable.
    stage.select_option('shortlisted')
    save.click()
    expect(notice).to_have_text(checking)
    page.evaluate("()=>resolveRead([snapshot('withdrawn')])")
    expect(notice).to_have_text(refreshed+'withdrawn')
    expect(stage).to_be_hidden()
    expect(save).to_be_hidden()
    expect(warning).to_be_visible()
    assert page.evaluate("row.status==='withdrawn' && refreshes===3 && calls.filter(c=>c.method==='PATCH').length===3")

    for change in ('sessionGeneration++', 'allowed=false', 'document.querySelector("article").remove()'):
        page.evaluate("""()=>{
            sessionGeneration=1;allowed=true;row.status='submitted';
            document.querySelector('main').replaceChildren(displayApplication(row,'employer',1));
        }""")
        stage.select_option('reviewing')
        save.click()
        expect(notice).to_have_text(checking)
        before = page.evaluate('[calls.length,messages.length,refreshes]')
        page.evaluate("async()=>{"+change+";resolveRead([snapshot('hired')]);await new Promise(r=>setTimeout(r,0));}")
        assert page.evaluate('[calls.length,messages.length,refreshes]') == before
        assert page.evaluate("row.status==='submitted' && network===0")


def run():
    html = (ROOT/'index.html').read_text(encoding='utf-8')
    start = html.index(' function displayApplication(')
    end = html.index(' async function reviewUnlinkedCvAttachments', start)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),
                                    headless=True, args=['--disable-background-networking'])
        try:
            for lang,checking,retry,refreshed in LOCALES:
                context = browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page = context.new_page()
                    errors = []
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content('<main></main>')
                    page.add_script_tag(content=FIXTURE+'\n'+html[start:end])
                    exercise(page,lang,checking,retry,refreshed)
                    assert not errors, errors
                    print(f'PASS UX-R58 {lang}: owner-scoped refresh, blocked retries, recovery, withdrawal and stale completion')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
