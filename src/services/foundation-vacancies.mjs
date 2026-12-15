/** PkaaJobs Foundation vacancy adapter. Browser-safe; never embed service-role credentials. */
const DRAFT_FIELDS = new Set(["title","description","employment_type","location","salary_min","salary_max","currency","expires_at","job_category","industry","discipline","career_level","experience","work_mode","qualification","skills"]);
function requireValue(value,name){if(typeof value!=="string"||!value.trim())throw new TypeError(name+" is required");return value.trim();}
export function validateVacancyDraft(input){if(!input||typeof input!=="object"||Array.isArray(input))throw new TypeError("Vacancy draft must be an object");return{title:requireValue(input.title,"title"),description:requireValue(input.description,"description"),company_id:requireValue(input.company_id,"company_id")};}
/** Translate the existing employer form's field names into the Foundation jobs schema.
 * Personal contact details and browser-only fields are deliberately not persisted here.
 * companyId must come from an authenticated, owner-authorized company selection.
 */
export function mapEmployerFormToFoundationDraft(form,companyId){
 if(!form||typeof form!=="object"||Array.isArray(form))throw new TypeError("Employer form values must be an object");
 const base=requireValue(form.jobBase,"location");
 const district=typeof form.postDistrict==="string"?form.postDistrict.trim():"";
 const skills=typeof form.preferred==="string"?form.preferred.split(",").map(v=>v.trim()).filter(Boolean):[];
 const value=(key)=>typeof form[key]==="string"?form[key].trim():"";
 const mapped={company_id:companyId,title:value("newJobTitle"),description:value("newJobDescription"),employment_type:value("newJobType")||null,location:district?district+", "+base:base,job_category:value("postingGroup")||null,industry:value("postIndustry")||null,discipline:value("newJobCategory")||null,career_level:value("newJobLevel")||null,experience:value("newJobExperience")||null,work_mode:value("newJobMode")||null,qualification:value("newJobQualification")||null,skills};
 return {...mapped,...validateVacancyDraft(mapped)};
}
export function pickDraftFields(input){if(!input||typeof input!=="object"||Array.isArray(input))throw new TypeError("Vacancy changes must be an object");const result={};for(const [key,value] of Object.entries(input))if(DRAFT_FIELDS.has(key))result[key]=value;if(!Object.keys(result).length)throw new TypeError("No editable vacancy fields supplied");return result;}
async function requireSignedInUser(client){if(!client?.auth?.getUser)throw new TypeError("A configured Supabase client is required");const{data,error}=await client.auth.getUser();if(error)throw error;if(!data?.user?.id)throw new Error("Sign-in is required");return data.user;}
/** List only companies owned by the authenticated employer. The companies RLS policy is authoritative. */
export async function listEmployerCompanies(client){
 const user=await requireSignedInUser(client);
 const{data:role,error:roleError}=await client.from("user_roles").select("id").eq("user_id",user.id).eq("role","employer").limit(1).maybeSingle();
 if(roleError)throw roleError;
 if(!role)throw new Error("Employer role is required");
 const{data,error}=await client.from("companies").select("id,name,verification_status").eq("owner_id",user.id).order("name",{ascending:true});
 if(error)throw error;
 return data??[];
}
/** Create a private draft. Foundation RLS enforces company ownership and authorization. */
export async function createEmployerDraft(client,input){const user=await requireSignedInUser(client);const validated=validateVacancyDraft(input);const payload={...pickDraftFields(input),...validated,created_by:user.id,status:"draft"};const{data,error}=await client.from("jobs").insert(payload).select("*").single();if(error)throw error;return data;}
/** Update only a still-private draft owned by the signed-in employer. */
export async function updateEmployerDraft(client,jobId,changes){const user=await requireSignedInUser(client);const id=requireValue(jobId,"jobId");const patch=pickDraftFields(changes);const{data,error}=await client.from("jobs").update(patch).eq("id",id).eq("created_by",user.id).eq("status","draft").select("*").maybeSingle();if(error)throw error;if(!data)throw new Error("Draft not found or no longer editable");return data;}
/** List only the current employer's private drafts; RLS remains authoritative. */
export async function listEmployerDrafts(client){const user=await requireSignedInUser(client);const{data,error}=await client.from("jobs").select("*").eq("created_by",user.id).eq("status","draft").order("updated_at",{ascending:false});if(error)throw error;return data??[];}
/** Public discovery is limited to approved jobs at verified companies; RLS is also authoritative. */
export async function listPublicVacancies(client){const{data,error}=await client.from("jobs").select("*, companies!inner(name, verification_status)").eq("status","approved").eq("companies.verification_status","verified").order("published_at",{ascending:false});if(error)throw error;return data??[];}
