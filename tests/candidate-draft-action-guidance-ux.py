"""UX-R31: multilingual action scope and accessible draft editor controls."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','Edit your application message','Download draft (.txt)','Save private draft','Submit with saved PDF CV'),
    ('km','កែសម្រួលសារដាក់ពាក្យរបស់អ្នក','ទាញយកសេចក្ដីព្រាង (.txt)','រក្សាទុកសេចក្ដីព្រាងឯកជន','ដាក់ពាក្យជាមួយប្រវត្តិរូប PDF'),
    ('zh-Hans','编辑您的申请消息','下载草稿 (.txt)','保存私人草稿','使用已保存的 PDF 简历申请'),
)

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<div id="smartDraftBox"')
    end=html.index('</div></section>',start)+len('</div>')
    markup=html[start:end]
    line=next(line.strip() for line in html.splitlines() if "document.querySelectorAll('[data-profile-en]').forEach(label=>" in line)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,label,download,save,submit in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(markup)
                    page.evaluate("""lang=>{window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;document.getElementById('smartDraftBox').hidden=false;document.getElementById('smartDraft').value='Working draft';window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};}""",lang)
                    page.add_script_tag(content=line)
                    expect(page.get_by_label(label,exact=True)).to_have_value('Working draft')
                    for id,name,help_id in [('smartDownload',download,'smartDraftDownloadHelp'),('cloudSave',save,'smartDraftSaveHelp'),('cloudSubmit',submit,'smartDraftSubmitHelp')]:
                        button=page.get_by_role('button',name=name,exact=True)
                        expect(button).to_be_visible()
                        assert button.get_attribute('id')==id
                        assert button.get_attribute('type')=='button'
                        assert button.get_attribute('aria-describedby')==help_id
                        guidance=page.locator('#'+help_id)
                        expect(guidance).to_be_visible()
                        expected=guidance.get_attribute({'en':'data-profile-en','km':'data-profile-km','zh-Hans':'data-profile-zh'}[lang])
                        assert expected and len(expected)>20
                        expect(guidance).to_have_text(expected)
                        expect(button).to_have_accessible_description(expected)
                    expect(page.locator('#smartDraft')).to_have_value('Working draft')
                    assert page.evaluate('writes===0')
                    print(f'PASS UX-R31 {lang}: localized editor and separate download, private save and submission descriptions; draft preserved and no writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
