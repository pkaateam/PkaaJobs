// Offline domain prototype. The caller supplies trusted identities and records.
// No public route, persistence, notifications, or production authorization.
const valid = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
function requireRole(actor, role) {
  if (!valid(actor?.id) || actor.role !== role || actor.live !== true) throw Error('Access denied');
}

export function searchTalent(actor, profiles, skill, now) {
  requireRole(actor, 'employer');
  if (actor.verified !== true || !valid(actor.company) || !Number.isSafeInteger(now) || now < 0 ||
      typeof skill !== 'string' || !skill.trim() || skill.length > 80) throw Error('Invalid search');
  const term = skill.trim().toLowerCase();
  const result = [];
  const seen = new Set();
  for (const p of profiles) {
    const grant = p?.grant;
    if (!valid(p?.alias) || p.active !== true || grant?.company !== actor.company ||
        grant.consent !== true || grant.revoked !== false || !Number.isSafeInteger(grant.until) ||
        grant.until <= now || !Number.isSafeInteger(grant.from) || grant.from > now ||
        !Array.isArray(p.publicSkills) || !p.publicSkills.some(s => typeof s==='string' && s.toLowerCase()===term)) continue;
    if (seen.has(p.alias)) throw Error('Ambiguous alias');
    seen.add(p.alias);
    result.push({alias:p.alias, matchedSkill:term});
  }
  return result.sort((a,b)=>a.alias<b.alias?-1:1).slice(0,20);
}

// Each instance represents one closed, synthetic review cohort.
export function reviewQueue() {
  const items = new Map(), used = new Set();
  function submit(actor, text, review) {
    requireRole(actor,'candidate');
    if (typeof text !== 'string' || !text.trim() || text.length > 1000) throw Error('Invalid content');
    let details = {};
    if (review !== undefined) {
      const {interaction, stars} = review;
      if (!valid(interaction?.id) || interaction.candidate !== actor.id ||
          interaction.completed !== true || !valid(interaction.company) ||
          used.has(interaction.id) || !Number.isInteger(stars) || stars<1 || stars>5) throw Error('Ineligible review');
      used.add(interaction.id);
      details = {company:interaction.company, stars};
    }
    const id = items.size+1;
    items.set(id,{author:actor.id, state:'pending', body:{id,text:text.trim(),...details}});
    return id;
  }
  function transition(actor,id,action) {
    const item = items.get(id);
    if (!item) throw Error('Unavailable');
    if (action==='withdraw') {
      requireRole(actor,'candidate');
      if (actor.id!==item.author || item.state==='withdrawn') throw Error('Access denied');
      item.state='withdrawn';
    } else if (action==='report') {
      requireRole(actor,'candidate');
      if (item.state!=='published' || actor.id===item.author) throw Error('Unavailable');
      item.state='reported';
      item.reporter=actor.id;
    } else {
      requireRole(actor,'moderator');
      if ([item.author,item.reporter].includes(actor.id) || !['pending','reported'].includes(item.state) ||
          !['approve','reject'].includes(action)) throw Error('Invalid moderation');
      item.state=action==='approve'?'published':'rejected';
    }
    return item.state;
  }
  function feed(actor) {
    requireRole(actor,'candidate');
    return [...items.values()].filter(i=>i.state==='published').map(i=>({...i.body}));
  }
  return {submit,transition,feed};
}
