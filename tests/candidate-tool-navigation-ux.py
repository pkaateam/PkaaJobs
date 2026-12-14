"""UX-R41: localized assistant tool navigation and panel selection."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','Choose a tool','Job Aggregation & Duplicate Detection','PkaaCV Application Assistant','Three-Language Translation'),
    ('km','ជ្រើសរើសឧបករណ៍','ប្រមូលការងារ និងស្វែងរកការងារស្ទួន','ជំនួយការដាក់ពាក្យ PkaaCV','ការបកប្រែបីភាសា'),
    ('zh-Hans','选择工具','职位汇总与重复检测','PkaaCV 申请助手','三语翻译'),
)

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<p id="smartOptionsLabel"')
    end=html.index('</div>',html.index('<div id="smartOptions"',start))+len('</div>')
    markup=html[start:end]+'<section id="smartFeed">Fixture list</section><section id="smartCV" hidden><textarea id="fixtureDraft">Unsaved draft</textarea></section><section id="smartTranslate" hidden><textarea id="fixtureTranslation">Translation text</textarea></section>'
    localize=next(line.strip() for line in html.splitlines() if "document.querySelectorAll('[data-profile-en]').forEach(label=>" in line)
    handler_start=html.index(" const buttons=[...el('smartOptions')")
    handler_end=html.index(' getPublishedQuickOptions=()=>{',handler_start)
    handler=html[handler_start:handler_end]
    ids=('smartFeed','smartCV','smartTranslate')
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,group,*names in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(markup)
                    page.evaluate("""lang=>{window.tr=(en,km,zh)=>lang==='km'?km:lang==='zh-Hans'?zh:en;window.el=id=>document.getElementById(id);window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};}""",lang)
                    page.add_script_tag(content=localize)
                    page.add_script_tag(content=handler)
                    navigation=page.get_by_role('group',name=group,exact=True)
                    expect(navigation).to_be_visible()
                    buttons=[navigation.get_by_role('button',name=name,exact=True) for name in names]
                    def check(selected):
                        for i,button in enumerate(buttons):
                            expect(button).to_have_attribute('aria-controls',ids[i])
                            expect(button).to_have_attribute('aria-pressed',str(i==selected).lower())
                            panel=page.locator('#'+ids[i])
                            if i==selected:
                                expect(panel).to_be_visible()
                            else:
                                expect(panel).to_be_hidden()
                    check(0)
                    for i in (1,2,0,1):
                        buttons[i].focus()
                        buttons[i].press('Enter')
                        check(i)
                        expect(buttons[i]).to_be_focused()
                    expect(page.locator('#fixtureDraft')).to_have_value('Unsaved draft')
                    expect(page.locator('#fixtureTranslation')).to_have_value('Translation text')
                    assert page.evaluate('writes===0')
                    print(f'PASS UX-R41 {lang}: localized assistant navigation, accessible group and panel associations, keyboard selection and preserved inputs without writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
