import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=html.indexOf("if(!same()||!card.isConnected||button.disabled||reviewLocked||!canReview()||(decision==='approved'&&!documentReviewed))return;");
const end=html.indexOf('reviewLocked=true;approve.disabled=reject.disabled=notes.disabled=true;',start);
assert.ok(start>=0&&end>start);
const guard=html.slice(start,end);
const base={active:true,connected:true,disabled:false,locked:false,allowed:true,decision:'approved',reviewed:true,note:' valid '};
for(const [name,overrides,expected] of [
 ['valid approval',{},'valid'],['stale session',{active:false},undefined],['detached card',{connected:false},undefined],['disabled action',{disabled:true},undefined],['locked action',{locked:true},undefined],['self review',{allowed:false},undefined],['unreviewed document',{reviewed:false},undefined],['missing rejection reason',{decision:'rejected',note:' '},undefined],['oversized notes',{note:'x'.repeat(2001)},undefined],['valid rejection',{decision:'rejected',reviewed:false},'valid']
]){
 test(name,()=>{const x={...base,...overrides};const result=runInNewContext('(function(){'+guard+'return reviewNotes;})()', {same:()=>x.active,card:{isConnected:x.connected},button:{disabled:x.disabled},reviewLocked:x.locked,canReview:()=>x.allowed,decision:x.decision,documentReviewed:x.reviewed,notes:{value:x.note}});assert.equal(result,expected);});
}
