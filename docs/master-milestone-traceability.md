# PkaaJobs V1.0 — Master milestone traceability

Date: 3 December 2026. Source: PkaaJobs-Complete-Development-and-Deployment-Roadmap-V1.0.docx, 1 December 2026, proposed controlled roadmap under MBM-07. All 101 milestones, including 006-A–F, are listed in original order. This register is a reconciliation, not a declaration of formal MDM approval. Repository build labels may differ; map by feature. Evidence remains scoped to its tested revision; no milestone is marked fully accepted merely because a subset passed. Latest successful isolated integration: https://github.com/pkaateam/PkaaJobs/actions/runs/47083624703. Latest expanded business workflow revision d59d27b7c29105a415f94d511df34aeb071a11c2: runtime CI 47084304625 pending at recording. See final-release-acceptance.md for cross-cutting gates.

| Build | Master requirement | Release disposition | Evidence / outstanding work |
| --- | --- | --- | --- |
| 001 | Initial Foundation | Partial / open | Recovered Foundation schema; 16 fingerprints and 26 RLS checks, isolated provider CI 47083624703. |
| 002 | Website Interface | Partial / open | Existing index.html; desktop/mobile smoke, CI 47083624703. |
| 003 | Job Search & Filters | Partial / open | Search UI and mock request tests. The isolated runtime checks combined location, employment type and work mode. Broader salary, date, industry and populated browser scenarios remain open. |
| 004 | Recruitment Features | Partial / open | Existing recruitment flows; populated SQL acceptance, full real journey retesting. |
| 005 | Platform Enhancement | Partial / open | Existing integration and enhancement work; full feature baseline not certified. |
| 006-A | Supabase Foundation Connection | Partial / open | Real isolated Auth/REST/Storage connection, CI 47083624703; hosted configuration acceptance outstanding. |
| 006-B | Core Authentication | Partial / open | Real synthetic sign-in, restore and logout, CI 47083624703. |
| 006-C | Password Recovery & Reset | Partial / open | Recovery/reset implementation recorded in docs/build-006-f-verification.md; actual email delivery/reset browser test outstanding. |
| 006-D | Authentication & CAPTCHA Integration | Partial / open | Local browser CAPTCHA substitution only; hosted Turnstile acceptance outstanding. |
| 006-E | Multilingual Authentication | Partial / open | Real Khmer/English/Simplified Chinese smoke, CI 47083624703; native-language review outstanding. |
| 006-F | Authentication Testing & Verification | Partial / open | Real isolated acceptance and teardown, CI 47083624703; hosted recovery/CAPTCHA and final candidate outstanding. |
| 007 | Account Roles & Permissions | Partial / open | Exact synthetic role and authorization checks, CI 47083624703; protected account suspension disabled. |
| 008 | User Profiles & Database Integration | Partial / open | Real populated profile REST round-trip, CI 47083624703; complete profile browser workflow outstanding. |
| 009 | Employer & Company Management | Partial / open | Real local company verification PDF and authorized review passed (47084304625); complete company browser and hosted journey open. |
| 010 | Job Posting & Management | Partial / open | Real local vacancy creation and approval passed (47084304625); full browser lifecycle, public hosted feed and release acceptance open. |
| 011 | Job Application System | Partial / open | Real local application PDF submission and withdrawal passed (47084304625); complete browser and hosted application acceptance open. |
| 012 | Admin Management | Partial / open | Administrator isolated REST, roles, audit and browser smoke passed; full populated workflows open. |
| 013 | AI Search & Smart Matching | Partial / open | Deterministic matching interface exists; representative relevance and bias/quality assessment open. |
| 014 | Cybersecurity & Data Protection | Partial / open | RLS, storage ownership and fingerprint checks; leaked-password warning and hosted security review open. |
| 015 | Multilingual Integration | Partial / open | Three-locale authenticated smoke passed; complete translation review open. |
| 016 | System Testing & Quality Assurance | Partial / open | Automated regression and isolated runtime passed before latest business extension. |
| 017 | Candidate Dashboard | Partial / open | Candidate dashboard SQL and UI recorded; authenticated populated dashboard acceptance open. |
| 018 | CV & Document Management | Partial / open | Private CV Storage and real application PDF transfer, ownership and cleanup accepted locally (47084304625, 47085071352); full document lifecycle and hosted retention open. |
| 019 | AI CV Builder & PkaaCV Integration | Partial / open | PkaaCV integration contract in docs/build-008-pkaacv-integration-contract.md; external integration not certified. |
| 020 | Saved Jobs & Favorites | Partial / open | Saved-job data paths present; populated authenticated browser acceptance open. |
| 021 | Application Tracking | Partial / open | Real local application submission and withdrawal passed (47084304625); full history, browser and hosted acceptance open. |
| 022 | Smart Job Alerts | Partial / open | Notification review SQL and preferences; actual alert delivery not certified. |
| 023 | Career Guidance & Development | Partial / open | Local deterministic career preparation from explicit skill evidence, plus candidate-only interview preparation and withdrawal cleanup; behavior CI 47098907621 passed. No professional assessment, complete browser journey or external career service certified. |
| 024 | Skills Assessment & Professional Profiles | Partial / open | Populated profile save/read accepted; skills assessment not certified. |
| 025 | Salary & Career Insights | Partial / open | Scoped disclosed USD salary range summary of at most ten recommended listings, numeric validation and currency exclusion; behavior CI 47098907621 passed. Not market salary statistics or representative salary benchmarking. |
| 026 | Employer Dashboard | Partial / open | Employer dashboard statistics SQL; populated browser acceptance open. |
| 027 | Company Branding & Verification | Partial / open | Company verification review SQL; actual document workflow pending. |
| 028 | Applicant Tracking System (ATS) | Partial / open | Recruitment stage transition SQL; full browser ATS workflow open. |
| 029 | Candidate Search & Talent Pool | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 030 | AI Candidate Screening | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 031 | Interview & Hiring Management | Partial / open | Recruitment stage transitions tested in SQL; interview scheduling/hiring workflow not fully certified. |
| 032 | Employer Analytics & Reporting | Partial / open | Recruitment reporting SQL evidence in docs/build-009-verification.md; real populated browser/report validation open. |
| 033 | PkaaHR Integration | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 034 | AI Recruitment Assistant | Partial / open | Local rule-based CV/vacancy comparison, skill coverage and draft assistance; behavior CI 47098907621 passed for scoped behavior. External AI provider, accuracy, privacy and full assistant acceptance not established. |
| 035 | Massive Job Aggregation | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 036 | Automated Vacancy Import | Partial / open | Import tables and UI paths present; lawful sources and live ingestion acceptance open. |
| 037 | Job Deduplication & Validation | Partial / open | Deduplication schema present; representative import and review acceptance open. |
| 038 | AI Job Recommendations | Partial / open | Local vacancy ranking, eligibility, expiry and duplicate exclusion verified in behavior CI 47098907621; representative quality, bias and live recommendation acceptance open. Not model-based AI. |
| 039 | Cross-Language Communication | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 040 | Intelligent Application Assistance | Partial / open | Local draft and candidate skill reuse safeguards, explicit profile ownership, existing CV protection and recent vacancy selection verified in behavior CI 47098907621; full browser and intelligent assistance acceptance open. |
| 041 | AI Career Agent | Not established | Local career preparation and preference-based recommendations are groundwork only; autonomous agent, orchestration and external AI not established. |
| 042 | Predictive Job Market Analytics | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 043 | Direct Employer Chat | Partial / open | Application messaging review SQL; actual deployed direct employer chat not certified. |
| 044 | Real-Time Messaging | Partial / open | Messaging review SQL; real-time transport and delivery acceptance open. |
| 045 | Notification Management | Partial / open | Notification preferences and review SQL; actual delivery acceptance open. |
| 046 | Email & Telegram Integration | Partial / open | Email and Telegram integration planned; delivery unverified, Telegram deferred. |
| 047 | Professional Community | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 048 | Reviews & Feedback | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 049 | Engagement & Personalization | Partial / open | Account-scoped device-only career preferences, optional location/type/work mode filters and guarded cloud preference synchronization covered by behavior CI 47098907621; broader engagement, deployed personalization and user controls open. |
| 050 | Job Categories & Industry Management | Partial / open | Existing category/industry UI; complete catalog and data coverage audit open. |
| 051 | Cambodia Location & District Management | Partial / open | Location/district search requirements and UI; representative dataset coverage open. |
| 052 | Freelance & Gig Marketplace | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 053 | Remote Job Opportunities | Partial / open | Work mode filters exist. The isolated runtime checks Hybrid results and excludes them from Remote. Verify positive Remote listings, location restrictions and labels in a populated browser. |
| 054 | Internship & Graduate Opportunities | Partial / open | Internship filter exists. The isolated runtime checks an Internship result and a nonmatching type. Verify graduate eligibility and representative internship listings in a populated browser. |
| 055 | International Recruitment & Localization | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 056 | Featured Jobs & Sponsored Vacancies | Partial / open | Advertising/sponsorship schema present; real commercial acceptance unverified. |
| 057 | Advertisement Management | Partial / open | Advertisement tables and policies present; end-to-end workflow unverified. |
| 058 | Employer Subscription Management | Partial / open | Employer readiness and founder review API, client and view checks passed in baseline CI 47236088986. Approved entitlement rules and an end-to-end plan change remain open. |
| 059 | Pricing & Service Management | Partial / open | Founder pricing API, client and view checks passed in baseline CI 47236088986. Reconcile prices, currencies, effective dates and duration against an approved schedule. |
| 060 | Payment & Billing Integration | Partial / open | Payment record schema does not establish payment processing; end-to-end verification open. |
| 061 | Financial Reporting | Partial / open | Fixture checks cover currency-separated totals, reconciliation and administrator CSV output. Verify an approved period against source invoices, adjustments and settlement records before hosted acceptance. |
| 062 | Business Performance Analytics | Partial / open | The gated dashboard renders reconciliation workload counts and currency totals in fixture checks. Agree the reporting metrics and period, then compare the hosted dashboard with an approved dataset. |
| 063 | Founder Control Center | Partial / open | Administrator control center isolated tests passed for tested scopes; founder controls not fully certified. |
| 064 | User & Access Management | Partial / open | Real role checks passed; provider-dependent suspension/restoration disabled. |
| 065 | Content Moderation | Partial / open | Populated moderation SQL; real business workflow retesting. |
| 066 | Fraud Detection & Prevention | Partial / open | Manual security incidents and audit; automatic fraud detection not certified. |
| 067 | Reports & Dispute Management | Not established | No sufficient implementation and acceptance evidence reviewed; retain as open. |
| 068 | Audit Logs & Activity Monitoring | Partial / open | Populated audit SQL and real REST reads; complete operational monitoring open. |
| 069 | Legal, Privacy & Compliance | Partial / open | Privacy/security review in final release register; privacy publication and legal validation outstanding. |
| 070 | Data Governance & Retention | Partial / open | Audit retention proposals inactive; operational retention/erasure verification outstanding. |
| 071 | Database Architecture Optimization | Partial / open | RLS inventory and fingerprint acceptance; 20 policy performance warnings and 30 index notices require evidence-led review. |
| 072 | API & System Integration | Partial / open | Isolated Supabase API integration passed; external system integration open. |
| 073 | Cloud Infrastructure Management | Partial / open | GitHub/isolated runtime proven; Netlify production verification and quota review open. |
| 074 | Performance & Speed Optimization | Partial / open | Navigation timing smoke and advisor review only; representative benchmark pending. |
| 075 | Backup & Disaster Recovery | Partial / open | Backup/restore operational drill not established. |
| 076 | Automated Development & Deployment | Partial / open | GitHub regression and runtime CI integrated; production deployment and rollback rehearsal outstanding. |
| 077 | System Monitoring & Error Reporting | Partial / open | Incident logging and CI monitoring; production service monitoring not certified. |
| 078 | Zero-Budget Resource Optimization | Partial / open | No additional paid infrastructure introduced; free-tier resource budget not yet verified. |
| 079 | PkaaJobs Design System | Partial / open | Existing UI and style; full design-system review deferred. |
| 080 | Responsive & Mobile-First Experience | Partial / open | Desktop/mobile viewport smoke passed, not actual device certification. |
| 081 | Progressive Web Application (PWA) | Partial / open | Manifest, same-origin scope and icons passed static checks in baseline CI 47236088986. Verify installation and agree offline scope. |
| 082 | Cross-Platform Compatibility | Partial / open | Chrome viewport smoke only; other browsers/device verification open. |
| 083 | Accessibility & Usability | Partial / open | Exact layout CI 47098907534 passed; prior authenticated touch target/live region smoke passed. Full keyboard, contrast, screen-reader, native-language and real-device review open. |
| 084 | Khmer, English & Chinese Localization | Partial / open | Authenticated Khmer/English/Chinese smoke passed; native-language review open. |
| 085 | SEO & Search Engine Integration | Partial / open | Current noindex marker remains intentional launch barrier; SEO acceptance open. |
| 086 | Full Functional Integration | Partial / open | Core isolated integration passed; full populated recruitment and broader scope open. |
| 087 | End-to-End System Testing | Partial / open | Real and synthetic verification evidence; complete end-to-end acceptance open. |
| 088 | Security & Vulnerability Assessment | Partial / open | Read-only advisor review; unresolved leaked-password warning and hosted checks. |
| 089 | Database & Permission Verification | Partial / open | 16 fingerprints, 26 RLS relations and populated SQL; full hosted permission acceptance open. |
| 090 | Performance & Load Testing | Partial / open | Advisor findings reviewed; representative load test not established. |
| 091 | Cross-Device & Browser Testing | Partial / open | Desktop/mobile Chrome smoke; physical device and cross-browser acceptance open. |
| 092 | AI Accuracy & Reliability Testing | Partial / open | AI quality and reliability evaluation not established. |
| 093 | User Acceptance Testing | Partial / open | Full founder/user acceptance of exact candidate not established. |
| 094 | Production Infrastructure Verification | Partial / open | Production hosting, security, configuration and recovery acceptance open. |
| 095 | Documentation & Operational Handover | Partial / open | Release register and traceability created; operational handover incomplete. |
| 096 | Final Founder Approval | Partial / open | Standing founder development approval recorded; exact release readiness decision still open. |

