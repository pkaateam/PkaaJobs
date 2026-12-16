"""UX-R45: actual local vacancy search, rendering and pagination in an offline synthetic DOM."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','Showing all 8 available vacancies','2 of 8 vacancies match','Vacancy pages','Jobs per page','Next page','Page','No vacancies match these filters.'),
    ('km','បង្ហាញការងារដែលមានទាំងអស់ 8','ការងារត្រូវគ្នា 2 ក្នុងចំណោម 8','ទំព័រការងារ','ការងារក្នុងមួយទំព័រ','ទំព័របន្ទាប់','ទំព័រ','រកមិនឃើញការងារដែលត្រូវនឹងតម្រងទាំងនេះទេ។'),
    ('zh-Hans','显示全部 8 个可用职位','8 个职位中有 2 个匹配','职位分页','每页职位数','下一页','页','没有符合筛选条件的职位。'),
)
MARKUP='<h2 id="jobsSectionHeading" tabindex="-1">Vacancies</h2><p id="jobResultsSummary" aria-live="polite"></p><span id="jobCount"></span><input type="date" id="postedFrom"><input type="date" id="postedTo"><div id="jobList"></div>'
FIXTURE="""
let locale='en', showingOnlySaved=false, savedJobIds=[], myApplications=[], appliedSearch={}, writes=0;
const $=id=>document.getElementById(id);
const tr=(en,km,zh)=>locale==='km'?(km||en):locale==='zh-Hans'?(zh||en):en;
const jobs=Array.from({length:8},(_,i)=>({id:i+1,title:i<4?'Engineer '+(i+1):'Clerk '+(i+1),company:'Synthetic',location:i%2===0?'Phnom Penh':'Siem Reap',type:i<3?'Full-time':'Part-time',industry:'Construction',category:'Engineering',salary:'$500'}));
const renderHomeShared=()=>{};
const isExpired=job=>!!job.expired;
const vacancyPostedDate=()=> '2026-12-01';
const jobInfo=job=>({category:job.category,industry:job.industry,place:job.location,type:job.type,salary:job.salary,exp:'',freshness:''});
const chinese={};
const normalizeDiscipline=v=>v;
const role=()=>[];
const categoryName=job=>job.category;
const industryLabel=v=>v;
const esc=value=>String(value);
const logoTile=()=> '';
const jobTitle=job=>job.title;
const rankBySkills=()=>{throw Error('Unexpected skills ranking');};
window.fetch=()=>{writes++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};
function resetJobs(){appliedSearch={};vacancyPage=1;renderJobs();}
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    search_start=html.index('function matchingJobs(')
    search_end=html.index('const matchStopwords',search_start)
    start=html.index('let vacancyPage = 1;')
    end=html.index('// Search & Filter',start)
    source=html[search_start:search_end]+'\n'+html[start:end]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,all_text,filtered_text,nav_name,size_label,next_label,page_label,empty_text in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content(MARKUP)
                    page.add_script_tag(content=FIXTURE+'\n'+source)
                    page.evaluate('lang=>{locale=lang;renderJobs();}',lang)
                    summary=page.locator('#jobResultsSummary')
                    expect(summary).to_have_text(all_text+' · 1–6 / 8 · '+page_label+' 1 / 2')
                    expect(page.locator('.job-card')).to_have_count(6)
                    nav=page.get_by_role('navigation',name=nav_name,exact=True)
                    expect(nav.locator('[aria-current="page"]')).to_have_text('1')
                    nav.get_by_role('button',name=next_label,exact=True).click()
                    expect(page.locator('#jobsSectionHeading')).to_be_focused()
                    expect(summary).to_have_text(all_text+' · 7–8 / 8 · '+page_label+' 2 / 2')
                    expect(page.locator('.job-card')).to_have_count(2)
                    expect(nav.get_by_role('button',name=next_label,exact=True)).to_be_disabled()
                    expect(nav.get_by_role('combobox',name=size_label,exact=True)).to_have_count(1)
                    expect(nav.locator('label[for="vacancyPageSize"]')).to_have_text(size_label)
                    nav.get_by_label(size_label,exact=True).select_option('3')
                    expect(nav.get_by_label(size_label,exact=True)).to_be_focused()
                    expect(page.locator('.job-card')).to_have_count(3)
                    expect(nav.locator('[aria-current="page"]')).to_have_text('1')
                    page.evaluate("()=>{appliedSearch={keyword:'Engineer',location:'Phnom Penh',type:'Full-time',industry:'Construction'};renderJobs();}")
                    expect(summary).to_have_text(filtered_text+' · Engineer · Phnom Penh · 1–2 / 2')
                    expect(page.locator('.job-card h3')).to_have_text(['Engineer 1','Engineer 3'])
                    # Results disappear before the next delegated page-size event.
                    page.evaluate("()=>{appliedSearch={keyword:'No such vacancy'};}")
                    nav.get_by_label(size_label,exact=True).select_option('1')
                    expect(page.locator('.job-card')).to_have_count(0)
                    expect(page.locator('#jobList .empty p')).to_have_text(empty_text)
                    expect(page.locator('#jobsSectionHeading')).to_be_focused()
                    page.locator('[data-view-all]').click()
                    expect(page.locator('#jobCount')).to_have_text('8')
                    expect(page.locator('.job-card')).to_have_count(1)
                    expect(page.locator('#jobsSectionHeading')).to_be_focused()
                    assert page.evaluate('writes===0') and not errors, errors
                    print(f'PASS UX-R45 {lang}: combined local filtering, localized totals and pagination controls, page boundaries, page-size reset, empty-result focus and reset without writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
