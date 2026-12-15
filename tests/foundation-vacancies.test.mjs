import test from "node:test";
import assert from "node:assert/strict";
import {validateVacancyDraft,pickDraftFields,createEmployerDraft} from "../src/services/foundation-vacancies.mjs";
test("validates and trims required fields",()=>assert.deepEqual(validateVacancyDraft({title:" Analyst ",description:" Role ",company_id:" c1 "}),{title:"Analyst",description:"Role",company_id:"c1"}));
test("rejects missing description",()=>assert.throws(()=>validateVacancyDraft({title:"Analyst",company_id:"c1"}),/description is required/));
test("field allowlist blocks client-supplied workflow and ownership fields",()=>assert.deepEqual(pickDraftFields({title:"Analyst",status:"approved",created_by:"attacker",is_sponsored:true}),{title:"Analyst"}));
test("draft creation requires authenticated user",async()=>{const client={auth:{getUser:async()=>({data:{user:null},error:null})}};await assert.rejects(createEmployerDraft(client,{title:"Analyst",description:"Role",company_id:"c1"}),/Sign-in is required/)});
