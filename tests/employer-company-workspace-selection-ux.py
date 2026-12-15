"""UX-R52: actual company workspace load and selection in an offline reconstructed host."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
 ('en','Companies loaded.','The selected company is no longer','No companies saved yet.'),
 ('km','បានផ្ទុកក្រុមហ៊ុន។','ក្រុមហ៊ុនដែលបានជ្រើសរើសលែងមាន','មិនទាន់មានក្រុមហ៊ុនដែលបានរក្សាទុកទេ។'),
 ('zh-Hans','已加载公司。','所选公司已不在加载列表中。','尚无已保存公司。'),
)
MARKUP='''<select id="companySelect"><option value="">New company</option></select>
<input id="companyName"><textarea id="companyDescription"></textarea><input id="companyIndustry">
<input id="companyAddress"><input id="companyWebsite"><input type="file" id="companyLogoFile">
<p id="companyLogoStatus"></p><img id="companyLogoPreview" hidden><span id="companyLogoInitials"></span>
<p id="companyVerificationStatus"></p><p id="companyWorkspaceStatus" role="status"></p>'''
FIXTURE="""
let locale='en',account={user:{id:'fixture'}},currentUser=account.user,sessionGeneration=1,allowed=true;
let resetCompanyWorkspace,resetCount=0,logoId=null,writes=0,queries=[],pendingLoad=null,deferred=false;
const el=id=>document.getElementById(id);
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const canPostAsEmployer=()=>allowed;
const resetVerificationPanel=()=>{resetCount++;};
const renderCompanyLogo=row=>{logoId=row?.id??null;};
const first={id:'first',owner_id:'fixture',name:'First Company',description:'First profile',industry:'Construction',address:'Fixture address',website:'https://example.invalid',verification_status:'verified'};
const second={id:'second',owner_id:'fixture',name:'Second Company',description:'Second profile',verification_status:'pending'};
let rows=[first,second];
const api=async(path,method)=>{queries.push(path);if(method||!path.startsWith('/rest/v1/companies?')||!path.includes('owner_id=eq.fixture')){writes++;throw Error('Unexpected request');}if(deferred)return new Promise(resolve=>{pendingLoad=resolve;});return rows;};
window.fetch=()=>{writes++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index(' let companyWorkspaceRows=[],companyLogoRevision=0;')
    end=html.index(' function renderCompanyLogo(row){',start)
    source=html[start:end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,loaded,missing,empty in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content(MARKUP)
                    page.add_script_tag(content=FIXTURE+'\n'+source)
                    page.evaluate('async lang=>{locale=lang;await loadCompanyWorkspace();}',lang)
                    select=page.locator('#companySelect')
                    name=page.locator('#companyName')
                    status=page.locator('#companyWorkspaceStatus')
                    expect(select).to_have_value('')
                    assert status.inner_text().startswith(loaded)
                    select.select_option('second')
                    expect(name).to_have_value('Second Company')
                    expect(status).to_have_text('')
                    page.evaluate("async()=>{rows=[{...second,name:'Updated Company'},first];await loadCompanyWorkspace();}")
                    expect(select).to_have_value('second')
                    expect(name).to_have_value('Updated Company')
                    assert page.evaluate('logoId')=='second'
                    assert status.inner_text().startswith(loaded)
                    page.evaluate("()=>{deferred=true;window.loading=loadCompanyWorkspace();}")
                    select.select_option('first')
                    page.evaluate("async()=>{pendingLoad([first,second]);await loading;deferred=false;}")
                    expect(select).to_have_value('first')
                    expect(name).to_have_value('First Company')
                    page.evaluate("async()=>{rows=[second];await loadCompanyWorkspace();}")
                    expect(select).to_have_value('')
                    expect(name).to_have_value('')
                    expect(page.locator('#companyDescription')).to_have_value('')
                    assert page.evaluate('logoId') is None
                    assert status.inner_text().startswith(missing)
                    page.evaluate("async()=>{rows=[];await loadCompanyWorkspace();}")
                    assert status.inner_text().startswith(empty)
                    page.evaluate("()=>{deferred=true;window.loading=loadCompanyWorkspace();sessionGeneration++;clearCompanyWorkspace();}")
                    page.evaluate("async()=>{pendingLoad([first]);await loading;deferred=false;}")
                    expect(select.locator('option')).to_have_count(1)
                    expect(status).to_have_text('')
                    assert page.evaluate('writes===0') and not errors, errors
                    print(f'PASS UX-R52 {lang}: owned company selection retention, latest selection, missing and empty list guidance, profile clearing and stale session denial without writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
