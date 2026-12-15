"""UX-R46: actual local matching function, synthetic browser fixtures, no writes."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=('en','km','zh-Hans')
FIXTURE="""
let locale='en', appliedSearch={}, writes=0;
const chinese={'Site Engineer':'现场工程师'};
const role=()=>null;
const jobTitle=j=>locale==='km'?j.titleKm:locale==='zh-Hans'?(chinese[j.title]||j.title):j.title;
const categoryName=j=>j.category;
const industryLabel=v=>v||'';
const normalizeDiscipline=v=>String(v||'').trim();
const jobInfo=j=>({place:j.place||j.location,type:j.type,exp:'',salary:'',industry:j.industry});
const base={title:'Site Engineer',titleKm:'វិស្វករការដ្ឋាន',company:'Synthetic',location:'Phnom Penh',category:'Engineering',discipline:'Engineering',type:'Full-time',industry:'Construction'};
const jobs=[
 {...base,id:1},
 {...base,id:2,category:'',discipline:''},
 {...base,id:3,category:null,discipline:'Accounting'},
 {...base,id:4,category:'',discipline:'Engineering'},
 {...base,id:5,location:'Sihanoukville',place:'ក្រុងព្រះសីហនុ'},
 {...base,id:6,location:'Siem Reap',place:'សៀមរាប',type:'Part-time'},
 {...base,id:7,category:'Civil Engineering',discipline:''},
 {...base,id:8,category:'!!!',discipline:''},
 {...base,id:9,category:undefined,discipline:undefined},
];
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
                    assert ids({})==list(range(1,10))
                    assert ids({'location':'   '})==list(range(1,10))
                    for invalid in ('!!!','...','—','###','+++','?!'):
                        assert ids({'location':invalid})==[], invalid
                    assert ids({'location':'Phnom Penh'})==[1,2,3,4,7,8,9]
                    assert ids({'location':'Preah Sihanouk'})==[5]
                    assert ids({'location':'ក្រុងព្រះសីហនុ'})==[5]
                    assert ids({'discipline':'Engineering'})==[1,4,5,6,7]
                    assert ids({'discipline':'Accounting'})==[3]
                    assert ids({'discipline':'!!!'})==[]
                    keyword={'en':'Site Engineer','km':'វិស្វករការដ្ឋាន','zh-Hans':'现场工程师'}[lang]
                    assert ids({'keyword':keyword,'location':'Phnom Penh','discipline':'Engineering','type':'Full-time','industry':'Construction'})==[1,4,7]
                    assert ids({'location':'Siem Reap','discipline':'Engineering','type':'Full-time'})==[]
                    assert page.evaluate('writes===0') and not errors, errors
                    print(f'PASS UX-R46 {lang}: invalid location exclusion, empty category exclusion, valid discipline and location aliases, multilingual combined filters and no writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
