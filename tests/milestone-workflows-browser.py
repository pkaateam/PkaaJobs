"""Exercise the authenticated panel against synthetic RPC responses."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('CHROME_BIN') or None)
    page = browser.new_page()
    def respond(route):
        path = route.request.url.removeprefix('http://fixture.invalid/')
        if path in ('client/proposals/milestone-workflows.mjs', 'client/proposals/international-vacancy.mjs'):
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
    expect(page.get_by_role('status')).to_contain_text('Submitted for moderation')
    assert page.evaluate('calls[0]') == {'action':'post','input':{'text':'Synthetic meetup'}}
    selector.select_option('international')
    page.get_by_role('button', name='Run action').click()
    expect(page.get_by_role('listitem')).to_contain_text('Analyst (en)')
    expect(page.get_by_role('listitem')).to_contain_text('SGD')
    expect(page.get_by_role('listitem')).to_contain_text('unknown')
