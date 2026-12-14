"""UX-R42: accessible multilingual vacancy import guidance and unchanged local destination."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','Import CSV or JSON','Import format','Import destination','This browser','Shared review queue (release verification pending)','Import and check duplicates','Scan current list'),
    ('km','នាំចូល CSV ឬ JSON','ទម្រង់នាំចូល','ទីតាំងនាំចូល','កម្មវិធីរុករកនេះ','ជួររង់ចាំត្រួតពិនិត្យរួម (រង់ចាំការផ្ទៀងផ្ទាត់មុនចេញផ្សាយ)','នាំចូល និងពិនិត្យការងារស្ទួន','ពិនិត្យបញ្ជីបច្ចុប្បន្ន'),
    ('zh-Hans','导入 CSV 或 JSON','导入格式','导入位置','此浏览器','共享审核队列（等待发布验证）','导入并检查重复职位','扫描当前列表'),
)

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<section id="smartFeed">')
    end=html.index('<p role="status" id="smartNotice">',start)
    markup=html[start:end]+'</section>'
    localize=next(line.strip() for line in html.splitlines() if "document.querySelectorAll('[data-profile-en]').forEach(label=>" in line)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,file_label,format_label,dest_label,local,cloud,import_label,scan_label in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(markup)
                    page.evaluate("""lang=>{window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};}""",lang)
                    page.add_script_tag(content=localize)
                    attr={'en':'data-profile-en','km':'data-profile-km','zh-Hans':'data-profile-zh'}[lang]
                    def guidance(id):
                        element=page.locator('#'+id)
                        expected=element.get_attribute(attr)
                        assert expected and len(expected)>20
                        expect(element).to_have_text(expected)
                        expect(element).to_be_visible()
                        return expected
                    summary=page.locator('#smartFeed summary')
                    expect(summary).to_have_text(format_label)
                    summary.click()
                    field=page.get_by_label(file_label,exact=True)
                    expect(field).to_be_visible()
                    assert field.get_attribute('accept')=='.csv,.json,text/csv,application/json'
                    format_help=guidance('smartImportFormatHelp')
                    assert all(key in format_help for key in ('title','company','location','100','1 MB','1,000'))
                    expect(field).to_have_accessible_description(format_help)
                    dest=page.get_by_label(dest_label,exact=True)
                    expect(dest).to_have_value('local')
                    expect(dest.locator('option[value="local"]')).to_have_text(local)
                    expect(dest.locator('option[value="cloud"]')).to_have_text(cloud)
                    assert dest.locator('option[value="cloud"]').evaluate('el=>el.disabled')
                    dest_help=guidance('smartImportDestinationHelp')
                    expect(dest).to_have_accessible_description(dest_help)
                    button=page.get_by_role('button',name=import_label,exact=True)
                    expect(button).to_have_accessible_description(format_help+' '+dest_help)
                    assert button.get_attribute('type')=='button'
                    expect(page.get_by_role('button',name=scan_label,exact=True)).to_be_visible()
                    field.set_input_files({'name':'fixture.csv','mimeType':'text/csv','buffer':b'title,company,location\nEngineer,Example,Phnom Penh'})
                    assert field.evaluate('el=>el.files.length')==1
                    expect(dest).to_have_value('local')
                    assert page.evaluate('writes===0')
                    print(f'PASS UX-R42 {lang}: localized vacancy import format and limits, accessible labels and destination guidance, disabled shared queue and no writes from selection')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
