"""UX-R54: actual posting navigation and submit handler, offline synthetic responses."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
 ('en','Sign in with a verified employer role to post vacancies.','Create or load an owned company profile before posting.','Choose an owned company','A verified employer account is required.','Select an owned company.','Enter a valid title and description.','Choose a current or future closing date.','Job details exceed 16,000 characters.','Vacancy draft saved. Reference: ','Vacancy submitted for approval. Reference: '),
 ('km','ចូលគណនីដែលមានតួនាទីនិយោជកបានផ្ទៀងផ្ទាត់ ដើម្បីប្រកាសការងារ។','បង្កើត ឬផ្ទុកប្រវត្តិក្រុមហ៊ុនរបស់អ្នក មុនពេលប្រកាសការងារ។','ជ្រើសរើសក្រុមហ៊ុនរបស់អ្នក','ត្រូវការគណនីនិយោជកដែលបានផ្ទៀងផ្ទាត់។','ជ្រើសរើសក្រុមហ៊ុនរបស់អ្នក។','បញ្ចូលចំណងជើង និងការពិពណ៌នាការងារត្រឹមត្រូវ។','ជ្រើសថ្ងៃបិទថ្ងៃនេះ ឬថ្ងៃនាពេលអនាគត។','ព័ត៌មានការងារលើស 16,000 តួអក្សរ។','បានរក្សាទុកសេចក្ដីព្រាងការងារ។ លេខយោង៖ ','បានដាក់ស្នើការងារសម្រាប់ការអនុម័ត។ លេខយោង៖ '),
 ('zh-Hans','请使用已验证的雇主角色登录后发布职位。','发布职位前，请创建或加载您拥有的公司资料。','请选择您拥有的公司','需要已验证的雇主账户。','请选择您拥有的公司。','请输入有效的职位名称和描述。','请选择今天或未来的截止日期。','职位详情超过16,000个字符。','职位草稿已保存。参考编号：','职位已提交审核。参考编号：'),
)
FIELDS=('employerEmail','employerContact','employerPhone','extra_address','extra_telegram','extra_overview','extra_size','newJobAge','jobBackground','companyPhoto','extra_logo','employerCompany','newJobTitle','newJobDescription','jobExpires','postingGroup','postIndustry','newJobCategory','newJobLevel','newJobExperience','newJobMode','newJobSchedule','customSchedule','newJobQualification','customQualification','newJobLanguages','preferred','extra_duties','extra_requirements','extra_benefits','newJobSalary','postDistrict','jobBase','newJobType')
MARKUP='<div id="postModal" hidden><form id="postForm"><select id="postOwnedCompany"></select>'+''.join(f'<input id="{key}">' for key in FIELDS)+'<div id="projectChoices"></div><div id="employerAutofillNotice"></div><button type="submit" id="draft" value="draft">Draft</button><button type="submit" id="pending" value="pending">Pending</button></form></div><p id="feedback"></p>'
FIXTURE="""
let locale='en',allowed=false,consent=false,network=0,recorded=0,prompts=0;
let currentUser={id:'fixture',companiesLoaded:true,ownedCompanies:[]};
const $=id=>document.getElementById(id);
const tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;
const canPostAsEmployer=()=>allowed;
const toast=msg=>{$('feedback').textContent=msg;};
const notify=toast;
const openModal=id=>{$(id).hidden=false;};
const closeModal=id=>{$(id).hidden=true;};
const checkSubmission=()=>true;
const recordSubmission=()=>{recorded++;};
const localDate=()=>'2026-12-15';
const customValue=(select,custom)=>$(select).value;
const confirm=()=>{prompts++;return consent;};
const submissions=[];
const syntheticSubmit=async(data,destination)=>{submissions.push({data,destination});return 'synthetic-reference';};
window.fetch=()=>{network++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{network++;throw Error('Unexpected storage mutation');};
const owned={id:'company-one',owner_id:'fixture',name:'Owned company'};
const foreign={id:'company-foreign',owner_id:'other',name:'Foreign company'};
const populate=()=>{$('newJobTitle').value='Fixture job';$('newJobDescription').value='Fixture description';};
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('function handlePostJobNav() {')
    end=html.index("\nfor (const id of ['postedFrom'",start)
    form_start=html.index('let submitCloudVacancy=null;')
    form_end=html.index('\nconst applicationStatuses',form_start)
    source=html[start:end]+'\n'+html[form_start:form_end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,role,no_company,placeholder,required,invalid_company,invalid_title,invalid_date,too_long,draft_msg,pending_msg in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content(MARKUP)
                    page.add_script_tag(content=FIXTURE+'\n'+source)
                    status=page.locator('#feedback')
                    page.evaluate('lang=>{locale=lang;handlePostJobNav();}',lang)
                    expect(status).to_have_text(role)
                    page.evaluate('()=>{allowed=true;handlePostJobNav();}')
                    expect(status).to_have_text(no_company)
                    page.evaluate('()=>{currentUser.ownedCompanies=[owned,foreign];handlePostJobNav();submitCloudVacancy=syntheticSubmit;}')
                    expect(page.locator('#postOwnedCompany option').first).to_have_text(placeholder)
                    expect(page.locator('#postOwnedCompany option')).to_have_count(2)
                    expect(page.locator('#postOwnedCompany')).to_have_value('company-one')
                    expect(page.locator('#employerCompany')).to_have_value('Owned company')
                    page.evaluate("()=>{allowed=false;$('postForm').requestSubmit($('draft'));}")
                    expect(status).to_have_text(required)
                    page.evaluate("()=>{allowed=true;$('postOwnedCompany').value='';$('postForm').requestSubmit($('draft'));}")
                    expect(status).to_have_text(invalid_company)
                    page.evaluate("()=>{$('postOwnedCompany').value='company-one';$('postForm').requestSubmit($('draft'));}")
                    expect(status).to_have_text(invalid_title)
                    page.evaluate("()=>{populate();$('jobExpires').value='2026-12-14';$('postForm').requestSubmit($('draft'));}")
                    expect(status).to_have_text(invalid_date)
                    page.evaluate("()=>{$('jobExpires').value='';$('newJobDescription').value='x'.repeat(16001);$('postForm').requestSubmit($('draft'));}")
                    expect(status).to_have_text(too_long)
                    assert page.evaluate('submissions.length')==0
                    page.evaluate("()=>{populate();$('postForm').requestSubmit($('pending'));}")
                    assert page.evaluate('prompts===1&&submissions.length===0')
                    page.evaluate("()=>{$('postForm').requestSubmit($('draft'));}")
                    expect(status).to_have_text(draft_msg+'synthetic-reference')
                    expect(page.locator('#postModal')).to_be_hidden()
                    page.evaluate("()=>{handlePostJobNav();populate();consent=true;$('postForm').requestSubmit($('pending'));}")
                    expect(status).to_have_text(pending_msg+'synthetic-reference')
                    expect(page.locator('#postModal')).to_be_hidden()
                    assert page.evaluate("submissions.map(x=>[x.destination,x.data.company_id,x.data.title])")==[['draft','company-one','Fixture job'],['pending','company-one','Fixture job']]
                    assert page.evaluate('network===0&&recorded===2&&prompts===2') and not errors, errors
                    print(f'PASS UX-R54 {lang}: localized posting navigation, owned company selection, validation, draft and approval feedback, cancellation and synthetic submission contract')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
