"""C21 native Chromium DOM regression for strict timestamps and search reconciliation; synthetic API only."""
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
    for scope in ('mine','received','all'):
        for stamp in ('2026-02-30T00:00:00Z','2026-12-01T24:00:00Z'):
            ev("""async ({scope,stamp})=>{response=[{...row(1,scope==='mine'?'owner':'other','owner'),applied_at:stamp}];await openApplicationHistory('',scope);}""",{'scope':scope,'stamp':stamp})
            expect(page.locator('article')).to_have_count(0)
            expect(page.get_by_text('Application history unavailable.',exact=False)).to_be_visible()
        ev("response=[{...response[0],applied_at:'2024-02-29T23:59:59.123456+07:00'}]")
        page.get_by_role('button',name='Retry',exact=True).click()
        expect(page.locator('article')).to_have_text('private-1')
        page.get_by_label('Vacancy title').fill('Engineer')
        page.get_by_label('Company name').fill('Acme')
        ev("response[0].jobs={...response[0].jobs,title:'Accountant',companies:{name:'ACME Ltd',owner_id:'owner'}}")
        page.get_by_role('button',name='Apply filter',exact=True).click()
        expect(page.locator('article')).to_have_count(0)
        expect(page.get_by_text('Application history unavailable.',exact=False)).to_be_visible()
        ev("response[0].jobs={title:'Civil ENGINEER',companies:{name:'Other Ltd',owner_id:'owner'}}")
        page.get_by_role('button',name='Retry',exact=True).click()
        expect(page.locator('article')).to_have_count(0)
        ev("response[0].jobs.companies.name='ACME Ltd'")
        page.get_by_role('button',name='Retry',exact=True).click()
        expect(page.locator('article')).to_have_text('private-1')
        expect(page.get_by_label('Vacancy title')).to_have_value('Engineer')
        expect(page.get_by_label('Company name')).to_have_value('Acme')
        page.get_by_label('Vacancy title').fill('វិស្វករ')
        page.get_by_label('Company name').fill('建筑')
        ev("response[0].jobs={title:'វិស្វករសំណង់',companies:{name:'建筑公司',owner_id:'owner'}}")
        page.get_by_role('button',name='Apply filter',exact=True).click()
        expect(page.locator('article')).to_have_text('private-1')
    assert not errors,errors
    print('PASS strict timestamp validation and literal multilingual search reconciliation across all participant views')
    ctx.close()
    browser.close()
