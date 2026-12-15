# PkaaTeam AI Developer Bot — implementation proposal

Status: proposal only; not activated.

## Identity and isolation

- Telegram bot: `@PkaaTeamAIDevBot` (`https://t.me/PkaaTeamAIDevBot`).
- This is a third, independent bot identity. It must not reuse the PkaaJobs user-bot token or the Founder Bot token.
- Runtime credential name: `PKAA_DEV_BOT_TOKEN`.
- The bot accepts private-chat messages only and authorizes one configured founder Telegram user ID. Group chats, forwarded commands, bots, unknown users and malformed updates fail closed.
- The founder bot remains unchanged. No shared webhook secret, update namespace, notification store or credential is permitted.

## Initial command surface

- `/help`: show supported commands and safety boundaries.
- `/progress`: read-only status of the active development task and its branch/PR/CI evidence.
- `/next`: recommend the next safe development task; does not start it.
- `/develop <task>`: prepare a change on a new `develop/*` branch and open a draft PR for human review.
- `/ci`: read-only CI status for the current development branch/PR.
- `/pause`: stop accepting new development tasks; do not cancel or alter production workflows.

## Mandatory execution boundaries

1. No push to `main`, merge, release, deployment, production migration, production data mutation or live notification.
2. Development changes are isolated to a new `develop/telegram-*` branch and reviewed in a draft PR.
3. The bot may read repository files and CI evidence. Any write is limited to the isolated development branch and draft PR.
4. Every requested change must include tests and a concise evidence summary. CI failures must be reported, not bypassed.
5. No arbitrary shell, SQL, workflow-dispatch, deployment or secret-management command is exposed to Telegram.
6. The bot must never echo tokens, environment variables, private CV data, applicant records or unrelated Founder Bot data.
7. Webhook updates require Telegram's secret-token header, bounded request bodies, timing-safe secret comparison, durable update de-duplication and founder-ID authorization.
8. Any action with irreversible, production-facing or external-user effects requires a separate human approval path and is out of scope for this bot.

## Runtime and cost constraint

Prefer an already-provisioned PkaaTeam hosting/runtime service and its existing free allowance. Do not create a new paid service, database, queue, domain or subscription. Do not activate a webhook until the existing host/site and its deployment method are identified and confirmed. A GitHub Actions-only polling design is an alternative only after its update-offset persistence, schedule latency, concurrency and permissions are proven safe.

## Required configuration (names only; never commit values)

- `PKAA_DEV_BOT_TOKEN`: Telegram bot token.
- `PKAA_DEV_FOUNDER_TELEGRAM_ID`: numeric founder Telegram user ID.
- `PKAA_DEV_WEBHOOK_SECRET`: high-entropy Telegram webhook secret token, if webhook hosting is selected.
- GitHub's workflow-provided `GITHUB_TOKEN` should be used with minimum repository permissions where possible; no personal access token unless separately justified and approved.

The presence of `PKAA_DEV_BOT_TOKEN` in GitHub Actions Secrets cannot be verified through the repository contents API. Never paste it into chat or source code.

## Activation checklist

- [ ] Identify the existing runtime/site that can host a webhook without additional infrastructure cost.
- [ ] Confirm that the runtime can securely access `PKAA_DEV_BOT_TOKEN` and the founder ID.
- [ ] Confirm the founder Telegram numeric user ID through a trusted private interaction; do not infer it from a username.
- [ ] Implement isolated handler, durable replay protection, command parser, and tests.
- [ ] Implement branch-only GitHub changes and draft-PR creation with minimum permissions.
- [ ] Verify that the bot cannot touch `main`, merge, deploy, migrate production or send user-facing notifications.
- [ ] Run synthetic tests and CI only; leave webhook registration and live operation disabled until a separate activation approval.

## Repository context reviewed

The `develop/pkaateam-ai-native-20261215` branch already contains review-only Telegram user/founder bot proposals, including `telegram-dual-bot-composition.mjs`. That composition explicitly defaults webhooks, account linking and notifications to closed/unavailable and requires separate user/founder webhook secrets. This developer bot must remain separate rather than being folded into either existing bot.
