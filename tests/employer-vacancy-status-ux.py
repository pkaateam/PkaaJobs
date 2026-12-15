"""UX-R53: actual vacancy manager in an offline reconstructed host; synthetic read/write replies."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
 ('en','Draft','Awaiting approval','Approved','Rejected','Closed','Expired','Job title','Save draft','Submit for approval','Enter valid vacancy details.','Vacancy saved as draft.','Vacancy submitted for review. Publication requires approval.'),
 ('km','សេចក្ដីព្រាង','រង់ចាំការអនុម័ត','បានអនុម័ត','បានបដិសេធ','បានបិទ','ផុតកំណត់','ចំណងជើងការងារ','រក្សាទុកសេចក្ដីព្រាង','ដាក់ស្នើសុំការអនុម័ត','បញ្ចូលព័ត៌មានការងារត្រឹមត្រូវ។','បានរក្សាទុកការងារជាសេចក្ដីព្រាង។','បានដាក់ស្នើការងារសម្រាប់ការពិនិត្យ។ ការផ្សព្វផ្សាយត្រូវការការអនុម័ត។'),
 ('zh-Hans','草稿','待审核','已批准','已拒绝','已关闭','已过期','职位名称','保存草稿','提交审核','请输入有效的职位信息。','职位已保存为草稿。','职位已提交审核，发布需要批准。'),
)
FIXTURE="""
let locale='en',account={user:{id:'fixture'}},currentUser=account.user,sessionGeneration=1,allowed=true,consent=false,network=0;
const el=id=>document.getElementById(id);
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const canPostAsEmployer=()=>allowed;
const confirm=()=>consent;
let loadVacancies;
const handle=(id,fn)=>{if(id!=='employerVacanciesRefresh')throw Error('Unexpected handler');loadVacancies=fn;};
const stamp='2026-12-15T00:00:00Z';
const rows=['draft','pending','approved','rejected','closed','expired'].map((status,i)=>({id:'fixture-'+i,created_by:'fixture',title:'Vacancy '+i,description:'Description',location:'Cambodia',employment_type:'Full-time',status,updated_at:stamp,expires_at:null,companies:{name:'Synthetic Company',owner_id:'fixture',verification_status:'verified'}}));
const calls=[];
const api=async(path,method,body)=>{
    calls.push({path,method,body});
    if(!method&&path.includes('created_by=eq.fixture'))return rows;
    if(method==='PATCH'&&path.startsWith('/rest/v1/jobs?')){
        const p=new URLSearchParams(path.split('?')[1]);
        const row=rows.find(row=>p.get('id')==='eq.'+row.id);
        if(!row||p.get('created_by')!=='eq.fixture'||p.get('status')!=='eq.'+row.status||p.get('updated_at')!=='eq.'+row.updated_at||!['draft','pending'].includes(body.status))throw Error('Unexpected update');
        return [{id:row.id,status:body.status,updated_at:'2026-12-15T01:00:00Z'}];
    }
    throw Error('Unexpected request');
};
window.fetch=()=>{network++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{network++;throw Error('Unexpected storage mutation');};
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index(" handle('employerVacanciesRefresh',async()=>{")
    end=html.index(' let adminVacancyRevision=0;',start)
    source=html[start:end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,*labels in LOCALES:
                statuses=labels[:6]
                title,save,submit,invalid,saved,submitted=labels[6:]
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content('<div id="employerVacanciesRecords"></div>')
                    page.add_script_tag(content=FIXTURE+'\n'+source)
                    page.evaluate('async lang=>{locale=lang;await loadVacancies();}',lang)
                    cards=page.locator('#employerVacanciesRecords article')
                    expect(cards).to_have_count(6)
                    for i,status in enumerate(statuses):
                        expect(cards.nth(i).locator('p').first).to_have_text('Synthetic Company · '+status+' · Cambodia')
                    card=cards.first
                    field=card.get_by_label(title,exact=True)
                    field.fill('')
                    card.get_by_role('button',name=save,exact=True).click()
                    expect(card.get_by_role('status')).to_have_text(invalid)
                    assert page.evaluate('calls.length')==1
                    field.fill('Updated vacancy')
                    card.get_by_role('button',name=save,exact=True).click()
                    expect(card.get_by_role('status')).to_have_text(saved)
                    expect(card.locator('strong')).to_have_text('Updated vacancy')
                    card.get_by_role('button',name=submit,exact=True).click()
                    assert page.evaluate('calls.length')==2
                    page.evaluate('()=>{consent=true;}')
                    card.get_by_role('button',name=submit,exact=True).click()
                    expect(card.get_by_role('status')).to_have_text(submitted)
                    expect(card.locator('p').first).to_have_text('Synthetic Company · '+statuses[1]+' · Cambodia')
                    assert page.evaluate("calls.filter(c=>c.method==='PATCH').map(c=>c.body.status)")==['draft','pending']
                    page.evaluate("()=>{allowed=false;}")
                    card.get_by_role('button',name=save,exact=True).click()
                    assert page.evaluate('calls.length')==3
                    assert page.evaluate('network===0') and not errors, errors
                    print(f'PASS UX-R53 {lang}: localized vacancy status, edit labels, validation, draft and review feedback, confirmation and role guards with synthetic replies only')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
