// Snapshot of existing index.html catalogs; exact matches only, no model calls.
const occupations=[
  [
    "Accounting & finance",
    "គណនេយ្យ និងហិរញ្ញវត្ថុ",
    [
      "Accountant",
      "Bookkeeper",
      "Auditor",
      "Finance Manager",
      "Payroll Officer"
    ]
  ],
  [
    "Administration & office support",
    "រដ្ឋបាល និងការិយាល័យ",
    [
      "Administrator",
      "Office Assistant",
      "Secretary",
      "Data Entry Clerk",
      "Receptionist"
    ]
  ],
  [
    "Agriculture, fishing & forestry",
    "កសិកម្ម នេសាទ និងព្រៃឈើ",
    [
      "Farmer",
      "Farm Worker",
      "Agronomist",
      "Fisher",
      "Forestry Officer"
    ]
  ],
  [
    "Architecture, engineering & design",
    "ស្ថាបត្យកម្ម និងវិស្វកម្ម",
    [
      "Architect",
      "Site Engineer",
      "Civil Engineer",
      "Structural Engineer",
      "Draftsman",
      "Quantity Surveyor"
    ]
  ],
  [
    "Arts, media & creative work",
    "សិល្បៈ និងប្រព័ន្ធផ្សព្វផ្សាយ",
    [
      "Graphic Designer",
      "Photographer",
      "Journalist",
      "Video Editor",
      "Musician"
    ]
  ],
  [
    "Automotive & vehicle repair",
    "យានយន្ត និងការជួសជុល",
    [
      "Mechanic",
      "Motorcycle Technician",
      "Auto Electrician"
    ]
  ],
  [
    "Banking & insurance",
    "ធនាគារ និងធានារ៉ាប់រង",
    [
      "Bank Teller",
      "Loan Officer",
      "Credit Analyst",
      "Insurance Agent"
    ]
  ],
  [
    "Beauty & personal care",
    "សម្រស់ និងការថែទាំខ្លួន",
    [
      "Hairdresser",
      "Barber",
      "Beautician",
      "Nail Technician"
    ]
  ],
  [
    "Cleaning & household services",
    "សម្អាត និងសេវាតាមផ្ទះ",
    [
      "Cleaner",
      "Housekeeper",
      "Nanny",
      "Laundry Attendant"
    ]
  ],
  [
    "Community, NGO & development",
    "សហគមន៍ អង្គការ និងអភិវឌ្ឍន៍",
    [
      "Programme Assistant",
      "Community Organizer",
      "Social Worker"
    ]
  ],
  [
    "Construction & skilled trades",
    "សំណង់ និងជំនាញបច្ចេកទេស",
    [
      "Carpenter",
      "Mason",
      "Welder",
      "Plumber",
      "Electrician",
      "Painter"
    ]
  ],
  [
    "Customer service & call centres",
    "សេវាអតិថិជន",
    [
      "Customer Service Agent",
      "Call Centre Agent",
      "Help Desk Agent"
    ]
  ],
  [
    "Driving, delivery & transport",
    "បើកបរ ដឹកជញ្ជូន និងដឹកទំនិញ",
    [
      "Driver",
      "Delivery Rider",
      "Truck Driver",
      "Bus Driver",
      "Dispatcher"
    ]
  ],
  [
    "Education & training",
    "អប់រំ និងបណ្តុះបណ្តាល",
    [
      "Teacher",
      "Tutor",
      "Trainer",
      "Teaching Assistant"
    ]
  ],
  [
    "Food, beverage & restaurants",
    "អាហារ ភេសជ្ជៈ និងភោជនីយដ្ឋាន",
    [
      "Cook",
      "Chef",
      "Waiter",
      "Waitress",
      "Barista",
      "Baker",
      "Dishwasher"
    ]
  ],
  [
    "Government & public services",
    "រដ្ឋបាល និងសេវាសាធារណៈ",
    [
      "Public Services Clerk",
      "Civil Servant",
      "Policy Officer"
    ]
  ],
  [
    "Healthcare & caregiving",
    "សុខាភិបាល និងថែទាំ",
    [
      "Nurse",
      "Doctor",
      "Pharmacist",
      "Dentist",
      "Midwife",
      "Caregiver"
    ]
  ],
  [
    "Hotels, tourism & travel",
    "សណ្ឋាគារ ទេសចរណ៍ និងការធ្វើដំណើរ",
    [
      "Hotel Receptionist",
      "Tour Guide",
      "Travel Agent",
      "Guest Relations Officer"
    ]
  ],
  [
    "Human resources & recruitment",
    "ធនធានមនុស្ស និងជ្រើសរើសបុគ្គលិក",
    [
      "HR Officer",
      "Recruiter",
      "Training Coordinator"
    ]
  ],
  [
    "IT, software & telecommunications",
    "ព័ត៌មានវិទ្យា សូហ្វវែរ និងទូរគមនាគមន៍",
    [
      "Software Developer",
      "IT Technician",
      "Network Engineer",
      "Data Analyst"
    ]
  ],
  [
    "Legal & compliance",
    "ច្បាប់ និងអនុលោមភាព",
    [
      "Lawyer",
      "Legal Assistant",
      "Compliance Officer"
    ]
  ],
  [
    "Logistics, purchasing & warehousing",
    "ភស្តុភារ លទ្ធកម្ម និងឃ្លាំង",
    [
      "Warehouse Worker",
      "Storekeeper",
      "Procurement Officer",
      "Inventory Clerk"
    ]
  ],
  [
    "Management & business operations",
    "គ្រប់គ្រង និងប្រតិបត្តិការអាជីវកម្ម",
    [
      "Operations Manager",
      "Branch Manager",
      "Project Manager",
      "General Manager"
    ]
  ],
  [
    "Manufacturing, garments & production",
    "រោងចក្រ កាត់ដេរ និងផលិតកម្ម",
    [
      "Factory Worker",
      "Sewing Machine Operator",
      "Production Supervisor",
      "Quality Inspector"
    ]
  ],
  [
    "Marketing, sales & communications",
    "ទីផ្សារ លក់ និងទំនាក់ទំនង",
    [
      "Sales Representative",
      "Marketing Officer",
      "Digital Marketer",
      "Account Manager"
    ]
  ],
  [
    "Mining, energy & utilities",
    "រ៉ែ ថាមពល និងសេវាទឹកភ្លើង",
    [
      "Mining Technician",
      "Plant Operator",
      "Water Technician"
    ]
  ],
  [
    "Real estate & property",
    "អចលនទ្រព្យ និងការគ្រប់គ្រងអគារ",
    [
      "Property Agent",
      "Leasing Officer",
      "Property Manager"
    ]
  ],
  [
    "Retail & merchandising",
    "លក់រាយ និងរៀបចំទំនិញ",
    [
      "Cashier",
      "Shop Assistant",
      "Merchandiser",
      "Store Manager"
    ]
  ],
  [
    "Science, research & environment",
    "វិទ្យាសាស្ត្រ ស្រាវជ្រាវ និងបរិស្ថាន",
    [
      "Research Assistant",
      "Laboratory Technician",
      "Environmental Officer"
    ]
  ],
  [
    "Security, safety & emergency services",
    "សន្តិសុខ សុវត្ថិភាព និងសង្គ្រោះបន្ទាន់",
    [
      "Security Guard",
      "Safety Officer",
      "Firefighter"
    ]
  ],
  [
    "Sports, fitness & events",
    "កីឡា ហាត់ប្រាណ និងព្រឹត្តិការណ៍",
    [
      "Fitness Trainer",
      "Coach",
      "Event Coordinator"
    ]
  ],
  [
    "Translation & language services",
    "បកប្រែ និងសេវាភាសា",
    [
      "Translator",
      "Interpreter",
      "Language Editor"
    ]
  ],
  [
    "General labour & maintenance",
    "កម្មករទូទៅ និងថែទាំ",
    [
      "General Labourer",
      "Maintenance Worker",
      "Gardener",
      "Handyman"
    ]
  ],
  [
    "Other occupations",
    "មុខរបរផ្សេងៗ",
    []
  ]
];
const industries=[
  [
    "Agriculture, forestry & fishing",
    "កសិកម្ម រុក្ខាប្រមាញ់ និងនេសាទ"
  ],
  [
    "Mining & quarrying",
    "ការរុករករ៉ែ និងការយកថ្ម"
  ],
  [
    "Manufacturing",
    "កម្មន្តសាល"
  ],
  [
    "Electricity, gas & cooling",
    "អគ្គិសនី ឧស្ម័ន និងការផ្គត់ផ្គង់ខ្យល់ត្រជាក់"
  ],
  [
    "Water, waste & sanitation",
    "ទឹកស្អាត សំណល់ និងអនាម័យ"
  ],
  [
    "Construction",
    "សំណង់"
  ],
  [
    "Wholesale, retail & vehicle repair",
    "ពាណិជ្ជកម្មដុំ រាយ និងជួសជុលយានយន្ត"
  ],
  [
    "Transport, logistics & storage",
    "ដឹកជញ្ជូន ភស្តុភារ និងឃ្លាំង"
  ],
  [
    "Accommodation & food services",
    "ស្នាក់នៅ និងសេវាម្ហូបអាហារ"
  ],
  [
    "Information, media & telecommunications",
    "ព័ត៌មាន ប្រព័ន្ធផ្សព្វផ្សាយ និងទូរគមនាគមន៍"
  ],
  [
    "Finance & insurance",
    "ហិរញ្ញវត្ថុ និងធានារ៉ាប់រង"
  ],
  [
    "Real estate",
    "អចលនទ្រព្យ"
  ],
  [
    "Professional, scientific & technical services",
    "សេវាវិជ្ជាជីវៈ វិទ្យាសាស្ត្រ និងបច្ចេកទេស"
  ],
  [
    "Administrative & support services",
    "សេវារដ្ឋបាល និងសេវាគាំទ្រ"
  ],
  [
    "Public administration, defence & social security",
    "រដ្ឋបាលសាធារណៈ ការពារជាតិ និងសន្តិសុខសង្គម"
  ],
  [
    "Education",
    "អប់រំ"
  ],
  [
    "Healthcare & social work",
    "សុខាភិបាល និងការងារសង្គម"
  ],
  [
    "Arts, entertainment & recreation",
    "សិល្បៈ កម្សាន្ត និងកីឡា"
  ],
  [
    "Other services & membership organizations",
    "សេវាផ្សេងៗ និងអង្គការសមាជិកភាព"
  ],
  [
    "Household employment & own-use production",
    "ការងារតាមគ្រួសារ និងផលិតកម្មសម្រាប់ប្រើប្រាស់ផ្ទាល់"
  ],
  [
    "International organizations & diplomatic missions",
    "អង្គការអន្តរជាតិ និងបេសកកម្មការទូត"
  ]
];

