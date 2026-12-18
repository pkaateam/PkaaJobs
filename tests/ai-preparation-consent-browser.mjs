import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright';

const source = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const candidateMarkup = source.match(/<fieldset id="smartLocalPreparation"[\s\S]*?<\/fieldset>/)?.[0];
assert.ok(candidateMarkup, 'Expected the native candidate preparation controls');

const fixture = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
${candidateMarkup}
<details id="employerVacancies" open><summary>Employer vacancies</summary></details>`;

const modules = new Map(await Promise.all([
  'ai-candidate-workspace', 'ai-candidate-preparation',
  'ai-employer-workspace', 'ai-employer-preparation',
].map(async name => {
  const path = `/client/proposals/${name}.mjs`;
  return [path, await readFile(new URL(`..${path}`, import.meta.url))];
})));

const server = createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(fixture);
  } else if (modules.has(request.url)) {
    response.writeHead(200, {'Content-Type': 'text/javascript; charset=utf-8'}).end(modules.get(request.url));
  } else {
    response.writeHead(404).end();
  }
});

await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});

let browser;
try {
  browser = await chromium.launch({headless: true, executablePath: process.env.CHROME_BIN});
  for (const width of [360, 1440]) {
    const page = await browser.newPage({viewport: {width, height: 800}});
    try {
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      await page.evaluate(async () => {
        const {mountCandidatePreparation} = await import('/client/proposals/ai-candidate-workspace.mjs');
        const {mountEmployerWorkspace} = await import('/client/proposals/ai-employer-workspace.mjs');
        const getLocale = () => document.documentElement.lang;
        document.documentElement.lang = 'en';
        mountCandidatePreparation({root: document.getElementById('smartLocalPreparation'), getLocale, isActive: () => true});
        mountEmployerWorkspace({document, panel: document.getElementById('employerVacancies'), getLocale, isAllowed: () => true});
      });

      for (const [prefix, firstGoal, secondGoal] of [
        ['smartLocalPreparation', 'requirements', 'practice'],
        ['localEmployerPreparation', 'duties', 'conditions'],
      ]) {
        const control = name => page.locator(`#${prefix}${name}`);
        const goal = control('Goal');
        const consent = control('Consent');
        const run = control('Run');
        const result = control('Result');
        const scope = `${prefix} at ${width}px`;

        async function assertWithdrawn(context) {
          assert.equal(await consent.isChecked(), false, `${scope}: ${context} clears consent`);
          assert.equal(await run.isDisabled(), true, `${scope}: ${context} disables guidance`);
          assert.equal(await result.textContent(), '', `${scope}: ${context} clears guidance`);
        }

        async function grantAndRun() {
          await consent.check();
          await run.click();
          const message = await result.textContent();
          assert.ok(message?.trim(), `${scope}: fresh consent produces guidance`);
          return message;
        }

        await goal.selectOption(firstGoal);
        const first = await grantAndRun();
        await goal.selectOption(secondGoal);
        await assertWithdrawn('interactive goal change');
        assert.notEqual(await grantAndRun(), first, `${scope}: guidance follows the new goal`);

        await goal.evaluate((select, value) => { select.value = value; }, firstGoal);
        await run.click();
        await assertWithdrawn('silent goal change');

        await goal.selectOption(firstGoal);
        await grantAndRun();
        await page.evaluate(() => { document.documentElement.lang = 'km'; });
        await run.click();
        await assertWithdrawn('silent locale change');
        await goal.selectOption(firstGoal);
        assert.match(await grantAndRun(), /\p{Script=Khmer}/u, `${scope}: fresh consent follows the new locale`);

        await consent.uncheck();
        await assertWithdrawn('explicit withdrawal');
        await page.evaluate(() => { document.documentElement.lang = 'en'; });
        console.log(`PASS ${scope}: goal changes, locale changes, and consent withdrawal`);
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
