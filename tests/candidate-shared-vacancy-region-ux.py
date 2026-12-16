"""UX-R43: shared vacancy region follows its visible localized heading."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
LOCALES=(
    ('en','Shared vacancies'),
    ('km','ការងារដែលបានចែករំលែក'),
    ('zh-Hans','共享职位'),
)

def run():
    html=(ROOT/'index.html').read_text(encoding='utf-8')
    start=html.index('<section id="smartFeed">')
    end=html.index('<section id="smartCV" hidden>',start)
    markup=html[start:end]
    localize=next(line.strip() for line in html.splitlines() if "document.querySelectorAll('[data-profile-en]').forEach(label=>" in line)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for lang,name in LOCALES:
                context=browser.new_context(offline=True,service_workers='block')
                try:
                    context.route('**/*',lambda route:route.abort())
                    page=context.new_page()
                    page.set_content(markup)
                    page.evaluate("""()=>{window.locale='en';window.tr=(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en;window.writes=0;window.fetch=()=>{writes++;throw Error('Unexpected network');};Storage.prototype.setItem=Storage.prototype.removeItem=()=>{writes++;throw Error('Unexpected storage mutation');};}""")
                    heading=page.locator('#smartSharedVacanciesHeading')
                    expect(heading).to_have_count(1)
                    region=page.locator('section[aria-labelledby="smartSharedVacanciesHeading"]')
                    expect(region).to_have_count(1)
                    cards=region.locator('#sharedVacancyCards')
                    expect(cards).to_have_attribute('aria-live','polite')
                    expect(page.locator('#smartNotice')).to_have_attribute('role','status')
                    cards.evaluate("el=>{const item=document.createElement('p');item.textContent='Synthetic vacancy';el.append(item);}")
                    for target,expected in (('en','Shared vacancies'),(lang,name),('en','Shared vacancies'),(lang,name)):
                        page.evaluate('target=>window.locale=target',target)
                        page.add_script_tag(content=localize)
                        expect(heading).to_have_text(expected)
                        expect(region).to_have_accessible_name(expected)
                        expect(page.get_by_role('region',name=expected,exact=True)).to_have_count(1)
                        expect(cards).to_have_text('Synthetic vacancy')
                        expect(page.locator('#cloudImportMode')).to_have_value('local')
                        assert page.locator('#cloudImportMode option[value="cloud"]').evaluate('el=>el.disabled')
                        assert page.evaluate('writes===0')
                    print(f'PASS UX-R43 {lang}: localized shared vacancy region name, locale transitions, preserved cards and live status, disabled shared import and no writes')
                finally:
                    context.close()
        finally:
            browser.close()

if __name__=='__main__':
    run()
