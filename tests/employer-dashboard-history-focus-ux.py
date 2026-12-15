"""UX-R51: dashboard history focus handoff with actual dashboard function and synthetic history mount."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=('en','km','zh-Hans')
KEYS=('applications','submitted','reviewing','shortlisted','interview','hired','rejected','withdrawn')
MARKUP='<dialog id="pkaiTools"><button id="other">Other</button><button id="employerDashboardRefresh">Refresh</button><div id="employerDashboardMetrics"></div><div id="cloudRecords" aria-live="polite"></div></dialog>'
FIXTURE="""
let locale='en',account={user:{id:'fixture'}},currentUser=account.user,sessionGeneration=1,allowed=true,writes=0,mount=true;
const el=id=>document.getElementById(id);
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const canPostAsEmployer=()=>allowed;
const hiringStages=['submitted','reviewing','shortlisted','interview','hired','rejected'];
const historyCalls=[];
const api=async(path,method,body)=>{if(path!=='/rest/v1/rpc/my_employer_dashboard'||method!=='POST'||Object.keys(body).length)throw Error('Unexpected request');return {companies:1,verified_companies:1,active_vacancies:1,pending_vacancies:0,draft_vacancies:0,applications:1,submitted:1,reviewing:0,shortlisted:0,interview:0,hired:0,rejected:0,withdrawn:0};};
let finishHistory;
const openApplicationHistory=(status,scope)=>{
    historyCalls.push([status,scope]);
    if(!mount)return Promise.resolve();
    const root=document.createElement('div');
    root.textContent='Loading fixture history';
    el('cloudRecords').replaceChildren(root);
    return new Promise(resolve=>{finishHistory=()=>{root.textContent='Loaded fixture history';resolve();};});
};
window.fetch=()=>{writes++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index(' let employerDashboardRevision=0;')
    end=html.index(" handle('employerDashboardRefresh',refreshEmployerDashboard);",start)
    source=html[start:end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content(MARKUP)
                    page.add_script_tag(content=FIXTURE+'\n'+source)
                    page.evaluate("lang=>{locale=lang;el('pkaiTools').showModal();}",lang)
                    page.evaluate('()=>refreshEmployerDashboard()')
                    out=page.locator('#employerDashboardMetrics')
                    results=page.locator('#cloudRecords')
                    for i,key in enumerate(KEYS):
                        button=out.get_by_role('button').nth(i)
                        button.focus()
                        button.press('Enter')
                        expect(results).to_be_focused()
                        expect(results).to_have_attribute('tabindex','-1')
                        expect(results).to_have_text('Loading fixture history')
                        page.locator('#other').focus()
                        page.evaluate('()=>finishHistory()')
                        expect(results).to_have_text('Loaded fixture history')
                        expect(page.locator('#other')).to_be_focused()
                    assert page.evaluate('historyCalls')==[['' if k=='applications' else k,'received'] for k in KEYS]
                    page.evaluate("()=>{mount=false;}")
                    button=out.get_by_role('button').first
                    button.focus()
                    button.press('Enter')
                    expect(button).to_be_focused()
                    page.evaluate("()=>{window.oldMetric=el('employerDashboardMetrics').querySelector('button');}")
                    page.evaluate('()=>refreshEmployerDashboard()')
                    expect(page.locator('#employerDashboardRefresh')).to_be_focused()
                    page.locator('#other').focus()
                    page.evaluate('()=>refreshEmployerDashboard()')
                    expect(page.locator('#other')).to_be_focused()
                    page.evaluate("()=>{oldMetric.click();allowed=false;el('employerDashboardMetrics').querySelector('button').click();}")
                    assert page.evaluate('historyCalls.length')==9
                    assert page.evaluate('writes===0') and not errors, errors
                    print(f'PASS UX-R51 {lang}: received application routing, mounted results focus, refresh focus recovery, external focus after late response, absent mount and stale role guards without writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
