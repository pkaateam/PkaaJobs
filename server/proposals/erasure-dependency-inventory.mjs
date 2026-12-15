// Offline account-erasure dependency inventory. No database access or deletion.
const actions=new Set(['CASCADE','RESTRICT','SET NULL','SET DEFAULT','NO ACTION']);
const identifier=/^[a-z_][a-z_0-9]*$/;
export function buildErasureDependencyInventory(reference){
 const tables=reference?.tables;
 if(!Array.isArray(tables)||!tables.length||tables.length>500)throw Error('Invalid table reference');
 const seen=new Set(),relations=[],direct=[],indirect=[],manual=[];
 for(const table of tables){
  if(!identifier.test(table?.schema_name||'')||!identifier.test(table?.table_name||'')||!Array.isArray(table.constraints)||!Array.isArray(table.columns))throw Error('Invalid table inventory');
  const relation=table.schema_name+'.'+table.table_name;
  if(seen.has(relation))throw Error('Duplicate relation');
  seen.add(relation);relations.push(relation);
  const constraintNames=new Set();
  for(const c of table.constraints){
   if(c?.type!=='f')continue;
   if(!identifier.test(c.name||'')||constraintNames.has(c.name))throw Error('Invalid foreign key identity');
   constraintNames.add(c.name);
   const m=typeof c.definition==='string'&&c.definition.match(/^FOREIGN KEY \(([a-z_][a-z_0-9]*(?:, [a-z_][a-z_0-9]*)*)\) REFERENCES ((?:[a-z_][a-z_0-9]*\.)?[a-z_][a-z_0-9]*)\(([a-z_][a-z_0-9]*(?:, [a-z_][a-z_0-9]*)*)\)(?: ON DELETE (CASCADE|RESTRICT|SET NULL|SET DEFAULT|NO ACTION))?$/);
   if(!m)throw Error('Unreviewed foreign key definition: '+relation);
   const target=m[2].includes('.')?m[2]:table.schema_name+'.'+m[2],onDelete=m[4]||'NO ACTION';
   if(!actions.has(onDelete))throw Error('Unreviewed delete behavior');
   const entry={relation,constraint:c.name,columns:m[1].split(', '),target,targetColumns:m[3].split(', '),onDelete};
   if(target==='auth.users')direct.push(entry);else indirect.push(entry);
  }
  // Non-FK identifiers, JSON, history and text may still identify an individual.
  manual.push({relation,review:'required'});
 }
 for(const row of indirect)if(!seen.has(row.target))throw Error('Unknown dependency target: '+row.target);
 const order=(a,b)=>a.relation.localeCompare(b.relation)||a.constraint.localeCompare(b.constraint);
 return {schema:'pkaajobs-erasure-inventory-v1',scope:'offline-reference-only',deletionEnabled:false,retentionApproved:false,relations:relations.sort(),direct:direct.sort(order),indirect:indirect.sort(order),blocking:direct.filter(x=>['RESTRICT','NO ACTION'].includes(x.onDelete)).map(x=>({relation:x.relation,constraint:x.constraint})),manualReview:manual.sort((a,b)=>a.relation.localeCompare(b.relation)),additionalReview:['managed authentication and active sessions','private and public storage objects and separate application copies','audit and financial evidence, legal holds and non-FK identifiers','browser storage and exported copies','backups, restore and downstream recipients','later schema proposals and live schema drift']};
}
