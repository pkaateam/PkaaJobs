"""UX-R26: execute the actual dashboard refresh function in an offline DOM fixture."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=[
 ('en','Drafts: ','In progress: ','Closed: ','No cloud applications yet. Browse jobs to get started.'),
 ('km','សេចក្ដីព្រាង៖ ','កំពុងដំណើរការ៖ ','បានបិទ៖ ','មិនទាន់មានពាក្យសុំអនឡាញទេ។ ស្វែងរកការងារដើម្បីចាប់ផ្ដើម។'),
 ('zh-Hans','草稿：','处理中：','已结束：','暂无云端申请。浏览职位以开始。'),
]

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index(' let candidateDashboardRevision=0;')
    end=html.index(" handle('candidateDashboardRefresh',refreshCandidateDashboard);",start)
    source=html[start:end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,draft,active,closed,empty in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content('<button id="candidateDashboardRefresh">Refresh</button><button id="other">Other</button><div id="candidateDashboardMetrics" aria-live="polite"></div>')
                    page.evaluate("""lang=>{window.locale=lang;window.account={user:{id:'synthetic'}};window.currentUser=account.user;window.sessionGeneration=1;window.canApplyAsCandidate=()=>true;window.el=id=>document.getElementById(id);window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;window.applicationStageLabel=k=>k;window.api=async()=>window.fixturePayload;window.openApplicationHistory=()=>{};}""",lang)
                    page.add_script_tag(content=source+'\nwindow.refreshFixture=refreshCandidateDashboard;')
                    out=page.locator('#candidateDashboardMetrics')
                    summary=out.locator('article').nth(9)
                    for counts in [
                        dict(applications=0,draft=0,submitted=0,reviewing=0,shortlisted=0,interview=0,hired=0,rejected=0,withdrawn=0),
                        dict(applications=10,draft=2,submitted=1,reviewing=2,shortlisted=1,interview=1,hired=1,rejected=1,withdrawn=1),
                    ]:
                        page.evaluate('payload=>{window.fixturePayload=payload}',counts)
                        page.evaluate('()=>refreshFixture()')
                        expect(out.locator('article')).to_have_count(10)
                        expected=[counts['draft'],sum(counts[k] for k in ('submitted','reviewing','shortlisted','interview')),sum(counts[k] for k in ('hired','rejected','withdrawn'))]
                        assert sum(expected)==counts['applications']
                        for i,(prefix,value) in enumerate(zip((draft,active,closed),expected)):
                            formatted=page.evaluate('n=>n.toLocaleString(locale)',value)
                            expect(summary.locator('p').nth(i)).to_have_text(prefix+formatted)
                        if counts['applications']==0:
                            expect(summary.locator('small')).to_have_text(empty)
                        else:
                            expect(summary.locator('small')).to_have_count(0)
                        expect(out.locator('article').first.locator('strong')).to_have_text(page.evaluate('n=>n.toLocaleString(locale)',counts['applications']))
                    page.evaluate('()=>{fixturePayload.applications=11}')
                    page.evaluate('()=>refreshFixture()')
                    expect(out.locator('article')).to_have_count(0)
                    expect(out.get_by_role('button')).to_have_count(1)
                    retry=out.get_by_role('button')
                    refresh=page.locator('#candidateDashboardRefresh')
                    other=page.locator('#other')
                    page.evaluate('()=>{fixturePayload.applications=10}')
                    retry.focus()
                    expect(retry).to_be_focused()
                    retry.press('Enter')
                    expect(refresh).to_be_focused()
                    expect(out.locator('article')).to_have_count(10)
                    page.evaluate('()=>{fixturePayload.applications=11}')
                    page.evaluate('()=>refreshFixture()')
                    expect(out.get_by_role('button')).to_have_count(1)
                    other.focus()
                    page.evaluate('()=>{fixturePayload.applications=10}')
                    retry.evaluate('button=>button.click()')
                    expect(other).to_be_focused()
                    expect(out.locator('article')).to_have_count(10)
                    page.evaluate('()=>{account=null;currentUser=null}')
                    page.evaluate('()=>refreshFixture()')
                    expect(out).to_be_empty()
                    print(f'PASS UX-R26 {lang}: reconciled draft/active/closed counts, empty guidance, invalid response, retry focus recovery, and reset')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
