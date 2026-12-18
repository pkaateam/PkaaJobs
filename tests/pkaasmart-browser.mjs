import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {createPkaaSmartAuthFixture} from './pkaasmart-auth-fixture.mjs';

const project = new URL('../', import.meta.url);
const [authStatus, database] = process.argv.slice(2);
assert.equal(Boolean(authStatus), Boolean(database), 'Provide both the disposable Auth status file and database container');
let html = await readFile(new URL('index.html', project), 'utf8');
function configureTestAuth(fixture) {
  const api = JSON.stringify(fixture.api), key = JSON.stringify(fixture.key);
  const anchors = [
    ["if(url.protocol!=='https:'||!/^[-a-z0-9]+\\.supabase\\.co$/.test(url.host))", `if(url.origin!==${api})`],
    ["if(!/^sb_publishable_[\\w-]+$/.test(key))", `if(key!==${key})`],
    [/el\('cloudUrl'\)\.value='https:\/\/[a-z0-9-]+\.supabase\.co';el\('cloudKey'\)\.value='sb_publishable_[\w-]+';/g, `el('cloudUrl').value=${api};el('cloudKey').value=${key};`],
    ['document.head.append(captchaScript);', "window.pkaaTestCaptcha=()=>{captchaToken='disposable-browser-fixture-only';};"],
  ];
  for (const [original, replacement] of anchors) {
    assert.equal(html.split(original).length, 2, 'Expected a unique disposable Auth fixture anchor');
    html = html.replace(original, () => replacement);
  }
}

