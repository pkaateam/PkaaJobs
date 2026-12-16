"""UX-R39: multilingual accessible private PDF guidance without executing account operations."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','Private résumé PDF','Choose a PDF résumé','Save or replace my PDF','Download my PDF'),
    ('km','ប្រវត្តិរូប PDF ឯកជន','ជ្រើសរើសប្រវត្តិរូប PDF','រក្សាទុក ឬជំនួស PDF របស់ខ្ញុំ','ទាញយក PDF របស់ខ្ញុំ'),
    ('zh-Hans','私人简历 PDF','选择 PDF 简历','保存或替换我的 PDF','下载我的 PDF'),
)

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<details id="smartPrivatePdfScope"')
    end=html.index('</details>',start)+len('</details>')
    markup=html[start:end]
    line=next(line.strip() for line in html.splitlines() if "document.querySelectorAll('[data-profile-en]').forEach(label=>" in line)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,title,label,save,download in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(markup)
                    page.evaluate("""lang=>{window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};}""",lang)
                    page.add_script_tag(content=line)
                    expect(page.locator('#smartPrivatePdfTitle')).to_have_text(title)
                    page.locator('#smartPrivatePdfTitle').click()
                    field=page.get_by_label(label,exact=True)
                    expect(field).to_be_visible()
                    assert field.get_attribute('type')=='file'
                    assert field.get_attribute('accept')=='application/pdf'
                    attr={'en':'data-profile-en','km':'data-profile-km','zh-Hans':'data-profile-zh'}[lang]
                    def guidance(id):
                        element=page.locator('#'+id)
                        expected=element.get_attribute(attr)
                        assert expected and len(expected)>20
                        expect(element).to_have_text(expected)
                        expect(element).to_be_visible()
                        return expected
                    expect(field).to_have_accessible_description(guidance('smartPrivatePdfHelp')+' '+guidance('smartPrivatePdfSaveHelp'))
                    for id,name,help_id in [('cloudUpload',save,'smartPrivatePdfSaveHelp'),('cloudGetPdf',download,'smartPrivatePdfDownloadHelp')]:
                        button=page.get_by_role('button',name=name,exact=True)
                        expect(button).to_be_visible()
                        assert button.get_attribute('id')==id
                        assert button.get_attribute('type')=='button'
                        expect(button).to_have_accessible_description(guidance(help_id))
                    field.set_input_files({'name':'fixture.pdf','mimeType':'application/pdf','buffer':b'%PDF-1.4 synthetic fixture'})
                    assert field.evaluate('el=>el.files.length')==1
                    assert page.evaluate('writes===0')
                    print(f'PASS UX-R39 {lang}: private PDF scope, localized file label, explicit save and download guidance, accessible descriptions and no writes from selection')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
