import assert from 'node:assert/strict';
import {mountFounderGovernanceOverview} from '../client/proposals/founder-governance-overview.mjs';
const founderId='92000000-0000-4000-8000-000000000001',other='92000000-0000-4000-8000-000000000002';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.events={};this.hidden=false;this.focuses=0;}
 append(n){this.children.push(n);}replaceChildren(){this.children=[];}setAttribute(){}addEventListener(k,f){this.events[k]=f;}closest(){return this.hidden?this:null;}focus(){this.focuses++;}scrollIntoView(){}
}
const root=new Element('root'),target=new Element('h4');
const document={createElement:tag=>new Element(tag),getElementById:id=>id==='founderRetentionHeading'?target:null};
let session={owner:founderId,verifiedAdmin:true,generation:1},gates={privacy:true},locale='en';
const opts={founderId,document,root,getSession:()=>session,getGates:()=>gates,getLocale:()=>locale};
const flatten=n=>[n,...n.children.flatMap(flatten)],buttons=()=>flatten(root).filter(n=>n.tag==='button'),output=()=>flatten(root).map(n=>n.textContent).join(' ');
mountFounderGovernanceOverview(opts).sync();assert.equal(root.children.length,0);
const view=mountFounderGovernanceOverview({...opts,enabled:true});
assert.equal(buttons().length,1);assert.match(output(),/Configured, not verified/);assert.match(output(),/Inactive/);
const stale=buttons()[0];stale.events.click();assert.equal(target.focuses,1);
gates={privacy:false};stale.events.click();assert.equal(target.focuses,1);view.sync();assert.equal(buttons().length,0);
gates=Object.create({privacy:true});view.sync();assert.equal(buttons().length,0);
gates={privacy:true};target.hidden=true;view.sync();assert.equal(buttons().length,0);
target.hidden=false;locale='km';view.sync();assert.match(output(),/\p{Script=Khmer}/u);locale='zh-Hans';view.sync();assert.match(output(),/\p{Script=Han}/u);
const old=buttons()[0];session={owner:other,verifiedAdmin:true,generation:2};view.sync();assert.equal(root.children.length,0);old.events.click();assert.equal(target.focuses,1);
session={owner:founderId,verifiedAdmin:true,generation:3};view.sync();view.reset();view.sync();assert.equal(root.children.length,0);
session={...session,generation:4};view.sync();assert.equal(buttons().length,1);view.destroy();assert.equal(root.children.length,0);
console.log('PASS founder governance overview: independent gates, visibility, stale controls, verified founder, reset and localization');
