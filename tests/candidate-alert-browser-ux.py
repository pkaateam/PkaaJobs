"""Offline UX-R06 component acceptance. Requires Python Playwright and Chromium.
Run from any directory: python tests/candidate-alert-browser-ux.py
Fixture CSS is intentionally scoped; this is not the hosted website layout.
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML = '''<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
*{box-sizing:border-box}body{font:16px sans-serif;margin:12px}section,article,div{min-width:0;overflow-wrap:anywhere}button,input,select{font:inherit;min-height:44px;max-width:100%;min-width:44px}label{display:block;margin:6px 0}label input,label select{display:block;width:100%}button{white-space:normal;overflow-wrap:anywhere;margin:4px}article{border:1px solid #999;padding:8px;margin:8px 0}dd{margin-inline-start:12px} [hidden]{display:none!important}:focus-visible{outline:2px solid currentColor}
</style></head><body><main id="root"></main></body></html>'''
SCRIPT = '''
const owner='97000000-0000-4000-8000-000000000001';
let session={owner,generation:1,role:'candidate',verified:true};
let calls=0, writes=0;
const rows=[false,true,false].map((paused,i)=>({id:'97000000-0000-4000-8000-'+String(i+10).padStart(12,'0'),user_id:owner,keyword:'Engineer '+i,industry:'Construction',location:'Phnom Penh',experience:'',frequency:'daily',paused}));
const w=createCandidateAlertWorkspace({enabled:true,document,root:document.getElementById('root'),getSession:()=>session,newId:()=>owner,request:async(_path,method)=>{calls++;if(method!=='GET'){writes++;throw Error('Fixture permits reads only');}return rows;}});
window.fixture={sync:locale=>w.sync(locale),counts:()=>({calls,writes}),reset:()=>{session=null;w.sync();}};
'''

LOCALES=[('en','Load / refresh alerts','Active only','Paused only','All alerts','Create paused alert','Cancel','Confirm change'),('km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','សកម្មប៉ុណ្ណោះ','ផ្អាកប៉ុណ្ណោះ','ការជូនដំណឹងទាំងអស់','បង្កើតការជូនដំណឹងដែលផ្អាក','បោះបង់','បញ្ជាក់ការផ្លាស់ប្តូរ'),('zh-Hans','加载 / 刷新提醒','仅启用','仅暂停','全部提醒','创建暂停的提醒','取消','确认变更')]

def run():
    client=(ROOT/'client/proposals/candidate-alert-cloud-client.mjs').read_text(encoding='utf-8')
    view=(ROOT/'client/proposals/candidate-alert-workspace.mjs').read_text(encoding='utf-8')
    source=client.replace('export const duplicateAlertPreference','const duplicateAlertPreference',1).replace('export function createCandidateCloudAlerts','function createCandidateCloudAlerts',1)
    view=view.replace("import {createCandidateCloudAlerts,duplicateAlertPreference} from './candidate-alert-cloud-client.mjs';",'',1).replace('export function createCandidateAlertWorkspace','function createCandidateAlertWorkspace',1)
    source='const {createCandidateCloudAlerts,duplicateAlertPreference}=(()=>{'+source+'\nreturn {createCandidateCloudAlerts,duplicateAlertPreference};})();\n'+view+'\n'+SCRIPT
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for width in (320,390,1440):
                for locale,refresh,active,paused,all_label,create,cancel,confirm in LOCALES:
                    context=browser.new_context(viewport={'width':width,'height':844},service_workers='block',offline=True)
                    try:
                        context.route('**/*',lambda route: route.abort())
                        page=context.new_page(); errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
                        page.set_content(HTML);page.add_script_tag(content=source);page.evaluate('(locale)=>fixture.sync(locale)',locale)
                        btn=lambda label:page.get_by_role('button',name=label,exact=True)
                        assert page.evaluate('fixture.counts()')=={'calls':0,'writes':0}
                        btn(refresh).click();page.locator('article').first.wait_for()
                        assert page.locator('#root > section').get_attribute('lang')==locale
                        assert page.locator('article:visible').count()==3
                        draft=page.locator('input').first;draft.fill('Unsaved draft')
                        for label,count in ((active,2),(paused,1),(all_label,3)):
                            btn(label).focus();btn(label).press('Enter')
                            assert page.locator('article:visible').count()==count
                            assert btn(label).get_attribute('aria-pressed')=='true'
                            assert draft.input_value()=='Unsaved draft'
                        assert page.evaluate('fixture.counts()')=={'calls':1,'writes':0}
                        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                        assert page.locator('button:visible').evaluate_all('nodes=>nodes.every(n=>{const r=n.getBoundingClientRect();return r.width>=44&&r.height>=44})')
                        # Use a valid draft, then inspect all six fields and cancel without writing.
                        btn(create).click(); assert page.locator('dl dt').count()==6
                        assert btn(confirm).is_visible() and btn(active).is_disabled()
                        btn(cancel).click();assert page.locator('dl').count()==0
                        assert page.evaluate('fixture.counts()')=={'calls':1,'writes':0}
                        page.evaluate('fixture.reset()');assert page.locator('#root').is_hidden()
                        assert not errors,errors
                        print(f'PASS UX-R06 {width}px {locale}: filtering, keyboard, draft, geometry, confirmation, reset')
                    finally: context.close()
        finally: browser.close()
if __name__=='__main__':run()
