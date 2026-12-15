"""UX-R44: translated preference option labels retain canonical matching values."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=('en','km','zh-Hans')
TYPES=[["","Any type","គ្រប់ប្រភេទ","不限类型"],["Full-time","Full-time","ពេញម៉ោង","全职"],["Part-time","Part-time","ក្រៅម៉ោង","兼职"],["Contract","Contract","កិច្ចសន្យា","合同制"],["Temporary","Temporary","បណ្ដោះអាសន្ន","临时"],["Internship","Internship","កម្មសិក្សា","实习"],["Freelance","Freelance","ការងារឯករាជ្យ","自由职业"]]
MODES=[["","Any mode","គ្រប់របៀប","不限模式"],["On-site","On-site","នៅកន្លែងធ្វើការ","现场办公"],["Remote","Remote","ពីចម្ងាយ","远程办公"],["Hybrid","Hybrid","ចម្រុះ","混合办公"]]

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<fieldset id="smartPreferenceScope"')
    end=html.index('</fieldset>',start)+len('</fieldset>')
    markup=html[start:end]
    localize=next(line.strip() for line in html.splitlines() if "document.querySelectorAll('[data-profile-en]').forEach(label=>" in line)
    getter=next(line.strip() for line in html.splitlines() if 'function currentRecommendationPreferences(){' in line)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(markup)
                    page.evaluate("""()=>{window.locale='en';window.el=id=>document.getElementById(id);window.tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};}""")
                    page.add_script_tag(content=getter)
                    type_field=page.locator('#smartPreferType')
                    mode_field=page.locator('#smartPreferMode')
                    page.locator('#smartPreferLocation').fill('Phnom Penh')
                    expect(type_field).to_have_value('')
                    expect(mode_field).to_have_value('')
                    type_field.select_option('Full-time')
                    mode_field.select_option('Hybrid')
                    for target in ('en',lang,'en',lang):
                        page.evaluate('target=>window.locale=target',target)
                        page.add_script_tag(content=localize)
                        column=LOCALES.index(target)+1
                        for field,rows in ((type_field,TYPES),(mode_field,MODES)):
                            expect(field.locator('option')).to_have_text([row[column] for row in rows])
                            assert field.locator('option').evaluate_all('options=>options.map(o=>o.value)')==[row[0] for row in rows]
                        expect(type_field).to_have_value('Full-time')
                        expect(mode_field).to_have_value('Hybrid')
                        assert page.evaluate('currentRecommendationPreferences()')=={'location':'Phnom Penh','type':'Full-time','mode':'Hybrid'}
                    for field,rows,key in ((type_field,TYPES,'type'),(mode_field,MODES,'mode')):
                        for row in rows:
                            field.select_option(row[0])
                            assert page.evaluate('currentRecommendationPreferences()')[key]==row[0]
                    assert page.evaluate('writes===0')
                    print(f'PASS UX-R44 {lang}: translated employment and work-mode options, canonical matching values, locale transitions and no writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
