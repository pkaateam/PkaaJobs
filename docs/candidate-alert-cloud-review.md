# CAN-R07-C01 — Candidate cloud alert preference client review
Accepted predecessor: 968596d5af55f60bcd255449ef33f54c4eb1f017. All three mandatory workflows passed, including the disposable quota and lifecycle tests.
 
This change adds a disabled-by-default, injected authenticated REST client with owner-scoped list, create, update, pause/resume (update), and delete. New alerts are paused. All writes require a fresh list; edit/delete require explicit confirmation; stale row filters and session-generation checks fail closed. No automatic retry or import of device records. The client exposes no quota slot mutation or dispatch capability.

The tests use synthetic in-memory transport. Actual PostgREST filter behavior, live browser mounting, cross-device behavior, protected lifecycle gates and localized interface integration are outstanding. Existing device-only UI is unchanged. Do not enable the client on a hosted environment or apply the review SQL. No production deployment, main merge, protected activation, Founder Bot changes or paid infrastructure. Exact-revision acceptance required.
