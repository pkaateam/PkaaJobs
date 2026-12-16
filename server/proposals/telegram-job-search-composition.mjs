// PK-TG-INT-001.2: compose the existing read-only vacancy adapter with the localized bot.
// Inactive by default. No webhook registration, Telegram transport or account access.
import {createTelegramBotProposal} from './telegram-bot.mjs';
import {createTelegramPublicVacancyReader} from './telegram-public-vacancies.mjs';

export function createTelegramJobSearchProposal({
  enabled=false,
  webhookSecret,
  publishableKey,
  fetchImpl,
  admitUpdate,
  now=()=>Date.now()
}={}) {
  const readPublicJobs=createTelegramPublicVacancyReader({
    enabled,
    publishableKey,
    fetchImpl,
    now
  });
  return createTelegramBotProposal({
    enabled,
    webhookSecret,
    readPublicJobs,
    admitUpdate,
    now
  });
}
