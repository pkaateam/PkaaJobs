"""UX-R11: offline candidate preference mutations against an in-memory fixture."""
import os
import runpy
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LOCALES = [
    ('en','Load / refresh alerts','Create paused alert','Review edit','Resume','Pause','Delete','Confirm change','Cancel','Change confirmed. Refresh to continue.','Request failed or not confirmed. Refresh before retrying.'),
    ('km','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','បន្ត','ផ្អាក','លុប','បញ្ជាក់ការផ្លាស់ប្តូរ','បោះបង់','បានបញ្ជាក់។ សូមធ្វើបច្ចុប្បន្នភាពដើម្បីបន្ត។','សំណើបរាជ័យ ឬមិនបានបញ្ជាក់។ សូមធ្វើបច្ចុប្បន្នភាព។'),
    ('zh-Hans','加载 / 刷新提醒','创建暂停的提醒','审核编辑','恢复','暂停','删除','确认变更','取消','变更已确认，请刷新后继续。','请求失败或未确认。请刷新后重试。'),
]

def fixture():
    layout = runpy.run_path(str(ROOT/'tests/candidate-alert-host-layout-ux.py'))
    shell, script = layout['fixture']()
    original = "const api=async(_path,method)=>{if(method!=='GET'){writes++;throw Error('Read-only fixture');}reads++;return rows;};"
    assert script.count(original)==1
    replacement = '''
let failNext=false;
const api=async(path,method,body)=>{
 const q=new URL(path,'https://fixture.invalid').searchParams;
 if(q.get('user_id')!=='eq.'+owner)throw Error('Invalid synthetic scope');
 if(method==='GET'){reads++;return rows.map(r=>({...r}));}
 writes++;
 if(failNext){failNext=false;throw Error('Synthetic transport failure');}
 if(method==='POST'){
  if(body.user_id!==owner||body.paused!==true||rows.length>=30||rows.some(r=>r.id===body.id))throw Error('Invalid synthetic create');
  rows.push({...body});return [{...body}];
 }
 const i=rows.findIndex(r=>q.get('id')==='eq.'+r.id);
 if(i<0)throw Error('Missing synthetic row');
 const prior=rows[i];
 for(const k of ['keyword','industry','location','experience','frequency','paused'])if(q.get(k)!=='eq.'+String(prior[k]))throw Error('Synthetic snapshot mismatch');
 if(method==='PATCH'){rows[i]={...prior,...body};return [{...rows[i]}];}
 if(method==='DELETE'){rows.splice(i,1);return [{...prior}];}
 throw Error('Unexpected synthetic operation');
};
'''
    script=script.replace(original,replacement,1)
    # set_content creates an insecure document; inject only the fixture's ID dependency.
    generator='newId:()=>crypto.randomUUID()'
    assert script.count(generator)==1
    script=script.replace(generator,"newId:()=>{generatedIds++;return '97000000-0000-4000-8000-'+String(100+generatedIds).padStart(12,'0');}",1)
    script += '''
let generatedIds=0;
fixture.generatedIds=()=>generatedIds;
fixture.snapshot=()=>rows.map(r=>({...r}));
fixture.failNext=()=>{failNext=true;};
'''
    return shell,script

def run():
    shell,script=fixture()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,edit,resume,pause,delete,confirm,cancel,success,failure in LOCALES:
                context=browser.new_context(viewport={'width':390,'height':844},offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.set_content(shell)
                    page.add_script_tag(content=script)
                    root=page.locator('#candidateCloudAlertRoot')
                    root.wait_for(state='attached')
                    page.evaluate('(lang)=>fixture.open(lang)',locale)
                    root.wait_for(state='visible')
                    btn=lambda label:root.get_by_role('button',name=label,exact=True)
                    counts=lambda:page.evaluate('fixture.counts()')
                    snapshot=lambda:page.evaluate('fixture.snapshot()')
                    target='UX-R11 engineer'
                    updated='UX-R11 edited engineer'
                    card=lambda title:root.locator('article').filter(has=page.get_by_role('heading',name=title,exact=True))
                    def reload(expected):
                        before=counts()
                        btn(refresh).click()
                        expect(root.locator('article:visible')).to_have_count(expected)
                        assert counts()=={'reads':before['reads']+1,'writes':before['writes']}
                    def review(control, commit=True, fails=False):
                        before=counts()
                        control.click()
                        expect(root.locator('dl dt')).to_have_count(6)
                        assert counts()==before
                        if not commit:
                            btn(cancel).click()
                            expect(root.locator('dl')).to_have_count(0)
                            assert counts()==before
                            return
                        btn(confirm).click()
                        try:
                            expect(root.get_by_role('status').filter(has_text=failure if fails else success)).to_be_visible()
                        except AssertionError:
                            print(f'UX-R11 diagnostic: locale={locale}, counts={counts()}, generated_ids={page.evaluate("fixture.generatedIds()")}, status={root.get_by_role("status").all_text_contents()}',flush=True)
                            raise
                        expect(btn(create)).to_have_count(0)
                        assert counts()=={'reads':before['reads'],'writes':before['writes']+1}
                    reload(3)
                    root.locator('input').first.fill(target)
                    review(btn(create),commit=False)
                    assert len(snapshot())==3
                    root.locator('input').first.fill(target)
                    review(btn(create))
                    assert len(snapshot())==4
                    assert page.evaluate('fixture.generatedIds()')==1
                    created=next(r for r in snapshot() if r['keyword']==target)
                    assert created['paused'] is True
                    assert created['id']=='97000000-0000-4000-8000-000000000101'
                    reload(4)
                    card(target).locator('input').first.fill(updated)
                    review(card(target).get_by_role('button',name=edit,exact=True))
                    reload(4)
                    review(card(updated).get_by_role('button',name=resume,exact=True))
                    assert next(r for r in snapshot() if r['keyword']==updated)['paused'] is False
                    reload(4)
                    review(card(updated).get_by_role('button',name=pause,exact=True))
                    assert next(r for r in snapshot() if r['keyword']==updated)['paused'] is True
                    reload(4)
                    before=snapshot()
                    review(card(updated).get_by_role('button',name=delete,exact=True),commit=False)
                    assert snapshot()==before
                    page.evaluate('fixture.failNext()')
                    review(card(updated).get_by_role('button',name=delete,exact=True),fails=True)
                    assert snapshot()==before
                    reload(4)
                    review(card(updated).get_by_role('button',name=delete,exact=True))
                    reload(3)
                    assert all(r['keyword']!=updated for r in snapshot())
                    assert counts()=={'reads':7,'writes':6}
                    assert page.evaluate('fixture.generatedIds()')==1
                    page.evaluate('fixture.logout()')
                    expect(root).to_have_attribute('hidden','')
                    expect(root.locator(':scope > *')).to_have_count(0)
                    assert not errors,errors
                    print(f'PASS UX-R11 {locale}: create, edit, resume, pause, delete, cancellation, failed write, refresh and logout')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
