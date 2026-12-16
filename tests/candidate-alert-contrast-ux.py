"""UX-R17: computed control contrast and focus in actual CSS host shell."""
import os
import runpy
import re
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
ACTIVE={'en':'Active only','km':'សកម្មប៉ុណ្ណោះ','zh-Hans':'仅启用'}

def luminance(rgb):
    assert re.fullmatch(r'rgb\(\d+, \d+, \d+\)',rgb),rgb
    channels=[int(v)/255 for v in re.findall(r'\d+',rgb)]
    linear=[c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4 for c in channels]
    return sum(v*w for v,w in zip(linear,(0.2126,0.7152,0.0722)))
def ratio(a,b):
    x,y=sorted((luminance(a),luminance(b)))
    return (y+0.05)/(x+0.05)
def style(locator):
    return locator.evaluate("""n=>{const s=getComputedStyle(n);
       let p=n.parentElement,adjacent='rgb(255, 255, 255)';
       while(p){const b=getComputedStyle(p).backgroundColor;
         if(b!=='rgba(0, 0, 0, 0)'){adjacent=b;break;}p=p.parentElement;}
       return {color:s.color,background:s.backgroundColor,border:s.borderTopColor,
         adjacent,outline:s.outlineColor,width:parseFloat(s.outlineWidth),kind:s.outlineStyle};
    }""")
def check_focus(locator,forced):
    expect(locator).to_be_focused()
    s=style(locator)
    assert s['width']>=3 and s['kind']!='none',s
    if not forced:
        assert ratio(s['outline'],s['adjacent'])>=3,s
def run():
    prior=runpy.run_path(str(ROOT/'tests/candidate-alert-operation-ux.py'))
    shell,script,locales=prior['fixture']()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True,args=['--disable-background-networking'])
        try:
            for locale,refresh,create,edit,resume,pause,delete,confirm,cancel,success,failure in locales:
                for forced in (False,True):
                    context=browser.new_context(viewport={'width':390,'height':844},offline=True,service_workers='block',forced_colors='active' if forced else 'none')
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
                        btn=lambda name:root.get_by_role('button',name=name,exact=True)
                        page.evaluate('fixture.hold()')
                        btn(refresh).focus()
                        btn(refresh).press('Enter')
                        loading=root.get_by_role('status').filter(has_text=prior['LOADING'][locale])
                        check_focus(loading,forced)
                        assert page.evaluate('fixture.waiting()') is True
                        page.evaluate('fixture.release()')
                        expect(root.locator('article')).to_have_count(3)
                        if not forced:
                            s=style(root)
                            assert ratio(s['color'],s['background'])>=4.5,s
                            for control in root.locator('input:enabled,select:enabled,button:enabled').all():
                                s=style(control)
                                assert ratio(s['color'],s['background'])>=4.5,s
                                assert ratio(s['border'],s['adjacent'])>=3,s
                        active=btn(ACTIVE[locale])
                        expect(active).to_have_css('transition-duration','0s')
                        if not forced:
                            expect(active).to_have_css('background-color','rgb(255, 255, 255)')
                        active.focus()
                        active.press('Enter')
                        expect(active).to_have_attribute('aria-pressed','true')
                        expect(root.locator('article:visible')).to_have_count(2)
                        selected=style(active)
                        if not forced:
                            assert selected['background']=='rgb(16, 43, 70)',selected
                            assert ratio(selected['color'],selected['background'])>=4.5,selected
                            assert ratio(selected['background'],selected['adjacent'])>=3,selected
                            check_focus(active,forced)
                        else:
                            assert page.evaluate("matchMedia('(forced-colors: active)').matches")
                            assert selected['color']!=selected['background'],selected
                        btn(create).focus()
                        btn(create).press('Enter')
                        heading=root.get_by_role('heading',name=confirm,exact=True)
                        check_focus(heading,forced)
                        page.keyboard.press('Tab')
                        check_focus(btn(confirm),forced)
                        page.keyboard.press('Tab')
                        check_focus(btn(cancel),forced)
                        page.keyboard.press('Enter')
                        expect(btn(create)).to_be_focused()
                        assert page.evaluate('fixture.counts()')=={'reads':1,'writes':0}
                        page.evaluate('fixture.logout()')
                        expect(root).to_have_attribute('hidden','')
                        expect(root.locator(':scope > *')).to_have_count(0)
                        assert not errors,errors
                        print(f'PASS UX-R17 {locale} forced-colors={forced}: controls, selected filter, loading/review focus and cleanup',flush=True)
                    finally:
                        context.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
