// Review-only deterministic display localization for exact server-authored templates.
// Never infer status from arbitrary prose. Original records are not modified.
// Vacancy titles and unknown/legacy messages are preserved verbatim.
const staticTemplates=[
 ['recruitment_submission','Application submitted','your application was submitted.','បានដាក់ពាក្យការងារ','ពាក្យសុំការងាររបស់អ្នកត្រូវបានដាក់ស្នើ។','申请已提交','您的职位申请已提交。'],
 ['recruitment_submission','New application received','review the application in your employer dashboard.','បានទទួលពាក្យសុំថ្មី','សូមពិនិត្យពាក្យសុំក្នុងផ្ទាំងគ្រប់គ្រងនិយោជក។','收到新申请','请在雇主控制面板中查看申请。'],
 ['vacancy_review','Vacancy approved','Your vacancy was approved.','ការងារត្រូវបានអនុម័ត','ការប្រកាសការងាររបស់អ្នកត្រូវបានអនុម័ត។','职位已批准','您的职位发布已获批准。'],
 ['vacancy_review','Vacancy rejected','Review the decision in your employer dashboard.','ការងារត្រូវបានបដិសេធ','សូមពិនិត្យសេចក្តីសម្រេចក្នុងផ្ទាំងគ្រប់គ្រងនិយោជក។','职位未获批准','请在雇主控制面板中查看审核结果。'],
 ['vacancy_review','Vacancy resubmitted','Your vacancy is pending fresh administrator review.','បានដាក់ស្នើការងារឡើងវិញ','ការប្រកាសការងាររបស់អ្នកកំពុងរង់ចាំការពិនិត្យថ្មីពីអ្នកគ្រប់គ្រង។','职位已重新提交','您的职位正在等待管理员重新审核。'],
 ['vacancy_expiry','Vacancy expired','your vacancy has expired. Review renewal options in your employer dashboard.','ការងារផុតកំណត់','ការប្រកាសការងាររបស់អ្នកបានផុតកំណត់។ សូមពិនិត្យជម្រើសបន្តក្នុងផ្ទាំងគ្រប់គ្រងនិយោជក។','职位已到期','您的职位已到期。请在雇主控制面板中查看续期选项。']
];
const statuses=[
 ['Under review','កំពុងពិនិត្យ','审核中'],
 ['Shortlisted','បានជ្រើសរើសក្នុងបញ្ជីខ្លី','已入围'],
 ['Interview','សម្ភាសន៍','面试'],
 ['Hired','បានជ្រើសរើសឱ្យចូលធ្វើការ','已录用'],
 ['Not selected','មិនត្រូវបានជ្រើសរើស','未获录用']
];
const templates=[...staticTemplates,...statuses.map(([en,km,zh])=>['recruitment_status','Application status updated',en+'. View your application history for details.','បានធ្វើបច្ចុប្បន្នភាពស្ថានភាពពាក្យសុំ',km+'។ សូមមើលប្រវត្តិពាក្យសុំសម្រាប់ព័ត៌មានលម្អិត។','申请状态已更新',zh+'。请查看申请记录了解详情。'])];
export function localizeNotification(row,locale='en'){
 if(typeof row?.title!=='string'||typeof row.message!=='string')throw Error('Invalid notification text');
 const original={title:row.title,message:row.message};
 const lang=locale==='km'?'km':['zh','zh-Hans'].includes(locale)?'zh':'en';
 if(lang==='en')return original;
 for(const [type,title,body,kmTitle,kmBody,zhTitle,zhBody] of templates){
  if(row.type!==type||row.title!==title)continue;
  const suffix=': '+body;
  if(!row.message.endsWith(suffix))continue;
  const vacancy=row.message.slice(0,-suffix.length);
  if(!vacancy.trim()||[...vacancy].length>180)continue;
  return {title:lang==='km'?kmTitle:zhTitle,message:vacancy+': '+(lang==='km'?kmBody:zhBody)};
 }
 return original;
}
