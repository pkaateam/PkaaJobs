// Review-only checkout guard. No credentials, role switch, grants or activation.
// The trusted host must supply a dedicated pool already using the NOLOGIN
// account caller role. Never accept the internal owner as the runtime role.
// Each exported guard binds a fixed capability; callers cannot choose a role.
const flags=['super','bypass','createrole','createdb','replication','inherit'];
const identitySql=`select current_user::text as capability,session_user::text as login,
 c.rolcanlogin as capability_login,c.rolsuper as capability_super,c.rolbypassrls as capability_bypass,
 c.rolcreaterole as capability_createrole,c.rolcreatedb as capability_createdb,c.rolreplication as capability_replication,c.rolinherit as capability_inherit,
 l.rolcanlogin as login_enabled,l.rolsuper as login_super,l.rolbypassrls as login_bypass,
 l.rolcreaterole as login_createrole,l.rolcreatedb as login_createdb,l.rolreplication as login_replication,l.rolinherit as login_inherit,
 pg_catalog.pg_has_role(session_user,current_user,'MEMBER') as member,
 exists(select 1 from pg_catalog.pg_roles r where r.rolname not in (current_user,session_user)
 and pg_catalog.pg_has_role(session_user,r.oid,'MEMBER')) as extra_login_memberships,
 exists(select 1 from pg_catalog.pg_roles r where r.rolname<>current_user
 and pg_catalog.pg_has_role(current_user,r.oid,'MEMBER')) as extra_capability_memberships,
 exists(select 1 from pg_catalog.pg_database d where d.datname=current_database()
 and (pg_catalog.pg_has_role(session_user,d.datdba,'MEMBER') or pg_catalog.pg_has_role(current_user,d.datdba,'MEMBER'))) as database_owner,
 nullif(current_setting('request.jwt.claims',true),'') is null
 and nullif(current_setting('request.jwt.claim.sub',true),'') is null
 and nullif(current_setting('request.jwt.claim.role',true),'') is null as clean_context
 from pg_catalog.pg_roles c cross join pg_catalog.pg_roles l
 where c.rolname=current_user and l.rolname=session_user`;
function guardConnection(role,{enabled=false,connect,expectedLogin}={}){
 return async()=>{
  if(enabled!==true||typeof connect!=='function'||typeof expectedLogin!=='string'||!expectedLogin||expectedLogin===role)throw Error('Telegram account connection unavailable');
  let client;
  try{
   client=await connect();
   if(typeof client?.query!=='function'||typeof client?.release!=='function')throw Error('Invalid checkout');
   const result=await client.query(identitySql),r=result?.rows?.[0];
   if(result?.rows?.length!==1||r?.capability!==role||r.login!==expectedLogin||r.capability_login!==false||r.login_enabled!==true||
    r.member!==true||r.extra_login_memberships!==false||r.extra_capability_memberships!==false||r.database_owner!==false||r.clean_context!==true||
    flags.some(f=>r['capability_'+f]!==false||r['login_'+f]!==false))throw Error('Unexpected checkout identity');
   return client;
  }catch{
   try{await client?.release?.(true);}catch{}
   throw Error('Telegram account connection unavailable');
  }
 };
}
// This is a checkout boundary only, not authorization to execute a mutation.
// Dedicated role membership, transaction-local verified claims, server-side
// proof issuance/consumption, and commit/rollback acceptance remain separate.

export const guardTelegramAccountConnection=options=>guardConnection('pkaa_telegram_account',options);
export const guardTelegramProofIssuerConnection=options=>guardConnection('pkaa_telegram_proof_issuer',options);

export const guardTelegramConfirmationChallengeConnection=options=>guardConnection('pkaa_telegram_confirmation_challenge',options);

export const guardTelegramProviderEvidenceConnection=options=>guardConnection('pkaa_telegram_provider_evidence',options);

export const guardTelegramConfirmationReceiptConnection=options=>guardConnection('pkaa_telegram_confirmation_receipt',options);

export const guardTelegramUserNoticeConnection=options=>guardConnection('pkaa_telegram_user_notice',options);
export const guardTelegramFounderNoticeConnection=options=>guardConnection('pkaa_telegram_founder_notice',options);

// Fixed, separate approval capabilities. No caller-selectable role or grants.
export const guardTelegramApprovalRecordConnection=options=>guardConnection('pkaa_telegram_approval_record',options);
export const guardTelegramApprovalReadConnection=options=>guardConnection('pkaa_telegram_approval_read',options);
export const guardTelegramApprovalRevokeConnection=options=>guardConnection('pkaa_telegram_approval_revoke',options);
export const guardTelegramApprovalConsumeConnection=options=>guardConnection('pkaa_telegram_approval_consume',options);

// Authority cancellation never impersonates a participant.
export const guardTelegramAuthorityRevocationConnection=options=>guardConnection('pkaa_telegram_authority_revoke',options);

// Historical authority receipt lookup is isolated from the cancellation writer.
export const guardTelegramAuthorityReceiptConnection=options=>guardConnection('pkaa_telegram_authority_receipt',options);

// Reservation cannot execute cancellation or read historical receipts.
export const guardTelegramAuthorityReservationConnection=options=>guardConnection('pkaa_telegram_authority_reserve',options);
