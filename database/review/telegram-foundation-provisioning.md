# Foundation account owner provisioning — release blocker

Review only. Not a hosted migration or permission to activate production.

## Observed failure

Isolated Supabase runtime reported `bootstrap-admin-membership-retained` at the composed account execution guard. PostgreSQL 16+ automatically gives a non-superuser CREATEROLE creator an ADMIN membership on newly created roles. Removing a separate temporary SET membership does not establish that the automatic grant has disappeared. ADMIN-only membership is not harmless: it can authorize further role grants.

## Required provisioning contract

- Use an independently authorized database provisioning principal, with documented authority to create the two restricted owners and remove every membership involving them. Do not obtain this authority by changing application roles, provider Auth ownership, or PostgreSQL catalogs.
- Keep the owners NOLOGIN, NOINHERIT, NOSUPERUSER, NOCREATEROLE, NOCREATEDB, NOREPLICATION, NOBYPASSRLS.
- Keep account and replay owners distinct. No direct managed Auth table access and no runtime caller membership in either owner.
- Use only temporary, explicitly authorized ownership-transfer privileges. Remove temporary CREATE, SET, INHERIT and ADMIN paths; verify actual catalog state, not merely successful REVOKE command output.
- Perform the complete setup in an isolated rollback-capable transaction. The composed guard must still require zero membership rows in either direction, including automatically created ADMIN-only grants.
- If the provider's existing authorized principal cannot establish that state, stop. A successful plain PostgreSQL fixture is supplementary evidence, not a substitute for the managed-provider acceptance gate.

## Required acceptance

Verify role attributes and absence of membership, forced RLS, exact function owner/ACLs, no direct Auth grants, no replay read access, restricted positive and negative execution, rollback, competing operations, and final fixture residue cleanup. Retain the exact revision CI requirement. Do not deploy or grant execution while the provider provisioning blocker remains.

References:
- PostgreSQL 17 role attributes: https://www.postgresql.org/docs/17/role-attributes.html
- PostgreSQL 17 GRANT: https://www.postgresql.org/docs/17/sql-grant.html
- PostgreSQL 17 REVOKE: https://www.postgresql.org/docs/17/sql-revoke.html
