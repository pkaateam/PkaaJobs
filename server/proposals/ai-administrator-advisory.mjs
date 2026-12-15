// Scoped AI-R01 consumer. The accepted deterministic engine remains authoritative.
// No existing routes or Founder Bot imports are changed.
import {administratorAdvice} from '../admin-advisor.mjs';
import {createModelProvider} from './ai-model-provider.mjs';
export function createAdministratorModelAdvisory(providerOptions={}) {
  const model = createModelProvider(providerOptions);
  return async function advise(input,locale='en') {
    const advice = administratorAdvice(input);
    const guidance = await model.reviewGuidance(locale);
    return {...advice,guidance};
  };
}