const types=[['Part-time',['part-time','part time','兼职','ការងារក្រៅម៉ោង']],['Full-time',['full-time','full time','全职','ការងារពេញម៉ោង']],['Internship',['internship','intern','实习','ហាត់ការ']],['Freelance',['freelance','自由职业']],['Contract',['contract','合同','កិច្ចសន្យា']],['Temporary',['temporary','临时工作','ការងារបណ្តោះអាសន្ន']]];
export const occupationCatalog=Object.freeze(occupations.map(r=>r[0]));
export const industryCatalog=Object.freeze(industries.map(r=>r[0]));
export const employmentCatalog=Object.freeze(types.map(r=>r[0]));
const norm=v=>typeof v==='string'&&v.length<=400&&!/[\u0000-\u001f\u007f-\u009f]/u.test(v)?v.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' '):'';
const index=rows=>{
 const map=new Map();
 for(const [name,aliases] of rows)for(const a of aliases){const k=norm(a);if(!k)continue;if(!map.has(k))map.set(k,new Set());map.get(k).add(name);}
 return map;
};
const categoryIndex=index(occupations.map(([en,km])=>[en,[en,km]]));
const titleIndex=index(occupations.map(([en,,titles])=>[en,titles]));
const industryIndex=index(industries.map(([en,km])=>[en,[en,km]]));
const employmentIndex=index(types);
function match(map,value){const key=norm(value);if(!key)return {value:null,status:value===undefined||value===null||value===''?'missing':'unclassified'};const candidates=map.get(key);return candidates?.size===1?{value:[...candidates][0],status:'matched'}:{value:null,status:candidates?'ambiguous':'unclassified'};}
export function classifyVacancyFields(input={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid vacancy');
 const explicit=match(categoryIndex,input.category),title=match(titleIndex,input.title);
 let category=explicit;
 if(explicit.status==='missing')category={...title,basis:title.value?'exact-title':null};
 else if(explicit.value&&title.value&&explicit.value!==title.value)category={value:null,status:'conflict',basis:null};
 else category={...explicit,basis:explicit.value?'explicit-label':null};
 return {category,industry:match(industryIndex,input.industry),employment:match(employmentIndex,input.employmentType),scope:'deterministic-catalog-classification'};
}
const count=v=>{if(typeof v==='string'&&/^\d+$/.test(v))v=Number(v);if(!Number.isSafeInteger(v)||v<1)throw Error('Invalid count');return v;};
export function summarizeTitleCoverage(groups){
 if(!Array.isArray(groups)||groups.length>10000)throw Error('Incomplete occupation groups');
 const categories=Object.fromEntries(occupationCatalog.map(v=>[v,0]));let total=0,unclassified=0;const seen=new Set();
 for(const row of groups){if(typeof row?.title!=='string'||seen.has(row.title))throw Error('Invalid occupation group');seen.add(row.title);const n=count(row.total);total+=n;if(!Number.isSafeInteger(total))throw Error('Invalid total');const c=classifyVacancyFields({title:row.title}).category;if(c.value)categories[c.value]+=n;else unclassified+=n;}
 return {categories,total,unclassified,classified:total-unclassified,categoriesWithRecords:Object.values(categories).filter(n=>n>0).length,categoryCatalogSize:occupationCatalog.length,industryCatalogSize:industryCatalog.length,employmentCatalogSize:employmentCatalog.length,industryCoverageAvailable:false,employmentCoverageAvailable:false,scope:'private-import-title-labels',publicationEnabled:false};
}
