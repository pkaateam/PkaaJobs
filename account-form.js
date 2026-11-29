// Shared by every account dialog on this page. Store deadlines only, never credentials.
const accountEmailWait = {
  pending: false,
  deadlines: new Map(),
  remaining(mode) {
    if (mode !== 'signup' && mode !== 'reset') return 0;
    let until = 0;
    for (const scope of [mode, 'all']) {
      const key = 'pkaajobs_email_wait_' + scope;
      let saved = 0;
      try { saved = Number(localStorage.getItem(key)); } catch {}
      until = Math.max(until, this.deadlines.get(scope) || 0, Number.isFinite(saved) ? saved : 0);
    }
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  },
  start(scope, seconds) {
    const until = Date.now() + seconds * 1000;
    this.deadlines.set(scope, until);
    try { localStorage.setItem('pkaajobs_email_wait_' + scope, String(until)); } catch {}
  }
};

function bindAccountForm(doc,initialMode,submit){
const one=s=>doc.querySelector(s), contact=one('#contact'), password=one('#password'), answer=one('#answer'), result=one('output');
let sum, mode, busy = false;
const button = one('.submit');
const buttonLabels = {signup:'Sign Up', signin:'Log in', reset:'Request password reset', update:'Save new password'};
function refreshButton() {
  const mail = mode === 'signup' || mode === 'reset';
  const wait = accountEmailWait.remaining(mode);
  button.disabled = busy || (mail && accountEmailWait.pending) || wait > 0;
  const label = wait > 0 ? 'Try again in ' + wait + 's' : buttonLabels[mode];
  if(button.textContent !== label)button.textContent = label;
}
function challenge(){const a=1+Math.floor(Math.random()*9), b=1+Math.floor(Math.random()*9);sum=a+b;one('label[for=answer]').textContent=a+' + '+b+' = ?';answer.value='';answer.setCustomValidity('');result.textContent=''}
function select(group,fn){const buttons=doc.querySelectorAll(group+' button');buttons.forEach((button,index)=>button.onclick=()=>{if(button.getAttribute('aria-pressed')==='true')return;buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));fn(index);challenge()})}
const confirmation=one('#confirmation');
function changeMode(next){
  mode=next;
  const signup=mode==='signup', reset=mode==='reset', update=mode==='update';
  contact.disabled=contact.hidden=one('label[for=contact]').hidden=update;
  one('nav').hidden=one('.methods').hidden=update;
  doc.querySelectorAll('nav button').forEach((button,index)=>{
    button.setAttribute('aria-pressed',String(mode===(index?'signup':'signin')));
  });
  one('h1').textContent=update?'Choose a new password':reset?'Reset your password':signup?'Create your account':'Welcome back';
  password.disabled=password.hidden=one('label[for=password]').hidden=reset;
  password.autocomplete=signup||update?'new-password':'current-password';
  password.value='';
  confirmation.disabled=confirmation.hidden=one('label[for=confirmation]').hidden=!(signup||update);
  confirmation.required=signup||update;
  confirmation.value='';
  confirmation.setCustomValidity('');
  one('#forgot').hidden=signup||reset||update;
  challenge();
  refreshButton();
}
function matchPasswords(){
  confirmation.setCustomValidity(confirmation.value && confirmation.value!==password.value?'Enter the same password in both fields.':'');
}
confirmation.addEventListener('input',matchPasswords);
password.addEventListener('input',matchPasswords);
doc.querySelectorAll('nav button').forEach((button,index)=>button.onclick=()=>{
  if(button.getAttribute('aria-pressed')!=='true')changeMode(index?'signup':'signin');
});
one('#forgot').onclick=()=>{changeMode('reset');contact.focus()};
select('.methods',phone=>{one('#account-fields').disabled=Boolean(phone);one('#phone-note').hidden=!phone;contact.type=phone?'tel':'email';contact.autocomplete=contact.type;contact.placeholder=phone?'+855 12 345 678':'you@example.com';contact.value='';contact.setCustomValidity('');one('label[for=contact]').textContent=phone?'Phone number':'Email address'});
one('#refresh').onclick=()=>{challenge();answer.focus()};answer.oninput=()=>answer.setCustomValidity('');contact.oninput=()=>contact.setCustomValidity('');
one('form').onsubmit=async event=>{
  event.preventDefault();
  refreshButton();
  if(contact.type==='tel' || button.disabled)return;
  if(answer.value.trim()!==String(sum)){
    answer.setCustomValidity('Check the sum and try again.');answer.reportValidity();return;
  }
  const submittedMode = mode;
  const mail = mode === 'signup' || mode === 'reset';
  busy = true;
  if(mail)accountEmailWait.pending = true;
  refreshButton();
  try {
    const message = await submit(submittedMode,contact.value.trim(),password.value);
    if(mail)accountEmailWait.start(submittedMode, 60);
    if(mode === submittedMode){
      password.value=confirmation.value='';
      result.textContent=message;
    }
  } catch(error){
    let message = error.message;
    if(mail && error.status === 429){
      const seconds = /after (\d+) seconds?/i.exec(message);
      accountEmailWait.start('all', seconds ? Math.max(1, Number(seconds[1])) : 60);
      message = seconds ? 'Please wait before requesting another email.' :
        'Email limit reached. Check your inbox and spam for an earlier email. The server may need more time after the countdown.';
      if(submittedMode === 'signup')message += ' Already confirmed? Choose Log in.';
    }
    if(mode === submittedMode)result.textContent=message;
  } finally {
    busy = false;
    if(mail)accountEmailWait.pending = false;
    refreshButton();
  }
};
changeMode(initialMode);
const frame = doc.defaultView.frameElement;
const timer = window.setInterval(()=>{
  if(!frame || frame.contentDocument !== doc || !frame.isConnected){
    window.clearInterval(timer);
    return;
  }
  refreshButton();
}, 500);
}
