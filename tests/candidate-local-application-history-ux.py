"""UX-R50: actual local application history rendering and navigation in an offline host."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
 ('en','Browser-only applications','No browser-only applications saved yet.','Browse all jobs','Browser-only record','Remove local record'),
 ('km','ពាក្យសុំដែលរក្សាទុកក្នុងកម្មវិធីរុករក','មិនទាន់មានពាក្យសុំដែលរក្សាទុកក្នុងកម្មវិធីរុករកទេ។','មើលការងារទាំងអស់','កំណត់ត្រាក្នុងកម្មវិធីរុករក','លុបកំណត់ត្រាក្នុងឧបករណ៍'),
 ('zh-Hans','仅浏览器本地申请','尚无浏览器本地申请记录。','浏览全部职位','浏览器本地记录','删除本地记录'),
)
MARKUP='<style>#applicationsModal:not(.open){display:none}</style><h2 id="jobsSectionHeading" tabindex="-1">Vacancies</h2><div id="applicationsModal"><h2 id="localApplicationHistoryHeading"></h2><p id="localApplicationHistoryScope"></p><div id="applicationsList"></div></div>'
FIXTURE="""
let locale='en',currentUser={id:'fixture'},myApplications=[],writes=0,browseCalls=0;
const $=id=>document.getElementById(id);
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const closeUserDropdown=()=>{};
const openModal=id=>$(id).classList.add('open');
const closeModal=id=>$(id).classList.remove('open');
const resetJobs=()=>{browseCalls++;};
const removeCalls=[],messages=[];
const withdrawApplication=i=>removeCalls.push(i);
const toast=message=>messages.push(message);
window.fetch=()=>{writes++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('function openApplicationsModal() {')
    end=html.index('const localWithdrawalOperations',start)
    source=html[start:end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,title,empty,browse,status,remove in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content(MARKUP)
                    page.add_script_tag(content=FIXTURE+'\n'+source)
                    page.evaluate('lang=>{locale=lang;openApplicationsModal();}',lang)
                    modal=page.locator('#applicationsModal')
                    out=page.locator('#applicationsList')
                    expect(modal.get_by_role('heading')).to_have_text(title)
                    expect(out.locator('strong')).to_have_text(empty)
                    expect(page.locator('#localApplicationHistoryScope')).not_to_be_empty()
                    button=out.get_by_role('button',name=browse,exact=True)
                    button.press('Enter')
                    assert page.evaluate('browseCalls')==1
                    expect(modal).not_to_be_visible()
                    expect(page.locator('#jobsSectionHeading')).to_be_focused()
                    page.evaluate("""()=>{openApplicationsModal();window.oldBrowse=$('applicationsList').querySelector('button');openApplicationsModal();oldBrowse.click();}""")
                    assert page.evaluate('browseCalls')==1
                    page.evaluate("""()=>{window.oldOwnerBrowse=$('applicationsList').querySelector('button');currentUser={id:'other'};oldOwnerBrowse.click();}""")
                    assert page.evaluate('browseCalls')==1
                    page.evaluate("""()=>{currentUser={id:'fixture'};myApplications=[{jobTitle:'Engineer <img src=x>',company:'Synthetic',date:'2026-12-15',candidateName:'Fixture',reference:'local-1',status:'Submitted'}];openApplicationsModal();}""")
                    expect(out.locator('h4')).to_have_text('Engineer <img src=x>')
                    expect(out.locator('img')).to_have_count(0)
                    expect(out.locator('.status-pill')).to_have_text('● '+status)
                    assert 'Submitted' not in out.inner_text() and 'Phnom Penh' not in out.inner_text()
                    out.get_by_role('button',name=remove,exact=True).click()
                    assert page.evaluate('removeCalls')==[0]
                    assert page.evaluate('writes===0') and not errors, errors
                    print(f'PASS UX-R50 {lang}: browser-only history scope, accurate local records, localized removal, vacancy handoff, focus and stale navigation denial without writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
