// Limited pilot markets. Input is an approved public listing with translated titles.
const markets = new Map([['KH','KHR'],['TH','THB'],['SG','SGD']]);
export function internationalVacancy(job,locale) {
  if (!['en','km','zh-Hans'].includes(locale) || job?.published!==true ||
      !markets.has(job.country) || markets.get(job.country)!==job.currency ||
      !Number.isSafeInteger(job.monthlyPay) || job.monthlyPay<=0 ||
      !['offered','unavailable','unknown'].includes(job.sponsorship)) throw Error('Unsupported listing');
  const titleLocale = typeof job.titles?.[locale]==='string' && job.titles[locale].trim() ? locale : 'en';
  const title=job.titles?.[titleLocale];
  if(typeof title!=='string'||!title.trim()) throw Error('Missing title');
  return {title:title.trim(),titleLocale,country:new Intl.DisplayNames([locale],{type:'region'}).of(job.country),
    monthlyPay:new Intl.NumberFormat(locale,{style:'currency',currency:job.currency,currencyDisplay:'code'}).format(job.monthlyPay),
    sponsorship:job.sponsorship};
}
