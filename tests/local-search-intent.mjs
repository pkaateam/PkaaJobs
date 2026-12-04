import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=source.indexOf('function parseLocalJobIntent('),end=source.indexOf('(function initNaturalLanguageSearch()',start);
assert.ok(start>=0&&end>start);
const ctx={};runInNewContext(source.slice(start,end),ctx);
const parse=q=>JSON.parse(JSON.stringify(ctx.parseLocalJobIntent(q)));
assert.deepEqual(parse('I want a part-time cashier job in Sen Sok'),{valid:true,keyword:'cashier',location:'Sen Sok',type:'Part-time'});
assert.equal(parse('Civil site engineer in Phnom Penh').keyword,'civil site engineer');
assert.equal(parse('Teacher in Banteay Meanchey').location,'Banteay Meanchey');
assert.equal(parse('Engineer in Sen Sok, Phnom Penh').location,'Sen Sok');
assert.equal(parse('工程师 金边 全职').location,'Phnom Penh');
assert.equal(parse('工程师 金边 全职').type,'Full-time');
assert.equal(parse('អ្នកលក់ ភ្នំពេញ ការងារក្រៅម៉ោង').keyword,'អ្នកលក់');
assert.equal(parse('អ្នកលក់ ភ្នំពេញ ការងារក្រៅម៉ោង').type,'Part-time');
assert.equal(parse('Phnom Penh').keyword,'');
assert.equal(parse('Full-time').keyword,'');
assert.equal(parse('International logistics').type,'');
assert.equal(parse('Research assistant').keyword,'Research assistant');
assert.equal(parse('engineer or teacher').reason,'ambiguous');
assert.equal(parse('cashier full-time or part-time').reason,'ambiguous');
assert.equal(parse('cashier in Phnom Penh or Siem Reap').reason,'ambiguous');
assert.equal(parse('').reason,'empty');
assert.equal(parse('x'.repeat(241)).reason,'length');
const init=source.slice(end,source.indexOf("\n$('year').textContent",end));
assert.doesNotMatch(init,/\b(?:innerHTML|fetch|localStorage|sessionStorage)\b/);
assert.match(init,/feedback\.textContent/);
assert.match(init,/not a connected AI model/);
console.log('PASS local multilingual search intent and ambiguous filter fixtures; no external AI calls');

// Run isolated vacancy import checks in existing regression CI.
await import('./vacancy-import-plan.mjs');

await import('./vacancy-import-review-http.mjs');

await import('./vacancy-import-store.mjs');

await import('./vacancy-import-decision-store.mjs');

await import('./vacancy-import-directory.mjs');

await import('./vacancy-import-admin-http.mjs');

await import('./vacancy-import-admin-view.mjs');

await import('./vacancy-source-store.mjs');

await import('./vacancy-feed-reader.mjs');

await import('./vacancy-sync.mjs');

await import('./vacancy-sync-receipt.mjs');

await import('./vacancy-freshness-report.mjs');

await import('./vacancy-location-coverage.mjs');

await import('./vacancy-classification.mjs');

await import('./vacancy-trend-report.mjs');

await import('./vacancy-market-http.mjs');

await import('./vacancy-market-view.mjs');

await import('./recruitment-admin-composition.mjs');

await import('./vacancy-csv-intake.mjs');

await import('./vacancy-csv-workspace.mjs');

await import('./vacancy-batch-receipt.mjs');

await import('./vacancy-source-directory.mjs');

await import('./vacancy-source-mutation-http.mjs');

await import('./vacancy-source-admin-view.mjs');

await import('./vacancy-feed-config-store.mjs');

await import('./vacancy-feed-admin-http.mjs');

await import('./vacancy-feed-admin-view.mjs');

await import('./vacancy-sync-history.mjs');

await import('./vacancy-sync-history-view.mjs');

await import('./vacancy-sync-journal.mjs');

await import('./vacancy-sync-recovery.mjs');

await import('./vacancy-sync-attempt-directory.mjs');

await import('./vacancy-sync-attempt-view.mjs');

await import('./vacancy-source-health.mjs');
