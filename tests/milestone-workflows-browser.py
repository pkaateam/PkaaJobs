"""Exercise the authenticated panel against synthetic RPC responses."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('CHROME_BIN') or None)
    page = browser.new_page()
    page.set_default_timeout(4000)
    def respond(route):
        path = route.request.url.removeprefix('http://fixture.invalid/')
        if path in ('client/proposals/milestone-workflows.mjs', 'client/proposals/international-vacancy.mjs','client/proposals/guidance-analytics.mjs','client/proposals/ai-candidate-preparation.mjs','client/proposals/ai-employer-preparation.mjs'):
            route.fulfill(body=Path(path).read_text(), content_type='text/javascript')
        elif path == '':
            route.fulfill(body='<main></main>', content_type='text/html')
        else:
            route.abort()
    page.route('**/*', respond)
    page.goto('http://fixture.invalid/')
    page.evaluate("""async () => {
      const {mountMilestoneWorkflows} = await import('/client/proposals/milestone-workflows.mjs');
      window.calls = [];
      mountMilestoneWorkflows(document.querySelector('main'), {
        roles: ['candidate'], locale: () => 'km', isCurrent: () => true,
        request: async (action, input) => {
          calls.push({action, input});
          if (action === 'post') return {id: 'synthetic'};
          return [{job:'synthetic-job',country:'SG',currency:'SGD',monthly_pay:5000,
                   titles:{en:'Analyst'},sponsorship:'unknown'}];
        }
      });
    }""")
    selector = page.get_by_role('combobox')
    assert 'approve' not in selector.locator('option').evaluate_all('(items) => items.map(i => i.value)')
    selector.select_option('post')
    page.get_by_label('Text', exact=True).fill('Synthetic meetup')
    page.get_by_role('button', name='Run action').click()
    expect(page.get_by_role('status').first).to_contain_text('Submitted for moderation')
    assert page.evaluate('calls[0]') == {'action':'post','input':{'text':'Synthetic meetup'}}
    selector.select_option('international')
    page.get_by_role('button', name='Run action').click()
    expect(page.get_by_role('listitem')).to_contain_text('Analyst (en)')
    expect(page.get_by_role('listitem')).to_contain_text('SGD')
    expect(page.get_by_role('listitem')).to_contain_text('unknown')

    # Inject a synthetic session into the actual host closure for offline navigation.
    host = Path('index.html').read_text()
    anchor = 'const milestoneWorkflowDialog ='
    assert host.count(anchor) == 1
    host = host.replace(anchor, """window.startFixture = roles => {
      currentUser={id:'fixture',email:'fixture@example.invalid',profileLoaded:true,
        rolesVerified:true,verifiedRoles:roles,role:roles[0],name:'Synthetic'};
      account={user:{id:'fixture'}};
      openProfileModal();
    };
    """+anchor)
    page.route('http://fixture.invalid/host', lambda route: route.fulfill(body=host,content_type='text/html'))
    page.goto('http://fixture.invalid/host')
    page.evaluate("startFixture(['candidate'])")
    page.locator('#openMilestoneWorkflows').click()
    panel=page.locator('#milestoneWorkflows')
    panel.get_by_text('Career plan',exact=True).click()
    consent=panel.get_by_role('checkbox')
    consent.check()
    panel.get_by_role('button',name='Start',exact=True).click()
    expect(panel.locator('details p')).to_contain_text('1/3')
    panel.get_by_text('Complete step',exact=True).click()
    expect(panel.locator('details p')).to_contain_text('2/3')
    consent.uncheck()
    expect(panel.locator('details p')).to_have_text('')
    page.evaluate("window.dispatchEvent(new Event('pkaa-business-auth-change'))")
    expect(panel).to_be_hidden()
    page.evaluate("startFixture(['moderator'])")
    page.locator('#openMilestoneWorkflows').click()
    panel.get_by_text('Weekly vacancy forecast').click()
    panel.locator('textarea').fill('10,12,10,12,10,12,10,12,10,12,10,12')
    panel.get_by_text('Estimate next week').click()
    expect(panel.locator('details p')).to_contain_text('11 vacancies')
    page.evaluate("window.dispatchEvent(new Event('pkaa-business-auth-change'))")
    page.evaluate("startFixture(['employer'])")
    page.locator('#openMilestoneWorkflows').click()
    panel.get_by_text('Prepare interview criteria').click()
    panel.get_by_role('checkbox').check()
    panel.get_by_role('button', name='Start', exact=True).click()
    for step in range(1,4):
        expect(panel.locator('details p')).to_contain_text(f'{step}/3')
        panel.get_by_text('Complete step',exact=True).click()
    expect(panel.locator('details p')).to_have_text('Finished')
    expect(panel.get_by_role('checkbox')).not_to_be_checked()
