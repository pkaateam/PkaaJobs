// Review-only connection identity guard for the dedicated communication pools.
// No credentials, environment discovery, SET ROLE or production registration.
// The host must establish the expected NOLOGIN capability role before checkout.
const roles={participant:'pkaa_communication_participant',moderator:'pkaa_communication_moderator'};
const identitySql=`select current_user::text as capability,session_user::text as login,
 c.rolcanlogin as capability_login,c.rolsuper as capability_super,c.rolbypassrls as capability_bypass,
 c.rolcreaterole as capability_createrole,c.rolcreatedb as capability_createdb,c.rolreplication as capability_replication,c.rolinherit as capability_inherit,
 l.rolcanlogin as login_enabled,l.rolsuper as login_super,l.rolbypassrls as login_bypass,
 l.rolcreaterole as login_createrole,l.rolcreatedb as login_createdb,l.rolreplication as login_replication,l.rolinherit as login_inherit,
 pg_catalog.pg_has_role(session_user,current_user,'MEMBER') as member,
 exists(select 1 from pg_catalog.pg_roles r where r.rolname not in (current_user,session_user)
 and pg_catalog.pg_has_role(session_user,r.oid,'MEMBER')) as extra_memberships,
 exists(select 1 from pg_catalog.pg_database d where d.datname=current_database()
 and pg_catalog.pg_has_role(session_user,d.datdba,'MEMBER')) as database_owner
 from pg_catalog.pg_roles c cross join pg_catalog.pg_roles l
 where c.rolname=current_user and l.rolname=session_user`;
const flags=['super','bypass','createrole','createdb','replication','inherit'];
export function guardCommunicationConnection(connect,kind){
 if(typeof connect!=='function'||!Object.hasOwn(roles,kind))throw Error('Dedicated communication connection required');
 return async()=>{
  const client=await connect();
  if(!client||typeof client.release!=='function')throw Error('Invalid communication connection');
  try{
   if(typeof client.query!=='function')throw Error('Invalid communication connection');
   const result=await client.query(identitySql),r=result?.rows?.[0];
   if(result?.rows?.length!==1||r?.capability!==roles[kind]||typeof r.login!=='string'||!r.login||r.login===r.capability||
    r.capability_login!==false||r.login_enabled!==true||r.member!==true||r.extra_memberships!==false||r.database_owner!==false||
    flags.some(f=>r['capability_'+f]!==false||r['login_'+f]!==false))throw Error('Communication connection identity unconfirmed');
   return client;
  }catch{
   try{await client.release(true);}catch{}
   throw Error('Communication connection unavailable');
  }
 };
}
