// Run from the repository root. Keep isolated acceptance jobs in their own CI environments.
import { readdirSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const isolated = new Set([
  'admin-db-concurrency.mjs', 'admin-http-acceptance.mjs', 'storage-http-acceptance.mjs',
  'local-native-runner.mjs', 'browser-smoke.mjs', 'exact-layout-acceptance.mjs',
  'telegram-mini-app-browser.mjs'
]);
const files = readdirSync('tests').filter(name => name.endsWith('.mjs') && !isolated.has(name)).sort();
if (!files.some(name => name.startsWith('vacancy-')) || !files.includes('application-message-transaction.mjs'))
  throw Error('Required vacancy or messaging checks missing');

const failed = [];
for (const file of files) {
  const result = spawnSync(process.execPath, ['--test', 'tests/' + file], {
    timeout: 90000, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
  });
  if (result.status !== 0 || result.error) {
    failed.push(file);
    console.error(file, result.error || result.signal || result.status, result.stdout, result.stderr);
  }
}
const passed = files.length - failed.length;
const summary = [
  '## PkaaJobs offline checks',
  passed + '/' + files.length + ' files passed (' + (100 * passed / files.length).toFixed(2) + '%).',
  'Browser and isolated database, API and storage acceptance run separately.',
  ...failed.map(file => '- Failed ' + file)
].join('\n') + '\n';
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (failed.length) process.exitCode = 1;
