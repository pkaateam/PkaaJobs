"""Integrated lifecycle regression using actual history source and synthetic empty records."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
FIXTURE="""
let locale='en',account={user:{id:'fixture'}},currentUser=account.user,sessionGeneration=1;
let allowed=true,employer=true,finish,reads=0;
const el=id=>document.getElementById(id),requireUser=()=>{};
const canApplyAsCandidate=()=>allowed,canPostAsEmployer=()=>employer;
const hiringStages=['submitted','reviewing','shortlisted','interview','hired','rejected'];
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const applicationStageLabel=value=>value;
const candidateApplicationPageOrdered=rows=>rows.length===0;
const displayApplication=()=>{throw Error('Unexpected nonempty fixture');};
const api=async()=>{reads++;return new Promise(resolve=>{finish=()=>resolve([]);});};
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index(' async function openApplicationHistory(')
    end=html.index(" handle('cloudHistory',()=>openApplicationHistory());",start)
    events="\n".join(line for line in html.splitlines() if "addEventListener(" in line and "clearCandidateHistoryIfRevoked(" in line)
    assert len(events.splitlines())==2
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True)
        try:
            for locale in ('en','km','zh-Hans'):
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content('<main id="cloudRecords"></main>')
                    page.add_script_tag(content=FIXTURE+'\n'+html[start:end]+'\n'+events)
                    page.evaluate("lang=>{locale=lang;window.pending=openApplicationHistory('','mine');}",locale)
                    assert page.evaluate("el('cloudRecords').children.length===1&&reads===1")
                    page.evaluate("()=>{allowed=false;window.dispatchEvent(new Event('pkaa-business-auth-change'));}")
                    assert page.evaluate("el('cloudRecords').children.length===0")
                    page.evaluate("async()=>{finish();await pending;}")
                    assert page.evaluate("el('cloudRecords').children.length===0")
                    page.evaluate("()=>{allowed=true;window.pending=openApplicationHistory('','all');}")
                    page.evaluate("()=>window.dispatchEvent(new Event('pkaa-business-reset'))")
                    page.evaluate("async()=>{finish();await pending;}")
                    assert page.evaluate("el('cloudRecords').children.length===0")
                    page.evaluate("()=>{window.pending=openApplicationHistory('','received');}")
                    page.evaluate("async()=>{finish();await pending;}")
                    assert page.evaluate("el('cloudRecords').children.length===1")
                    page.evaluate("()=>window.dispatchEvent(new Event('pkaa-business-reset'))")
                    assert page.evaluate("el('cloudRecords').children.length===1&&reads===3")
                    assert not errors,errors
                    print('PASS integrated candidate history lifecycle '+locale)
                finally:
                    context.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
