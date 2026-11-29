const foundationUrl = 'https://oqpnpmlhmkrdrncczjgp.supabase.co';
const foundationPublicKey = 'sb_publishable_2Sn2WF5avI9QO7lKWSapzQ_CRDaxjYn';
const foundation = supabase.createClient(foundationUrl, foundationPublicKey, {
  auth: {flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}
});
const callbackUrl = location.origin + location.pathname;
let activeFoundationSession = null;
let sessionVersion = 0;
let sessionOwner = null;
let recoveryOwner = null;

function checked(result) {
  if (result.error) throw result.error;
  return result.data;
}

async function submitAccount(mode, email, password) {
  if (mode === 'reset') {
    checked(await foundation.auth.resetPasswordForEmail(email, {redirectTo: callbackUrl}));
    return 'If this address can receive a reset link, check your email. Open the link in this browser.';
  }
  if (mode === 'signup') {
    const data = checked(await foundation.auth.signUp({email, password, options: {emailRedirectTo: callbackUrl}}));
    if (!data.session) return 'Check your email to confirm your account. Open the link in this browser.';
  } else if (mode === 'update') {
    const {user} = checked(await foundation.auth.getUser());
    if (!user || recoveryOwner !== user.id) throw Error('Request a new password reset link.');
    checked(await foundation.auth.updateUser({password}));
    recoveryOwner = null;
    sessionStorage.removeItem('pkaaRecoveryOwner');
    toast('Password updated.');
  } else if (mode === 'signin') {
    checked(await foundation.auth.signInWithPassword({email, password}));
  } else {
    throw Error('Choose a supported account action.');
  }
  $('accountDialog').close();
  return '';
}

async function signOutFoundation() {
  checked(await foundation.auth.signOut({scope:'local'}));
}

async function loadFoundationProfile(version) {
  try {
    const {user} = checked(await foundation.auth.getUser());
    if (!user || version !== sessionVersion) return;
    if (!currentUser) {
      currentUser={id:user.id,email:user.email,name:user.email,role:'candidate',profileReady:false};
      updateAuthUI();
    }
    const [profileResult, rolesResult] = await Promise.all([
      foundation.from('profiles').select('full_name,phone').eq('id',user.id).single(),
      foundation.from('user_roles').select('role').eq('user_id',user.id)
    ]);
    if (version !== sessionVersion) return;
    const row = checked(profileResult), roles = checked(rolesResult);
    currentUser = {
      profileReady:true, id:user.id, email:user.email, name:row.full_name || user.email, phone:row.phone || '',
      role:roles.some(entry=>entry.role==='employer') ? 'employer' : 'candidate',
      discipline:typeof user.user_metadata?.job_field==='string' ? user.user_metadata.job_field : '',
      exp:typeof user.user_metadata?.experience==='string' ? user.user_metadata.experience : ''
    };
    updateAuthUI();
  } catch (error) {
    if(version===sessionVersion)toast('Account profile could not be loaded: '+error.message);
  }
}

async function saveUserProfile(event) {
  event.preventDefault();
  const button=event.target.querySelector('[type=submit]') || event.submitter;
  const owner=currentUser?.id;
  if(!owner || button?.disabled)return;
  if(button)button.disabled=true;
  let profileSaved=false;
  try {
    const {user}=checked(await foundation.auth.getUser());
    if(user.id!==owner || sessionOwner!==owner)throw Error('Reopen your profile for this account.');
    const name=$('profName').value.trim(), phone=$('profPhone').value.trim();
    const job_field=normalizeDiscipline($('profDiscipline').value), experience=$('profExp').value;
    checked(await foundation.from('profiles').update({full_name:name,phone}).eq('id',owner).select('id').single());
    profileSaved=true;
    if(sessionOwner!==owner)return;
    if(user.user_metadata?.job_field!==job_field || user.user_metadata?.experience!==experience){
      checked(await foundation.auth.updateUser({data:{job_field,experience}}));
    }
    if(sessionOwner!==owner)return;
    await loadFoundationProfile(sessionVersion);
    closeModal('profileModal');toast('Profile saved.');
  } catch(error) {
    if(sessionOwner===owner)toast((profileSaved?'Name and phone saved. Preferences could not be saved: ':'Profile could not be saved: ')+error.message);
  } finally {if(button)button.disabled=false;}
}

foundation.auth.onAuthStateChange((event,session)=>{
  const owner=session?.user.id || null;
  const version=++sessionVersion;
  if(sessionOwner && owner!==sessionOwner){
    $('applyForm').reset();
    $('postForm').reset();
    closeModal('applyModal');
    closeModal('postModal');
    if($('accountDialog').open)$('accountDialog').close();
    recoveryOwner=null;
    sessionStorage.removeItem('pkaaRecoveryOwner');
  }
  if(owner!==sessionOwner || !owner){
    currentUser=null;
    closeModal('profileModal');
    $('profileForm').reset();
    closeUserDropdown();
  }
  sessionOwner=owner;
  if(!owner){
    recoveryOwner=null;
    sessionStorage.removeItem('pkaaRecoveryOwner');
  } else if(event==='PASSWORD_RECOVERY'){
    recoveryOwner=owner;
    sessionStorage.setItem('pkaaRecoveryOwner',owner);
  } else if(sessionStorage.getItem('pkaaRecoveryOwner')===owner){
    recoveryOwner=owner;
  }
  updateAuthUI();
  activeFoundationSession=session;
  window.dispatchEvent(new CustomEvent('foundation-session',{detail:session}));
  // Query after the SDK releases its auth-state lock.
  if(owner)setTimeout(()=>{
    if(version!==sessionVersion)return;
    if(recoveryOwner===owner && !$('accountDialog').open)openAccount('update');
    loadFoundationProfile(version);
  },0);
});
