# PkaaJobs Host View — scoped acceptance reconciliation (2026-12-17)

Scope: development evidence only. No release, deployment, production migration or live notification authorization. Each row records the exact accepted revision and the verified mandatory GitHub job conclusions. These are scoped closures, not main-branch or production acceptance.

| Workstream | Exact revision | Workflows and successful jobs | Scoped disposition |
| --- | --- | --- | --- |
| UX-R58 corrective acceptance | `465e3c6f281fbccf5c891dd8fc1d3fe5249d7364` | 49984311761: 154072615343; 49984311943: 154072616138, 154072616508, 154072616739; 49984311718: 154072615524, 154072615776, 154072615826; 49984311801: 154072615867; 49984311784: 154072615928 | 9/9 terminal success; corrective host/browser/runtime scope closed |
| AUTH-R16 isolated integration | `c6e67566f540030d12a9f3f2b0ad82dd3981e08e` | 49982193337: 154065650570, 154065650903, 154065650966, 154065651006, 154065651086, 154065651105, 154065651155 | 7/7 terminal success; isolated integration scope closed |
| CAN-R07 disposable native Auth and integration | `73899ca8c7697b8c62b0cc3c9737c5ff96b68b49` | 49870718957: 153679877188; 49870719140: 153679877100, 153679877610, 153679877651; 49870719069: 153679877346 | 5/5 terminal success; disposable acceptance scope closed |
| ADM-R06 native advisor A03 | `102737530ca5b7ee8e74f2e58cb76ca044a67638` | 49984566540: 154073437784, 154073438012, 154073438149, 154073438182, 154073438210, 154073438244, 154073438245, 154073438291, 154073438308, 154073438378, 154073438399 | 11/11 terminal success; native advisor scope closed, no audit activation |
| INT-R03-C16-R01 | `9ae7a04d6aabd4ab3829135739ec1f26d8613220` | 49751010042: 153262163812, 153262164123, 153262165521 | 3/3 terminal success; regression recovery formally closed at that revision; parent record retained as historical input |
| INT-R03-C17 preference concurrency | `fecb370bc8ab74ee6dde957b96096c56a935f0e6` | 49984180160: 154072212621, 154072212934, 154072212940 | 3/3 terminal success for previous scoped acceptance; not full C17 |

## C17 development continuation (pending new exact-revision CI)

- Reuses the exact accepted UX-R58 application history block so filters remain mounted during loading and on failure; no new tracker implementation or identity introduced.
- Unchanged notification preferences now revalidate against the server without issuing a write. A changed or stale response fails closed; explicit changed preferences still require exact compare-and-set confirmation.
- Restores integrated Auth VM fixture dependencies (real event dispatch, historical page ordering, advisory disclosure/acknowledgment functions, fragment rendering and cleanup listeners). Existing failure assertions remain, and the additional advisory controls are explicitly checked as disabled. The fixture now runs as an additional mandatory command; no original historical gate is removed.
- Adds a real isolated candidate browser preference suite, owner and suspension denial, synthetic PG custom-format archive restore with exact row/ACL/RLS verification, and exact account/table cleanup. The historical AI native Auth fixture runs first, unchanged. No live production notification or service is involved.
- The new revision is not accepted until all mandatory jobs pass and evidence is reviewed. Full persistent recruitment, production-independent private storage integration, BUILD-021 comprehensive acceptance and authoritative MDM remain open. All other products and Founder Bot runtime are outside scope.
