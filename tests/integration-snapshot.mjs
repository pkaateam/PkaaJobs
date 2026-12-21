import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const root = new URL('../', import.meta.url);
const integrated = '1fb7204fb268be20916820e79fbc8ff1f8ef8834';
const ai = '403983ab0e7defa67589ebfd1825f884ab4cae26';
const readRevision = (revision, path) =>
  execFileSync('git', ['show', revision + ':' + path], {cwd:root, maxBuffer:8*1024*1024});

// These tests themselves belong to later immutable manifests. Reverse only
// the import and call-site edits that route their historical reads through this helper.
const testEdits = new Map([
  ...['03','04','05','06'].map(n => [
    'tests/ai-r'+n+'-final-acceptance.test.mjs',
    ['let bytes=readAISnapshot(path);', 'let bytes=readFileSync(new URL(path,root));']
  ]),
  ...['multilingual-workspace','r06-integrated-platform'].map(name => [
    'tests/ai-'+name+'.test.mjs',
    ["read=p=>readAISnapshot(p).toString('utf8')", "read=p=>readFileSync(new URL(p,root),'utf8')"]
  ])
]);

export function readAISnapshot(path) {
  const current = readFileSync(new URL(path,root));
  if (path === 'index.html') {
    // The integrated host supersedes the AI-only host. Require exact bytes
    // for the integrated revision before replaying earlier additive checks.
    assert.ok(current.equals(readRevision(integrated,path)), 'Integrated index.html changed');
    const {index} = JSON.parse(readFileSync(new URL('docs/ai-r05-b-index-extension.json',root)));
    assert.equal(current.toString().split(index.addition).length,2,'Multilingual hook changed');
    return readRevision(ai,path);
  }
  if (!testEdits.has(path)) return current;
  const [after,before] = testEdits.get(path);
  const header = "import {readAISnapshot} from './integration-snapshot.mjs';\n";
  const source = current.toString();
  assert.ok(source.startsWith(header),path);
  const original = readRevision(ai,path);
  let expected = header + original.toString().replaceAll(before,after);
  if (path === 'tests/ai-r05-final-acceptance.test.mjs') {
    expected = expected.replaceAll("const current=readFileSync(new URL(path,root),'utf8');",
                                   "const current=readAISnapshot(path).toString('utf8');");
  }
  assert.equal(source,expected,path);
  return original;
}
