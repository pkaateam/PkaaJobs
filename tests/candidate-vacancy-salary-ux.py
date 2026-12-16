"""UX-R47: full USD salary amounts and band overlap in actual local matching."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=('en','km','zh-Hans')
FIXTURE="""
let locale='en', appliedSearch={}, writes=0;
const chinese={};
const role=()=>null;
const jobTitle=j=>j.title;
const categoryName=j=>j.category;
const industryLabel=v=>v||'';
const normalizeDiscipline=v=>String(v||'').trim();
const jobInfo=j=>({place:j.location,type:j.type,exp:'',salary:j.salary,industry:j.industry});
const amounts=['$2,000','$250','$300','$500','$700–$1,200 / month','$2,000+','Under $300','Negotiable','$1,000 - $2,000','$300 - $500','KHR 2000000','$2,00','$500–$300','','$299.99','$300.01','$10,000','$250–$350','ចរចា','面议'];
const jobs=amounts.map((salary,i)=>({id:i+1,title:'Engineer',location:i===16?'Siem Reap':'Phnom Penh',category:'Engineering',type:'Full-time',salary}));
window.fetch=()=>{writes++;throw Error('Unexpected network');};
Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};
"""
def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('function matchingJobs(')
    end=html.index('const matchStopwords',start)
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
                    page.set_content('<main></main>')
                    page.add_script_tag(content=FIXTURE+'\n'+source)
                    page.evaluate('lang=>{locale=lang;}',lang)
                    def ids(criteria):
                        return page.evaluate('criteria=>matchingJobs(jobs,criteria).map(j=>j.id)',criteria)
                    assert ids({})==list(range(1,21))
                    assert ids({'salary':'Under $300'})==[2,7,15,18]
                    assert ids({'salary':'$300 - $500'})==[3,10,16,18]
                    assert ids({'salary':'$500 - $1,000'})==[4,5,10]
                    assert ids({'salary':'$1,000 - $2,000'})==[5,9]
                    assert ids({'salary':'$2,000+'})==[1,6,9,17]
                    assert ids({'salary':'Negotiable'})==[8,19,20]
                    assert ids({'salary':'unknown'})==[]
                    assert ids({'salary':'$2,000+','keyword':'Engineer','location':'Phnom Penh','type':'Full-time'})==[1,6,9]
                    assert page.evaluate('writes===0') and not errors, errors
                    print(f'PASS UX-R47 {lang}: full USD salary amounts, band boundaries and overlap, negotiable and malformed values, combined filters and no writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
