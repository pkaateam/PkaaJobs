"""C20 native Chromium DOM regression using actual tracker and microsecond ordering; synthetic API only."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = """
let account={user:{id:'owner'}},currentUser=account.user,sessionGeneration=1;
let candidate=true,employer=true,calls=[],response=[],failure=false,hold=false,release;
const el=id=>document.getElementById(id),requireUser=()=>{};
const canApplyAsCandidate=()=>candidate,canPostAsEmployer=()=>employer;
const hiringStages=['submitted','reviewing','shortlisted','interview','hired','rejected'];
const tr=en=>en,applicationStageLabel=x=>x,unusedTrackerFixture=true;
const displayApplication=row=>{const e=document.createElement('article');e.textContent=row.cover_letter;return e;};
const row=(n,applicant='owner',company='other',status='submitted')=>({
 id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),applicant_id:applicant,
 status,applied_at:'2026-12-01T00:00:00Z',cover_letter:'private-'+n,
 jobs:{title:'Fixture',companies:{name:'Company',owner_id:company}}
});
const api=async path=>{calls.push(path);if(hold)return new Promise(resolve=>{release=()=>resolve(response);});
 if(failure)throw Error('offline failure');return response;};
window.fetch=()=>{throw Error('unexpected network');};
"""
html=(ROOT/'index.html').read_text()
start=html.index(' async function openApplicationHistory(')
end=html.index(" handle('cloudHistory',()=>openApplicationHistory());",start)
events='\n'.join(line for line in html.splitlines() if 'addEventListener(' in line and 'clearCandidateHistoryIfRevoked(' in line)
assert len(events.splitlines())==2
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True)
    ctx=browser.new_context(offline=True,service_workers='block')
    ctx.route('**/*',lambda route:route.abort())
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.set_content('<main id="cloudRecords"></main>')
    clock_start=html.index(' function vacancyPublicationKey(')
    clock_end=html.index(' function currentVacancyExpiry(',clock_start)
    order_start=html.index(' function candidateApplicationPageOrdered(')
    order_end=html.index(' function candidateApplicationHistorySnapshot(',order_start)
    page.add_script_tag(content=FIXTURE+'\n'+html[clock_start:clock_end]+html[order_start:order_end]+html[start:end]+'\n'+events)
    ev=page.evaluate
    ev("async()=>{candidate=false;employer=false;await openApplicationHistory();}")
    assert ev('calls.length')==0
    ev("async()=>{employer=true;response=[row(1,'other','owner')];await openApplicationHistory();}")
    assert ev("calls.at(-1).includes('jobs.companies.owner_id=eq.owner')&&calls.at(-1).includes('status=neq.draft')")
    expect(page.locator('article')).to_have_text('private-1')
    ev("()=>{employer=false;window.dispatchEvent(new Event('pkaa-business-auth-change'));}")
    expect(page.locator('#cloudRecords')).to_be_empty()
    ev("()=>{employer=true;hold=true;window.pending=openApplicationHistory('','received');}")
    ev("()=>{employer=false;window.dispatchEvent(new Event('pkaa-business-auth-change'));}")
    ev("async()=>{release();await pending;hold=false;}")
    expect(page.locator('#cloudRecords')).to_be_empty()
    ev("async()=>{candidate=true;response=[row(1)];await openApplicationHistory();}")
    assert ev("calls.at(-1).includes('applicant_id=eq.owner')")
    ev("async()=>{employer=true;response=[row(2),row(1,'other','owner')];await openApplicationHistory();}")
    expect(page.locator('article')).to_have_count(2)
    for expr in ("row(3,'other','other')","row(3,'other','owner','draft')"):
        ev("async()=>{response=[row(1),"+expr+"];await openApplicationHistory();}")
        expect(page.locator('article')).to_have_count(0)
        expect(page.get_by_text('Application history unavailable.',exact=False)).to_be_visible()
    ev("async()=>{response=[row(1,'other','owner'),row(2,'other','owner')];await openApplicationHistory('','received');}")
    expect(page.locator('article')).to_have_count(0)
    expect(page.get_by_text('Application history unavailable.',exact=False)).to_be_visible()
    ev("async()=>{response=Array.from({length:101},(_,i)=>row(201-i,'other','owner'));await openApplicationHistory('','received');}")
    ev("response=[row(102,'other','owner')]")
    page.get_by_role('button',name='Next page',exact=True).click()
    expect(page.get_by_text('Application history unavailable.',exact=False)).to_be_visible()
    ev("response=[row(101,'other','owner')]")
    page.get_by_role('button',name='Retry',exact=True).click()
    expect(page.get_by_text('Page 2',exact=False)).to_be_visible()
    ev("async()=>{response=Array.from({length:101},(_,i)=>row(201-i));await openApplicationHistory('','mine');}")
    nextbtn=page.get_by_role('button',name='Next page',exact=True)
    expect(nextbtn).to_be_enabled()
    ev("response=[row(100)]")
    nextbtn.click()
    expect(page.get_by_text('Page 2',exact=False)).to_be_visible()
    assert ev("calls.at(-1).includes('&or=')")
    page.get_by_label('Filter applications by status').select_option('reviewing')
    ev('failure=true')
    page.get_by_role('button',name='Apply filter',exact=True).click()
    expect(page.get_by_role('button',name='Previous page',exact=True)).to_be_disabled()
    assert ev("!calls.at(-1).includes('&or=')&&calls.at(-1).includes('status=eq.reviewing')")
    count=ev('calls.length')
    ev("()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Previous page').onclick()")
    assert ev('calls.length')==count
    ev("failure=false;response=[row(5,'owner','other','reviewing')]")
    page.get_by_role('button',name='Refresh applications',exact=True).click()
    expect(page.locator('article')).to_have_text('private-5')
    expect(page.get_by_text('Page 1',exact=False)).to_be_visible()
    assert ev("!calls.at(-1).includes('&or=')&&calls.at(-1).includes('status=eq.reviewing')")
    assert not errors,errors
    print('PASS participant scope, dual-role response privacy, role revocation including pending read, stale paging prevention and failed-filter refresh')
    ctx.close()
    browser.close()
