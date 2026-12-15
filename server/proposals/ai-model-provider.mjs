// AI-R01: inactive, server-only selection of reviewed public guidance.
// No network adapter, credentials, account data, tools, or write capability.
export const reviewGuidanceTemplates = Object.freeze({
  en: Object.freeze(['Review the available evidence before making a decision.','Use the established review workflow; a human makes the final decision.']),
  km: Object.freeze(['ពិនិត្យភស្តុតាងដែលមាន មុនពេលធ្វើការសម្រេចចិត្ត។','ប្រើដំណើរការត្រួតពិនិត្យដែលបានកំណត់។ មនុស្សជាអ្នកសម្រេចចិត្តចុងក្រោយ។']),
  zh: Object.freeze(['作出决定前，请审查现有证据。','请遵循既定审核流程，由人工作出最终决定。'])
});
const guidance = reviewGuidanceTemplates;
const unavailable = () => ({source:'unavailable',text:null,humanReviewRequired:true});
const timedOut = Symbol('timed-out');
async function bounded(invoke, milliseconds) {
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => { resolve(timedOut); controller.abort(); }, milliseconds);
    });
    return await Promise.race([deadline, Promise.resolve().then(() => invoke(controller.signal))]);
  } finally { clearTimeout(timer); controller.abort(); }
}
function selectionIndex(value, length) {
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return -1;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 1 || keys[0] !== 'index') return -1;
  const descriptor = Object.getOwnPropertyDescriptor(value,'index');
  if (!descriptor || !Object.hasOwn(descriptor,'value')) return -1;
  const index = descriptor.value;
  return Number.isSafeInteger(index) && index >= 0 && index < length ? index : -1;
}
// Only trusted server composition may inject these dependencies.
// Admission must reserve durable zero-cost quota, and the adapter must enforce
// no billing/overage; these external properties are NOT established by this module.
export function createModelProvider({enabled=false, provider, admitFreeRequest, timeoutMs=1000}={}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 5000) throw Error('Invalid provider deadline');
  return Object.freeze({
    async reviewGuidance(locale='en') {
      if (typeof locale !== 'string' || !Object.hasOwn(guidance,locale)) return unavailable();
      const choices = guidance[locale];
      const fallback = {source:'offline',text:choices[0],humanReviewRequired:true};
      if (enabled !== true || typeof provider !== 'function' || typeof admitFreeRequest !== 'function') return fallback;
      try {
        const admitted = await bounded(signal => admitFreeRequest(Object.freeze({task:'public-review-guidance',units:1}),Object.freeze({signal})),timeoutMs);
        if (admitted !== true) return fallback;
        const result = await bounded(signal => provider(Object.freeze({task:'select-template',locale,choices}),Object.freeze({signal})),timeoutMs);
        const index = selectionIndex(result,choices.length);
        if (index === -1) return fallback;
        return {source:'model-selection',text:choices[index],humanReviewRequired:true};
      } catch { return fallback; }
    }
  });
}
