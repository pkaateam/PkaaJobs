"""Exercise the actual offline host at three sizes/languages against synthetic published records."""
import json
import os
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
HTML=(ROOT/'index.html').read_text(encoding='utf-8')
ORIGIN='http://127.0.0.1:4173'
def row(i,title,skill,location):
    company=f'91000000-0000-4000-8000-{i:012d}'
    owner=f'92000000-0000-4000-8000-{i:012d}'
    return {'id':f'90000000-0000-4000-8000-{i:012d}','title':title,'description':'Synthetic test vacancy','skills':skill,
            'location':location,'employment_type':'Full-time','company_id':company,'created_by':owner,
            'expires_at':None,'status':'approved','salary_min':400,'salary_max':600,'currency':'USD',
            'created_at':'2026-12-01T00:00:00Z','published_at':'2026-12-01T17:00:00Z',
            'job_category':None,'industry':None,'discipline':None,'career_level':None,'experience':None,'work_mode':None,'qualification':None,
            'companies':{'id':company,'owner_id':owner,'name':f'Synthetic employer {i}','logo_url':None,'verification_status':'verified'}}
ROWS=[row(1,'Synthetic technical vacancy','C++ SQL','Phnom Penh'),row(2,'Synthetic service vacancy','សេវាកម្មអតិថិជន','Siem Reap'),row(3,'Synthetic software vacancy','C# 软件开发','Sihanoukville')]
def run():
    headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, OPTIONS','access-control-allow-headers':'*'}
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_BIN','/usr/bin/chromium'),headless=True)
        try:
            for width,locale,query,want,label,alias in [(320,'en','C++',1,'Matched terms','Phnom Penh'),(390,'km','សេវាកម្មអតិថិជន',2,'ពាក្យដែលត្រូវគ្នា','សៀមរាប'),(1280,'zh-Hans','软件开发',3,'匹配词','西哈努克港')]:
                context=browser.new_context(viewport={'width':width,'height':844},service_workers='block')
                writes=[];requests=[]
                def route_handler(route):
                    req=route.request;url=urlparse(req.url)
                    if req.method=='OPTIONS':return route.fulfill(status=204,headers=headers)
                    if req.method!='GET':
                        writes.append(req.method)
                        return route.abort()
                    if req.url==ORIGIN+'/':return route.fulfill(content_type='text/html; charset=utf-8',body=HTML)
                    if req.url.startswith(ORIGIN+'/client/proposals/') and url.path.endswith('.mjs'):
                        path=(ROOT/url.path.lstrip('/')).resolve()
                        if path.is_relative_to(ROOT/'client'/'proposals') and path.is_file():return route.fulfill(content_type='text/javascript',body=path.read_text())
                    if url.path=='/rest/v1/jobs' and url.hostname and url.hostname.endswith('.supabase.co'):
                        # All browser requests are intercepted; only synthetic fixtures are returned.
                        requests.append(url.query)
                        return route.fulfill(status=200,headers=headers,content_type='application/json',body=json.dumps(ROWS))
                    return route.abort()
                context.route('**/*',route_handler)
                try:
                    page=context.new_page();page.goto(ORIGIN+'/',wait_until='load')
                    page.wait_for_function("document.querySelectorAll('#homeSharedVacancyCards .job-card').length===3",timeout=15000)
                    page.evaluate("(locale)=>setLocale(locale)",locale)
                    page.evaluate("([query,alias])=>{document.querySelector('#matchSkills').value=query;document.querySelector('#searchLocation').value=alias;searchJobs(null,false)}",[query,alias])
                    cards=page.locator('#homeSharedVacancyCards .job-card')
                    assert cards.count()==1,(width,locale,cards.count())
                    expected=ROWS[want-1]['title']
                    assert cards.locator('h3').text_content()==expected
                    reason=cards.locator('.skill-reason').text_content()
                    assert label in reason and '100%' in reason,reason
                    # ICU dictionaries may segment Khmer or Chinese differently. Verify all matched text, not one assumed token boundary.
                    hits=reason.split(' · ')[1].split(', ')
                    assert ''.join(hits).lower()==query.lower(),reason
                    cards.wait_for(state='visible',timeout=5000)
                    box=cards.bounding_box()
                    assert box and box['x']>=-1 and box['x']+box['width']<=width+1,(width,box)
                    for button in cards.locator('button').all():
                        action=button.bounding_box()
                        assert action and action['x']>=box['x']-1 and action['x']+action['width']<=box['x']+box['width']+1,(width,action,box)
                    assert page.locator('#candidateDashboard').is_hidden()
                    assert page.locator('#employerVacancies').is_hidden()
                    assert page.locator('#adminControlCenter').is_hidden()
                    # A no-match search and reset must clear prior skill explanations and restore the catalog.
                    page.evaluate("()=>{document.querySelector('#matchSkills').value='qzxvnomatch';searchJobs(null,false)}")
                    assert cards.count()==0
                    assert page.locator('#homeSharedVacancyCards .skill-reason').count()==0
                    page.evaluate("()=>resetJobs()")
                    assert cards.count()==3
                    assert page.locator('#homeSharedVacancyCards .skill-reason').count()==0
                    assert not writes,writes
                    # Local ranking and locale/reset do not send additional personal skill text.
                    assert not any('qzxvnomatch' in x for x in requests)
                    print(f'PASS native published skill discovery {locale} {width}px, no writes')
                finally:context.close()
        finally:browser.close()
if __name__=='__main__':run()
