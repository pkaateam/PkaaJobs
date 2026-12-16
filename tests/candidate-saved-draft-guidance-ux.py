"""UX-R32: accessible multilingual saved-draft restoration and deletion guidance."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','Choose a vacancy','CV text or skills','Restore my shared-vacancy draft','Delete saved draft'),
    ('km','ជ្រើសរើសការងារ','អត្ថបទ CV ឬជំនាញ','ស្ដារសេចក្ដីព្រាងសម្រាប់ការងារដែលបានចែករំលែក','លុបសេចក្ដីព្រាងដែលបានរក្សាទុក'),
    ('zh-Hans','选择职位','简历文本或技能','恢复我的共享职位草稿','删除已保存的草稿'),
)

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<section id="smartCV"')
    end=html.index('<button type="button" class="btn btn-outline" id="smartUseProfileSkills"',start)
    markup=html[start:end]+'</section>'
    draft_start=html.index('<div id="smartDraftBox"')
    draft_end=html.index('</div></section>',draft_start)+len('</div>')
    markup+=html[draft_start:draft_end]
    line=next(line.strip() for line in html.splitlines() if "document.querySelectorAll('[data-profile-en]').forEach(label=>" in line)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,vacancy,cv,restore,delete in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(markup)
                    page.evaluate("""lang=>{window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;document.getElementById('smartCV').hidden=false;document.getElementById('smartDraftBox').hidden=false;document.getElementById('smartJob').append(new Option('Test vacancy','fixture'));document.getElementById('smartJob').value='fixture';document.getElementById('smartResume').value='Unsaved CV';document.getElementById('smartDraft').value='Unsaved draft';window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};}""",lang)
                    page.add_script_tag(content=line)
                    expect(page.get_by_label(vacancy,exact=True)).to_have_value('fixture')
                    expect(page.get_by_label(cv,exact=True)).to_have_value('Unsaved CV')
                    for id,name,help_id in [('cloudLoad',restore,'smartDraftRestoreHelp'),('cloudDeleteDraft',delete,'smartDraftDeleteHelp')]:
                        button=page.get_by_role('button',name=name,exact=True)
                        expect(button).to_be_visible()
                        assert button.get_attribute('id')==id
                        assert button.get_attribute('type')=='button'
                        assert button.get_attribute('aria-describedby')==help_id
                        guidance=page.locator('#'+help_id)
                        expected=guidance.get_attribute({'en':'data-profile-en','km':'data-profile-km','zh-Hans':'data-profile-zh'}[lang])
                        assert expected and len(expected)>20
                        expect(guidance).to_be_visible()
                        expect(guidance).to_have_text(expected)
                        expect(button).to_have_accessible_description(expected)
                    expect(page.locator('#smartDraft')).to_have_value('Unsaved draft')
                    assert page.evaluate('writes===0')
                    print(f'PASS UX-R32 {lang}: localized vacancy and CV labels, restore replacement warning, saved deletion scope and accessible descriptions; current editor preserved and no writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
