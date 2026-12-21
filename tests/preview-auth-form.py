"""Offline integration test with intercepted network. No requests reach a provider."""
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
import os
from playwright.sync_api import sync_playwright, expect

origin = 'https://auth-check--pkaajobs-pkaateam.netlify.app'
html = Path(__file__).resolve().parents[1].joinpath('index.html').read_text()
requests = []

def intercept(route):
    req = route.request
    url = urlsplit(req.url)
    if req.resource_type == 'document' and req.url.split('#')[0] == origin+'/':
        return route.fulfill(content_type='text/html',body=html)
    if url.hostname == 'challenges.cloudflare.com' and url.path.endswith('api.js'):
        return route.fulfill(content_type='application/javascript',body="""
          window.turnstile={render(s,o){this.o=o;return 'fixture'},reset(){}};
        """)
    if url.hostname=='oqpnpmlhmkrdrncczjgp.supabase.co' and '/auth/v1/' in url.path:
        requests.append((url,req.post_data_json if req.post_data else None))
        return route.fulfill(json={'id':'fixture'},headers={'Access-Control-Allow-Origin':origin})
    route.abort()

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROME_BIN','/usr/bin/chromium'))
    for width in (360,1280):
        requests.clear()
        page=browser.new_page(viewport={'width':width,'height':720})
        page.route('**/*',intercept)
        page.goto(origin+'/')
        page.locator('button[onclick*="openAccount"][onclick*="signup"]').first.click()
        element=lambda key:page.locator('#cloud'+key)
        expect(element('Url')).to_be_hidden()
        expect(element('Signup')).to_be_visible()
        expect(element('Login')).to_be_hidden()
        element('Email').fill('preview@example.invalid')
        element('Password').fill('ValidFixture123!')
        element('SignupConfirm').fill('wrong')
        element('Signup').click()
        expect(element('Status')).to_contain_text('must match')
        element('SignupConfirm').fill('ValidFixture123!')
        element('Signup').click()
        expect(element('Status')).to_contain_text('verification first')
        assert not requests
        page.evaluate("window.turnstile.o.callback('offline-only')")
        element('Signup').click()
        expect(element('Status')).to_contain_text('Registration requested')
        expect(element('Login')).to_be_visible()
        expect(element('Password')).to_have_value('')
        expect(element('SignupConfirm')).to_have_value('')
        element('Forgot').click()
        expect(element('Status')).to_contain_text('verification first')
        page.evaluate("window.turnstile.o.callback('offline-only')")
        element('Forgot').click()
        expect(element('Status')).to_contain_text('check your email')
        assert [u.path for u,_ in requests]==['/auth/v1/signup','/auth/v1/recover']
        for url,body in requests:
            assert parse_qs(url.query)['redirect_to']==[origin+'/']
            assert body['gotrue_meta_security']['captcha_token']=='offline-only'
        page.goto(origin+'/#signup')
        page.reload()
        expect(element('Signup')).to_be_visible()
        page.goto(origin+'/#type=recovery&access_token=fixture')
        page.reload()
        expect(element('NewPassword')).to_be_visible()
        assert '#' not in page.url
        print('PASS offline preview form at',width)
        page.close()
    browser.close()
