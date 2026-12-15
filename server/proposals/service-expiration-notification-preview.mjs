// Fixed multilingual notification previews. Reassess source and recipient
// together; never accept caller-provided message text or a prior pass flag.
// No chat ID, transport, queue insertion, payment or renewal authority.
import {reviewExpirationRecipient} from './service-expiration-recipient-review.mjs';
const templates=Object.freeze({
 founder:Object.freeze({
  job:Object.freeze({target_expiring:['A vacancy expiry review is due soon.','ការងារមួយជិតដល់ពេលពិនិត្យថ្ងៃផុតកំណត់។','一项职位即将到期，需要审核。'],target_expired:['A vacancy expiry review is required.','ត្រូវពិនិត្យការងារដែលផុតកំណត់។','一项职位已到期，需要审核。']}),
  advertisement:Object.freeze({target_expiring:['An advertisement expiry review is due soon.','ការផ្សាយពាណិជ្ជកម្មមួយជិតដល់ពេលពិនិត្យថ្ងៃផុតកំណត់។','一项广告即将到期，需要审核。'],target_expired:['An advertisement expiry review is required.','ត្រូវពិនិត្យការផ្សាយពាណិជ្ជកម្មដែលផុតកំណត់។','一项广告已到期，需要审核。']})
 }),
 employer:Object.freeze({
  job:Object.freeze({target_expiring:['Your vacancy is approaching its recorded expiry date.','ការងាររបស់អ្នកជិតដល់ថ្ងៃផុតកំណត់ដែលបានកត់ត្រា។','您的职位即将到达记录的到期日。'],target_expired:['Your vacancy has reached its recorded expiry date.','ការងាររបស់អ្នកបានដល់ថ្ងៃផុតកំណត់ដែលបានកត់ត្រា។','您的职位已到达记录的到期日。']}),
  advertisement:Object.freeze({target_expiring:['Your advertisement is approaching its recorded expiry date.','ការផ្សាយពាណិជ្ជកម្មរបស់អ្នកជិតដល់ថ្ងៃផុតកំណត់ដែលបានកត់ត្រា។','您的广告即将到达记录的到期日。'],target_expired:['Your advertisement has reached its recorded expiry date.','ការផ្សាយពាណិជ្ជកម្មរបស់អ្នកបានដល់ថ្ងៃផុតកំណត់ដែលបានកត់ត្រា។','您的广告已到达记录的到期日。']})
 })
});
const suffix=['Review in PkaaJobs. This is not a paid-service or renewal confirmation.','សូមពិនិត្យក្នុង PkaaJobs។ នេះមិនមែនជាការបញ្ជាក់សេវាបង់ប្រាក់ ឬការបន្តទេ។','请在 PkaaJobs 中查看。这并非付费服务或续订确认。'];
export function prepareExpirationNotificationPreview(input={}){
 const assessment=reviewExpirationRecipient(input);
 const base={...assessment,preview:null};
 if(assessment.status!=='recipient_review_passed')return Object.freeze(base);
 const {notice,recipient,founderConfig}=input;
 const locale=notice.audience==='founder'?(founderConfig.locale??'en'):recipient.locale;
 if(!['en','km','zh'].includes(locale))return Object.freeze({...base,status:'locale_unconfirmed'});
 const index=['en','km','zh'].indexOf(locale);
 const message=templates[notice.audience][notice.targetKind][notice.code][index]+' '+suffix[index];
 return Object.freeze({...assessment,status:'preview_prepared',preview:Object.freeze({botRole:notice.audience==='founder'?'founder':'user',locale,code:notice.code,targetKind:notice.targetKind,text:message}),previewOnly:true});
}