const server = createServer(async (request, response) => {
  const path = request.url === '/' ? 'index.html' : request.url.slice(1);
  const scripts = /^client\/proposals\/[a-z\d-]+\.mjs$/;
  if (path !== 'index.html' && !scripts.test(path)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const contents = path === 'index.html' ? html : await readFile(new URL(path, project));
    response.writeHead(200, {'Content-Type': path === 'index.html' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8'}).end(contents);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const origin = `http://127.0.0.1:${server.address().port}`;

let browser, auth;
try {
  if (authStatus) {
    auth = await createPkaaSmartAuthFixture(authStatus, database);
    configureTestAuth(auth);
  }
  browser = await chromium.launch({headless: true, executablePath: process.env.CHROME_BIN});
  for (const width of [390, 1440]) {
    const page = await browser.newPage({viewport: {width, height: 900}});
    try {
      await page.route('**/*', route => {
        const url = route.request().url();
        return url.startsWith(`${origin}/`) || (auth && url.startsWith(`${auth.api}/`)) ? route.continue() : route.abort();
      });
      await page.goto(origin);
      await page.getByRole('link', {name: 'PkaaSmart'}).click();
      const workspace = page.getByRole('dialog', {name: 'PkaaSmart', exact: true});
      const nav = workspace.getByRole('navigation', {name: 'PkaaSmart'});
      const tool = name => nav.getByRole('button', {name, exact: true});
      const find = selector => workspace.locator(selector);
      async function login(user) {
        await find('#cloudSettings').evaluate(details => { details.open = true; });
        await find('#cloudEmail').fill(user.email);
        await find('#cloudPassword').fill(user.password);
        await page.evaluate(() => window.pkaaTestCaptcha());
        await find('#cloudLogin').click();
        await page.waitForFunction(({id, role}) => currentUser?.id === id && currentUser.rolesVerified === true &&
          currentUser.verifiedRoles.length === 1 && currentUser.verifiedRoles[0] === role && currentUser.profileLoaded === true &&
          !document.getElementById('cloudLogin').disabled, {id: user.id, role: user.role});
        assert.equal(await find('#cloudPassword').inputValue(), '');
        await find('#cloudSettings').evaluate(details => { details.open = false; });
      }
      async function logout() {
        await find('#cloudSettings').evaluate(details => { details.open = true; });
        await find('#cloudLogout').click();
        await page.waitForFunction(() => !currentUser && !sessionStorage.getItem('pkaaAuthSession') && !document.getElementById('cloudLogout').disabled);
        await find('#cloudSettings').evaluate(details => { details.open = false; });
      }
      const actor = auth?.users[width === 390 ? 0 : 1];
      if (actor) await login(actor);
      assert.equal(await tool('Overview').getAttribute('aria-pressed'), 'true');
      assert.ok(await workspace.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1));

      await workspace.getByRole('button', {name: 'Review vacancies', exact: true}).click();
      assert.equal(await tool('Vacancy review').getAttribute('aria-pressed'), 'true');
      const first = {title: 'QA Test Engineer', company: 'Synthetic Company', location: 'Phnom Penh', skills: 'JavaScript, SQL'};
      const second = {...first, title: 'Operations Analyst'};
      const fixture = width === 390 ? {
        name: 'vacancies.csv', mimeType: 'text/csv',
        buffer: Buffer.from(`title,company,location,skills\n${[first, second, first].map(row=>`${row.title},${row.company},${row.location},"${row.skills}"`).join('\n')}`),
      } : {
        name: 'vacancies.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([first, second, first])),
      };
      await find('#smartFile').setInputFiles(fixture);
      await find('#smartImport').click();
      await find('#smartNotice').getByText('2 added · 1 duplicates skipped.').waitFor();
      const filter = find('#pkaaVacancyFilter');
      await filter.fill('no matching vacancy');
      assert.match(await find('#pkaaVacancyFilterStatus').textContent(), /No review results/);
      await filter.fill('qa test engineer');
      assert.equal(await find('#smartReview li:visible').count(), 2);

      await workspace.getByRole('button', {name: 'Prepare application for QA Test Engineer'}).click();
      assert.equal(await tool('PkaaCV assistant').getAttribute('aria-pressed'), 'true');
      assert.match(await find('#smartJob option:checked').textContent(), /QA Test Engineer/);
      if (actor) {
        await find('#smartUseProfileSkills').click();
        if (actor.role === 'candidate') assert.equal(await find('#smartResume').inputValue(), auth.skills);
        else assert.match(await find('#smartRecommendStatus').textContent(), /verified candidate account/);
      }
      await find('#smartResume').fill('Synthetic CV. I used JavaScript in a test project.');
      await find('#smartCompare').click();
      assert.match(await find('#smartMatch').textContent(), /1\/2 \(50%\)/);
      assert.match(await find('#smartDraft').inputValue(), /QA Test Engineer/);
      await find('#smartDraft').fill('A reviewed draft for the original vacancy.');
      const downloaded = page.waitForEvent('download');
      await find('#smartDownload').click();
      assert.equal((await downloaded).suggestedFilename(), 'PkaaCV-application.txt');

      await tool('Vacancy review').click();
      await filter.fill('operations analyst');
      await workspace.getByRole('button', {name: 'Prepare application for Operations Analyst'}).click();
      assert.match(await find('#smartNotice').textContent(), /existing application draft/);
      assert.equal(await tool('Vacancy review').getAttribute('aria-pressed'), 'true');
      await tool('PkaaCV assistant').click();
      assert.equal(await find('#smartDraft').inputValue(), 'A reviewed draft for the original vacancy.');
      await find('#smartLocalPreparationGoal').selectOption('requirements');
      assert.equal(await find('#smartLocalPreparationRun').isDisabled(), true);
      await find('#smartLocalPreparationConsent').check();
      await find('#smartLocalPreparationRun').click();
      assert.match(await find('#smartLocalPreparationResult').textContent(), /Review the vacancy/);
      if (actor?.role === 'candidate') {
        const vacancy = find('#smartJob').getByRole('option', {name: new RegExp(auth.vacancyName)});
        await find('#smartJob').selectOption(await vacancy.getAttribute('value'));
        await find('#smartResume').fill(auth.skills);
        await find('#smartCompare').click();
        await find('#smartDraft').fill('Synthetic candidate private draft.');
        await find('#cloudSave').click();
        await find('#cloudStatus').getByText('Private draft saved.').waitFor();
        await find('#smartDraft').fill('Unsaved edit.');
        await find('#cloudLoad').click();
        await find('#cloudStatus').getByText('Private draft restored.').waitFor();
        assert.equal(await find('#smartDraft').inputValue(), 'Synthetic candidate private draft.');
      }

      await tool('Translation').click();
      assert.equal(await find('#smartLocalPreparationConsent').isChecked(), false);
      await find('#smartText').fill('Interview confirmation');
      await find('#smartTo').selectOption('en');
      await find('#smartLocal').click();
      assert.equal(await find('#smartTranslation').textContent(), 'Interview confirmation');
      await find('#smartTo').selectOption('km');
      await workspace.getByRole('button', {name: 'Swap languages'}).click();
      assert.equal(await find('#smartFrom').inputValue(), 'km');
      assert.equal(await find('#smartTo').inputValue(), 'en');
      assert.equal(await find('#smartTranslation').textContent(), '');
      assert.equal(await find('#smartText').inputValue(), 'Interview confirmation');
      let confirmed = false;
      page.once('dialog', modal => { confirmed = true; return modal.dismiss(); });
      await find('#smartOnline').click();
      assert.ok(confirmed);
      assert.equal(page.context().pages().length, 1);
      await workspace.getByRole('button', {name: 'Clear text'}).click();
      assert.equal(await find('#smartText').inputValue(), '');
      assert.equal(await find('#smartOnline').isVisible(), false);

      for (const [selector, option] of [['Choice', 'confirm-interview'], ['From', 'en'], ['To', 'km']]) {
        await find(`#localRecruitmentPhrase${selector}`).selectOption(option);
      }
      await find('#localRecruitmentPhraseConsent').check();
      await find('#localRecruitmentPhraseRun').click();
      assert.match(await find('#localRecruitmentPhraseResult').textContent(), /\p{Script=Khmer}/u);
      if (actor) {
        await find('#smartText').fill('Synthetic private translation text.');
        await logout();
        assert.equal(await find('#smartText').inputValue(), '');
        assert.equal(await find('#smartResume').inputValue(), '');
        assert.equal(await find('#smartDraft').inputValue(), '');
        assert.equal(await find('#localRecruitmentPhraseConsent').isChecked(), false);
        const nextUser = auth.users.find(user => user !== actor);
        await login(nextUser);
        assert.equal(await find('#smartDraft').inputValue(), '');
        assert.equal(await find('#smartText').inputValue(), '');
        if (nextUser.role === 'employer') {
          await tool('PkaaCV assistant').click();
          const vacancy = find('#smartJob').getByRole('option', {name: new RegExp(auth.vacancyName)});
          await find('#smartJob').selectOption(await vacancy.getAttribute('value'));
          await find('#cloudLoad').click();
          await find('#cloudStatus').getByText('Verified candidate account required.').waitFor();
          assert.equal(await find('#smartDraft').inputValue(), '');
        }
        await logout();
        auth.assertSignedOut();
      }
      await tool('Overview').click();
      assert.equal(await find('#localRecruitmentPhraseConsent').isChecked(), false);
      await workspace.getByRole('button', {name: 'Close PkaaSmart'}).click();
      await page.locator('#localeSelect').selectOption('km');
      await page.goto(`${origin}/#pkaiTools`);
      await page.reload();
      assert.equal(await tool('ទិដ្ឋភាពទូទៅ').getAttribute('aria-pressed'), 'true');
      await workspace.getByRole('button', {name: 'បិទ PkaaSmart'}).click();
      await page.locator('#localeSelect').selectOption('zh-Hans');
      await page.getByRole('link', {name: 'PkaaSmart'}).click();
      assert.equal(await tool('概览').getAttribute('aria-pressed'), 'true');
      assert.equal(await workspace.getByRole('button', {name: '翻译文本'}).isVisible(), true);
      console.log(`PASS PkaaSmart at ${width}px as ${actor?.role ?? 'guest'}: vacancy import and review, application preparation, and multilingual translation`);
    } finally {
      await page.close();
    }
  }
} finally {
  try {
    await browser?.close();
  } finally {
    try { await auth?.cleanup(); }
    finally { await new Promise(resolve => server.close(resolve)); }
  }
}
