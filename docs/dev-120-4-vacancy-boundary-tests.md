# DEV-120.4 — Vacancy authorization-boundary contract tests

## Scope

Adds focused tests around the existing employer vacancy adapter. No service behavior or database policy is changed.

## Verified query contracts

- Company selection requires an authenticated user and an employer role, and applies the authenticated user ID as the company owner filter.
- Unverified owned companies remain selectable for private drafting. This does not decide whether an unverified employer may submit a vacancy; the official plan leaves that onboarding policy pending founder approval.
- Vacancy creation overwrites caller-supplied `created_by` and `status`, and drops non-allowlisted workflow fields.
- Vacancy updates constrain the query by vacancy ID, authenticated creator and current `draft` status.
- Employer draft listing constrains by authenticated creator and `draft` status.
- Public discovery requests only `approved` jobs joined to `verified` companies.

## Important limitation

These tests assert client-side query construction and adapter behavior with synthetic query builders. They do not execute PostgreSQL policies, prove RLS isolation, or establish that the database denies forged company IDs. Actual cross-account authorization must still be tested against a disposable Foundation database branch with synthetic accounts. No such branch was available at inspection.

## Run

```sh
node --test tests/foundation-vacancy-boundaries.test.mjs
```

No production changes, migrations, database writes, Storage writes, deployment, merge, or expenditure are included.
