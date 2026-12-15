import test from "node:test";
import assert from "node:assert/strict";
import {validateVacancyDraft,pickDraftFields,mapEmployerFormToFoundationDraft,createEmployerDraft} from "../src/services/foundation-vacancies.mjs";
test("validates and trims required fields",()=>assert.deepEqual(validateVacancyDraft({title:" Analyst ",description:" Role ",company_id:" c1 "}),{title:"Analyst",description:"Role",company_id:"c1"}));
test("rejects missing description",()=>assert.throws(()=>validateVacancyDraft({title:"Analyst",company_id:"c1"}),/description is required/));
test("field allowlist blocks client-supplied workflow and ownership fields",()=>assert.deepEqual(pickDraftFields({title:"Analyst",status:"approved",created_by:"attacker",is_sponsored:true}),{title:"Analyst"}));
test("draft creation requires authenticated user",async()=>{const client={auth:{getUser:async()=>({data:{user:null},error:null})}};await assert.rejects(createEmployerDraft(client,{title:"Analyst",description:"Role",company_id:"c1"}),/Sign-in is required/)});

test("maps existing employer form fields to Foundation schema without personal or workflow fields",()=>{
 const mapped=mapEmployerFormToFoundationDraft({
  newJobTitle:" Site Engineer ",newJobDescription:" Build safely ",jobBase:"Phnom Penh",
  postDistrict:"Sen Sok",newJobType:"Full-time",postingGroup:"Engineering",
  postIndustry:"Construction",newJobCategory:"Civil Engineering",newJobLevel:"Junior",
  newJobExperience:"1 - 2 Years",newJobMode:"On-site",newJobQualification:"Bachelor's Degree",
  preferred:"AutoCAD, Site supervision",employerEmail:"private@example.test",status:"approved"
 },"company-1");
 assert.deepEqual(mapped,{
  title:"Site Engineer",description:"Build safely",company_id:"company-1",
  employment_type:"Full-time",location:"Sen Sok, Phnom Penh",job_category:"Engineering",
  industry:"Construction",discipline:"Civil Engineering",career_level:"Junior",
  experience:"1 - 2 Years",work_mode:"On-site",qualification:"Bachelor's Degree",
  skills:["AutoCAD","Site supervision"]
 });
 assert.equal("employerEmail" in mapped,false);
 assert.equal("status" in mapped,false);
});
test("form mapping rejects a missing company identity",()=>assert.throws(()=>mapEmployerFormToFoundationDraft({newJobTitle:"Analyst",newJobDescription:"Role",jobBase:"Phnom Penh"}," "),/company_id is required/));
