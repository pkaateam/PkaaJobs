"""UX-R48: actual candidate dashboard refresh and navigation in an offline synthetic host."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(('en','Browse all jobs'),('km','មើលការងារទាំងអស់'),('zh-Hans','浏览全部职位'))
KEYS=('applications','draft','submitted','reviewing','shortlisted','interview','hired','rejected','withdrawn')
MARKUP='<button id="other">Other</button><h2 id="jobsSectionHeading" tabindex="-1">Vacancies</h2><dialog id="pkaiTools"><button id="candidateDashboardRefresh">Refresh</button><div id="candidateDashboardMetrics" aria-live="polite"></div></dialog>'
FIXTURE="""
let locale='en',account={user:{id:'fixture'}},currentUser=account.user,sessionGeneration=1,allowed=true,writes=0,browseCalls=0;
const el=id=>document.getElementById(id);
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const canApplyAsCandidate=()=>allowed;
const applicationStageLabel=k=>k;
const historyCalls=[], requests=[];
let fixturePayload;
const api=async(path,method,body)=>{requests.push([path,method,body]);return fixturePayload;};
const openApplicationHistory=(status,scope)=>historyCalls.push([status,scope]);
const resetJobs=()=>{browseCalls++;};
window.fetch=()=>{writes++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index(' let candidateDashboardRevision=0;')
    end=html.index(" handle('candidateDashboardRefresh',refreshCandidateDashboard);",start)
    source=html[start:end]
    empty=dict.fromkeys(KEYS,0)
    populated={**empty,'applications':1,'submitted':1}
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,browse_label in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content(MARKUP)
                    page.add_script_tag(content=FIXTURE+'\n'+source)
                    page.evaluate("([lang,payload])=>{locale=lang;fixturePayload=payload;el('pkaiTools').showModal();}",[lang,empty])
                    page.evaluate('()=>refreshCandidateDashboard()')
                    out=page.locator('#candidateDashboardMetrics')
                    browse=out.get_by_role('button',name=browse_label,exact=True)
                    expect(browse).to_have_count(1)
                    browse.focus()
                    page.evaluate('()=>refreshCandidateDashboard()')
                    expect(page.locator('#candidateDashboardRefresh')).to_be_focused()
                    expect(browse).to_have_count(1)
                    browse.press('Enter')
                    assert page.evaluate('browseCalls')==1
                    assert page.evaluate("!el('pkaiTools').open")
                    expect(page.locator('#jobsSectionHeading')).to_be_focused()
                    page.evaluate("payload=>{fixturePayload=payload;el('pkaiTools').showModal();}",populated)
                    page.evaluate('()=>refreshCandidateDashboard()')
                    expect(browse).to_have_count(0)
                    for i,key in enumerate(KEYS):
                        out.locator('article').nth(i).get_by_role('button').click()
                    assert page.evaluate('historyCalls')==[['' if key=='applications' else key,'mine'] for key in KEYS]
                    out.locator('article').first.get_by_role('button').focus()
                    page.evaluate('()=>refreshCandidateDashboard()')
                    expect(page.locator('#candidateDashboardRefresh')).to_be_focused()
                    page.evaluate("()=>{el('pkaiTools').close();el('other').focus();}")
                    page.evaluate('()=>refreshCandidateDashboard()')
                    expect(page.locator('#other')).to_be_focused()
                    page.evaluate('payload=>{fixturePayload=payload;}',empty)
                    page.evaluate('()=>refreshCandidateDashboard()')
                    page.evaluate("()=>{window.oldBrowse=el('candidateDashboardMetrics').lastElementChild.querySelector('button');allowed=false;oldBrowse.click();}")
                    assert page.evaluate('browseCalls')==1
                    page.evaluate('()=>refreshCandidateDashboard()')
                    expect(out).to_be_empty()
                    assert page.evaluate("requests.every(r=>r[0]==='/rest/v1/rpc/my_candidate_dashboard'&&r[1]==='POST'&&Object.keys(r[2]).length===0)")
                    assert page.evaluate('writes===0') and not errors, errors
                    print(f'PASS UX-R48 {lang}: empty-dashboard browse navigation, modal and focus handoff, metric status routing, refresh focus recovery and stale-role denial without writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
