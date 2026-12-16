"""UX-R40: multilingual translation controls and privacy guidance."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','From','To','Text to translate','Translate on this device','Translate in Google Translate ↗',['English','Khmer','Chinese']),
    ('km','ពីភាសា','ទៅភាសា','អត្ថបទដែលត្រូវបកប្រែ','បកប្រែលើឧបករណ៍នេះ','បកប្រែក្នុង Google Translate ↗',['អង់គ្លេស','ខ្មែរ','ចិន']),
    ('zh-Hans','源语言','目标语言','待翻译文本','在此设备上翻译','在 Google 翻译中翻译 ↗',['英语','高棉语','中文']),
)

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<section id="smartTranslate"')
    end=html.index('</section>',start)+len('</section>')
    markup=html[start:end]
    line=next(line.strip() for line in html.splitlines() if "document.querySelectorAll('[data-profile-en]').forEach(label=>" in line)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,source,target,label,local,external,names in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(markup)
                    page.evaluate("""lang=>{window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;document.getElementById('smartTranslate').hidden=false;document.getElementById('smartFrom').value='zh-CN';document.getElementById('smartTo').value='en';document.getElementById('smartText').value='Synthetic text';window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};window.open=()=>{writes++;throw Error('Unexpected external navigation');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};}""",lang)
                    page.add_script_tag(content=line)
                    src=page.get_by_label(source,exact=True)
                    dst=page.get_by_label(target,exact=True)
                    expect(src).to_have_value('zh-CN')
                    expect(dst).to_have_value('en')
                    assert src.locator('option').all_text_contents()==names
                    assert dst.locator('option').all_text_contents()==[names[1],names[0],names[2]]
                    field=page.get_by_label(label,exact=True)
                    expect(field).to_have_value('Synthetic text')
                    assert field.get_attribute('maxlength')=='10000'
                    guide=page.locator('#smartTranslationHelp')
                    expected=guide.get_attribute({'en':'data-profile-en','km':'data-profile-km','zh-Hans':'data-profile-zh'}[lang])
                    assert expected and len(expected)>40
                    expect(guide).to_have_text(expected)
                    expect(guide).to_be_visible()
                    expect(field).to_have_accessible_description(expected)
                    expect(page.get_by_role('button',name=local,exact=True)).to_have_accessible_description(expected)
                    link=page.locator('#smartOnline')
                    expect(link).to_have_text(external)
                    expect(link).to_be_hidden()
                    assert link.get_attribute('aria-describedby')=='smartTranslationHelp'
                    assert link.get_attribute('rel')=='noopener noreferrer'
                    assert link.get_attribute('href') is None
                    assert page.evaluate('writes===0')
                    print(f'PASS UX-R40 {lang}: localized translation labels and language options, privacy descriptions, preserved input and language selection, no external navigation or writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