## Deployment gate

One public release: PkaaJobs V1.0. Keep unresolved requirements visible. Freeze an exact candidate SHA and verify authentication, layout and isolated Supabase runtime CI at that SHA. Confirm remaining hosted checks and the documented release decision, then verify deployment and recovery.

## Integration baseline evidence

The integration commit [02fead0](https://github.com/pkaateam/PkaaJobs/commit/02fead0e1fbad02da22a77f38e7c7aa9a4a54dc0) passed [authentication verification](https://github.com/pkaateam/PkaaJobs/actions/runs/47236088986), [exact layout acceptance](https://github.com/pkaateam/PkaaJobs/actions/runs/47236088969) and [isolated Supabase runtime](https://github.com/pkaateam/PkaaJobs/actions/runs/47236088960). The runtime completed schema fingerprints, RLS checks, synthetic authenticated browser workflows and backup and restore on that commit. Use the recorded evidence scope and remaining checks for each milestone. Hosted acceptance and the release decision remain open.

## 3 December 2026 — scoped evidence reconciliation

Authentication regression [47098907621](https://github.com/pkaateam/PkaaJobs/actions/runs/47098907621) and exact layout [47098907534](https://github.com/pkaateam/PkaaJobs/actions/runs/47098907534) passed for [9fb14eb](https://github.com/pkaateam/PkaaJobs/commit/9fb14eb51802ee00a74c11f74dce5e8d960106fa). Integrated runtime [47098907582](https://github.com/pkaateam/PkaaJobs/actions/runs/47098907582) was still running when reconciled; the earlier runtime at acd5823 failed during browser acceptance. No final candidate certified. Deterministic local assistance is not evidence of a production AI model or market-wide insight. Six previously unestablished milestones now have partial evidence (023, 025, 034, 038, 040, 049); 041 remains unestablished. No milestone is marked fully accepted. No production change.
