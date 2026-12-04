import assert from 'node:assert/strict';
import {recognizeTelegramIntent as recognize} from '../server/proposals/telegram-intent.mjs';
const parse=(role,text)=>recognize({role,text});
for(const text of ['overall development','GitHub status','CI status','ស្ថានភាពអភិវឌ្ឍន៍','开发进度'])assert.deepEqual(parse('founder',text),{intent:'development'});
for(const text of ['latest jobs','ការងារថ្មីៗ','最新职位'])assert.deepEqual(parse('user',text),{intent:'jobs'});
for(const [text,query] of [['find jobs for civil engineer','civil engineer'],['ស្វែងរកការងារ វិស្វករ','វិស្វករ'],['搜索职位 工程师','工程师'],['/search cashier','cashier']])assert.deepEqual(parse('user',text),{intent:'search',query});
for(const text of ['overall development','/security','deploy production','/search foo*','/search '+ 'x'.repeat(81),'a'.repeat(257),'/search a\nadmin'])assert.deepEqual(parse('user',text),{intent:'unknown'});
for(const text of ['/jobs','/search engineer','deploy production','merge main','/release now'])assert.deepEqual(parse('founder',text),{intent:'unknown'});
assert.deepEqual(parse('admin','/status'),{intent:'unknown'});
assert.deepEqual(parse('user','/alerts'),{intent:'deferred'});
console.log('Telegram intent isolation and multilingual fixtures passed');

assert.deepEqual(parse('user','find jobs for civil engineer in Phnom Penh full-time'),{intent:'search',query:'civil engineer',location:'Phnom Penh',employmentType:'Full-time'});
assert.deepEqual(parse('user','/search engineer in Unknown City'),{intent:'unsupported'});
assert.deepEqual(parse('user','/search engineer salary above 700'),{intent:'unsupported'});

assert.deepEqual(parse('founder','next development'),{intent:'advice'});
assert.deepEqual(parse('user','next development'),{intent:'unknown'});
