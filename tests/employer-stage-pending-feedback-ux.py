"""UX-R57: localized in-flight stage feedback, offline synthetic responses."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
 ('en','Saving hiring stage…','Hiring stage saved.','Could not confirm the hiring stage. Refresh it before making another change.'),
 ('km','កំពុងរក្សាទុកដំណាក់កាលជ្រើសរើស…','បានរក្សាទុកដំណាក់កាលជ្រើសរើស។','មិនអាចបញ្ជាក់ដំណាក់កាលជ្រើសរើសបានទេ។ សូមធ្វើបច្ចុប្បន្នភាពមុនពេលកែប្រែម្ដងទៀត។'),
 ('zh-Hans','正在保存招聘阶段…','招聘阶段已保存。','无法确认招聘阶段。请先刷新再更改。'),
)
FIXTURE="""
let locale='en',sessionGeneration=1,account={user:{id:'fixture'}},currentUser=account.user,allowed=true;
let response=[{id:'app-one',status:'reviewing'}],calls=[],globalFeedback=[],refreshes=0,network=0,deferred=false,resolveUpdate;
const hiringStages=['submitted','reviewing','shortlisted','interview','hired','rejected'];
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const applicationStageLabel=value=>value;
const canPostAsEmployer=()=>allowed,canApplyAsCandidate=()=>false;
const integratedCommunicationReleased=false;
const applicationConversation=()=>null;
const status=message=>globalFeedback.push(message);
const refreshApplicationDashboards=()=>{refreshes++;};
const api=async(path,method,body,prefer)=>{
 calls.push({path,method,body,prefer});
 if(deferred)return new Promise(resolve=>{resolveUpdate=resolve;});
 return response;
};
const row={id:'app-one',applicant_id:'candidate',status:'submitted',applied_at:'2026-12-01T00:00:00Z',jobs:{title:'Fixture job',companies:{name:'Fixture company',owner_id:'fixture'}},application_documents:[]};
window.fetch=()=>{network++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{network++;throw Error('Unexpected storage write');};
"""

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index(' function displayApplication(')
    end=html.index(' async function reviewUnlinkedCvAttachments',start)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,pending,saved,failed in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content('<main id="out"></main>')
                    page.add_script_tag(content=FIXTURE+'\n'+html[start:end])
                    page.evaluate("lang=>{locale=lang;deferred=true;document.getElementById('out').append(displayApplication(row,'fixture',1));}",lang)
                    select=page.locator('article select')
                    save=page.locator('article button').first
                    notice=page.locator('article [role=status]')
                    select.select_option('reviewing')
                    save.click()
                    expect(notice).to_have_text(pending)
                    expect(save).to_be_disabled()
                    expect(select).to_be_disabled()
                    page.evaluate("async()=>{await document.querySelector('article button').onclick();}")
                    assert page.evaluate("calls.length===1&&row.status==='submitted'&&refreshes===0&&globalFeedback.length===0")
                    page.evaluate("()=>resolveUpdate([{id:'app-one',status:'reviewing'}])")
                    expect(notice).to_have_text(saved)
                    expect(save).to_be_enabled()
                    expect(select).to_be_enabled()
                    assert page.evaluate("row.status==='reviewing'&&refreshes===1")
                    select.select_option('shortlisted')
                    save.click()
                    expect(notice).to_have_text(pending)
                    page.evaluate("()=>resolveUpdate([])")
                    page.wait_for_function("calls.length===3 && calls[2].method==='GET'")
                    expect(save).to_be_disabled()
                    expect(select).to_be_disabled()
                    page.evaluate("()=>resolveUpdate([])")
                    expect(notice).to_have_text(failed)
                    expect(select).to_have_value('reviewing')
                    expect(save).to_be_disabled()
                    expect(select).to_be_disabled()
                    assert page.evaluate("row.status==='reviewing'&&refreshes===1&&calls.length===3")
                    page.locator('article button').last.click()
                    expect(save).to_be_disabled()
                    page.evaluate("()=>resolveUpdate([{...row}])")
                    expect(save).to_be_enabled()
                    expect(select).to_be_enabled()
                    assert page.evaluate("row.status==='reviewing'&&refreshes===2&&calls.length===4&&calls[3].method==='GET'")
                    select.select_option('shortlisted')
                    save.click()
                    expect(notice).to_have_text(pending)
                    page.evaluate("()=>{sessionGeneration++;resolveUpdate([{id:'app-one',status:'shortlisted'}]);}")
                    expect(notice).to_have_text('')
                    expect(save).to_be_enabled()
                    assert page.evaluate("row.status==='reviewing'&&refreshes===2&&calls.length===5&&globalFeedback.length===3&&network===0")
                    assert not errors, errors
                    print(f'PASS UX-R57 {lang}: localized in-flight feedback, duplicate suppression, confirmed save, failed response and stale completion cleanup')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
