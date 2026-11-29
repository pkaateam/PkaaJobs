function bindAccountForm(doc,initialMode,submit){
const one=s=>doc.querySelector(s), contact=one('#contact'), password=one('#password'), answer=one('#answer'), result=one('output');
let sum, mode;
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
  one('.submit').textContent=update?'Save new password':reset?'Request password reset':signup?'Sign Up':'Log in';
  password.disabled=password.hidden=one('label[for=password]').hidden=reset;
  password.autocomplete=signup||update?'new-password':'current-password';
  password.value='';
  confirmation.disabled=confirmation.hidden=one('label[for=confirmation]').hidden=!(signup||update);
  confirmation.required=signup||update;
  confirmation.value='';
  confirmation.setCustomValidity('');
  one('#forgot').hidden=signup||reset||update;
  challenge();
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
  if(contact.type==='tel'||one('.submit').disabled)return;
  if(answer.value.trim()!==String(sum)){
    answer.setCustomValidity('Check the sum and try again.');answer.reportValidity();return;
  }
  one('.submit').disabled=true;
  try {
    const message=await submit(mode,contact.value.trim(),password.value);
    password.value=confirmation.value='';
    result.textContent=message;
  } catch(error){result.textContent=error.message;}
  finally{one('.submit').disabled=false;}
};
changeMode(initialMode);
}
