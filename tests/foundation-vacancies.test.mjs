import test from "node:test";
import assert from "node:assert/strict";
import {validateVacancyDraft,pickDraftFields,mapEmployerFormToFoundationDraft,createEmployerDraft,listEmployerCompanies} from "../src/services/foundation-vacancies.mjs";
test("validates and trims required fields",()=>assert.deepEqual(validateVacancyDraft({title:" Analyst ",description:" Role ",company_id:" c1 "}),{title:"Analyst",description:"Role",company_id:"c1"}));
test("rejects missing description",()=>assert.throws(()=>validateVacancyDraft({title:"Analyst",company_id:"c1"}),/description is required/));
test("field allowlist blocks client-supplied workflow and ownership fields",()=>assert.deepEqual(pickDraftFields({title:"Analyst",status:"approved",created_by:"attacker",is_sponsored:true}),{title:"Analyst"}));
test("draft creation requires authenticated user",async()=>{const client={auth:{getUser:async()=>({data:{user:null},error:null})}};await assert.rejects(createEmployerDraft(client,{title:"Analyst",description:"Role",company_id:"c1"}),/Sign-in is required/);});
test("maps existing employer form fields to Foundation schema without personal or workflow fields",()=>{
 const mapped=mapEmployerFormToFoundationDraft({newJobTitle:" Site Engineer ",newJobDescription:" Build safely ",jobBase:"Phnom Penh",postDistrict:"Sen Sok",newJobType:"Full-time",postingGroup:"Engineering",postIndustry:"Construction",newJobCategory:"Civil Engineering",newJobLevel:"Junior",newJobExperience:"1 - 2 Years",newJobMode:"On-site",newJobQualification:"Bachelor's Degree",preferred:"AutoCAD, Site supervision",employerEmail:"private@example.test",status:"approved"},"company-1");
 assert.deepEqual(mapped,{title:"Site Engineer",description:"Build safely",company_id:"company-1",employment_type:"Full-time",location:"Sen Sok, Phnom Penh",job_category:"Engineering",industry:"Construction",discipline:"Civil Engineering",career_level:"Junior",experience:"1 - 2 Years",work_mode:"On-site",qualification:"Bachelor's Degree",skills:["AutoCAD","Site supervision"]});
 assert.equal("employerEmail" in mapped,false);assert.equal("status" in mapped,false);
});
test("form mapping rejects a missing company identity",()=>assert.throws(()=>mapEmployerFormToFoundationDraft({newJobTitle:"Analyst",newJobDescription:"Role",jobBase:"Phnom Penh"}," "),/company_id is required/));
function makeCompanyClient({user={id:"user-1"},role={id:"role-1"},companies=[{id:"company-1",name:"Acme",verification_status:"unverified"}],roleError=null,companyError=null}={}){
 const calls=[];
 const client={auth:{getUser:async()=>({data:{user},error:null})},from(table){calls.push({table});const q={select(){return q;},eq(){return q;},limit(){return q;},maybeSingle:async()=>({data:role,error:roleError}),order:async()=>({data:companies,error:companyError})};return q;}};
 return{client,calls};
}
test("lists only authenticated employer's owned companies through owner filter",async()=>{
 const{client,calls}=makeCompanyClient();const rows=await listEmployerCompanies(client);
 assert.deepEqual(rows,[{id:"company-1",name:"Acme",verification_status:"unverified"}]);
 assert.deepEqual(calls.map(x=>x.table),["user_roles","companies"]);
});
test("company lookup rejects accounts without employer role",async()=>{
 const{client}=makeCompanyClient({role:null});await assert.rejects(listEmployerCompanies(client),/Employer role is required/);
});
test("company lookup rejects missing authenticated session",async()=>{
 const{client}=makeCompanyClient({user:null});await assert.rejects(listEmployerCompanies(client),/Sign-in is required/);
});
test("company lookup propagates role and RLS query errors",async()=>{
 const{client:roleClient}=makeCompanyClient({roleError:new Error("role read denied")});await assert.rejects(listEmployerCompanies(roleClient),/role read denied/);
 const{client:companyClient}=makeCompanyClient({companyError:new Error("company read denied")});await assert.rejects(listEmployerCompanies(companyClient),/company read denied/);
});
