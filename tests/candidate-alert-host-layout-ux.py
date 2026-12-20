"""UX-R10: offline host-shell layout and mount acceptance, not full app execution."""
import os
from html.parser import HTMLParser
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
class Styles(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.blocks = []
        self.active = False
    def handle_starttag(self, tag, attrs):
        if tag == 'style':
            self.active = True
            self.blocks.append('')
    def handle_endtag(self, tag):
        if tag == 'style':
            self.active = False
    def handle_data(self, data):
        if self.active:
            self.blocks[-1] += data

LOCALES = [
    ('en','Load / refresh alerts','Active only','Paused only','Create paused alert','Cancel'),
    ('km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','សកម្មប៉ុណ្ណោះ','ផ្អាកប៉ុណ្ណោះ','បង្កើតការជូនដំណឹងដែលផ្អាក','បោះបង់'),
    ('zh-Hans','加载 / 刷新提醒','仅启用','仅暂停','创建暂停的提醒','取消'),
]
def fixture():
    html = (ROOT/'index.html').read_text(encoding='utf-8')
    assert html.count('const candidateCloudAlertsReleased=false;') == 1
    assert '<dialog class="candidate-panel" id="pkaiTools"' in html
    assert '<details id="cloudSettings">' in html
    assert '<div id="cloudAccount" hidden>' in html
    assert '<details id="candidateDashboard" hidden>' in html
    css = Styles()
    css.feed(html)
    assert len(css.blocks) > 10
    assert any('#candidateCloudAlertRoot' in block for block in css.blocks)
    # Reconstruct the relevant host hierarchy only, preserving all inline CSS in source order.
    shell = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">'
    shell += ''.join('<style>'+block+'</style>' for block in css.blocks)
    shell += '</head><body><dialog class="candidate-panel" id="pkaiTools" aria-labelledby="smartHeading"><header class="pj-alert-head"><h2 id="smartHeading">Smart Tools</h2></header><details id="cloudSettings"><summary>Account settings</summary><div id="cloudAccount"><details id="candidateDashboard"><summary>Candidate dashboard</summary></details></div></details></dialog></body></html>'
    start = html.index('const candidateCloudAlertsReleased=false;')
    end = html.index('// Shared notification dashboard remains an independent review gate.',start)
    mount = html[start:end]
    # Only the disposable in-memory fixture opens the disabled gate and supplies the imported module.
    imp = "import('./client/proposals/candidate-alert-workspace.mjs')"
    assert mount.count(imp) == 1
    mount = mount.replace('const candidateCloudAlertsReleased=false;', 'const candidateCloudAlertsReleased=true;',1).replace(imp,'Promise.resolve({createCandidateAlertWorkspace})',1)
    client = (ROOT/'client/proposals/candidate-alert-cloud-client.mjs').read_text(encoding='utf-8')
    view = (ROOT/'client/proposals/candidate-alert-workspace.mjs').read_text(encoding='utf-8')
    client = client.replace('export const duplicateAlertPreference','const duplicateAlertPreference',1).replace('export function createCandidateCloudAlerts','function createCandidateCloudAlerts',1)
    view = view.replace("import {createCandidateCloudAlerts,duplicateAlertPreference} from './candidate-alert-cloud-client.mjs';",'',1).replace('export function createCandidateAlertWorkspace','function createCandidateAlertWorkspace',1)
    setup = '''
const el=id=>document.getElementById(id);
const owner='97000000-0000-4000-8000-000000000001';
let account={user:{id:owner}},currentUser={id:owner},sessionGeneration=1,locale='en',reads=0,writes=0;
const canApplyAsCandidate=()=>true;
const rows=[false,true,false].map((paused,i)=>({id:'97000000-0000-4000-8000-'+String(i+10).padStart(12,'0'),user_id:owner,keyword:i===0?'A'.repeat(120):'Engineer '+i,industry:'Construction',location:'Phnom Penh',experience:'',frequency:'daily',paused}));
const api=async(_path,method)=>{if(method!=='GET'){writes++;throw Error('Read-only fixture');}reads++;return rows;};
window.fixture={
 open:lang=>{locale=lang;document.documentElement.lang=lang;el('pkaiTools').showModal();el('cloudSettings').open=true;el('candidateDashboard').open=true;window.dispatchEvent(new Event('pkaa-auth-locale'));},
 counts:()=>({reads,writes}),
 close:()=>el('pkaiTools').close(),
 logout:()=>{account=null;currentUser=null;sessionGeneration++;window.dispatchEvent(new Event('pkaa-business-reset'));}
};
'''
    script = 'const {createCandidateCloudAlerts,duplicateAlertPreference}=(()=>{'+client+'\nreturn {createCandidateCloudAlerts,duplicateAlertPreference};})();\n'+view+'\n'+setup+'\n'+mount
    return shell,script

def await_native_close(page):
    """Wait for the native event, not just a hidden DOM subtree."""
    assert page.evaluate("""() => new Promise((resolve,reject) => {
        const dialog=document.getElementById('pkaiTools');
        if(!dialog.open){reject(Error('Expected open dialog'));return;}
        const deadline=setTimeout(()=>reject(Error('Native close event deadline')),5000);
        dialog.addEventListener('close',()=>{
            clearTimeout(deadline);
            resolve(!dialog.open);
        },{once:true});
        fixture.close();
    })""") is True

def run():
    shell,script = fixture()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for width in (320,390,1440):
                for locale,refresh,active,paused,create,cancel in LOCALES:
                    context=browser.new_context(viewport={'width':width,'height':844},offline=True,service_workers='block')
                    try:
                        context.route('**/*',lambda route:route.abort())
                        page=context.new_page()
                        errors=[]
                        page.on('pageerror',lambda error:errors.append(str(error)))
                        page.set_content(shell)
                        page.add_script_tag(content=script)
                        root=page.locator('#candidateCloudAlertRoot')
                        root.wait_for(state='attached')
                        assert root.is_hidden()
                        page.evaluate('(lang)=>fixture.open(lang)',locale)
                        root.wait_for(state='visible')
                        btn=lambda name:root.get_by_role('button',name=name,exact=True)
                        assert page.evaluate('fixture.counts()')=={'reads':0,'writes':0}
                        btn(refresh).click()
                        root.locator('article').first.wait_for()
                        assert root.locator('article:visible').count()==3
                        assert root.locator('section').first.get_attribute('lang')==locale
                        draft=root.locator('input').first
                        draft.fill('Draft')
                        btn(active).focus()
                        btn(active).press('Enter')
                        assert root.locator('article:visible').count()==2
                        assert draft.input_value()=='Draft'
                        assert btn(active).get_attribute('aria-pressed')=='true'
                        assert btn(active).evaluate("n=>{const s=getComputedStyle(n);return s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>=2}")
                        btn(paused).click()
                        assert root.locator('article:visible').count()==1
                        assert draft.input_value()=='Draft'
                        btn(active).click()
                        # Assert real geometry from the host CSS, not replacement test styles.
                        assert root.evaluate('n=>n.scrollWidth<=n.clientWidth+1'),'root horizontal overflow'
                        assert page.locator('#pkaiTools').evaluate('n=>n.scrollWidth<=n.clientWidth+1'),'dialog horizontal overflow'
                        assert root.locator('button:visible,input:visible,select:visible').evaluate_all('nodes=>nodes.every(n=>{const r=n.getBoundingClientRect();return r.width>=44&&r.height>=44})'),'touch targets'
                        btn(create).click()
                        assert root.locator('dl dt').count()==6
                        assert btn(active).is_disabled()
                        btn(cancel).click()
                        assert root.locator('dl').count()==0
                        assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                        await_native_close(page)
                        root.wait_for(state='hidden')
                        # Verify the original close handler cleared the workspace.
                        expect(root.locator(':scope > *')).to_have_count(0)
                        expect(root).to_have_attribute('hidden','')
                        page.evaluate('(lang)=>fixture.open(lang)',locale)
                        root.wait_for(state='visible')
                        assert root.locator('article').count()==0
                        assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                        page.evaluate('fixture.logout()')
                        root.wait_for(state='hidden')
                        expect(root.locator(':scope > *')).to_have_count(0)
                        expect(root).to_have_attribute('hidden','')
                        assert not errors,errors
                        print(f'PASS UX-R10 {width}px {locale}: actual CSS, host mount, filters, keyboard, confirmation, close and reset')
                    finally:
                        context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
