/* ================= UTILITIES ================= */
const $=s=>document.querySelector(s);
function rngF(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function ymd(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function pd(s){const[a,b,c]=s.split('-').map(Number);return new Date(a,b-1,c)}
function addD(d,n){const x=new Date(d);x.setDate(x.getDate()+n);return x}
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const DOWF=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const fd=d=>{if(typeof d==='string')d=pd(d);return String(d.getDate()).padStart(2,'0')+' '+MON[d.getMonth()]};
const fdy=d=>{if(typeof d==='string')d=pd(d);return fd(d)+' '+d.getFullYear()};
function t12fromHM(h,mn){const ap=h<12?'AM':'PM';let h12=h%12;if(h12===0)h12=12;return h12+':'+String(mn).padStart(2,'0')+' '+ap}
function m2t(m){if(m==null)return '—';m=Math.floor(m);if(m>=1440)return m2t(m-1440)+'⁺¹';return t12fromHM(Math.floor(m/60)%24,m%60)}
function t12(ts){const d=new Date(ts);return t12fromHM(d.getHours(),d.getMinutes())}
function t2m(t){const[h,m]=t.split(':').map(Number);return h*60+m}
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const r1=n=>Math.round(n*10)/10;
const hm=h=>{const m=Math.round(h*60);return Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m'};
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(t._x);t._x=setTimeout(()=>t.classList.remove('show'),2800);apPositionToast()}
function openM(h){$('#mc').innerHTML=h;$('#modal').classList.remove('hidden');apPositionModal();apPostHeight()}
function closeM(){if(typeof stopCam==='function')stopCam();if(typeof fregStop==='function')fregStop();$('#modal').classList.add('hidden');$('#mc').classList.remove('mfv')}
function toggleSb(o){$('#sb').classList.toggle('open',o);$('#ov').classList.toggle('show',o)}
function words(n){n=Math.round(n);const a=['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'],b=['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
 const two=x=>x<20?a[x]:b[Math.floor(x/10)]+(x%10?' '+a[x%10]:'');const three=x=>(x>=100?a[Math.floor(x/100)]+' Hundred'+(x%100?' ':''):'')+(x%100?two(x%100):'');
 let s='';const cr=Math.floor(n/1e7);n%=1e7;const l=Math.floor(n/1e5);n%=1e5;const t=Math.floor(n/1000);n%=1000;
 if(cr)s+=two(cr)+' Crore ';if(l)s+=two(l)+' Lakh ';if(t)s+=two(t)+' Thousand ';if(n)s+=three(n);return 'Rupees '+(s.trim()||'Zero')+' Only'}
function dl(name,rows){const csv=rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download=name;document.body.appendChild(a);a.click();a.remove();toast('Downloaded '+name)}

/* ================= MASTER DATA ================= */
const REALNOW=new Date();const TODAY=(()=>{const d=new Date(REALNOW.getFullYear(),REALNOW.getMonth(),REALNOW.getDate());return d>=new Date(2026,9,25)?d:new Date(2026,11,2)})();
const APP='ess';let ME=(()=>{try{return localStorage.getItem('attendx_me')||'ALC1042'}catch(_){return 'ALC1042'}})();const MGR='ALC1001';
// ESS LIVE POLISH item 4 (2026-12, Owner decision #2) - photoEnabled: a
// real feature flag (AP_ESS_PROFILE_PHOTO_ENABLED, bridged server-side,
// off by default like this raw literal's own value) gating the WHOLE
// profile-photo feature - the localStorage stand-in below AND the real
// storage - out of the live build until the Owner explicitly turns it on.
// Read only by avatarInnerHTML()/essMore()/the header avatar's own
// onclick+title below - never by any face-verification code.
let POLICY={faceTh:0.5,faceLive:'ai',demoMode:true,debugPunch:false,localTest:false,spoofMode:'shadow',plAnnual:15,mpLop:1,pfCeiling:15000,pfRate:12,esicLimit:21000,esicEE:0.75,esicER:3.25,cutoff:24,geoRadius:150,wfhCap:4,hrWa:'919830000001',otMult:0,gpsMaxAccuracyM:100,realData:false,attendanceStartDate:null,payrollReady:true,photoEnabled:false};
/* pay cycles 25th → 24th, generated up to the cycle that contains today (rolls over automatically on the 25th) */
const CYCLES=(()=>{const M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];const fixed={'2026-09':3,'2026-10':4,'2026-11':1,'2026-12':2};const out=[];let n=5;
 const last=TODAY>new Date(2026,10,25)?TODAY:new Date(2026,10,25);for(let c=new Date(2026,7,25);c<=last;c=new Date(c.getFullYear(),c.getMonth()+1,25)){const e=new Date(c.getFullYear(),c.getMonth()+1,24);const key=e.getFullYear()+'-'+String(e.getMonth()+1).padStart(2,'0');
  out.push({key,label:`${M[e.getMonth()]} ${e.getFullYear()} cycle (25 ${M[c.getMonth()]} – 24 ${M[e.getMonth()]})`,start:c,end:e,i:fixed[key]||n++})}return out})();
let HOLT={'2026-01-26':'National','2026-08-15':'National','2026-10-02':'National','2026-05-01':'National','2026-01-23':'National'};let HOL={'2026-01-23':"Netaji's Birthday",'2026-01-26':'Republic Day','2026-03-04':'Doljatra','2026-04-15':"Bengali New Year's Day",'2026-05-01':'May Day','2026-08-15':'Independence Day','2026-10-02':'Gandhi Jayanti','2026-10-10':'Mahalaya','2026-10-17':'Durga Puja – Shashthi','2026-10-18':'Saptami','2026-10-19':'Ashtami','2026-10-20':'Navami','2026-10-21':'Dashami','2026-10-25':'Lakshmi Puja','2026-11-08':'Diwali','2026-11-11':'Bhai Dooj','2026-12-25':'Christmas Day'};
const EMPS=[
 {id:'ALC1042',name:'Arindam Saha',desig:'Sr. Executive – Accounts',dept:'Finance',site:'The Curve',ou:'HO_ADLLP',co:'Alcove Developers',gross:42000,mgr:MGR,seed:11,late:.30,ot:false,tds:850,doj:'2022-04-11',dob:'1993-07-14',uan:'1012••••4521',bank:'HDFC Bank ••4410'},
 {id:'ALC1057',name:'Priyanka Das',desig:'Executive – CRM',dept:'Sales & CRM',site:'Triveni Mall (Plot A)',ou:'SITE_TRIVENI',co:'Alcove Developers',gross:28500,mgr:MGR,seed:23,late:.18,ot:false,tds:0,doj:'2023-01-09',dob:'1996-03-02'},
 {id:'ALC1063',name:'Rohit Mondal',desig:'Site Supervisor',dept:'Projects',site:'Sangam B (Plot B)',ou:'SITE_SANGAM',co:'Alcove Construction',gross:19800,mgr:MGR,seed:37,late:.34,ot:true,tds:0,doj:'2021-06-21',dob:'1990-11-30'},
 {id:'ALC1071',name:'Sneha Chatterjee',desig:'Jr. Architect',dept:'Design',site:'Duets (Ballygunge)',ou:'SITE_DUETS',co:'AMBA Highrise',gross:36000,mgr:MGR,seed:41,late:.12,ot:false,tds:300,doj:'2024-08-01',dob:'1998-05-19'},
 {id:'ALC1078',name:'Abhijit Paul',desig:'Store Keeper',dept:'Projects',site:'SRM (Serampore)',ou:'SITE_SRM',co:'Alcove Construction',gross:17500,mgr:MGR,seed:53,late:.22,ot:true,tds:0,doj:'2020-02-17',dob:'1988-09-08'},
 {id:'ALC1084',name:'Moumita Roy',desig:'Executive – HR Ops',dept:'HR',site:'The Curve',ou:'HO_ADLLP',co:'Alcove Developers',gross:31000,mgr:MGR,seed:61,late:.10,ot:false,tds:0,doj:'2023-05-15',dob:'1995-12-02'},
 {id:'ALC1090',name:'Sourav Banerjee',desig:'Safety Officer',dept:'Projects',site:'Triveni Mall (Plot A)',ou:'SITE_TRIVENI',co:'Alcove Construction',gross:26500,mgr:MGR,seed:67,late:.20,ot:true,tds:0,doj:'2022-10-03',dob:'1991-01-25'},
 {id:'ALC1096',name:'Ananya Sen',desig:'Sales Manager',dept:'Sales & CRM',site:'Sangam B (Plot B)',ou:'SITE_SANGAM',co:'Alcove Developers',gross:58000,mgr:MGR,seed:71,late:.15,ot:false,tds:2400,doj:'2019-07-29',dob:'1987-04-11'},
 {id:'ALC1102',name:'Debasish Kar',desig:'Electrician',dept:'Projects',site:'AN-Site',ou:'SITE_AN',co:'AN Industries',gross:15800,mgr:MGR,seed:79,late:.30,ot:true,tds:0,doj:'2024-02-12',dob:'1994-08-22'},
 {id:'ALC1108',name:'Tanmoy Halder',desig:'Site Engineer',dept:'Projects',site:'Origyn (ARPL)',ou:'SITE_ORIGYN',co:'Alcove Realty',gross:34000,mgr:MGR,seed:83,late:.25,ot:false,tds:200,doj:'2021-12-02',dob:'1992-06-06'},
 {id:'ALC1113',name:'Rakesh Shaw',desig:'Helper',dept:'Projects',site:'Duets (Ballygunge)',ou:'SITE_DUETS',co:'Alcove Construction',gross:14200,mgr:MGR,seed:89,late:.33,ot:true,tds:0,doj:'2025-03-03',dob:'1999-10-15'},
 {id:'ALC1001',name:'Rajarshi Basu',desig:'Manager – Finance & Projects',dept:'Finance',site:'The Curve',ou:'HO_ADLLP',co:'Alcove Developers',gross:96000,mgr:'ALC0002',seed:97,late:.08,ot:false,tds:9800,doj:'2018-01-08',dob:'1982-02-27'}];
const UPPER={ALC0002:{name:'HR Head',desig:'Head – Human Resources'},ALC0001:{name:'Managing Director',desig:'MD'}};
const emp=id=>EMPS.find(e=>e.id===id);
if(!emp(ME))ME='ALC1042';
/* ---------- ORG CONTROL (set from WI · Attendance & Payroll) ---------- */
let DEPTS=[{name:'Finance',hod:'ALC1001',mgr:true},{name:'Projects',hod:'ALC1001',mgr:true},{name:'Design',hod:'ALC1001',mgr:true},{name:'Sales & CRM',hod:'ALC1096',mgr:true},{name:'HR',hod:'',mgr:false}];
const hasMgr=id=>DEPTS.some(d=>d.hod===id&&d.mgr);
const myDepts=(id=ME)=>DEPTS.filter(d=>d.hod===id&&d.mgr).map(d=>d.name);
function myTeam(id=ME){const ds=myDepts(id);return EMPS.filter(e=>e.id!==id&&ds.includes(e.dept))}
const inTeam=eid=>myTeam().some(e=>e.id===eid);
function l1Of(id){const d=DEPTS.find(x=>x.name===emp(id).dept&&x.mgr&&x.hod&&x.hod!==id);return d?emp(d.hod):null}
const l1Name=(id=ME)=>{const m=l1Of(id);return m?m.name:'HR'};
let LADJ=[{id:1,emp:'ALC1113',type:'BL',days:4,remark:'Bereavement – father (event 04 Nov 2026)',by:'HR Admin',on:'2026-11-06'},{id:2,emp:'ALC1108',type:'ML',days:4,remark:'Own marriage on 13 Dec 2026 – one-time credit',by:'HR Admin',on:'2026-11-25'}];
let HRUSERS=[{email:'owner@yourcompany.example',name:'Subhodeep',role:'Owner',active:true},{email:'moumita.roy@alcoverealty.in',name:'Moumita Roy',role:'Full access',active:true},{email:'payroll@alcoverealty.in',name:'Payroll Executive',role:'Payroll only',active:true},{email:'hr.desk@alcoverealty.in',name:'HR Desk Executive',role:'Approvals only',active:true},{email:'auditor@alcoverealty.in',name:'Internal Auditor',role:'View only',active:false}];
const PERMS={'Owner':'Everything incl. Section Access','Full access':'Everything except Section Access','Approvals only':'Leave, WFH & Outdoor approvals + reports','Payroll only':'Payroll run + reports','View only':'Dashboards, reports & audit (read-only)'};
const PERM_VIEWS={'Approvals only':['hrdash','hrleave','hrwfh','access','reports','org'],'Payroll only':['hrdash','payroll','reports','org'],'View only':['hrdash','reports','org','blueprint','holidays']};
const hrUser=()=>HRUSERS.find(u=>u.email===S.hrEmail);
function canSee(id){const u=hrUser();if(!u||!u.active)return false;if(u.role==='Owner')return true;if(u.role==='Full access')return id!=='sectionaccess';return (PERM_VIEWS[u.role]||[]).includes(id)}
const ini=n=>n.split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase();
const LT={WFH:{name:'Work From Home',cat:'W',ent:'Cap per month',acc:'—',cf:'—',enc:'—',notice:'1 day',doc:'Work plan / deliverables',half:true,paid:true,color:'#0e7c66',rule:'Live-photo punch still mandatory'},
 PL:{name:'Privilege Leave',cat:'N',ent:'15 / year (set in Policy)',acc:'Leave year April – March',cf:'As per PL policy',enc:'As per PL policy',notice:'Apply within the cycle',doc:'—',half:true,paid:true,color:'var(--gold)',rule:'Full / half day · HOD approval'},
 CO:{name:'Comp Off',cat:'N',ent:'Auto-credited only',acc:'OT after shift end · Sunday / WO / holiday worked',cf:'No carry-forward',enc:'No',notice:'Apply within the cycle',doc:'Worked-date reference (auto)',half:true,paid:true,color:'var(--pur)',rule:'HO & Sales: lapses at month-end · Site: valid 30 days · no negative balance'},
 ML:{name:'Marriage Leave',cat:'S',ent:'4 days · once in tenure',acc:'HR assigns on request (own marriage)',cf:'—',enc:'No',notice:'Apply within the cycle',doc:'Invitation card',half:false,paid:true,color:'var(--info)',rule:'One-time credit by HR'},
 BL:{name:'Bereavement Leave',cat:'S',ent:'4 days per event',acc:'HR assigns per qualifying event',cf:'Not tied to Apr–Mar',enc:'No',notice:'Apply within the cycle',doc:'Parent, parent-in-law, spouse or child',half:false,paid:true,color:'var(--teal)',rule:'Separate from PL · credit per event'}};
const LTYPES=['PL','CO','ML','BL'];
const PRIOR={ALC1042:{PL:3}};
let LID=30;
const tr=(s,by,t)=>({s,by,t});
let LEAVES=[
 {id:1,emp:'ALC1042',type:'PL',ses:'full',from:'2026-11-03',to:'2026-11-03',days:1,reason:'Personal work – bank',status:'Approved',applied:'2026-10-30',trail:[tr('Applied','Arindam Saha','30 Oct'),tr('Approved','Rajarshi Basu','30 Oct')]},
 {id:2,emp:'ALC1042',type:'PL',ses:'full',from:'2026-11-13',to:'2026-11-14',days:2,reason:'Viral fever',status:'Approved',applied:'2026-11-13',trail:[tr('Applied','Arindam Saha','13 Nov'),tr('Approved','Rajarshi Basu','13 Nov')]},
 {id:3,emp:'ALC1042',type:'PL',ses:'full',from:'2026-12-21',to:'2026-12-24',days:4,reason:'Family trip – Darjeeling',status:'Pending',applied:'2026-12-01',trail:[tr('Applied','Arindam Saha','01 Dec')]},
 {id:4,emp:'ALC1057',type:'PL',ses:'h2',from:'2026-12-04',to:'2026-12-04',days:0.5,reason:'Sister\'s engagement',status:'Pending',applied:'2026-12-02',trail:[tr('Applied','Priyanka Das','02 Dec')]},
 {id:5,emp:'ALC1063',type:'PL',ses:'full',from:'2026-11-02',to:'2026-11-03',days:2,reason:'Back pain',status:'Approved',applied:'2026-11-02',trail:[tr('Applied','Rohit Mondal','02 Nov'),tr('Approved','Rajarshi Basu','02 Nov')]},
 {id:6,emp:'ALC1071',type:'PL',ses:'full',from:'2026-11-07',to:'2026-11-09',days:2,reason:'Personal work',status:'Approved',applied:'2026-11-04',trail:[tr('Applied','Sneha Chatterjee','04 Nov'),tr('Approved','Rajarshi Basu','05 Nov')]},
 {id:7,emp:'ALC1096',type:'PL',ses:'full',from:'2026-11-23',to:'2026-11-24',days:2,reason:'Travel',status:'Approved',applied:'2026-11-10',trail:[tr('Applied','Ananya Sen','10 Nov'),tr('Approved','Rajarshi Basu','10 Nov')]},
 {id:8,emp:'ALC1084',type:'PL',ses:'full',from:'2026-11-17',to:'2026-11-17',days:1,reason:'Personal',status:'Approved',applied:'2026-11-16',trail:[tr('Applied','Moumita Roy','16 Nov'),tr('Approved','Rajarshi Basu','16 Nov')]},
 {id:9,emp:'ALC1090',type:'PL',ses:'full',from:'2026-12-02',to:'2026-12-02',days:1,reason:'Fever',status:'Approved',applied:'2026-12-02',trail:[tr('Applied','Sourav Banerjee','02 Dec'),tr('Approved','Rajarshi Basu','02 Dec')]},
 {id:10,emp:'ALC1108',type:'ML',ses:'full',from:'2026-12-14',to:'2026-12-17',days:4,reason:'Own marriage',status:'Pending',applied:'2026-11-26',trail:[tr('Applied','Tanmoy Halder','26 Nov')]},
 {id:11,emp:'ALC1078',type:'CO',ses:'full',from:'2026-11-20',to:'2026-11-20',days:1,reason:'Comp-off earned on Bhai Dooj (11 Nov)',status:'Approved',applied:'2026-11-18',trail:[tr('Applied','Abhijit Paul','18 Nov'),tr('Approved','Rajarshi Basu','18 Nov')]},
 {id:13,emp:'ALC1042',type:'CO',ses:'full',from:'2026-11-27',to:'2026-11-27',days:1,reason:'Comp-off earned on Sunday 15 Nov',status:'Approved',applied:'2026-11-24',trail:[tr('Applied','Arindam Saha','24 Nov'),tr('Approved','Rajarshi Basu','24 Nov')]},
 {id:14,emp:'ALC1071',type:'WFH',ses:'full',from:'2026-11-19',to:'2026-11-20',days:2,reason:'Drawings for Duets tower B – focused work',plan:'Finish 4 elevation drawings, share by EOD',status:'Approved',applied:'2026-11-17',trail:[tr('Applied','Sneha Chatterjee','17 Nov'),tr('Approved','Rajarshi Basu','17 Nov')]},
 {id:15,emp:'ALC1042',type:'WFH',ses:'full',from:'2026-12-08',to:'2026-12-08',days:1,reason:'Plumber visit at home',plan:'GST reconciliation for Nov, vendor ledger clean-up',status:'Pending',applied:'2026-12-02',trail:[tr('Applied','Arindam Saha','02 Dec')]},
 {id:16,emp:'ALC1057',type:'WFH',ses:'h1',from:'2026-12-09',to:'2026-12-09',days:0.5,reason:'Child\'s school PTM in the morning',plan:'Customer follow-up calls (12 leads)',status:'Pending',applied:'2026-12-03',trail:[tr('Applied','Priyanka Das','03 Dec')]},
 {id:12,emp:'ALC1113',type:'BL',ses:'full',from:'2026-11-04',to:'2026-11-05',days:2,reason:'Father passed away',status:'Approved',applied:'2026-11-06',trail:[tr('Applied','Rakesh Shaw','06 Nov'),tr('Approved','Rajarshi Basu','06 Nov')]}];
let REGS=[];
let S={hrEmail:(()=>{try{return localStorage.getItem('attendx_hruser')||'owner@yourcompany.example'}catch(_){return 'owner@yourcompany.example'}})(),role:APP==='console'?'hr':'emp',view:'dashboard',
 // ESS LIVE POLISH item 6 (2026-12) - the default cycle must be the one that
 // genuinely CONTAINS today's real date (cycleOf matches TODAY against each
 // cycle's own [start,end] range), never a fixed "second-to-last" array
 // index (CYCLES[CYCLES.length-2] was off by one - always the cycle BEFORE
 // the real current one, found live: "Nov 2026" shown while the real
 // current cycle was already "Dec 2026").
 cycle:cycleOf(ymd(TODAY)),payDone:0,payView:0,punchedOut:false,attF:'all',siteF:'All',locked:false,reqType:'SinglePunch',reqDate:null,swap:false,lvCat:'N',rpTab:'self',cardEmp:ME,rf:{type:'All',status:'All',emps:[],from:'2026-10-25',to:'2026-12-24',site:'All'},af:{from:'',to:'',user:'',action:'',empCode:''},dm:{q:'',dept:'All',status:'All',tab:'devices',sel:{}},hov:{q:''},hodDeptQ:'',sa:{dept:'All',pol:'All',sel:{}},la:{dept:'All',sel:{}},laMode:'add',oda:{dept:'All',sel:{},formOpen:false},ar:{dept:'All',site:'All',emps:[],view:'daily',loading:false,error:null},lgr:{dept:'All',emps:[],loading:false,error:null}};
const nowT=()=>{const d=new Date();return '02 Dec 2026 '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
// ESS LIVE POLISH item 2 static guard (2026-12) - removed: a `const
// UNAME={emp:...}` object was dead code (zero reads anywhere in this
// file) left over from the demo fixture, carrying ME's own seed name.
// Found by this item's own static guard test: it was the one place that
// name survived apBridgeService's real-data substitution, since nothing
// ever substitutes an unused constant. Deleting it removes that residual
// risk for free - no behaviour change, since nothing read it.
/* ---------- LIVE PUNCH ENGINE (tamper-proof) ---------- */
let SITES=[{n:'The Curve (54 Chowringhee)',lat:22.5517,lng:88.3516,r:150},{n:'Duets (Ballygunge)',lat:22.5270,lng:88.3650,r:150},{n:'SRM (Serampore)',lat:22.7520,lng:88.3420,r:200},{n:'Triveni Mall (Plot A)',lat:22.7445,lng:88.3290,r:250},{n:'Sangam B (Plot B)',lat:22.7460,lng:88.3310,r:250}];
try{const sv=JSON.parse(localStorage.getItem('attendx_sites')||'null');if(Array.isArray(sv)&&sv.length)SITES=sv}catch(_){}
function saveSites(){try{localStorage.setItem('attendx_sites',JSON.stringify(SITES))}catch(_){}}
const assignedSite=()=>SITES[0];
const DUTY=['Official Work'];
let ODA=[
 {id:1,emp:'ALC1063',from:'2026-11-26',to:'2026-11-27',duty:'Official Work',place:'Alipore Judges Court – land matter hearing',ref:'Mail from Rohit · 25 Nov 18:40',by:'HR Admin',on:'2026-11-25',revoked:null},
 {id:2,emp:'ALC1096',from:'2026-12-02',to:'2026-12-04',duty:'Official Work',place:'HDFC Bank, Park Street – home-loan tie-up desk',ref:'Mail from Ananya · 01 Dec 17:05',by:'HR Admin',on:'2026-12-01',revoked:null}];
let ODR=[
 {id:101,emp:'ALC1090',from:'2026-12-05',to:'2026-12-07',duty:'Official Work',place:'KMC Building Dept., Esplanade',reason:'Plan sanction follow-up for Triveni Mall – need to be at KMC from 10:30 for 3 days',status:'Pending',reqOn:'2026-12-02 18:10'},
 {id:102,emp:'ALC1108',from:'2026-12-08',to:'2026-12-08',duty:'Official Work',place:'Sub-Registrar Office, Alipore',reason:'Deed registration of two Origyn flats with buyers',status:'Pending',reqOn:'2026-12-03 09:05'},
 {id:103,emp:'ALC1096',from:'2026-12-02',to:'2026-12-04',duty:'Official Work',place:'HDFC Bank, Park Street',reason:'Home-loan tie-up desk for Sangam B buyers',status:'Approved',reqOn:'2026-12-01 17:05',apFrom:'2026-12-02',apTo:'2026-12-04',by:'HR Admin',on:'2026-12-01',odaId:2},
 {id:104,emp:'ALC1102',from:'2026-11-30',to:'2026-12-01',duty:'Official Work',place:'CESC office, Howrah',reason:'Meter connection follow-up',status:'Rejected',reqOn:'2026-11-29 20:12',by:'HR Admin',on:'2026-11-30',remark:'Site in-charge will visit instead'}];
try{const rv=JSON.parse(localStorage.getItem('attendx_odr')||'null');if(Array.isArray(rv))ODR=rv}catch(_){}
function saveOdr(){try{localStorage.setItem('attendx_odr',JSON.stringify(ODR))}catch(_){}}
try{const ov=JSON.parse(localStorage.getItem('attendx_oda')||'null');if(Array.isArray(ov))ODA=ov}catch(_){}
function saveOda(){try{localStorage.setItem('attendx_oda',JSON.stringify(ODA))}catch(_){}}
function odaStatus(a){const t=ymd(TODAY);if(a.revoked)return 'Revoked';if(t<a.from)return 'Scheduled';if(t>a.to)return 'Expired';return 'Active'}
const odaOn=(empId,ds)=>ODA.find(a=>a.emp===empId&&!a.revoked&&a.from<=ds&&a.to>=ds);
const odaDays=a=>Math.round((pd(a.to)-pd(a.from))/864e5)+1;
const odaChip=st=>`<span class="c ${st==='Active'?'ok':st==='Scheduled'?'info':st==='Revoked'?'bad':'grey'}">${st==='Expired'?'Expired · auto-closed':st}</span>`;
function nearestSite(lat,lng){return SITES.map(x=>({...x,d:hav(lat,lng,x.lat,x.lng)})).sort((a,b)=>a.d-b.d)[0]}
let PUNCHES=[];try{PUNCHES=JSON.parse(localStorage.getItem('attendx_punches')||'[]')}catch(_){}
function savePunches(){for(let k=0;k<5;k++){try{localStorage.setItem('attendx_punches',JSON.stringify(PUNCHES));return}catch(_){const o=PUNCHES.find(p=>p.photo&&p.date!==ymd(TODAY));if(!o)return;o.photo=''}}}
const myPunches=ds=>PUNCHES.filter(p=>p.emp===ME&&sdOf(p)===ds).sort((a,b)=>a.ts.localeCompare(b.ts));
const tStr=ts=>t12(ts);
const fmtDist=m=>m<1000?Math.round(m)+' m':(m/1000).toFixed(1)+' km';
const greet=()=>{const h=new Date().getHours();return h<12?'morning':h<17?'afternoon':'evening'};
function todayState(id){id=id||ME;const td=ymd(TODAY),yd=ymd(addD(TODAY,-1));
 /* an overnight shift that is still open (IN yesterday, no OUT) stays on yesterday's shift date */
 const yOpen=(()=>{const ys=punchSes(id,yd);return ys.length&&ys[ys.length-1].o==null&&shiftOf(yd,id).overnight})();
 const sd=yOpen?yd:td;const ps=PUNCHES.filter(p=>p.emp===id&&sdOf(p)===sd).sort((a,b)=>a.ts.localeCompare(b.ts));const ses=sessionsFrom(ps.slice(),sd);
 const i=ps.find(p=>p.type==='IN'),o=[...ps].reverse().find(p=>p.type==='OUT');const last=ses[ses.length-1];const open=!!(last&&last.o==null);
 const grp=asgOf(id).grp;const multi=!!rv().GRP[grp].multi;
 const next=!ses.length?'IN':'OUT';
 const nowM=Math.floor((new Date()-pd(sd))/60000);const worked=ses.reduce((a,x)=>a+Math.max(0,(x.o==null?nowM:x.o)-x.i),0)/60;
 return {ps,ses,sd,i,o,inM:ses.length?ses[0].i:null,outM:!open&&ses.length?last.o:null,next,open,worked,multi,nOut:ps.filter(p=>p.type==='OUT').length}}
function hav(a,b,c,d){const R=6371000,r=x=>x*Math.PI/180;const x=Math.sin(r(c-a)/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(r(d-b)/2)**2;return 2*R*Math.asin(Math.sqrt(x))}
/* ================= FACE RECOGNITION (one-time registration · live match · no daily photos) =================
 Engine: face-api (TensorFlow.js) — tiny face detector + 68-point landmarks + 128-d face descriptor, all on-device.
 Registration (HR, once): descriptor (128 numbers) only - no photo/thumbnail stored. Punch: live frame → descriptor → compare → punch.
 Nothing from the live camera is stored — the punch keeps only match score, liveness result, time, GPS. */
const FACE_CDN='https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15';
let FACE={st:'idle',p:null,err:''};
let FACES={};try{FACES=JSON.parse(localStorage.getItem('attendx_faces')||'{}')}catch(_){FACES={}}
function saveFaces(){try{localStorage.setItem('attendx_faces',JSON.stringify(FACES))}catch(e){toast('Storage full — could not save face data')}}(function(){try{for(const k in FACES){if(FACES[k]&&FACES[k].thumb)FACES[k].thumb=''}const raw=localStorage.getItem('attendx_faces');if(!raw)return;const o=JSON.parse(raw);let ch=false;for(const k in o){if(o[k]&&o[k].thumb){o[k].thumb='';ch=true}}if(ch)localStorage.setItem('attendx_faces',JSON.stringify(o))}catch(_){}})();
function faceLoad(){if(FACE.p)return FACE.p;FACE.st='loading';
 FACE.p=new Promise(res=>{const go2=async()=>{try{const fa=window.faceapi;if(fa.tf&&fa.tf.setBackend){try{await fa.tf.setBackend('webgl')}catch(_){}await fa.tf.ready()}
   await Promise.all([fa.nets.tinyFaceDetector.loadFromUri(FACE_CDN+'/model'),fa.nets.faceLandmark68TinyNet.loadFromUri(FACE_CDN+'/model'),fa.nets.faceRecognitionNet.loadFromUri(FACE_CDN+'/model')]);
   try{const wc=document.createElement('canvas');wc.width=wc.height=160;await fa.detectSingleFace(wc,new fa.TinyFaceDetectorOptions({inputSize:224})).withFaceLandmarks(true).withFaceDescriptor();await fa.computeFaceDescriptor(wc)}catch(_){}
   FACE.st='ready';res(true)}catch(e){FACE.st='failed';FACE.err=e&&e.message||'load error';FACE.p=null;res(false)}};
  if(window.faceapi)return go2();const sc=document.createElement('script');sc.src=FACE_CDN+'/dist/face-api.js';sc.onload=go2;sc.onerror=()=>{FACE.st='failed';FACE.err='Face engine could not be downloaded';FACE.p=null;sc.remove();res(false)};document.head.appendChild(sc)});
 return FACE.p}
const fOpts=(s,th)=>new faceapi.TinyFaceDetectorOptions({inputSize:s||224,scoreThreshold:th||.5});
const fDist=(a,b)=>{let s=0;for(let i=0;i<a.length;i++){const d=a[i]-b[i];s+=d*d}return Math.sqrt(s)};
const fScore=d=>Math.max(0,Math.min(100,Math.round((1-d/1.2)*100)));
const faceTh=()=>+POLICY.faceTh||0.5;
/* Face B (2026-12, direct instruction) - a full-frame 640px-long-side JPEG
   q0.8 (~200KB), captured at the SAME instant as a face-api descriptor
   sample below (same video frame, same push) - purely in-memory here, sent
   once per punch for the server's own background SFace re-check
   (sfaceVerifyQueueService.js). Never stored/logged/cached client-side
   beyond the one in-flight request. */
function fullFrameJpeg640(video){const sw=video.videoWidth,sh=video.videoHeight;const scale=640/Math.max(sw,sh);const w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale));const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(video,0,0,w,h);return c.toDataURL('image/jpeg',0.8)}
function faceAntiSpoofCrop(video,box,scale,outSize){const srcW=video.videoWidth,srcH=video.videoHeight;const bw=box.width,bh=box.height;const sc=Math.min((srcH-1)/bh,Math.min((srcW-1)/bw,scale));const newW=bw*sc,newH=bh*sc;const cx=bw/2+box.x,cy=bh/2+box.y;let ltx=cx-newW/2,lty=cy-newH/2,rbx=cx+newW/2,rby=cy+newH/2;if(ltx<0){rbx-=ltx;ltx=0}if(lty<0){rby-=lty;lty=0}if(rbx>srcW-1){ltx-=rbx-srcW+1;rbx=srcW-1}if(rby>srcH-1){lty-=rby-srcH+1;rby=srcH-1}ltx=Math.max(0,Math.round(ltx));lty=Math.max(0,Math.round(lty));rbx=Math.min(srcW-1,Math.round(rbx));rby=Math.min(srcH-1,Math.round(rby));const cw=Math.max(1,rbx-ltx+1),ch=Math.max(1,rby-lty+1);const c=document.createElement('canvas');c.width=outSize;c.height=outSize;const ctx=c.getContext('2d');ctx.drawImage(video,ltx,lty,cw,ch,0,0,outSize,outSize);return ctx.getImageData(0,0,outSize,outSize).data}
/* liveness signals from landmarks: eye openness (blink) and head-turn ratio */
function fLive(lm){const p=lm.positions;const ear=(a,b,c,d,e,f)=>(Math.hypot(p[b].x-p[f].x,p[b].y-p[f].y)+Math.hypot(p[c].x-p[e].x,p[c].y-p[e].y))/(2*Math.hypot(p[a].x-p[d].x,p[a].y-p[d].y));
 const E=(ear(36,37,38,39,40,41)+ear(42,43,44,45,46,47))/2;const lx=(p[36].x+p[39].x)/2,rx=(p[42].x+p[45].x)/2;const yaw=(p[30].x-(lx+rx)/2)/Math.max(1,rx-lx);return {E,yaw}}
/* best other-employee match — stops a colleague punching for someone else */
function fNearestOther(desc,me){let best=null;Object.keys(FACES).forEach(id=>{if(id===me)return;const d=fDist(desc,FACES[id].d);if(!best||d<best.d)best={id,d}});return best}
/* DEBUG PANEL (AP_LOCAL_STORE + non-production only, see POLICY.debugPunch / punchService.debugPunchEnabled) -
   surfaces per-attempt client detection stats and the server's own real reject reason/distances so a real
   webcam attempt can be diagnosed directly, never shown to a real employee in production. */
function debugNote(msg){if(!POLICY.debugPunch)return;CAM.dbg=CAM.dbg||[];CAM.dbg.push({t:Date.now(),msg});if(CAM.dbg.length>30)CAM.dbg.shift();renderDebugPanel()}
function renderDebugPanel(){if(!POLICY.debugPunch)return;const el=$('#pdbg');if(!el)return;const lines=(CAM.dbg||[]).slice(-14).map(e=>`<div>${new Date(e.t).toLocaleTimeString('en-IN',{hour12:false})} · ${e.msg}</div>`).join('');el.innerHTML=`<div style="color:#fff;font-weight:600;margin-bottom:4px">DEBUG (local test store only)</div>${lines}`}
function debugServerNote(result){if(!POLICY.debugPunch||!result||!result.debug)return;const d=result.debug;const parts=[];if(Array.isArray(d.faceFrames))d.faceFrames.forEach((f,i)=>parts.push('frame'+(i+1)+' dist='+f.distance+(f.nearestOtherDistance!=null?' nearestOther='+f.nearestOtherDistance:'')+' matched='+f.matched));if(d.faceBestDistance!=null)parts.push('best='+d.faceBestDistance);if(d.faceError)parts.push('face error: '+d.faceError);if(d.antiSpoofAvgScore!=null)parts.push('antiSpoof avg='+d.antiSpoofAvgScore+(d.antiSpoofMinScore!=null?' min='+d.antiSpoofMinScore:''));if(result.error)parts.push('server said: '+result.error);debugNote('server reply — '+(parts.join(' · ')||'(no detail)'))}

/* ---- punch flow ---- */
let CAM={stream:null,pos:null,clock:null,type:null,loop:false,t0:0,live:{n:0,eMax:0,eMin:9,yMin:9,yMax:-9,ok:false},match:null,tries:0,best:null,szi:0,done:false,frames:[],sfaceFrames:[],lastCapture:0,challenge:null,frameTarget:3,attemptId:null,dbg:[],gumPromise:null,noncePromise:null};
/* PUNCH PERFORMANCE (2026-12, direct instruction) - performance.mark based
   timing for the real tap-to-verified path; console output is gated on
   POLICY.debugPunch only (same gate as debugNote/debugServerNote above -
   never production). See docs/attendance-payroll/FACE_SECURITY.md's own
   "Punch performance budget" section for the target numbers these marks
   are measured against - a new check added to this flow must stay inside
   the parallel start pMark('sheetOpen') sits after, never a further
   sequential await (regression-guarded, see
   check-attendance-payroll-punch-perf-ui.js). */
let PPERF={t0:0,m:{}};
function pMark(k){if(!PPERF.t0)return;try{performance.mark('px_'+k)}catch(_){}PPERF.m[k]=performance.now()-PPERF.t0}
function pReport(){if(!POLICY.debugPunch||!PPERF.t0)return;try{const m=PPERF.m,r=k=>m[k]!=null?Math.round(m[k])+'ms':'-';
 console.log('[punch-timing] sheetOpen='+r('sheetOpen')+' camPreview='+r('gumResolve')+' modelReady='+r('modelReady')+' gpsReady='+r('gpsReady')+' nonceReady='+r('nonceReady')+' verified='+r('detectDone')+' serverDone='+r('serverResponse'))}catch(_){}}
/* requestAnimationFrame-throttled scheduling for faceLoop's own per-frame
   retry delays (2026-12, direct instruction) - same minimum-gap semantics
   as the setTimeout calls it replaces (never a shorter gap, never skips a
   multi-face/cross-frame check's own re-evaluation on the next tick),
   just paint-aligned instead of timer-aligned. */
function pNext(fn,ms){const t0=performance.now();const step=(now)=>{if(now-t0>=ms)fn();else requestAnimationFrame(step)};requestAnimationFrame(step)}
/* PUNCH SPEED - GPS (2026-12, direct instruction): a continuously-updated
   background fix, started once (idle, app load) and kept warm for as long
   as the page is open - NEVER used to skip the real accuracy/geofence
   checks below, only to skip the GPS HARDWARE round-trip at punch time
   when a recent-enough, already-accurate-enough fix is already in hand
   (see getLoc()'s own reuse check, which re-validates the exact same
   gpsMaxAccuracyM threshold a fresh fix would need to pass). */
let LAST_GPS=null,GPS_WATCH_ID=null;
function startGpsWatch(){if(GPS_WATCH_ID!=null||!navigator.geolocation||!window.isSecureContext)return;
 try{GPS_WATCH_ID=navigator.geolocation.watchPosition(p=>{LAST_GPS={lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy,ts:p.timestamp,capturedAt:Date.now()}},()=>{},{enableHighAccuracy:true,maximumAge:30000,timeout:20000})}catch(_){}}
/* CALIBRATION DROPDOWN PERSISTENCE (2026-12, direct instruction, live
   incident - AR000356 got auto-blocked again because every calibration
   test actually went to the real /punch endpoint: punchSheet() rebuilds
   this whole screen's HTML from scratch on every open (first tap AND every
   "Try again" retry), which used to silently reset the dropdown back to
   "Normal punch" each time - a tester who selects "Calibrate: own face"
   once, then retries, was unknowingly submitting REAL punches from then
   on. Tracked here, OUTSIDE CAM (which punchSheet() fully resets every
   open), so the choice survives across opens; defaults to "own_face" per
   direct instruction, local-only (only ever rendered at all when
   POLICY.debugPunch is true - see punchSheet() below). */
let LAST_CAL_LABEL='own_face',LAST_CAL_COND='';
function stopCam(){CAM.loop=false;if(CAM.stream){CAM.stream.getTracks().forEach(t=>t.stop());CAM.stream=null}if(CAM.clock){clearInterval(CAM.clock);CAM.clock=null}}
/* FACE PUNCH PATIENCE WINDOW (2026-12, direct instruction): one punchSheet() open (the
   initial Punch tap, or a "Try again" tap - both call this same function) = one fresh
   "window" and a fresh CAM.attemptId. Within that window the client sends at most 2 real
   verification submissions to the server (CAM.tries, incremented in confirmPunch() right
   before each real fetch - this already covers the existing borderline-liveness
   requiresMoreFrames retry, so a liveness retry + one more genuine mismatch still only
   ever reaches 2, never a 3rd). The SAME attemptId rides on every submission in this
   window so the server can count the 10-fail cooldown / 3-spoof-per-day auto-block ONCE
   per window, never once per silent in-window retry (see punchService.js's
   shouldCountRejectionForAttempt). CAM.best is intentionally never a real distance number -
   the real template/distance is never bridged to the client (security rule, Round 12) -
   this is a pure accept/reject patience window, not a client-side match check. */
/* FACE_SECURITY.md #3 (2026-12) - desktop-punch block: AttendX is meant
   mobile-only in production (a desktop browser trivially allows OBS/other
   virtual-camera rigs a phone's own camera app does not). Exempt on a
   local test store (POLICY.debugPunch - already gated server-side on
   apStore.isLocalStoreEnabled() && non-production, the SAME convention
   this file's own DEBUG PANEL / calibration dropdown already use, see
   their own comments above) so local dev on a laptop isn't broken. */
function isMobileUA(){try{if(navigator.userAgentData&&typeof navigator.userAgentData.mobile==='boolean')return navigator.userAgentData.mobile}catch(_){}return /Android|iPhone|iPad|iPod|Mobile|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent||'')}
/* FACE_SECURITY.md #3 (2026-12) - virtual-camera (OBS/ManyCam/injected
   video) label block: navigator.mediaDevices.enumerateDevices() is the
   reliable way to read a device's real label (a track's own .label is kept
   as a same-device fallback, in case enumerateDevices() ever returns a
   device list without a matching id in some browser). A real, if
   inherently incomplete, blocklist - a determined attacker can rename a
   virtual device - closes the cheap, common case. Same POLICY.debugPunch
   local-dev exemption as the desktop block above. */
const VCAM_SIGNATURES=/obs|manycam|virtual|droidcam|snap camera|iriun|epoccam|camtwist|xsplit/i;
async function isVirtualCam(stream){try{const vt=stream.getVideoTracks()[0];let label=vt&&vt.label||'';
 try{const id=vt&&vt.getSettings&&vt.getSettings().deviceId;if(id){const devs=await navigator.mediaDevices.enumerateDevices();const d=devs.find(x=>x.kind==='videoinput'&&x.deviceId===id);if(d&&d.label)label=d.label}}catch(_){}
 return VCAM_SIGNATURES.test(label)}catch(_){return false}}
function punchSheet(type){PPERF={t0:performance.now(),m:{}};
 type=type||todayState().next;if(!type){toast("Today's check-in and check-out are already marked");return}if(type==='OUT'&&!todayState().i){toast('Check-in first');return}
 if(!POLICY.localTest&&!isMobileUA()){openM('<div style="padding:4px 2px"><h3 style="margin:0 0 8px;color:var(--navy)">Use your phone to punch</h3><div class="muted" style="margin-bottom:14px">Attendance can only be marked from your mobile phone. Please open AttendX on your phone to punch in or out.</div><button class="btn" onclick="closeM()">OK</button></div>');return}
 stopCam();Object.assign(CAM,{pos:null,type,match:null,done:false,tries:0,best:null,frames:[],sfaceFrames:[],lastCapture:0,challenge:null,frameTarget:3,attemptId:Date.now().toString(36)+Math.random().toString(36).slice(2,8),dbg:[],live:{n:0,eMax:0,eMin:9,yMin:9,yMax:-9,ok:false},gumPromise:null,noncePromise:null});
 const reg=FACES[ME];
 /* PUNCH SPEED (2026-12, direct instruction) - camera init and the first
    (single-use) nonce fetch both start HERE, in the same tap handler,
    immediately - before the modal markup is even built, before GPS,
    before the face-api model resolves. Neither is awaited here; startCam()
    below picks up CAM.gumPromise instead of starting a fresh
    getUserMedia() call, and confirmPunch() consumes CAM.noncePromise
    exactly once (falling back to a fresh fetch for any later
    challenge/retry resubmission - a single-use nonce is never reused,
    unchanged from before this round). If face isn't registered at all
    (the if(!reg) bail below), any camera stream already started here is
    stopped immediately (stopGum()) rather than left open. */
 if(window.isSecureContext&&navigator.mediaDevices&&navigator.mediaDevices.getUserMedia){
  CAM.gumPromise=navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:480},height:{ideal:480}},audio:false}).catch(e=>e)}
 CAM.noncePromise=fetch('/api/attendx/punch/nonce').then(r=>r.json()).then(j=>j&&j.ok?j.nonce:undefined).catch(()=>undefined);
 openM(`<div class="fv"><div class="fvh"><button class="fvb" onclick="closeM()" aria-label="Back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></button><div class="fvt"><b>Face Verification</b><span>${type==='IN'?'Check-in':'Check-out'}</span></div><button class="fvb" onclick="closeM();go('attendance')" aria-label="Attendance history"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></svg></button></div>
 <div class="fvbody"><div class="camwrap" id="camwrap"><video id="pvid" autoplay playsinline muted></video><div class="fring" id="fring"><i></i><i></i><i></i><i></i></div><div class="fvok" id="fvok"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div><div class="camst" id="camst">${reg?'Starting camera…':''}</div></div>
 ${POLICY.debugPunch?`<div style="margin-top:10px;display:flex;gap:6px;align-items:center;flex-wrap:wrap"><select id="calLabel" class="inp" style="width:auto;font-size:12px"><option value="" selected>Normal punch</option><option value="own_face">Calibrate: own face</option><option value="own_photo">Calibrate: own photo</option><option value="other_photo">Calibrate: other\'s photo</option></select><input id="calCond" class="inp" style="width:auto;font-size:12px" placeholder="condition e.g. low-light" value=""><button id="calSubmitBtn" class="btn sm" style="display:none" onclick="submitCalibrationSample()">📸 Submit calibration sample</button></div>`:''}
 ${POLICY.debugPunch?'<div id="pdbg" style="margin-top:10px;padding:8px 10px;background:#0b1220;color:#8fd3ff;border-radius:8px;font:11px/1.5 ui-monospace,monospace;max-height:160px;overflow:auto"></div>':''}
 <div class="fvst empty" id="fvst"></div>
 <div class="fsteps" id="fsteps"><span id="fs1">● Face</span><span id="fs2">● Live</span><span id="fs3">● Location</span></div>
 <div class="fvcard"><div class="fvr"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M12 14h2M16 14h.5M8 17h2M12 17h2"/></svg><div><span>Date &amp; Time</span><b><span id="pdate"></span> · <span id="pclock">--:--:--</span></b></div></div>
 <div class="fvr"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6h4.5A1.5 1.5 0 0 1 21 7.5V12H3V7.5A1.5 1.5 0 0 1 4.5 6H9V4.5Zm1.5 0V6h3V4.5h-3ZM3 13.5h7.5V15h3v-1.5H21v5A1.5 1.5 0 0 1 19.5 20h-15A1.5 1.5 0 0 1 3 18.5v-5Z"/></svg><div><span>Shift</span><b>${(s=>s.code+(s.s?' · '+s.s+'–'+s.e:''))(tInfo(todayState()).sh)}</b></div></div>
 <div class="fvr"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5a7 7 0 0 0-7 7c0 5.2 7 12 7 12s7-6.8 7-12a7 7 0 0 0-7-7Zm0 9.6a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2Z"/></svg><div><span>Location</span><b id="plocv">Getting your location…</b></div></div></div>
 <div id="ploc" class="locbox">📍 Getting your current location…</div>
 <div id="fvdone"></div>
 <div class="row" style="justify-content:center;margin-top:12px" id="pbtns"><button class="btn" onclick="closeM()">Cancel</button></div></div></div>`);$('#mc').classList.add('mfv');pMark('sheetOpen');
 const tick=()=>{const a=$('#pclock');if(!a)return stopCam();const n=new Date();a.textContent=n.toLocaleTimeString('en-IN',{hour12:true}).toUpperCase();$('#pdate').textContent=DOWF[n.getDay()].slice(0,3)+', '+fdy(n);fvSync()};tick();CAM.clock=setInterval(tick,1000);
 getLoc();
 if(!reg){stopGum();camFail('Your face is not registered yet, so you cannot punch. Please ask HR to register it.');fStep('fs1','bad');return}
 startCam()}
function stopGum(){if(CAM.gumPromise){CAM.gumPromise.then(sm=>{if(sm&&sm.getTracks)sm.getTracks().forEach(t=>t.stop())}).catch(()=>{});CAM.gumPromise=null}}
function fStep(id,st){const e=$('#'+id);if(e)e.className=st||'';if(typeof fvSync==='function')fvSync()}
function fvSync(){const lv=$('#plocv');if(lv&&!CAM.done){const p=CAM.pos,pl=$('#ploc'),bad=pl&&/bad|block/.test(pl.className);lv.textContent=p?(p.allowed?(p.mode==='OUTDOOR'?'Outdoor duty · '+(p.duty||''):p.site):'Outside registered location'):bad?'Location unavailable':'Getting your location…';lv.className=p&&!p.allowed||bad?'bad':''}
 /* ONE status line below the camera — the single source of truth for the result. The overlay on the camera only gives
    positioning guidance. Messages never repeat in both places, and a final state does not flip back and forth. */
 const st=$('#fvst');if(!st||CAM.done)return;const c=k=>($('#'+k)||{}).className||'',pl=$('#ploc'),cs=$('#camst');let cls='',t='',spin=false;
 if(!FACES[ME]){cls='bad';t='Face not registered. Please contact HR.'}
 else if(CAM.blocked){cls='bad';t='Punching blocked. Please contact HR.'}
 else if(cs&&/bad/.test(cs.className)){cls='bad';t=cs.textContent}
 else if(c('fs1')==='bad'&&!CAM.match){cls='bad';t='Unauthorized face found. Please check & try again.'}
 else if(CAM.match&&CAM.live.ok){if(!CAM.pos){if(pl&&/bad|block/.test(pl.className)){cls='bad';t='Location unavailable. Turn on location and retry.'}else{spin=true;t='Checking your location…'}}else if(CAM.pos.gpsBad){cls='bad';t='Location not accurate. Check your network and enable Precise Location.'}else if(!CAM.pos.allowed){cls='bad';t='You are outside the office location.'}else{cls='ok';t='Verified'}}
 else if(CAM.loop){spin=true;t='Verifying…'}
 const key=cls+'|'+t;if(st.dataset.k===key)return;st.dataset.k=key;
 st.className='fvst '+cls+(t?'':' empty');st.innerHTML=t?`<span class="fvdot">${cls==='ok'?'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>':cls==='bad'?'<svg viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="3" stroke-linecap="round"><path d="M7 7l10 10M17 7L7 17"/></svg>':''}</span><b>${t}</b>`:''}
async function startCam(){const st=$('#camst');
 if(!window.isSecureContext||!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){camFail('Camera is blocked in this viewer. Open the app in Chrome / Safari over HTTPS.');$('#pbtns').innerHTML=`<button class="btn" onclick="closeM()">Cancel</button>`+demoBtn();return}
 const eng=faceLoad();
 /* PUNCH SPEED (2026-12, direct instruction) - use the getUserMedia call
    punchSheet() already started on the tap itself (CAM.gumPromise) instead
    of starting a fresh one here; .catch(e=>e) there resolves the error
    value rather than rejecting, so it's re-thrown here into the exact
    same catch block below that already handles NotAllowedError etc -
    identical user-facing errors, just no longer waiting on DOM/GPS first. */
 try{const sm=await (CAM.gumPromise||navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:480},height:{ideal:480}},audio:false}));
  CAM.gumPromise=null;
  if(!sm||sm instanceof Error)throw (sm instanceof Error?sm:new Error('no camera stream'));
  pMark('gumResolve');
  if(!POLICY.localTest&&await isVirtualCam(sm)){sm.getTracks().forEach(t=>t.stop());camFail("Virtual camera detected. Please use your phone's own camera to punch.");$('#pbtns').innerHTML=`<button class="btn" onclick="closeM()">Cancel</button>`+demoBtn();return}
  const v=$('#pvid');if(!v){sm.getTracks().forEach(t=>t.stop());return}CAM.stream=sm;v.srcObject=sm;try{await v.play()}catch(_){}
  if(FACE.st!=='ready'){st.textContent='Loading face engine…';st.className='camst'}
  const ok=await eng;pMark('modelReady');if(!$('#pvid'))return;
  if(!ok){camFail('Face engine could not load ('+FACE.err+'). Check internet and retry.');$('#pbtns').innerHTML=`<button class="btn p" onclick="punchSheet('${CAM.type}')">↻ Retry</button><button class="btn" onclick="closeM()">Cancel</button>`+demoBtn();return}
  st.textContent='Look straight at the camera';st.className='camst ok';CAM.t0=performance.now();CAM.loop=true;fvSync();faceLoop()}
 catch(e){camFail(e&&e.name==='NotAllowedError'?'Camera permission denied. Allow camera to mark attendance.':'Camera not available ('+(e&&e.name||'error')+').');$('#pbtns').innerHTML=`<button class="btn" onclick="closeM()">Cancel</button>`+demoBtn()}}
/* DEMO ONLY: lets the sample be tried where the viewer blocks the camera or the engine. Remove in the live app. */
function demoBtn(){return POLICY.demoMode&&FACES[ME]?`<button class="btn sm" style="opacity:.75" onclick="demoFace()">Demo only · simulate match</button>`:''}
// D23b (2026-12, direct instruction) - the AttendX (ess) profile sheet's own
// "Demo sign-in" button must never appear in production - gated on the SAME
// POLICY.demoMode flag demoBtn() above already uses (apBridgeService.js sets
// this false whenever NODE_ENV==='production', regardless of AP_LOCAL_STORE).
// In production it becomes a real "Logout" that clears the real ap_emp_session
// server-side (same endpoint/shape as public/js/attendx.js's own doLogout)
// and returns to the login shell - never just a client-side state reset.
function essProfileAuthBtn(){return POLICY.demoMode?`<button class="btn sm" onclick="signInSheet()">Demo sign-in</button>`:`<button class="btn sm" onclick="essLogout()">Logout</button>`}
function essLogout(){try{parent.postMessage({type:'ax-logout-started'},location.origin)}catch(e){}fetch('/api/attendx/auth/logout',{method:'POST'}).catch(()=>{}).then(()=>{location.href=(window.__APP_BASE__||'')+'/attendx'})}
function demoFace(){if(!CAM.pos){const s0=SITES[0];CAM.pos={lat:s0.lat,lng:s0.lng,acc:10,dist:0,inside:true,wfh:false,mode:'OFFICE',allowed:true,odaId:null,duty:null,site:s0.n+' (demo location)'};fStep('fs3','ok')}CAM.match={d:.32,score:fScore(.32),ms:640,demo:true};CAM.live.ok=true;fStep('fs1','ok');fStep('fs2','ok');tryAutoPunch()}
function camFail(m){const st=$('#camst');if(st){st.textContent=m;st.className='camst bad'}}
async function faceLoop(){const v=$('#pvid');const ring=$('#fring'),st=$('#camst');if(!CAM.loop||!v){return}
 if(!v.videoWidth){pNext(faceLoop,80);return}
 if(PPERF.m.firstFrame==null)pMark('firstFrame');
 let rs=[];try{rs=await faceapi.detectAllFaces(v,fOpts(224,.35)).withFaceLandmarks(true).withFaceDescriptors()}catch(e){}
 if(!rs.length){try{rs=await faceapi.detectAllFaces(v,fOpts(320,.35)).withFaceLandmarks(true).withFaceDescriptors()}catch(e){}}
 if(!CAM.loop||!$('#pvid'))return;
 /* incident 18:04 fix, 2026-12-10 - a detection gap mid-capture (face moved out of frame,
    handed to someone else, etc.) discards any already-captured partial frame batch, so
    the next capture always starts a clean, contiguous window - real security boundary is
    server-side assessFrameIdentityConsistency (faceTemplateService.js), this is defense
    in depth on the client */
 /* FACE_SECURITY.md #9 (2026-12) - multi-face-in-frame reject: detectSingleFace
    silently returns only the HIGHEST-SCORING face when 2+ are present, hiding a
    second person in frame (shoulder-surfing/proxy-punch) from both the employee
    and the server (only one descriptor would ever be captured). Switched to
    detectAllFaces (same confidence floor, fOpts' own scoreThreshold, already
    filtering out a weak background face/poster) + a count check, mirroring the
    same discard-partial-batch-on-gap pattern used for the 18:04 fix just above -
    a 2nd person stepping into frame mid-capture can't leave a stale batch
    sitting around either. Registration's own equivalent reject
    (fregProcess/detectBestFace) already existed and is covered by
    check-attendance-payroll-registration-multi-face-ui.js; this closes the
    separate punch-capture gap FACE_SECURITY.md explicitly calls out. A
    server-side facesDetected re-check (closing the "client lied" gap) is
    listed in FACE_SECURITY.md as a follow-up touching punchService.js - a
    shared file outside this worktree's scope, left for the main session. */
 if(rs.length>1){if(CAM.frames.length&&!CAM.match){CAM.frames=[];CAM.sfaceFrames=[];CAM.lastCapture=0}if(!CAM.match){st.textContent='Only one face should be visible.';ring.className='fring warn';st.className='camst'}pNext(faceLoop,60);return}
 const r=rs[0];
 if(!r){if(CAM.frames.length&&!CAM.match){CAM.frames=[];CAM.sfaceFrames=[];CAM.lastCapture=0}if(!CAM.match){st.textContent='Position your face inside the frame';ring.className='fring';st.className='camst'}pNext(faceLoop,60);return}
 const bw=r.detection.box.width/v.videoWidth;
 if(bw<.22){if(!CAM.match){st.textContent='Move a little closer';ring.className='fring warn';st.className='camst'}pNext(faceLoop,60);return}
 if(!CAM.match&&r.detection.score<.6){st.textContent='Face not clear — move to better light';ring.className='fring warn';st.className='camst'}
 if(!CAM.match)debugNote('detect size='+bw.toFixed(3)+' score='+r.detection.score.toFixed(3));
 /* SECURITY-FIRST (direct instruction): identity + anti-spoof are verified server-side only, in
    confirmPunch() - never locally against FACES[ME].d (never bridged to the client, by design - see
    apBridgeService.buildFaces). This loop only captures live frames (face-api descriptor + two-scale
    80x80 anti-spoof crops, see faceAntiSpoofCrop) for confirmPunch to send - CAM.frameTarget starts at
    3 and is silently raised to 5 if the server asks for more frames on a borderline passive anti-spoof
    score (FACE PUNCH UX SIMPLIFY, 2026-12) - the default policy never shows an active head-turn
    challenge; only the opt-in "Strict" policy still does. */
 const L=fLive(r.landmarks),lv=CAM.live;lv.n++;lv.eMax=Math.max(lv.eMax,L.E);lv.eMin=Math.min(lv.eMin,L.E);lv.yMin=Math.min(lv.yMin,L.yaw);lv.yMax=Math.max(lv.yMax,L.yaw);
 if(!lv.ok&&((lv.eMax>0&&lv.eMin<lv.eMax*.72)||(lv.yMax-lv.yMin)>.12)){lv.ok=true}
 const now2=performance.now(),minGap=CAM.challenge?350:300;
 if(!CAM.match&&CAM.frames.length<CAM.frameTarget&&now2-CAM.lastCapture>minGap){
  CAM.frames.push({descriptor:Array.from(r.descriptor),scale2p7Pixels:Array.from(faceAntiSpoofCrop(v,r.detection.box,2.7,80)),scale4p0Pixels:Array.from(faceAntiSpoofCrop(v,r.detection.box,4.0,80)),yaw:L.yaw});
  if(CAM.sfaceFrames.length<3){try{CAM.sfaceFrames.push(fullFrameJpeg640(v))}catch(_){}}
  CAM.lastCapture=now2;
  if(CAM.frames.length>=CAM.frameTarget){CAM.match={ms:Math.round(performance.now()-CAM.t0)};pMark('detectDone');fStep('fs1','ok')}}
 if(CAM.match){ring.className='fring ok';st.className='camst';if(lv.ok){fStep('fs2','ok')}else{st.textContent=CAM.challenge?'Turn your head '+CAM.challenge.direction+'…':'✓ '+emp(ME).name.split(' ')[0]+' · hold still';fStep('fs2','wait')}}
 else if(CAM.challenge){st.textContent='Turn your head '+CAM.challenge.direction+'…';ring.className='fring warn'}
 if(tryAutoPunch())return;
 pNext(faceLoop,40)}
function tryAutoPunch(){if(CAM.done||!CAM.match)return false;const st=$('#camst');
 if(st)st.textContent='';fvSync();if(!CAM.pos||!CAM.pos.allowed)return false;
 /* FUTURE-PROOF FIX (2026-12, direct instruction) - calibration is now a
    SEPARATE, explicit action, never silently decided by a dropdown's
    leftover state on the SAME automatic match-detected flow a real
    employee punch also goes through. When a calibration label is chosen
    (debug mode only), the automatic flow stops HERE and reveals the
    debug-only "Submit calibration sample" button instead of auto-
    submitting anything - confirmPunch() below is now unconditional and
    always does a real punch. */
 if(POLICY.debugPunch&&$('#calLabel')&&$('#calLabel').value){const b=$('#calSubmitBtn');if(b)b.style.display='';return false}
 CAM.done=true;confirmPunch();return true}
/* Extracted, byte-identical to the old getCurrentPosition success
   callback body (2026-12, direct instruction, punch speed 3c) - called
   either with a reused LAST_GPS fix or a brand-new getCurrentPosition
   result, so a reused fix goes through the EXACT SAME gpsBad/nearestSite/
   mode resolution a fresh fix would - no security check is skipped,
   only the GPS hardware round-trip itself may be. */
function applyGpsFix(lat,lng,acc,gpsTs){const el2=$('#ploc');if(!el2)return;const td=ymd(TODAY);
 const ns=nearestSite(lat,lng);const inOffice=ns.d<=ns.r+Math.min(acc,50);const wf=wfhOn(ME,td);const od=odaOn(ME,td);
 /* FACE_SECURITY.md #5 (GPS accuracy minimum, direct instruction, 2026-12) - a client-side
    PRE-CHECK only (the server's own punchService.js check is the real authority - a bypassed
    or stale client value can never let a bad fix through server-side). A fix worse than
    policy.gpsMaxAccuracyM forces mode=null here, the exact same way an outside-geofence fix
    already does - so it reuses the SAME allowed/tryAutoPunch gate below (never a second gate
    to keep in sync) and is caught even when the office's own Math.min(acc,50) slack would
    otherwise have accepted it as "inside". */
 const gpsBad=acc>POLICY.gpsMaxAccuracyM;
 const mode=gpsBad?null:(inOffice?'OFFICE':wf?'WFH':od?'OUTDOOR':null);
 CAM.pos={lat,lng,acc:Math.round(acc),dist:Math.round(ns.d),inside:inOffice,wfh:mode==='WFH',mode,allowed:!!mode,odaId:od?od.id:null,duty:od?od.duty+' – '+od.place:null,site:mode==='OFFICE'?ns.n:mode==='WFH'?'Home (WFH)':mode==='OUTDOOR'?'Outdoor duty':ns.n,gpsTs,gpsBad};
 const head=`<b>📍 ${lat.toFixed(5)}, ${lng.toFixed(5)}</b> <span class="muted">±${Math.round(acc)} m</span> · <a href="https://maps.google.com/?q=${lat},${lng}" target="_blank" rel="noopener">Map ↗</a><br>`;
 if(gpsBad)el2.className='locbox bad',el2.innerHTML=head+`<span class="c bad">⚠ Location not accurate enough</span> Check your network and enable Precise Location.<div class="row" style="margin-top:10px"><button class="btn sm" onclick="getLoc()">↻ Retry location</button></div>`;
 else if(mode==='OFFICE')el2.innerHTML=head+`<span class="c ok">✔ Registered office location</span> ${ns.n} · ${fmtDist(ns.d)} from pin`;
 else if(mode==='WFH')el2.innerHTML=head+`<span class="c ok">🏠 WFH approved</span> office geo-fence not applied · location recorded`;
 else if(mode==='OUTDOOR')el2.innerHTML=head+`<span class="c teal">🧭 Outdoor duty access</span> ${od.duty} · valid ${fd(od.from)} – ${fd(od.to)} (granted by HR)<div class="muted" style="font-size:11.5px">${od.place}</div>`;
 else{el2.className='locbox block';el2.innerHTML=`Move inside the office premises and tap Retry.<div class="row" style="margin-top:10px;align-items:flex-start"><button class="btn sm" onclick="getLoc()">↻ Retry location</button><div><button class="btn t" onclick="odrForm()">🧭 Outdoor Access</button><div class="muted" style="font-size:10.5px;margin-top:3px;max-width:220px;line-height:1.35">Request HR to enable outdoor-duty attendance for official work</div></div></div>`;
  log(`Punch ${CAM.type} blocked for ${ME} · outside registered location (${fmtDist(ns.d)} from ${ns.n})`,'System')}
 fStep('fs3',mode?'ok':'bad');pMark('gpsReady');tryAutoPunch()}
function getLoc(){const el=$('#ploc');if(!el)return;el.className='locbox';el.innerHTML='📍 Getting your current location…';CAM.pos=null;fStep('fs3','wait');
 if(!navigator.geolocation||!window.isSecureContext){el.innerHTML='⚠ Location is blocked in this viewer — attendance cannot be marked here.';el.className='locbox bad';fStep('fs3','bad');return}
 /* PUNCH SPEED (2026-12, direct instruction) - reuse the continuously
    warmed LAST_GPS fix (startGpsWatch) instead of a fresh GPS hardware
    round-trip, but ONLY if it is fresh (<=8s old) AND already passes the
    same gpsMaxAccuracyM threshold a fresh fix would need to pass -
    applyGpsFix() re-validates it identically either way, so this is a
    latency shortcut only, never a relaxed check. Anything else (stale,
    inaccurate, or no background fix yet) falls through to the real
    getCurrentPosition() call below, unchanged from before this round. */
 if(LAST_GPS&&(Date.now()-LAST_GPS.capturedAt)<=8000&&LAST_GPS.acc<=POLICY.gpsMaxAccuracyM){applyGpsFix(LAST_GPS.lat,LAST_GPS.lng,LAST_GPS.acc,LAST_GPS.ts);return}
 navigator.geolocation.getCurrentPosition(p=>{LAST_GPS={lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy,ts:p.timestamp,capturedAt:Date.now()};applyGpsFix(p.coords.latitude,p.coords.longitude,p.coords.accuracy,p.timestamp)},
 e=>{const el2=$('#ploc');if(!el2)return;el2.innerHTML='⚠ '+(e.code===1?'Location permission denied. Turn on location to mark attendance.':'Could not get location ('+e.message+'). Move to open sky and retry.')+' <button class="btn sm" onclick="getLoc()">Retry</button>';el2.className='locbox bad';fStep('fs3','bad')},{enableHighAccuracy:true,timeout:12000,maximumAge:30000})}
function punchLog(){const t=todayState();openM(`<h3 style="margin:0 0 4px;color:var(--navy)">Today's punches</h3><div class="note mb">Attendance uses the <b>first check-in</b> and the <b>last check-out</b>. An extra check-out just updates your check-out time.</div>${t.ps.map(p=>`<div class="lrow" onclick="photoM('${p.id}')" style="cursor:pointer"><div class="l"><b>${p.type==='IN'?'Check-in':'Check-out'}</b> · ${tStr(p.ts)}<div class="s">${p.mode==='OUTDOOR'?'Outdoor duty':p.wfh?'WFH':p.site||''}${APP==='ess'?'':(p.face?' · face '+p.face.score+'%':'')}</div></div><span class="c ${p===t.i||p===t.o?'tl':''}">${p===t.i?'First check-in':p===t.o?'Last check-out':'—'}</span>${APP==='ess'?(p.voided?`<span style="margin-left:4px">${essPunchNote(p)}</span>`:''):(p.sface&&p.sface.status==='under_review'?`<span style="margin-left:4px">${sfaceChip(p)}</span>`:'')}</div>`).join('')}<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" onclick="closeM()">Close</button></div>`)}
async function confirmPunch(){if(!CAM.match||!CAM.pos)return;const m=CAM.match;
 if(m.demo){
  const now=new Date();const st=todayState(ME);const p={id:Date.now(),emp:ME,type:CAM.type,date:ymd(now),sd:CAM.type==='OUT'&&st.i?st.sd:ymd(now),ts:now.toISOString(),lat:CAM.pos.lat,lng:CAM.pos.lng,acc:CAM.pos.acc,dist:CAM.pos.dist,inside:CAM.pos.inside,wfh:CAM.pos.wfh,mode:CAM.pos.mode,odaId:CAM.pos.odaId,duty:CAM.pos.duty,site:CAM.pos.site,
   face:{score:m.score,dist:+m.d.toFixed(3),ms:m.ms,live:'auto passed',demo:true},device:(navigator.userAgentData&&navigator.userAgentData.mobile)||/Mobi|Android|iPhone/.test(navigator.userAgent)?'Mobile':'Desktop',src:'Face match + GPS'};
  CAM.snap=fvSnap();stopCam();PUNCHES.push(p);savePunches();
  // Bug-fix (2026-12-15, direct instruction, privacy): an employee never
  // sees their own face-match score - the demo-simulation branch above
  // stays consistent with the real path below rather than carving out an
  // exception just because its score is locally-fabricated, not server
  // data.
  log(APP==='ess'?`Punch ${p.type} ${ME} · ${t12(now)} (DEMO simulation) · ${p.lat.toFixed(4)},${p.lng.toFixed(4)} ±${p.acc}m · ${p.mode==='OUTDOOR'?'OUTDOOR DUTY ('+p.duty+')':p.wfh?'WFH':'office: '+p.site} · ${p.device}`:`Punch ${p.type} ${ME} · ${t12(now)} · face match ${m.score}% in ${m.ms} ms (DEMO simulation) · ${p.lat.toFixed(4)},${p.lng.toFixed(4)} ±${p.acc}m · ${p.mode==='OUTDOOR'?'OUTDOOR DUTY ('+p.duty+')':p.wfh?'WFH':'office: '+p.site} · ${p.device}`,emp(ME).name);
  fvSuccess(p,now);setTimeout(()=>{closeM();toast(APP==='ess'?`${p.type==='IN'?'Check-in':'Check-out'} marked at ${tStr(p.ts)}`:`${p.type==='IN'?'Check-in':'Check-out'} marked at ${tStr(p.ts)} · face ${m.score}%`);render()},800);
  return}
 /* SECURITY-FIRST (direct instruction): every captured frame (face-api descriptor + both anti-spoof
    crops) is sent for the server to verify independently - identity/liveness are never judged
    on-device. A too-dark/blurry frame silently asks to recapture (requiresBetterLight, CALIBRATION-
    DRIVEN REDESIGN 2026-12) with NO counter increase at all - never an active challenge in the
    default policy; only the opt-in "Strict" policy issues one, which keeps the camera running and
    resubmits fresh frames + the captured yaw swing, never a stale frame. A hard reject never stops
    the camera either - the live preview keeps running so "Try again" (or an automatic re-match)
    never needs to reopen it. */
 /* FUTURE-PROOF FIX (2026-12, direct instruction) - this function is now
    UNCONDITIONAL: it always does a real punch, never checks any
    calibration dropdown/label. Calibration submission is a fully
    separate action (submitCalibrationSample() below, reachable only via
    its own explicit debug-only button - see tryAutoPunch's own comment)
    that this function has no knowledge of at all. */
 /* FACE_SECURITY.md #4 (request replay/tampering, 2026-12) - a fresh, single-use nonce is
    fetched right before THIS specific real submission (not once per punchSheet() window) -
    a requiresChallenge/requiresBetterLight resubmission is its own distinct real request and
    must never itself be replayable either. A fetch failure here just sends nonce:undefined,
    which the server correctly rejects as an expired/invalid request - never a silent skip. */
 let nonce;
 /* PUNCH SPEED (2026-12, direct instruction) - the FIRST submission in a
    window consumes the nonce punchSheet() already started fetching in
    parallel with camera/GPS/model (CAM.noncePromise), never a fresh
    sequential fetch; any later resubmission in this same window
    (challenge/requiresBetterLight/invalidNonce retry, all of which null
    out CAM.match/reset state but never repopulate CAM.noncePromise) falls
    through to a brand-new fetch here, exactly as before this round - a
    single-use nonce is never reused across submissions. */
 if(CAM.noncePromise){nonce=await CAM.noncePromise;CAM.noncePromise=null;pMark('nonceReady')}
 else{try{const nres=await fetch('/api/attendx/punch/nonce');const njson=await nres.json();nonce=njson&&njson.ok?njson.nonce:undefined}catch(e){nonce=undefined}}
 const body={type:CAM.type,lat:CAM.pos.lat,lng:CAM.pos.lng,accuracyM:CAM.pos.acc,
  faceDescriptors:CAM.frames.map(f=>f.descriptor),
  antiSpoofFrames:CAM.frames.map(f=>({scale2p7Pixels:f.scale2p7Pixels,scale4p0Pixels:f.scale4p0Pixels})),
  challengeToken:CAM.challenge?CAM.challenge.token:undefined,
  challengeYaws:CAM.challenge?CAM.frames.map(f=>f.yaw):undefined,
  attemptId:CAM.attemptId,
  clientTimestamp:new Date().toISOString(),
  sfaceFrames:CAM.sfaceFrames.length===3?CAM.sfaceFrames:undefined,
  nonce};
 CAM.tries=(CAM.tries||0)+1;
 let result;
 try{const res=await fetch('/api/attendx/punch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(res.status===401){location.href=(window.__APP_BASE__||'')+'/attendx?reason=device-reset';return}result=await res.json()}
 catch(e){result={ok:false,error:'Could not reach the server — check connection and retry.'}}
 pMark('serverResponse');pReport();
 debugServerNote(result);
 if(result&&result.requiresChallenge){
  CAM.challenge={token:result.challenge.token,direction:result.challenge.direction};
  CAM.frames=[];CAM.sfaceFrames=[];CAM.match=null;CAM.lastCapture=0;CAM.done=false;
  const st2=$('#camst');if(st2)st2.textContent='One more check — turn your head '+CAM.challenge.direction+'…';
  const ring2=$('#fring');if(ring2)ring2.className='fring warn';
  faceLoop();return}
 if(result&&result.requiresBetterLight){
  /* CALIBRATION-DRIVEN REDESIGN (2026-12) - a dark/blurry frame never counts as a real attempt:
     CAM.tries is cancelled back out (it was pre-incremented above, before the response was known)
     so this retry never contributes to the sticky-reject window below. */
  CAM.tries=Math.max(0,(CAM.tries||1)-1);
  CAM.frames=[];CAM.sfaceFrames=[];CAM.match=null;CAM.lastCapture=0;CAM.done=false;
  const ring3=$('#fring');if(ring3)ring3.className='fring warn';
  const st3=$('#camst');if(st3){st3.textContent=result.error||'Face not clear — move to better light';st3.className='camst'}
  CAM.loop=true;faceLoop();return}
 if(result&&result.requiresRecheck){
  /* CONSISTENCY-BEFORE-BLOCK (2026-12, direct instruction, false-reject hardening) - a single
     suspected-spoof frame-set never shows the scary "not a photo/screen" message: same client-side
     shape as requiresBetterLight above (an invisible, automatic recapture, CAM.tries cancelled back
     out of the client's OWN sticky-reject window). The server still separately counts every
     suspected attempt toward its own 3-spoof-per-day auto-block regardless of this client-side
     softening (see punchService.js's own comment) - this only changes what the employee sees. */
  CAM.tries=Math.max(0,(CAM.tries||1)-1);
  CAM.frames=[];CAM.sfaceFrames=[];CAM.match=null;CAM.lastCapture=0;CAM.done=false;
  const ring3b=$('#fring');if(ring3b)ring3b.className='fring warn';
  const st3b=$('#camst');if(st3b){st3b.textContent=result.error||'Checking again — hold steady and look straight at the camera.';st3b.className='camst'}
  CAM.loop=true;faceLoop();return}
 if(result&&result.invalidNonce){
  /* FACE_SECURITY.md #4 (direct instruction, 2026-12) - a nonce problem is a network/replay-layer
     issue, never a face mismatch: shown immediately (never hidden behind the sticky 2-try window
     below), and CAM.tries is cancelled back out exactly like requiresBetterLight above, so it's
     never counted as a real attempt (matches the server's own never-counts-toward-the-face-
     mismatch/auto-block-counters guarantee - that check runs before recordPunch is ever reached). */
  CAM.tries=Math.max(0,(CAM.tries||1)-1);
  CAM.frames=[];CAM.sfaceFrames=[];CAM.match=null;CAM.lastCapture=0;CAM.done=false;
  const ring4=$('#fring');if(ring4)ring4.className='fring warn';
  const st4=$('#camst');if(st4){st4.textContent=result.error||'Network issue — please try again.';st4.className='camst'}
  CAM.loop=true;faceLoop();return}
 if(result&&result.gpsInaccurate){
  /* FACE_SECURITY.md #5 (GPS accuracy minimum, direct instruction, 2026-12) - a bad GPS fix is a
     location-layer issue, never a face mismatch: shown immediately (same shape as invalidNonce
     above), CAM.tries cancelled back out so it's never counted toward the face-mismatch/auto-
     block counters (the server's own check runs before recordPunch's face logic is reached). */
  CAM.tries=Math.max(0,(CAM.tries||1)-1);
  CAM.frames=[];CAM.sfaceFrames=[];CAM.match=null;CAM.lastCapture=0;CAM.done=false;
  const ring5=$('#fring');if(ring5)ring5.className='fring warn';
  const st5=$('#camst');if(st5){st5.textContent=result.error||'Location not accurate. Check your network and enable Precise Location.';st5.className='camst'}
  CAM.loop=true;faceLoop();return}
 if(!result||!result.ok){
  CAM.frames=[];CAM.sfaceFrames=[];CAM.match=null;CAM.lastCapture=0;CAM.done=false;CAM.challenge=null;CAM.frameTarget=3;
  /* STICKY, NO INSTANT FLIP (2026-12, direct instruction): within this window (at most 2
     real submissions, CAM.tries), a reject never shows the employee anything but a quiet
     "Verifying…" - the visible red "Unauthorized" state (camFail below) is reached only
     once the window's 2nd (final) submission has also failed, never on the first. */
  if(CAM.tries<2){
   const ring0=$('#fring');if(ring0)ring0.className='fring warn';
   const st0=$('#camst');if(st0){st0.textContent='Verifying…';st0.className='camst'}
   CAM.loop=true;faceLoop();return}
  /* WINDOW TRULY OVER - STOP, DON'T SILENTLY RETRY (2026-12, A5 flicker fix, direct
     instruction): the 2nd (final) submission in this window also failed. The capture
     loop is stopped here (CAM.loop=false, no faceLoop() call) instead of being
     restarted - previously the loop kept running after this point, so a moment later
     a fresh match could silently re-trigger tryAutoPunch()->confirmPunch() again
     (visibly stomping the "Unauthorized/Try again" state just rendered, and
     resubmitting with no further window/attempt cap of its own - CAM.tries only
     gates what happens INSIDE one window, not whether another window can start
     itself). faceLoop() itself is gated on CAM.loop (`if(!CAM.loop||!v){return}`) and
     is the only caller of tryAutoPunch, so stopping it here is enough on its own -
     CAM.done is left exactly as every other reset in this function already leaves
     it (false), since fvSync()'s own rendering is gated on CAM.done too
     (`if(!st||CAM.done)return`) and must still update the status line below with
     this final message. Only an explicit "Try again" tap (a brand-new punchSheet()
     open, its own fresh window/attemptId) starts verifying again; the camera stream
     itself is left running (no stopCam()) so that tap doesn't need to reopen it. */
  CAM.loop=false;
  const ring=$('#fring');if(ring)ring.className='fring bad';
  camFail((result&&result.error)||'Verification failed');
  fvSync();
  const b=$('#pbtns');if(b)b.innerHTML=`<button class="btn p" onclick="punchSheet('${CAM.type}')">↻ Try again</button><button class="btn" onclick="closeM()">Cancel</button>`;
  return}
 CAM.tries=0;
 CAM.snap=fvSnap();stopCam();
 const r=result.record;const now=new Date(r.serverTs);
 // Bug-fix (2026-12-15, direct instruction, privacy): result.record is now
 // server-sanitized for the employee (attendxRoutes.js's POST /punch route,
 // punchService.sanitizeRecordForEmployee) - it never carries r.face/
 // r.sface at all any more. p.face below is just a local marker (used only
 // by faceChip's APP==='ess' branch, which doesn't read score/dist off it
 // either), never real forensic data.
 const p={id:r.id,emp:ME,type:r.type,date:ymd(now),sd:r.shiftDate,ts:now.toISOString(),lat:r.lat,lng:r.lng,acc:r.accuracyM,dist:r.distanceM,inside:r.mode==='OFFICE',wfh:r.mode==='WFH',mode:r.mode,odaId:r.outdoorAccessId,duty:r.duty,site:r.site,
  face:{demo:false},device:(navigator.userAgentData&&navigator.userAgentData.mobile)||/Mobi|Android|iPhone/.test(navigator.userAgent)?'Mobile':'Desktop',src:'Face match + GPS'};
 PUNCHES.push(p);savePunches();
 log(`Punch ${p.type} ${ME} · ${t12(now)} · ${p.lat.toFixed(4)},${p.lng.toFixed(4)} ±${p.acc}m · ${p.mode==='OUTDOOR'?'OUTDOOR DUTY ('+p.duty+')':p.wfh?'WFH':'office: '+p.site} · ${p.device}`,emp(ME).name);
 fvSuccess(p,now);setTimeout(()=>{closeM();toast(`${p.type==='IN'?'Check-in':'Check-out'} marked at ${tStr(p.ts)}`);render()},800)}
/* FUTURE-PROOF FIX (2026-12, direct instruction) - calibration submission,
   fully separate from confirmPunch()/tryAutoPunch() above, reachable ONLY
   via the debug-only #calSubmitBtn's own explicit onclick - never by the
   automatic face-match flow every real employee punch also goes through. */
async function submitCalibrationSample(){
 if(!POLICY.debugPunch||!$('#calLabel'))return;
 const calLabel=$('#calLabel').value;if(!calLabel)return;
 const calBody={faceDescriptors:CAM.frames.map(f=>f.descriptor),antiSpoofFrames:CAM.frames.map(f=>({scale2p7Pixels:f.scale2p7Pixels,scale4p0Pixels:f.scale4p0Pixels})),label:calLabel,condition:$('#calCond')?$('#calCond').value:''};
 let calResult;
 try{const res=await fetch('/api/attendx/punch/calibrate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(calBody)});calResult=await res.json()}
 catch(e){calResult={ok:false,error:'Could not reach the server — check connection and retry.'}}
 debugServerNote(calResult);
 toast(calResult.ok?`Calibration saved · match ${calResult.row.faceMatched} · live ${calResult.row.livenessAvgScore}`:(calResult.error||'Calibration failed'));
 CAM.frames=[];CAM.sfaceFrames=[];CAM.match=null;CAM.lastCapture=0;CAM.done=false;CAM.loop=false;fvSync();
 const b=$('#calSubmitBtn');if(b)b.style.display='none'}
/* success screen: shows the last camera frame on screen only (never saved or sent) */
function fvSnap(){const v=$('#pvid');if(!v||!v.videoWidth)return null;try{const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);return c}catch(_){return null}}
function fvSuccess(p,now){CAM.done=true;const w=$('#camwrap');if(w){w.classList.add('done');const fr=w.querySelector('video');if(CAM.snap){CAM.snap.className='fvsnap';if(fr)fr.replaceWith(CAM.snap)}else if(fr){fr.outerHTML=`<div class="fvav">${ini(emp(ME).name)}</div>`}const cs=$('#camst');if(cs)cs.remove();const r=$('#fring');if(r)r.className='fring ok'}CAM.snap=null;
 const st=$('#fvst');if(st){st.className='fvst ok';st.innerHTML=`<span class="fvdot"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><b>Face Matched Successfully</b>`}
 const fs=$('#fsteps');if(fs)fs.remove();const pc=$('#pclock'),pd=$('#pdate');if(pc)pc.textContent=now.toLocaleTimeString('en-IN',{hour12:true}).toUpperCase();if(pd)pd.textContent=DOWF[now.getDay()].slice(0,3)+', '+fdy(now);
 const lv=$('#plocv');if(lv){lv.className='';lv.textContent=p.mode==='OUTDOOR'?'Outdoor duty · '+(p.duty||''):p.site}const pl=$('#ploc');if(pl)pl.remove();
 const b=$('#pbtns');if(b)b.innerHTML='';const d=$('#fvdone');if(d)d.innerHTML=`<div class="fvdone"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><div><b>${p.type==='IN'?'Check-in':'Check-out'} Marked Successfully</b><small>Thank you!</small></div></div>`}
const faceChipEss=p=>p.face?'<span class="c ok">✓ Face match</span>':p.photo?'<span class="c grey">Photo (legacy)</span>':'<span class="muted">—</span>';
const essPunchNote=p=>p.voided?'<span class="c bad" style="font-size:11px">Punch not accepted — contact HR</span>':'';
const faceChipFull=p=>p.face?`<span class="c ok" title="distance ${p.face.dist} · ${p.face.ms} ms">✓ Face ${p.face.score}%${p.face.demo?' · demo':''}</span>`:p.photo?'<span class="c grey">Photo (legacy)</span>':'<span class="muted">—</span>';
const faceChip=p=>APP==='ess'?faceChipEss(p):faceChipFull(p);
// Face B (2026-12) - p.sface is the server's own async SFace background
// re-check result (apBridgeService.buildPunchesFor). A mismatch/anti-buddy/
// missing-frames result never un-accepts the punch - this chip is purely
// informational, shown only for the employee's/HR's own awareness. Only
// ever shows the generic status, never the internal reason code.
const sfaceChip=p=>APP==='ess'?'':!p.sface?'':p.sface.status==='under_review'?'<span class="c warn">⏳ Under review</span>':p.sface.status==='pending'?'<span class="c grey">Verifying…</span>':p.sface.status==='match'?'':'';
function punchTable(list){if(!list.length)return '<div class="muted" style="font-size:12.5px">No live punches yet — punch IN from the Dashboard to see the evidence here.</div>';
 return `<div class="tw"><table><thead><tr><th>Verification</th><th>Punch</th><th>Date & time</th><th>Location</th><th>Punch mode</th><th>Punch site</th><th>Device</th></tr></thead><tbody>${list.map(p=>`<tr><td>${faceChip(p)}${p.face?`<div class="muted" style="font-size:11px">${p.face.ms} ms · liveness ${p.face.live}</div>`:''}</td><td><b>${p.type}</b><div class="muted" style="font-size:11px">${emp(p.emp).name}</div></td><td>${fdy(p.date)}<br><b>${t12(p.ts)}</b></td><td>${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}<br><span class="muted">±${p.acc} m</span> <a href="https://maps.google.com/?q=${p.lat},${p.lng}" target="_blank" rel="noopener">Map ↗</a></td><td>${p.mode==='OUTDOOR'?'<span class="c teal">🧭 Outdoor duty</span>':p.wfh?'<span class="c ok">🏠 WFH</span>':p.inside?'<span class="c ok">Office</span>':'<span class="c warn">Outside</span>'}<div class="muted" style="font-size:11px">${fmtDist(p.dist)}</div></td><td>${p.site?p.site.split(' (')[0]:'<span class="muted">—</span>'}</td><td class="muted">${p.device}</td></tr>`).join('')}</tbody></table></div><div class="muted" style="font-size:11.5px;margin-top:6px">🔒 Read-only. No role (employee, manager or HR) can edit or delete a punch. No camera image is stored.</div>`}
function photoM(id){const p=PUNCHES.find(x=>String(x.id)===String(id));if(!p)return;const f=FACES[p.emp];openM(`<h3 style="margin:0 0 8px;color:var(--navy)">${p.type==='IN'?'Check-in':'Check-out'} · ${fdy(p.date)} ${t12(p.ts)}</h3><div class="row" style="flex-wrap:nowrap;margin-bottom:10px">${f&&f.thumb?`<img src="${f.thumb}" class="pthumb" style="border-color:var(--line);cursor:default">`:''}<div><b>${emp(p.emp).name}</b><div class="muted" style="font-size:12px">Registered face (one-time)</div></div></div><div class="kv"><span>Verification</span><b>${faceChip(p)}${APP==='ess'?'':(p.face?' · '+p.face.ms+' ms · liveness '+p.face.live:'')}</b>${APP==='ess'?(p.voided?`<span>Status</span><b>${essPunchNote(p)}</b>`:''):(p.sface&&p.sface.status==='under_review'?`<span>Status</span><b>${sfaceChip(p)}<div class="muted" style="font-size:11.5px;font-weight:400">HR is verifying this punch.</div></b>`:'')}<span>Location</span><b>${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} (±${p.acc} m)</b><span>Geo-fence</span><b>${p.inside?'Inside':'Outside'} · ${fmtDist(p.dist)} from ${p.site}</b><span>Source</span><b>${p.src} · ${p.device}</b></div><div class="row mt" style="justify-content:space-between"><a class="btn" href="https://maps.google.com/?q=${p.lat},${p.lng}" target="_blank" rel="noopener">Open in Maps ↗</a><button class="btn" onclick="closeM()">Close</button></div>`)}
function odrForm(){const td=ymd(TODAY);const e=emp(ME);const mine=ODR.filter(r=>r.emp===ME).sort((a,b)=>b.reqOn.localeCompare(a.reqOn)).slice(0,3);
 openM(`<h3 style="margin:0;color:var(--navy)">🧭 Outdoor Duty Access request</h3><div class="muted" style="font-size:12px;margin-bottom:12px">Sent to HR on WhatsApp · once approved you can punch from outside the office for those dates only</div>
 <div class="form"><div><label>From date *</label><input type="date" class="inp" id="rqf" value="${td}" min="${td}" onchange="odrPrev()"></div><div><label>To date *</label><input type="date" class="inp" id="rqt" value="${td}" min="${td}" onchange="odrPrev()"></div>
 <div class="full"><label>Duty type *</label><select class="inp" id="rqd">${DUTY.map(d=>`<option>${d}</option>`).join('')}</select></div>
 <div class="full"><label>Place *</label><input class="inp" id="rqp" placeholder="e.g. Calcutta High Court / KMC office / SBI Park Street"></div>
 <div class="full"><label>Reason *</label><textarea class="inp" id="rqr" rows="3" placeholder="Why you need to work from outside the office on these dates"></textarea></div>
 <div class="full" id="rqprev"></div>
 <div class="full row"><button class="btn ok" onclick="odrSend()">📲 Send request</button><button class="btn" onclick="closeM()">Cancel</button></div></div>
 ${mine.length?`<h4 style="margin:16px 0 6px;color:var(--navy)">My recent requests</h4>${mine.map(r=>`<div class="rqc"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b style="font-size:12.5px">${fd(r.from)}${r.to!==r.from?' – '+fd(r.to):''} · ${r.place}</b>${reqChip(r.status)}</div>${r.status==='Approved'&&(r.apFrom!==r.from||r.apTo!==r.to)?`<div class="muted" style="font-size:11.5px">HR approved ${fd(r.apFrom)}${r.apTo!==r.apFrom?' – '+fd(r.apTo):''} only</div>`:''}${r.remark?`<div class="muted" style="font-size:11.5px">HR: ${r.remark}</div>`:''}</div>`).join('')}`:''}`);odrPrev()}
function odrPrev(){const el=$('#rqprev');if(!el)return;const f=$('#rqf').value,t=$('#rqt').value;if(!f||!t||t<f){el.innerHTML='<div class="note b">To date must be on or after From date</div>';return}
 const n=Math.round((pd(t)-pd(f))/864e5)+1;const dup=ODR.find(r=>r.emp===ME&&r.status==='Pending'&&r.from<=t&&r.to>=f);
 el.innerHTML=`<div class="note">${n} day(s) · ${fdy(f)}${t!==f?' – '+fdy(t):''}</div>${dup?`<div class="note w mt">You already have a pending request for ${fd(dup.from)} – ${fd(dup.to)}.</div>`:''}`}
function odrSend(){const f=$('#rqf').value,t=$('#rqt').value,pl=$('#rqp').value.trim(),rs=$('#rqr').value.trim();const e=emp(ME);
 if(!f||!t||t<f){toast('Check the dates');return}if(f<ymd(TODAY)){toast('From date cannot be in the past');return}if(!pl||!rs){toast('Place and reason are mandatory');return}
 const now=new Date();const r={id:Date.now()%1000000,emp:ME,from:f,to:t,duty:$('#rqd').value,place:pl,reason:rs,status:'Pending',reqOn:ymd(now)+' '+String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0')};ODR.push(r);saveOdr();
 const n=Math.round((pd(t)-pd(f))/864e5)+1;
 const msg=`*Outdoor Duty Access Request* (ODR-${r.id})\n\nEmployee: ${e.name} (${e.id})\nDesignation: ${e.desig}\nDepartment: ${e.dept}\nDates: ${fdy(f)}${t!==f?' – '+fdy(t):''} (${n} day${n>1?'s':''})\nDuty type: ${r.duty}\nPlace: ${pl}\nReason: ${rs}\n\nKindly approve in AttendX → HR Desk → Outdoor Duty Requests.`;
 window.open('https://wa.me/'+POLICY.hrWa+'?text='+encodeURIComponent(msg),'_blank');
 log(`Outdoor duty access requested · ${fd(f)} – ${fd(t)} · ${pl}`,e.name);closeM();toast('Request sent to HR on WhatsApp ✔');render()}
function odaBanner(){const rq=ODR.find(r=>r.emp===ME&&r.status==='Pending');const a=odaOn(ME,ymd(TODAY));const nx=ODA.filter(x=>x.emp===ME&&odaStatus(x)==='Scheduled').sort((x,y)=>x.from.localeCompare(y.from))[0];
 if(a)return `<div class="note o mb">🧭 <b>Outdoor duty access active</b> · ${fd(a.from)}${a.to!==a.from?' – '+fd(a.to):''} · ${a.duty} — ${a.place}. You can punch from outside the office till ${fd(a.to)}; it closes automatically after that.</div>`;
 if(rq&&!nx)return `<div class="note w mb">🧭 Outdoor access request for ${fd(rq.from)}${rq.to!==rq.from?' – '+fd(rq.to):''} sent to HR · awaiting approval. Until approved, punch only from a registered office location.</div>`;
 if(nx)return `<div class="note mb">🧭 Outdoor duty access approved · ${fd(nx.from)}${nx.to!==nx.from?' – '+fd(nx.to):''} · ${nx.duty}. Until then, punch only from a registered office location.</div>`;return ''}
function tInfo(t){t=t||todayState();const sh=shiftOf(t.sd);const d=getDaysRaw(ME,cycleOf(t.sd)).find(x=>x.date===t.sd);let outLbl='CHECK-OUT';
 if(t.open&&d&&d.forcedHalfDay&&d.halfOut!=null)outLbl='CHECK-OUT · half day '+m2t(d.halfOut);
 else if(t.open&&d&&d.reqOut!=null)outLbl='CHECK-OUT · full day '+m2t(d.reqOut);
 /* an OUT before the shift ends may be accidental: say clearly that the last OUT is what counts */
 let early=null;if(!t.open&&t.outM!=null&&sh.e&&!sh.off){const endM=t2m(sh.e)+(sh.overnight?1440:0),now=Math.floor((new Date()-pd(t.sd))/60000);if(t.outM<endM&&now<endM+240){outLbl='LAST CHECK-OUT';early=`Left early by mistake? Check out again when you actually leave — the last check-out is counted (shift ends ${m2t(t2m(sh.e))}).`}}
 return {sh,d,outLbl,early}}
const coValidTxt=(id,ds)=>{const v=rv(ds).GRP[asgOf(id,ds).grp].coValid;return v==='month'?'till month-end':v==='cycle'?'till pay-cycle end':v+' days'};
function lateKpi(s,id){const w=wkShift(id||ME);const base=w.maxIn||w.s;
 if(w.lateAct==='HD'&&w.graceDays)return ['Grace used',s.graceUsed+'/'+w.graceDays,s.graceUsed>=w.graceDays?'IN after '+base+' = Half day':(w.graceDays-s.graceUsed)+' left · IN till '+m2t(t2m(base)+w.graceMin)];
 if(w.lateAct==='HD')return ['Late-in (HD)',s.late,'IN after '+m2t(t2m(base)+(w.graceMin||0))+' = Half day'];
 if(w.lateAct==='MARK'){const n=s.latePer||w.G.latePer;return ['Late marks',s.lateMarks,n?(s.lateDed?s.lateDed+' day cut · ':'')+(n-s.lateMarks%n)+' more → 1 day':'No deduction set']}
 return ['Late',s.late,'No late rule for '+w.code]}
function kpiGrp(s,b,id){const out=[lateKpi(s,id)];if(b)out.push(['Comp-off',b.CO.avail,b.CO.pendAp?b.CO.pendAp+' awaiting HOD':'valid '+coValidTxt(id||ME)]);return out}
function todayCard(){const e=emp(ME),t=todayState(),sh=shiftOf(t.sd),ti=tInfo(t);const worked=t.worked;const late=ti.d&&ti.d.late;
 return `<div class="card today span2"><div class="hd"><div><h3>Good ${greet()}, ${emp(ME).name.split(' ')[0]} <span class="wave">👋</span></h3><div class="sub">${DOWF[TODAY.getDay()]}, ${fdy(TODAY)} · Shift ${shiftTxt(sh)} · ${e.site}</div></div><span class="c" style="background:#fff;color:var(--teal)">${!t.i?'Not punched in':t.open?'● On duty':'Day complete'}</span></div>
 <div class="row" style="gap:28px;align-items:flex-end"><div><div class="sub" style="margin:0">CHECK-IN</div><div class="big">${t.i?m2t(t.inM):'--:--'}</div>${late?'<span class="c bad">'+(ti.d.lateMark?'Late mark':'Late · Half day')+'</span>':ti.d&&ti.d.grace?'<span class="c warn">Grace used</span>':''}</div><div><div class="sub" style="margin:0">${ti.outLbl}</div><div class="big">${t.outM!=null?m2t(t.outM):'--:--'}</div></div><div><div class="sub" style="margin:0">WORKED</div><div class="big">${t.i?hm(worked):'—'}</div></div>
 ${t.ps.length?`<div class="row" style="gap:12px">${t.ps.map(p=>`<div style="text-align:center;font-size:10.5px;color:#cfd8e6"><span class="pchip" onclick="photoM('${p.id}')">${p.face?'<span class="ok">✓</span>':"•"} ${p.type==='IN'?'Check-in':'Check-out'} ${tStr(p.ts)}</span></div>`).join('')}</div>`:''}</div>
 <div style="margin-top:12px" class="row">${t.next?`<button class="btn g glow" onclick="punchSheet('${t.next}')">🙂 ${t.next==='IN'?'Check-in':'Check-out'} · face match + location</button>`:'<span class="pill">✔ Check-in & check-out marked — record locked</span>'}${t.i?`<span class="pill">${t.i.mode==='OUTDOOR'?'🧭 Outdoor duty · '+t.i.duty.split(' – ')[0]:t.i.wfh?'🏠 WFH · location recorded':'📍 '+t.i.site.split(' (')[0]+' · office location'}</span>`:''}<span class="pill">🔒 No manual time entry</span></div></div>`}

/* ---------- SHARED STORE (ESS app ⇄ WI console) ---------- */
function persist(){try{localStorage.setItem('attendx_core4',JSON.stringify({LEAVES,POLICY,DEPTS,RV,COAPP,HOL,HOLT,LADJ,HRUSERS,WISH,AUDIT:AUDIT.slice(0,300)}))}catch(_){}}
function restore(){try{const o=JSON.parse(localStorage.getItem('attendx_core4')||'null');if(!o)return;if(o.LEAVES){LEAVES=o.LEAVES;LID=Math.max(LID,...LEAVES.map(l=>+l.id||0))}if(o.POLICY){Object.assign(POLICY,o.POLICY);if(POLICY.faceLive!=='ai'&&POLICY.faceLive!=='ai_strict'){POLICY.faceLive='ai'}POLICY.faceLiveV2=1}if(o.DEPTS)DEPTS=o.DEPTS;if(o.HOL)HOL=o.HOL;if(o.HOLT)HOLT=o.HOLT;if(o.RV&&o.RV.length){RV=o.RV;syncRV()}if(o.COAPP)COAPP=o.COAPP;if(o.LADJ)LADJ=o.LADJ;if(o.HRUSERS)HRUSERS=o.HRUSERS;if(o.WISH)WISH=o.WISH;if(o.AUDIT)AUDIT=o.AUDIT}catch(_){}
 const rd=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k)||'null');return Array.isArray(v)?v:d}catch(_){return d}};SITES=rd('attendx_sites',SITES);ODA=rd('attendx_oda',ODA);ODR=rd('attendx_odr',ODR);PUNCHES=rd('attendx_punches',PUNCHES)}

/* ---------- WHATSAPP GREETINGS ---------- */
let WISH={bday:'Dear {name},\nWishing you a very Happy Birthday! 🎂🎉\nMay the year ahead bring you good health, happiness and success.\n\nWarm regards,\n{sender}\nTeam Alcove',
 anniv:'Dear {name},\nCongratulations on completing {years} year(s) with Alcove! 🏆\nThank you for your dedication and hard work. Wishing you many more successful years with us.\n\nWarm regards,\n{sender}\nTeam Alcove'};
const phoneOf=e=>e.ph||('919830'+e.id.slice(3).padStart(6,'0'));
let WISHED={};try{WISHED=JSON.parse(localStorage.getItem('attendx_wished')||'{}')}catch(_){}
const wKey=(id,t)=>ymd(TODAY)+'|'+uname()+'|'+id+'|'+t;
const wishText=(e,t)=>WISH[t].replace(/\{name\}/g,e.name.split(' ')[0]).replace(/\{fullname\}/g,e.name).replace(/\{years\}/g,TODAY.getFullYear()-+e.doj.slice(0,4)).replace(/\{sender\}/g,uname()==='HR Admin'?'HR Team':uname());
function wishBtn(e,t){return WISHED[wKey(e.id,t)]?`<button class="btn sm" disabled title="Already wished today">✓ Wished</button>`:`<button class="btn sm ok" onclick="wish('${e.id}','${t}')">${t==='bday'?'🎂':'🏆'} Wish</button>`}
function wish(id,t){const k=wKey(id,t);if(WISHED[k])return;const e=emp(id);
 window.open('https://wa.me/'+phoneOf(e)+'?text='+encodeURIComponent(wishText(e,t)),'_blank');
 WISHED[k]=fdy(TODAY)+' '+nowT().slice(-5);try{localStorage.setItem('attendx_wished',JSON.stringify(WISHED))}catch(_){}
 log(`WhatsApp ${t==='bday'?'birthday':'work-anniversary'} wish sent to ${e.name} (+${phoneOf(e)})`);toast('WhatsApp opened with the '+(t==='bday'?'birthday':'anniversary')+' message for '+e.name.split(' ')[0]);render()}
function setWish(t,v){WISH[t]=v;log('Greeting template updated: '+(t==='bday'?'Birthday':'Work anniversary'));toast('Template saved');render()}
let AUDIT=[];
// AUDIT_OUTBOX_FAILED_COUNT (item, 2026-12, direct instruction: "3 bar
// fail hole HR console alert") - how many attendance-payroll audit events
// never made it to SQL after 3 retries (apAuditOutboxService.js, server-
// side). Real-server-only, refreshed by apConsoleBridgeWrite.js's own
// refreshAudit() alongside AUDIT itself (same GET /api/attendance/audit
// response) - V.audit's own markup below shows an alert banner when this
// is above 0. No demo seed - always 0 until a real fetch sets it.
let AUDIT_OUTBOX_FAILED_COUNT=0;
// DEVROWS/BLOCKED (C16 Device Management, 2026-12) - real server data only,
// same posture as AUDIT above but deliberately NOT persisted/restored from
// localStorage (no restore() entry) - there is no demo seed for these at
// all, so a stale local copy would only ever be wrong, never a reasonable
// placeholder. wrapGo() refreshes both on navigating to 'deviceMgmt'.
let DEVROWS=[];
let BLOCKED=[];
// FLAGROWS (Face B, 2026-12) - same real-server-only, no-localStorage-restore
// posture as DEVROWS/BLOCKED above (merges spoof/device/cooldown/SFace
// under-review flags already read from GET /flagged-punches) - wrapGo()
// refreshes it on navigating to 'flaggedPunches'. SFACE_UNDER_REVIEW_COUNT is
// a server-TEMPLATED plain number (apConsoleBridgeService.js), not fetched -
// it just needs to be on-screen the instant the page loads (the "N under
// review" badge), same reasoning LEAVES/ODR are templated instead of fetched.
let FLAGROWS=[];
let SFACE_UNDER_REVIEW_COUNT=0;
// HODOV_* (Item 3 Reporting Head Override, 2026-12) - same real-server-only,
// no-localStorage-restore posture as DEVROWS/FLAGROWS above. HODOV_CANDIDATES
// is hodService's self-HOD/hod-not-found report, minus anyone whose override
// already resolves (effectiveApproverService.listOverrideCandidates()).
// HODOV_LIST is every override HR has actually set. HODOV_EMPS is every
// ACTIVE employee (empCode/name/department only), for the "pick a new
// reporting head" dropdown - a dedicated server-sent list, not a reuse of
// EMPS, since EMPS's own scope (department window / salary visibility)
// varies by HR permission tier and must never gate who can be picked as a
// reporting head. wrapGo() refreshes all three on navigating to 'hodOverride'.
let HODOV_CANDIDATES=[];
let HODOV_LIST=[];
let HODOV_EMPS=[];
// HODDEPTS (Department HODs console redesign, 2026-12, direct instruction
// after the root cause of "only shows HR DEPT" was traced to the screen
// reusing apBridgeService.js's buildDepts() - a PERSONAL, per-viewing-user
// "my own dept + my own reports' depts" fixture built for the EMPLOYEE
// APP's own Switch-to-Manager/reporting-line display, never meant to list
// every company department). Real-server-only (GET /api/attendance/hods),
// same no-localStorage-restore posture as HODOV_*/FLAGROWS/DEVROWS above -
// one row per real, live, ACTIVE department, each with every distinct real
// HOD (hodService.listDepartmentHodSummary(), already correct), a blank-
// HOD-1 count, and an unresolved-HOD-1 ("HOD data issue") count. Read-only
// by design (direct instruction, chosen over a manual per-department
// picker): "Manager access" / Switch to Manager in the real app is 100%
// auto-derived from effectiveApproverService.isManager() (apBridgeService.js's
// own buildDepts, already override-aware) - a manual per-department toggle
// here could only ever drift out of sync with that, since real HOD data is
// per-EMPLOYEE, not per-department (hodService.js's own header: 20/53 real
// departments have 2+ distinct real HODs). wrapGo() refreshes this on
// navigating to 'hods'.
let HODDEPTS=[];
function uname(){return S.role==='hr'?((hrUser()||{name:'HR'}).name):emp(ME).name}
function log(a,by){AUDIT.unshift({t:nowT(),by:by||uname(),a});persist()}
const cyc=k=>CYCLES.find(c=>c.key===(k||S.cycle));
function cycleOf(ds){const d=pd(ds);const c=CYCLES.find(c=>d>=c.start&&d<=c.end);return c?c.key:S.cycle}

/* ================= ATTENDANCE ENGINE ================= */
/* ---------- SHIFT MASTER — fully configurable from WI → Attendance & Payroll → Shift Rules ----------
 Shift (working): s,e (HH:MM; e ≤ s = ends next day), req (full-day hrs), half (half-day hrs),
   maxIn (flexi: last on-time IN, '' = shift start), graceMin (minutes after maxIn/start),
   graceDays (grace occasions per pay cycle, 0 = every day), lateAct: 'HD' late IN = Half Day · 'MARK' late mark · 'NONE'
 Shift (off): off:true — weekly off / comp-off shift
 Policy (group): days[Sun..Sat] = shift code per weekday, latePer (late marks = 1 day absent, 0 = none),
   multi (re-login allowed), otCO + otHalf/otFull (OT after shift end → Comp-off), offHalf/offFull (Sunday/holiday work → Comp-off),
   coValid: 'month' | 'cycle' | number of days */
const SH0={
 HO1:{name:'General Shift',s:'09:00',e:'18:30',req:8.5,half:4.5,maxIn:'10:00',graceMin:10,graceDays:5,lateAct:'HD',type:'FLEXI',veryLateCutoff:''},
 HO2:{name:'Saturday Shift',s:'09:00',e:'16:30',req:6.5,half:3.5,maxIn:'10:00',graceMin:10,graceDays:5,lateAct:'HD',type:'FLEXI',veryLateCutoff:''},
 HO3:{name:'Weekly Off / Comp Off Shift',off:true},
 SALES1:{name:'General Shift',s:'09:30',e:'19:00',req:8.5,half:4.5,maxIn:'10:30',graceMin:0,graceDays:0,lateAct:'HD',type:'FLEXI',veryLateCutoff:''},
 SALES2:{name:'Weekly Off / Comp Off Shift',off:true},
 S1:{name:'General Day Shift',s:'08:00',e:'18:00',req:10,half:5,maxIn:'',graceMin:10,graceDays:0,lateAct:'MARK',type:'FIXED',veryLateCutoff:''},
 S2:{name:'Night Shift',s:'20:00',e:'06:00',req:10,half:5,maxIn:'',graceMin:0,graceDays:0,lateAct:'NONE',type:'FIXED',veryLateCutoff:''},
 WO:{name:'Weekly Off',off:true}};
const GRP0={
 HO:{name:'Head Office',days:['HO3','HO1','HO1','HO1','HO1','HO1','HO2'],pxLop:1,latePer:0,multi:false,otCO:false,otHalf:5,otFull:10,offHalf:4.5,offFull:8.5,coValid:'month',coAutoAdj:false},
 SALES:{name:'Site – Sales & Marketing',days:['SALES2','SALES1','SALES1','SALES1','SALES1','SALES1','SALES1'],pxLop:1,latePer:0,multi:false,otCO:false,otHalf:5,otFull:10,offHalf:4.5,offFull:8.5,coValid:'month',coAutoAdj:false},
 SITE:{name:'Site',days:['WO','S1','S1','S1','S1','S1','S1'],pxLop:1,latePer:3,multi:true,otCO:true,otHalf:5,otFull:10,offHalf:5,offFull:10,coValid:30,coAutoAdj:true}};
const ASG0={ALC1102:{grp:'SITE',sh:'S2'}};
const clone=o=>JSON.parse(JSON.stringify(o));
/* rule versions: each edit goes into the version that starts with the current open pay cycle.
 Closed cycles keep the version they were paid with. */
let RV=[{from:'2000-01-01',SH:clone(SH0),GRP:clone(GRP0),ASG:clone(ASG0),on:'2026-04-01',by:'System'}];
let SH=RV[0].SH,GRP=RV[0].GRP,ASG=RV[0].ASG;let COAPP={};
function rv(ds){ds=ds||ymd(TODAY);for(let i=RV.length-1;i>=0;i--)if(RV[i].from<=ds)return RV[i];return RV[0]}
function cycleStart(d){d=typeof d==='string'?pd(d):d;return d.getDate()>=25?new Date(d.getFullYear(),d.getMonth(),25):new Date(d.getFullYear(),d.getMonth()-1,25)}
const curFrom=()=>ymd(cycleStart(TODAY)),nextFrom=()=>ymd(addD(cycleEnd(TODAY),1));
function syncRV(){RV.sort((a,b)=>a.from.localeCompare(b.from));const v=rv();SH=v.SH;GRP=v.GRP;ASG=v.ASG}
function rvAt(from){let v=RV.find(x=>x.from===from);if(v)return v;const b=rv(from);v={from,SH:clone(b.SH),GRP:clone(b.GRP),ASG:clone(b.ASG),on:ymd(TODAY),by:uname()};RV.push(v);RV.sort((a,b)=>a.from.localeCompare(b.from));return v}
/* apply a change from a pay-cycle start onwards (also to any later scheduled version) */
function applyRV(from,fn){rvAt(from);RV.filter(v=>v.from>=from).forEach(v=>{fn(v);v.on=ymd(TODAY);v.by=uname()});syncRV()}
/* save one shift / policy: the target version gets the full new value; later scheduled versions get only the fields that changed */
function applyObj(from,coll,code,nv){const base=rv(from)[coll][code];const ch=base?Object.keys(nv).filter(k=>JSON.stringify(base[k])!==JSON.stringify(nv[k])):null;const gone=base?Object.keys(base).filter(k=>!(k in nv)):[];
 applyRV(from,z=>{if(z.from===from||!z[coll][code]||!ch)z[coll][code]=clone(nv);else{ch.forEach(k=>z[coll][code][k]=clone(nv[k]));gone.forEach(k=>delete z[coll][code][k])}})}
const hasNext=()=>RV.some(v=>v.from>=nextFrom());
const viewFrom=()=>S.rvView==='next'&&hasNext()?nextFrom():curFrom();
const VV=()=>S.rvView==='next'&&hasNext()?rv(nextFrom()):rv();
const vDate=()=>S.rvView==='next'&&hasNext()?nextFrom():ymd(TODAY);
function defGrp(e){return e.dept==='Sales & CRM'?'SALES':e.dept==='Projects'?'SITE':'HO'}
function asgOf(id,ds){const V=rv(ds);const e=emp(id);let a=V.ASG[id]?{...V.ASG[id]}:{grp:e?defGrp(e):'HO'};if(!V.GRP[a.grp])a.grp=Object.keys(V.GRP)[0];if(a.sh&&(!V.SH[a.sh]||V.SH[a.sh].off))delete a.sh;return a}
const shDef=c=>SH[c];
const shMin=x=>{const s=t2m(x.s);let e=t2m(x.e);if(e<=s)e+=1440;return {s,e}};
const isOvernight=x=>x&&!x.off&&t2m(x.e)<=t2m(x.s);
function lateBase(x){return x.maxIn?t2m(x.maxIn):t2m(x.s)}
/* working shift for this employee (first working day of the roster, or the personal override) */
function wkShift(id=ME,ds){const V=rv(ds),a=asgOf(id,ds),G=V.GRP[a.grp];const c=a.sh||G.days.slice(1).concat(G.days[0]).find(k=>V.SH[k]&&!V.SH[k].off)||Object.keys(V.SH).find(k=>!V.SH[k].off);const x=V.SH[c];const m=shMin(x);
 const lateAfter=lateBase(x)+(x.graceDays?0:(x.graceMin||0));return {code:c,s:x.s,e:x.e,req:x.req,half:x.half,grace:lateAfter-m.s,lateAfter,grp:a.grp,lateAct:x.lateAct,graceMin:x.graceMin||0,graceDays:x.graceDays||0,maxIn:x.maxIn,G}}
function shiftOf(d,id=ME){if(typeof d==='string')d=pd(d);const ds=ymd(d),V=rv(ds),a=asgOf(id,ds),G=V.GRP[a.grp],dw=d.getDay();
 let code=G.days[dw]||'WO';if(a.sh&&V.SH[code]&&!V.SH[code].off)code=a.sh;const x=V.SH[code]||{off:true,name:'Weekly Off'};const hol=HOL[ds];
 if(x.off||hol){return {code:hol&&!x.off?'HOL':code,off:true,hol:!!hol,wo:!!x.off,grp:a.grp,s:null,e:null}}
 return {code,off:false,grp:a.grp,s:x.s,e:x.e,req:+x.req,half:+x.half,maxIn:x.maxIn||null,graceMin:+x.graceMin||0,graceDays:+x.graceDays||0,lateAct:x.lateAct||'NONE',lateMark:x.lateAct==='MARK',overnight:isOvernight(x),type:x.type||'FIXED',veryLateCutoff:x.veryLateCutoff||''}}
const shiftTxt=sh=>sh.s?`${sh.code} (${sh.s}–${sh.e}${sh.overnight?' +1':''})`:sh.hol?'Holiday':sh.code;
function lateRuleTxt(x){if(!x||x.off)return 'Weekly off';const b=x.maxIn||x.s,g=+x.graceMin||0;const ge=m2t(t2m(b)+g);
 if(x.lateAct==='NONE')return 'No late rule';
 return `IN after ${b}${g?` (+${g} min grace${x.graceDays?', '+x.graceDays+'× per cycle':''})`:''} → ${x.lateAct==='HD'?'Half Day':'late mark'}`}

/* ---------- DAY EVALUATION — one function, used by every screen & payroll ----------
 ses = [{i,o}] minutes from 00:00 of the shift date (o can pass 1440 for overnight; o=null → OUT missing)
 ctx = {graceUsed} running counter of counted grace occasions in the pay cycle */
function evalDay(id,ds,ses,ctx){ctx=ctx||{graceUsed:0,graceAttempts:0};ctx.graceAttempts=ctx.graceAttempts||0;ses=fiLo(ses);const sh=shiftOf(ds,id),G=rv(ds).GRP[sh.grp];
 const r={status:'A',work:0,late:false,lateMin:0,grace:false,lateMark:false,ot:0,co:0,coWhy:'',reqOut:null,halfOut:null,graceAttempts:0,veryLate:false,impossibleFullDay:false,forcedHalfDay:false,why:[]};
 const done=(ses||[]).filter(x=>x.o!=null&&x.o>x.i),open=(ses||[]).filter(x=>x.o==null);
 if(sh.off){const w=done.reduce((a,x)=>a+(x.o-x.i),0)/60;r.work=w;r.status=sh.hol?'H':'WO';
  if(w>0){r.co=w>=G.offFull?1:w>=G.offHalf?0.5:0;r.coWhy=`Worked ${hm(w)} on ${sh.hol?'holiday':'weekly off'} (${sh.code==='HOL'?'holiday':sh.code})`;
   r.why.push(`${sh.hol?'Holiday':'Weekly off'} — no present marking. Worked ${hm(w)} → ${r.co?r.co+' Comp-off earned':'below '+G.offHalf+'h, no Comp-off'} (rule: ≥${G.offHalf}h = 0.5 · ≥${G.offFull}h = 1)`)}
  else if(open.length)r.why.push('Single punch on an off day — no hours, no Comp-off');
  return r}
 const m=shMin(sh);
 if(!ses||!ses.length){r.status='A';r.why.push('No punch and no approved leave → Absent');return r}
 const firstIn=ses[0].i;
 if(!done.length){r.status='MP';r.why.push(`Only IN punch — OUT missing, working hours cannot be computed → counted as ${(G.pxLop??1)===0.5?'Half Day (0.5 LOP)':'Absent (1 LOP)'} as per policy (no regularization)`);return r}
 r.work=done.reduce((a,x)=>a+Math.max(0,x.o-Math.max(x.i,m.s)),0)/60;r.reqOut=Math.max(firstIn,m.s)+sh.req*60;r.halfOut=Math.max(firstIn,m.s)+sh.half*60;
 if(open.length)r.why.push('A later IN has no OUT — only completed IN→OUT pairs are counted');
 /* late / grace */
 const base=sh.maxIn?t2m(sh.maxIn):m.s,gEnd=base+sh.graceMin;let lateHD=false;
 if(sh.lateAct==='NONE')r.why.push(`IN ${m2t(firstIn)} — no late rule for ${sh.code}`);
 else if(firstIn<=base)r.why.push(`IN ${m2t(firstIn)} — on time (${sh.maxIn?'flexi IN '+sh.s+'–'+sh.maxIn:'by '+sh.s})${firstIn<m.s?' · hours counted from '+sh.s:''}`);
 else{let excused=false;
  if(sh.graceMin&&firstIn<=gEnd){
   ctx.graceAttempts=(ctx.graceAttempts||0)+1;
   if(!sh.graceDays){excused=true;r.why.push(`IN ${m2t(firstIn)} within ${sh.graceMin}-min grace (till ${m2t(gEnd)})`)}
   else if(ctx.graceUsed<sh.graceDays){ctx.graceUsed++;r.grace=true;excused=true;r.why.push(`IN ${m2t(firstIn)} within ${sh.graceMin}-min grace (till ${m2t(gEnd)}) · grace occasion ${ctx.graceUsed} of ${sh.graceDays} this cycle`)}
   else r.why.push(`IN ${m2t(firstIn)} — all ${sh.graceDays} grace occasions of this cycle are used`)}
  if(!excused){r.late=true;r.lateMin=Math.round(firstIn-base);
   if(sh.lateAct==='MARK'){r.lateMark=true;r.why.push(`IN ${m2t(firstIn)} after ${m2t(sh.graceMin?gEnd:base)} → 1 late mark${G.latePer?' (every '+G.latePer+' late marks in the cycle = 1 day Absent)':''}`)}
   else{lateHD=true;r.why.push(`IN ${m2t(firstIn)} after ${m2t(base)}${sh.graceMin?' (+'+sh.graceMin+' min grace)':''} → Half Day`)}}}
 /* optional second, even-later cutoff (default unset, zero behaviour change) — forces Half Day regardless of shift's own lateAct/grace */
 if(sh.veryLateCutoff&&firstIn>t2m(sh.veryLateCutoff)){r.veryLate=true;lateHD=true;r.why.push(`IN ${m2t(firstIn)} after very-late cutoff ${sh.veryLateCutoff} → Half Day`)}
 /* status by hours */
 if(r.work<sh.half){r.status='A';r.why.push(`Worked ${hm(r.work)} < ${sh.half}h → Absent`)}
 else if(lateHD){r.status='HD'}
 else if(r.work<sh.req){r.status='HD';r.why.push(`Worked ${hm(r.work)} (≥ ${sh.half}h, < ${sh.req}h) → Half Day · full day needed OUT at ${m2t(r.reqOut)}`)}
 else{r.status='P';r.why.push(`Worked ${hm(r.work)} ≥ ${sh.req}h → Full Day`)}
 /* live-display gating — mirrors attendanceEngine.js's evalToday() EXACTLY: forcedHalfDay only from
    genuinely unexcused lateness (lateHD) or from an unexcused-but-grace-missed reqOut that itself runs
    past shift end (impossibleFullDay). A grace-EXCUSED arrival is NEVER forced half day here, even if
    its own reqOut math lands past shift end — same deliberate rule as the real engine, see its comment. */
 r.graceAttempts=ctx.graceAttempts||0;r.impossibleFullDay=r.late&&r.reqOut>m.e;r.forcedHalfDay=lateHD||r.impossibleFullDay;
 /* OT → Comp-off */
 if(G.otCO){r.ot=done.reduce((a,x)=>a+Math.max(0,x.o-Math.max(x.i,m.e)),0)/60;
  if(r.ot>0){r.co=r.ot>=G.otFull?1:r.ot>=G.otHalf?0.5:0;r.coWhy=`OT ${hm(r.ot)} after shift end ${sh.e}`;
   r.why.push(`OT after ${sh.e}: ${hm(r.ot)} (${done.length>1?'sum of '+done.length+' IN→OUT pairs':'single login'}) → ${r.co?r.co+' Comp-off':'below '+G.otHalf+'h, no Comp-off'} (rule: ≥${G.otHalf}h = 0.5 · ≥${G.otFull}h = 1)`)}}
 return r}

/* ---------- PUNCH SESSIONS (live punches → shift date) ---------- */
const pMin=(p,sd)=>Math.floor((new Date(p.ts)-pd(sd))/60000);
function sdOf(p){return p.sd||p.date}
/* Multiple punches allowed in a day. Attendance always uses the FIRST IN and the LAST OUT of the shift date
   (an accidental early OUT is simply overridden by the real OUT punched later). */
function sessionsFrom(list,sd){list.sort((a,b)=>a.ts.localeCompare(b.ts));const fi=list.find(p=>p.type==='IN');if(!fi)return [];
 const lo=[...list].reverse().find(p=>p.type==='OUT'&&p.ts>fi.ts);return [{i:pMin(fi,sd),o:lo?pMin(lo,sd):null}]}
const fiLo=ses=>{if(!ses||ses.length<2)return ses;const o=[...ses].reverse().find(x=>x.o!=null);return [{i:ses[0].i,o:o?o.o:null}]};
const punchSes=(id,sd)=>sessionsFrom(PUNCHES.filter(p=>p.emp===id&&sdOf(p)===sd),sd);

/* ---------- SAMPLE PUNCH GENERATOR (demo data, follows each group's real pattern) ---------- */
const WORKOFF={ALC1042:{'2026-11-15':[[570,1110]],'2026-11-29':[[600,930]]},ALC1078:{'2026-11-11':[[480,1110]]},ALC1063:{'2026-11-22':[[480,1095]],'2026-11-29':[[480,1110]]},ALC1090:{'2026-11-29':[[485,840]]},ALC1113:{'2026-11-22':[[480,1080]]},ALC1096:{'2026-11-15':[[600,1140]]}};
const FORCED={ALC1042:{'2026-11-04':'G','2026-11-10':'G','2026-11-18':'LT','2026-11-25':'G','2026-12-01':'G','2026-11-06':'HD','2026-11-12':'SH','2026-11-19':'A','2026-11-21':'MP','2026-11-27':'A','2026-11-28':'MP'},ALC1057:{'2026-11-16':'A'},ALC1063:{'2026-11-12':'A','2026-12-01':'MP'},ALC1102:{'2026-11-18':'MP'},ALC1113:{'2026-11-04':'A','2026-11-05':'A'}};
function genSes(e,sh,ds,R,f){const a=asgOf(e.id,ds),m=shMin(sh);const flexi=!!sh.maxIn;const G=rv(ds).GRP[a.grp];const r=[R(),R(),R(),R(),R(),R()];
 if(f==='A')return [];
 let i,o;
 if(!flexi){
  if(sh.overnight){i=m.s-10+r[0]*25;o=m.e+2+r[1]*30}
  else{const lt=r[0]<e.late*.6;i=lt?m.s+11+r[1]*40:m.s-12+r[1]*21;o=m.e+2+r[2]*25;if(lt&&r[5]<.75)o=Math.max(o,i+602+r[2]*20);
   if(e.ot&&G.otCO&&r[3]>.66){if(r[4]>.6)return [{i,o},{i:o+50+r[5]*25,o:o+50+r[5]*25+300+r[2]*330}];o+=120+r[4]*520}}}
 else{const mx=t2m(sh.maxIn);i=r[0]<e.late*.6?mx+1+r[1]*(sh.graceDays?24:30):m.s-6+r[1]*(mx-m.s);o=Math.max(i,m.s)+sh.req*60+2+r[2]*35-(r[3]<.06?40+r[4]*60:0)}
 if(f==='G'&&sh.maxIn){i=t2m(sh.maxIn)+2+r[1]*7;o=i+sh.req*60+3+r[2]*20}
 if(f==='LT'&&sh.maxIn){i=t2m(sh.maxIn)+14+r[1]*20;o=i+sh.req*60+r[2]*20}
 if(f==='HD'){o=Math.max(i,m.s)+(sh.half+0.6+r[4])*60}
 if(f==='SH'){o=Math.max(i,m.s)+(sh.half-1.2)*60}
 if(f==='MP')return [{i:Math.round(i),o:null}];
 return [{i:Math.round(i),o:Math.round(o)}]}

/* ---------- ATTENDANCE ENGINE ---------- */
function leaveOn(empId,ds){return LEAVES.find(l=>l.emp===empId&&l.status==='Approved'&&l.type!=='WFH'&&l.from<=ds&&l.to>=ds)}
function wfhOn(empId,ds){return LEAVES.find(l=>l.emp===empId&&l.status==='Approved'&&l.type==='WFH'&&l.from<=ds&&l.to>=ds)}
/* NO-FAKE-ATTENDANCE FIX (item C2, 2026-12, direct instruction, live incident
   AR000356) - the synthetic session generator (genSes, below) exists so the
   OWNER'S OWN pure demo/preview source always looks populated when browsing
   any past cycle, even with zero real punches. The server-side bridge
   (apBridgeService.js's buildTemplatedEngineScript) injects POLICY.realData=
   true for EVERY real, authenticated employee session - this must NEVER
   fall through to genSes for a working day with no real punch: a real
   employee's genuinely-empty Oct/Nov history was showing as a fully
   populated "23 Present" cycle before this fix, because POLICY.realData
   didn't exist yet to gate it. POLICY.attendanceStartDate (also real-
   bridged, AP_ATTENDANCE_START_DATE) additionally distinguishes "genuinely
   absent" from "attendance wasn't tracked yet" for a working day before the
   company's own pilot/go-live date - see the 'NR' status below. */
function getDaysRaw(empId,ck){
 const c=cyc(ck),e=emp(empId),R=rngF(e.seed*1000+c.i),out=[];const ctx={graceUsed:0,graceAttempts:0};
 for(let d=new Date(c.start);d<=c.end;d=addD(d,1)){
  const ds=ymd(d),dw=d.getDay(),sh=shiftOf(d,empId);const re=R(),rs=R();
  const o={date:ds,dow:dw,shift:sh.code,grp:sh.grp,gs:!!sh.graceDays,status:'P',inM:null,outM:null,hrs:0,late:false,lateMin:0,early:false,earlyMin:0,ot:0,co:0,coWhy:'',grace:false,lateMark:false,ses:[],reqOut:null,halfOut:null,graceAttempts:0,veryLate:false,impossibleFullDay:false,forcedHalfDay:false,why:[],note:'',lt:null,lses:null,src:'Face',geo:Math.round(10+re*90),coAdj:0};
  const lv=leaveOn(empId,ds),wf=wfhOn(empId,ds);
  const real=PUNCHES.some(p=>p.emp===empId&&sdOf(p)===ds);
  if(lv&&lv.ses==='full'&&!sh.off){o.status='L';o.lt=lv.type;o.note=LT[lv.type].name;o.why=[`Approved ${LT[lv.type].name} — On Leave (${lv.type}), excluded from LOP`];out.push(o);continue}
  if(d>TODAY&&!real){o.status=sh.off?(sh.hol?'H':'WO'):'F';o.note=sh.hol?HOL[ds]:sh.off?'Weekly off':'';out.push(o);continue}
  let ses;
  if(real){ses=punchSes(empId,ds);o.src='Face match + GPS';const ps=PUNCHES.filter(p=>p.emp===empId&&sdOf(p)===ds);if(ps[0]&&ps[0].dist!=null)o.geo=ps[0].dist}
  else if(+d===+TODAY&&empId===ME)ses=[];
  else if(sh.off){ses=((WORKOFF[empId]||{})[ds]||[]).map(x=>({i:x[0],o:x[1]}))}
  else if(POLICY.realData){ses=[]}
  else{let f=(FORCED[empId]||{})[ds];if(!f&&empId!=='ALC1042'){if(rs<.025)f='A';else if(rs<.05)f='MP';else if(rs<.065)f='HD'}ses=genSes(e,sh,ds,R,f);if(rs>.88)o.src='Mobile (Geo)'}
  o.ses=ses;if(ses.length){o.inM=ses[0].i;const lo=[...ses].reverse().find(x=>x.o!=null);o.outM=lo?lo.o:null}
  /* today / still-running shift */
  const live=(+d===+TODAY||(sh.overnight&&+d===+addD(TODAY,-1)));
  if(live&&!sh.off){const nowM=Math.floor((new Date()-pd(ds))/60000);const openNow=ses.length&&ses[ses.length-1].o==null;const m=shMin(sh);
   if(!ses.length){o.status='F';o.note='Not punched yet';o.why=['No punch yet today'];if(lv&&lv.ses!=='full'){o.lt=lv.type;o.lses=lv.ses}out.push(o);continue}
   if(openNow||(+d===+TODAY&&!real&&empId!==ME)){const ev=evalDay(empId,ds,ses.map(x=>({i:x.i,o:x.o==null?Math.max(x.i,nowM):x.o})),{graceUsed:ctx.graceUsed,graceAttempts:ctx.graceAttempts});
    o.status='IN';o.note='Working now';o.late=ev.late;o.lateMin=ev.lateMin;o.grace=ev.grace;o.lateMark=ev.lateMark;o.reqOut=ev.reqOut;o.halfOut=ev.halfOut;o.graceAttempts=ev.graceAttempts;o.veryLate=ev.veryLate;o.impossibleFullDay=ev.impossibleFullDay;o.forcedHalfDay=ev.forcedHalfDay;o.hrs=ev.work;o.why=['Shift in progress — status is finalised after OUT punch',...ev.why.filter(w=>/^IN /.test(w))];
    if(ev.grace)ctx.graceUsed++;ctx.graceAttempts=ev.graceAttempts;out.push(o);continue}}
  const ev=evalDay(empId,ds,ses,ctx);
  Object.assign(o,{status:ev.status,hrs:ev.work,late:ev.late,lateMin:ev.lateMin,grace:ev.grace,lateMark:ev.lateMark,ot:ev.ot,co:ev.co,coWhy:ev.coWhy,reqOut:ev.reqOut,halfOut:ev.halfOut,graceAttempts:ev.graceAttempts,veryLate:ev.veryLate,impossibleFullDay:ev.impossibleFullDay,forcedHalfDay:ev.forcedHalfDay,why:ev.why});
  if(POLICY.realData&&POLICY.attendanceStartDate&&!real&&!sh.off&&ds<POLICY.attendanceStartDate){o.status='NR';o.late=false;o.lateMark=false;o.grace=false;o.hrs=0;o.ot=0;o.co=0;o.note='No attendance records before '+fd(POLICY.attendanceStartDate);o.why=['No attendance records before '+fd(POLICY.attendanceStartDate)+' — tracking had not started yet.']}
  if(sh.off){o.note=sh.hol?HOL[ds]:'Weekly off'}
  if(lv&&lv.ses!=='full'&&!sh.off){o.lt=lv.type;o.lses=lv.ses;const hl=(lv.ses==='h1'?'1st':'2nd')+' half '+lv.type;
   if(o.status==='HD'||o.status==='MP'){o.status='P';o.note='½ day worked + '+hl;o.why.push(`Approved ${hl} covers the other half → Present (paid)`)}
   else if(o.status==='A'){o.status='HD';o.note='Absent half covered by '+hl;o.why.push(`Approved ${hl} → 0.5 paid, 0.5 LOP`)}
   else o.note=hl}
  if(wf&&!sh.off){o.src=real?'Face match + GPS · WFH':'Approved WFH';const hw=wf.ses==='full'?'':(wf.ses==='h1'?'1st':'2nd')+' half ';
   if(wf.ses==='full'){o.status='WFH';o.late=false;o.lateMark=false;o.grace=false;o.note='WFH day';o.why.push('Approved full-day WFH → counted as 1 Present day (paid)')}
   else if(lv&&lv.ses!=='full'){o.status='WFH';o.split={WFH:.5,L:.5};o.late=false;o.lateMark=false;o.grace=false;o.note='½ WFH + ½ '+lv.type;o.why.push(`Approved ${hw}WFH + approved ½ ${LT[lv.type].name} → 0.5 Present + 0.5 Leave (paid)`)}
   else if(o.status==='HD'){o.status='P';o.note='½ day + '+hw+'WFH';o.why.push(`Approved ${hw}WFH covers the other half → Present (paid)`)}
   else if(o.status==='A'||o.status==='MP'){o.status='HD';o.late=false;o.lateMark=false;o.note=hw+'WFH · other half absent';o.why.push(`Approved ${hw}WFH → 0.5 Present (paid), other half 0.5 LOP`)}
   else o.note=(o.note?o.note+' · ':'')+hw+'WFH'}
  if(wf&&sh.off){const wc=wf.ses==='full'?1:0.5,kind=sh.hol?'holiday':'weekly off';o.note=(sh.hol?HOL[ds]:'Weekly off')+' · WFH';
   if(wc>=o.co){o.co=wc;o.coWfh=wf.id;o.coWhy=`Approved ${wf.ses==='full'?'full-day':'½-day'} WFH on ${kind}`}
   o.why.push(`Approved ${wf.ses==='full'?'full-day':'½-day'} WFH on ${kind} → ${wc} Comp-off auto-credited`)}
  out.push(o)}
 return out}

/* ---------- COMP-OFF LEDGER (auto credit · HOD approval · expiry · FIFO use) ---------- */
function coExpiry(empId,ds){const v=rv(ds).GRP[asgOf(empId,ds).grp].coValid;const d=pd(ds);if(v==='month')return ymd(new Date(d.getFullYear(),d.getMonth()+1,0));if(v==='cycle')return ymd(cycleEnd(ds));return ymd(addD(d,+v||30))}
function coLedger(empId){const cr=[];
 CYCLES.forEach(c=>getDaysRaw(empId,c.key).forEach(d=>{if(d.co>0){const k=empId+'|'+d.date;let ap=COAPP[k];
  if(!ap&&d.coWfh){const w=LEAVES.find(l=>l.id===d.coWfh),t=w&&[...(w.trail||[])].reverse().find(x=>x.s==='Approved');ap={st:'Approved',by:t?t.by:l1Name(empId),on:t?t.t:fd(d.date),wfh:true}}
  if(!ap){const auto=Math.round((TODAY-pd(d.date))/864e5)>=4;ap=auto?{st:'Approved',by:l1Name(empId),on:ymd(addD(pd(d.date),1))}:{st:'Pending'}}
  cr.push({key:k,emp:empId,date:d.date,days:d.co,why:d.coWhy,exp:coExpiry(empId,d.date),st:ap.st,by:ap.by,on:ap.on,rem:ap.st==='Approved'?d.co:0,used:0})}}));
 cr.sort((a,b)=>a.exp.localeCompare(b.exp)||a.date.localeCompare(b.date));
 const ev=[];LEAVES.filter(l=>l.emp===empId&&l.type==='CO'&&['Approved','Pending'].includes(l.status)).forEach(l=>{for(let d=pd(l.from);d<=pd(l.to);d=addD(d,1)){const ds=ymd(d);if(shiftOf(d,empId).off)continue;ev.push({ds,need:l.ses==='full'?1:0.5,kind:l.status==='Approved'?'leave':'pending',id:l.id})}});
 CYCLES.forEach(c=>getDaysRaw(empId,c.key).forEach(d=>{if((d.status==='A'||d.status==='MP')&&pd(d.date)<TODAY&&rv(d.date).GRP[d.grp].coAutoAdj)ev.push({ds:d.date,need:d.status==='MP'?(rv(d.date).GRP[d.grp].pxLop??1):1,kind:'adj'})}));
 ev.sort((a,b)=>a.ds.localeCompare(b.ds)||(a.kind==='adj')-(b.kind==='adj'));
 const use=[];ev.forEach(x=>{let need=x.need,got=0;for(const c of cr){if(need<=0)break;if(c.rem<=0||c.date>=x.ds||c.exp<x.ds)continue;const t=Math.min(c.rem,need);c.rem-=t;c.used+=t;need-=t;got+=t}
  if(x.kind!=='adj'||got>0)use.push({...x,got,short:x.need-got})});
 const td=ymd(TODAY);let avail=0,lapsed=0,pendAp=0,earned=0;cr.forEach(c=>{earned+=c.days;if(c.st==='Pending')pendAp+=c.days;if(c.st==='Approved'){if(c.exp<td)lapsed+=c.rem;else avail+=c.rem}});
 return {cr,use,avail,lapsed,pendAp,earned,usedLeave:use.filter(u=>u.kind==='leave').reduce((a,u)=>a+u.got,0),usedAdj:use.filter(u=>u.kind==='adj').reduce((a,u)=>a+u.got,0),reserved:use.filter(u=>u.kind==='pending').reduce((a,u)=>a+u.got,0)}}
function getDays(empId,ck){const days=getDaysRaw(empId,ck);if(days.some(d=>rv(d.date).GRP[d.grp].coAutoAdj)){const L=coLedger(empId);days.forEach(d=>{const u=L.use.find(x=>x.kind==='adj'&&x.ds===d.date);if(u&&u.got){d.coAdj=u.got;d.note='Absent adjusted with Comp-off';d.why=[...d.why,`Payroll auto-adjusted ${u.got} approved Comp-off against this absent day`]}})}return days}
function summ(days){
 const s={total:days.length,WFH:0,P:0,HD:0,A:0,MP:0,L:0,LWP:0,WO:0,H:0,F:0,IN:0,NR:0,TR:0,late:0,lateAny:0,lateMin:0,early:0,earlyMin:0,ot:0,co:0,graceUsed:0,lateMarks:0,coAdj:0,inSum:0,inN:0,hSum:0,hN:0,byType:{}};
 days.forEach(d=>{if(d.split){Object.entries(d.split).forEach(([k,v])=>s[k]=(s[k]||0)+v);if(d.split.L)s.byType[d.lt]=(s.byType[d.lt]||0)+d.split.L}else{s[d.status]=(s[d.status]||0)+1;if(d.status==='L')s.byType[d.lt]=(s.byType[d.lt]||0)+1}
  if(d.late&&['P','HD','IN','WFH'].includes(d.status)){s.lateAny++;if(!d.gs){s.late++;s.lateMin+=d.lateMin}}
  if(d.lateMark&&['P','HD','IN','WFH'].includes(d.status))s.lateMarks++;
  if(d.grace)s.graceUsed++;
  if(d.inM!=null&&!['WO','H'].includes(d.status)&&['P','HD','IN','MP','WFH'].includes(d.status)){s.inSum+=d.inM;s.inN++}
  if(d.hrs>0&&!['WO','H'].includes(d.status)){s.hSum+=d.hrs;s.hN++}s.ot+=d.ot;s.co+=d.co;s.coAdj+=d.coAdj||0});
 s.grp=days[0]?days[0].grp:'HO';const lp=days[0]?+(rv(days[days.length-1].date).GRP[s.grp]||{}).latePer||0:0;s.latePer=lp;
 s.lateDed=lp?Math.floor(s.lateMarks/lp):0;s.latePen=s.lateDed;
 const pxv=days[0]?(rv(days[days.length-1].date).GRP[s.grp]||{}).pxLop:1;s.pxLop=pxv==null?1:+pxv;s.mpLop=s.MP*s.pxLop;
 s.lop=Math.max(0,s.A+s.mpLop-s.coAdj)+s.HD*0.5+s.lateDed;
 s.payable=s.total-s.lop;
 s.worked=s.P+s.HD+s.IN+s.MP+s.WFH;
 s.avgIn=s.inN?s.inSum/s.inN:null;s.avgH=s.hN?s.hSum/s.hN:0;
 s.punct=s.worked?Math.round((s.worked-s.lateAny)/s.worked*100):100;
 const base=s.total-s.WO-s.H-s.F-s.NR;s.attPct=base?Math.round((s.P+s.HD*0.5+s.L+s.IN+s.WFH)/base*100):100;
 return s}
const CODE=d=>d.status==='L'?d.lt:d.coAdj?'CO adj':d.status==='MP'?'PX':d.status;
/* ---------- LEAVE WINDOW (25th–24th cycle · hard lock after 24th 23:59:59) ---------- */
function cycleEnd(ds){const d=typeof ds==='string'?pd(ds):ds;return d.getDate()>=25?new Date(d.getFullYear(),d.getMonth()+1,24):new Date(d.getFullYear(),d.getMonth(),24)}
const isLocked=ds=>TODAY>cycleEnd(ds);

/* ================= WORKFLOW ================= */
const needsHR=(k,x)=>!l1Of(x.emp);
const approverOf=empId=>{const h=l1Of(empId);return h?h.name+' (HOD)':'HR'};
function lvLocked(l){for(let d=pd(l.from);d<=pd(l.to);d=addD(d,1))if(isLocked(ymd(d)))return true;return false}
function lvShort(l){if(l.type==='WFH')return 0;if(l.type==='CO'){const L=coLedger(l.emp);return L.use.filter(u=>u.id===l.id).reduce((a,u)=>a+u.short,0)}const b=balances(l.emp)[l.type];return Math.max(0,r1(l.days-b.bal))}
function coAct(key,st){const [eid,ds]=key.split('|');COAPP[key]={st,by:uname(),on:ymd(TODAY)};log(`Comp-off credit of ${emp(eid).name} for ${fd(ds)} ${st.toLowerCase()}`);toast(st==='Approved'?'Comp-off credit approved — added to balance':'Comp-off credit rejected');render()}
function pendingCO(team){const out=[];team.forEach(e=>coLedger(e.id).cr.filter(c=>c.st==='Pending').forEach(c=>out.push(c)));return out}
function allReq(){return [...LEAVES.map(l=>({k:'L',id:l.id,type:l.type==='WFH'?'WFHApply':'LeaveApply',label:LT[l.type].name+(l.ses&&l.ses!=='full'?' (½)':''),emp:l.emp,date:l.from,to:l.to,days:l.days,status:l.status,reason:l.reason,applied:l.applied,trail:l.trail,obj:l})),

 ]}
/* reports also cover Outdoor Duty requests (approved/rejected by HR on the HR desk, not via act()) */
function repReq(){return [...allReq(),
 ...ODR.map(r=>({k:'O',id:r.id,type:'ODApply',label:'Outdoor Duty · '+r.duty,emp:r.emp,date:r.from,to:r.to,days:Math.round((pd(r.to)-pd(r.from))/864e5)+1,status:r.status,reason:r.place+' — '+r.reason+(r.status==='Approved'&&(r.apFrom!==r.from||r.apTo!==r.to)?` (approved ${fd(r.apFrom)} – ${fd(r.apTo)})`:'')+(r.remark?' · HR: '+r.remark:''),applied:(r.reqOn||'').slice(0,10),trail:[tr('Requested',emp(r.emp).name,fd((r.reqOn||'').slice(0,10)))].concat(r.by?[tr(r.status,r.by,fd(r.on))]:[]),obj:r}))
 ]}
// AttendX Web Push PWA deep-link (2026-12, Owner review fix) - "Request
// decided" notifications used to just land on the generic My Requests
// list (go('leave')); the Owner wants the tap to open THAT SPECIFIC
// request's own detail instead. Reuses mList()'s existing per-request
// card markup (the SAME rendering "My leave & WFH history" already shows
// for every request) inside the existing modal sheet (openM/closeM) -
// never a new, bespoke detail view. meta.id is the real request id (see
// pushService.notifyRequestDecided's own `id` field, added alongside this
// fix) - a comp-off CREDIT decision (the OT auto-credit ledger, decided
// via a separate empCode+date route, never a LEAVES row) carries no `id`
// and falls back to the plain list exactly as before this fix (that
// ledger row is already fully visible inline on the SAME "My leave & WFH
// history" card, nothing hidden behind a further click there either).
function openPushRequestDetail(meta) {
  meta = meta || {};
  go('leave');
  if (meta.id == null) return;
  const k = meta.type === 'OUTDOOR' ? 'O' : 'L';
  const match = repReq().find((r) => r.k === k && r.emp === ME && String(r.id) === String(meta.id));
  if (!match) return;
  openM(mList([match]));
}
const reqChip=s=>`<span class="c ${s==='Approved'?'ok':s==='Rejected'?'bad':s==='Cancelled'?'grey':s==='Forwarded'?'info':s==='Review'?'pur':'warn'}">${s}</span>`;
const trailH=t=>t&&t.length?`<div class="trail">${t.map(x=>`<span>${x.s} · ${x.by} · ${x.t}</span>`).join(' → ')}</div>`:'';
// Manager panel (2026-12) - optional 4th `remark` param, additive/backward
// compatible (every existing call site - HR console's own Approve/Review/
// Reject buttons - omits it and behaves byte-for-byte as before). Section
// F requires a reason on Send-back/Reject; the manager-mode UI (mgrDecide
// below) is the only caller that ever passes one, via act(k,id,st,remark).
function act(k,id,st,remark){const o=LEAVES.find(x=>String(x.id)===String(id));if(!o)return;const by=uname();
 if(st==='Approved'&&o.type!=='WFH'&&lvLocked(o)){toast('🔒 Cycle closed on '+fdy(cycleEnd(o.from))+' — these dates are locked and stay Absent / LOP');return}
 if(st==='Approved'){const sh=lvShort(o);if(sh>0){toast(`Insufficient ${o.type} balance — short by ${sh} day(s). Balance can't go negative.`);return}}
 o.status=st;o.trail=o.trail||[];const trEntry=tr(st==='Review'?'Sent back for review':st,by,fd(TODAY));if(remark)trEntry.remark=remark;o.trail.push(trEntry);
 log(`${st} ${LT[o.type].name} of ${emp(o.emp).name} (${fd(o.from)}${o.to!==o.from?'–'+fd(o.to):''})`);
 toast(st==='Review'?'Sent back to employee for clarification':st==='Approved'?(o.type==='WFH'?'WFH approved ✔':'Approved ✔ · balance deducted · day marked On Leave ('+o.type+')'):'Rejected · balance unchanged · day stays as per punches');render()}
function resubmit(k,id){const o=k==='L'?LEAVES.find(x=>String(x.id)===String(id)):REGS.find(x=>String(x.id)===String(id));o.status='Pending';o.trail.push(tr('Resubmitted',emp(ME).name,fd(TODAY)));log('Resubmitted request #'+id,emp(ME).name);toast('Resubmitted to manager');render()}
function cancelReq(k,id){const o=k==='L'?LEAVES.find(x=>String(x.id)===String(id)):REGS.find(x=>String(x.id)===String(id));o.status='Cancelled';o.trail.push(tr('Cancelled',emp(ME).name,fd(TODAY)));log('Cancelled request #'+id,emp(ME).name);toast('Request cancelled');render()}

/* ================= PAYROLL ENGINE ================= */
function wbPT(g){return g<=10000?0:g<=15000?110:g<=25000?130:g<=40000?150:200}
function pay(e,ck){
 const days=getDays(e.id,ck),s=summ(days);const basic=e.gross*.5,flexi=e.gross*.5,ratio=s.payable/s.total;
 const eB=basic*ratio,eF=flexi*ratio,otRate=0,otAmt=0;
 const earned=eB+eF+otAmt;const pfW=Math.min(eB,POLICY.pfCeiling);const pf=Math.round(pfW*POLICY.pfRate/100);
 const esiOn=e.gross<=POLICY.esicLimit;const esic=esiOn?Math.ceil(earned*POLICY.esicEE/100):0;const esicER=esiOn?Math.ceil(earned*POLICY.esicER/100):0;
 const pt=wbPT(earned),tds=e.tds||0;const ded=pf+esic+pt+tds;const net=earned-ded;
 const eps=Math.round(Math.min(pfW,15000)*8.33/100),epf=pf-eps;
 const R=rngF(e.seed*7);const last=Math.round(net*(0.93+R()*0.12));
 return {e,s,basic,flexi,eB,eF,otAmt,otRate,earned,pfW,pf,eps,epf,esic,esicER,pt,tds,ded,net,ctcER:pf+esicER,last}}

/* ================= CHARTS ================= */
function barChart(data,o={}){const w=o.w||640,h=o.h||210,pl=34,pb=24,pt=12,pr=8;const mx=o.max||(Math.max(...data.map(d=>d.v),o.ref||0)*1.15)||1;
 const bw=(w-pl-pr)/Math.max(1,data.length),ih=h-pb-pt;const y=v=>pt+ih-(v/mx)*ih;let s=`<svg viewBox="0 0 ${w} ${h}" class="chart">`;
 for(let i=0;i<=4;i++){const v=mx*i/4,yy=y(v);s+=`<line x1="${pl}" x2="${w-pr}" y1="${yy}" y2="${yy}" stroke="#edf0f5"/><text x="${pl-5}" y="${yy+3}" font-size="9.5" fill="#8a94a3" text-anchor="end">${o.fmt?o.fmt(v):r1(v)}</text>`}
 const every=Math.ceil(data.length/16);
 data.forEach((d,i)=>{const x=pl+i*bw+bw*.17,bh=Math.max(0,ih-(y(d.v)-pt));s+=`<rect x="${x}" y="${y(d.v)}" width="${bw*.66}" height="${bh}" rx="2.5" fill="${d.c||'var(--teal)'}"><title>${d.t||d.l+': '+r1(d.v)}</title></rect>`;
  if(i%every===0)s+=`<text x="${x+bw*.33}" y="${h-8}" font-size="9.5" fill="#8a94a3" text-anchor="middle">${d.l}</text>`});
 if(o.ref!=null){const yy=y(o.ref);s+=`<line x1="${pl}" x2="${w-pr}" y1="${yy}" y2="${yy}" stroke="var(--gold)" stroke-dasharray="5 4" stroke-width="1.5"/><text x="${w-pr}" y="${yy-4}" font-size="10" fill="#9a7a00" text-anchor="end">${o.refL||''}</text>`}
 return s+'</svg>'}
function lineChart(data,o={}){const w=o.w||640,h=o.h||210,pl=40,pb=24,pt=12,pr=10;const vals=data.map(d=>d.v);const mn=o.min!=null?o.min:Math.min(...vals),mx=o.max!=null?o.max:Math.max(...vals);
 const ih=h-pb-pt,iw=w-pl-pr;const y=v=>pt+ih-((v-mn)/(mx-mn||1))*ih;const x=i=>pl+(data.length<2?iw/2:i*iw/(data.length-1));let s=`<svg viewBox="0 0 ${w} ${h}" class="chart">`;
 for(let i=0;i<=4;i++){const v=mn+(mx-mn)*i/4,yy=y(v);s+=`<line x1="${pl}" x2="${w-pr}" y1="${yy}" y2="${yy}" stroke="#edf0f5"/><text x="${pl-5}" y="${yy+3}" font-size="9.5" fill="#8a94a3" text-anchor="end">${o.fmt?o.fmt(v):r1(v)}</text>`}
 if(o.ref!=null){const yy=y(o.ref);s+=`<rect x="${pl}" y="${pt}" width="${iw}" height="${Math.max(0,yy-pt)}" fill="rgba(210,59,59,.05)"/><line x1="${pl}" x2="${w-pr}" y1="${yy}" y2="${yy}" stroke="var(--bad)" stroke-dasharray="5 4"/><text x="${w-pr}" y="${yy-4}" font-size="10" fill="var(--bad)" text-anchor="end">${o.refL||''}</text>`}
 s+=`<polyline points="${data.map((d,i)=>x(i)+','+y(d.v)).join(' ')}" fill="none" stroke="var(--navy)" stroke-width="2"/>`;
 const every=Math.ceil(data.length/14);
 data.forEach((d,i)=>{s+=`<circle cx="${x(i)}" cy="${y(d.v)}" r="3.6" fill="${d.c||'var(--navy)'}" stroke="#fff" stroke-width="1.2"><title>${d.t||''}</title></circle>`;if(i%every===0)s+=`<text x="${x(i)}" y="${h-8}" font-size="9.5" fill="#8a94a3" text-anchor="middle">${d.l}</text>`});
 return s+'</svg>'}
function donut(segs,center,sub){const tot=segs.reduce((a,b)=>a+b.v,0)||1;let a0=-Math.PI/2,s=`<svg viewBox="0 0 200 200" class="chart" style="max-width:190px;margin:auto">`;const R=80,r=54;
 segs.filter(g=>g.v>0).forEach(g=>{const a1=a0+g.v/tot*Math.PI*2-0.0001;const L=a1-a0>Math.PI?1:0;const p=(rad,a)=>[100+rad*Math.cos(a),100+rad*Math.sin(a)];const[x0,y0]=p(R,a0),[x1,y1]=p(R,a1),[x2,y2]=p(r,a1),[x3,y3]=p(r,a0);
  s+=`<path d="M${x0},${y0} A${R},${R} 0 ${L} 1 ${x1},${y1} L${x2},${y2} A${r},${r} 0 ${L} 0 ${x3},${y3}Z" fill="${g.c}"><title>${g.l}: ${g.v}</title></path>`;a0=a1+0.0001});
 s+=`<text x="100" y="98" text-anchor="middle" font-size="26" font-weight="700" fill="var(--navy)">${center}</text><text x="100" y="118" text-anchor="middle" font-size="11" fill="#8a94a3">${sub}</text></svg>`;
 return s+`<div class="legend" style="justify-content:center">${segs.filter(g=>g.v>0).map(g=>`<span><i style="background:${g.c}"></i>${g.l} <b>${g.v}</b></span>`).join('')}</div>`}

/* ================= SHARED UI ================= */
const SC={P:'var(--ok)',L:'var(--info)',A:'var(--bad)',LWP:'#b8336a',HD:'var(--warn)',MP:'var(--pur)',WFH:'#0e7c66',WO:'#c3cad5',H:'var(--gold)',F:'#e6e9ee',IN:'var(--teal)',NR:'#9aa3b2'};
const SN={P:'Present',L:'Paid Leave',A:'Absent',LWP:'LWP',HD:'Half Day',MP:'Single Punch (PX)',WFH:'Work From Home',WO:'Weekly Off',H:'Holiday',F:'Upcoming',IN:'In Office',NR:'No attendance records'};
const stChip=s=>{const m={P:'ok',L:'info',A:'bad',LWP:'bad',HD:'warn',MP:'pur',WFH:'ok',WO:'grey',H:'warn',F:'grey',IN:'teal',NR:'grey'};return `<span class="c ${m[s]}">${SN[s]}</span>`};
const legend=()=>`<div class="legend">${['P','WFH','L','HD','A','MP','WO','H','IN','F'].map(k=>`<span><i class="s-${k}" style="background:${k==='F'?'#fafbfd':''}"></i>${SN[k]}</span>`).join('')}<span><span class="late-dot"></span>Late / Half day after grace</span><span><span class="early-dot"></span>Grace used</span><span><b style="color:var(--pur)">+CO</b> Comp-off earned</span></div>`;
function calendar(days,onclick){const first=pd(days[0].date).getDay();let h='<div class="cal">'+DOW.map(d=>`<div class="dh">${d}</div>`).join('');
 for(let i=0;i<first;i++)h+='<div class="cell blank"></div>';
 days.forEach((d,ix)=>{const dt=pd(d.date);h+=`<div class="cell s-${d.status}" onclick="${onclick}('${d.date}')"><div class="dn">${dt.getDate()}</div><div class="st">${d.coAdj?'CO':CODE(d)}</div><div class="mo">${MON[dt.getMonth()]}</div><div class="tm">${d.late?'<span class="late-dot"></span>':''}${d.grace?'<span class="early-dot"></span>':''}${d.co?'<b style="color:var(--pur)">+'+d.co+'CO </b>':''}${d.inM!=null?m2t(d.inM)+(d.outM!=null?' – '+m2t(d.outM):''):(d.status==='H'?d.note:'')}${d.hrs?'<br>'+hm(d.hrs):''}</div></div>`});
 return h+'</div>'+legend()}
function balances(empId){const used={},pend={};LEAVES.filter(l=>l.emp===empId).forEach(l=>{if(l.status==='Approved')used[l.type]=(used[l.type]||0)+l.days;if(['Pending','Forwarded','Review'].includes(l.status))pend[l.type]=(pend[l.type]||0)+l.days});
 const pr=PRIOR[empId]||{PL:2};const adj=t=>LADJ.filter(a=>a.emp===empId&&a.type===t).reduce((x,a)=>x+a.days,0);const b={};
 ['PL','ML','BL'].forEach(t=>{b[t]={cr:(t==='PL'?POLICY.plAnnual:0)+adj(t),prior:pr[t]||0,used:used[t]||0,pend:pend[t]||0};b[t].bal=r1(b[t].cr-b[t].prior-b[t].used);b[t].avail=r1(b[t].bal-b[t].pend)});
 const L=coLedger(empId);b.CO={cr:L.earned,prior:0,used:r1(L.usedLeave+L.usedAdj),pend:L.reserved,pendAp:L.pendAp,lapsed:L.lapsed,adj:L.usedAdj,bal:r1(L.avail+L.reserved),avail:r1(L.avail),L};
 b.LWP={used:0};return b}
function actionsFor(d){const a=[];if(isLocked(d.date)||d.coAdj)return a;if(d.status==='A'||d.status==='MP')a.push(['leave','Apply Leave']);if(d.status==='HD'&&!d.lt)a.push(['half','½-day Leave']);return a}
function actBtns(d){return actionsFor(d).map(x=>`<button class="btn sm" onclick="closeM();reqGo('${x[0]}','${d.date}')">${x[1]}</button>`).join(' ')}
function wfhUsed(empId,ym){return LEAVES.filter(l=>l.emp===empId&&l.type==='WFH'&&['Approved','Pending','Forwarded','Review'].includes(l.status)&&l.from.slice(0,7)===ym).reduce((a,l)=>a+(l.wdays??l.days),0)}
function reqGo(t,ds){S.lf=ds||null;S.lto=ds||null;S.lvCat=t==='wfh'?'W':'N';S.lvType=t==='wfh'?'WFH':'PL';S.lvSes=t==='half'?'h2':'full';go('leave')}
function dayModal(empId,ds){const d=getDays(empId,cycleOf(ds)).find(x=>x.date===ds);if(!d)return;const e=emp(empId);const sh=shiftOf(ds,empId);const V=rv(ds),G=V.GRP[sh.grp];
 const rule=sh.off?`${sh.hol?'Holiday':'Weekly off'} · Comp-off if worked ≥ ${G.offHalf}h (0.5) / ≥ ${G.offFull}h (1) · Approved WFH: ½-day = 0.5 / full = 1`:`${sh.maxIn?'Flexi IN '+sh.s+'–'+sh.maxIn:'Starts '+sh.s} · Full ≥ ${sh.req}h · Half ≥ ${sh.half}h · ${lateRuleTxt(rv(ds).SH[sh.code])}${G.otCO?' · OT after '+sh.e+' → Comp-off':''}`;
 openM(`<div class="hd"><div><h3 style="margin:0;color:var(--navy)">${DOWF[d.dow]}, ${fdy(ds)}</h3><div class="muted">${e.name} · ${G.name}</div></div>${stChip(d.status)}</div>
 <div class="kv"><span>Shift</span><b>${sh.hol?'Holiday · '+HOL[ds]:V.SH[sh.code]?sh.code+(sh.s?' ('+sh.s+'–'+sh.e+(sh.overnight?' +1':'')+')':'')+' · '+V.SH[sh.code].name:'WO · Weekly off'}</b>
 <span>Rule</span><b style="font-weight:500">${rule}</b>
 <span>Punches</span><b>${d.ses&&d.ses.length?d.ses.map(x=>m2t(x.i)+' → '+(x.o==null?'<span class="c pur">OUT missing</span>':m2t(x.o))).join('<br>'):'—'}</b>
 <span>Working hours</span><b>${d.hrs?hm(d.hrs):'—'}${d.reqOut!=null&&!sh.off&&d.status!=='L'?' <span class="muted" style="font-weight:500">· full day needed OUT ≥ '+m2t(d.reqOut)+'</span>':''}</b>
 ${d.late||d.grace?`<span>${d.gs?'Grace':'Late'}</span><b>${d.grace?'<span class="c warn">Grace occasion</span>':d.lateMark?'<span class="c bad">Late mark</span> '+d.lateMin+' min':d.gs?'<span class="c bad">Half Day (grace used up)</span>':'<span class="c bad">Late IN → Half day</span>'}</b>`:''}
 ${d.ot||d.co?`<span>OT / Comp-off</span><b>${d.ot?'OT '+hm(d.ot)+' · ':''}${d.co?'<span class="c pur">+'+d.co+' Comp-off earned</span>':'no Comp-off'}</b>`:''}
 <span>Source</span><b>${d.inM!=null?d.src+' · '+d.geo+' m from site pin':'—'}</b></div>
 ${d.why&&d.why.length?`<div class="note mt"><b>How this day was calculated</b><ul style="margin:6px 0 0 16px;padding:0">${d.why.map(w=>`<li>${w}</li>`).join('')}</ul></div>`:''}
 ${empId===ME&&myPunches(ds).length?`<h4 style="margin:14px 0 6px;color:var(--navy)">Live punch evidence</h4>${punchTable(myPunches(ds))}`:''}
 ${empId===ME&&isLocked(ds)&&['A','MP','HD'].includes(d.status)?`<div class="note b mt">🔒 Cycle closed on ${fdy(cycleEnd(ds))} — this date is locked and stays ${d.status==='HD'?'Half Day':'Absent'} / LOP permanently.</div>`:''}
 ${empId===ME&&actionsFor(d).length?`<div class="note w mt">Punch times can't be edited. Cover this day with a leave application before ${fdy(cycleEnd(ds))} 23:59.</div><div class="row mt">${actBtns(d)}</div>`:''}
 <div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="closeM()">Close</button></div>`)}
function dayME(ds){dayModal(ME,ds)}
function daysTo(){return Math.round((cycleEnd(TODAY)-TODAY)/864e5)}
function holModal(){openM(`<h3 style="margin:0 0 10px;color:var(--navy)">Holiday list 2026</h3><div class="tw"><table><thead><tr><th>Date</th><th>Day</th><th>Holiday</th></tr></thead><tbody>${Object.entries(HOL).sort().map(([d,n])=>`<tr style="${d<ymd(TODAY)?'opacity:.5':''}"><td>${fdy(d)}</td><td>${DOW[pd(d).getDay()]}</td><td><b>${n}</b></td></tr>`).join('')}</tbody></table></div><div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="closeM()">Close</button></div>`)}

const STATUS_RULES=()=>[
 [stChip('P'),"IN on time (or within grace) and worked ≥ the shift's full-day hours · hours are counted from shift start",'Paid','Shift → Full day hours, Max IN, Grace','sh'],
 [stChip('HD'),'Late IN on a shift whose late rule is "Half Day", or worked ≥ half-day hours but < full-day hours','0.5 LOP','Shift → Late rule, Grace, Half day hours','sh'],
 [stChip('A'),"No punch, or worked below the shift's half-day hours",'1 LOP','Shift → Half day hours','sh'],
 [stChip('MP'),"Only IN, no OUT — hours can't be computed",'As set in policy (default Absent · 1 LOP)','Policy → Single punch counts as','pol'],
 ['<span class="late-dot"></span>Late mark','Late IN on a shift whose late rule is "Late mark"','Every N marks in the cycle = 1 day Absent','Shift → Late rule & Grace · Policy → Late marks for 1 day Absent','both'],
 [stChip('L'),'HOD-approved PL / Comp-off / Marriage / Bereavement','Paid · excluded from LOP','Leave workflow',''],
 [stChip('WO')+' '+stChip('H'),"Weekly off / holiday — no present marking; work earns Comp-off as per the policy's off-day hours",'Paid','Policy → roster & off-day Comp-off · Holidays page','pol'],
 ['<span class="c pur">CO adj</span>',"Approved, unexpired Comp-off set against an absent day (policies with auto-adjust on)",'Paid','Policy → Auto-adjust Comp-off','pol']];
function statusRows(){return STATUS_RULES().map(r=>`<tr><td>${r[0]}</td><td style="white-space:normal">${r[1]}</td><td style="white-space:normal">${r[2]}</td></tr>`).join('')}
function statusBlock(){const rs=STATUS_RULES();const go2=k=>k==='sh'?`<button class="btn sm" onclick="scrollToId('shCard')">Edit shifts</button>`:k==='pol'?`<button class="btn sm" onclick="scrollToId('polCard')">Edit policies</button>`:k==='both'?`<button class="btn sm" onclick="scrollToId('shCard')">Shifts</button> <button class="btn sm" onclick="scrollToId('polCard')">Policies</button>`:'';
 return isM()?`<div class="hodl">${rs.map(r=>`<div class="hodr"><div class="row" style="justify-content:space-between;flex-wrap:nowrap">${r[0]}<b style="font-size:12px">${r[2]}</b></div><div style="font-size:12.5px">${r[1]}</div><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span class="muted" style="font-size:11.5px">Change: ${r[3]}</span><span style="flex:0 0 auto">${go2(r[4])}</span></div></div>`).join('')}</div>`
 :`<div class="tw"><table><thead><tr><th>Code</th><th>Rule</th><th>Payroll</th><th>Where to change</th></tr></thead><tbody>${rs.map(r=>`<tr><td>${r[0]}</td><td style="white-space:normal">${r[1]}</td><td style="white-space:normal">${r[2]}</td><td style="white-space:normal"><div class="muted" style="font-size:11.5px">${r[3]}</div>${go2(r[4])}</td></tr>`).join('')}</tbody></table></div>`}
function scrollToId(id){const e=document.getElementById(id);if(e)e.scrollIntoView({behavior:'smooth',block:'start'})}

function cycNav(dir){const i=CYCLES.findIndex(c=>c.key===S.cycle)+dir;if(i<0||i>=CYCLES.length)return;S.cycle=CYCLES[i].key;render()}
function cycleBar(){const i=CYCLES.findIndex(c=>c.key===S.cycle),c=CYCLES[i];const open=TODAY>=c.start&&TODAY<=c.end;const chev=d=>`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d?'M9 6l6 6-6 6':'M15 6l-6 6 6 6'}"/></svg>`;
 return `<div class="cycbar mb"><button aria-label="Previous pay cycle" ${i<=0?'disabled':''} onclick="cycNav(-1)">${chev(0)}</button><label><select onchange="S.cycle=this.value;render()">${CYCLES.map(x=>`<option value="${x.key}" ${x.key===S.cycle?'selected':''}>${x.label.split(' (')[0]}</option>`).join('')}</select><b>${c.label.split(' (')[0].replace(' cycle','')} pay cycle</b><small>${fd(c.start)} – ${fdy(c.end)} · ${open?'<span style="color:var(--teal)">● Open</span>':'🔒 Closed'}</small></label><button aria-label="Next pay cycle" ${i>=CYCLES.length-1?'disabled':''} onclick="cycNav(1)">${chev(1)}</button></div>`}

/* ================= VIEWS ================= */
const V={};
V.blueprint=()=>{
 const mods=[
 ['Face-match Punch','All',['Face registered once by HR · live face matched in ~1 s · no daily photo stored','Punch accepted only inside a registered office location — else "You are not in office registered location"','Time = current clock at capture (server time in production) — never typed','Photo stamped with time & location; record read-only for everyone']],
 ['Employee Self-Service','Employee',['Today in/out with punch photos, My Shift (next 7 days)','Row-wise action menu: Apply leave / ½-day leave','Requested proposals: Self / Reportee / Approved','Holidays & greetings (birthday, work anniversary)']],
 ['Leave Application (only request)','Employee',['PL & Comp-off — full / 1st half / 2nd half · WFH','Marriage (4 days, once) & Bereavement (4 days per event) — HR credits first','Every leave → HOD approval · balance can never go negative','Dates of a closed cycle (after 24th) are locked for ever']],
 ['HOD Workflow','Manager · HR',['Employee applies → Pending → department HOD','HOD approves → balance deducted, day = On Leave','HOD rejects → balance unchanged, day stays Absent / LOP','Comp-off credits also need HOD approval']],
 ['Shift Rules Engine','All',['HO: flexi 09:00–10:00, 8.5h (Sat 6.5h), 10-min grace 5×/month','Sales: flexi 09:30–10:30, 8.5h','Site: 08–18 day / 20–06 night, 10h duty, late marks 3 = 1 day','OT & Sunday / holiday work → auto Comp-off']],
 ['Manager & Org','Manager',['Reportee overview cards (Present/Absent/WO/Hol/Leave/Late/Early/Hours)','Organisation hierarchy: Level 1 · Self · Level −1','Live who-is-in board & team matrix','Periodic attendance card per reportee']],
 ['Reports & Exports','HR',['Report centre by request type, status, employee, date','Periodic Attendance Card — PDF export','CSV export everywhere']],
 ['Policy Engine & Payroll','HR',['Shift master per group, editable in Shift Rules','PL / Comp-off / Marriage / Bereavement rules','8-step payroll: Freeze → LOP → Earnings → PF/ESIC/PT → Approve → Bank file','Audit trail for every action']]];
 const cmp=[['Face-ID punch, shift codes HO / SAT / WO',1],['Status codes P, PX, A, WO, holiday list',1],['Leave apply: Normal / Special, Full / 1st half / 2nd half',1],['Multi-status workflow (Pending, Forwarded, Review, Approve, Reject)',1],['Reportee attendance overview & org hierarchy',1],['Report by request type / status',1],['Periodic attendance card (PDF)',1],['Birthday / work-anniversary greetings',1],
  ['Face match against one-time registration + GPS + current time, no daily photo',0],['Strict office geo-lock + Outdoor Access request on WhatsApp → HR approve / edit dates / reject, auto-expiry',0],['HR Desk: separate Leave, WFH & Outdoor Duty request sections',0],['No manual time edit / regularization for anyone — record locked',0],['Photo stamped with time & coordinates, punch audit report',0],['Personal analytics: trends, weekday pattern, team benchmark',0],['LOP & salary impact shown to employee in ₹',0],['Leave validation: balance never negative, cycle lock after 24th, team overlap',0],['Shift-wise rules: HO grace 5×, Sales flexi, Site late marks & OT Comp-off',0],['Payroll run linked to attendance (PF, ESIC, WB PT, bank file)',0],['Policy engine, WhatsApp greetings & audit trail',0]];
 const removed=['Single punch regularize (time entry)','Attendance apply (time entry)','Late-in / Early-out / Late-early regularize'];
 return `<div class="card mb" style="background:linear-gradient(135deg,var(--navy),#1d4a7d);color:#fff;border:0"><h3 style="color:var(--gold);font-size:18px">Advanced Attendance, Leave & Payroll — App Blueprint (v2)</h3>
 <div style="color:#c9d6ea;max-width:950px">Current ESS portal er sob kajer section, process ar logic ekhane same rakha hoyeche, tar upore advanced analytics, policy engine ar payroll jog kora hoyeche. Upore <b style="color:#fff">Employee / Manager / HR Admin</b> switch kore dekhun.</div></div>
 <div class="card mb"><h3>End-to-end process flow (monthly cycle 25th → 24th)</h3><div class="sub">Every step feeds the next; nothing is re-typed manually.</div>
 <div class="flow">${[['Daily','Face match + GPS + current-time punch (any shift)'],['Daily','Auto status: P / HD / A / PX · late mark · OT → Comp-off'],['Within cycle','Leave / WFH application from the day row'],['HOD','Approve / reject leave & Comp-off'],['HR','Credits ML / BL · runs payroll'],['24th','Attendance freeze'],['25th–27th','Exceptions & LOP'],['28th','Payroll + statutory'],['1st','Salary credit + payslips']].map((f,i,a)=>`<div class="fl ${i%2?'alt':''}"><b>${f[0]}</b>${f[1]}</div>${i<a.length-1?'<div class="arr">›</div>':''}`).join('')}</div></div>
 <div class="grid g4">${mods.map(m=>`<div class="mod"><span class="c teal who">${m[1]}</span><h4>${m[0]}</h4><ul>${m[2].map(x=>`<li>${x}</li>`).join('')}</ul></div>`).join('')}</div>
 <div class="grid g2 mt"><div class="card"><h3>Current ESS vs AttendX</h3><div class="sub">Current ESS column = what is visible from an employee login. <b>Removed by design:</b> ${removed.join(' · ')} — these let a time be typed in.</div><div class="tw"><table><thead><tr><th>Capability</th><th>Current ESS</th><th>AttendX</th></tr></thead><tbody>${cmp.map(c=>`<tr><td style="white-space:normal">${c[0]}</td><td>${c[1]?'<span class="yes">✓</span>':'<span class="nox">—</span>'}</td><td><span class="yes">✓</span>${c[1]?'':' <span class="c gold" style="background:#fff4dc;color:#9a7a00">New</span>'}</td></tr>`).join('')}</tbody></table></div></div>
 <div class="card"><h3>Status codes & payroll treatment</h3><div class="sub">As per Alcove HO, Site and Sales shift rules</div><div class="tw"><table><thead><tr><th>Code</th><th>Rule</th><th>Payroll</th></tr></thead><tbody>
 ${statusRows()}</tbody></table></div></div></div>`};

V.dashboard=()=>{if(isM())return mDash();
 const e=emp(ME),days=getDays(ME),s=summ(days),b=balances(ME);
 const sh=shiftOf(TODAY);
 const lopAmt=e.gross/s.total*s.lop;const kg=kpiGrp(s,b);
 const exc=CYCLES.slice(-2).flatMap(c=>getDays(ME,c.key)).filter(d=>actionsFor(d).length&&d.date<ymd(TODAY)).slice(-5);
 const R=allReq();const rp={self:R.filter(r=>r.emp===ME&&['Pending','Forwarded','Review'].includes(r.status)),reportee:R.filter(r=>inTeam(r.emp)&&r.status==='Pending'),approved:R.filter(r=>r.emp===ME&&r.status==='Approved').slice(-4)};
 const md=ymd(TODAY).slice(5);const bd=EMPS.filter(x=>x.dob.slice(5)===md),wa=EMPS.filter(x=>x.doj.slice(5)===md);
 const up=Object.entries(HOL).filter(([d])=>d>=ymd(TODAY)).sort().slice(0,3);
 return `${odaBanner()}<div class="grid g3 mb">
 ${todayCard()}
 <div class="card"><h3>Action needed</h3><div class="sub">Fix before cutoff · ${daysTo()} days left</div>
  ${exc.map(d=>`<div class="ins"><div class="ic" style="background:${d.status==='MP'?'var(--purl)':d.status==='A'?'var(--badl)':'var(--warnl)'};color:${d.status==='MP'?'var(--pur)':d.status==='A'?'var(--bad)':'#a86a00'}">${CODE(d)}</div><div style="flex:1"><b>${fd(d.date)} ${DOW[d.dow]}</b><div class="muted" style="font-size:12px">${SN[d.status]}${d.hrs?' · '+hm(d.hrs):''}</div></div><div>${actBtns(d)}</div></div>`).join('')||'<div class="note o">Nothing pending 🎉</div>'}</div></div>
 <div class="grid g6 mb">
  <div class="card kpi acc"><div class="l">Payable days</div><div class="v">${r1(s.payable)}<small class="muted" style="font-size:13px"> / ${s.total}</small></div><div class="d">${cyc().label.split('(')[0]}</div></div>
  <div class="card kpi"><div class="l">Present</div><div class="v">${s.P+s.IN}</div><div class="d">+ ${s.HD} HD · ${s.WFH} WFH</div></div>
  <div class="card kpi blue"><div class="l">Leave</div><div class="v">${s.L}</div><div class="d">${Object.entries(s.byType).map(([k,v])=>k+' '+v).join(' · ')||'none'}</div></div>
  <div class="card kpi red"><div class="l">LOP days</div><div class="v">${r1(s.lop)}</div><div class="d">${POLICY.payrollReady?'≈ '+inr(lopAmt)+' salary impact':'salary impact'}</div></div>
  ${kg.slice(0,2).map((k,n)=>`<div class="card kpi ${n?'acc':'gold'}"><div class="l">${k[0]}</div><div class="v">${k[1]}</div><div class="d">${k[2]}</div></div>`).join('')}
</div>
 <div class="grid g3 mb">
  <div class="card span2"><div class="hd"><div><h3>Attendance calendar</h3><div class="sub">Tap a day for punch details, geo log and the right request form</div></div><button class="btn sm" onclick="go('attendance')">View all</button></div>${calendar(days,'dayME')}</div>
  <div><div class="card mb"><div class="hd"><div><h3>Leave balance</h3><div class="sub">Available as of ${fd(TODAY)}</div></div><button class="btn sm t" onclick="go('leave')">Apply Leave</button></div>
   ${LTYPES.map(t=>`<div style="margin:9px 0"><div class="row" style="justify-content:space-between"><b style="font-size:12.5px">${LT[t].name}${LT[t].cat==='S'?' <span class="c grey">Special</span>':''}</b><span><b>${b[t].avail}</b><span class="muted"> ${t==='CO'?'available':'/ '+b[t].cr}</span></span></div><div class="bar"><i style="width:${t==='CO'?(b.CO.avail?100:0):b[t].cr?b[t].avail/b[t].cr*100:0}%;background:${LT[t].color}"></i></div>${t==='CO'&&b.CO.pendAp?`<div class="muted" style="font-size:11px">${b.CO.pendAp} earned · awaiting HOD approval</div>`:b[t].pend?`<div class="muted" style="font-size:11px">${b[t].pend} in approval</div>`:''}</div>`).join('')}</div>
  <div class="card"><h3>My Shift</h3><div class="sub">Next 7 days roster</div><div class="grid" style="grid-template-columns:repeat(4,1fr);gap:6px">${[1,2,3,4,5,6,7].map(i=>{const d=addD(TODAY,i),x=shiftOf(d);return `<div class="shiftd" style="${x.off?'background:var(--greyl)':''}"><b>${x.code}</b>${DOW[d.getDay()]} ${d.getDate()}<div class="muted" style="font-size:10px">${x.s?x.s+'–'+x.e:x.hol?HOL[ymd(d)]:'Weekly off'}</div></div>`}).join('')}</div></div></div></div>
 <div class="grid g3">${wProposals()}${wHolGreet()}
  <div class="card"><h3>Smart insights</h3><div class="sub">Auto-generated from your data</div>${insights(days,s,e).slice(0,4).join('')}</div></div>`};
function wProposals(){const R=allReq();const rp={self:R.filter(r=>r.emp===ME&&['Pending','Forwarded','Review'].includes(r.status)),reportee:R.filter(r=>inTeam(r.emp)&&r.status==='Pending'),approved:R.filter(r=>r.emp===ME&&r.status==='Approved').slice(-4)};
 return `<div class="card"><div class="hd"><div><h3>Requested proposals</h3></div><button class="btn sm" onclick="go('leave')">View all</button></div>
   <div class="seg mb">${[['self','Self'],['reportee','Reportee'],['approved','Approved']].map(t=>`<button class="${S.rpTab===t[0]?'on':''}" onclick="S.rpTab='${t[0]}';render()">${t[1]}</button>`).join('')}</div>
   ${rp[S.rpTab].map(r=>`<div class="ins"><div class="av" style="width:28px;height:28px;font-size:10.5px">${ini(emp(r.emp).name)}</div><div style="flex:1"><b style="font-size:12.5px">${r.label}</b> ${reqChip(r.status)}<div class="muted" style="font-size:11.5px">${emp(r.emp).name} · ${fd(r.date)}${r.to&&r.to!==r.date?'–'+fd(r.to):''}</div></div></div>`).join('')||`<div class="muted" style="font-size:12.5px">No requested proposal found</div>`}</div>`}
function wHolGreet(){const md=ymd(TODAY).slice(5);const bd=EMPS.filter(x=>x.dob.slice(5)===md),wa=EMPS.filter(x=>x.doj.slice(5)===md);const up=Object.entries(HOL).filter(([d])=>d>=ymd(TODAY)).sort().slice(0,3);
 return `<div class="card"><div class="hd"><div><h3>Holidays</h3></div><button class="btn sm" onclick="holModal()">View all</button></div>
   ${up.map(([d,n])=>`<div class="ins"><div class="ic" style="background:#fff7dd;color:#9a7a00">${pd(d).getDate()}</div><div><b>${n}</b><div class="muted" style="font-size:12px">${DOW[pd(d).getDay()]}, ${fdy(d)}</div></div></div>`).join('')}
   <h3 class="mt">Today 🎉</h3><div class="sub">${bd.length} Birthday · ${wa.length} Work anniversary</div>
   ${bd.map(x=>`<div class="ins"><div class="av" style="background:var(--gold);color:var(--navy)">${ini(x.name)}</div><div style="flex:1"><b>${x.name}</b><div class="muted" style="font-size:12px">🎂 Birthday · ${x.dept}</div></div>${wishBtn(x,'bday')}</div>`).join('')}
   ${wa.map(x=>`<div class="ins"><div class="av">${ini(x.name)}</div><div style="flex:1"><b>${x.name}</b><div class="muted" style="font-size:12px">🏆 ${TODAY.getFullYear()-+x.doj.slice(0,4)} years at Alcove</div></div>${wishBtn(x,'anniv')}</div>`).join('')}</div>`}

/* ---------- MOBILE VIEWS ---------- */
const MQ=window.matchMedia('(max-width:768px)');const isM=()=>MQ.matches;
const nowMin=()=>{const n=new Date();return n.getHours()*60+n.getMinutes()};
function mDash(){const e=emp(ME),days=getDays(ME),s=summ(days),b=balances(ME);
 const exc=CYCLES.slice(-2).flatMap(c=>getDays(ME,c.key)).filter(d=>actionsFor(d).length&&d.date<ymd(TODAY)).slice(-4).reverse();
 const qa=[['<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#0A3E6E" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>','Leave',"reqGo('leave')"],['<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#0072BC" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/></svg>','WFH',"reqGo('wfh')"],['<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#b7791f" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M9 15l2 2 4-4"/></svg>','Attendance',"go('attendance')"],['<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#6b4fbb" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17.5" rx="2.2"/><path d="M9 3.5V2.8h6v.7"/><path d="M8.5 9h7M8.5 12.5h7M8.5 16h4.5"/></svg>','Att. Card',"go('card')"],...(POLICY.payrollReady?[['₹','Payslip',"go('payslip')"]]:[]),['<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#2563c9" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16"/><path d="M7 16.5v-4M11 16.5v-7M15 16.5v-5.5M19 16.5V7"/><path d="M5 10.5l5-4 4 2.5 5.5-5"/></svg>','Analytics',"go('analytics')"],['<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#D7262E" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.4 5 5.6.8-4 3.9 1 5.5L12 14.6 7 17.2l1-5.5-4-3.9 5.6-.8z"/></svg>','Holidays','holModal()']];
 const t=todayState();const worked=t.worked;const ti=tInfo(t),sh=ti.sh;
 return `<div class="mhero"><div class="ax-orb ax-o3"></div><div class="ax-orb ax-o1"></div><div class="ax-orb ax-o2"></div><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div><div style="font-size:11.5px;color:#b9c8de">${DOWF[TODAY.getDay()]}, ${fdy(TODAY)}</div><b style="font-size:18px">Hi ${emp(ME).name.split(' ')[0]} <span class="wave">👋</span></b></div><span class="c" style="background:rgba(255,255,255,.14);color:#fff">${sh.code}${sh.s?' · '+sh.s+'–'+sh.e:''}</span></div>
 <button class="punch ${t.next?'':'done'} ${t.next==='IN'?'pin':''}" onclick="${t.next?`punchSheet('${t.next}')`:"toast('Check-in & check-out already marked — record locked')"}"><span class="pl">${t.next?`<svg class="pico" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10V6.5A2.5 2.5 0 0 1 6.5 4H10M22 4h3.5A2.5 2.5 0 0 1 28 6.5V10M28 22v3.5a2.5 2.5 0 0 1-2.5 2.5H22M10 28H6.5A2.5 2.5 0 0 1 4 25.5V22"/><circle cx="16" cy="12.5" r="3.6"/><path d="M9.5 23.5c.9-3.6 3.4-5.4 6.5-5.4s5.6 1.8 6.5 5.4"/></svg><b>${t.next==='IN'?'Check-in':'Check-out'}</b>`:'<b>✓</b><small>Day done</small>'}</span></button>
 <div class="mstat"><div><b>${t.i?m2t(t.inM):'--:--'}</b><span>CHECK-IN</span></div><div><b>${t.outM!=null?m2t(t.outM):'--:--'}</b><span>${ti.outLbl}</span></div><div><b>${t.i?hm(worked):'—'}</b><span>WORKED</span></div></div>
 ${ti.early?`<div class="hint-early">${ti.early}</div>`:''}
 ${t.ps.length?`<div class="row" style="justify-content:center;gap:10px;margin-top:12px;flex-wrap:wrap">${[t.i,t.o&&t.o.ts>t.i.ts?t.o:null].filter(Boolean).map(p=>`<span class="pchip" onclick="photoM('${p.id}')">${p.face?'<span class="ok">✓</span>':"•"} ${p.type===t.i.type&&p===t.i?'First check-in':'Last check-out'} ${tStr(p.ts)}</span>`).join('')}${t.ps.length>2?`<span class="pchip" onclick="punchLog()">${t.ps.length} punches ›</span>`:''}</div>`:''}
 </div>
 ${odaBanner()}<div class="card"><div class="qa">${qa.map(q=>`<a onclick="${q[2]}"><i>${q[0]}</i>${q[1]}</a>`).join('')}</div></div>
 <div class="sec">${cyc().label.split(' (')[0]} summary <a onclick="go('analytics')">Analyse ›</a></div>
 <div class="hscroll">${[['Payable',r1(s.payable)+'/'+s.total,'days'],['Present',s.P+s.IN+s.WFH,s.WFH+' WFH · '+s.HD+' HD'],['LOP',r1(s.lop),POLICY.payrollReady?'≈ '+inr(e.gross/s.total*s.lop):'days'],...kpiGrp(s,b),['Leave',s.L,Object.entries(s.byType).map(([k,v])=>k+' '+v).join(' ')||'none'],['Punctuality',s.punct+'%','avg in '+m2t(s.avgIn)]].map(k=>`<div class="mchip"><div class="l">${k[0]}</div><div class="v">${k[1]}</div><div class="d">${k[2]}</div></div>`).join('')}</div>
 <div class="sec">Action needed <a onclick="go('attendance')">All days ›</a></div>
 <div class="card">${exc.map(d=>dayRow(d,true)).join('')||'<div class="note o">Nothing pending 🎉</div>'}</div>
 <div class="sec">Leave balance <a onclick="go('leave')">Apply ›</a></div>
 <div class="hscroll">${LTYPES.map(t=>`<div class="mchip" style="border-top:3px solid ${LT[t].color}"><div class="l">${LT[t].name}</div><div class="v">${t==='CO'?b.CO.avail:b[t].avail}<small class="muted" style="font-size:12px"> ${t==='CO'?'avail':'/ '+b[t].cr}</small></div><div class="d">${t==='CO'?(b.CO.pendAp?b.CO.pendAp+' awaiting HOD':'auto-credited'):b[t].pend?b[t].pend+' in approval':t==='PL'?'Apr–Mar year':b[t].cr?'Credited by HR':'HR credits on request'}</div></div>`).join('')}</div>
 <div class="sec">My shift</div>
 <div class="hscroll">${[1,2,3,4,5,6,7].map(i=>{const d=addD(TODAY,i),x=shiftOf(d);return `<div class="shiftd" style="min-width:74px;${x.off?'background:var(--greyl)':''}"><b>${x.code}</b>${DOW[d.getDay()]} ${d.getDate()}<div class="muted" style="font-size:10px">${x.s?x.s+'–'+x.e:x.hol?HOL[ymd(d)]:'Weekly off'}</div></div>`}).join('')}</div>
 <div class="sec">Requests & holidays</div>
 <div class="grid">${wProposals()}${wHolGreet()}<div class="card"><h3>Smart insights</h3>${insights(days,s,e).slice(0,3).join('')}</div></div>`}
function dayRow(d,actions){const col=SC[d.status];const dt=pd(d.date);
 return `<div class="dayc" onclick="dayME('${d.date}')"><div class="db" style="background:${col}1f;color:${col};background:color-mix(in srgb,${col} 14%,#fff)"><b>${dt.getDate()}</b><span>${DOW[d.dow]}</span></div>
 <div class="mid"><div><b>${m2t(d.inM)}</b> → <b>${d.status==='MP'?'<span style="color:var(--pur)">missing</span>':m2t(d.outM)}</b> <span class="muted">· ${d.shift}${d.hrs?' · '+hm(d.hrs):''}</span></div>
 <div class="muted" style="font-size:11.5px">${d.grace?'<span class="early-dot"></span>Grace ':''}${d.late?'<span class="late-dot"></span>'+(d.lateMark?'Late mark ':d.gs?'Half Day (grace used up) ':'Late → HD ')+d.lateMin+'m ':''}${d.co?'<span style="color:var(--pur);font-weight:700">+'+d.co+' CO</span> ':''}${d.status==='H'||d.status==='L'||d.coAdj||d.lt?d.note:d.late?'':SN[d.status]}</div>
 ${actions&&actionsFor(d).length?`<div class="row" style="margin-top:6px" onclick="event.stopPropagation()">${actBtns(d)}</div>`:''}</div><div class="code" style="color:${col}">${CODE(d)}</div></div>`}
function applySheet(){const nx=todayState().next;const it=[...(nx?[['🙂',(nx==='IN'?'Check-in':'Check-out')+' (face match + GPS)',`punchSheet('${nx}')`,'Current time & location auto-captured']]:[]),['✈','Leave Application',"reqGo('leave')",'Normal / Special · full or half day'],['🏠','Work From Home',"reqGo('wfh')",'Full / half day · live-photo punch still required'],['🧭','Outdoor Access',"odrForm()",'Request HR to enable outdoor-duty attendance']];
 openM(`<h3 style="margin:0 0 6px;color:var(--navy)">Punch / Apply</h3><div class="sheetlist">${it.map(x=>`<a onclick="closeM();${x[2]}"><i>${x[0]}</i><div>${x[1]}<small>${x[3]}</small></div></a>`).join('')}</div>`)}
// ESS LIVE POLISH item 4 (2026-12, direct instruction) - profile photo,
// now wired to the REAL /api/attendx/photo GET/PUT/DELETE routes (the
// backend + feature flag already existed - see apProfilePhotoSqlService.js
// and attendxRoutes.js's own header - the ONE real gap was this client
// wiring). _essPhotoCache replaces the old localStorage-only stand-in:
// essPhotoGet() stays a PLAIN, SYNCHRONOUS read (every existing call site -
// avatarInnerHTML(), essMore(), the header avatar - calls it synchronously
// during render(), never awaits) backed by this in-memory object,
// populated from the shared IndexedDB cache (attendx-data-cache.js, loaded
// before this script - see src/views/attendx-demo.html) at boot for an
// instant, offline-capable first paint, then kept fresh by a background
// GET - never a real network wait inside render() itself. Completely
// separate from FACES/face-match data: a different store, read only by
// avatarInnerHTML() below for plain display - never passed to, or read by,
// any face-verification code.
let _essPhotoCache={};
function essPhotoGet(id){return _essPhotoCache[id]||null}
// Cache-only mutation (no network) - essPhotoSave()/essPhotoRemove() below
// call this for their own optimistic update, then separately own the real
// PUT/DELETE + rollback-on-failure; kept as its own function (same name as
// the old localStorage setter, so it stays the one place both an initial
// cache fill and every write path, flow through).
function essPhotoSet(id,dataUrl){_essPhotoCache[id]=dataUrl||null;if(window.AXDataCache)window.AXDataCache.setCachedPhoto(id,dataUrl||null).catch(()=>{})}
// Boot-time load of ME's OWN photo only (GET /api/attendx/photo/:empCode
// also allows a HOD/manager viewing a reportee's, but this app's own
// avatar/essMore only ever render ME's own) - IndexedDB first (instant,
// offline-capable - see getCachedPhoto's own header), then a real network
// refresh in the background that re-renders only if the photo actually
// changed. A silent no-op whenever POLICY.photoEnabled is off, matching
// this flag's existing posture everywhere else in this file.
(function essPhotoBoot(){
 if(!POLICY.photoEnabled)return;
 if(window.AXDataCache){
  window.AXDataCache.getCachedPhoto(ME).then(cached=>{if(cached){_essPhotoCache[ME]=cached;render()}}).catch(()=>{});
 }
 fetch('/api/attendx/photo/'+encodeURIComponent(ME),{credentials:'same-origin'}).then(res=>{
  if(res.status===404)return null;
  if(!res.ok)throw new Error('photo load failed');
  return res.blob();
 }).then(blob=>{
  if(!blob)return;
  const reader=new FileReader();
  reader.onload=()=>{if(reader.result!==_essPhotoCache[ME]){essPhotoSet(ME,reader.result);render()}};
  reader.readAsDataURL(blob);
 }).catch(()=>{/* offline/transient - whatever the cache already rendered above stays as-is */});
})();
// Drop-in replacement for the inner content of any `<div class="av ...">`
// avatar circle - shows the real photo (once one exists for that id)
// instead of the initials, everywhere an employee's avatar is shown.
// ESS LIVE POLISH item 4 (2026-12, Owner decision #2) - gated on
// POLICY.photoEnabled FIRST: when the feature flag is off, this always
// returns plain initials regardless of any stored photo (localStorage
// stand-in OR, once wired, a real fetched one) - a single choke point so
// every call site (header, essMore, V.reportees) collapses back to the
// exact original initials-only markup with zero other changes needed.
function avatarInnerHTML(id,name){if(!POLICY.photoEnabled)return ini(name);const p=essPhotoGet(id);return p?`<img src="${p}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block">`:ini(name)}
let _essPhotoPending=null;
function essPhotoSheet(){const e=emp(ME);const has=!!essPhotoGet(e.id);
 openM(`<h3 style="margin:0 0 10px;color:var(--navy)">Profile photo</h3>
 <div class="sheetlist"><a onclick="essPhotoPick()"><i>🖼️</i><div>Choose from gallery</div></a>${has?`<a onclick="essPhotoRemove()"><i>🗑️</i><div>Remove photo</div></a>`:''}</div>
 <div class="muted" style="font-size:11.5px;margin-top:10px">Stored securely on the server, scoped to your own account only - never used for face verification.</div>`)}
// ESS LIVE POLISH item 4 (real wiring) - optimistic: the cache updates and
// render() shows the change immediately; the real DELETE happens in the
// background, and a failure rolls the cache back to what it was + a retry
// toast, so the UI is never left showing a photo the server doesn't
// actually have.
function essPhotoRemove(){const prev=essPhotoGet(ME);essPhotoSet(ME,null);closeM();render();toast('Photo removed');
 fetch('/api/attendx/photo',{method:'DELETE',credentials:'same-origin'}).then(res=>{if(!res.ok)throw new Error('remove failed')})
  .catch(()=>{essPhotoSet(ME,prev);render();toast('Could not remove photo — please retry')})}
function essPhotoPick(){const inp=document.createElement('input');inp.type='file';inp.accept='image/*';
 inp.onchange=()=>{const f=inp.files&&inp.files[0];if(f)essPhotoCropSheet(f)};
 inp.click()}
// Circular crop/preview: center-crops to a square (cover-fit), draws it
// down to a 256x256 canvas, then re-encodes as JPEG, stepping quality down
// until the result is <=60KB (or a sensible quality floor) - client-side
// compression per spec, no server round-trip.
function essPhotoCropSheet(file){
 const reader=new FileReader();
 reader.onload=()=>{const img=new Image();
  img.onload=()=>{const SIZE=256;const canvas=document.createElement('canvas');canvas.width=SIZE;canvas.height=SIZE;
   const ctx=canvas.getContext('2d');const side=Math.min(img.naturalWidth,img.naturalHeight);
   const sx=(img.naturalWidth-side)/2,sy=(img.naturalHeight-side)/2;
   ctx.drawImage(img,sx,sy,side,side,0,0,SIZE,SIZE);
   let q=0.85,dataUrl=canvas.toDataURL('image/jpeg',q);
   while(dataUrl.length*0.75>60*1024&&q>0.3){q-=0.1;dataUrl=canvas.toDataURL('image/jpeg',q)}
   _essPhotoPending=dataUrl;
   openM(`<h3 style="margin:0 0 10px;color:var(--navy)">Preview</h3>
    <div style="display:flex;justify-content:center;margin:12px 0"><img src="${dataUrl}" style="width:160px;height:160px;border-radius:50%;object-fit:cover;border:3px solid var(--card);box-shadow:var(--sh)"></div>
    <div class="muted" style="font-size:11.5px;text-align:center;margin-bottom:12px">~${Math.round(dataUrl.length*0.75/1024)}KB · 256×256 JPEG</div>
    <div class="row" style="justify-content:center;gap:10px"><button class="btn sm no" onclick="essPhotoSheet()">Cancel</button><button class="btn sm" onclick="essPhotoSave()">Save</button></div>`)};
  img.src=reader.result};
 reader.readAsDataURL(file)}
// ESS LIVE POLISH item 4 (real wiring) - same optimistic-update +
// rollback-on-failure shape as essPhotoRemove() above. mime is always
// image/jpeg here (essPhotoCropSheet always re-encodes to JPEG before this
// is ever reachable) - the server independently re-validates both MIME and
// the <=60KB size ceiling regardless (apProfilePhotoSqlService.js's own
// MAX_BYTES/ALLOWED_MIME, never trusted from the client alone).
function essPhotoSave(){if(!_essPhotoPending)return;const dataUrl=_essPhotoPending;_essPhotoPending=null;
 const prev=essPhotoGet(ME);essPhotoSet(ME,dataUrl);closeM();render();toast('Photo updated');
 fetch('/api/attendx/photo',{method:'PUT',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({photo:dataUrl,mime:'image/jpeg'})}).then(res=>{if(!res.ok)throw new Error('save failed')})
  .catch(()=>{essPhotoSet(ME,prev);render();toast('Could not save photo — please retry')})}
function moreSheet(){if(APP==='ess')return essMore();const items=NAV.filter(navOK);const nm=APP==='console'?(hrUser()||{name:'?'}).name:emp(ME).name;
 openM(`<div class="row" style="flex-wrap:nowrap;margin-bottom:10px"><div class="av lg">${ini(nm)}</div><div style="flex:1"><b>${nm}</b><div class="muted" style="font-size:12px">${roleLine()}</div></div><button class="btn sm" onclick="signInSheet()">Demo sign-in</button></div>
 <label class="muted" style="font-size:12px;font-weight:600">Payroll cycle</label><select class="inp" style="margin:4px 0 8px" onchange="S.cycle=this.value;render()">${CYCLES.map(c=>`<option value="${c.key}" ${c.key===S.cycle?'selected':''}>${c.label}</option>`).join('')}</select>
 <div class="sheetlist">${items.map(n=>`<a onclick="closeM();go('${n.id}')"><i>${n.i}</i><div>${n.l}<small>${n.sub}</small></div></a>`).join('')}</div>`)}
// ESS LIVE POLISH item 4 (2026-12, Owner decision #2) - the tappable
// avatar + edit-pencil overlay only render when POLICY.photoEnabled is
// true; otherwise this collapses back to the exact original (pre-item 4)
// plain, non-interactive avatar markup.
function essMore(){if(S.role==='mgr')return essMgrMore();const e=emp(ME),a=asgOf(ME),w=wkShift(ME);const kv=(k,v)=>`<span>${k}</span><b>${v}</b>`;
 const avB=POLICY.photoEnabled?`<div class="av lg" style="cursor:pointer;position:relative" onclick="essPhotoSheet()">${avatarInnerHTML(e.id,e.name)}<span style="position:absolute;right:-2px;bottom:-2px;background:var(--gold);color:var(--navy);border-radius:50%;width:18px;height:18px;display:grid;place-items:center;font-size:10px;border:2px solid var(--card)">✎</span></div>`:`<div class="av lg">${ini(e.name)}</div>`;
 openM(`<div class="row" style="flex-wrap:nowrap;margin-bottom:12px">${avB}<div style="flex:1;min-width:0"><b>${e.name}</b><div class="muted" style="font-size:12px">${e.desig}</div><div class="muted" style="font-size:11.5px">${roleLine()}</div></div></div>
 <div class="kv">${kv('Employee ID',e.id)}${kv('Department',e.dept)}${kv('Company',e.co)}${kv('Work location',e.site)}${kv('Shift',GRP[a.grp].name+' · '+w.code+' ('+w.s+'–'+w.e+')')}${kv('Approver',approverOf(ME))}${kv('Face attendance',FACES[ME]&&!FACES[ME].demo?'Registered · '+fdy(FACES[ME].on):FACES[ME]?'Demo sample — ask HR to register':'Not registered — ask HR')}${kv('Date of joining',fdy(e.doj))}</div>
 <div class="row mt" style="justify-content:space-between"><button class="btn sm" onclick="closeM();go('org')">Reporting line</button>${essProfileAuthBtn()}</div>
 <div id="axPushMoreSlot"></div>`);
 // AttendX Web Push PWA (2026-12, feature/push-notifications) - a single,
 // tiny additive hook (never a function-body edit elsewhere) - the real
 // Notifications toggle markup (employee "Request updates" / manager
 // "New requests" + "Daily team summary", per device) is built entirely
 // by push-client.js's own renderMoreSlot(), targeting the
 // #axPushMoreSlot placeholder right above. Guarded exactly like the
 // render() hook above.
 if(window.ApPush&&window.ApPush.renderMoreSlot)try{window.ApPush.renderMoreSlot()}catch(_){}}
function mList(arr){return arr.map(r=>`<div class="rqc"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b style="font-size:13px">${r.label}</b>${reqChip(r.status)}</div><div class="muted" style="font-size:12px">${fd(r.date)}${r.to&&r.to!==r.date?' – '+fd(r.to):''} · ${r.days} day(s) · ${r.reason}</div>${trailH(r.trail)}${r.status==='Pending'?`<div class="row mt" style="margin-top:8px"><button class="btn sm no" onclick="cancelReq('${r.k}','${r.id}')">Cancel</button></div>`:r.status==='Review'?`<div class="row" style="margin-top:8px"><button class="btn sm" onclick="resubmit('${r.k}','${r.id}')">Resubmit</button></div>`:''}</div>`).join('')||'<div class="muted">No requests yet</div>'}
// ESS LIVE POLISH item 7 (2026-12) - I() grew an optional trailing onclick
// (every existing call site keeps calling it with just 5 args, so this is
// 100% backward compatible - no behaviour change for them). When present,
// the whole card becomes tappable (cursor+onclick+a trailing chevron).
function insights(days,s,e){const out=[];const I=(ic,bg,col,t,d,onclick)=>`<div class="ins"${onclick?` style="cursor:pointer" onclick="${onclick}"`:''}><div class="ic" style="background:${bg};color:${col}">${ic}</div><div style="flex:1"><b>${t}</b><div class="muted" style="font-size:12px">${d}</div></div>${onclick?'<div class="muted" style="align-self:center;font-size:17px">›</div>':''}</div>`;
 const w=wkShift(e.id);const base=w.maxIn||w.s;const wl=[0,0,0,0,0,0,0];days.forEach(d=>{if(d.late||d.grace)wl[d.dow]++});const wd=wl.indexOf(Math.max(...wl));const most=wl[wd]?' Most late days: <b>'+DOWF[wd]+'</b>.':'';
 // "Grace used X of Y" - only for a shift that genuinely HAS a grace window
 // (w.graceDays>0, read from the real assigned shift's own policy via
 // wkShift() - never a hardcoded "if HO" check). Now clickable -> a sheet
 // of which dates grace was used (date, check-in time, minutes of grace).
 if(w.lateAct==='HD'&&w.graceDays){const left=w.graceDays-s.graceUsed;out.push(I('⏰',left?'var(--warnl)':'var(--badl)',left?'#a86a00':'var(--bad)',`Grace used ${s.graceUsed} of ${w.graceDays} this cycle`,(left?`${left} grace occasion(s) left (IN up to ${m2t(t2m(base)+w.graceMin)}). After that, IN after ${base} = Half Day.`:`No grace left — any IN after ${base} is a Half Day till the cycle ends.`)+' Tap for dates.','graceUsedSheet()'))}
 // "Late X this cycle" - shown for ANY HD-type late day this cycle,
 // independent of the grace card above (not an else-if any more): a
 // no-grace shift (e.g. Site) shows ONLY this; a shift WITH grace (e.g. HO)
 // gets this TOO whenever it actually went late beyond its own grace
 // window, not just the grace-used count. Clickable -> a sheet of which
 // dates were late (date, check-in time, minutes late).
 // Owner rule (ESS round 6): a shift WITH grace never shows a Late card - its grace-used-up days are Half Days (counted in Half day, shown on the Grace card above).
 if(w.lateAct==='HD'&&!w.graceDays&&s.late)out.push(I('⏰','var(--badl)','var(--bad)',`Late ${s.late} this cycle`,`IN after ${m2t(t2m(base)+(w.graceMin||0))} is a Half Day.${most} Tap for dates.`,'lateDaysSheet()'));
 if(w.lateAct==='MARK'){const n=s.latePer||w.G.latePer;out.push(I('⏰','var(--badl)','var(--bad)',`${s.lateMarks} late mark(s)${n?' → '+s.lateDed+' day(s) Absent':''}`,`${n?(n-s.lateMarks%n)+' more late mark(s) adds 1 more Absent day. ':''}IN by ${m2t(w.lateAfter)} to avoid a mark.${most}`))}
 if(s.avgIn!=null&&w.maxIn){const buf=w.lateAfter-s.avgIn;out.push(I('🕘','var(--infol)','var(--info)',`Average in-time ${m2t(s.avgIn)}`,buf>0?`Flexi IN window closes at ${m2t(w.lateAfter)} — your average leaves ~${Math.round(buf)} min buffer. Remember OUT = IN + ${w.req}h.`:`Average is after ${m2t(w.lateAfter)} — those days become Half Day.`))}
 // LOP card removed entirely (direct instruction, 2026-12).
 const b=balances(e.id);if(b.CO.avail||b.CO.pendAp){const soon=b.CO.L.cr.filter(c=>c.st==='Approved'&&c.rem>0&&c.exp>=ymd(TODAY)).sort((a,c)=>a.exp.localeCompare(c.exp))[0];out.push(I('🔁','var(--purl)','var(--pur)',`Comp-off: ${b.CO.avail} available${b.CO.pendAp?' · '+b.CO.pendAp+' awaiting HOD':''}`,soon?`Earliest expiry ${fdy(soon.exp)} — use it before then, it lapses after.`:'Credits are added automatically after HOD approval.'))}
 // "Avg working hours X · shift needs Y" - compares against THIS employee's
 // own assigned shift's real required hours (w.req, from the shift's own
 // policy via wkShift() - never a hardcoded "HO needs 8h30m" literal).
 out.push(I('⌛','var(--teal-l)','var(--teal)',`Avg working hours ${hm(s.avgH)} · shift needs ${w.req}h`,`${w.code} needs ${w.req}h for a full day${w.G.days.filter((c,ix)=>c!==w.code&&SH[c]&&!SH[c].off).length?' (other roster days may differ — see Shift)':''}.`));
 return out}
// ESS LIVE POLISH item 7 (2026-12) - grace/late detail sheets. Re-reads the
// SAME current-cycle days + shift insights() itself reads from (getDays/
// wkShift - never a second, drifting copy of the attendance/shift data),
// so a tap always matches exactly what the card above just said.
function graceLateSheetRows(filterFn){const w=wkShift(ME),base=t2m(w.maxIn||w.s);return getDays(ME).filter(filterFn).map(d=>({date:d.date,inM:d.inM,mins:Math.max(0,Math.round((d.inM||0)-base))}))}
function graceLateSheetHtml(title,rows,unit){return `<h3 style="margin:0 0 4px;color:var(--navy)">${title}</h3><div class="sub">Date, check-in time and ${unit} minutes</div>${rows.length?rows.map(r=>`<div class="dayc"><div class="mid"><b>${fdy(r.date)}</b><div class="muted" style="font-size:12px">IN ${m2t(r.inM)} · ${r.mins} min ${unit}</div></div></div>`).join(''):`<div class="muted">No ${unit} days this cycle</div>`}`}
function graceUsedSheet(){openM(graceLateSheetHtml('Grace used this cycle',graceLateSheetRows(d=>d.grace),'grace'))}
function lateDaysSheet(){openM(graceLateSheetHtml('Late this cycle',graceLateSheetRows(d=>d.late&&!d.lateMark&&!d.gs),'late'))}

V.attendance=()=>{const days=getDays(ME),s=summ(days);const rows=days.filter(d=>S.attF==='all'||(S.attF==='late'&&(d.late||d.grace))||(S.attF==='exc'&&['MP','A','HD'].includes(d.status))||(S.attF==='ot'&&(d.ot||d.co)));
 const segF=`<div class="seg">${[['all','All'],['late','Late'],['exc','Exceptions'],['ot','OT / CO']].map(f=>`<button class="${S.attF===f[0]?'on':''}" onclick="S.attF='${f[0]}';render()">${f[1]}</button>`).join('')}</div>`;
 if(isM())return `<div class="k4 mb">${[['Present',s.P+s.IN,'var(--ok)'],['Absent',s.A,'var(--bad)'],['Leave',s.L,'var(--info)'],['WFH',s.WFH,'#0e7c66'],[lateKpi(s)[0].replace('Late-in (HD)','Late (HD)'),lateKpi(s)[1],'var(--bad)'],['Comp-off',s.co,'var(--pur)'],['PX',s.MP,'var(--pur)'],['Hours',Math.round(s.hSum),'var(--navy)']].map(k=>`<div><b style="color:${k[2]}">${k[1]}</b><span>${k[0]}</span></div>`).join('')}</div>
  <div class="row mb" style="justify-content:space-between;flex-wrap:nowrap"><div class="seg">${[['list','List'],['cal','Calendar']].map(m=>`<button class="${(S.attMode||'list')===m[0]?'on':''}" onclick="S.attMode='${m[0]}';render()">${m[1]}</button>`).join('')}</div><button class="btn sm" onclick="go('card')" style="display:inline-flex;align-items:center;gap:6px"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17.5" rx="2.2"/><path d="M9 3.5V2.8h6v.7M8.5 9h7M8.5 12.5h7M8.5 16h4.5"/></svg>Att. Card</button></div>
  ${(S.attMode||'list')==='cal'?`<div class="card">${calendar(days,'dayME')}</div>`:`<div class="mb">${segF}</div><div class="card">${rows.filter(d=>d.status!=='F').slice().reverse().map(d=>dayRow(d,true)).join('')||'<div class="muted">No records</div>'}</div>`}`;
 return `<div class="grid g8 mb">${[['Present',s.P+s.IN,'acc'],['Absent',s.A,'red'],['Week off',s.WO,''],["Holiday's",s.H,''],['Leave',s.L,'blue'],[lateKpi(s)[0],lateKpi(s)[1],'red'],['Comp-off earned',s.co,'gold'],['Work hours',Math.round(s.hSum)+'h','acc']].map(k=>`<div class="card kpi ${k[2]}"><div class="l">${k[0]}</div><div class="v">${k[1]}</div></div>`).join('')}</div>
 <div class="grid g2"><div class="card"><div class="hd"><div><h3>Cycle calendar</h3><div class="sub">${cyc().label}</div></div><button class="btn sm" onclick="go('card')">Attendance card (PDF)</button></div>${calendar(days,'dayME')}</div>
 <div class="card"><div class="hd"><div><h3>Attendance report</h3><div class="sub">Every row has its own action menu</div></div><div class="seg">${[['all','All'],['late','Late'],['exc','Exceptions'],['ot','OT / CO']].map(f=>`<button class="${S.attF===f[0]?'on':''}" onclick="S.attF='${f[0]}';render()">${f[1]}</button>`).join('')}</div></div>
 <div class="tw" style="max-height:560px;overflow:auto"><table><thead><tr><th>Date</th><th>Shift</th><th>In</th><th>Out</th><th>Status</th><th class="n">Late</th><th class="n">Hrs</th><th class="n">OT</th><th class="n">CO</th><th>Action</th></tr></thead><tbody>
 ${rows.map(d=>`<tr><td>${DOW[d.dow]}, ${fd(d.date)}</td><td class="muted">${d.shift}</td><td>${m2t(d.inM)}</td><td>${d.status==='MP'?'<span class="c pur">—</span>':m2t(d.outM)}</td><td><b style="color:${SC[d.status]}">${CODE(d)}</b>${d.lt&&d.status!=='L'?' <span class="c info" title="'+d.note+'">½ '+d.lt+'</span>':''}</td><td class="n" style="color:${d.late?'var(--bad)':''}">${d.grace?'<span class="c warn">grace</span>':d.late?(d.lateMark?'mark ':d.gs?'HD (grace used up) ':'HD ')+d.lateMin+'m':'—'}</td><td class="n">${d.hrs?r1(d.hrs):'—'}</td><td class="n">${d.ot?r1(d.ot):'—'}</td><td class="n" style="color:var(--pur)">${d.co?'+'+d.co:'—'}</td><td>${actBtns(d)||'<span class="muted">—</span>'}</td></tr>`).join('')||'<tr><td colspan="10" class="muted">No records</td></tr>'}</tbody></table></div></div></div>`};

V.card=()=>{const id=S.role==='emp'?ME:S.cardEmp;const e=emp(id),days=getDays(id),s=summ(days),c=cyc();const pool=S.role==='emp'?[e]:EMPS;
 return `<div class="row noprint mb" style="justify-content:space-between">${S.role!=='emp'?`<select class="inp" style="width:auto" onchange="S.cardEmp=this.value;render()">${pool.map(x=>`<option value="${x.id}" ${x.id===id?'selected':''}>${x.name} (${x.id})</option>`).join('')}</select>`:'<span></span>'}<div class="row"><button class="btn" onclick="exportCard('${id}')">CSV</button><button class="btn p" onclick="window.print()">PDF Export</button></div></div>
 <div class="card slip"><div class="head"><div><b>Periodic Attendance Card — Employee wise</b><div class="muted">${e.co} · OU ${e.ou} · Face-ID</div></div><div class="right muted">From ${fdy(c.start)}<br>To ${fdy(c.end)}</div></div>
 <div class="grid g2" style="gap:4px 20px"><div class="kv"><span>Employee No</span><b>${e.id}</b><span>Name</span><b>${e.name}</b></div><div class="kv"><span>Designation</span><b>${e.desig}</b><span>Department</span><b>${e.dept} · ${e.site}</b></div></div>
 <div class="tw mt"><table><thead><tr><th>Date</th><th>Day</th><th>Shift</th><th>In</th><th>Out</th><th class="n">Late</th><th class="n">WorkHour</th><th class="n">OT</th><th class="n">CO</th><th>Remarks</th></tr></thead><tbody>
 ${days.map(d=>`<tr><td>${fd(d.date)}</td><td class="muted">${DOW[d.dow]}</td><td>${d.shift}</td><td>${d.inM!=null?m2t(d.inM):''}</td><td>${d.outM!=null?m2t(d.outM):''}</td><td class="n">${d.grace?'G':d.lateMin?m2t(d.lateMin):'00:00'}</td><td class="n">${d.hrs?m2t(d.hrs*60):'00:00'}</td><td class="n">${d.ot?m2t(d.ot*60):''}</td><td class="n">${d.co||''}</td><td><b style="color:${SC[d.status]}">${CODE(d)}</b> <span class="muted" style="font-size:11px">${d.status==='H'?d.note:d.lt&&d.status!=='L'?'½ '+d.lt:''}</span></td></tr>`).join('')}</tbody>
 <tfoot><tr><td colspan="10" style="white-space:normal">Summary &nbsp; Shift policy ${(rv(days[days.length-1].date).GRP[s.grp]||{name:s.grp}).name} &nbsp; PR-${s.P+s.IN} &nbsp; AB-${s.A} &nbsp; WO-${s.WO} &nbsp; HOL-${s.H} &nbsp; Lv-${s.L} &nbsp; WFH-${s.WFH} &nbsp; PX-${s.MP} &nbsp; HD-${s.HD} &nbsp; ${s.graceUsed?'Grace-'+s.graceUsed+' &nbsp; ':''}Late-${s.late}${s.lateMarks?' &nbsp; LateMk-'+s.lateMarks+' (Ded-'+s.lateDed+')':''} &nbsp; CO earned-${s.co}${s.coAdj?' &nbsp; CO adj-'+s.coAdj:''} &nbsp; | &nbsp; LOP-${r1(s.lop)} &nbsp; Payable-${r1(s.payable)}</td></tr></tfoot></table></div>
 <div class="muted mt" style="font-size:11.5px">System-generated attendance card · ${nowT()}</div></div>`};
function exportCard(id){const e=emp(id);dl(`Attendance_Card_${id}_${S.cycle}.csv`,[['Employee Code','Date','Day','Shift Code','Shift Start','Shift End','Actual IN','Actual OUT','Total Working Hours','Late Minutes','Grace Count (month)','Late Mark','Attendance Status','OT Hours','Comp Off Earned','Comp Off Expiry','Approval Status','Approved By'],...(()=>{const L=coLedger(id);let gc=0;return getDays(id).map(d=>{const sh=shiftOf(d.date,id);if(d.grace)gc++;const c=L.cr.find(x=>x.date===d.date);return [id,d.date,DOW[d.dow],d.shift,sh.s||'',sh.e||'',d.inM!=null?m2t(d.inM):'',d.outM!=null?m2t(d.outM):'',d.hrs?m2t(d.hrs*60):'',d.lateMin||0,gc,d.lateMark?'Y':'',CODE(d),d.ot?r1(d.ot):'',d.co||'',c?c.exp:'',c?c.st:'',c&&c.by?c.by:'']})})()])}

V.leave=()=>{const wm=wfhUsed(ME,ymd(TODAY).slice(0,7));const cc=cyc(),inC=(f,t)=>f<=ymd(cc.end)&&t>=ymd(cc.start);const b=balances(ME),mine=LEAVES.filter(l=>l.emp===ME&&inC(l.from,l.to)).sort((a,c)=>c.from.localeCompare(a.from));const cat=S.lvCat;const types=Object.keys(LT).filter(k=>LT[k].cat===cat);
 return `<div class="lb mb">${LTYPES.map(t=>`<div class="lbc" style="border-top:3px solid ${LT[t].color}"><div class="t">${LT[t].name}${LT[t].cat==='S'?' · Special':''}</div><div class="v">${b[t].avail} <small>${t==='CO'?'available':'/ '+b[t].cr}</small></div><div class="muted" style="font-size:11.5px">${t==='CO'?`Earned ${b.CO.cr} · used ${b.CO.used} · lapsed ${b.CO.lapsed}${b.CO.pendAp?' · '+b.CO.pendAp+' awaiting HOD':''}`:`Used ${b[t].prior+b[t].used} · In approval ${b[t].pend}`}</div></div>`).join('')}<div class="lbc" style="border-top:3px solid #0e7c66"><div class="t">WFH this month</div><div class="v">${wm} <small>/ ${POLICY.wfhCap}</small></div><div class="muted" style="font-size:11.5px">${MON[TODAY.getMonth()]} · approved + pending</div></div></div>
 <div class="grid g2"><div class="card"><h3>${cat==='W'?'Add WFH Apply':'Add Leave Apply'}</h3><div class="sub">${cat==='W'?'Work from home for a full or half day · live-photo punch still mandatory':cat==='S'?'Marriage & Bereavement — full day only · HR credits the 4 days first':'PL & Comp-off — full day or half day'} · dates must be applied by the 24th of their cycle</div>
 <div class="form"><div class="full"><div class="seg"><button class="${cat==='N'?'on':''}" onclick="setCat('N')">Normal</button><button class="${cat==='S'?'on':''}" onclick="setCat('S')">Special</button><button class="${cat==='W'?'on':''}" onclick="setCat('W')">🏠 WFH</button></div></div>
 <div><label>From date *</label><input type="date" class="inp" id="lf" value="${S.lf||ymd(addD(TODAY,2))}" onchange="lvPrev()"></div>
 <div><label>To date *</label><input type="date" class="inp" id="lto" value="${S.lto||ymd(addD(TODAY,2))}" onchange="lvPrev()"></div>
 <div><label>Leave type *</label><select class="inp" id="lt" onchange="lvPrev()">${types.map(t=>`<option value="${t}" ${S.lvType===t?'selected':''}>${LT[t].name}${b[t]?' ('+b[t].avail+' available)':''}</option>`).join('')}</select></div>
 ${cat!=='S'?`<div><label>Halfday *</label><select class="inp" id="ls" onchange="lvPrev()">${[['full','Full Day'],['h1','First Half'],['h2','Second Half']].map(o=>`<option value="${o[0]}" ${S.lvSes===o[0]?'selected':''}>${o[1]}</option>`).join('')}</select></div>`:'<div><label>Session</label><input class="inp" readonly value="Full day only"></div>'}
 <div class="full"><label>Reason *</label><textarea class="inp" id="lr" rows="2">${cat==='S'?'':cat==='W'?'Internet installation at home':'Family function at home'}</textarea></div>${cat==='W'?`<div class="full"><label>Work plan / deliverables *</label><textarea class="inp" id="lw" rows="2">Vendor payment run, Nov TDS working, reply to audit queries</textarea></div>`:''}
 <div class="full" id="lprev"></div>
 <div class="full row"><button class="btn p" onclick="lvSubmit()">Save & submit</button><span class="muted" style="font-size:12px">Approver: ${approverOf(ME)}</span></div></div></div>
 <div class="card"><h3>My leave & WFH history</h3><div class="sub">${cc.label.split(' (')[0]} · with full approval trail</div>${isM()?mList(allReq().filter(r=>r.k==='L'&&r.emp===ME&&inC(r.date,r.to)).sort((a,b)=>b.date.localeCompare(a.date))):`<div class="tw"><table><thead><tr><th>Type</th><th>Dates</th><th class="n">Days</th><th>Status</th><th></th></tr></thead><tbody>
 ${mine.map(l=>`<tr><td><b>${l.type}</b>${l.ses!=='full'?' <span class="c grey">'+(l.ses==='h1'?'1st':'2nd')+' half</span>':''}</td><td style="white-space:normal">${fd(l.from)}${l.to!==l.from?' – '+fd(l.to):''}<div class="muted" style="font-size:11px">${l.reason}</div>${trailH(l.trail)}</td><td class="n">${l.days}</td><td>${reqChip(l.status)}</td><td>${l.status==='Pending'?`<button class="btn sm no" onclick="cancelReq('L','${l.id}')">Cancel</button>`:l.status==='Review'?`<button class="btn sm" onclick="resubmit('L','${l.id}')">Resubmit</button>`:''}</td></tr>`).join('')}</tbody></table></div>`}</div></div>
 <div class="card mt"><div class="hd"><div><h3>My outdoor duty access requests</h3><div class="sub">Sent to HR on WhatsApp · approved dates unlock punch from outside the office</div></div><button class="btn sm t" onclick="odrForm()">🧭 Outdoor Access</button></div>${ODR.filter(r=>r.emp===ME).sort((a,b)=>b.reqOn.localeCompare(a.reqOn)).map(r=>`<div class="rqc"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b style="font-size:13px">${fd(r.from)}${r.to!==r.from?' – '+fd(r.to):''} · ${r.place}</b>${reqChip(r.status)}</div><div class="muted" style="font-size:12px">${r.reason}</div>${r.status==='Approved'?`<div style="font-size:12px;margin-top:3px">✔ Access ${fd(r.apFrom)}${r.apTo!==r.apFrom?' – '+fd(r.apTo):''}${r.apFrom!==r.from||r.apTo!==r.to?' <span class="c warn">dates modified by HR</span>':''}</div>`:''}${r.remark?`<div class="muted" style="font-size:12px">HR remark: ${r.remark}</div>`:''}</div>`).join('')||'<div class="muted" style="font-size:12.5px">No requests yet</div>'}</div>
 ${coCard(ME)}<div class="card mt"><h3>Leave ledger & policy</h3><div class="sub">PL year April–March · Comp-off auto-credited · ML / BL credited by HR</div><div class="tw"><table><thead><tr><th>Type</th><th>Category</th><th class="n">Credited</th><th class="n">Availed</th><th class="n">In approval</th><th class="n">Balance</th><th>Entitlement / credit</th><th>Carry-forward</th><th>Rule</th><th>Document</th></tr></thead><tbody>
 ${LTYPES.map(t=>`<tr><td><b>${LT[t].name}</b></td><td>${LT[t].cat==='S'?'Special':'Normal'}</td><td class="n">${b[t].cr}</td><td class="n">${b[t].prior+b[t].used}</td><td class="n">${b[t].pend}</td><td class="n"><b>${b[t].avail}</b></td><td style="white-space:normal">${LT[t].ent} · ${LT[t].acc}</td><td>${LT[t].cf}</td><td style="white-space:normal">${LT[t].rule}</td><td>${LT[t].doc}</td></tr>`).join('')}</tbody></table></div></div>`};
function setCat(c){if($('#lf')){S.lf=$('#lf').value;S.lto=$('#lto').value}S.lvCat=c;render()}
function coCard(id){const L=coLedger(id);const td=ymd(TODAY);const G=rv().GRP[asgOf(id).grp];
 return `<div class="card mt"><h3>Comp-off register</h3><div class="sub">Auto-credited from ${G.otCO?'OT after shift end and ':''}Sunday / holiday duty · HOD approval · valid ${coValidTxt(id)} · no carry-forward${G.coAutoAdj?' · approved Comp-off is auto-adjusted against absent days in payroll':''} · cannot be assigned manually</div>
 ${L.cr.length?`<div class="tw"><table><thead><tr><th>Earned on</th><th>Basis</th><th class="n">Days</th><th>Expiry</th><th>Approval</th><th class="n">Used</th><th class="n">Left</th></tr></thead><tbody>${L.cr.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(c=>`<tr><td>${fd(c.date)}</td><td style="white-space:normal">${c.why}</td><td class="n">${c.days}</td><td>${fd(c.exp)}${c.exp<td&&c.rem>0?' <span class="c grey">lapsed</span>':''}</td><td>${c.st==='Approved'?'<span class="c ok">Approved</span> <span class="muted" style="font-size:11px">'+(c.by||'')+'</span>':c.st==='Rejected'?'<span class="c bad">Rejected</span>':'<span class="c warn">With HOD</span>'}</td><td class="n">${c.used}</td><td class="n"><b>${c.exp<td?0:c.rem}</b></td></tr>`).join('')}</tbody></table></div>`:'<div class="muted" style="font-size:12.5px">No Comp-off earned yet</div>'}</div>`}
function lvCalc(){const t=$('#lt').value,ses=$('#ls')?$('#ls').value:'full',f=$('#lf').value,to=$('#lto').value;if(!f||!to||to<f)return {err:'Select a valid date range'};
 let work=0,offs=[],locked=[];for(let d=pd(f);d<=pd(to);d=addD(d,1)){const ds=ymd(d);if(isLocked(ds))locked.push(fd(ds));if(shiftOf(d,ME).off)offs.push(fd(ds));else work++}
 let days=work;if(ses!=='full')days=f===to&&work?0.5:days;
 if(t==='WFH'){const wd=days,od=ses!=='full'?(f===to&&!work?0.5:0):offs.length;return {t,f,to,days:wd+od,wdays:wd,odays:od,work,offs,ses,locked}}
 return {t,f,to,days,work,offs,ses,locked}}
function lvCheck(c){const b=balances(ME),errs=[],warn=[];
 if(c.locked.length)errs.push(`🔒 Cycle closed — ${c.locked.join(', ')} ${c.locked.length>1?'are':'is'} locked after the 24th cut-off and stay Absent / LOP.`);
 if(!c.days)errs.push('No working day in the selected range (weekly off / holiday).');
 if(c.ses!=='full'&&c.f!==c.to)errs.push('Half-day applies only to a single date.');
 if(c.ses!=='full'&&!LT[c.t].half)errs.push(LT[c.t].name+' is full-day only.');
 if(LEAVES.some(l=>l.emp===ME&&!['Rejected','Cancelled'].includes(l.status)&&l.from<=c.to&&l.to>=c.f&&(l.type==='WFH')===(c.t==='WFH')))errs.push('You already have a request on these dates.');
 if(c.t==='CO'){const L=coLedger(ME);const tmp={id:-1,emp:ME,type:'CO',ses:c.ses,from:c.f,to:c.to,status:'Pending'};LEAVES.push(tmp);const L2=coLedger(ME);LEAVES.pop();const sh=L2.use.filter(u=>u.id===-1).reduce((a,u)=>a+u.short,0);
  if(sh>0)errs.push(`Not enough valid Comp-off for these dates — short by ${sh} day(s). Comp-off must be HOD-approved, earned before the leave date and not expired (valid ${coValidTxt(ME)}). Balance can't go negative.`)}
 else if(b[c.t]&&c.days>b[c.t].avail)errs.push(`Insufficient ${LT[c.t].name} balance (${b[c.t].avail} available). Balance can't go negative.${c.t!=='PL'&&!b[c.t].cr?' Ask HR to credit '+LT[c.t].name+' first.':''}`);
 if(c.t==='ML'&&LEAVES.some(l=>l.emp===ME&&l.type==='ML'&&l.status==='Approved'))errs.push('Marriage leave is one-time per tenure and has already been availed.');
 return {errs,warn,b}}
function lvPrev(){const c=lvCalc(),el=$('#lprev');if(!el)return;if(c.err){el.innerHTML=`<div class="note b">${c.err}</div>`;return}
 const k=lvCheck(c),b=k.b;const msgs=[];const nb=!b[c.t];
 msgs.push(`<div class="note"><b>${c.days} day(s)</b> · ${c.work} working day(s)${c.offs.length?' · '+c.offs.length+' off-day(s) '+(c.t==='WFH'?'→ Comp-off':'not counted')+' ('+c.offs.join(', ')+')':''}${!nb&&!k.errs.length?` · balance after: <b>${r1(b[c.t].avail-c.days)}</b>`:''}</div>`);
 k.errs.forEach(e=>msgs.push(`<div class="note b mt">${e}</div>`));
 if(c.t==='WFH'){const used=wfhUsed(ME,c.f.slice(0,7));const left=POLICY.wfhCap-used,wd=c.wdays;if(wd)msgs.push(`<div class="note ${wd>left?'b':'o'} mt">WFH in ${MON[pd(c.f).getMonth()]}: ${used} used / ${POLICY.wfhCap} allowed${wd>left?` — exceeds the monthly cap by ${r1(wd-left)} day(s); HOD sees a policy flag`:` · ${r1(left-wd)} left after this`}</div>`);
  if(c.odays)msgs.push(`<div class="note o mt">🎁 ${c.offs.length?c.offs.join(', '):''} ${c.offs.length>1?'are weekly offs / holidays':'is a weekly off / holiday'} — on HOD approval you get <b>${c.odays} Comp-off</b> automatically (½-day WFH = 0.5).</div>`)}
 if(c.t==='BL')msgs.push(`<div class="note mt">Bereavement leave — 4 days per qualifying event (parent, parent-in-law, spouse, child). HR credits it per event.</div>`);
 if(c.t==='ML')msgs.push(`<div class="note mt">Marriage leave — 4 days for own marriage, once in tenure. HR credits it on request.</div>`);
 msgs.push(`<div class="note o mt">Approval: <b>${approverOf(ME)}</b>${c.t==='WFH'?'':' · approved → balance deducted & day marked On Leave ('+c.t+') · rejected → balance unchanged, day stays as per punches'}</div>`);
 const ov=LEAVES.filter(l=>l.emp!==ME&&emp(l.emp).dept===emp(ME).dept&&!['Rejected','Cancelled'].includes(l.status)&&l.from<=c.to&&l.to>=c.f);
 msgs.push(ov.length?`<div class="note w mt">Team overlap: ${ov.map(l=>emp(l.emp).name+' ('+fd(l.from)+')').join(', ')}</div>`:`<div class="note o mt">No one else from ${emp(ME).dept} is on leave on these dates.</div>`);
 el.innerHTML=msgs.join('')}
function lvSubmit(){const c=lvCalc();if(c.err){toast(c.err);return}const k=lvCheck(c);if(k.errs.length){toast(k.errs[0].replace(/<[^>]+>/g,''));lvPrev();return}if(!$('#lr').value.trim()){toast('Reason is mandatory');return}if(c.t==='WFH'&&(!$('#lw')||!$('#lw').value.trim())){toast('Work plan is mandatory for WFH');return}
 LEAVES.push({id:++LID,emp:ME,type:c.t,ses:c.ses,from:c.f,to:c.to,days:c.days,...(c.t==='WFH'?{wdays:c.wdays,odays:c.odays}:{}),reason:$('#lr').value,plan:$('#lw')?$('#lw').value:undefined,status:'Pending',applied:ymd(TODAY),trail:[tr('Applied',emp(ME).name,fd(TODAY))]});
 log(`Applied ${c.t} ${fd(c.f)}–${fd(c.to)} (${c.days} day) → ${approverOf(ME)}`,emp(ME).name);S.lf=null;S.lto=null;S.lvType=null;S.lvSes=null;toast((c.t==='WFH'?'WFH request':'Leave')+' submitted → '+approverOf(ME));render()}

V.analytics=()=>{const e=emp(ME),days=getDays(ME),s=summ(days);const W=wkShift();const wd=days.filter(d=>d.inM!=null&&!['WO','H'].includes(d.status));const grace=W.lateAfter;
 const team=(EMPS.filter(x=>x.dept===emp(ME).dept&&x.id!==ME).length?EMPS.filter(x=>x.dept===emp(ME).dept&&x.id!==ME):EMPS.filter(x=>x.id!==ME)).map(x=>summ(getDays(x.id)));const avg=k=>team.reduce((a,t)=>a+(t[k]||0),0)/team.length;
 const wl=[1,2,3,4,5,6].map(i=>{const ds=days.filter(d=>d.dow===i&&d.inM!=null);return {l:DOW[i],v:ds.length?ds.reduce((a,d)=>a+Math.max(0,d.inM-t2m(W.s)),0)/ds.length:0}});
 const ci=CYCLES.findIndex(c=>c.key===S.cycle);const other=CYCLES[ci>0?ci-1:1];const s2=summ(getDays(ME,other.key));
 const cmp=[['Avg in-time',m2t(s.avgIn),m2t(avg('avgIn')),s.avgIn<=avg('avgIn')],['Avg work hours',r1(s.avgH),r1(avg('avgH')),s.avgH>=avg('avgH')],['Punctuality %',s.punct,Math.round(avg('punct')),s.punct>=avg('punct')],['Late days',s.late,r1(avg('late')),s.late<=avg('late')],['Comp-off earned',s.co,r1(avg('co')),null],['Leave days',s.L,r1(avg('L')),null],['LOP days',r1(s.lop),r1(avg('lop')),s.lop<=avg('lop')],['Attendance %',s.attPct,Math.round(avg('attPct')),s.attPct>=avg('attPct')]];
 return `<div class="grid g6 mb">${[['Attendance %',s.attPct+'%','acc'],['Punctuality',s.punct+'%','acc'],['Avg in-time',m2t(s.avgIn),''],['Avg hours',r1(s.avgH)+'h',''],[lateKpi(s)[0],lateKpi(s)[1],'red'],['LOP ₹',inr(e.gross/s.total*s.lop),'gold']].map(k=>`<div class="card kpi ${k[2]}"><div class="l">${k[0]}</div><div class="v">${k[1]}</div></div>`).join('')}</div>
 <div class="grid g2"><div class="card"><h3>Daily work hours</h3><div class="sub">Bars coloured by status · gold line = ${W.req}h ${W.code} full day</div>${barChart(days.filter(d=>d.hrs>0||['A','MP'].includes(d.status)).map(d=>({l:pd(d.date).getDate(),v:d.hrs,c:d.status==='HD'?'var(--warn)':d.status==='A'?'var(--bad)':d.ot?'var(--info)':'var(--teal)',t:fd(d.date)+' ('+d.shift+'): '+r1(d.hrs)+'h'})),{ref:W.req,refL:W.req+'h full day',max:12})}</div>
 <div class="card"><h3>In-time trend</h3><div class="sub">Line = last on-time IN (${m2t(grace)}) · red dots are late days</div>${lineChart(wd.map(d=>({l:pd(d.date).getDate(),v:d.inM,c:d.late?'var(--bad)':'var(--ok)',t:fd(d.date)+' in '+m2t(d.inM)})),{ref:grace,refL:'On time till '+m2t(grace),fmt:m2t,min:t2m(W.s)-40,max:grace+60})}</div>
 <div class="card"><h3>Day composition</h3><div class="sub">${cyc().label}</div>${donut([{l:'Present',v:s.P+s.IN,c:SC.P},{l:'Leave',v:s.L,c:SC.L},{l:'WFH',v:s.WFH,c:SC.WFH},{l:'Half day',v:s.HD,c:SC.HD},{l:'Single punch',v:s.MP,c:SC.MP},{l:'Absent',v:s.A,c:SC.A},{l:'Off/Holiday',v:s.WO+s.H,c:SC.WO},{l:'Upcoming',v:s.F,c:SC.F}],r1(s.payable),'payable days')}</div>
 <div class="card"><h3>Weekday pattern</h3><div class="sub">Average minutes after ${W.s} — find your "bad day"</div>${barChart(wl.map(w=>({l:w.l,v:w.v,c:w.v>W.grace?'var(--bad)':'var(--teal)',t:w.l+': '+Math.round(w.v)+' min'})),{ref:W.grace,refL:'on-time limit',h:190,fmt:v=>Math.round(v)+'m'})}</div>
 <div class="card"><h3>Me vs team benchmark</h3><div class="sub">Compared with ${team.length} colleagues in your department</div><div class="tw"><table><thead><tr><th>Metric</th><th class="n">Me</th><th class="n">Team avg</th><th></th></tr></thead><tbody>${cmp.map(c=>`<tr><td>${c[0]}</td><td class="n"><b>${c[1]}</b></td><td class="n">${c[2]}</td><td>${c[3]==null?'':c[3]?'<span class="c ok">Better</span>':'<span class="c bad">Needs work</span>'}</td></tr>`).join('')}</tbody></table></div></div>
 <div class="card"><h3>Cycle-on-cycle</h3><div class="sub">${cyc().label.split(' (')[0]} vs ${other.label.split(' (')[0]}${TODAY<=other.end&&TODAY>=other.start?' (till date)':''}</div><div class="tw"><table><thead><tr><th>Metric</th><th class="n">${cyc().label.slice(0,3)}</th><th class="n">${other.label.slice(0,3)}</th></tr></thead><tbody>
 ${[['Present days',s.P+s.IN,s2.P+s2.IN],['Late days',s.late,s2.late],['Comp-off earned',s.co,s2.co],['Avg in-time',m2t(s.avgIn),m2t(s2.avgIn)],['Avg hours',r1(s.avgH),r1(s2.avgH)],['LOP days',r1(s.lop),r1(s2.lop)]].map(r=>`<tr><td>${r[0]}</td><td class="n"><b>${r[1]}</b></td><td class="n">${r[2]}</td></tr>`).join('')}</tbody></table></div>
 <h3 class="mt">Insights</h3>${insights(days,s,e).join('')}</div></div>`};

V.payslip=()=>{if(!POLICY.payrollReady)return `<div class="card"><h3>My Payslip</h3><div class="note mt">Payroll isn't live for your account yet — HR will share payslips once it's ready.</div></div>`;const p=pay(emp(ME)),s=p.s,e=p.e;const c=cyc();
 return `<div class="row noprint mb" style="justify-content:flex-end"><button class="btn" onclick="window.print()">🖨 Print / Save PDF</button></div>
 <div class="card slip"><div class="head"><div><b>${e.co}</b><div class="muted">Payslip for ${c.end.toLocaleString('en-IN',{month:'long'})} ${c.end.getFullYear()} · Attendance ${fd(c.start)} – ${fd(c.end)}</div></div><div class="right">${TODAY<=c.end?'<span class="c warn">Projected · cycle open</span>':'<span class="c ok">Final</span>'}</div></div>
 <div class="grid g2" style="gap:6px 20px"><div class="kv"><span>Employee</span><b>${e.name}</b><span>Emp ID</span><b>${e.id}</b><span>Designation</span><b>${e.desig}</b><span>Site / OU</span><b>${e.site} · ${e.ou}</b></div>
 <div class="kv"><span>Date of joining</span><b>${fdy(e.doj)}</b><span>UAN</span><b>${e.uan}</b><span>Bank</span><b>${e.bank}</b><span>Monthly gross</span><b>${inr(e.gross)}</b></div></div>
 <div class="grid g6 mt">${[['Cycle days',s.total],['Present',s.P+s.IN+s.WFH],['Paid leave',s.L],['WO + Hol',s.WO+s.H],['LOP',r1(s.lop)],['Payable',r1(s.payable)]].map(k=>`<div class="lbc"><div class="t">${k[0]}</div><div class="v" style="font-size:18px">${k[1]}</div></div>`).join('')}</div>
 <div class="muted mt" style="font-size:12px">LOP breakup: Absent ${s.A} · Single punch ${s.mpLop} · Half day ${s.HD}×0.5${s.lateDed?' · Late marks '+s.lateMarks+' → '+s.lateDed+' day':''}${s.coAdj?' · Comp-off adjusted −'+s.coAdj:''} = <b>${r1(s.lop)}</b> · OT is compensated as Comp-off (earned this cycle: ${s.co})</div>
 <div class="grid g2 mt"><div class="tw"><table><thead><tr><th>Earnings</th><th class="n">Fixed</th><th class="n">Earned</th></tr></thead><tbody>
 <tr><td>Basic</td><td class="n">${inr(p.basic)}</td><td class="n">${inr(p.eB)}</td></tr><tr><td>Flexi Allowance</td><td class="n">${inr(p.flexi)}</td><td class="n">${inr(p.eF)}</td></tr></tbody><tfoot><tr><td>Gross earned</td><td class="n">${inr(e.gross)}</td><td class="n">${inr(p.earned)}</td></tr></tfoot></table></div>
 <div class="tw"><table><thead><tr><th>Deductions</th><th class="n">Amount</th></tr></thead><tbody><tr><td>Provident Fund (${POLICY.pfRate}%)</td><td class="n">${inr(p.pf)}</td></tr><tr><td>ESIC (${POLICY.esicEE}%)</td><td class="n">${inr(p.esic)}</td></tr><tr><td>Professional Tax (WB)</td><td class="n">${inr(p.pt)}</td></tr><tr><td>TDS</td><td class="n">${inr(p.tds)}</td></tr></tbody><tfoot><tr><td>Total deductions</td><td class="n">${inr(p.ded)}</td></tr></tfoot></table></div></div>
 <div class="card mt" style="background:var(--navy);color:#fff;border:0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><div><div style="color:#b9c8de;font-size:12px">NET PAY</div><div class="big" style="color:var(--gold)">${inr(p.net)}</div></div><div style="font-size:12.5px;color:#dbe4f1;max-width:420px">${words(p.net)}</div></div>
 <div class="muted mt" style="font-size:11.5px">Employer contributions (not part of net): PF ${inr(p.pf)} (EPS ${inr(p.eps)} + EPF ${inr(p.epf)}) · ESIC ${inr(p.esicER)}. System-generated payslip.</div></div>`};

function teamTodayRowHtml(x){return `<tr><td><b>${x.e.name}</b></td><td class="muted">${x.e.site}</td><td>${x.d.status==='F'?'<span class="c grey">Not punched yet</span>':stChip(x.d.status)}${x.d.late&&!x.d.gs?' <span class="c bad">Late</span>':''}</td><td>${m2t(x.d.inM)}</td></tr>`}
function teamTodayBody(){const team=S.role==='hr'?EMPS:myTeam();const tdy=team.map(e=>({e,d:getDays(e.id,cycleOf(ymd(TODAY))).find(x=>x.date===ymd(TODAY))}));
 const rows=tdy.filter(x=>empSearchMatch(x.e,S.teamTodayQ));
 return `<table><thead><tr><th>Employee</th><th>Site</th><th>Status</th><th>In</th></tr></thead><tbody>${rows.map(teamTodayRowHtml).join('')}</tbody></table>`}
function teamTodayUpdate(){const el=$('#teamTodayList');if(el)el.innerHTML=teamTodayBody()}
// Manager panel section F - filter tabs (All/Leave/WFH/Outdoor/Comp-off).
// Scoped to S.role==='mgr' only (flt stays 'all' for S.role==='hr', so the
// HR console's own existing approval inbox is byte-for-byte unchanged).
// Comp-off's own count/list here reads pendingCO() - the SAME client-side
// coLedger() computation the inbox already used, over data already bridged
// into the page (templated-globals pattern) - there is no server fetch and
// therefore no blank/loading state possible for this filter, by
// construction (unlike the Home dashboard's own fast aggregate count,
// which deliberately defers a full-team comp-off scan to a background
// lazy fetch for performance - see MGRC.compOff/mgrPrefetchCompOff).
function teamApprRowsHtml(){const team=S.role==='hr'?EMPS:myTeam();const R=allReq();
 const inbox=S.role==='hr'?R.filter(r=>isPend(r.status)&&!l1Of(r.emp)):R.filter(r=>r.status==='Pending'&&team.some(t=>t.id===r.emp));const coP=pendingCO(S.role==='hr'?EMPS.filter(e=>!l1Of(e.id)):team);
 const qf=e=>empSearchMatch(e,S.teamApprQ);const flt=S.role==='mgr'?(S.apprFilter||'all'):'all';
 const coPF=(flt==='all'||flt==='co'?coP:[]).filter(c=>qf(emp(c.emp)));
 const inboxF=inbox.filter(r=>qf(emp(r.emp))).filter(r=>flt==='all'?true:flt==='leave'?(r.k==='L'&&r.obj.type!=='WFH'):flt==='wfh'?(r.k==='L'&&r.obj.type==='WFH'):flt==='outdoor'?r.k==='O':flt==='co'?false:true);
 return coPF.map(c=>{const e=emp(c.emp);return `<div class="ins"><div class="av" style="background:var(--pur)">${ini(e.name)}</div><div style="flex:1;min-width:0"><b>${e.name}</b> · <span class="c pur">Comp-off credit +${c.days}</span><div class="muted" style="font-size:12px">${fd(c.date)} · ${c.why} · valid till ${fd(c.exp)}</div></div><div class="row" style="flex-direction:column;align-items:stretch"><button class="btn sm ok" onclick="coAct('${c.key}','Approved')">Approve</button><button class="btn sm no" onclick="coAct('${c.key}','Rejected')">Reject</button></div></div>`}).join('')
 +inboxF.map(r=>{const e=emp(r.emp);const hr=needsHR(r.k,r.obj);const bb=r.k==='L'&&r.obj.type!=='WFH'?balances(r.emp)[r.obj.type]:null;const bal=bb?(r.obj.type==='CO'?bb.avail+bb.pend:bb.bal):null;
 // Section F - "a same-date clash warning if another request overlaps the
 // same date(s) for the same employee or conflicts with another approved
 // request" - checked against the SAME real request pool (repReq(), leave
 // + WFH + outdoor together) every other report/export already reads from.
 const clash=repReq().filter(o=>o.emp===r.emp&&String(o.id)!==String(r.id)&&(o.status==='Pending'||o.status==='Approved')&&r.date<=o.to&&o.date<=r.to);
 const cardId='apr-'+r.k+'-'+r.id;
 return `<div class="ins" id="${cardId}"><div class="av" style="background:${r.k==='L'?'var(--info)':'var(--pur)'}">${ini(e.name)}</div><div style="flex:1;min-width:0"><b>${e.name}</b> · <span class="c ${r.k==='L'?'info':'pur'}">${r.label}</span><div class="muted" style="font-size:12px">${fd(r.date)}${r.to!==r.date?'–'+fd(r.to):''} · ${r.days}d · ${r.reason}${r.obj.plan?' · <b>Plan:</b> '+r.obj.plan:''}${r.obj.type==='WFH'?' · WFH '+wfhUsed(r.emp,r.date.slice(0,7))+'/'+POLICY.wfhCap+' this month':''}${bal!=null?' · Bal '+bal:''}</div>${r.obj.type!=='WFH'&&lvLocked(r.obj)?'<span class="c bad">🔒 Cycle closed — cannot approve</span>':lvShort(r.obj)>0?'<span class="c bad">Balance short by '+lvShort(r.obj)+'</span>':''}${clash.length?`<div class="c bad" style="margin-top:3px">⚠ Overlaps ${clash.length} other request${clash.length>1?'s':''} for this employee</div>`:''}${trailH(r.trail)}</div><div class="row" style="flex-direction:column;align-items:stretch">${S.role==='mgr'?`<button class="btn sm ok" onclick="mgrDecide('${r.k}','${r.id}','Approved','${cardId}')">Approve</button><button class="btn sm" onclick="mgrDecide('${r.k}','${r.id}','Review','${cardId}')">Send back</button><button class="btn sm no" onclick="mgrDecide('${r.k}','${r.id}','Rejected','${cardId}')">Reject</button>`:`<button class="btn sm ok" onclick="act('${r.k}','${r.id}','Approved')">Approve</button>${S.role==='hr'?`<button class="btn sm" onclick="act('${r.k}','${r.id}','Review')">Review</button>`:''}<button class="btn sm no" onclick="act('${r.k}','${r.id}','Rejected')">Reject</button>`}</div></div>`}).join('')}
function teamApprUpdate(){const el=$('#teamApprList');if(el)el.innerHTML=teamApprRowsHtml()}
// Section F - "A 'Recently decided' list shows requests this manager has
// already acted on." Scoped to S.role==='mgr' only - the HR console's own
// approval inbox is unaffected (this function is never called there).
function mgrRecentlyDecidedHtml(){
 const team=myTeam();
 const decided=repReq().filter(r=>team.some(t=>t.id===r.emp)&&['Approved','Review','Rejected'].includes(r.status)&&(r.trail||[]).some(t=>t.by===uname()))
  .sort((a,b)=>{const ta=(a.trail||[]).slice().reverse().find(t=>t.by===uname());const tb=(b.trail||[]).slice().reverse().find(t=>t.by===uname());return (tb&&tb.at||0)-(ta&&ta.at||0)}).slice(0,10);
 if(!decided.length)return '';
 return `<div class="sec">Recently decided</div><div class="card"><div class="sheetlist">${decided.map(r=>{const e=emp(r.emp);const last=(r.trail||[]).slice().reverse().find(t=>t.by===uname());return `<div class="rqc"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b style="font-size:13px">${e.name}</b>${reqChip(r.status)}</div><div class="muted" style="font-size:12px">${r.label} · ${fd(r.date)}${r.to!==r.date?'–'+fd(r.to):''}${last&&last.remark?' · "'+last.remark+'"':''}</div></div>`}).join('')}</div></div>`;
}
function teamApprWrapHtml(){const team=S.role==='hr'?EMPS:myTeam();const R=allReq();
 const inbox=S.role==='hr'?R.filter(r=>isPend(r.status)&&!l1Of(r.emp)):R.filter(r=>r.status==='Pending'&&team.some(t=>t.id===r.emp));const coP=pendingCO(S.role==='hr'?EMPS.filter(e=>!l1Of(e.id)):team);
 const tabs=S.role==='mgr'?`<div class="row mb" style="gap:6px;flex-wrap:wrap">${[['all','All',inbox.length+coP.length],['leave','Leave',inbox.filter(r=>r.k==='L'&&r.obj.type!=='WFH').length],['wfh','WFH',inbox.filter(r=>r.k==='L'&&r.obj.type==='WFH').length],['outdoor','Outdoor',inbox.filter(r=>r.k==='O').length],['co','Comp-off',coP.length]].map(x=>`<button class="btn sm ${((S.apprFilter||'all')===x[0])?'p':''}" onclick="S.apprFilter='${x[0]}';teamApprFilterUpdate()">${x[1]} (${x[2]})</button>`).join('')}</div>`:'';
 return tabs+(inbox.length+coP.length===0?'<div class="note o">All caught up 🎉</div>':`<div class="row mb">${empSearchBar('teamApprQ',S.teamApprQ,'Search code or name','S.teamApprQ=this.value;teamApprUpdate()')}</div><div id="teamApprList">${teamApprRowsHtml()}</div>`)+(S.role==='mgr'?mgrRecentlyDecidedHtml():'');
}
function teamApprFilterUpdate(){const el=$('#teamApprWrap');if(el)el.innerHTML=teamApprWrapHtml()}
V.team=()=>{const team=S.role==='hr'?EMPS:myTeam();const R=allReq();
 const inbox=S.role==='hr'?R.filter(r=>isPend(r.status)&&!l1Of(r.emp)):R.filter(r=>r.status==='Pending'&&team.some(t=>t.id===r.emp));const coP=pendingCO(S.role==='hr'?EMPS.filter(e=>!l1Of(e.id)):team);
 const tdy=team.map(e=>({e,d:getDays(e.id,cycleOf(ymd(TODAY))).find(x=>x.date===ymd(TODAY))}));const cnt=k=>tdy.filter(x=>x.d.status===k).length;const days=getDays(ME);
 return `<div class="grid g6 mb">${[['Team size',team.length,''],['In office',cnt('IN'),'acc'],['Late today',tdy.filter(x=>x.d.late&&!x.d.gs).length,'red'],['On leave',cnt('L')+cnt('LWP'),'blue'],['Not punched',cnt('A')+cnt('MP'),'red'],['Pending approval',inbox.length+coP.length,'gold']].map(k=>`<div class="card kpi ${k[2]}"><div class="l">${k[0]}</div><div class="v">${k[1]}</div></div>`).join('')}</div>
 <div class="grid g2"><div class="card"><h3>${S.role==='hr'?'HR approval inbox':'HOD approval inbox'}</h3><div class="sub">${S.role==='hr'?'Employees whose department has no HOD':'Leave, WFH and Comp-off credits of your department · approve = final'}</div>
 <div id="teamApprWrap">${teamApprWrapHtml()}</div></div>
 <div class="card"><h3>Who's in today · ${fd(TODAY)}</h3><div class="sub">Live from Face-ID devices across sites</div>
 <div class="row mb">${empSearchBar('teamTodayQ',S.teamTodayQ,'Search code or name','S.teamTodayQ=this.value;teamTodayUpdate()')}</div>
 <div class="tw" id="teamTodayList">${teamTodayBody()}</div></div></div>
 <div class="card mt"><h3>Team attendance matrix</h3><div class="sub">${cyc().label} · red underline = late mark</div><div class="tw"><table class="mx"><thead><tr><th style="text-align:left">Employee</th>${days.map(d=>`<th style="padding:4px 2px;font-size:10px;text-align:center">${pd(d.date).getDate()}<br><span class="muted">${DOW[d.dow][0]}</span></th>`).join('')}<th class="n">Payable</th><th class="n">LOP</th></tr></thead><tbody>
 ${team.map(e=>{const dd=getDays(e.id),s=summ(dd);return `<tr><td style="text-align:left"><b>${e.name}</b></td>${dd.map(d=>`<td><span class="sq" title="${e.name} · ${fd(d.date)} · ${SN[d.status]}${d.late?' · Late':''}${d.grace?' · Grace':''}${d.co?' · +'+d.co+' CO':''}" style="background:${SC[d.status]};${d.late?'box-shadow:inset 0 -3px 0 var(--bad)':''}">${d.status==='F'?'':CODE(d)[0]}</span></td>`).join('')}<td class="n">${r1(s.payable)}</td><td class="n">${r1(s.lop)}</td></tr>`}).join('')}</tbody></table></div>${legend()}</div>`};

V.reportees=()=>{const team=S.role==='hr'?EMPS:myTeam();
 return `<div class="note mb">Reportee Attendance Report — ${cyc().label}. Tap a card for that person's periodic attendance card.</div><div class="grid g3">${team.map(e=>{const dd=getDays(e.id),s=summ(dd);const last=dd.filter(d=>d.date<=ymd(TODAY)).slice(-2).reverse();
  return `<div class="card" style="cursor:pointer" onclick="S.cardEmp='${e.id}';go('card')"><div class="row" style="flex-wrap:nowrap"><div class="av lg">${avatarInnerHTML(e.id,e.name)}</div><div style="min-width:0"><b>${e.name}</b><div class="muted" style="font-size:12px">${e.id} · ${e.desig}</div><div class="muted" style="font-size:11.5px">${e.dept} · OU ${e.ou}</div></div></div>
  <div class="grid g4 mt" style="gap:6px">${(()=>{const lk=lateKpi(s,e.id);return [['Present',s.P+s.IN,'var(--ok)'],['Absent',s.A,'var(--bad)'],['Week off',s.WO,'#7b8696'],["Holiday's",s.H,'#9a7a00'],['Leave',s.L,'var(--info)'],[lk[0],lk[1],'var(--bad)'],['Comp-off',s.co,'var(--pur)'],['Work hrs',Math.round(s.hSum),'var(--navy)']]})().map(k=>`<div style="text-align:center;background:#f7f9fc;border-radius:8px;padding:6px 2px"><b style="font-size:16px;color:${k[2]}">${k[1]}</b><div class="muted" style="font-size:10.5px">${k[0]}</div></div>`).join('')}</div>
  <div class="mt" style="font-size:12px">${last.map(d=>`<div class="row" style="justify-content:space-between;border-top:1px dashed var(--line);padding-top:5px;margin-top:5px"><span>${DOW[d.dow]}, ${fd(d.date)}</span><span class="muted">${m2t(d.inM)} – ${d.outM!=null?m2t(d.outM):'--:--'}</span><b style="color:${SC[d.status]}">${CODE(d)}</b></div>`).join('')}</div></div>`}).join('')}</div>`};

V.org=()=>{const oc=(e,cls,tag)=>`<div class="oc ${cls||''}"><div class="av">${ini(e.name)}</div><div><b>${e.name}</b><div class="muted" style="font-size:11.5px">${e.desig}</div><div class="muted" style="font-size:11px">${e.dept}</div>${tag?`<span class="c teal" style="margin-top:3px">${tag}</span>`:''}</div></div>`;
 if(S.role==='hr')return `<div class="card"><h3>Organisation · department heads</h3><div class="sub">HODs with manager access approve their department's leave, WFH and Comp-off credits — final approval</div><div class="grid g3 mt">${DEPTS.map(d=>{const h=d.hod&&emp(d.hod);const mem=EMPS.filter(e=>e.dept===d.name&&e.id!==d.hod);return `<div class="rqc" style="margin:0"><div class="row" style="justify-content:space-between"><b>${d.name}</b>${d.mgr&&h?'<span class="c ok">Manager access</span>':'<span class="c grey">No manager access</span>'}</div><div style="margin:8px 0">${h?oc(h,'self','HOD'):'<span class="muted">HOD not set — requests go to HR</span>'}</div><div class="muted" style="font-size:12px">${mem.length} member(s): ${mem.map(e=>e.name.split(' ')[0]).join(', ')||'—'}</div></div>`}).join('')}</div></div>`;
 const self=emp(ME),up=l1Of(ME),up2=(up&&S.role!=='mgr')?l1Of(up.id):null,down=S.role==='mgr'?myTeam():[];
 // Section I (Manager Panel, 2026-12) - "this manager's own reporting head
 // at the top, then the manager themselves, then their team below them" -
 // exactly 3 levels. up2 (the boss's own boss) is suppressed for
 // S.role==='mgr' above so Manager mode shows precisely those 3 levels;
 // the employee's own "Reporting line" view (More -> Reporting line) is
 // completely unchanged - up2 still shows there exactly as it always did.
 return `<div class="card"><h3>Reporting line</h3><div class="sub">${up?`Your leave, WFH & attendance requests go to ${up.name}`:'Your leave, WFH & attendance requests need a reporting head assigned'}</div><div class="org">
 ${up2?`<div class="lvt">HOD</div><div class="lvl">${oc(up2,'','Approver')}</div><div class="vline"></div>`:''}
 ${up?`<div class="lvt">HOD</div><div class="lvl">${oc(up,'','Approver')}</div><div class="vline"></div>`:'<div class="muted mb">Reporting manager not set — contact HR</div>'}
 <div class="lvt">Self</div><div class="lvl">${oc(self,'self',hasMgr(ME)?'HOD · '+myDepts().join(', '):'')}</div>
 ${down.length?`<div class="vline"></div><div class="lvt">Level −1 · ${down.length} team member(s)</div><div class="lvl">${down.map(e=>oc(e)).join('')}</div>`:''}</div></div>`};

/* ================= MANAGER PANEL (2026-12, "Switch to Manager" live
   build - docs/attendance-payroll/design/attendx-manager-panel-demo.html
   is a DESIGN reference only, never copied verbatim - see that file's own
   header). Reuses the app's existing chrome/components throughout: .mhero
   (employee Home's own hero card), .qa (quick-action icon box), avatarInnerHTML,
   openM/closeM/toast (sheet/toast primitives), V.team/V.reportees/V.reports/
   V.org (Approvals, Team Overview, Team Reports, Organisation - all REUSED
   as-is, not rebuilt). Manager mode changes CONTENT only, never the shell. */

// Bootstrap cache (section A - stale-while-revalidate): MGR.data holds the
// last real /api/attendx/manager/bootstrap response; tapping the switch
// shows this instantly while a background refresh silently updates it. No
// cache yet -> V.mgrhome shows a themed skeleton (never blank/spinner-only)
// until the first fetch lands.
const MGRC={data:null,loading:false,lastTs:0,compOff:null,compOffLoading:false};
// Stale-while-revalidate via the SAME shared IndexedDB cache layer
// (attendx-data-cache.js, feature/ess-one-app) every other cached domain in
// this file already uses (essPhotoGet/Set's own identical pattern just
// above) - never a second, separate cache for Manager Panel data, per the
// Owner's explicit instruction. MGRC.data itself stays the in-memory, same-
// session fast path (no IndexedDB round trip needed once already loaded
// this session); the IndexedDB read below only matters for the FIRST
// switch-to-Manager of a fresh page load (instant render from last
// session's cache while the real network fetch runs in the background).
function mgrPrefetch(){
 if(MGRC.loading)return;
 MGRC.loading=true;
 const cache=window.AXDataCache;
 const fromCache=(cache&&!MGRC.data)?cache.getCachedManagerBootstrap(ME).then(row=>{
  if(row&&row.data&&!MGRC.data){MGRC.data=row.data;if(S.role==='mgr')render()}
 }).catch(()=>{}):Promise.resolve();
 fromCache.then(()=>fetch('/api/attendx/manager/bootstrap').then(r=>r.json()).then(j=>{
  MGRC.loading=false;
  if(j&&j.ok){MGRC.data=j.data;MGRC.lastTs=Date.now();if(S.role==='mgr')render();if(cache)cache.setCachedManagerBootstrap(ME,j.data).catch(()=>{})}
 }).catch(()=>{MGRC.loading=false}));
}
function mgrPrefetchCompOff(){
 if(MGRC.compOffLoading)return;
 MGRC.compOffLoading=true;
 fetch('/api/attendx/manager/pending-comp-off').then(r=>r.json()).then(j=>{
  MGRC.compOffLoading=false;
  if(j&&j.ok){MGRC.compOff=j.data.compOff;if(S.role==='mgr')render()}
 }).catch(()=>{MGRC.compOffLoading=false});
}
// Mutual exclusivity (section E) + the day's own bucket -> one short, real
// (never invented) line of context for a tile-sheet card, driven purely by
// the real per-member fields the bootstrap already computed server-side.
function mgrMemberLine(m){
 if(m.bucket==='P')return (m.withinGrace?'Within grace window':'On time')+' · IN '+(m.inTime||'—')+(m.outTime?' · OUT '+m.outTime:'');
 if(m.bucket==='L')return 'IN '+(m.inTime||'—')+' · '+m.lateMinutes+' min after shift start'+(m.lateMarksAccumulated!=null?' · '+m.lateMarksAccumulated+(m.lateMarksDivisor?' of '+m.lateMarksDivisor:'')+' late mark(s) this cycle · '+m.lateMarksEffect:'');
 if(m.bucket==='H')return (m.halfDayReason==='cutoff'?'Half day · shift cutoff rule':'Half day · hours worked below threshold')+(m.workedHours!=null?' · worked '+m.workedHours.toFixed(1)+'h of '+(m.requiredHours||'—')+'h required':'');
 if(m.bucket==='V')return m.leaveType+' · '+fd(m.from)+(m.to!==m.from?'–'+fd(m.to):'')+(m.appliedOn?' · applied '+fdy(m.appliedOn.slice(0,10)):'')+(m.approvedBy?' · approved by '+m.approvedBy:'')+(m.reason?' · '+m.reason:'');
 if(m.bucket==='W')return 'WFH '+fd(m.from)+(m.to!==m.from?'–'+fd(m.to):'')+(m.approvedBy?' · approved by '+m.approvedBy:'')+(m.checkinTime?' · checked in '+m.checkinTime:' · no check-in recorded yet')+(m.workPlan?' · plan: '+m.workPlan:'');
 if(m.bucket==='O')return 'Outdoor '+fd(m.from)+(m.to!==m.from?'–'+fd(m.to):'')+' · '+(m.place||'—')+' · '+(m.duty||'')+(m.approvedBy?' · approved by '+m.approvedBy:'')+(m.checkinTime?' · check-in '+m.checkinTime:' · no check-in recorded yet');
 if(m.bucket==='N')return 'Shift starts '+(m.shiftStart||'—')+' · no check-in · no covering leave/WFH/outdoor application · '+(m.note||'');
 return '';
}
function mgrTileSheet(bucket){
 const d=MGRC.data;if(!d)return;
 const rows=(d.today.members||[]).filter(m=>m.bucket===bucket);
 const title={P:'Present',L:'Late',H:'Half day',V:'On leave',W:'WFH',O:'Outdoor',N:'Not marked'}[bucket]||bucket;
 openM(`<h3 style="margin:0 0 4px;color:var(--navy)">${title} · ${rows.length}</h3><div class="sub">${fdy(d.today.dateYmd)}</div>
 <div class="sheetlist" style="margin-top:8px">${rows.map(m=>`<div class="rqc"><b style="font-size:13px">${m.name}</b> <span class="muted" style="font-size:11.5px">${m.empCode}${m.shiftLabel?' · '+m.shiftLabel:''}</span>
 <div class="muted" style="font-size:12px;margin-top:3px">${mgrMemberLine(m)}</div>
 ${m.shiftHasGrace!=null?`<div class="muted" style="font-size:11.5px;margin-top:2px">${m.shiftHasGrace?'Grace used this cycle '+(m.graceUsedThisCycle||0)+' of '+(m.graceCapThisCycle||0):(m.lateMinutes>0?'Late this cycle':'')}</div>`:''}
 </div>`).join('')||'<div class="muted">No one in this category right now</div>'}</div>`);
}
function mgrNotMarkedSheet(){mgrTileSheet('N')}
// Live board (section G) - Not marked first, then Half day, Late, Outdoor,
// On leave/WFH, Present, Off last - the exact order the spec asks for,
// built from the SAME real per-member bucket data as the Home tiles (no
// second, drifting status calculation).
const MGR_BOARD_ORDER=['N','H','L','O','V','W','P','OFF'];
const MGR_BUCKET_DOT={P:'🟢',L:'🟠',H:'🟡',V:'🔵',W:'🔵',O:'🟣',N:'🔴',OFF:'⚪'};
V.mgrboard=()=>{
 const d=MGRC.data;
 if(!d)return mgrSkeleton();
 const members=(d.today.members||[]).slice().sort((a,b)=>MGR_BOARD_ORDER.indexOf(a.bucket)-MGR_BOARD_ORDER.indexOf(b.bucket));
 return `<div class="card"><h3>Live board</h3><div class="sub">${fdy(d.today.dateYmd)} · ordered by what needs attention first</div>
 <div class="sheetlist" style="margin-top:8px">${members.map(m=>`<div class="rqc"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span>${MGR_BUCKET_DOT[m.bucket]||'⚪'} <b style="font-size:13px">${m.name}</b> <span class="muted" style="font-size:11.5px">${m.empCode}</span></span><span class="muted" style="font-size:12px">${m.bucket==='OFF'?'Off today':(MANAGER_PANEL_BUCKET_LABEL[m.bucket]||m.bucket)}</span></div><div class="muted" style="font-size:12px;margin-top:3px">${m.bucket==='OFF'?(m.compOff?'Comp-off: '+m.compOff:'Week-off/holiday'):mgrMemberLine(m)}</div></div>`).join('')}</div></div>`;
};
const MANAGER_PANEL_BUCKET_LABEL={P:'Present',L:'Late',H:'Half day',V:'On leave',W:'WFH',O:'Outdoor',N:'Not marked'};
// Team matrix (section G) - reuses the SAME day-by-day evalDay-derived
// client data (getDays/summ) V.team's own matrix already used, just as its
// own dedicated view (a sticky name column via position:sticky, not a new
// data source) so "Team matrix" can be its own quick action/bottom-nav
// destination distinct from Approvals/Live board.
function mgrMatrixLegend(){return legend()}
V.mgrmatrix=()=>{
 const team=myTeam();const days=getDays(ME);
 return `<div class="card"><h3>Team matrix</h3><div class="sub">${cyc().label} · scroll horizontally for the full cycle · name column stays fixed</div>
 <div class="tw" style="overflow:auto"><table class="mx"><thead><tr><th style="text-align:left;position:sticky;left:0;background:var(--card);z-index:1">Employee</th>${days.map(d=>`<th style="padding:4px 2px;font-size:10px;text-align:center">${pd(d.date).getDate()}<br><span class="muted">${DOW[d.dow][0]}</span></th>`).join('')}<th class="n">Payable</th><th class="n">LOP</th></tr></thead><tbody>
 ${team.map(e=>{const dd=getDays(e.id),s=summ(dd);return `<tr><td style="text-align:left;position:sticky;left:0;background:var(--card)"><b>${e.name}</b></td>${dd.map(d=>`<td><span class="sq" title="${e.name} · ${fd(d.date)} · ${SN[d.status]}${d.late?' · Late':''}${d.grace?' · Grace':''}${d.co?' · +'+d.co+' CO':''}" style="background:${SC[d.status]};${d.late?'box-shadow:inset 0 -3px 0 var(--bad)':''}">${d.status==='F'?'':CODE(d)[0]}</span></td>`).join('')}<td class="n">${r1(s.payable)}</td><td class="n">${r1(s.lop)}</td></tr>`}).join('')}</tbody></table></div>${mgrMatrixLegend()}</div>`;
};
// Approve/Reject/Send-back with an enforced reason (section F - "Send back
// and Reject REQUIRE a reason"). Scoped to S.role==='mgr' only - the HR
// console's own existing Approve/Review/Reject buttons (teamApprRowsHtml)
// still call act() directly with no remark, completely unchanged.
// Optimistic slide-out (section F - "the card visually resolves/slides out
// of the pending list immediately on tap, before the server confirms") -
// a short CSS transition (.apr-slideout, manager-panel.css) plays on the
// SPECIFIC tapped card, then act()'s own real mutation + re-render runs.
// act()'s real server write happens in the background, via apBridgeWrite.js's
// wrapActCoAct - that existing wrapper only ever showed a generic warning
// toast on failure, never reverting the optimistic local mutation (checked
// directly, not assumed). Section F explicitly wants a real revert on
// failure, so a small, additive registry closes that gap here WITHOUT
// touching apBridgeWrite.js's own generic behavior for every other write
// path it wraps (leave/WFH apply, outdoor requests, comp-off decide, etc.) -
// only this one decide call registers a revert function; apBridgeWrite.js's
// own failure handler looks it up by id and runs it (additive, optional,
// a complete no-op for every call site that never registers one).
window.__mgrDecideReverts=window.__mgrDecideReverts||{};
function mgrSlideOutThenAct(cardSelId,fn){
 const el=cardSelId&&document.getElementById(cardSelId);
 if(el){el.classList.add('apr-slideout');setTimeout(fn,200)}else fn();
}
function mgrRegisterDecideRevert(id){
 const o=LEAVES.find(x=>String(x.id)===String(id));if(!o)return;
 const before={status:o.status,trail:(o.trail||[]).slice()};
 window.__mgrDecideReverts[id]=()=>{o.status=before.status;o.trail=before.trail;render()};
}
function mgrDecide(k,id,st,cardSelId){
 if(st==='Approved'){if(k==='L')mgrRegisterDecideRevert(id);mgrSlideOutThenAct(cardSelId,()=>{act(k,id,'Approved');toast('Approved ✔ · employee notified')});return}
 openM(`<h3 style="margin:0 0 6px;color:var(--navy)">${st==='Review'?'Send back':'Reject'} — reason required</h3>
 <div class="sub">The employee will see this reason in their own app.</div>
 <textarea id="mgrRsn" class="inp" rows="3" style="margin-top:8px;width:100%" placeholder="Reason..."></textarea>
 <div class="row mt" style="justify-content:flex-end;gap:8px"><button class="btn sm" onclick="closeM()">Cancel</button><button class="btn sm ${st==='Rejected'?'no':''}" onclick="mgrDecideConfirm('${k}','${id}','${st}','${cardSelId}')">${st==='Review'?'Send back':'Reject'}</button></div>`);
}
function mgrDecideConfirm(k,id,st,cardSelId){
 const v=($('#mgrRsn')||{}).value||'';
 if(!v.trim()){toast('A reason is required');return}
 closeM();if(k==='L')mgrRegisterDecideRevert(id);mgrSlideOutThenAct(cardSelId,()=>{act(k,id,st,v.trim());toast((st==='Review'?'Sent back':'Rejected')+' · employee notified')});
}
// More (section J) - manager's own profile/settings tab. Reuses the SAME
// sheet (openM) the employee More already uses - manager mode changes
// CONTENT only. Notification toggles were originally built here with a
// dedicated /manager/notification-prefs route, kept HIDDEN since no real
// delivery mechanism existed yet at the time. Removed (2026-12, rebase
// onto bf9eae9) now that feature/push-notifications landed its own real,
// device-scoped, role-aware mechanism (push-client.js's renderMoreSlot(),
// wired into the #axPushMoreSlot slot above) - that is now the one real
// notification-prefs path for both roles; this own parallel, in-memory,
// never-actually-shown mechanism would only have confused later
// maintainers, so it's removed rather than left as dead code.
function essMgrMore(){
 const e=emp(ME);const d=MGRC.data;const team=myTeam();const up=l1Of(ME);
 const decided=(LEAVES||[]).filter(l=>team.some(t=>t.id===l.emp)&&['Approved','Review','Rejected'].includes(l.status)&&(l.trail||[]).some(t=>t.by===uname()));
 const appr=decided.filter(l=>l.status==='Approved').length,sb=decided.filter(l=>l.status==='Review').length,rej=decided.filter(l=>l.status==='Rejected').length;
 // Average response time (section J) - decision timestamp minus applied
 // timestamp, averaged. Real bridged data carries precise epoch-ms
 // timestamps (leaveRequestService.js: `appliedAt`/trail entries' own
 // `at` field) - only the LOCAL DEMO fixture's own tr() helper uses a
 // display-only date string instead, which never reaches production (
 // apBridgeService always substitutes real LEAVES before this script is
 // ever served) - entries without a numeric timestamp are simply skipped
 // here rather than guessed at.
 const responseMs=decided.map(l=>{
  const appliedAt=typeof l.appliedAt==='number'?l.appliedAt:(l.trail&&l.trail[0]&&typeof l.trail[0].at==='number'?l.trail[0].at:null);
  const decidedEntry=(l.trail||[]).slice().reverse().find(t=>t.by===uname()&&typeof t.at==='number');
  return (appliedAt!=null&&decidedEntry)?Math.max(0,decidedEntry.at-appliedAt):null;
 }).filter(ms=>ms!=null);
 const avgResponseTxt=(()=>{
  if(!responseMs.length)return '—';
  const avgMs=responseMs.reduce((a,b)=>a+b,0)/responseMs.length;
  const hrs=avgMs/3600000;
  return hrs<24?r1(hrs)+' hr':r1(hrs/24)+' day'+(hrs/24>=2?'s':'');
 })();
 openM(`<div class="row" style="flex-wrap:nowrap;margin-bottom:12px"><div class="av lg">${avatarInnerHTML(e.id,e.name)}</div><div style="flex:1;min-width:0"><b>${e.name}</b><div class="muted" style="font-size:12px">HOD · ${myDepts().join(', ')}</div><div class="muted" style="font-size:11.5px">${roleLine()}</div></div></div>
 <div class="kv"><span>Approver for</span><b>${team.length} people</b><span>Approved this cycle</span><b>${appr}</b><span>Sent back</span><b>${sb}</b><span>Rejected</span><b>${rej}</b><span>Avg response time</span><b>${avgResponseTxt}</b><span>Reports to</span><b>${up?up.name:'—'}</b></div>
 <div id="axPushMoreSlot"></div>
 <div class="row mt" style="justify-content:space-between"><button class="btn sm" onclick="closeM();go('org')">Reporting line</button><button class="btn sm no" onclick="essLogout()">Sign out</button></div>
 <div class="muted mt" style="font-size:11px">Manager access comes from HR data automatically. You can't approve your own requests.</div>`);
 // AttendX Web Push PWA (2026-12, feature/push-notifications, rebase-merge
 // integration 2026-12) - mirrors essMore()'s own identical hook. The
 // manager-panel build originally kept its own notification toggle UI
 // HIDDEN here on purpose (no delivery mechanism existed yet at the time) -
 // now that push-client.js's real, role-aware renderMoreSlot() exists
 // (confirmed to already branch on S.role==='mgr' for "New requests"/"Daily
 // team summary" vs the employee's "Request updates"), the slot is wired in
 // for real, same guarded pattern as essMore().
 if(window.ApPush&&window.ApPush.renderMoreSlot)try{window.ApPush.renderMoreSlot()}catch(_){}
}
function mgrFabSheet(){
 const d=MGRC.data;const pend=d?d.pending.total:0;
 const it=[['☷','Review approvals',"closeM();go('team')",pend+' pending'],['☰','Live board',"closeM();go('mgrboard')",''],['▦','Team matrix',"closeM();go('mgrmatrix')",''],['⎙','Download team report',"closeM();go('reports')",'']];
 openM(`<h3 style="margin:0 0 6px;color:var(--navy)">Quick actions</h3><div class="sheetlist">${it.map(x=>`<a onclick="${x[2]}"><i>${x[0]}</i><div>${x[1]}<small>${x[3]}</small></div></a>`).join('')}</div>`);
}
function mgrSkeleton(){return `<div class="mhero mgr-skel"><div class="row" style="justify-content:space-between"><div style="height:14px;width:120px;background:rgba(255,255,255,.18);border-radius:6px"></div></div><div style="height:70px"></div></div><div class="card mgr-skel" style="height:110px;margin-top:12px"></div><div class="mgr-tiles mt">${[1,2,3,4,5,6,7].map(()=>`<div class="mgr-tile mgr-skel" style="height:64px"></div>`).join('')}</div>`}
function mgrRingSvg(pct){const r=30,c=2*Math.PI*r,off=c-(Math.max(0,Math.min(100,pct))/100)*c;
 return `<svg width="76" height="76" viewBox="0 0 76 76"><circle cx="38" cy="38" r="${r}" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="8"/><circle cx="38" cy="38" r="${r}" fill="none" stroke="var(--gold)" stroke-width="8" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 38 38)"/><text x="38" y="43" text-anchor="middle" font-size="18" font-weight="700" fill="#fff">${pct}%</text></svg>`}
V.mgrhome=()=>{
 const d=MGRC.data;
 if(!d){mgrPrefetch();return mgrSkeleton()}
 if(!d.isManager)return `<div class="note">Manager access is not enabled for you.</div>`;
 const t=d.today;const pendTotal=t?0:0;const pend=d.pending.total+((MGRC.compOff||[]).length);
 const qa=[['☷','Approvals',"go('team')",pend],['☰','Live board',"go('mgrboard')",0],['▦','Team matrix',"go('mgrmatrix')",0],['☺','Team overview',"go('reportees')",0],['⎙','Team reports',"go('reports')",0],['⌬','Organisation',"go('org')",0],['🎉','Holidays',"holModal()",0]];
 const tiles=[['P','Present'],['L','Late'],['H','Half day'],['V','On leave'],['W','WFH'],['O','Outdoor'],['N','Not marked']];
 const tileSub={O:'Outdoor visit'};
 const previewReqs=[].concat(d.pending.leave||[],d.pending.wfh||[],d.pending.outdoor||[]).slice(0,3);
 const asOf=new Date(d.generatedAtMs||Date.now());
 const sh=wkShift(ME);
 return `<div class="mhero"><div class="ax-orb ax-o3"></div><div class="ax-orb ax-o1"></div><div class="ax-orb ax-o2"></div>
 <div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div><div style="font-size:11.5px;color:#b9c8de">${DOWF[TODAY.getDay()]}, ${fdy(TODAY)}</div><b style="font-size:18px">My team today</b></div><span class="c" style="background:rgba(255,255,255,.14);color:#fff">${sh.code}${sh.s?' · '+sh.s+'–'+sh.e:''}</span></div>
 <div class="row" style="justify-content:space-between;align-items:center;margin-top:10px;flex-wrap:nowrap"><div>${mgrRingSvg(t.ringPct)}</div><div style="flex:1;padding-left:12px">
 <div style="font-size:13px;font-weight:700;color:#fff">Team members ${t.teamSize}</div>
 <div style="font-size:12px;color:#dfe8f5;margin-top:4px">🟢 ${t.checkedIn} checked in</div>
 <div style="font-size:12px;color:#dfe8f5;margin-top:2px">🔵 ${t.onLeaveOrWfh} on leave / WFH</div>
 <div style="font-size:12px;color:#dfe8f5;margin-top:2px">🔴 ${t.notMarked} not marked</div></div></div>
 <div class="row mt" style="gap:8px"><button class="btn sm" style="flex:1" onclick="go('mgrboard')">Live board</button><button class="btn sm p" style="flex:1" onclick="go('team')">${pend} to approve</button></div></div>
 <div class="card"><div class="qa">${qa.map(q=>`<a onclick="${q[2]}" style="position:relative">${q[3]?`<span class="badge" style="position:absolute;top:2px;right:10px">${q[3]}</span>`:''}<i>${q[0]}</i>${q[1]}</a>`).join('')}</div></div>
 <div class="sec">Today at a glance <span class="muted" style="font-size:11.5px">● Live · as of ${String(asOf.getHours()).padStart(2,'0')}:${String(asOf.getMinutes()).padStart(2,'0')}</span></div>
 <div class="mgr-tiles">${tiles.map(([k,l])=>`<div class="mgr-tile" onclick="mgrTileSheet('${k}')"><b>${t.counts[k]||0}</b><span>${l}</span>${tileSub[k]?`<small>${tileSub[k]}</small>`:''}</div>`).join('')}</div>
 <div class="sec">Pending approvals <a onclick="go('team')">+${Math.max(0,pend-previewReqs.length)} more ›</a></div>
 <div class="card">${previewReqs.length?previewReqs.map(r=>`<div class="rqc"><b style="font-size:13px">${emp(r.empCode||r.emp).name}</b> <span class="muted" style="font-size:11.5px">${r.type||r.leaveType||''}</span><div class="muted" style="font-size:12px">${fd(r.from||r.date)}${r.to&&r.to!==r.from?'–'+fd(r.to):''}</div></div>`).join(''):'<div class="note o">All caught up 🎉</div>'}</div>
 <div class="sec">This week</div>
 <div class="card">${mgrWeekChart()}</div>`;
};
function mgrWeekChart(){
 const team=myTeam();if(!team.length)return '<div class="muted">No team members yet</div>';
 const dates=[6,5,4,3,2,1,0].map(n=>addD(TODAY,-n));
 const data=dates.map(dt=>{const ds=ymd(dt);const isHol=team.some(e=>shiftOf(dt,e.id).hol);
  let present=0,total=0;team.forEach(e=>{const dd=getDays(e.id).find(x=>x.date===ds);if(!dd)return;if(dd.status==='WO'||dd.status==='H')return;total++;if(['P','IN','WFH','L','HD','O'].includes(dd.status)||dd.co)present++});
  return {v:total?Math.round(present/total*100):0,l:DOW[dt.getDay()],c:isHol?'#c9a227':'var(--teal)',t:DOWF[dt.getDay()]+(isHol?' · Holiday':'')+' · '+present+'/'+total+' present'};
 });
 return barChart(data,{max:100,fmt:v=>Math.round(v)+'%'});
}

/* Attendance (Punch IN/OUT) report (2026-12, direct instruction) - console-only
 (the server route behind this is hrAuth-gated, an AttendX employee session can
 never reach it - see attendancePayrollRoutes.js's own "Reports - Attendance
 (Punch IN/OUT) report" comment). Deliberately NOT a templated-globals view like
 every other report here - real server route + its own client fetch, an accepted
 exception (see CLAUDE.md's own "Attendance Report - accepted exception" section
 for why: report and payroll must share one engine so the numbers always match,
 and the underlying data is too large to also hold fully expanded in PUNCHES).
 No demo seed, pure real data - same posture as AUDIT/DEVROWS/BLOCKED above. */
let AR_EMPLOYEES=[];let AR_SITES=[];let AR_ROWS=[];let AR_EMPS_OUT=[];let AR_DATELIST=[];let AR_META_LOADED=false;
// Late/Grace/OT Phase 5 (ROADMAP C23, 2026-12) - 3 new report tabs, same
// "console-only, real server route, no demo seed" posture as the
// Attendance Report above (own state bag S.lgr / own data globals, never
// sharing AR_* - kept fully decoupled so this addition can never disturb
// the already-shipped Attendance Report's own state machine).
const LGR_KINDS={
 LateGraceReport:{route:'late-grace',title:'Late & Grace report',sub:'Every late arrival, grace use, and very-late Half Day in the selected range'},
 OvertimeReport:{route:'overtime',title:'Overtime report',sub:'Every day with overtime after required completion - any shift type, report-only where the policy has no Comp-off conversion'},
 WorkingHoursReport:{route:'working-hours',title:'Working hours report',sub:'Every worked day - actual hours vs. the required completion time'}
};
let LGR_EMPLOYEES=[];let LGR_EMP_LOADED=false;let LGR_ROWS=[];let LGR_EMPS_OUT=[];
function repOnTypeChange(){if(S.rf.type==='AttendanceReport')arOnTypeChange();else if(LGR_KINDS[S.rf.type])lgrOnTypeChange()}
// Manager panel section H - Team Reports client screen (2026-12). The
// server side (POST /manager/reports/run|export.csv|export.pdf,
// managerPanelService-adjacent scoping in attendxRoutes.js's own
// scopedReportRows) already existed, tested and secured - this is the
// client UI to actually drive it. Deliberately its own small state object
// (S.mrf) and its own result cache (MGR_REPORT_RESULT), never reusing
// S.rf/repRows() - those belong to the HR console's own Requests-only
// report screen (a different, pre-existing feature with a different data
// source - client-side repReq() filtering - left completely untouched).
// Employee multi-select REUSES the existing repEmpList/repEmpTog/
// repEmpAll/repEmpShown building blocks as-is (they already resolve to
// myTeam() for any non-'hr' role) - only the picker's own open/apply
// wrapper is new, writing into S.mrf.emps instead of S.rf.emps.
const MGR_REPORT_TYPES=[
 ['attendanceSummary','Attendance summary',false,false],
 ['absentDays','Absent days',true,false],
 ['halfDays','Half days',true,false],
 ['lateMarks','Late marks',true,false],
 ['outdoorDays','Outdoor duty days',true,false],
 ['wfhDays','WFH days',true,false],
 ['leaveTaken','Leave taken',true,false],
 ['punchLog','Daily punch log (in/out/hours)',false,false],
 ['requests','Requests',false,true]
];
let MGR_REPORT_RESULT=null,MGR_REPORT_LOADING=false,MGR_REPORT_ERROR=null;
function mgrRepInit(){if(!S.mrf){const to=ymd(TODAY),from=ymd(addD(TODAY,-29));S.mrf={type:'attendanceSummary',from,to,op:'gt',x:3,status:'All',emps:[]}}}
function mgrRepTypeMeta(type){return MGR_REPORT_TYPES.find(t=>t[0]===type)||MGR_REPORT_TYPES[0]}
async function mgrRepRun(){
 mgrRepInit();MGR_REPORT_LOADING=true;MGR_REPORT_ERROR=null;render();
 try{
  const res=await fetch('/api/attendx/manager/reports/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(S.mrf)});
  const j=await res.json().catch(()=>null);
  MGR_REPORT_LOADING=false;
  if(!res.ok||!j||!j.ok){MGR_REPORT_ERROR=(j&&j.error)||'Could not run this report.';MGR_REPORT_RESULT=null}
  else{MGR_REPORT_RESULT=j;MGR_REPORT_ERROR=null}
 }catch(e){MGR_REPORT_LOADING=false;MGR_REPORT_ERROR='Could not reach the server — check connection and retry.'}
 render();
}
async function mgrRepDownload(fmt){
 mgrRepInit();
 try{
  const res=await fetch('/api/attendx/manager/reports/export.'+fmt,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(S.mrf)});
  if(!res.ok){toast('Could not download the report');return}
  const blob=await res.blob();
  const cd=res.headers.get('Content-Disposition')||'';
  const m=cd.match(/filename="([^"]+)"/);
  const filename=m?m[1]:('Team_report.'+fmt);
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;document.body.appendChild(a);a.click();a.remove();
  toast('Downloaded '+filename);
 }catch(e){toast('Could not download the report')}
}
function mgrRepEmpPick(){S.rpTmp=(S.mrf.emps||[]).slice();S.rpQ='';S.rpD='All';openM(`<div class="hd" style="margin-bottom:6px"><h3 style="margin:0;color:var(--navy)">Select employees</h3><span class="c teal" id="rpCnt"></span></div>
 <div class="row" style="gap:8px;flex-wrap:nowrap">${empSearchBar('rpQ',S.rpQ,'Search name or ID…','S.rpQ=this.value;repEmpList()')}<select class="inp" style="width:auto" onchange="S.rpD=this.value;repEmpList()"><option value="All">All depts</option>${[...new Set(myTeam().map(e=>e.dept))].sort().map(d=>`<option>${d}</option>`).join('')}</select></div>
 <div class="row" style="justify-content:space-between;margin:8px 2px"><label style="font-size:13px;cursor:pointer"><input type="checkbox" id="rpAll" onchange="repEmpAll(this.checked)"> Select all shown</label><a class="muted" style="cursor:pointer;font-size:12.5px" onclick="S.rpTmp=[];repEmpList()">Clear</a></div>
 <div id="rpList" class="rplist"></div>
 <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick="S.mrf.emps=S.rpTmp.slice();closeM();mgrRepRun()">Done</button></div>`);repEmpList()}
function mgrRepTable(type,rows){
 const cols=type==='attendanceSummary'?['Present','Half day','Late','Leave','WFH','Absent']:
  type==='punchLog'?['Date','Status','In','Out','Hours']:
  type==='requests'?['Date','Type','Status','Days']:['Count'];
 return `<div class="tw mt"><table><thead><tr><th>Employee</th>${cols.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>{
  const cells=type==='attendanceSummary'?[r.present,r.half,r.late,r.leave,r.wfh,r.absent]:
   type==='punchLog'?[fd(r.date),r.status,r.inM!=null?m2t(r.inM):'--:--',r.outM!=null?m2t(r.outM):'--:--',r.work!=null?r.work.toFixed(2):'']:
   type==='requests'?[fd(r.date),r.type,r.status,r.days!=null?r.days:'']:[r.count];
  return `<tr><td><b>${r.name}</b><div class="muted" style="font-size:11px">${r.empCode}</div></td>${cells.map(c=>`<td>${c}</td>`).join('')}</tr>`;
 }).join('')}</tbody></table></div>`;
}
function mgrReportsView(){
 mgrRepInit();
 if(!MGR_REPORT_RESULT&&!MGR_REPORT_LOADING&&!MGR_REPORT_ERROR)mgrRepRun();
 const F=S.mrf;const meta=mgrRepTypeMeta(F.type);
 const chips=(F.emps||[]).map(id=>{const e=emp(id);return e?`<span class="c info">${e.name} <a style="cursor:pointer;margin-left:4px" onclick="S.mrf.emps=S.mrf.emps.filter(x=>x!=='${id}');mgrRepRun()">✕</a></span>`:''}).join('');
 const rows=(MGR_REPORT_RESULT&&MGR_REPORT_RESULT.rows)||[];
 const truncated=MGR_REPORT_RESULT&&MGR_REPORT_RESULT.truncated;
 return `<div class="card mb"><h3>Team reports</h3><div class="sub">Server-computed, scoped to your own real reportees</div>
 <div class="grid g2" style="gap:10px">
 <div><label class="muted" style="font-size:12px">Report type</label><select class="inp" onchange="S.mrf.type=this.value;MGR_REPORT_RESULT=null;mgrRepRun()">${MGR_REPORT_TYPES.map(t=>`<option value="${t[0]}" ${F.type===t[0]?'selected':''}>${t[1]}</option>`).join('')}</select></div>
 <div style="min-width:0"><label class="muted" style="font-size:12px">Employees</label><button type="button" class="inp msel" onclick="mgrRepEmpPick()"><span>${!F.emps.length?'Whole team':F.emps.length===1?((emp(F.emps[0])||{}).name||F.emps[0]):F.emps.length+' selected'}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button></div>
 <div><label class="muted" style="font-size:12px">From</label><input type="date" class="inp" value="${F.from}" onchange="S.mrf.from=this.value;mgrRepRun()"></div>
 <div><label class="muted" style="font-size:12px">To</label><input type="date" class="inp" value="${F.to}" onchange="S.mrf.to=this.value;mgrRepRun()"></div>
 ${meta[2]?`<div><label class="muted" style="font-size:12px">Condition</label><select class="inp" onchange="S.mrf.op=this.value;mgrRepRun()"><option value="gt" ${F.op==='gt'?'selected':''}>More than</option><option value="eq" ${F.op==='eq'?'selected':''}>Exactly</option><option value="lt" ${F.op==='lt'?'selected':''}>Less than</option></select></div>
 <div><label class="muted" style="font-size:12px">Days</label><input type="number" min="0" class="inp" value="${F.x}" onchange="S.mrf.x=this.value;mgrRepRun()"></div>`:''}
 ${meta[3]?`<div><label class="muted" style="font-size:12px">Status</label><select class="inp" onchange="S.mrf.status=this.value;mgrRepRun()">${['All','Pending','Approved','Review','Rejected'].map(s=>`<option value="${s}" ${F.status===s?'selected':''}>${s}</option>`).join('')}</select></div>`:''}
 </div>
 ${chips?`<div class="row mt" style="gap:6px;flex-wrap:wrap">${chips}<a class="muted" style="cursor:pointer;font-size:12px" onclick="S.mrf.emps=[];mgrRepRun()">Clear all</a></div>`:''}
 <div class="row mt" style="gap:8px"><button class="btn p" onclick="mgrRepRun()">Run report</button>${rows.length?`<button class="btn sm" onclick="mgrRepDownload('csv')">⬇ CSV</button><button class="btn sm" onclick="mgrRepDownload('pdf')">⬇ PDF</button>`:''}</div>
 </div>
 ${MGR_REPORT_LOADING?'<div class="card mt"><div class="muted">Running report…</div></div>':''}
 ${MGR_REPORT_ERROR?`<div class="card mt"><div class="note b">${MGR_REPORT_ERROR}</div></div>`:''}
 ${MGR_REPORT_RESULT&&!MGR_REPORT_LOADING?`<div class="card mt"><div class="sub">${MGR_REPORT_RESULT.total} result(s)${truncated?' — showing first 200, download for the full set':''}</div>
 ${truncated?`<div class="row mt"><button class="btn sm" onclick="mgrRepDownload('csv')">⬇ Download all (CSV)</button><button class="btn sm" onclick="mgrRepDownload('pdf')">⬇ Download all (PDF)</button></div>`:
 rows.length?mgrRepTable(F.type,rows):'<div class="muted mt">No matching records</div>'}
 </div>`:''}`;
}
V.reports=()=>{if(S.role==='mgr')return mgrReportsView();const F=S.rf;const team=S.role==='hr'?EMPS:myTeam();const isAR=APP==='console'&&F.type==='AttendanceReport';const isLGR=APP==='console'&&!!LGR_KINDS[F.type];
 const rows=(isAR||isLGR)?[]:repReq().filter(r=>team.some(t=>t.id===r.emp)&&(F.type==='All'||r.type===F.type)&&(F.status==='All'||r.status===F.status)&&(!F.emps.length||F.emps.includes(r.emp))&&r.date<=F.to&&r.to>=F.from);
 const groups=[['LeaveApply','Leave Application Report'],['WFHApply','WFH Application Report'],['ODApply','Outdoor Duty Report']],GL={LeaveApply:'Leave Apply',WFHApply:'WFH Apply',ODApply:'Outdoor Duty'};
 const sel=(id,opts,key)=>`<select class="inp" onchange="S.rf.${key}=this.value;${key==='type'?'repOnTypeChange();':''}render()">${opts.map(o=>`<option value="${o[0]}" ${F[key]===o[0]?'selected':''}>${o[1]}</option>`).join('')}</select>`;
 return `<div class="card mb"><h3>Reports</h3><div class="sub">Filter by request type, status, employee and date range</div><div class="grid g4" style="gap:10px">
 <div><label class="muted" style="font-size:12px">Request type</label>${sel('t',[['All','All'],...groups.map(g=>[g[0],GL[g[0]]]),...(APP==='console'?[['AttendanceReport','Attendance (Punch IN/OUT)'],['LateGraceReport','Late & Grace'],['OvertimeReport','Overtime'],['WorkingHoursReport','Working hours']]:[])],'type')}</div>
 ${(isAR||isLGR)?'':`<div><label class="muted" style="font-size:12px">Status</label>${sel('s',['All','Pending','Review','Approved','Rejected','Cancelled'].map(x=>[x,x]),'status')}</div>
 <div style="min-width:0"><label class="muted" style="font-size:12px">Employee</label><button type="button" class="inp msel" onclick="repEmpPick()"><span>${!F.emps.length?'All':F.emps.length===1?emp(F.emps[0]).name:F.emps.length+' selected'}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button></div>`}
 <div><label class="muted" style="font-size:12px">Date range</label><div class="row" style="flex-wrap:nowrap"><input type="date" class="inp" value="${F.from}" onchange="S.rf.from=this.value;${isAR?'arFetch();':isLGR?'lgrFetch();':''}render()"><input type="date" class="inp" value="${F.to}" onchange="S.rf.to=this.value;${isAR?'arFetch();':isLGR?'lgrFetch();':''}render()"></div></div></div>
 ${(isAR||isLGR)?'':`${F.emps.length?`<div class="row mt" style="gap:6px">${F.emps.slice(0,8).map(id=>`<span class="c info">${emp(id).name} <a style="cursor:pointer;margin-left:4px" onclick="S.rf.emps=S.rf.emps.filter(x=>x!=='${id}');render()">✕</a></span>`).join('')}${F.emps.length>8?`<a class="c grey" style="cursor:pointer" onclick="repEmpPick()">+${F.emps.length-8} more</a>`:''}<a class="muted" style="cursor:pointer;font-size:12px" onclick="S.rf.emps=[];render()">Clear all</a></div>`:''}
 <div class="row mt"><span class="c teal">${rows.length} records</span><button class="btn sm" onclick="exportReq()">Export CSV</button></div>`}</div>
 ${isAR?arCard():isLGR?lgrCard():`<div class="card mb"><h3>Live punch audit report</h3><div class="sub">Every punch with its face-match result, GPS point, accuracy and geo-fence result · read-only, no edit option</div>
 <div class="row mb" style="flex-wrap:wrap;gap:6px;align-items:center"><label class="muted" style="font-size:12px">Site</label><select class="inp" style="width:auto" onchange="S.rf.site=this.value;render()"><option value="All" ${F.site==='All'||!F.site?'selected':''}>All sites</option>${[...new Set(PUNCHES.map(p=>p.site).filter(Boolean))].map(s=>`<option value="${s.replace(/"/g,'&quot;')}" ${F.site===s?'selected':''}>${s.split(' (')[0]}</option>`).join('')}</select>${F.site&&F.site!=='All'?`<button class="btn sm" onclick="S.rf.site='All';render()">Clear</button>`:''}</div>
 ${punchTable(PUNCHES.filter(p=>!F.site||F.site==='All'||p.site===F.site).slice().reverse())}</div>
 ${groups.filter(g=>F.type==='All'||F.type===g[0]).map(g=>{const rr=rows.filter(r=>r.type===g[0]);return `<div class="card mb"><h3>${g[1]}</h3>${rr.length?`<div class="tw mt"><table><thead><tr><th>Employee</th><th>Request</th><th>From</th><th>To</th><th class="n">Days</th><th>Reason</th><th>Applied</th><th>Status</th></tr></thead><tbody>${rr.map(r=>`<tr><td><b>${emp(r.emp).name}</b><div class="muted" style="font-size:11px">${r.emp}</div></td><td>${r.label}</td><td>${fd(r.date)}</td><td>${fd(r.to)}</td><td class="n">${r.days}</td><td style="white-space:normal;max-width:260px">${r.reason}${trailH(r.trail)}</td><td>${fd(r.applied)}</td><td>${reqChip(r.status)}</td></tr>`).join('')}</tbody></table></div>`:`<div class="muted" style="font-size:12.5px">No ${g[1]} found</div>`}</div>`}).join('')}`}`};
/* Attendance Report - data load + render (console-only, see the block comment
 above V.reports for why this is a real fetch instead of a templated global). */
function arQueryParams(){const p=new URLSearchParams();const AS=S.ar;if(AS.emps.length)p.set('empCodes',AS.emps.join(','));if(AS.dept&&AS.dept!=='All')p.set('department',AS.dept);if(AS.site&&AS.site!=='All')p.set('site',AS.site);p.set('from',S.rf.from);p.set('to',S.rf.to);return p}
function arOnTypeChange(){if(S.rf.type==='AttendanceReport'){if(!AR_META_LOADED)arLoadMeta();else arFetch()}}
async function arLoadMeta(){S.ar.loading=true;S.ar.error=null;render();
 try{const[er,sr]=await Promise.all([fetch('/api/attendance/reports/attendance-summary/employees').then(r=>r.json()),fetch('/api/attendance/reports/attendance-summary/sites').then(r=>r.json())]);
  if(!er.ok)throw new Error(er.error||'Could not load the employee list');if(!sr.ok)throw new Error(sr.error||'Could not load the site list');
  AR_EMPLOYEES=er.employees||[];AR_SITES=sr.sites||[];AR_META_LOADED=true;
  await arFetchInner();
 }catch(e){S.ar.loading=false;S.ar.error=(e&&e.message)||'Could not load the report filters';render()}}
async function arFetchInner(){const res=await fetch('/api/attendance/reports/attendance-summary?'+arQueryParams().toString());const data=await res.json().catch(()=>null);
 if(!res.ok||!data||data.ok===false)throw new Error((data&&data.error)||'Could not load the attendance report');
 AR_ROWS=data.dailyRows||[];AR_EMPS_OUT=data.employees||[];AR_DATELIST=data.dateList||[];S.ar.loading=false;render()}
function arFetch(){S.ar.loading=true;S.ar.error=null;render();arFetchInner().catch(e=>{S.ar.loading=false;S.ar.error=(e&&e.message)||'Could not load the attendance report';render()})}
function arSetView(v){S.ar.view=v;render()}
function arExport(format,filetype){const p=arQueryParams();p.set('format',format);p.set('filetype',filetype);
 const a=document.createElement('a');a.href=(window.__APP_BASE__||'')+'/api/attendance/reports/attendance-summary/export?'+p.toString();a.download='';document.body.appendChild(a);a.click();a.remove();toast('Export started')}
function arEmpPick(){S.arpTmp=S.ar.emps.slice();S.arpQ='';S.arpD='All';openM(`<div class="hd" style="margin-bottom:6px"><h3 style="margin:0;color:var(--navy)">Select employees</h3><span class="c teal" id="arpCnt"></span></div>
 <div class="row" style="gap:8px;flex-wrap:nowrap">${empSearchBar('arpQ',S.arpQ,'Search name or ID…','S.arpQ=this.value;arEmpList()')}<select class="inp" style="width:auto" onchange="S.arpD=this.value;arEmpList()"><option value="All">All depts</option>${[...new Set(AR_EMPLOYEES.map(e=>e.department).filter(Boolean))].sort().map(d=>`<option>${d}</option>`).join('')}</select></div>
 <div class="row" style="justify-content:space-between;margin:8px 2px"><label style="font-size:13px;cursor:pointer"><input type="checkbox" id="arpAll" onchange="arEmpAll(this.checked)"> Select all shown</label><a class="muted" style="cursor:pointer;font-size:12.5px" onclick="S.arpTmp=[];arEmpList()">Clear</a></div>
 <div id="arpList" class="rplist"></div>
 <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick="S.ar.emps=S.arpTmp.slice();closeM();arFetch()">Apply</button></div>`);arEmpList()}
function arEmpShown(){const q=(S.arpQ||'').toLowerCase();return AR_EMPLOYEES.filter(e=>(S.arpD==='All'||e.department===S.arpD)&&(!q||e.name.toLowerCase().includes(q)||e.employeeId.toLowerCase().includes(q)))}
function arEmpList(){const sh=arEmpShown();$('#arpList').innerHTML=sh.map(e=>`<label class="rprow"><input type="checkbox" ${S.arpTmp.includes(e.employeeId)?'checked':''} onchange="arEmpTog('${e.employeeId}',this.checked)"><div><b>${e.name}</b><div class="muted" style="font-size:11.5px">${e.employeeId} · ${e.department}</div></div></label>`).join('')||'<div class="muted" style="padding:12px">No employee found</div>';
 $('#arpCnt').textContent=S.arpTmp.length?S.arpTmp.length+' selected':'All';$('#arpAll').checked=sh.length>0&&sh.every(e=>S.arpTmp.includes(e.employeeId))}
function arEmpTog(id,on){S.arpTmp=on?[...new Set([...S.arpTmp,id])]:S.arpTmp.filter(x=>x!==id);arEmpList()}
function arEmpAll(on){const ids=arEmpShown().map(e=>e.employeeId);S.arpTmp=on?[...new Set([...S.arpTmp,...ids])]:S.arpTmp.filter(x=>!ids.includes(x));arEmpList()}
/* Late/Grace/OT Phase 5 (ROADMAP C23) - Late & Grace / Overtime / Working
 hours reports, same real-route posture as the Attendance Report above,
 own decoupled state (S.lgr / LGR_*) so this can never disturb it. */
function lgrQueryParams(){const p=new URLSearchParams();const AS=S.lgr;if(AS.emps.length)p.set('empCodes',AS.emps.join(','));if(AS.dept&&AS.dept!=='All')p.set('department',AS.dept);p.set('from',S.rf.from);p.set('to',S.rf.to);return p}
function lgrOnTypeChange(){if(LGR_KINDS[S.rf.type]){if(!LGR_EMP_LOADED)lgrLoadMeta();else lgrFetch()}}
async function lgrLoadMeta(){S.lgr.loading=true;S.lgr.error=null;render();
 try{const er=await fetch('/api/attendance/reports/attendance-summary/employees').then(r=>r.json());
  if(!er.ok)throw new Error(er.error||'Could not load the employee list');
  LGR_EMPLOYEES=er.employees||[];LGR_EMP_LOADED=true;
  await lgrFetchInner();
 }catch(e){S.lgr.loading=false;S.lgr.error=(e&&e.message)||'Could not load the report filters';render()}}
async function lgrFetchInner(){const kind=LGR_KINDS[S.rf.type];const res=await fetch('/api/attendance/reports/'+kind.route+'?'+lgrQueryParams().toString());const data=await res.json().catch(()=>null);
 if(!res.ok||!data||data.ok===false)throw new Error((data&&data.error)||'Could not load the report');
 LGR_ROWS=data.dailyRows||[];LGR_EMPS_OUT=data.employees||[];S.lgr.loading=false;render()}
function lgrFetch(){S.lgr.loading=true;S.lgr.error=null;render();lgrFetchInner().catch(e=>{S.lgr.loading=false;S.lgr.error=(e&&e.message)||'Could not load the report';render()})}
function lgrExport(){const kind=LGR_KINDS[S.rf.type];const p=lgrQueryParams();
 const a=document.createElement('a');a.href=(window.__APP_BASE__||'')+'/api/attendance/reports/'+kind.route+'/export?'+p.toString();a.download='';document.body.appendChild(a);a.click();a.remove();toast('Export started')}
function lgrEmpPick(){S.lgrpTmp=S.lgr.emps.slice();S.lgrpQ='';S.lgrpD='All';openM(`<div class="hd" style="margin-bottom:6px"><h3 style="margin:0;color:var(--navy)">Select employees</h3><span class="c teal" id="lgrpCnt"></span></div>
 <div class="row" style="gap:8px;flex-wrap:nowrap">${empSearchBar('lgrpQ',S.lgrpQ,'Search name or ID…','S.lgrpQ=this.value;lgrEmpList()')}<select class="inp" style="width:auto" onchange="S.lgrpD=this.value;lgrEmpList()"><option value="All">All depts</option>${[...new Set(LGR_EMPLOYEES.map(e=>e.department).filter(Boolean))].sort().map(d=>`<option>${d}</option>`).join('')}</select></div>
 <div class="row" style="justify-content:space-between;margin:8px 2px"><label style="font-size:13px;cursor:pointer"><input type="checkbox" id="lgrpAll" onchange="lgrEmpAll(this.checked)"> Select all shown</label><a class="muted" style="cursor:pointer;font-size:12.5px" onclick="S.lgrpTmp=[];lgrEmpList()">Clear</a></div>
 <div id="lgrpList" class="rplist"></div>
 <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick="S.lgr.emps=S.lgrpTmp.slice();closeM();lgrFetch()">Apply</button></div>`);lgrEmpList()}
function lgrEmpShown(){const q=(S.lgrpQ||'').toLowerCase();return LGR_EMPLOYEES.filter(e=>(S.lgrpD==='All'||e.department===S.lgrpD)&&(!q||e.name.toLowerCase().includes(q)||e.employeeId.toLowerCase().includes(q)))}
function lgrEmpList(){const sh=lgrEmpShown();$('#lgrpList').innerHTML=sh.map(e=>`<label class="rprow"><input type="checkbox" ${S.lgrpTmp.includes(e.employeeId)?'checked':''} onchange="lgrEmpTog('${e.employeeId}',this.checked)"><div><b>${e.name}</b><div class="muted" style="font-size:11.5px">${e.employeeId} · ${e.department}</div></div></label>`).join('')||'<div class="muted" style="padding:12px">No employee found</div>';
 $('#lgrpCnt').textContent=S.lgrpTmp.length?S.lgrpTmp.length+' selected':'All';$('#lgrpAll').checked=sh.length>0&&sh.every(e=>S.lgrpTmp.includes(e.employeeId))}
function lgrEmpTog(id,on){S.lgrpTmp=on?[...new Set([...S.lgrpTmp,id])]:S.lgrpTmp.filter(x=>x!==id);lgrEmpList()}
function lgrEmpAll(on){const ids=lgrEmpShown().map(e=>e.employeeId);S.lgrpTmp=on?[...new Set([...S.lgrpTmp,...ids])]:S.lgrpTmp.filter(x=>!ids.includes(x));lgrEmpList()}
function lgrCard(){const AS=S.lgr;const kind=LGR_KINDS[S.rf.type];
 if(AS.loading)return `<div class="card mb"><h3>${kind.title}</h3><div class="row" style="justify-content:center;padding:40px 0"><span class="spin"></span></div></div>`;
 if(AS.error)return `<div class="card mb"><h3>${kind.title}</h3><div class="note" style="border-color:var(--bad);color:var(--bad)">${AS.error}</div><div class="row mt"><button class="btn sm" onclick="lgrFetch()">Retry</button></div></div>`;
 return `<div class="card mb"><h3>${kind.title}</h3><div class="sub">${kind.sub}</div>
 <div class="grid g4 mb" style="gap:10px">
 <div><label class="muted" style="font-size:12px">Department</label><select class="inp" onchange="S.lgr.dept=this.value;lgrFetch()"><option value="All" ${AS.dept==='All'?'selected':''}>All</option>${[...new Set(LGR_EMPLOYEES.map(e=>e.department).filter(Boolean))].sort().map(d=>`<option ${AS.dept===d?'selected':''}>${d}</option>`).join('')}</select></div>
 <div style="min-width:0"><label class="muted" style="font-size:12px">Employee</label><button type="button" class="inp msel" onclick="lgrEmpPick()"><span>${!AS.emps.length?'All':AS.emps.length===1?((LGR_EMPLOYEES.find(e=>e.employeeId===AS.emps[0])||{}).name||AS.emps[0]):AS.emps.length+' selected'}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button></div>
 </div>
 <div class="row mb" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><span class="c teal">${LGR_ROWS.length} row(s)</span><button class="btn sm" onclick="lgrExport()">Export CSV</button></div>
 ${lgrTable()}
 </div>`}
function lgrTable(){if(!LGR_ROWS.length)return '<div class="muted" style="font-size:12.5px">No records for this filter.</div>';
 if(S.rf.type==='LateGraceReport')return `<div class="tw"><table><thead><tr><th>Employee</th><th>Date</th><th>Shift</th><th>First check-in</th><th class="n">Late (min)</th><th>Grace used</th><th class="n">Grace attempts</th><th>Very late</th><th>Outcome</th></tr></thead><tbody>${LGR_ROWS.map(r=>`<tr><td><b>${r.empName}</b><div class="muted" style="font-size:11px">${r.empCode} · ${r.department}</div></td><td>${fd(r.date)}</td><td>${r.shiftCode||'—'}</td><td>${r.firstIn||'--:--'}</td><td class="n">${r.lateMin||0}</td><td>${r.grace?'Yes':'No'}</td><td class="n">${r.graceAttempts}</td><td>${r.veryLate?'Yes':'No'}</td><td>${r.outcome}</td></tr>`).join('')}</tbody></table></div>`;
 if(S.rf.type==='OvertimeReport')return `<div class="tw"><table><thead><tr><th>Employee</th><th>Date</th><th>Shift</th><th>Last check-out</th><th class="n">OT hours</th><th class="n">Comp-off earned</th><th>Why</th></tr></thead><tbody>${LGR_ROWS.map(r=>`<tr><td><b>${r.empName}</b><div class="muted" style="font-size:11px">${r.empCode} · ${r.department}</div></td><td>${fd(r.date)}</td><td>${r.shiftCode||'—'}</td><td>${r.lastOut||'--:--'}</td><td class="n">${r.otHrs}</td><td class="n">${r.coEarned}</td><td class="muted">${r.coWhy||''}</td></tr>`).join('')}</tbody></table></div>`;
 return `<div class="tw"><table><thead><tr><th>Employee</th><th>Date</th><th>Shift</th><th>First check-in</th><th>Last check-out</th><th class="n">Worked</th><th>Required OUT</th><th>Status</th></tr></thead><tbody>${LGR_ROWS.map(r=>`<tr><td><b>${r.empName}</b><div class="muted" style="font-size:11px">${r.empCode} · ${r.department}</div></td><td>${fd(r.date)}</td><td>${r.shiftCode||'—'}</td><td>${r.firstIn||'--:--'}</td><td>${r.lastOut||'--:--'}</td><td class="n">${r.workedHrs}</td><td>${r.requiredOut||'--:--'}</td><td>${r.status}</td></tr>`).join('')}</tbody></table></div>`}
function arCard(){const AS=S.ar;
 if(AS.loading)return `<div class="card mb"><h3>Attendance (Punch IN/OUT) report</h3><div class="row" style="justify-content:center;padding:40px 0"><span class="spin"></span></div></div>`;
 if(AS.error)return `<div class="card mb"><h3>Attendance (Punch IN/OUT) report</h3><div class="note" style="border-color:var(--bad);color:var(--bad)">${AS.error}</div><div class="row mt"><button class="btn sm" onclick="arFetch()">Retry</button></div></div>`;
 return `<div class="card mb"><h3>Attendance (Punch IN/OUT) report</h3><div class="sub">Daily detail or Monthly muster, computed by the same engine payroll uses</div>
 <div class="grid g4 mb" style="gap:10px">
 <div><label class="muted" style="font-size:12px">Department</label><select class="inp" onchange="S.ar.dept=this.value;arFetch()"><option value="All" ${AS.dept==='All'?'selected':''}>All</option>${[...new Set(AR_EMPLOYEES.map(e=>e.department).filter(Boolean))].sort().map(d=>`<option ${AS.dept===d?'selected':''}>${d}</option>`).join('')}</select></div>
 <div><label class="muted" style="font-size:12px">Site</label><select class="inp" onchange="S.ar.site=this.value;arFetch()"><option value="All" ${AS.site==='All'?'selected':''}>All sites</option>${AR_SITES.map(s=>`<option ${AS.site===s?'selected':''}>${s}</option>`).join('')}</select></div>
 <div style="min-width:0"><label class="muted" style="font-size:12px">Employee</label><button type="button" class="inp msel" onclick="arEmpPick()"><span>${!AS.emps.length?'All':AS.emps.length===1?((AR_EMPLOYEES.find(e=>e.employeeId===AS.emps[0])||{}).name||AS.emps[0]):AS.emps.length+' selected'}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></button></div>
 <div style="display:flex;align-items:flex-end"><div class="seg"><button class="${AS.view==='daily'?'on':''}" onclick="arSetView('daily')">Daily detail</button><button class="${AS.view==='muster'?'on':''}" onclick="arSetView('muster')">Monthly muster</button></div></div>
 </div>
 <div class="row mb" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><span class="c teal">${AS.view==='daily'?AR_ROWS.length+' row(s)':AR_EMPS_OUT.length+' employee(s)'}</span>
 <div class="row" style="gap:6px"><button class="btn sm" onclick="arExport('${AS.view==='muster'?'muster':'daily'}','csv')">Export CSV</button><button class="btn sm" onclick="arExport('${AS.view==='muster'?'muster':'daily'}','xlsx')">Export XLSX</button></div></div>
 ${AS.view==='daily'?arDailyTable():arMusterTable()}
 </div>`}
function arDailyTable(){if(!AR_ROWS.length)return '<div class="muted" style="font-size:12.5px">No attendance records for this filter.</div>';
 return `<div class="tw"><table><thead><tr><th>Employee</th><th>Date</th><th>Shift</th><th>First check-in</th><th>Last check-out</th><th class="n">Worked</th><th class="n">Late</th><th>Status</th><th>Site</th></tr></thead><tbody>${AR_ROWS.map(r=>`<tr><td><b>${r.empName}</b><div class="muted" style="font-size:11px">${r.empCode} · ${r.department}</div></td><td>${fd(r.date)}</td><td>${r.shiftCode||'—'}</td><td>${r.firstIn||'--:--'}</td><td>${r.lastOut||'--:--'}</td><td class="n">${r.workedHrs}</td><td class="n">${r.lateMin||'—'}</td><td>${r.status}</td><td class="muted">${r.punchSite||'—'}</td></tr>`).join('')}</tbody></table></div>`}
function arMusterTable(){if(!AR_EMPS_OUT.length)return '<div class="muted" style="font-size:12.5px">No employees for this filter.</div>';
 return `<div class="tw"><table><thead><tr><th>Employee</th>${AR_DATELIST.map(d=>`<th class="n">${d.slice(8,10)}</th>`).join('')}<th class="n">P</th><th class="n">A</th><th class="n">L</th><th class="n">WFH</th><th class="n">OD</th></tr></thead><tbody>${AR_EMPS_OUT.map(e=>{const byDate=new Map(e.days.map(d=>[d.date,d]));return `<tr><td><b>${e.empName}</b><div class="muted" style="font-size:11px">${e.empCode}</div></td>${AR_DATELIST.map(ds=>{const d=byDate.get(ds);return `<td class="n">${d?d.musterCode:''}</td>`}).join('')}<td class="n">${e.summary.P||0}</td><td class="n">${e.summary.A||0}</td><td class="n">${e.summary.L||0}</td><td class="n">${e.summary.WFH||0}</td><td class="n">${e.odCount||0}</td></tr>`}).join('')}</tbody></table></div>`}
function repRows(){const F=S.rf;const team=S.role==='hr'?EMPS:myTeam();return repReq().filter(r=>team.some(t=>t.id===r.emp)&&(F.type==='All'||r.type===F.type)&&(F.status==='All'||r.status===F.status)&&(!F.emps.length||F.emps.includes(r.emp))&&r.date<=F.to&&r.to>=F.from)}
function exportReq(){const GL={LeaveApply:'Leave',WFHApply:'WFH',ODApply:'Outdoor Duty'};dl('Request_Report.csv',[['Employee ID','Name','Type','Request','From','To','Days','Reason','Applied','Status'],...repRows().map(r=>[r.emp,emp(r.emp).name,GL[r.type]||r.type,r.label,r.date,r.to,r.days,r.reason,r.applied,r.status])])}
/* multi-select employee picker: search, department filter, select all (visible), clear */
function repEmpPick(){S.rpTmp=S.rf.emps.slice();S.rpQ='';S.rpD='All';openM(`<div class="hd" style="margin-bottom:6px"><h3 style="margin:0;color:var(--navy)">Select employees</h3><span class="c teal" id="rpCnt"></span></div>
 <div class="row" style="gap:8px;flex-wrap:nowrap">${empSearchBar('rpQ',S.rpQ,'Search name or ID…','S.rpQ=this.value;repEmpList()')}<select class="inp" style="width:auto" onchange="S.rpD=this.value;repEmpList()"><option value="All">All depts</option>${[...new Set((S.role==='hr'?EMPS:myTeam()).map(e=>e.dept))].sort().map(d=>`<option>${d}</option>`).join('')}</select></div>
 <div class="row" style="justify-content:space-between;margin:8px 2px"><label style="font-size:13px;cursor:pointer"><input type="checkbox" id="rpAll" onchange="repEmpAll(this.checked)"> Select all shown</label><a class="muted" style="cursor:pointer;font-size:12.5px" onclick="S.rpTmp=[];repEmpList()">Clear</a></div>
 <div id="rpList" class="rplist"></div>
 <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick="S.rf.emps=S.rpTmp.slice();closeM();render()">Apply</button></div>`);repEmpList()}
function repEmpShown(){const q=(S.rpQ||'').toLowerCase();return (S.role==='hr'?EMPS:myTeam()).filter(e=>(S.rpD==='All'||e.dept===S.rpD)&&(!q||e.name.toLowerCase().includes(q)||e.id.toLowerCase().includes(q)))}
function repEmpList(){const sh=repEmpShown();$('#rpList').innerHTML=sh.map(e=>`<label class="rprow"><input type="checkbox" ${S.rpTmp.includes(e.id)?'checked':''} onchange="repEmpTog('${e.id}',this.checked)"><div><b>${e.name}</b><div class="muted" style="font-size:11.5px">${e.id} · ${e.dept}</div></div></label>`).join('')||'<div class="muted" style="padding:12px">No employee found</div>';
 $('#rpCnt').textContent=S.rpTmp.length?S.rpTmp.length+' selected':'All';$('#rpAll').checked=sh.length>0&&sh.every(e=>S.rpTmp.includes(e.id))}
function repEmpTog(id,on){S.rpTmp=on?[...new Set([...S.rpTmp,id])]:S.rpTmp.filter(x=>x!==id);repEmpList()}
function repEmpAll(on){const ids=repEmpShown().map(e=>e.id);S.rpTmp=on?[...new Set([...S.rpTmp,...ids])]:S.rpTmp.filter(x=>!ids.includes(x));repEmpList()}

const STEPS=[['Freeze','Lock attendance'],['Exceptions','Clean-up'],['LOP','Payable days'],['Earnings','Pro-rata'],['Statutory','PF · ESIC · PT'],['Variance','vs last month'],['Approve','HR → MD'],['Disburse','Bank & slips']];
V.payroll=()=>{const c=cyc();const all=EMPS.filter(e=>S.siteF==='All'||e.site===S.siteF).map(e=>pay(e,S.cycle));const T=k=>all.reduce((a,p)=>a+(typeof k==='function'?k(p):p[k]),0);
 return `${TODAY<=cyc().end?`<div class="note w mb">${cyc().label.split(' (')[0]} is still open — attendance freezes on ${fdy(cyc().end)}. Figures are <b>projected</b>; you can still rehearse the run.</div>`:''}
 <div class="grid g6 mb">${[['Employees',all.length,''],['Gross earned',inr(T('earned')),'acc'],['LOP days',r1(T(p=>p.s.lop)),'red'],['Comp-off earned',r1(T(p=>p.s.co)),'blue'],['Statutory',inr(T(p=>p.pf+p.esic+p.pt)),'gold'],['Net payout',inr(T('net')),'acc']].map(k=>`<div class="card kpi ${k[2]}"><div class="l">${k[0]}</div><div class="v" style="font-size:20px">${k[1]}</div></div>`).join('')}</div>
 <div class="card mb"><div class="hd"><div><h3>Payroll run · ${c.label}</h3><div class="sub">Cutoff ${POLICY.cutoff}th · ${S.payDone}/${STEPS.length} steps completed ${S.locked?'· <span class="c ok">🔒 Locked & approved</span>':''}</div></div>
 <div class="row"><select class="inp" style="width:auto" onchange="S.siteF=this.value;render()">${['All',...new Set(EMPS.map(e=>e.site))].map(s=>`<option ${S.siteF===s?'selected':''}>${s}</option>`).join('')}</select><button class="btn sm" onclick="S.payDone=0;S.payView=0;S.locked=false;render()">Reset run</button></div></div>
 <div class="steps">${STEPS.map((s,i)=>`<div class="step ${i<S.payDone?'done':i===S.payDone?'cur':''} ${i===S.payView?'view':''}" onclick="S.payView=${i};render()"><div class="dot">${i<S.payDone?'✓':i+1}</div><div class="t">${s[0]}</div><div class="s">${s[1]}</div></div>`).join('')}</div></div>
 <div class="card">${stepPanel(S.payView,all,T)}</div>`};
function stepBtn(i,label){return i<S.payDone?'<span class="c ok">✓ Completed</span>':i===S.payDone?`<button class="btn t" onclick="doStep(${i})">${label}</button>`:'<span class="c grey">Complete earlier steps first</span>'}
function doStep(i){S.payDone=i+1;S.payView=Math.min(i+1,STEPS.length-1);if(i===6)S.locked=true;log('Payroll '+cyc().key+' · step "'+STEPS[i][0]+'" completed');toast('Step '+(i+1)+' done: '+STEPS[i][0]);render()}
function stepPanel(i,all,T){const c=cyc();const H=(t,s,b)=>`<div class="hd"><div><h3>${i+1}. ${t}</h3><div class="sub">${s}</div></div>${b}</div>`;
 if(i===0){const md=all.reduce((a,p)=>a+p.s.total,0);return H('Attendance freeze',`Locks ${fd(c.start)} – ${fd(c.end)} so no punch / request can change after cutoff`,stepBtn(0,'🔒 Freeze attendance'))+
  `<div class="grid g3"><div class="lbc"><div class="t">Employees in scope</div><div class="v">${all.length}</div></div><div class="lbc"><div class="t">Man-days</div><div class="v">${md}</div></div><div class="lbc"><div class="t">Sites / OUs</div><div class="v">${new Set(all.map(p=>p.e.ou)).size}</div></div></div><div class="note mt">Hard lock after 24th 23:59:59 — no leave can be applied or approved for a date in a closed cycle; those days stay Absent / LOP permanently.</div>`}
 if(i===1){const ex=[];all.forEach(p=>{getDays(p.e.id,S.cycle).forEach(d=>{if(['MP','A'].includes(d.status)&&!d.coAdj){const rg=REGS.find(r=>r.emp===p.e.id&&r.date<=d.date&&(r.to||r.date)>=d.date);const lv=LEAVES.find(l=>l.emp===p.e.id&&l.from<=d.date&&l.to>=d.date&&l.status!=='Approved');ex.push({p,d,rg,lv})}})});
  return H('Exception resolution',`${ex.length} attendance exceptions (PX / Absent) in this cycle`,stepBtn(1,'Mark exceptions resolved'))+
  `<div class="tw"><table><thead><tr><th>Employee</th><th>Date</th><th>Issue</th><th>Linked request</th><th>Treatment if unresolved</th></tr></thead><tbody>${ex.map(x=>`<tr><td><b>${x.p.e.name}</b></td><td>${fd(x.d.date)}</td><td>${stChip(x.d.status)}</td><td>${x.lv?LT[x.lv.type].name+' '+reqChip(x.lv.status):'<span class="c grey">None raised</span>'}</td><td>${isLocked(x.d.date)?'🔒 Locked · 1 day LOP':'1 day LOP unless leave approved by '+fdy(cycleEnd(x.d.date))}</td></tr>`).join('')}</tbody></table></div><div class="row mt"><button class="btn sm" onclick="go('team')">Open approval inbox →</button></div>`}
 if(i===2)return H('LOP & payable days','Payable = Cycle days − (Absent + Single punch + ½ × Half day + Site late-mark days − Site Comp-off adjusted)',stepBtn(2,'Confirm payable days'))+
  `<div class="tw"><table><thead><tr><th>Employee</th><th class="n">Days</th><th class="n">PR</th><th class="n">Lv</th><th class="n">WFH</th><th class="n">WO+H</th><th class="n">HD</th><th class="n">AB</th><th class="n">PX</th><th>Shift grp</th><th class="n">Grace / Late mk</th><th class="n">Late ded.</th><th class="n">CO adj.</th><th class="n">LOP</th><th class="n">Payable</th></tr></thead><tbody>${all.map(p=>{const s=p.s;return `<tr><td><b>${p.e.name}</b><div class="muted" style="font-size:11px">${p.e.site}</div></td><td class="n">${s.total}</td><td class="n">${s.P+s.IN}</td><td class="n">${s.L}</td><td class="n">${s.WFH}</td><td class="n">${s.WO+s.H}</td><td class="n">${s.HD}</td><td class="n">${s.A}</td><td class="n">${s.MP}</td><td>${s.grp}</td><td class="n">${s.graceUsed?s.graceUsed+' G · ':''}${s.lateMarks?s.lateMarks+' mk':s.late+' late'}</td><td class="n">${s.lateDed||'—'}</td><td class="n">${s.coAdj?'−'+s.coAdj:'—'}</td><td class="n"><b style="color:${s.lop?'var(--bad)':''}">${r1(s.lop)}</b></td><td class="n"><b>${r1(s.payable)}</b></td></tr>`}).join('')}</tbody></table></div>`;
 if(i===3)return H('Earnings computation','Basic 50% + Flexi 50% of gross, pro-rated on payable days · OT is not paid — it is compensated as Comp-off',stepBtn(3,'Compute earnings'))+
  `<div class="tw"><table><thead><tr><th>Employee</th><th class="n">Fixed gross</th><th class="n">Payable</th><th class="n">Earned basic</th><th class="n">Earned flexi</th><th class="n">OT hrs</th><th class="n">CO earned</th><th class="n">Gross earned</th></tr></thead><tbody>${all.map(p=>`<tr><td><b>${p.e.name}</b></td><td class="n">${inr(p.e.gross)}</td><td class="n">${r1(p.s.payable)}/${p.s.total}</td><td class="n">${inr(p.eB)}</td><td class="n">${inr(p.eF)}</td><td class="n">${p.s.ot?r1(p.s.ot):'—'}</td><td class="n">${p.s.co||'—'}</td><td class="n"><b>${inr(p.earned)}</b></td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td class="n">${inr(T(p=>p.e.gross))}</td><td></td><td class="n">${inr(T('eB'))}</td><td class="n">${inr(T('eF'))}</td><td class="n">${r1(T(p=>p.s.ot))}</td><td class="n">${r1(T(p=>p.s.co))}</td><td class="n">${inr(T('earned'))}</td></tr></tfoot></table></div>`;
 if(i===4)return H('Statutory deductions',`PF ${POLICY.pfRate}% on basic (ceiling ${inr(POLICY.pfCeiling)}) · ESIC ${POLICY.esicEE}% / ${POLICY.esicER}% if gross ≤ ${inr(POLICY.esicLimit)} · West Bengal PT slab · TDS`,stepBtn(4,'Apply statutory'))+
  `<div class="tw"><table><thead><tr><th>Employee</th><th class="n">PF wage</th><th class="n">PF (EE)</th><th class="n">EPS (ER)</th><th class="n">EPF (ER)</th><th class="n">ESIC (EE)</th><th class="n">ESIC (ER)</th><th class="n">PT</th><th class="n">TDS</th></tr></thead><tbody>${all.map(p=>`<tr><td><b>${p.e.name}</b></td><td class="n">${inr(p.pfW)}</td><td class="n">${inr(p.pf)}</td><td class="n">${inr(p.eps)}</td><td class="n">${inr(p.epf)}</td><td class="n">${p.esic?inr(p.esic):'—'}</td><td class="n">${p.esicER?inr(p.esicER):'—'}</td><td class="n">${inr(p.pt)}</td><td class="n">${inr(p.tds)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td class="n">${inr(T('pfW'))}</td><td class="n">${inr(T('pf'))}</td><td class="n">${inr(T('eps'))}</td><td class="n">${inr(T('epf'))}</td><td class="n">${inr(T('esic'))}</td><td class="n">${inr(T('esicER'))}</td><td class="n">${inr(T('pt'))}</td><td class="n">${inr(T('tds'))}</td></tr></tfoot></table></div>`;
 if(i===5)return H('Variance review','Flags any employee whose net pay moved more than 10% vs last month, with the reason',stepBtn(5,'Variances reviewed'))+
  `<div class="tw"><table><thead><tr><th>Employee</th><th class="n">Last month</th><th class="n">This month</th><th class="n">Change</th><th>Flag</th><th>Driver</th></tr></thead><tbody>${all.map(p=>{const ch=(p.net-p.last)/p.last*100;const drv=p.s.lop>=1?`LOP ${r1(p.s.lop)} day(s)`:'Normal';return `<tr><td><b>${p.e.name}</b></td><td class="n">${inr(p.last)}</td><td class="n">${inr(p.net)}</td><td class="n" style="color:${ch<0?'var(--bad)':'var(--ok)'}">${ch>0?'+':''}${r1(ch)}%</td><td>${Math.abs(ch)>10?'<span class="c bad">Review</span>':'<span class="c ok">OK</span>'}</td><td class="muted">${drv}</td></tr>`}).join('')}</tbody></table></div>`;
 if(i===6)return H('Approval & lock','Maker (HR) → Checker (HR Head) → Final (MD). Once locked, the register is read-only.',stepBtn(6,'Approve & lock payroll'))+
  `<div class="grid g3"><div class="lbc"><div class="t">Gross earned</div><div class="v">${inr(T('earned'))}</div></div><div class="lbc"><div class="t">Total deductions</div><div class="v">${inr(T('ded'))}</div></div><div class="lbc"><div class="t">Net payable</div><div class="v">${inr(T('net'))}</div></div><div class="lbc"><div class="t">Employer PF + ESIC</div><div class="v">${inr(T('ctcER'))}</div></div><div class="lbc"><div class="t">Cost to company</div><div class="v">${inr(T('earned')+T('ctcER'))}</div></div><div class="lbc"><div class="t">Status</div><div class="v" style="font-size:16px">${S.locked?'🔒 Locked':'Draft'}</div></div></div>
  <div class="tw mt"><table><thead><tr><th>Level</th><th>Approver</th><th>Status</th></tr></thead><tbody><tr><td>Maker</td><td>HR Admin</td><td>${S.payDone>=6?'<span class="c ok">Submitted</span>':'<span class="c grey">—</span>'}</td></tr><tr><td>Checker</td><td>HR Head</td><td>${S.locked?'<span class="c ok">Approved</span>':'<span class="c warn">Pending</span>'}</td></tr><tr><td>Final</td><td>Managing Director</td><td>${S.locked?'<span class="c ok">Approved</span>':'<span class="c warn">Pending</span>'}</td></tr></tbody></table></div>`;
 if(i===7){const ready=S.payDone>=7;return H('Disbursement & outputs','Generate files for bank, PF, ESIC and payslips',ready?(S.payDone>=8?'<span class="c ok">✓ Completed</span>':`<button class="btn t" onclick="doStep(7)">Mark disbursed</button>`):'<span class="c grey">Approve & lock first</span>')+
  `<div class="grid g4">${[['🏦 Bank advice (CSV)','bank'],['📄 Salary register (CSV)','reg'],['🧾 PF ECR (CSV)','ecr'],['🏥 ESIC contribution (CSV)','esic']].map(b=>`<button class="btn" ${ready?'':'disabled'} onclick="exp('${b[1]}')">${b[0]}</button>`).join('')}</div>
  <div class="row mt"><button class="btn p" ${ready?'':'disabled'} onclick="toast('Payslips published to ${all.length} employees');log('Payslips published for ${c.key}')">📨 Publish payslips (${all.length})</button></div>
  <div class="tw mt"><table><thead><tr><th>Emp ID</th><th>Name</th><th>Company</th><th class="n">Payable</th><th class="n">Earned</th><th class="n">Deductions</th><th class="n">Net</th><th></th></tr></thead><tbody>${all.map(p=>`<tr><td>${p.e.id}</td><td><b>${p.e.name}</b></td><td class="muted">${p.e.co}</td><td class="n">${r1(p.s.payable)}</td><td class="n">${inr(p.earned)}</td><td class="n">${inr(p.ded)}</td><td class="n"><b>${inr(p.net)}</b></td><td><button class="btn sm" onclick="slipM('${p.e.id}')">Slip</button></td></tr>`).join('')}</tbody><tfoot><tr><td colspan="4">Total</td><td class="n">${inr(T('earned'))}</td><td class="n">${inr(T('ded'))}</td><td class="n">${inr(T('net'))}</td><td></td></tr></tfoot></table></div>`}}
function exp(k){const all=EMPS.filter(e=>S.siteF==='All'||e.site===S.siteF).map(e=>pay(e,S.cycle));const ck=S.cycle;
 if(k==='bank')dl(`Bank_Advice_${ck}.csv`,[['Emp ID','Name','Bank','Net Amount','Narration'],...all.map(p=>[p.e.id,p.e.name,p.e.bank||'On file',Math.round(p.net),'Salary '+ck])]);
 if(k==='reg')dl(`Salary_Register_${ck}.csv`,[['Emp ID','Name','Company','Site','OU','Gross','Cycle Days','LOP','Payable','Earned Basic','Earned Flexi','OT','Gross Earned','PF','ESIC','PT','TDS','Net'],...all.map(p=>[p.e.id,p.e.name,p.e.co,p.e.site,p.e.ou,p.e.gross,p.s.total,p.s.lop,p.s.payable,Math.round(p.eB),Math.round(p.eF),Math.round(p.otAmt),Math.round(p.earned),p.pf,p.esic,p.pt,p.tds,Math.round(p.net)])]);
 if(k==='ecr')dl(`PF_ECR_${ck}.csv`,[['UAN','Name','Gross','EPF Wage','EPS Wage','EE Share','EPS','ER Share','NCP Days'],...all.map(p=>[p.e.uan||'UAN on file',p.e.name,Math.round(p.earned),Math.round(p.pfW),Math.round(Math.min(p.pfW,15000)),p.pf,p.eps,p.epf,p.s.lop])]);
 if(k==='esic')dl(`ESIC_${ck}.csv`,[['Emp ID','Name','Days','Wages','EE','ER'],...all.filter(p=>p.esic).map(p=>[p.e.id,p.e.name,p.s.payable,Math.round(p.earned),p.esic,p.esicER])]);
 log('Exported '+k.toUpperCase()+' file for '+ck)}
function slipM(id){const p=pay(emp(id));openM(`<div class="hd"><div><h3 style="margin:0;color:var(--navy)">${p.e.name}</h3><div class="muted">${p.e.desig} · ${p.e.site}</div></div><span class="c teal">${cyc().key}</span></div>
 <div class="kv"><span>Payable days</span><b>${r1(p.s.payable)} / ${p.s.total} (LOP ${r1(p.s.lop)})</b><span>Earned basic</span><b>${inr(p.eB)}</b><span>Earned flexi</span><b>${inr(p.eF)}</b><span>LOP breakup</span><b style="font-weight:500">A ${p.s.A} · PX ${p.s.MP} · HD ${p.s.HD}×½${p.s.lateDed?' · late mk '+p.s.lateDed:''}${p.s.coAdj?' · CO adj −'+p.s.coAdj:''}</b><span>Gross earned</span><b>${inr(p.earned)}</b><span>PF / ESIC / PT / TDS</span><b>${inr(p.pf)} / ${inr(p.esic)} / ${inr(p.pt)} / ${inr(p.tds)}</b><span>Net pay</span><b style="color:var(--teal);font-size:16px">${inr(p.net)}</b></div><div class="muted mt" style="font-size:12px">${words(p.net)}</div><div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="closeM()">Close</button></div>`)}

V.policy=()=>{const P=POLICY;const f=(k,l,t,extra)=>`<div><label>${l}</label><input class="inp" type="${t||'number'}" value="${P[k]}" step="any" onchange="setPol('${k}',this.value,'${t||'number'}')" ${extra||''}></div>`;
 const tg=(k,l)=>`<div><label>${l}</label><select class="inp" onchange="setPol('${k}',this.value==='1','bool')"><option value="1" ${P[k]?'selected':''}>On</option><option value="0" ${!P[k]?'selected':''}>Off</option></select></div>`;
 return `<div class="note mb">Change any rule → every screen (employee app, manager inbox, attendance card, payroll) recalculates immediately.</div>
 <div class="grid g2"><div class="card"><h3>Attendance & leave rules</h3><div class="sub">Shift timings, grace, half-day and Comp-off rules are set per shift in <a onclick="go('shifts')" style="cursor:pointer;color:var(--teal);font-weight:700">Shift Rules</a></div><div class="form">${f('plAnnual','PL entitlement per year (Apr–Mar)')}${f('wfhCap','WFH cap per month (days)')}${f('hrWa','HR WhatsApp no. (with 91)','text')}${f('cutoff','Cycle cut-off (day · hard lock)','number','disabled')}</div>
 <div class="note mt">Single punch (PX) and late rules are set per shift / policy in Shift Rules. Leave approval: department HOD only (HR when no HOD is set). Balance can never go negative. Dates in a closed cycle are locked after 24th 23:59:59.</div></div>
 <div class="card"><h3>Payroll & statutory</h3><div class="sub">Salary structure: Basic 50% + Flexi 50%</div><div class="form">${f('pfCeiling','PF wage ceiling (₹)')}${f('pfRate','PF rate (%)')}${f('esicLimit','ESIC gross limit (₹)')}${f('esicEE','ESIC employee (%)')}${f('esicER','ESIC employer (%)')}${f('otMult','OT multiplier (×)')}</div>
 <h3 class="mt">Professional Tax — West Bengal slab</h3><div class="tw"><table><thead><tr><th>Monthly gross</th><th class="n">PT</th></tr></thead><tbody><tr><td>Up to ₹10,000</td><td class="n">Nil</td></tr><tr><td>₹10,001 – 15,000</td><td class="n">₹110</td></tr><tr><td>₹15,001 – 25,000</td><td class="n">₹130</td></tr><tr><td>₹25,001 – 40,000</td><td class="n">₹150</td></tr><tr><td>Above ₹40,000</td><td class="n">₹200</td></tr></tbody></table></div><div class="muted" style="font-size:11.5px;margin-top:6px">Verify slabs against the current WB notification before go-live.</div></div></div>
 <div class="card mt"><h3>Leave types</h3><div class="sub">All four leave categories (PL, Comp-off, Marriage, Bereavement) follow the same HOD workflow</div><div class="tw"><table><thead><tr><th>Code</th><th>Name</th><th>Entitlement</th><th>Credit</th><th>Carry-forward</th><th>Rule</th><th>Document</th><th>Half-day</th></tr></thead><tbody>${Object.entries(LT).map(([k,v])=>`<tr><td><b>${k}</b></td><td>${v.name}</td><td style="white-space:normal">${v.ent}</td><td style="white-space:normal">${v.acc}</td><td>${v.cf}</td><td style="white-space:normal">${v.rule||''}</td><td>${v.doc}</td><td>${v.half?'Yes':'No'}</td></tr>`).join('')}</tbody></table></div></div>
 <div class="card mt"><h3>Attendance integrity</h3><div class="sub">Locked by design — these cannot be switched on</div><div class="grid g2"><div><div class="ins"><div class="ic" style="background:var(--badl);color:var(--bad)">✕</div><div><b>Manual time edit</b><div class="muted" style="font-size:12px">Not available to employee, manager or HR</div></div></div><div class="ins"><div class="ic" style="background:var(--badl);color:var(--bad)">✕</div><div><b>Regularization / attendance apply</b><div class="muted" style="font-size:12px">Removed — a day is covered only by a leave application</div></div></div><div class="ins"><div class="ic" style="background:var(--badl);color:var(--bad)">✕</div><div><b>Photo upload from gallery</b><div class="muted" style="font-size:12px">Only a live camera frame is accepted</div></div></div></div>
 <div><div class="ins"><div class="ic" style="background:var(--badl);color:var(--bad)">✕</div><div><b>Punch outside a registered office</b><div class="muted" style="font-size:12px">Blocked: "You are not in office registered location". Allowed only on approved WFH or HR-granted Outdoor Duty Access dates</div></div></div><div class="ins"><div class="ic" style="background:var(--okl);color:var(--ok)">✓</div><div><b>Outdoor Duty Access</b><div class="muted" style="font-size:12px">HR grants per employee for a from–to window; auto-closes after the end date</div></div></div></div></div></div>
  <div class="card mt"><h3>Greeting templates · WhatsApp</h3><div class="sub">Used by the Wish button on Today's birthdays & work anniversaries. Placeholders: <b>{name}</b> first name · <b>{fullname}</b> · <b>{years}</b> years of service · <b>{sender}</b> person wishing</div>
 <div class="grid g2">${[['bday','🎂 Birthday'],['anniv','🏆 Work anniversary']].map(([k,l])=>{const smp=emp(k==='bday'?'ALC1084':'ALC1108')||EMPS[0];return `<div><label class="muted" style="font-size:12px;font-weight:600">${l} template</label><textarea class="inp" rows="7" onchange="setWish('${k}',this.value)">${WISH[k]}</textarea><div class="muted" style="font-size:11.5px;margin:8px 0 4px">Preview (${smp.name})</div><div style="background:#e7fbd9;border-radius:10px 10px 10px 2px;padding:10px 12px;font-size:12.5px;white-space:pre-wrap;border:1px solid #cdeebb">${wishText(smp,k)}</div></div>`}).join('')}</div>
 <div class="note mt">Wish opens WhatsApp with this message ready to the employee's mobile from HR Master. Each person can wish once a day — the button then turns to <b>✓ Wished</b> and the action is logged in the Audit Trail.</div></div>
 <div class="note mt">Holiday list is maintained in <a onclick="go('holidays')" style="cursor:pointer;font-weight:700">Holidays</a> — attendance, payroll and SUBH all read from there.</div>`};
V.holidays=()=>{const yrs=[...new Set(Object.keys(HOL).map(d=>d.slice(0,4)).concat([String(TODAY.getFullYear()),String(TODAY.getFullYear()+1)]))].sort();const y=S.holY||String(TODAY.getFullYear());const ro=hrUser()&&hrUser().role==='View only';
 const list=Object.entries(HOL).filter(([d])=>d.startsWith(y)).sort();const td=ymd(TODAY);
 return `<div class="note mb">Single holiday master for Alcove. Attendance treats these dates like a weekly off (no present marking · work earns Comp-off), payroll counts them as paid, and SUBH reads the same list. Dates in a closed pay cycle are locked.</div>
 <div class="row mb" style="justify-content:space-between"><div class="seg">${yrs.map(x=>`<button class="${x===y?'on':''}" onclick="S.holY='${x}';render()">${x}</button>`).join('')}</div><span class="c teal">${list.length} holiday(s) · ${list.filter(([d])=>d>=td).length} upcoming</span></div>
 ${ro?'':`<div class="card mb"><h3>Add holiday</h3><div class="form"><div><label>Date *</label><input type="date" class="inp" id="hd" value="${y}-01-01"></div><div><label>Type *</label><select class="inp" id="ht"><option>National</option><option>Festival</option><option>Company</option></select></div><div class="full"><label>Holiday name *</label><input class="inp" id="hn2" placeholder="e.g. Durga Puja – Ashtami"></div><div class="full"><button class="btn p" onclick="addHol()">+ Add holiday</button></div></div></div>`}
 <div class="card"><h3>Holiday list ${y}</h3><div class="sub">Applies to all OUs and shift groups</div>
 ${isM()?`<div class="hodl">${list.map(([d,n])=>{const lk=isLocked(d);return `<div class="hodr" style="${d<td?'opacity:.6':''}"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b>${fdy(d)} <span class="muted" style="font-weight:500">${DOW[pd(d).getDay()]}</span></b><span class="c ${HOLT[d]==='National'?'info':HOLT[d]==='Company'?'pur':'warn'}">${HOLT[d]||'Festival'}</span></div>${ro||lk?`<div style="font-size:.84rem">${n}${lk?' <span class="c grey">🔒 locked</span>':''}</div>`:`<div class="row" style="flex-wrap:nowrap"><input class="inp" value="${n.replace(/"/g,'&quot;')}" onchange="renHol('${d}',this.value)"><button class="btn sm no" onclick="delHol('${d}')">Remove</button></div>`}</div>`}).join('')||'<div class="muted">No holidays added for '+y+'</div>'}</div>`
 :`<div class="tw"><table><thead><tr><th>Date</th><th>Day</th><th>Holiday</th><th>Type</th><th></th></tr></thead><tbody>${list.map(([d,n])=>{const lk=isLocked(d);return `<tr style="${d<td?'opacity:.6':''}"><td>${fdy(d)}</td><td class="muted">${DOW[pd(d).getDay()]}</td><td>${ro||lk?n:`<input class="inp" value="${n.replace(/"/g,'&quot;')}" onchange="renHol('${d}',this.value)" style="min-width:220px">`}</td><td>${ro||lk?(HOLT[d]||'Festival'):`<select class="inp" onchange="typHol('${d}',this.value)">${['National','Festival','Company'].map(t=>`<option ${(HOLT[d]||'Festival')===t?'selected':''}>${t}</option>`).join('')}</select>`}</td><td>${lk?'<span class="c grey">🔒 Cycle closed</span>':ro?'':`<button class="btn sm no" onclick="delHol('${d}')">Remove</button>`}</td></tr>`}).join('')||'<tr><td colspan="5" class="muted">No holidays added for '+y+'</td></tr>'}</tbody></table></div>`}</div>`};
function addHol(){const d=$('#hd').value,n=$('#hn2').value.trim(),t=$('#ht').value;if(!d||!n){toast('Date and holiday name are required');return}if(isLocked(d)){toast('🔒 '+fdy(d)+' is in a closed pay cycle — cannot be changed');return}if(HOL[d]){toast(fdy(d)+' is already a holiday ('+HOL[d]+')');return}HOL[d]=n;HOLT[d]=t;S.holY=d.slice(0,4);log(`Holiday added: ${fdy(d)} · ${n} (${t})`);toast('Holiday added — attendance recalculated');render()}
function delHol(d){if(isLocked(d)){toast('🔒 Closed pay cycle — cannot be changed');return}const n=HOL[d];delete HOL[d];delete HOLT[d];log(`Holiday removed: ${fdy(d)} · ${n}`);toast('Holiday removed — attendance recalculated');render()}
function renHol(d,v){v=v.trim();if(!v||isLocked(d)){render();return}log(`Holiday renamed: ${fdy(d)} · ${HOL[d]} → ${v}`);HOL[d]=v;toast('Holiday updated');render()}
function typHol(d,t){if(isLocked(d)){render();return}HOLT[d]=t;log(`Holiday type: ${fdy(d)} → ${t}`);toast('Holiday updated');render()}
/* Shared employee-list search bar — visual/behavioural clone of WI's own #wfSearch (Employee Data).
   Screens with 400-500+ employees use a targeted DOM update (not render()) so the search input never loses focus mid-type. */
function empSearchBar(id,val,ph,oninput){return `<div style="position:relative;flex:1;min-width:160px"><input type="search" class="inp" id="${id}" placeholder="${ph}" value="${(val||'').replace(/"/g,'&quot;')}" oninput="${oninput}" autocomplete="off" style="width:100%;background:var(--surface);border:1px solid var(--line);border-radius:11px;padding:10px 12px 10px 34px;font:inherit;font-size:.85rem;color:var(--ink)"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;left:11px;top:50%;transform:translateY(-50%);pointer-events:none"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></div>`}
function empSearchMatch(e,q){if(!q)return true;const n=q.toLowerCase();return (e.id||'').toLowerCase().includes(n)||(e.name||'').toLowerCase().includes(n)||(e.dept||'').toLowerCase().includes(n)||(e.desig||'').toLowerCase().includes(n)}
/* "Re-register needed" (2026-12, direct instruction) - an employee WAS
   registered but has no sfaceTemplates on file yet (apBridgeService.js's
   buildFaces sets sfaceOk from the real server meta) - true for every
   real registration made before the dual-template server wiring existed,
   since single/bulk registration never sent a photo to the server at
   all until this task. Never shown for the demo fixture (f.demo===true
   already has its own distinct badge and never had a real server record
   to begin with). */
function faceRowHtml(e){const f=FACES[e.id];const needsResface=f&&!f.demo&&!f.sfaceOk;
 return {av:f&&f.thumb?`<img src="${f.thumb}" class="fthumb">`:`<div class="av">${ini(e.name)}</div>`,st:!f?'<span class="c warn">Not registered</span>':f.demo?'<span class="c grey">Demo sample</span>':needsResface?'<span class="c ok">Registered</span> <span class="c warn" style="margin-left:4px">Re-register needed</span>':'<span class="c ok">Registered</span>',meta:f?`${f.by} · ${fd(f.on)}${f.q?' · quality '+Math.round(f.q*100)+'%':''}`:'Cannot punch until registered',act:`<button class="btn sm ${f&&!f.demo?'':'p'}" onclick="faceReg('${e.id}')">${f&&!f.demo?'Re-register':'Register'}</button>${f?`<button class="btn sm no" onclick="faceDel('${e.id}')">Remove</button>`:''}`}}
function faceNeedsResface(e){const f=FACES[e.id];return !!(f&&!f.demo&&!f.sfaceOk)}
function faceListBody(){let rows=EMPS.filter(e=>empSearchMatch(e,S.faceQ));if(S.faceReregOnly)rows=rows.filter(faceNeedsResface);
 return isM()?`<div class="hodl">${rows.map(e=>{const r=faceRowHtml(e);return `<div class="hodr"><div class="row" style="flex-wrap:nowrap">${r.av}<div style="flex:1;min-width:0"><b>${e.name}</b><div class="muted" style="font-size:11.5px">${e.id} · ${e.dept}</div></div>${r.st}</div><div class="muted" style="font-size:11.5px">${r.meta}</div><div class="row">${r.act}</div></div>`}).join('')}</div>`
 :`<div class="tw"><table><thead><tr><th></th><th>Employee</th><th>Department</th><th>Status</th><th>Registered</th><th></th></tr></thead><tbody>${rows.map(e=>{const r=faceRowHtml(e);return `<tr><td>${r.av}</td><td><b>${e.name}</b><div class="muted" style="font-size:11px">${e.id}</div></td><td>${e.dept}</td><td>${r.st}</td><td class="muted">${r.meta}</td><td><div class="row" style="flex-wrap:nowrap">${r.act}</div></td></tr>`}).join('')}</tbody></table></div>`}
function faceListUpdate(){const el=$('#faceEmpList');if(el)el.innerHTML=faceListBody()}
V.faces=()=>{if(FBULK.open)return V.faceBulk();
 const n=EMPS.filter(e=>FACES[e.id]&&!FACES[e.id].demo).length,dm=EMPS.filter(e=>FACES[e.id]&&FACES[e.id].demo).length;
 return `<div class="note mb">Each employee's face is registered <b>once</b> here. At punch time the app matches the live face with this registration in about a second and marks IN / OUT automatically — no photo is taken or stored daily. Only a 128-number face template is stored. No photo or thumbnail is stored. Get the employee's consent before registering (DPDP Act 2023).</div>
 <div class="grid g4 mb">${[['Registered',n+' / '+EMPS.length,'acc'],['Not registered',EMPS.length-n-dm,'red'],['Match strictness',+POLICY.faceTh<=.45?'Strict':'Standard',''],['Liveness check',POLICY.faceLive==='ai_strict'?'AI + challenge (strict)':'AI liveness','blue']].map(k=>`<div class="card kpi ${k[2]}"><div class="l">${k[0]}</div><div class="v">${k[1]}</div></div>`).join('')}</div>
 <div class="card mb"><h3>Matching settings</h3><div class="rulel mt"><div><span>Match strictness</span><select class="inp" style="width:170px" onchange="setPol('faceTh',this.value,'number')"><option value="0.5" ${+POLICY.faceTh>.45?'selected':''}>Standard (0.50)</option><option value="0.45" ${+POLICY.faceTh<=.45?'selected':''}>Strict (0.45)</option></select></div><div><span>Liveness (anti-photo) check</span><select class="inp" style="width:320px;max-width:100%" onchange="setPol('faceLive',this.value,'text')"><option value="ai" ${POLICY.faceLive!=='ai_strict'?'selected':''}>AI liveness — no action needed (recommended)</option><option value="ai_strict" ${POLICY.faceLive==='ai_strict'?'selected':''}>AI + head-turn challenge (strict)</option></select></div><div><span>Anti-spoof enforcement</span><select class="inp" style="width:280px;max-width:100%" onchange="setPol('spoofMode',this.value,'text')"><option value="shadow" ${POLICY.spoofMode!=='enforce'?'selected':''}>Shadow — log only (recommended)</option><option value="enforce" ${POLICY.spoofMode==='enforce'?'selected':''}>Enforce — block suspected spoofs</option></select></div></div></div>
 <div class="card"><div class="hd"><div><h3>Employees</h3><div class="sub">Register from a clear front-facing photo (HR upload) · one face only · good light</div></div><div class="row" style="gap:14px;flex-wrap:nowrap"><a style="cursor:pointer;font-size:12.5px;font-weight:700;color:var(--navy);white-space:nowrap" onclick="faceBulkOpen()">Bulk register →</a><a style="cursor:pointer;font-size:12.5px;font-weight:700;color:var(--navy);white-space:nowrap" onclick="go('deviceMgmt')">Manage all devices →</a></div></div>
 <div class="row mb" style="flex-wrap:nowrap;gap:10px">${empSearchBar('faceQ',S.faceQ,'Search code or name','S.faceQ=this.value;faceListUpdate()')}<label class="row" style="flex-wrap:nowrap;gap:6px;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap"><input type="checkbox" ${S.faceReregOnly?'checked':''} onchange="S.faceReregOnly=this.checked;faceListUpdate()" style="width:16px;height:16px"> Needs re-register only</label></div>
 <div id="faceEmpList">${faceListBody()}</div></div>`};
let FREG={id:null,stream:null,photo:null};function fregSyncSave(){const b=$('#frsave'),c=$('#frc');if(b)b.disabled=!(FREG.pending&&c&&c.checked)}
function fregStop(){if(FREG.stream){FREG.stream.getTracks().forEach(t=>t.stop());FREG.stream=null}}
function faceReg(id){const e=emp(id);fregStop();FREG.id=id;FREG.photo=null;FREG.pending=null;
 openM(`<div class="hd"><div><h3 style="margin:0;color:var(--navy)">Register face · ${e.name}</h3><div class="muted" style="font-size:12px">${[e.id,e.dept,'one-time registration'].filter(Boolean).join(' · ')}</div></div></div>
 <div class="seg mb"><button class="on" id="frt1" onclick="fregTab(1)">Upload photo</button><button id="frt2" onclick="fregTab(2)">Live camera</button></div>
 <div id="frp1"><label class="btn" style="display:inline-flex;cursor:pointer">Choose photo<input type="file" accept="image/*" style="display:none" onchange="fregFile(this)"></label><div class="muted" style="font-size:11.5px;margin-top:6px">Clear front-facing photo, only this person, no cap / dark glasses</div></div>
 <div id="frp2" style="display:none"><div class="camwrap"><video id="frv" autoplay playsinline muted></video></div><div class="row" style="justify-content:center"><button class="btn p" onclick="fregSnap()">Capture</button></div></div>
 <div id="frout" class="mt"></div>
 <label class="row mt" style="flex-wrap:nowrap;gap:8px;font-size:.8rem;font-weight:600;cursor:pointer"><input type="checkbox" id="frc" style="width:16px;height:16px" onchange="fregSyncSave()"> Employee's consent for face attendance is taken</label>
 <div class="row mt" style="justify-content:flex-end;gap:8px"><button class="btn" onclick="fregStop();FREG.pending=null;FREG.photo=null;closeM()">Cancel</button><button class="btn p" id="frsave" disabled onclick="fregSave(this)">Save registration</button></div>`);
 faceLoad()}
async function fregTab(t){$('#frt1').className=t===1?'on':'';$('#frt2').className=t===2?'on':'';$('#frp1').style.display=t===1?'':'none';$('#frp2').style.display=t===2?'':'none';fregStop();
 if(t===2){try{FREG.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:640}},audio:false});const v=$('#frv');if(v){v.srcObject=FREG.stream;try{await v.play()}catch(_){}}}catch(e){$('#frout').innerHTML='<div class="note b">Camera not available here — use Upload photo.</div>'}}}
function fregFile(inp){const f=inp.files&&inp.files[0];if(!f)return;if(!/^image\//.test(f.type)){toast('Choose an image file');return}const img=new Image();img.onload=()=>fregProcess(img);img.onerror=()=>toast('Could not read this image');img.src=URL.createObjectURL(f)}
function fregSnap(){const v=$('#frv');if(!v||!v.videoWidth){toast('Camera not ready');return}const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);fregStop();fregProcess(c)}
/* Multi-scale detection: the tiny detector misses some faces at a single input size (a large, close face can fail at 416 but pass at 224/320).
   Photo is first scaled to max 800 px (fast, also handles big phone photos), then tried at several sizes; the strongest result wins. */
async function fDetectBest(src){const W0=src.naturalWidth||src.videoWidth||src.width,H0=src.naturalHeight||src.videoHeight||src.height,k=Math.min(1,800/Math.max(W0,H0));
 const c=document.createElement('canvas');c.width=Math.round(W0*k);c.height=Math.round(H0*k);c.getContext('2d').drawImage(src,0,0,c.width,c.height);
 let best=null;for(const s of [320,224,416,512,160]){let a=[];try{a=await faceapi.detectAllFaces(c,fOpts(s)).withFaceLandmarks(true).withFaceDescriptors()}catch(e){}
  a=a.filter(x=>x.detection.score>=.5);const top=a.reduce((m,x)=>Math.max(m,x.detection.score),0);if(a.length&&(!best||top>best.top))best={all:a,top};if(best&&best.top>=.9)break}
 return {all:best?best.all:[],cv:c}}
/* Registration SFace photo (2026-12, direct instruction - "single ar bulk
   duto-i ek-i helper function use korbe") - a long-side-640px JPEG q0.8,
   same convention as fullFrameJpeg640 above, built from the ALREADY-
   DETECTED photo canvas (fDetectBest's own `cv`, already resized to
   <=800px) so no extra decode is needed. Used ONLY to populate the one
   in-flight `photoJpeg` field a registration POST sends to the server
   (faceTemplateService.computeSfaceTemplateFromPhoto) - kept OUTSIDE
   FREG.pending/it.pending (which get spread into the locally-persisted
   FACES[id] record) so it is never itself saved/logged client-side,
   mirroring the server's own "used once in-memory, never stored" rule.
   Cleared (set back to null) by the real-server wrap once it has been
   sent, whether the send succeeds or fails - never held onto longer than
   the one in-flight request. */
function facePhotoJpeg640(cv){const sw=cv.width,sh=cv.height;const scale=Math.min(1,640/Math.max(sw,sh));if(scale>=1)return cv.toDataURL('image/jpeg',.8);const c=document.createElement('canvas');c.width=Math.max(1,Math.round(sw*scale));c.height=Math.max(1,Math.round(sh*scale));c.getContext('2d').drawImage(cv,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.8)}
async function fregProcess(src){FREG.pending=null;FREG.photo=null;const out=$('#frout');fregSyncSave();out.innerHTML='<div class="note"><span class="spin"></span> Checking photo…</div>';const ok=await faceLoad();
 if(!ok){out.innerHTML=`<div class="note b">Face engine could not load (${FACE.err}). Check internet and try again.</div>`;return}
 const det=await fDetectBest(src);let all=det.all;src=det.cv;
 const W=src.width,H=src.height;
 if(!all.length){out.innerHTML='<div class="note b">No face found. Use a clear, well-lit, front-facing photo with the full face visible.</div>';return}
 if(all.length>1){out.innerHTML=`<div class="note b">${all.length} faces found. The photo must show only this employee.</div>`;return}
 const r=all[0],bx=r.detection.box,q=r.detection.score;
 if(bx.width/Math.min(W,H)<.18){out.innerHTML='<div class="note b">Face is too small in the photo. Use a closer photo.</div>';return}
 if(q<.6){out.innerHTML='<div class="note b">Photo quality is low (blur / dark / side face). Use a clearer front-facing photo.</div>';return}
 const dup=fNearestOther(r.descriptor,FREG.id);if(dup&&dup.d<.45&&!FACES[dup.id].demo){out.innerHTML=`<div class="note b">This face is already registered for <b>${emp(dup.id).name}</b>. One face can belong to only one employee.</div>`;return}
 const c=document.createElement('canvas');c.width=c.height=96;const pad=bx.width*.35,sx=Math.max(0,bx.x-pad),sy=Math.max(0,bx.y-pad),sz=Math.min(bx.width+pad*2,W-sx,H-sy);c.getContext('2d').drawImage(src,sx,sy,sz,sz,0,0,96,96);
 FREG.pending={d:Array.from(r.descriptor).map(x=>+x.toFixed(4)),thumb:c.toDataURL('image/jpeg',.7),q};FREG.photo=facePhotoJpeg640(src);
 out.innerHTML=`<div class="row" style="flex-wrap:nowrap"><img src="${FREG.pending.thumb}" class="fthumb" style="width:64px;height:64px"><div style="flex:1"><span class="c ok">✓ One clear face found</span><div class="muted" style="font-size:11.5px">Quality ${Math.round(q*100)}% · template ready</div></div></div>`;fregSyncSave()}
function fregSave(btn){if(!FREG.pending)return;if(!$('#frc').checked){toast('Tick the consent box first');return}if(btn){btn.disabled=true;btn.innerHTML='<span class="spin"></span> Saving…'}const id=FREG.id,re=!!FACES[id]&&!FACES[id].demo;
 FACES[id]={...FREG.pending,thumb:'',on:ymd(TODAY),by:uname()};FREG.pending=null;FREG.photo=null;saveFaces();log(`Face ${re?'re-registered':'registered'} for ${emp(id).name} (${id})`);fregStop();closeM();toast('Face registered for '+emp(id).name.split(' ')[0]);render()}
function faceDel(id){openM(`<h3 style="margin:0 0 8px;color:var(--navy)">Remove face registration?</h3><div class="muted">${emp(id).name} will not be able to punch until the face is registered again.</div><div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="closeM()">Cancel</button><button class="btn no" onclick="delete FACES['${id}'];saveFaces();log('Face registration removed for ${emp(id).name} (${id})');closeM();toast('Face registration removed');render()">Remove</button></div>`)}
/* Item A — Bulk photo registration (2026-12, AttendX build) - HR selects
   several employees' photos at once (one photo per employee), each run
   through the SAME on-device quality/duplicate checks the single-employee
   flow above already uses (fDetectBest/fNearestOther reused as-is, nothing
   re-implemented), previewed in a table with a per-row pass/fail reason, a
   progress bar across the whole batch, then one "Register all passing"
   action saves every passing row and produces a CSV pass/fail report.
   faceBulkSaveOne(empId,pending) deliberately mirrors fregSave's own LOCAL
   mutation only (FACES[id]=...;saveFaces();log(...)) as a plain top-level
   function, exactly like persist/saveOdr/cancelReq/resubmit/fregSave
   already are in this file - the real server write for single-employee
   registration is wired by apConsoleBridgeWrite.js wrapping fregSave, not
   by this file calling the server directly (demo-engine.js never knows
   about real routes, by design - see that file's own header) - the real
   wrap (apConsoleBridgeWrite.js's wrapFaceBulkSaveOne, 2026-12 - the
   dual-template server endpoint work, mandatory before go-live) now makes
   this genuinely async (a real POST /api/attendance/faces per employee,
   sequentially, via faceBulkRegisterAll's own one-at-a-time loop - never
   a worker pool). faceBulkRegisterAll() already awaits/catches
   faceBulkSaveOne per item so each item's CSV row reflects the REAL
   per-employee server outcome with no further change needed here.
   ZIP upload is intentionally NOT included this round - it would need a
   new client-side unzip library (none exists in this repo today, and
   CLAUDE.md's Tech rules require an explicit license/cost confirmation
   before adding one) - multi-FILE select (native browser support, zero
   new dependency) covers the same "many photos at once" need. */
let FBULK={items:[],running:false,open:false};
function faceBulkOpen(){FBULK={items:[],running:false,open:true};render()}
function faceBulkGuess(name){const base=String(name||'').replace(/\.[^.]+$/,'');const tok=(base.split(/[\s_\-.]+/)[0]||'').toLowerCase();if(!tok)return null;return EMPS.find(e=>String(e.id).toLowerCase()===tok)||null}
function faceBulkChip(st){const m={queued:['grey','Queued'],checking:['info','Checking…'],ready:['ok','Ready'],failed:['bad','Failed'],unmatched:['warn','No employee matched'],registered:['ok','Registered']};const x=m[st]||['grey',st];return `<span class="c ${x[0]}">${x[1]}</span>`}
function faceBulkRowHtml(it,i){const e2=it.empId?emp(it.empId):null;
 return `<tr data-i="${i}"><td>${it.thumb?`<img src="${it.thumb}" class="fthumb" style="width:40px;height:40px">`:`<div class="av" style="width:40px;height:40px;font-size:13px">${ini(it.name).slice(0,2)}</div>`}</td>
 <td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${it.name.replace(/"/g,'&quot;')}">${it.name}</td>
 <td>${e2?`<b>${e2.name}</b><div class="muted" style="font-size:11px">${e2.id}</div>`:`<select class="inp" style="width:180px" onchange="faceBulkAssign(${i},this.value)"><option value="">Choose employee…</option>${EMPS.map(e=>`<option value="${e.id}">${e.name} (${e.id})</option>`).join('')}</select>`}</td>
 <td>${faceBulkChip(it.status)}</td>
 <td class="muted" style="font-size:11.5px">${it.quality!=null?'Quality '+Math.round(it.quality*100)+'% · ':''}${it.reason||''}</td></tr>`}
function faceBulkTableBody(){if(!FBULK.items.length)return '<div class="muted" style="font-size:12.5px">No photos selected yet.</div>';
 return `<div class="tw"><table><thead><tr><th></th><th>File</th><th>Employee</th><th>Status</th><th>Detail</th></tr></thead><tbody>${FBULK.items.map((it,i)=>faceBulkRowHtml(it,i)).join('')}</tbody></table></div>`}
function faceBulkRenderTable(){const el=$('#fbulkTbl');if(el)el.innerHTML=faceBulkTableBody()}
function faceBulkProgress(){const n=FBULK.items.length,done=FBULK.items.filter(it=>it.status!=='queued'&&it.status!=='checking').length,pct=n?Math.round(done/n*100):0;
 return `<div style="background:var(--line);border-radius:999px;height:8px;overflow:hidden;margin:10px 0"><div style="height:100%;width:${pct}%;background:var(--navy)"></div></div><div class="muted" style="font-size:11.5px">${done} / ${n} checked</div>`}
function faceBulkProgressUpdate(){const el=$('#fbulkProg');if(el)el.innerHTML=faceBulkProgress()}
async function faceBulkPick(inp){const files=Array.from((inp&&inp.files)||[]);if(!files.length)return;
 FBULK.items=files.map(f=>({file:f,name:f.name,empId:(faceBulkGuess(f.name)||{}).id||null,status:'queued',thumb:null,quality:null,reason:null,pending:null,photo:null}));
 faceBulkRenderTable();faceBulkProgressUpdate();
 await faceBulkCheckAll()}
function faceBulkAssign(i,empId){const it=FBULK.items[i];if(!it)return;it.empId=empId||null;it.status='queued';it.reason=null;it.photo=null;
 faceBulkCheckOne(it).then(()=>{faceBulkRenderTable();faceBulkProgressUpdate()})}
async function faceBulkCheckOne(it){
 if(!it.empId){it.status='unmatched';it.reason='Pick the employee above — it will be checked automatically.';return}
 it.status='checking';
 const ok=await faceLoad();
 if(!ok){it.status='failed';it.reason='Face engine could not load.';return}
 let img;
 try{img=await new Promise((res,rej)=>{const im=new Image();im.onload=()=>res(im);im.onerror=rej;im.src=URL.createObjectURL(it.file)})}
 catch(e){it.status='failed';it.reason='Could not read this image.';return}
 const det=await fDetectBest(img);const all=det.all,src=det.cv,W=src.width,H=src.height;
 if(!all.length){it.status='failed';it.reason='No face found.';return}
 if(all.length>1){it.status='failed';it.reason=all.length+' faces found — must show only this employee.';return}
 const r=all[0],bx=r.detection.box,q=r.detection.score;
 if(bx.width/Math.min(W,H)<.18){it.status='failed';it.reason='Face too small in photo.';return}
 if(q<.6){it.status='failed';it.reason='Photo quality is low (blur / dark / side face).';return}
 const dup=fNearestOther(r.descriptor,it.empId);
 if(dup&&dup.d<.45&&FACES[dup.id]&&!FACES[dup.id].demo){it.status='failed';it.reason='Already registered for '+emp(dup.id).name+'.';return}
 const c=document.createElement('canvas');c.width=c.height=96;const pad=bx.width*.35,sx=Math.max(0,bx.x-pad),sy=Math.max(0,bx.y-pad),sz=Math.min(bx.width+pad*2,W-sx,H-sy);c.getContext('2d').drawImage(src,sx,sy,sz,sz,0,0,96,96);
 it.thumb=c.toDataURL('image/jpeg',.7);it.quality=q;it.pending={d:Array.from(r.descriptor).map(x=>+x.toFixed(4)),thumb:it.thumb,q};it.photo=facePhotoJpeg640(src);it.status='ready';it.reason=null}
async function faceBulkCheckAll(){for(const it of FBULK.items){await faceBulkCheckOne(it);faceBulkRenderTable();faceBulkProgressUpdate()}}
function faceBulkSaveOne(empId,pending){const re=!!FACES[empId]&&!FACES[empId].demo;FACES[empId]={...pending,thumb:'',on:ymd(TODAY),by:uname()};saveFaces();log(`Face ${re?'re-registered':'registered'} for ${emp(empId).name} (${empId}) · bulk upload`);return !re}
async function faceBulkRegisterAll(){
 if(!$('#fbulkConsent')||!$('#fbulkConsent').checked){toast('Tick the consent box first');return}
 const ready=FBULK.items.filter(it=>it.status==='ready');
 if(!ready.length){toast('No photos are ready to register yet');return}
 if(FBULK.running)return;FBULK.running=true;
 let okCount=0;
 for(const it of ready){
  try{await Promise.resolve(faceBulkSaveOne(it.empId,it.pending));it.status='registered';okCount++}
  catch(e){it.status='failed';it.reason='Could not save to the server — '+((e&&e.message)||'please retry')}
  faceBulkRenderTable();faceBulkProgressUpdate()}
 FBULK.running=false;
 toast(okCount+' of '+ready.length+' employee(s) registered');
 render()}
function faceBulkCsvRows(){return [['File','Employee Code','Employee Name','Result','Detail'],...FBULK.items.map(it=>{const e=it.empId?emp(it.empId):null;
 const result=it.status==='registered'?'Registered':it.status==='ready'?'Ready (not yet registered)':it.status==='unmatched'?'Not matched':'Failed';
 return [it.name,e?e.id:'',e?e.name:'',result,it.reason||'']})]}
function faceBulkDownloadCsv(){if(!FBULK.items.length){toast('Nothing to export yet');return}dl('Face_Bulk_Registration_Report.csv',faceBulkCsvRows())}
V.faceBulk=()=>{const n=FBULK.items.length,readyN=FBULK.items.filter(it=>it.status==='ready').length,doneN=FBULK.items.filter(it=>it.status==='registered').length,failedN=FBULK.items.filter(it=>it.status==='failed'||it.status==='unmatched').length;
 return `<div class="note mb">Select several employees' photos at once (one clear front-facing photo per employee — a filename starting with the employee code works best, e.g. <code>${EMPS[0]?EMPS[0].id:'E1023'}.jpg</code> or <code>${EMPS[0]?EMPS[0].id:'E1023'}_Name.jpg</code>). Each photo gets the same quality/duplicate check as single registration; a photo with no automatic match can be assigned manually from its own row. Get every employee's consent before registering (DPDP Act 2023).</div>
 <div class="card mb"><h3>1 · Choose photos</h3><label class="btn" style="display:inline-flex;cursor:pointer">Choose photos<input type="file" accept="image/*" multiple style="display:none" onchange="faceBulkPick(this)"></label>
 <div class="muted" style="font-size:11.5px;margin-top:6px">Zip upload isn't available yet — select the individual photo files instead.</div>
 ${n?`<div class="grid g4 mt" style="margin-top:14px">${[['Selected',n,''],['Ready',readyN,'acc'],['Registered',doneN,'acc'],['Needs attention',failedN,'red']].map(k=>`<div class="card kpi ${k[2]}"><div class="l">${k[0]}</div><div class="v">${k[1]}</div></div>`).join('')}</div>`:''}
 <div id="fbulkProg">${faceBulkProgress()}</div></div>
 <div class="card mb"><h3>2 · Review</h3><div id="fbulkTbl">${faceBulkTableBody()}</div></div>
 <div class="card"><h3>3 · Register</h3><label class="row mt" style="flex-wrap:nowrap;gap:8px;font-size:.8rem;font-weight:600;cursor:pointer"><input type="checkbox" id="fbulkConsent" style="width:16px;height:16px"> Every employee's consent for face attendance is taken</label>
 <div class="row mt" style="justify-content:flex-end;gap:8px"><button class="btn" onclick="faceBulkDownloadCsv()">⬇ Download CSV report</button><button class="btn p" onclick="faceBulkRegisterAll()">Register all passing (${readyN})</button></div></div>
 <div class="row mt"><button class="btn" onclick="FBULK.open=false;render()">← Back to Face Registration</button></div>`};
/* demo: one sample registration so the flow can be tried — replace with a real photo in Face Registration */
if(!Object.keys(FACES).length){const R=rngF(42);FACES.ALC1042={d:Array.from({length:128},()=>+(R()*.2-.1).toFixed(4)),thumb:'',on:'2026-11-20',by:'HR Admin',demo:true};saveFaces()}
function setSite(i,k,v){SITES[i][k]=k==='n'?v:Number(v);saveSites();log(`Office location updated: ${SITES[i].n} · ${k} → ${v}`);toast('Office location saved')}
function setRad(i,v){v=Number(v);const m=SITES[i].ru==='km'?v*1000:v;if(!(m>=20&&m<=5000)){toast('Radius must be between 20 m and 5 km');render();return}SITES[i].r=Math.round(m);saveSites();log(`Geo-fence radius for ${SITES[i].n} set to ${fmtDist(SITES[i].r)}`);toast('Radius set to '+fmtDist(SITES[i].r))}
function setUnit(i,u){SITES[i].ru=u;saveSites();render()}
function addSite(){SITES.push({n:'New office',lat:22.5726,lng:88.3639,r:150});saveSites();log('Office location added');render()}
function delSite(i){const n=SITES[i].n;SITES.splice(i,1);saveSites();log('Office location removed: '+n);render()}
function pinHere(i){if(!navigator.geolocation||!window.isSecureContext){toast('Location is blocked in this viewer');return}toast('Reading your location…');navigator.geolocation.getCurrentPosition(p=>{SITES[i].lat=+p.coords.latitude.toFixed(6);SITES[i].lng=+p.coords.longitude.toFixed(6);saveSites();log(`Office pin captured on site: ${SITES[i].n} (±${Math.round(p.coords.accuracy)} m)`);toast('Pin set · ±'+Math.round(p.coords.accuracy)+' m');render()},e=>toast('Could not read location: '+e.message),{enableHighAccuracy:true,timeout:20000,maximumAge:0})}
function setPol(k,v,t){POLICY[k]=t==='number'?Number(v):v;log(`Policy changed: ${k} → ${v}`);toast('Policy updated — attendance & payroll recalculated');render()}

function hrTabs(key,counts){const t=S[key]||'pending';return `<div class="seg mb">${[['pending','Pending'],['approved','Approved'],['rejected','Rejected'],['all','All']].map(x=>`<button class="${t===x[0]?'on':''}" onclick="S.${key}='${x[0]}';render()">${x[1]} <b>${counts[x[0]]}</b></button>`).join('')}</div>`}
const isPend=s=>['Pending','Forwarded','Review'].includes(s);
function tabFilter(st,t){return t==='all'||(t==='pending'&&isPend(st))||(t==='approved'&&st==='Approved')||(t==='rejected'&&['Rejected','Cancelled'].includes(st))}
function empHead(e,chip){return `<div class="row" style="flex-wrap:nowrap;justify-content:space-between;align-items:flex-start"><div class="row" style="flex-wrap:nowrap"><div class="av">${ini(e.name)}</div><div><b>${e.name}</b> <span class="muted" style="font-size:11.5px">${e.id}</span><div class="muted" style="font-size:12px">${e.desig} · ${e.dept}</div></div></div>${chip}</div>`}
function hrLeaveList(wfh){const key=wfh?'hrW':'hrL';const all=LEAVES.filter(l=>(l.type==='WFH')===wfh);const t=S[key]||'pending';
 const counts={pending:all.filter(l=>isPend(l.status)).length,approved:all.filter(l=>l.status==='Approved').length,rejected:all.filter(l=>['Rejected','Cancelled'].includes(l.status)).length,all:all.length};
 const rows=all.filter(l=>tabFilter(l.status,t)).sort((a,b)=>b.applied.localeCompare(a.applied));
 return `<div class="grid g4 mb">${[['Pending',counts.pending,'gold'],['Approved',counts.approved,'acc'],['Rejected',counts.rejected,'red'],['Total',counts.all,'']].map(k=>`<div class="card kpi ${k[2]}"><div class="l">${k[0]}</div><div class="v">${k[1]}</div></div>`).join('')}</div>
 ${hrTabs(key,counts)}<div class="grid g2">${rows.map(l=>{const e=emp(l.emp);const b=balances(l.emp)[l.type];return `<div class="card">${empHead(e,reqChip(l.status))}
  <div class="kv mt"><span>${wfh?'WFH':'Leave type'}</span><b>${LT[l.type].name}${l.ses!=='full'?' · '+(l.ses==='h1'?'First':'Second')+' half':''}</b><span>Dates</span><b>${fdy(l.from)}${l.to!==l.from?' – '+fdy(l.to):''} · ${l.days} day(s)</b><span>Reason</span><b style="font-weight:500">${l.reason}</b>${l.plan?`<span>Work plan</span><b style="font-weight:500">${l.plan}</b>`:''}${wfh?`<span>WFH this month</span><b>${wfhUsed(l.emp,l.from.slice(0,7))} / ${POLICY.wfhCap}</b>`:b?`<span>Balance</span><b>${b.avail} available (${b.pend} in approval)</b>`:''}<span>Approver</span><b style="font-weight:500">${approverOf(l.emp)}</b>${''}<span>Applied</span><b style="font-weight:500">${fdy(l.applied)}</b></div>${trailH(l.trail)}
  ${isPend(l.status)?(l1Of(l.emp)?`<div class="note mt">With HOD · <b>${approverOf(l.emp)}</b> approves this in the AttendX app${l.type!=='WFH'&&lvLocked(l)?' · <span class="c bad">🔒 cycle closed</span>':''}</div>`:`<div class="row mt"><button class="btn ok" onclick="act('L','${l.id}','Approved')">✔ Approve</button><button class="btn" onclick="act('L','${l.id}','Review')">↺ Send back</button><button class="btn no" onclick="act('L','${l.id}','Rejected')">✕ Reject</button></div>`):''}</div>`}).join('')||`<div class="card muted">No ${t} ${wfh?'WFH':'leave'} applications</div>`}</div>`}
V.hrleave=()=>hrLeaveList(false);
V.hrwfh=()=>hrLeaveList(true);
function accessOdrRowsHtml(){const t=S.hrO||'pending';const td=ymd(TODAY);
 const rows=ODR.filter(r=>tabFilter(r.status,t)&&empSearchMatch(emp(r.emp),S.accessQ)).sort((a,b)=>b.reqOn.localeCompare(a.reqOn));
 return rows.map(r=>{const e=emp(r.emp);const n=Math.round((pd(r.to)-pd(r.from))/864e5)+1;const ed=String(S.odrEdit)===String(r.id);
  return `<div class="card" style="${r.status==='Pending'?'border-left:4px solid var(--gold)':''}">${empHead(e,reqChip(r.status))}
  <div class="kv mt"><span>Requested</span><b>${fdy(r.from)}${r.to!==r.from?' – '+fdy(r.to):''} · ${n} day(s)</b><span>Duty type</span><b>${r.duty}</b><span>Place</span><b style="font-weight:500">${r.place}</b><span>Reason</span><b style="font-weight:500">${r.reason}</b><span>Sent on</span><b style="font-weight:500">${r.reqOn} · ODR-${r.id}</b>
  ${r.status==='Approved'?`<span>Approved</span><b style="color:var(--ok)">${fdy(r.apFrom)}${r.apTo!==r.apFrom?' – '+fdy(r.apTo):''}${r.apFrom!==r.from||r.apTo!==r.to?' <span class="c warn">edited by HR</span>':''} · ${odaChip(odaStatus(ODA.find(a=>a.id===r.odaId)||{from:r.apFrom,to:r.apTo}))}</b>`:''}${r.remark?`<span>HR remark</span><b style="font-weight:500">${r.remark}</b>`:''}${r.by?`<span>Action by</span><b style="font-weight:500">${r.by} · ${fd(r.on)}</b>`:''}</div>
  ${ed?`<div class="note mt" style="background:#fffaf0;border-color:#f3d79e;color:#5b4300"><b>Edit access dates</b> (requested ${fd(r.from)}${r.to!==r.from?' – '+fd(r.to):''})<div class="form" style="margin-top:8px"><div><label>Approve from *</label><input type="date" class="inp" id="ef${r.id}" value="${r.from<td?td:r.from}" min="${td}"></div><div><label>Approve to *</label><input type="date" class="inp" id="et${r.id}" value="${r.to}" min="${td}"></div><div class="full"><label>Remark to employee</label><input class="inp" id="er${r.id}" placeholder="e.g. Access given only for the hearing day"></div></div>
   <div class="row mt"><button class="btn ok" onclick="odrApprove('${r.id}',true)">✔ Approve edited dates</button><button class="btn" onclick="S.odrEdit=null;render()">Cancel</button></div></div>`
  :r.status==='Pending'?`<div class="row mt"><input class="inp" id="rj${r.id}" placeholder="Remark (optional, sent with reject)" style="flex:1;min-width:160px"></div><div class="row" style="margin-top:8px"><button class="btn ok" onclick="odrApprove('${r.id}',false)">✔ Approve</button><button class="btn" onclick="S.odrEdit='${r.id}';render()">✎ Edit</button><button class="btn no" onclick="odrReject('${r.id}')">✕ Reject</button></div>`
  :`<div class="row mt"><button class="btn sm" onclick="odrNotify('${r.id}')">📲 Notify ${e.name.split(' ')[0]} on WhatsApp</button></div>`}</div>`}).join('')||`<div class="card muted">No ${t} outdoor duty requests</div>`}
function accessOdrUpdate(){const el=$('#accessOdrList');if(el)el.innerHTML=accessOdrRowsHtml()}
V.access=()=>{const t=S.hrO||'pending';const counts={pending:ODR.filter(r=>r.status==='Pending').length,approved:ODR.filter(r=>r.status==='Approved').length,rejected:ODR.filter(r=>r.status==='Rejected').length,all:ODR.length};
 const cnt=k=>ODA.filter(a=>odaStatus(a)===k).length;const list=ODA.slice().sort((a,b)=>b.on.localeCompare(a.on)||b.from.localeCompare(a.from));const td=ymd(TODAY);
 return `<div class="note mb">Employees punch only from registered office locations. For official outdoor work they tap <b>Outdoor Access</b> in the app — the request reaches you on WhatsApp and lands here. Approve, edit the dates, or reject. Access <b>closes automatically</b> after the approved To date.</div>
 <div class="grid g4 mb">${[['Requests pending',counts.pending,'gold'],['Access active now',cnt('Active'),'acc'],['Scheduled',cnt('Scheduled'),'blue'],['Expired (auto-closed)',cnt('Expired'),'']].map(k=>`<div class="card kpi ${k[2]}"><div class="l">${k[0]}</div><div class="v">${k[1]}</div></div>`).join('')}</div>
 <h3 style="color:var(--navy);margin:0 0 8px">Outdoor duty requests · employee-wise</h3>${hrTabs('hrO',counts)}
 <div class="row mb">${empSearchBar('accessQ',S.accessQ,'Search code or name','S.accessQ=this.value;accessOdrUpdate()')}</div>
 <div class="grid g2 mb" id="accessOdrList">${accessOdrRowsHtml()}</div>
 <div class="card mb"><h3>Access register</h3><div class="sub">Status updates by itself from the dates · every grant & revoke is audit-logged</div><div class="grid g2">${list.map(a=>{const e=emp(a.emp),st=odaStatus(a),used=PUNCHES.filter(p=>p.odaId===a.id).length;return `<div class="rqc" style="margin:0"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b>${e.name} <span class="muted" style="font-weight:400;font-size:12px">${e.desig}</span></b>${odaChip(st)}</div>
  <div style="font-size:12.5px;margin-top:3px"><b>${fd(a.from)}${a.to!==a.from?' – '+fd(a.to):''}</b> · ${odaDays(a)} day(s) · ${a.duty}</div><div class="muted" style="font-size:12px">${a.place}</div><div class="trail">${a.ref} · granted by ${a.by} on ${fd(a.on)}${a.revoked?' · revoked '+a.revoked:''} · ${used} outdoor punch(es)</div>
  ${st==='Active'||st==='Scheduled'?`<div class="row" style="margin-top:8px"><button class="btn sm no" onclick="odaRevoke('${a.id}')">Revoke now</button></div>`:''}</div>`}).join('')||'<div class="muted">No access granted yet</div>'}</div></div>
 <details class="card" ${S.oda.formOpen?'open':''} ontoggle="S.oda.formOpen=this.open"><summary style="cursor:pointer;font-weight:700;color:var(--navy)">Grant access directly (without an app request)</summary><div class="form mt">
 <div class="full row" style="flex-wrap:wrap;gap:6px">
  ${empSearchBar('odaQ',S.odaQ,'Search code or name','S.odaQ=this.value;odaListUpdate()')}
  <select class="inp" style="width:auto" onchange="S.oda.dept=this.value;render()"><option ${S.oda.dept==='All'?'selected':''}>All</option>${[...new Set(EMPS.map(e=>e.dept))].map(d=>`<option ${S.oda.dept===d?'selected':''}>${d}</option>`).join('')}</select>
  <button class="btn sm" onclick="odaClearFilter()">Clear</button><div style="flex:1"></div>
  <button class="btn sm p" ${odaSelCount()?'':'disabled'} onclick="odaOpenApply(odaSelectedCodes())">Grant selected (${odaSelCount()})</button>
 </div>
 <div class="full" id="odaList">${odaListBody()}</div></div></details>`};
function odaFiltered(){return EMPS.filter(e=>empSearchMatch(e,S.odaQ)&&(S.oda.dept==='All'||e.dept===S.oda.dept))}
function odaSelCount(){return Object.keys(S.oda.sel).length}
function odaSelectedCodes(){return Object.keys(S.oda.sel)}
function odaToggleSel(id){if(S.oda.sel[id])delete S.oda.sel[id];else S.oda.sel[id]=1;render()}
function odaSelectAllVisible(on){const rows=odaFiltered();if(on)rows.forEach(e=>S.oda.sel[e.id]=1);else rows.forEach(e=>delete S.oda.sel[e.id]);render()}
function odaClearFilter(){S.odaQ='';S.oda.dept='All';render()}
function odaExistingFor(id){return ODA.find(a=>a.emp===id&&!a.revoked&&odaStatus(a)!=='Expired')}
function odaRowHtml(e){const ex=odaExistingFor(e.id);
 return isM()?`<div class="hodr"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><label class="row" style="flex-wrap:nowrap;gap:6px;min-width:0"><input type="checkbox" ${S.oda.sel[e.id]?'checked':''} onchange="odaToggleSel('${e.id}')"><b>${e.name}</b></label></div><div class="muted" style="font-size:12px">${ex?'Has '+odaStatus(ex).toLowerCase()+' access: '+fd(ex.from)+' – '+fd(ex.to):'No current access'}</div><div class="row mt"><button class="btn sm" onclick="odaOpenApply(['${e.id}'])">Grant</button></div></div>`
 :`<tr><td><input type="checkbox" ${S.oda.sel[e.id]?'checked':''} onchange="odaToggleSel('${e.id}')"></td><td style="position:sticky;left:0;background:var(--surface,#fff)"><b>${e.name}</b><div class="muted" style="font-size:11px">${e.dept}</div></td><td>${ex?'<span class="muted">'+odaStatus(ex)+' · '+fd(ex.from)+' – '+fd(ex.to)+'</span>':'<span class="muted">—</span>'}</td><td><button class="btn sm" onclick="odaOpenApply(['${e.id}'])">Grant</button></td></tr>`}
function odaListBody(){const rows=odaFiltered();const allSel=rows.length>0&&rows.every(e=>S.oda.sel[e.id]);
 return isM()?`<div class="hodl">${rows.length?rows.map(odaRowHtml).join(''):'<div class="note" style="text-align:center;padding:16px">No employee matches this filter.</div>'}</div>`
 :`<div class="tw"><table><thead><tr><th><input type="checkbox" ${allSel?'checked':''} onchange="odaSelectAllVisible(this.checked)"></th><th style="position:sticky;left:0;background:var(--surface,#fff)">Employee</th><th>Current access</th><th></th></tr></thead><tbody>${rows.length?rows.map(odaRowHtml).join(''):'<tr><td colspan="4" class="muted" style="text-align:center;padding:16px">No employee matches this filter.</td></tr>'}</tbody></table></div>`}
function odaListUpdate(){const el=$('#odaList');if(el)el.innerHTML=odaListBody()}
function odaOpenApply(codes){const rows=codes.map(id=>{const e=emp(id);const ex=e?odaExistingFor(id):null;return {id,name:e?e.name:id,ex}});
 const needsCount=codes.length>10,td=ymd(TODAY);
 openM(`<div class="hd"><div><h3 style="margin:0;color:var(--navy)">Grant Outdoor Access${codes.length>1?' ('+codes.length+')':''}</h3><div class="muted" style="font-size:12px">${codes.length} employee${codes.length>1?'s':''} selected</div></div></div>
 <div class="note mb" style="max-height:140px;overflow:auto">${rows.slice(0,15).map(r=>`${r.name}${r.ex?' — has '+odaStatus(r.ex).toLowerCase()+' access '+fd(r.ex.from)+' – '+fd(r.ex.to):''}`).join('<br>')}${rows.length>15?`<br><span class="muted">+${rows.length-15} more</span>`:''}</div>
 <div class="form"><div><label>From date *</label><input type="date" class="inp" id="odaFrom" value="${td}" min="${td}"></div><div><label>To date *</label><input type="date" class="inp" id="odaTo" value="${ymd(addD(TODAY,1))}" min="${td}"></div>
 <div class="full"><label>Duty type *</label><select class="inp" id="odaDuty">${DUTY.map(d=>`<option>${d}</option>`).join('')}</select></div>
 <div class="full"><label>Place *</label><input class="inp" id="odaPlace" placeholder="Place of official work"></div>
 <div class="full"><label>Reference *</label><input class="inp" id="odaRef" placeholder="e.g. Phone call from employee, 03 Dec 10:15"></div></div>
 ${needsCount?`<div class="mt"><label class="muted" style="font-size:12px">Type <b>${codes.length}</b> to confirm granting access to this many employees</label><input type="text" class="inp" id="odaCountConfirm" placeholder="${codes.length}"></div>`:''}
 <div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick='odaConfirmApply(${JSON.stringify(codes)})'>🧭 Grant access</button></div>`)}
function odaConfirmApply(codes){const f=$('#odaFrom').value,t=$('#odaTo').value,duty=$('#odaDuty').value,pl=$('#odaPlace').value.trim(),rf=$('#odaRef').value.trim();
 if(!f||!t||t<f){toast('Check the dates');return}
 if(f<ymd(TODAY)){toast('From date cannot be in the past');return}
 if(!pl||!rf){toast('Place and reference are mandatory');return}
 if(codes.length>10){const c=$('#odaCountConfirm');if(!c||c.value.trim()!==String(codes.length)){toast('Type '+codes.length+' to confirm');return}}
 const targets=codes.filter(id=>!ODA.find(a=>a.emp===id&&!a.revoked&&a.from<=t&&a.to>=f));
 const skipped=codes.length-targets.length;
 if(!targets.length){toast('All selected employees already have an overlapping grant');closeM();return}
 targets.forEach(id=>{ODA.push({id:Date.now()+Math.random(),emp:id,from:f,to:t,duty,place:pl,ref:rf,by:uname(),on:ymd(TODAY),revoked:null})});saveOda();
 log(`Outdoor Duty Access granted to ${targets.length} employee(s) · ${fd(f)}${t!==f?' – '+fd(t):''} · ${duty} – ${pl}${skipped?' ('+skipped+' skipped - overlap)':''}`);
 toast(`Access granted to ${targets.length} employee(s)${skipped?', '+skipped+' skipped (overlap)':''} · auto-closes after ${fd(t)}`);
 codes.forEach(id=>delete S.oda.sel[id]);
 closeM();render()}
function odrApprove(id,edited){const r=ODR.find(x=>String(x.id)===String(id));let f=r.from,t=r.to;const td=ymd(TODAY);
 if(edited){f=$('#ef'+id).value;t=$('#et'+id).value;if(!f||!t||t<f){toast('Check the approved dates');return}const rm=$('#er'+id).value.trim();if(rm)r.remark=rm}
 if(f<td)f=td;if(t<f){toast('Requested dates are already over — use Edit or Reject');return}
 if(ODA.find(a=>a.emp===r.emp&&!a.revoked&&a.from<=t&&a.to>=f)){toast('Overlaps an existing access for this employee');return}
 const a={id:Date.now(),emp:r.emp,from:f,to:t,duty:r.duty,place:r.place,ref:'App request ODR-'+r.id+' · '+r.reqOn,by:uname(),on:td,revoked:null,odrId:r.id};ODA.push(a);saveOda();
 Object.assign(r,{status:'Approved',apFrom:f,apTo:t,by:uname(),on:td,odaId:a.id});saveOdr();S.odrEdit=null;
 log(`Outdoor duty request ODR-${r.id} of ${emp(r.emp).name} approved · ${fd(f)} – ${fd(t)}${f!==r.from||t!==r.to?' (requested '+fd(r.from)+' – '+fd(r.to)+')':''}`);
 toast(`Approved · access ${fd(f)}${t!==f?' – '+fd(t):''} · auto-closes after ${fd(t)}`);render()}
function odrReject(id){const r=ODR.find(x=>String(x.id)===String(id));const rm=($('#rj'+id)||{}).value;Object.assign(r,{status:'Rejected',by:uname(),on:ymd(TODAY),remark:rm&&rm.trim()?rm.trim():r.remark});saveOdr();log(`Outdoor duty request ODR-${r.id} of ${emp(r.emp).name} rejected`);toast('Request rejected');render()}
function odrNotify(id){const r=ODR.find(x=>String(x.id)===String(id)),e=emp(r.emp);const ok=r.status==='Approved';
 const msg=ok?`Dear ${e.name.split(' ')[0]},\nYour Outdoor Duty Access request (ODR-${r.id}) is *approved* for ${fdy(r.apFrom)}${r.apTo!==r.apFrom?' – '+fdy(r.apTo):''}.${r.apFrom!==r.from||r.apTo!==r.to?'\n(Requested: '+fd(r.from)+' – '+fd(r.to)+')':''}\nYou can punch IN/OUT with live photo from ${r.place} on these dates. Access closes automatically after ${fd(r.apTo)}.${r.remark?'\nRemark: '+r.remark:''}\n\n– HR, Alcove`:`Dear ${e.name.split(' ')[0]},\nYour Outdoor Duty Access request (ODR-${r.id}) for ${fd(r.from)} – ${fd(r.to)} is *not approved*.${r.remark?'\nRemark: '+r.remark:''}\nPlease punch from your registered office location.\n\n– HR, Alcove`;
 window.open('https://wa.me/'+phoneOf(e)+'?text='+encodeURIComponent(msg),'_blank');log(`WhatsApp update sent to ${e.name} for ODR-${r.id}`);toast('WhatsApp opened for '+e.name.split(' ')[0])}
function odaRevoke(id){const a=ODA.find(x=>String(x.id)===String(id));a.revoked=fd(TODAY)+' by '+uname();saveOda();log(`Outdoor Duty Access revoked for ${emp(a.emp).name} (${fd(a.from)} – ${fd(a.to)})`);toast('Access revoked');render()}
V.sites=()=>`<div class="note mb">Normal IN / OUT is accepted only inside these circles. Everyone else sees "You are not in office registered location".</div><div class="card"><div class="hd"><div><h3>Registered office locations (geo-fence master)</h3><div class="sub">Normal IN / OUT is accepted only inside one of these circles. HR sets each office's radius in metres or km; stand at the office and tap 📍 to capture the exact pin.</div></div><button class="btn sm t" onclick="addSite()">+ Add location</button></div>
 <div class="tw"><table><thead><tr><th>Office / site</th><th>Latitude</th><th>Longitude</th><th>Geo-fence radius</th><th></th></tr></thead><tbody>${SITES.map((x,i)=>`<tr><td><input class="inp" value="${x.n}" onchange="setSite(${i},'n',this.value)"></td><td><input class="inp" type="number" step="0.000001" value="${x.lat}" onchange="setSite(${i},'lat',this.value)" style="width:130px"></td><td><input class="inp" type="number" step="0.000001" value="${x.lng}" onchange="setSite(${i},'lng',this.value)" style="width:130px"></td><td><div class="row" style="flex-wrap:nowrap;gap:4px"><input class="inp" type="number" step="any" min="0.01" value="${x.ru==='km'?x.r/1000:x.r}" onchange="setRad(${i},this.value)" style="width:86px"><select class="inp" style="width:66px" onchange="setUnit(${i},this.value)"><option value="m" ${x.ru!=='km'?'selected':''}>m</option><option value="km" ${x.ru==='km'?'selected':''}>km</option></select></div></td><td class="row" style="flex-wrap:nowrap"><button class="btn sm" onclick="pinHere(${i})">📍 Use my location</button><a class="btn sm" href="https://maps.google.com/?q=${x.lat},${x.lng}" target="_blank" rel="noopener">Map</a>${SITES.length>1?`<button class="btn sm no" onclick="delSite(${i})">✕</button>`:''}</td></tr>`).join('')}</tbody></table></div><div class="muted" style="font-size:11.5px;margin-top:6px">Sample pins are approximate — capture the real pin at each office before go-live.</div></div></div>
 `;
V.hrdash=()=>{const td=ymd(TODAY),ck=cycleOf(td);const rows=EMPS.map(e=>({e,d:getDays(e.id,ck).find(x=>x.date===td)}));const c=f=>rows.filter(f).length;
 const inN=c(r=>['IN','P','WFH','HD'].includes(r.d.status)),late=c(r=>r.d.late&&!r.d.gs),lv=c(r=>['L','LWP'].includes(r.d.status)),wf=c(r=>r.d.status==='WFH'||!!wfhOn(r.e.id,td)),np=c(r=>['F','A','MP'].includes(r.d.status)&&!leaveOn(r.e.id,td)),od=ODA.filter(a=>odaStatus(a)==='Active').length;
 const pl=LEAVES.filter(l=>l.type!=='WFH'&&isPend(l.status)).length,pw=LEAVES.filter(l=>l.type==='WFH'&&isPend(l.status)).length,po=ODR.filter(r=>r.status==='Pending').length;
 const tile=(l,v,cls,go_)=>`<div class="card kpi ${cls}" ${go_&&canSee(go_)?`style="cursor:pointer" onclick="go('${go_}')"`:''}><div class="l">${l}</div><div class="v">${v}</div></div>`;
 return `<div class="grid g6 mb">${tile('Employees',EMPS.length,'')}${tile('In / present',inN,'acc')}${tile('Late today',late,'red')}${tile('On leave',lv,'blue')}${tile('WFH',wf,'acc')}${tile('Not punched',np,'red')}</div>
 <div class="grid g4 mb">${tile('Leave pending',pl,'gold','hrleave')}${tile('WFH pending',pw,'gold','hrwfh')}${tile('Outdoor requests',po,'gold','access')}${tile('Outdoor access active',od,'acc','access')}</div>
 <div class="card mb"><h3>Department-wise today · ${fdy(TODAY)}</h3><div class="sub">Live from face punches · HOD = Level-1 approver</div><div class="tw"><table><thead><tr><th>Department</th><th>HOD</th><th class="n">Headcount</th><th class="n">In</th><th class="n">Late</th><th class="n">Leave</th><th class="n">WFH</th><th class="n">Not punched</th></tr></thead><tbody>${[...new Set(EMPS.map(e=>e.dept))].map(dn=>{const rr=rows.filter(r=>r.e.dept===dn);const d=DEPTS.find(x=>x.name===dn);const k=f=>rr.filter(f).length;return `<tr><td><b>${dn}</b></td><td>${d&&d.hod?emp(d.hod).name+(d.mgr?'':' <span class="c grey">no access</span>'):'<span class="muted">—</span>'}</td><td class="n">${rr.length}</td><td class="n">${k(r=>['IN','P','WFH','HD'].includes(r.d.status))}</td><td class="n">${k(r=>r.d.late)}</td><td class="n">${k(r=>['L','LWP'].includes(r.d.status))}</td><td class="n">${k(r=>r.d.status==='WFH')}</td><td class="n">${k(r=>['F','A','MP'].includes(r.d.status)&&!leaveOn(r.e.id,td))}</td></tr>`}).join('')}</tbody></table></div></div>
 <div class="card"><h3>Who's in today</h3><div class="tw mt"><table><thead><tr><th>Employee</th><th>Dept</th><th>Shift</th><th>In</th><th>Status</th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${r.e.name}</b></td><td class="muted">${r.e.dept}</td><td>${r.d.shift}</td><td>${m2t(r.d.inM)}</td><td>${r.d.status==='F'?'<span class="c grey">Not punched yet</span>':stChip(r.d.status)}${r.d.late?' <span class="c bad">'+(r.d.lateMark?'Late mark':'Late → HD')+'</span>':r.d.grace?' <span class="c warn">Grace</span>':''}</td></tr>`).join('')}</tbody></table></div></div>`};
// Department HODs (read-only console redesign, 2026-12, direct instruction
// - see HODDEPTS's own declaration above for the full root-cause writeup).
// hodDeptFiltered/hodDeptRow/hodDeptListBody/hodDeptListUpdate follow the
// exact same shared-search + targeted-DOM-update convention as
// faceFiltered/faceRowHtml/faceListBody/faceListUpdate above, so the search
// box never loses focus or lags mid-type.
function hodDeptFiltered(){const q=(S.hodDeptQ||'').toLowerCase();if(!q)return HODDEPTS;return HODDEPTS.filter(d=>d.name.toLowerCase().includes(q)||d.hods.some(h=>h.name.toLowerCase().includes(q)))}
function hodDeptRow(d){const hodBadges=d.hods.length?d.hods.map(h=>`<span class="c ok" style="margin:2px 4px 2px 0">${h.name} · ${h.teamSize}</span>`).join(''):'<span class="muted">No real HOD yet</span>';
 const blankBadge=d.blankCount?`<a class="c warn" style="margin:2px 4px 2px 0;cursor:pointer" onclick="go('hodOverride')">No HOD: ${d.blankCount} employee${d.blankCount>1?'s':''}</a>`:'';
 const issueBadge=d.notFoundCount?`<a class="c bad" style="margin:2px 4px 2px 0;cursor:pointer" onclick="go('hodOverride')">${d.notFoundCount} HOD data issue${d.notFoundCount>1?'s':''}</a>`:'';
 const inactiveBadge=d.inactiveCount?`<a class="c bad" style="margin:2px 4px 2px 0;cursor:pointer" onclick="go('hodOverride')">HOD inactive — update in Employee Data (${d.inactiveCount} employee${d.inactiveCount>1?'s':''} affected)</a>`:'';
 return {name:d.name,headcount:d.headcount,badges:hodBadges+blankBadge+issueBadge+inactiveBadge};}
function hodDeptListBody(){const rows=hodDeptFiltered().map(hodDeptRow);
 return isM()?`<div class="hodl">${rows.map(r=>`<div class="hodr"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b>${r.name}</b><span class="muted" style="font-size:11.5px">${r.headcount} active</span></div><div style="font-size:12.5px;margin-top:4px">${r.badges}</div></div>`).join('')||'<div class="muted">No department matches your search</div>'}</div>`
 :`<div class="tw"><table><thead><tr><th>Department</th><th class="n">Active</th><th>Real HOD(s)</th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${r.name}</b></td><td class="n">${r.headcount}</td><td>${r.badges}</td></tr>`).join('')||'<tr><td colspan="3" class="muted">No department matches your search</td></tr>'}</tbody></table></div>`}
function hodDeptListUpdate(){const el=$('#hodDeptList');if(el)el.innerHTML=hodDeptListBody()}
V.hods=()=>{return `<div class="note mb">HODs come from Employee Data and automatically get Manager access in AttendX. For HODs themselves and employees without a HOD, set the approver in Reporting Head Override.</div>
 <div class="card"><div class="hd"><div><h3>Department-wise HODs</h3><div class="sub">${HODDEPTS.length} active department(s) · live from Employee Data</div></div><button class="btn sm" onclick="refreshHodDepts().then(hodDeptListUpdate)">Refresh now</button></div>
 <div class="row mb" style="flex-wrap:nowrap;gap:10px">${empSearchBar('hodDeptQ',S.hodDeptQ,'Search department or HOD name','S.hodDeptQ=this.value;hodDeptListUpdate()')}</div>
 <div id="hodDeptList">${hodDeptListBody()}</div></div>`};
function saFiltered(){const vd=vDate();return EMPS.filter(e=>empSearchMatch(e,S.shiftQ)&&(S.sa.dept==='All'||e.dept===S.sa.dept)&&(S.sa.pol==='All'||(asgOf(e.id,vd).grp||'')===S.sa.pol))}
function saSelCount(){return Object.keys(S.sa.sel).length}
function saSelectedCodes(){return Object.keys(S.sa.sel)}
function saToggleSel(id){if(S.sa.sel[id])delete S.sa.sel[id];else S.sa.sel[id]=1;render()}
function saSelectAllVisible(on){const rows=saFiltered();if(on)rows.forEach(e=>S.sa.sel[e.id]=1);else rows.forEach(e=>delete S.sa.sel[e.id]);render()}
function saClearFilter(){S.shiftQ='';S.sa.dept='All';S.sa.pol='All';render()}
function shiftEmpRowHtml(e,vd,GRP){const a=asgOf(e.id,vd),t=shiftOf(vd,e.id);
 return isM()?`<div class="hodr"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><label class="row" style="flex-wrap:nowrap;gap:6px;min-width:0"><input type="checkbox" ${S.sa.sel[e.id]?'checked':''} onchange="saToggleSel('${e.id}')"><b>${e.name}</b></label><span class="muted" style="font-size:11.5px">${S.rvView==='next'&&hasNext()?fd(nextFrom()):'Today'}: ${shiftTxt(t)}</span></div><div class="muted" style="font-size:12px">${a.grp&&GRP[a.grp]?GRP[a.grp].name:'Unassigned'}${a.sh?' · override '+a.sh:''}</div><div class="row mt"><button class="btn sm" onclick="saOpenApply(['${e.id}'])">Change</button></div></div>`
 :`<tr><td><input type="checkbox" ${S.sa.sel[e.id]?'checked':''} onchange="saToggleSel('${e.id}')"></td><td style="position:sticky;left:0;background:var(--surface,#fff)"><b>${e.name}</b><div class="muted" style="font-size:11px">${e.dept} · ${e.site}</div></td><td>${a.grp&&GRP[a.grp]?GRP[a.grp].name:'<span class="muted">Unassigned</span>'}</td><td>${a.sh?a.sh:'<span class="muted">As per roster</span>'}</td><td>${shiftTxt(t)}</td><td><button class="btn sm" onclick="saOpenApply(['${e.id}'])">Change</button></td></tr>`}
function shiftEmpListBody(){const GRP=VV().GRP,vd=vDate();const rows=saFiltered();const allSel=rows.length>0&&rows.every(e=>S.sa.sel[e.id]);
 return isM()?`<div class="hodl">${rows.length?rows.map(e=>shiftEmpRowHtml(e,vd,GRP)).join(''):'<div class="note" style="text-align:center;padding:16px">No employee matches this filter.</div>'}</div>`
 :`<div class="tw"><table><thead><tr><th><input type="checkbox" ${allSel?'checked':''} onchange="saSelectAllVisible(this.checked)"></th><th style="position:sticky;left:0;background:var(--surface,#fff)">Employee</th><th>Policy</th><th>Shift override</th><th>${S.rvView==='next'&&hasNext()?'On '+fd(nextFrom()):'Today'}</th><th></th></tr></thead><tbody>${rows.length?rows.map(e=>shiftEmpRowHtml(e,vd,GRP)).join(''):'<tr><td colspan="6" class="muted" style="text-align:center;padding:16px">No employee matches this filter.</td></tr>'}</tbody></table></div>`}
function shiftEmpListUpdate(){const el=$('#shiftEmpList');if(el)el.innerHTML=shiftEmpListBody()}
V.shifts=()=>{const SH=VV().SH,GRP=VV().GRP,vd=vDate();const depts=[...new Set(EMPS.map(e=>e.dept))];const Vv=rv();const cs=cycleStart(TODAY),ce=cycleEnd(TODAY);
 const codes=Object.keys(SH),work=codes.filter(c=>!SH[c].off);const DN=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
 const usedIn=c=>{const p=Object.keys(GRP).filter(g=>GRP[g].days.includes(c));const o=EMPS.filter(e=>asgOf(e.id,vd).sh===c).length;return p.join(', ')+(o?(p.length?' · ':'')+o+' override':'')||'<span class="muted">Not used</span>'};
 const cnt=g=>EMPS.filter(e=>asgOf(e.id,vd).grp===g).length;
 const timing=x=>x.off?'<span class="muted">Weekly off</span>':`${x.s}–${x.e}${isOvernight(x)?' <span class="c grey">+1</span>':''}${x.maxIn?'<div class="muted" style="font-size:11px">Flexi IN till '+x.maxIn+'</div>':''}`;
 const coV=v=>v==='month'?'Month-end':v==='cycle'?'Pay-cycle end':v+' days';
 const pol=g=>{const G=GRP[g];return `<div class="hodr"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div style="min-width:0"><b>${G.name}</b> <span class="muted" style="font-size:11.5px">· ${g} · ${cnt(g)} employee(s)</span></div><button class="btn sm" onclick="grpForm('${g}')">Edit</button></div>
  <div class="roster">${G.days.map((c,ix)=>`<div class="${SH[c]&&SH[c].off?'off':''}"><span>${DN[ix]}</span><b>${c}</b></div>`).join('')}</div>
  <div class="muted" style="font-size:11.5px;line-height:1.6">Single punch = ${(G.pxLop??1)==0.5?'Half Day':'Absent'} · ${G.latePer?'Every '+G.latePer+' late marks = 1 day Absent':'No late-mark deduction'} · Multiple punches · first IN & last OUT counted · ${G.otCO?'OT → Comp-off ('+G.otHalf+'h = 0.5 · '+G.otFull+'h = 1)':'No OT Comp-off'} · Off-day work → Comp-off (${G.offHalf}h = 0.5 · ${G.offFull}h = 1) · Comp-off valid till ${coV(G.coValid)}${G.coAutoAdj?' · auto-adjusted against absent days':''}</div></div>`};
 return `<div class="note mb">Everything here drives the attendance engine — create or change any shift or policy and the employee app, HOD view, attendance card and payroll recalculate on the same rules. No code change is needed. When you save, choose <b>This pay cycle</b> (from ${fdy(curFrom())}) or <b>Next pay cycle</b> (from ${fdy(nextFrom())}). Closed cycles never change.</div>
 ${hasNext()?`<div class="row mb" style="justify-content:space-between"><div class="seg"><button class="${S.rvView!=='next'?'on':''}" onclick="S.rvView='now';render()">In force now · from ${fd(curFrom())}</button><button class="${S.rvView==='next'?'on':''}" onclick="S.rvView='next';render()">Scheduled · from ${fd(nextFrom())}</button></div><span class="c warn">Changes scheduled for next cycle</span></div>`:''}
 <div class="card mb" id="shCard"><div class="hd"><div><h3>Shifts</h3><div class="sub">${work.length} working shift(s) · ${codes.length-work.length} weekly-off shift(s)</div></div><button class="btn p" onclick="shiftForm()">+ New shift</button></div>
 ${isM()?`<div class="hodl">${codes.map(c=>{const x=SH[c];return `<div class="hodr"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div style="min-width:0"><b>${c}</b> · ${x.name}</div><button class="btn sm" onclick="shiftForm('${c}')">Edit</button></div>${x.off?'<div class="muted" style="font-size:12px">Weekly off — no present marking · work earns Comp-off</div>':`<div class="kv" style="margin:0"><span>Timing</span><b>${x.s}–${x.e}${isOvernight(x)?' (+1 day)':''}${x.maxIn?' · flexi IN till '+x.maxIn:''}</b><span>Full / Half</span><b>${x.req}h / ${x.half}h</b><span>Late rule</span><b style="font-weight:500">${lateRuleTxt(x)}</b><span>Used in</span><b style="font-weight:500">${usedIn(c)}</b></div>`}</div>`}).join('')}</div>`
 :`<div class="tw"><table><thead><tr><th>Code</th><th>Shift</th><th>Timing</th><th>Full / Half day</th><th>Late rule</th><th>Used in</th><th></th></tr></thead><tbody>${codes.map(c=>{const x=SH[c];return `<tr><td><b>${c}</b></td><td>${x.name}</td><td>${timing(x)}</td><td>${x.off?'—':x.req+'h / '+x.half+'h'}</td><td style="white-space:normal;max-width:260px">${lateRuleTxt(x)}</td><td style="white-space:normal">${usedIn(c)}</td><td><button class="btn sm" onclick="shiftForm('${c}')">Edit</button></td></tr>`}).join('')}</tbody></table></div>`}</div>
 <div class="card mb" id="polCard"><div class="hd"><div><h3>Shift policies</h3><div class="sub">Weekly roster + late-mark, OT and Comp-off rules · employees are assigned to a policy</div></div><button class="btn p" onclick="grpForm()">+ New policy</button></div><div class="hodl">${Object.keys(GRP).map(pol).join('')}</div></div>
 <div class="card mb"><h3>How a day's status is decided</h3><div class="sub">Same logic for employee, HOD and payroll · tap a button to change the rule</div>${statusBlock()}</div>
 <div class="card"><h3>Employee-wise shift</h3><div class="sub">Select employees (checkbox or row "Change") and apply a policy/shift override + effective date · override replaces the roster's working-day shift (e.g. night shift) · today's shift shown</div>
 <div class="row mb" style="flex-wrap:wrap;gap:6px">
  ${empSearchBar('shiftQ',S.shiftQ,'Search code or name','S.shiftQ=this.value;shiftEmpListUpdate()')}
  <select class="inp" style="width:auto" onchange="S.sa.dept=this.value;render()"><option ${S.sa.dept==='All'?'selected':''}>All</option>${depts.map(d=>`<option ${S.sa.dept===d?'selected':''}>${d}</option>`).join('')}</select>
  <select class="inp" style="width:auto" onchange="S.sa.pol=this.value;render()"><option value="All">All policies</option>${Object.keys(GRP).map(g=>`<option value="${g}" ${S.sa.pol===g?'selected':''}>${GRP[g].name}</option>`).join('')}</select>
  <button class="btn sm" onclick="saClearFilter()">Clear</button><div style="flex:1"></div>
  <button class="btn sm p" ${saSelCount()?'':'disabled'} onclick="saOpenApply(saSelectedCodes())">Change selected (${saSelCount()})</button>
 </div>
 <div id="shiftEmpList">${shiftEmpListBody()}</div></div>
 <div class="card mt"><h3>Rule versions</h3><div class="sub">Every cycle that had a rule change keeps its own copy</div><div class="tw"><table><thead><tr><th>Effective from</th><th>Last change</th><th>Shifts</th><th>Policies</th></tr></thead><tbody>${RV.slice().reverse().map((v,ix)=>`<tr><td><b>${v.from==='2000-01-01'?'Original rules':fdy(v.from)}</b>${v===rv()?' <span class="c ok">In force</span>':v.from>ymd(TODAY)?' <span class="c warn">Scheduled</span>':''}</td><td class="muted">${v.by} · ${fd(v.on)}</td><td>${Object.keys(v.SH).length}</td><td>${Object.keys(v.GRP).length}</td></tr>`).join('')}</tbody></table></div></div>`};
function effTxt(from){return 'applies from '+fdy(from||viewFrom())}
function effSel(id){const vf=viewFrom();return `<div class="rulel mt"><div><span>Effective from *</span><select class="inp" id="${id}" style="width:200px">${S.rvView==='next'&&hasNext()?'':`<option value="${curFrom()}">This pay cycle · ${fd(curFrom())}</option>`}<option value="${nextFrom()}" ${vf===nextFrom()?'selected':''}>Next pay cycle · ${fd(nextFrom())}</option></select></div></div><div class="muted" style="font-size:11px;margin-top:4px">This pay cycle = days already passed in this cycle are recalculated too. Next pay cycle = current cycle stays as it is.</div>`}
function shiftForm(code){const SH=VV().SH;const x=code?SH[code]:{name:'',s:'09:00',e:'18:00',req:8.5,half:4.5,maxIn:'',graceMin:0,graceDays:0,lateAct:'HD'};const off=!!x.off;
 const opt=(v,l,cur)=>`<option value="${v}" ${String(cur)===String(v)?'selected':''}>${l}</option>`;
 openM(`<div class="hd"><h3 style="margin:0;color:var(--navy)">${code?'Edit shift '+code:'New shift'}</h3></div>
 <div class="form"><div><label>Shift code *</label><input class="inp" id="f_code" value="${code||''}" ${code?'disabled':''} placeholder="e.g. HO4" maxlength="10" style="text-transform:uppercase"></div>
 <div><label>Type *</label><select class="inp" id="f_type" onchange="document.getElementById('f_wk').style.display=this.value==='off'?'none':''">${opt('work','Working shift',off?'off':'work')}${opt('off','Weekly off / Comp-off shift',off?'off':'work')}</select></div>
 <div class="full"><label>Shift name *</label><input class="inp" id="f_name" value="${(x.name||'').replace(/"/g,'&quot;')}" placeholder="e.g. Evening Shift"></div></div>
 <div id="f_wk" style="${off?'display:none':''}"><div class="form mt"><div><label>Start time *</label><input class="inp" type="time" id="f_s" value="${x.s||'09:00'}"></div><div><label>End time * <span class="muted" style="font-weight:500">(earlier = next day)</span></label><input class="inp" type="time" id="f_e" value="${x.e||'18:00'}"></div>
 <div><label>Full day ≥ (hours) *</label><input class="inp" type="number" step="0.25" id="f_req" value="${x.req||8.5}"></div><div><label>Half day ≥ (hours) *</label><input class="inp" type="number" step="0.25" id="f_half" value="${x.half||4.5}"></div>
 <div class="full"><label>Late rule *</label><select class="inp" id="f_late" onchange="document.getElementById('f_lpbox').style.display=this.value==='MARK'?'':'none'">${opt('HD','Late IN → Half Day',x.lateAct)}${opt('MARK','Late IN → Late mark',x.lateAct)}${opt('NONE','No late rule',x.lateAct)}</select></div>
 <div class="full" id="f_lpbox" style="${x.lateAct==='MARK'?'':'display:none'}">${(()=>{const G=VV().GRP;const ps=code?Object.keys(G).filter(g=>G[g].days.includes(code)):[];
  return ps.length?`<label>Late-mark deduction <span class="muted" style="font-weight:500">(policies using ${code})</span></label><div class="rulel">${ps.map(g=>`<div><span>${G[g].name}: late marks for 1 day Absent <span class="muted" style="font-weight:500">(0 = no deduction)</span></span><input class="inp" type="number" min="0" id="f_lp_${g}" value="${G[g].latePer||0}"></div>`).join('')}</div>`
  :`<div class="note">Late marks are counted per shift policy. After saving, add this shift to a policy's weekly roster and set "Late marks for 1 day Absent" there (Shift policies → Edit).</div>`})()}</div>
 <div><label>Flexi: last on-time IN <span class="muted" style="font-weight:500">(blank = start time)</span></label><input class="inp" type="time" id="f_max" value="${x.maxIn||''}"></div><div><label>Grace (minutes)</label><input class="inp" type="number" min="0" id="f_gm" value="${x.graceMin||0}"></div>
 <div class="full"><label>Grace occasions per pay cycle <span class="muted" style="font-weight:500">(0 = every day)</span></label><input class="inp" type="number" min="0" id="f_gd" value="${x.graceDays||0}"></div></div>
 <div class="note mt">Hours are counted from shift start. Full day needs OUT ≥ IN + full-day hours. Grace occasions are counted across the whole pay cycle.</div></div>
 ${effSel('f_eff')}<div class="row mt" style="justify-content:space-between">${code?`<button class="btn no" onclick="delShift('${code}')">Delete</button>`:'<span></span>'}<div class="row"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick="saveShift(${code?`'${code}'`:'null'})">Save</button></div></div>`)}
function saveShift(orig){const SH=VV().SH,GRP=VV().GRP;const v=id=>(document.getElementById(id)||{}).value;const code=(orig||v('f_code')||'').trim().toUpperCase(),name=v('f_name').trim(),off=v('f_type')==='off';
 if(!/^[A-Z0-9_-]{1,10}$/.test(code)){toast('Shift code: 1–10 letters / numbers');return}if(!orig&&SH[code]){toast('Shift code '+code+' already exists');return}if(!name){toast('Shift name is required');return}
 let x;if(off)x={name,off:true};else{const s1=v('f_s'),e1=v('f_e'),req=+v('f_req'),half=+v('f_half'),mx=v('f_max')||'',gm=+v('f_gm')||0,gd=Math.round(+v('f_gd')||0),la=v('f_late');
  if(!s1||!e1||s1===e1){toast('Enter a valid start and end time');return}if(!(req>0&&req<=24)){toast('Full-day hours must be between 0 and 24');return}if(!(half>0&&half<req)){toast('Half-day hours must be more than 0 and less than full-day hours');return}
  if(mx&&t2m(mx)<t2m(s1)){toast('Last on-time IN cannot be before the start time');return}if(gm<0||gm>120||gd<0){toast('Grace must be 0–120 minutes');return}
  x={name,s:s1,e:e1,req,half,maxIn:mx,graceMin:gm,graceDays:gd,lateAct:la}}
 const ef=v('f_eff');if(orig&&off&&!SH[orig].off&&RV.filter(z=>z.from>=ef).some(z=>Object.values(z.ASG).some(a=>a.sh===orig))){toast(orig+' is an employee override — remove the override first');return}
 const old=orig?JSON.stringify(SH[orig]):'';applyObj(ef,'SH',code,x);if(x.lateAct==='MARK')Object.keys(GRP).forEach(g=>{const el=document.getElementById('f_lp_'+g);if(!el)return;const n=Math.max(0,Math.round(+el.value||0));if(n!==(GRP[g].latePer||0)){applyObj(ef,'GRP',g,{...rv(ef).GRP[g],latePer:n});log(`Policy ${g}: late marks for 1 day Absent → ${n||'none'} — ${effTxt(ef)}`)}});log(`${orig?'Shift '+code+' updated':'Shift '+code+' created'} (${name}${off?' · weekly off':' · '+x.s+'–'+x.e+' · full '+x.req+'h · half '+x.half+'h · '+lateRuleTxt(x)})${orig?' · was '+old:''} — ${effTxt(ef)}`);closeM();toast(`Shift ${code} saved — ${effTxt(ef)}`);render()}
function delShift(c){const ef=($('#f_eff')||{}).value||viewFrom();const GRP=rv(ef).GRP;const pol=Object.keys(GRP).filter(g=>GRP[g].days.includes(c));const ov=EMPS.filter(e=>asgOf(e.id,ef).sh===c);if(pol.length||ov.length){toast(`${c} is in use (${pol.join(', ')}${ov.length?(pol.length?' · ':'')+ov.length+' employee override':''}) — change those first`);return}
 applyRV(ef,z=>{delete z.SH[c];Object.keys(z.ASG).forEach(k=>{if(z.ASG[k].sh===c)delete z.ASG[k].sh})});log(`Shift ${c} deleted — ${effTxt(ef)}`);closeM();toast('Shift '+c+' deleted');render()}
function grpForm(g){const SH=VV().SH,GRP=VV().GRP;const G=g?GRP[g]:{name:'',days:['WO','HO1','HO1','HO1','HO1','HO1','HO1'],pxLop:1,latePer:0,multi:false,otCO:false,otHalf:5,otFull:10,offHalf:4.5,offFull:8.5,coValid:'month',coAutoAdj:false};const DN=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 const codes=Object.keys(SH);const cm=G.coValid==='month'||G.coValid==='cycle'?G.coValid:'days';const ck=(id,on,l)=>`<label class="row" style="flex-wrap:nowrap;gap:8px;cursor:pointer;font-size:.8rem;font-weight:600"><input type="checkbox" id="${id}" ${on?'checked':''} style="width:16px;height:16px"> ${l}</label>`;
 openM(`<div class="hd"><h3 style="margin:0;color:var(--navy)">${g?'Edit policy · '+G.name:'New shift policy'}</h3></div>
 <div class="form"><div><label>Policy code *</label><input class="inp" id="g_code" value="${g||''}" ${g?'disabled':''} placeholder="e.g. WAREHOUSE" maxlength="12" style="text-transform:uppercase"></div><div><label>Policy name *</label><input class="inp" id="g_name" value="${(G.name||'').replace(/"/g,'&quot;')}" placeholder="e.g. Warehouse"></div></div>
 <h4 style="margin:14px 0 6px;color:var(--navy)">Weekly roster</h4><div class="rulel">${DN.map((d,ix)=>`<div><span>${d}</span><select class="inp" id="g_d${ix}" style="width:150px">${codes.map(c=>`<option value="${c}" ${G.days[ix]===c?'selected':''}>${c} · ${SH[c].off?'Weekly off':SH[c].s+'–'+SH[c].e}</option>`).join('')}</select></div>`).join('')}</div>
 <h4 style="margin:14px 0 6px;color:var(--navy)">Rules</h4><div class="rulel">
 <div><span>Single punch (only IN, no OUT) counts as</span><select class="inp" id="g_px" style="width:150px"><option value="1" ${(G.pxLop??1)==1?'selected':''}>Absent · 1 LOP</option><option value="0.5" ${G.pxLop==0.5?'selected':''}>Half Day · 0.5 LOP</option></select></div>
 <div><span>Late marks for 1 day Absent <span class="muted" style="font-weight:500">(0 = none)</span></span><input class="inp" type="number" min="0" id="g_lp" value="${G.latePer||0}"></div>
 <div class="muted" style="font-size:12px">Multiple IN/OUT punches are always allowed — attendance uses the first IN and the last OUT of the day.</div>
 <div>${ck('g_ot',G.otCO,'OT after shift end earns Comp-off')}</div>
 <div><span>OT for 0.5 Comp-off ≥ (h)</span><input class="inp" type="number" step="0.5" id="g_oh" value="${G.otHalf}"></div><div><span>OT for 1 Comp-off ≥ (h)</span><input class="inp" type="number" step="0.5" id="g_of" value="${G.otFull}"></div>
 <div><span>Off-day / holiday work for 0.5 Comp-off ≥ (h)</span><input class="inp" type="number" step="0.5" id="g_wh" value="${G.offHalf}"></div><div><span>Off-day / holiday work for 1 Comp-off ≥ (h)</span><input class="inp" type="number" step="0.5" id="g_wf" value="${G.offFull}"></div>
 <div><span>Comp-off valid till</span><select class="inp" id="g_cm" style="width:150px" onchange="document.getElementById('g_cdr').style.display=this.value==='days'?'':'none'"><option value="month" ${cm==='month'?'selected':''}>Month-end</option><option value="cycle" ${cm==='cycle'?'selected':''}>Pay-cycle end</option><option value="days" ${cm==='days'?'selected':''}>No. of days</option></select></div>
 <div id="g_cdr" style="${cm==='days'?'':'display:none'}"><span>Comp-off valid (days from credit)</span><input class="inp" type="number" min="1" id="g_cd" value="${cm==='days'?G.coValid:30}"></div>
 <div>${ck('g_adj',G.coAutoAdj,'Auto-adjust approved Comp-off against absent days in payroll')}</div></div>
 ${effSel('g_eff')}<div class="row mt" style="justify-content:space-between">${g?`<button class="btn no" onclick="delGrp('${g}')">Delete</button>`:'<span></span>'}<div class="row"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick="saveGrp(${g?`'${g}'`:'null'})">Save</button></div></div>`)}
function saveGrp(orig){const SH=VV().SH,GRP=VV().GRP;const v=id=>document.getElementById(id).value,c=id=>document.getElementById(id).checked;const g=(orig||v('g_code')).trim().toUpperCase(),name=v('g_name').trim();
 if(!/^[A-Z0-9_-]{1,12}$/.test(g)){toast('Policy code: 1–12 letters / numbers');return}if(!orig&&GRP[g]){toast('Policy '+g+' already exists');return}if(!name){toast('Policy name is required');return}
 const days=[0,1,2,3,4,5,6].map(i=>v('g_d'+i));if(!days.some(d=>SH[d]&&!SH[d].off)){toast('Roster needs at least one working day');return}
 const oh=+v('g_oh'),of=+v('g_of'),wh=+v('g_wh'),wf=+v('g_wf'),lp=Math.round(+v('g_lp')||0);if(!(oh>0&&of>oh)||!(wh>0&&wf>wh)){toast('Comp-off hours: the "1 Comp-off" value must be more than the "0.5" value');return}
 const cm=v('g_cm');const cv=cm==='days'?Math.max(1,Math.round(+v('g_cd')||30)):cm;
 const ef=v('g_eff');const ng={name,days,pxLop:+v('g_px'),latePer:lp,otCO:c('g_ot'),otHalf:oh,otFull:of,offHalf:wh,offFull:wf,coValid:cv,coAutoAdj:c('g_adj')};applyObj(ef,'GRP',g,ng);
 log(`Shift policy ${g} ${orig?'updated':'created'} (${name} · roster ${days.join('/')} · late marks ${lp||'none'} · OT CO ${c('g_ot')?oh+'/'+of+'h':'off'} · off-day CO ${wh}/${wf}h · CO valid ${cv}) — ${effTxt(ef)}`);closeM();toast(`Policy ${name} saved — ${effTxt(ef)}`);render()}
function delGrp(g){const ef=($('#g_eff')||{}).value||viewFrom();const GRP=rv(ef).GRP;const n=EMPS.filter(e=>asgOf(e.id,ef).grp===g).length;if(n){toast(`${n} employee(s) are on this policy — move them first`);return}if(Object.keys(GRP).length<2){toast('At least one policy is required');return}
 const nm=GRP[g].name;applyRV(ef,z=>{delete z.GRP[g]});log(`Shift policy ${g} (${nm}) deleted — ${effTxt(ef)}`);closeM();toast('Policy deleted');render()}
function saOpenApply(codes){const GRP=VV().GRP,SH=VV().SH;const work=Object.keys(SH).filter(c=>!SH[c].off);const vd=vDate();
 const rows=codes.map(id=>{const e=emp(id);const a=asgOf(id,vd);return {id,name:e?e.name:id,grp:a.grp,sh:a.sh}});
 const needsCount=codes.length>10;
 openM(`<div class="hd"><div><h3 style="margin:0;color:var(--navy)">Change shift/policy${codes.length>1?' ('+codes.length+')':''}</h3><div class="muted" style="font-size:12px">${codes.length} employee${codes.length>1?'s':''} selected</div></div></div>
 <div class="note mb" style="max-height:140px;overflow:auto">${rows.slice(0,15).map(r=>`${r.name} — ${r.grp&&GRP[r.grp]?GRP[r.grp].name:'Unassigned'}${r.sh?' · override '+r.sh:''}`).join('<br>')}${rows.length>15?`<br><span class="muted">+${rows.length-15} more</span>`:''}</div>
 <div class="form"><div class="full"><label>Policy *</label><select class="inp" id="saPolicy"><option value="">Select policy</option>${Object.keys(GRP).map(g=>`<option value="${g}">${GRP[g].name}</option>`).join('')}</select></div>
 <div><label>Shift override</label><select class="inp" id="saShift"><option value="">As per roster</option>${work.map(c=>`<option value="${c}">${c} · ${SH[c].name}</option>`).join('')}</select></div>
 <div><label>Effective from *</label><input class="inp" type="date" id="saEf" value="${ymd(TODAY)}"></div>
 <div class="full muted" style="font-size:11px">A date before ${fdy(curFrom())} (already-passed pay cycle) is retroactive — only the Owner can save that.</div></div>
 ${needsCount?`<div class="mt"><label class="muted" style="font-size:12px">Type <b>${codes.length}</b> to confirm changing this many employees</label><input type="text" class="inp" id="saCountConfirm" placeholder="${codes.length}"></div>`:''}
 <div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick='saConfirmApply(${JSON.stringify(codes)})'>Apply</button></div>`)}
function saConfirmApply(codes){const g=$('#saPolicy').value,sh=$('#saShift').value,ef=$('#saEf').value;
 if(!g){toast('Select a policy');return}
 if(!ef){toast('Select an effective date');return}
 if(codes.length>10){const c=$('#saCountConfirm');if(!c||c.value.trim()!==String(codes.length)){toast('Type '+codes.length+' to confirm');return}}
 applyRV(ef,z=>codes.forEach(id=>{z.ASG[id]=sh?{grp:g,sh}:{grp:g}}));
 const gname=(rv(ef).GRP[g]||{}).name||g;
 log(`Policy ${gname}${sh?' · override '+sh:''} assigned to ${codes.length} employee(s) — ${effTxt(ef)}`);
 toast(`Assigned to ${codes.length} employee(s) — ${effTxt(ef)}`);
 codes.forEach(id=>delete S.sa.sel[id]);
 closeM();render()}
function laFiltered(){return EMPS.filter(e=>empSearchMatch(e,S.laQ)&&(S.la.dept==='All'||e.dept===S.la.dept))}
function laSelCount(){return Object.keys(S.la.sel).length}
function laSelectedCodes(){return Object.keys(S.la.sel)}
function laToggleSel(id){if(S.la.sel[id])delete S.la.sel[id];else S.la.sel[id]=1;render()}
function laSelectAllVisible(on){const rows=laFiltered();if(on)rows.forEach(e=>S.la.sel[e.id]=1);else rows.forEach(e=>delete S.la.sel[e.id]);render()}
function laClearFilter(){S.laQ='';S.la.dept='All';render()}
function laRowHtml(e){const b=balances(e.id).PL;
 return isM()?`<div class="hodr"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><label class="row" style="flex-wrap:nowrap;gap:6px;min-width:0"><input type="checkbox" ${S.la.sel[e.id]?'checked':''} onchange="laToggleSel('${e.id}')"><b>${e.name}</b></label><span class="muted" style="font-size:11.5px">PL avail <b>${b.avail}</b></span></div><div class="row mt"><button class="btn sm" onclick="laOpenApply(['${e.id}'])">Change</button></div></div>`
 :`<tr><td><input type="checkbox" ${S.la.sel[e.id]?'checked':''} onchange="laToggleSel('${e.id}')"></td><td style="position:sticky;left:0;background:var(--surface,#fff)"><b>${e.name}</b><div class="muted" style="font-size:11px">${e.dept}</div></td><td class="n">${b.avail}</td><td class="n muted">${b.cr}</td><td><button class="btn sm" onclick="laOpenApply(['${e.id}'])">Change</button></td></tr>`}
function laListBody(){const rows=laFiltered();const allSel=rows.length>0&&rows.every(e=>S.la.sel[e.id]);
 return isM()?`<div class="hodl">${rows.length?rows.map(laRowHtml).join(''):'<div class="note" style="text-align:center;padding:16px">No employee matches this filter.</div>'}</div>`
 :`<div class="tw"><table><thead><tr><th><input type="checkbox" ${allSel?'checked':''} onchange="laSelectAllVisible(this.checked)"></th><th style="position:sticky;left:0;background:var(--surface,#fff)">Employee</th><th>PL avail</th><th>PL credited</th><th></th></tr></thead><tbody>${rows.length?rows.map(laRowHtml).join(''):'<tr><td colspan="5" class="muted" style="text-align:center;padding:16px">No employee matches this filter.</td></tr>'}</tbody></table></div>`}
function laListUpdate(){const el=$('#laList');if(el)el.innerHTML=laListBody()}
function laOpenApply(codes){const rows=codes.map(id=>{const e=emp(id);return {id,name:e?e.name:id,avail:e?balances(id).PL.avail:null}});
 const needsCount=codes.length>10,mode=S.laMode||'add';
 openM(`<div class="hd"><div><h3 style="margin:0;color:var(--navy)">PL adjustment${codes.length>1?' ('+codes.length+')':''}</h3><div class="muted" style="font-size:12px">${codes.length} employee${codes.length>1?'s':''} selected</div></div></div>
 <div class="note mb" style="max-height:140px;overflow:auto">${rows.slice(0,15).map(r=>`${r.name} — PL avail ${r.avail}`).join('<br>')}${rows.length>15?`<br><span class="muted">+${rows.length-15} more</span>`:''}</div>
 <div class="full"><div class="seg"><button class="${mode!=='set'?'on':''}" onclick="S.laMode='add';laOpenApply(${JSON.stringify(codes)})">Add (credit)</button><button class="${mode==='set'?'on':''}" onclick="S.laMode='set';laOpenApply(${JSON.stringify(codes)})">Set opening balance</button></div></div>
 <div class="form mt"><div><label>${mode==='set'?'Set balance to *':'Days (+ / −) *'}</label><input class="inp" type="number" step="0.5" id="laVal" value="1"></div>
 <div class="full"><label>Remark *</label><input class="inp" id="laRemark" value="${mode==='set'?'Opening balance set':'PL adjustment'}"></div></div>
 ${needsCount?`<div class="mt"><label class="muted" style="font-size:12px">Type <b>${codes.length}</b> to confirm changing this many employees</label><input type="text" class="inp" id="laCountConfirm" placeholder="${codes.length}"></div>`:''}
 <div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick='laConfirmApply(${JSON.stringify(codes)})'>Apply</button></div>`)}
function laConfirmApply(codes){const mode=S.laMode||'add';const val=Number($('#laVal').value),rm=$('#laRemark').value.trim();
 if(!Number.isFinite(val)||(mode==='add'&&val===0)){toast('Enter a value');return}
 if(!rm){toast('Remark is mandatory');return}
 if(codes.length>10){const c=$('#laCountConfirm');if(!c||c.value.trim()!==String(codes.length)){toast('Type '+codes.length+' to confirm');return}}
 const targets=codes.map(id=>mode==='set'?{id,delta:r1(val-balances(id).PL.avail),cur:balances(id).PL.avail}:{id,delta:val,cur:null}).filter(x=>x.delta!==0);
 if(!targets.length){toast('No change needed — already at that balance');closeM();return}
 targets.forEach(x=>{const note=mode==='set'?`${rm} (opening balance set to ${val}, was ${x.cur})`:rm;LADJ.push({id:Date.now()+Math.random(),emp:x.id,type:'PL',days:x.delta,remark:note,mode,by:uname(),on:ymd(TODAY)})});
 log(`PL ${mode==='set'?'opening balance set':'adjustment'} applied to ${targets.length} employee(s) · ${rm}`);
 toast(`PL ${mode==='set'?'balance set':'adjusted'} for ${targets.length} employee(s)`);
 codes.forEach(id=>delete S.la.sel[id]);
 closeM();render()}
V.leaveassign=()=>{const depts=[...new Set(EMPS.map(e=>e.dept))];const t=S.laT||'BL';const td=ymd(TODAY);
 const allCO=[];EMPS.forEach(e=>coLedger(e.id).cr.forEach(c=>allCO.push(c)));allCO.sort((a,b)=>b.date.localeCompare(a.date));
 return `<div class="grid g2 mb"><div class="card"><h3>Credit leave</h3><div class="sub">Bereavement (4 days per event) and Marriage (4 days, once in tenure) are credited by HR · PL adjustments (select employees below) · Comp-off is never assigned manually</div><div class="form">
 <div class="full"><div class="seg">${[['BL','Bereavement'],['ML','Marriage'],['PL','PL adjustment']].map(x=>`<button class="${t===x[0]?'on':''}" onclick="S.laT='${x[0]}';render()">${x[1]}</button>`).join('')}</div></div>
 ${t==='PL'?`<div class="full row mt" style="flex-wrap:wrap;gap:6px">
  ${empSearchBar('laQ',S.laQ,'Search code or name','S.laQ=this.value;laListUpdate()')}
  <select class="inp" style="width:auto" onchange="S.la.dept=this.value;render()"><option ${S.la.dept==='All'?'selected':''}>All</option>${depts.map(d=>`<option ${S.la.dept===d?'selected':''}>${d}</option>`).join('')}</select>
  <button class="btn sm" onclick="laClearFilter()">Clear</button><div style="flex:1"></div>
  <button class="btn sm p" ${laSelCount()?'':'disabled'} onclick="laOpenApply(laSelectedCodes())">Change selected (${laSelCount()})</button>
 </div>
 <div class="full" id="laList">${laListBody()}</div>`
 :`<div class="full"><label>Employee *</label><select class="inp" id="la">${EMPS.map(e=>`<option value="E:${e.id}">${e.name} · ${e.id}</option>`).join('')}</select></div>
 <div><label>Days *</label><input class="inp" type="number" step="0.5" id="ld" value="4" readonly></div>
 ${t==='BL'?`<div><label>Relation *</label><select class="inp" id="lrel"><option>Father</option><option>Mother</option><option>Father-in-law</option><option>Mother-in-law</option><option>Spouse</option><option>Child</option></select></div><div><label>Date of event *</label><input class="inp" type="date" id="lev" value="${td}"></div>`:`<div><label>Marriage date *</label><input class="inp" type="date" id="lev" value="${ymd(addD(TODAY,10))}"></div>`}
 <div class="full"><label>Remark *</label><input class="inp" id="lr2" value="${t==='ML'?'Own marriage – one-time credit':'Bereavement credit'}"></div><div class="full"><button class="btn p" onclick="assignLeave('${t}')">Credit ${t}</button></div>`}</div></div>
 <div class="card"><h3>Credit ledger</h3><div class="sub">Every HR credit / debit · audit-logged</div><div class="tw" style="max-height:330px;overflow:auto"><table><thead><tr><th>Employee</th><th>Type</th><th class="n">Days</th><th>Remark</th><th>By / on</th></tr></thead><tbody>${LADJ.slice().reverse().map(a=>`<tr><td><b>${emp(a.emp).name}</b></td><td>${a.type}</td><td class="n" style="color:${a.days<0?'var(--bad)':'var(--ok)'}">${a.days>0?'+':''}${a.days}</td><td style="white-space:normal">${a.remark}</td><td class="muted">${a.by} · ${fd(a.on)}</td></tr>`).join('')||'<tr><td colspan="5" class="muted">No credits yet</td></tr>'}</tbody></table></div></div></div>
 <div class="card mb"><h3>Employee-wise leave balance</h3><div class="sub">Available = credited − availed − in approval · balance can never go negative</div><div class="tw"><table><thead><tr><th>Employee</th><th>Shift grp</th><th class="n">PL</th><th class="n">Comp-off</th><th class="n">Marriage</th><th class="n">Bereavement</th><th class="n">WFH (${MON[TODAY.getMonth()]})</th></tr></thead><tbody>${EMPS.map(e=>{const b=balances(e.id);const c=t=>`<td class="n"><b>${b[t].avail}</b><span class="muted"> / ${b[t].cr}</span>${b[t].pend?` <span class="c warn">${b[t].pend}</span>`:''}</td>`;return `<tr><td><b>${e.name}</b><div class="muted" style="font-size:11px">${e.dept}</div></td><td>${asgOf(e.id).grp}</td>${c('PL')}<td class="n"><b>${b.CO.avail}</b>${b.CO.pendAp?` <span class="c warn" title="awaiting HOD">${b.CO.pendAp}</span>`:''}${b.CO.lapsed?` <span class="c grey" title="lapsed">${b.CO.lapsed}</span>`:''}</td>${c('ML')}${c('BL')}<td class="n">${wfhUsed(e.id,td.slice(0,7))} / ${POLICY.wfhCap}</td></tr>`}).join('')}</tbody></table></div></div>
 <div class="card"><h3>Comp-off register · all employees</h3><div class="sub">Auto-credited from punches · approval by the employee's HOD · read-only for HR</div><div class="tw" style="max-height:420px;overflow:auto"><table><thead><tr><th>Employee</th><th>Earned on</th><th>Basis</th><th class="n">Days</th><th>Expiry</th><th>Approval</th><th>Approved by</th><th class="n">Used</th><th class="n">Left</th></tr></thead><tbody>${allCO.map(c=>`<tr><td><b>${emp(c.emp).name}</b><div class="muted" style="font-size:11px">${c.emp}</div></td><td>${fd(c.date)}</td><td style="white-space:normal;max-width:240px">${c.why}</td><td class="n">${c.days}</td><td>${fd(c.exp)}${c.exp<td&&c.rem>0?' <span class="c grey">lapsed</span>':''}</td><td>${c.st==='Approved'?'<span class="c ok">Approved</span>':c.st==='Rejected'?'<span class="c bad">Rejected</span>':'<span class="c warn">Pending · '+approverOf(c.emp)+'</span>'}</td><td class="muted">${c.by?c.by+' · '+fd(c.on):'—'}</td><td class="n">${c.used}</td><td class="n"><b>${c.exp<td?0:c.rem}</b></td></tr>`).join('')||'<tr><td colspan="9" class="muted">No Comp-off earned</td></tr>'}</tbody></table></div></div>`};
function assignLeave(t){const a=$('#la').value,d=Number($('#ld').value),rm=$('#lr2').value.trim();if(!d){toast('Enter days');return}if(!rm){toast('Remark is mandatory');return}
 const list=a==='ALL'?EMPS:a.startsWith('D:')?EMPS.filter(e=>e.dept===a.slice(2)):[emp(a.slice(2))];let note=rm;
 if(t==='ML'){const e=list[0];if(LADJ.some(x=>x.emp===e.id&&x.type==='ML')){toast('Marriage leave is one-time per tenure — already credited to '+e.name.split(' ')[0]);return}note=rm+' · marriage on '+fdy($('#lev').value)}
 if(t==='BL'){const e=list[0];const rel=$('#lrel').value,ev=$('#lev').value;if(LADJ.some(x=>x.emp===e.id&&x.type==='BL'&&x.ev===ev+'|'+rel)){toast('This event is already credited');return}note=`Bereavement – ${rel.toLowerCase()} (event ${fdy(ev)})`;list.forEach(e=>LADJ.push({id:Date.now()+Math.random(),emp:e.id,type:t,days:4,remark:note,ev:ev+'|'+rel,by:uname(),on:ymd(TODAY)}))}
 else list.forEach(e=>LADJ.push({id:Date.now()+Math.random(),emp:e.id,type:t,days:t==='ML'?4:d,remark:note,by:uname(),on:ymd(TODAY)}));
 log(`${d>0?'Credited':'Debited'} ${t==='PL'?Math.abs(d):4} ${t} to ${a==='ALL'?'all employees':a.startsWith('D:')?a.slice(2):list[0].name} (${list.length}) · ${note}`);toast(`${t} credited to ${list.length} employee(s)`);render()}
V.sectionaccess=()=>`<div class="note mb">Only the accounts below see the <b>Attendance & Payroll</b> section inside Workforce Intelligence. Everyone else in WI does not see this menu at all.</div>
 <div class="grid g2"><div class="card"><h3>HR team access</h3><div class="sub">Permission controls which pages and buttons each member gets</div>${HRUSERS.map((u,i)=>`<div class="rqc"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div class="row" style="flex-wrap:nowrap"><div class="av">${ini(u.name)}</div><div><b>${u.name}</b><div class="muted" style="font-size:12px">${u.email}</div></div></div>${u.active?'<span class="c ok">Active</span>':'<span class="c grey">Disabled</span>'}</div>
  <div class="row mt" style="flex-wrap:nowrap"><select class="inp" ${u.role==='Owner'?'disabled':''} onchange="setHrRole(${i},this.value)">${Object.keys(PERMS).filter(k=>u.role==='Owner'||k!=='Owner').map(k=>`<option ${u.role===k?'selected':''}>${k}</option>`).join('')}</select>${u.role==='Owner'?'':`<button class="btn sm ${u.active?'no':'ok'}" onclick="toggleHr(${i})">${u.active?'Disable':'Enable'}</button>`}</div><div class="muted" style="font-size:11.5px;margin-top:4px">${PERMS[u.role]}</div></div>`).join('')}</div>
 <div class="card"><h3>Give access to an HR team member</h3><div class="sub">Uses their Workforce Intelligence login email</div><div class="form"><div class="full"><label>Name *</label><input class="inp" id="hn" placeholder="e.g. Moumita Roy"></div><div class="full"><label>WI login email *</label><input class="inp" id="he" placeholder="name@alcoverealty.in"></div><div class="full"><label>Permission *</label><select class="inp" id="hp">${Object.keys(PERMS).filter(k=>k!=='Owner').map(k=>`<option>${k}</option>`).join('')}</select></div><div class="full"><button class="btn p" onclick="addHr()">Give access</button></div></div>
 <h3 class="mt">Permission levels</h3><div class="tw"><table><thead><tr><th>Level</th><th>Can use</th></tr></thead><tbody>${Object.entries(PERMS).map(([k,v])=>`<tr><td><b>${k}</b></td><td style="white-space:normal">${v}</td></tr>`).join('')}</tbody></table></div></div></div>`;
function setHrRole(i,r){HRUSERS[i].role=r;log(`Section access: ${HRUSERS[i].name} → ${r}`);toast('Permission updated');render()}
function toggleHr(i){HRUSERS[i].active=!HRUSERS[i].active;log(`Section access ${HRUSERS[i].active?'enabled':'disabled'} for ${HRUSERS[i].name}`);toast('Access '+(HRUSERS[i].active?'enabled':'disabled'));render()}
function addHr(){const n=$('#hn').value.trim(),e=$('#he').value.trim().toLowerCase();if(!n||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)){toast('Valid name and email required');return}if(HRUSERS.some(u=>u.email===e)){toast('Already has access');return}HRUSERS.push({email:e,name:n,role:$('#hp').value,active:true});log(`Section access given to ${n} (${e}) · ${$('#hp').value}`);toast('Access given to '+n);render()}
V.noaccess=()=>`<div class="card" style="max-width:520px;margin:40px auto;text-align:center"><div style="font-size:44px">🔒</div><h3>No access to Attendance & Payroll</h3><div class="sub">${(hrUser()||{email:S.hrEmail}).email} is not enabled for this section. Ask the section owner to give access from Section Access.</div></div>`;
V.audit=()=>{const F=S.af;return `<div class="card"><div class="hd"><div><h3>Audit trail</h3><div class="sub">Real server log of punches, requests, approvals, policy & payroll actions (Owner/Full access only)</div></div><button class="btn sm" onclick="dl('Audit_Trail.csv',[['Time','By','Employee','Action'],...AUDIT.map(a=>[a.t,a.by,a.empName||'',a.a])])">Export CSV</button></div>
 ${AUDIT_OUTBOX_FAILED_COUNT>0?`<div class="note mb" style="border-color:var(--red,#c0392b)"><b>${AUDIT_OUTBOX_FAILED_COUNT} audit ${AUDIT_OUTBOX_FAILED_COUNT>1?'entries':'entry'} failed to sync to SQL</b> after 3 retries — the real audit record is safe (still in the log above), but its SQL copy needs attention. Check the SQL connection, then it will be retried automatically.</div>`:''}
 <div class="row mt" style="flex-wrap:wrap;gap:6px">
  <div><label class="muted" style="font-size:12px">From</label><input type="date" class="inp" value="${F.from}" onchange="S.af.from=this.value"></div>
  <div><label class="muted" style="font-size:12px">To</label><input type="date" class="inp" value="${F.to}" onchange="S.af.to=this.value"></div>
  <div><label class="muted" style="font-size:12px">User (email)</label><input type="text" class="inp" value="${F.user}" placeholder="name@..." onchange="S.af.user=this.value"></div>
  <div><label class="muted" style="font-size:12px">Action contains</label><input type="text" class="inp" value="${F.action}" placeholder="e.g. approved" onchange="S.af.action=this.value"></div>
  <div><label class="muted" style="font-size:12px">Employee code</label><input type="text" class="inp" value="${F.empCode}" placeholder="e.g. AR000356" onchange="S.af.empCode=this.value"></div>
  <div style="align-self:flex-end"><button class="btn sm p" onclick="applyAuditFilter()">Apply</button> <button class="btn sm" onclick="clearAuditFilter()">Clear</button></div>
 </div>
 <div class="tw"><table><thead><tr><th>Timestamp</th><th>Actor</th><th>Employee</th><th>Action</th></tr></thead><tbody>${AUDIT.length?AUDIT.map(a=>`<tr><td class="muted">${a.t?new Date(a.t).toLocaleString():''}</td><td><b>${a.by}</b></td><td>${a.empName?a.empName+' ('+a.empCode+')':(a.empCode||'—')}</td><td style="white-space:normal">${a.a}</td></tr>`).join(''):`<tr><td colspan="4" class="muted" style="text-align:center;padding:16px">No audit entries match this filter.</td></tr>`}</tbody></table></div></div>`};

/* DEVICE MANAGEMENT (C16, 2026-12) - DEVROWS/BLOCKED are real-server-only
   (see their own declaration above) - filter/selection/modal state here is
   pure UI, the actual list fetch (wrapGo) and the reset write (dmConfirmReset)
   live in apConsoleBridgeWrite.js, same split as Audit Trail. */
function dmStatusBadge(s){return s==='Active'?'<span class="c ok">Active</span>':s==='Blocked attempt'?'<span class="c red">Blocked attempt</span>':'<span class="c grey">Not bound</span>'}
function dmFiltered(){const F=S.dm,q=(F.q||'').toLowerCase();return DEVROWS.filter(r=>(F.dept==='All'||r.department===F.dept)&&(F.status==='All'||r.status===F.status)&&(!q||r.empCode.toLowerCase().includes(q)||(r.name||'').toLowerCase().includes(q)))}
function dmToggleSel(code){if(S.dm.sel[code])delete S.dm.sel[code];else S.dm.sel[code]=1;render()}
function dmSelectAllVisible(on){const rows=dmFiltered();if(on)rows.forEach(r=>S.dm.sel[r.empCode]=1);else rows.forEach(r=>delete S.dm.sel[r.empCode]);render()}
function dmClearFilter(){S.dm.q='';S.dm.dept='All';S.dm.status='All';render()}
function dmSwitchTab(t){S.dm.tab=t;render()}
function dmReasonChange(){const v=$('#dmReason').value,w=$('#dmNoteWrap');if(w)w.style.display=v==='Other'?'':'none'}
function dmOpenResetModal(codes){
 const names=codes.map(c=>{const r=DEVROWS.find(x=>x.empCode===c);return r?(r.name+' ('+c+')'):c});
 const needsCount=codes.length>10;
 openM(`<div class="hd"><div><h3 style="margin:0;color:var(--navy)">Reset device${codes.length>1?'s':''}</h3><div class="muted" style="font-size:12px">${codes.length} employee${codes.length>1?'s':''} selected</div></div></div>
 <div class="note mb" style="max-height:140px;overflow:auto">${names.join('<br>')}</div>
 <div class="rulel"><div><span>Reason</span><select class="inp" id="dmReason" onchange="dmReasonChange()"><option value="">Select reason</option><option>Phone change</option><option>Phone lost</option><option>Phone repair</option><option>Other</option></select></div></div>
 <div id="dmNoteWrap" style="display:none" class="mt"><textarea class="inp" id="dmNote" placeholder="Note (required for Other)" style="width:100%;min-height:60px"></textarea></div>
 ${needsCount?`<div class="mt"><label class="muted" style="font-size:12px">Type <b>${codes.length}</b> to confirm resetting this many devices</label><input type="text" class="inp" id="dmCountConfirm" placeholder="${codes.length}"></div>`:''}
 <div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="closeM()">Cancel</button><button class="btn p" onclick='dmConfirmReset(${JSON.stringify(codes)})'>Reset device${codes.length>1?'s':''}</button></div>`)}
function dmOpenReset(code){dmOpenResetModal([code])}
function dmOpenBulkReset(){const codes=Object.keys(S.dm.sel).filter(c=>dmFiltered().some(r=>r.empCode===c));if(!codes.length){toast('Select at least one employee');return}dmOpenResetModal(codes)}
V.deviceMgmt=()=>{const F=S.dm,rows=dmFiltered(),depts=[...new Set(DEVROWS.map(r=>r.department))].sort(),selCount=Object.keys(F.sel).filter(c=>rows.some(r=>r.empCode===c)).length,allSel=rows.length>0&&selCount===rows.length;
 return `<div class="card"><div class="hd"><div><h3>Device Management</h3><div class="sub">Who's bound to which device, blocked attempts, and resets (Owner/Full access only)</div></div></div>
 <div class="seg mb">${[['devices','Devices'],['blocked','Blocked attempts']].map(t=>`<button class="${F.tab===t[0]?'on':''}" onclick="dmSwitchTab('${t[0]}')">${t[1]}</button>`).join('')}</div>
 ${F.tab==='devices'?`<div class="row mb" style="flex-wrap:wrap;gap:6px">
  ${empSearchBar('dmQ',F.q,'Search code or name','S.dm.q=this.value;render()')}
  <select class="inp" style="width:auto" onchange="S.dm.dept=this.value;render()"><option ${F.dept==='All'?'selected':''}>All</option>${depts.map(d=>`<option ${F.dept===d?'selected':''}>${d}</option>`).join('')}</select>
  <select class="inp" style="width:auto" onchange="S.dm.status=this.value;render()">${['All','Active','Not bound','Blocked attempt'].map(s=>`<option ${F.status===s?'selected':''}>${s}</option>`).join('')}</select>
  <button class="btn sm" onclick="dmClearFilter()">Clear</button><div style="flex:1"></div>
  <button class="btn sm p" ${selCount?'':'disabled'} onclick="dmOpenBulkReset()">Reset selected (${selCount})</button>
 </div>
 ${rows.length?`<div class="tw"><table><thead><tr><th><input type="checkbox" ${allSel?'checked':''} onchange="dmSelectAllVisible(this.checked)"></th><th>Emp code</th><th>Name</th><th>Department</th><th>Device</th><th>Bind time</th><th>Last login</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(r=>`<tr><td><input type="checkbox" ${F.sel[r.empCode]?'checked':''} onchange="dmToggleSel('${r.empCode}')"></td><td>${r.empCode}</td><td><b>${r.name}</b></td><td>${r.department}</td><td class="muted">${r.device||'(none)'}</td><td class="muted">${r.boundAt?new Date(r.boundAt).toLocaleString():'-'}</td><td class="muted">${r.lastLoginAt?new Date(r.lastLoginAt).toLocaleString():'-'}</td><td>${dmStatusBadge(r.status)}</td><td>${r.status!=='Not bound'?`<button class="btn sm no" onclick="dmOpenReset('${r.empCode}')">Reset</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:`<div class="note" style="text-align:center;padding:20px">No devices registered yet.</div>`}`
 :`${BLOCKED.length?`<div class="tw"><table><thead><tr><th>When</th><th>Employee</th><th>Reason</th><th></th></tr></thead><tbody>${BLOCKED.map(b=>`<tr><td class="muted">${b.at?new Date(b.at).toLocaleString():''}</td><td>${b.empName?b.empName+' ('+b.empCode+')':(b.empCode||'(unknown)')}</td><td style="white-space:normal">${b.reason||b.action||''}</td><td><button class="btn sm no" onclick="dmOpenReset('${b.empCode}')">Reset</button></td></tr>`).join('')}</tbody></table></div>`:`<div class="note" style="text-align:center;padding:20px">No blocked attempts.</div>`}`}</div>`};

/* REPORTING HEAD OVERRIDE (Item 3, 2026-12) - HODOV_CANDIDATES/HODOV_LIST/
   HODOV_EMPS are real-server-only (see their own declaration above), the
   actual fetch (wrapGo) and the Save/Reset writes live in
   apConsoleBridgeWrite.js, same split as Device Management/Flagged Punches
   above. Layout follows V.deviceMgmt's card/search-bar conventions; the
   "pick a new reporting head" control is a plain <select> over HODOV_EMPS,
   same pattern V.hods's own addDept() already uses for "pick an employee". */
function hovFiltered(){const q=(S.hov.q||'').toLowerCase();if(!q)return HODOV_CANDIDATES;return HODOV_CANDIDATES.filter(c=>c.empCode.toLowerCase().includes(q)||(c.name||'').toLowerCase().includes(q))}
function hovIssueLabel(t){return t==='self_hod'?'Reports to themselves':t==='hod_not_found'?'Reporting head not found':t==='override_inactive'?'Reporting head inactive — reassign':t}
// hovListBody/hovListUpdate (2026-12 fix - a stale S.hov.q left over from a
// just-resolved search could filter the FRESH, non-empty HODOV_CANDIDATES
// down to zero matches, and the old markup hid the search bar itself
// whenever the FILTERED list was empty - so the whole section looked
// "stuck"/unrecoverable with no way back to the full list short of a hard
// reload. Now the search bar+table shell always shows whenever there ARE
// real unresolved candidates; an empty FILTERED result just shows a "no
// matches" row, never hides the box that would let you clear the search.
// Also switched from a full render() per keystroke to this targeted
// #hovCandList update, same convention as faceListUpdate/hodDeptListUpdate.
function hovListBody(){const cands=hovFiltered();
 return `<div class="tw"><table><thead><tr><th>Emp code</th><th>Name</th><th>Department</th><th>Issue</th><th>New reporting head</th><th></th></tr></thead><tbody>${cands.map(c=>`<tr><td>${c.empCode}</td><td><b>${c.name}</b></td><td>${c.department||''}</td><td class="muted">${hovIssueLabel(c.type)}</td><td><select class="inp" id="hovSel_${c.empCode}" style="width:200px"><option value="">Choose employee…</option>${HODOV_EMPS.filter(e=>e.empCode!==c.empCode).map(e=>`<option value="${e.empCode}">${e.name} (${e.empCode})</option>`).join('')}</select></td><td><button class="btn sm p" onclick="hovSave('${c.empCode}')">Save</button></td></tr>`).join('')||'<tr><td colspan="6" class="muted">No candidates match your search</td></tr>'}</tbody></table></div>`}
function hovListUpdate(){const el=$('#hovCandList');if(el)el.innerHTML=hovListBody()}
V.hodOverride=()=>{return `<div class="card"><div class="hd"><div><h3>Reporting Head Override</h3><div class="sub">Who approves this employee's leave, WFH, outdoor & comp-off requests when HR data alone can't say</div></div></div>
 ${HODOV_CANDIDATES.length?`<div class="note mb" style="border-color:var(--red,#c0392b)"><b>${HODOV_CANDIDATES.length} employee${HODOV_CANDIDATES.length>1?'s need':' needs'} a reporting head assigned</b> — their requests have nowhere to go until HR picks one below.</div>`:`<div class="note mb">No unresolved reporting-head cases right now.</div>`}
 ${HODOV_CANDIDATES.length?`<div class="row mb" style="flex-wrap:wrap;gap:6px">${empSearchBar('hovQ',S.hov.q,'Search code or name','S.hov.q=this.value;hovListUpdate()')}</div>
 <div id="hovCandList">${hovListBody()}</div>`:''}
 <div class="hd mt" style="margin-top:20px"><h3 style="font-size:1rem">Active overrides</h3></div>
 ${HODOV_LIST.length?`<div class="tw"><table><thead><tr><th>Emp code</th><th>Name</th><th>Reporting head</th><th>Set by</th><th>Set at</th><th></th></tr></thead><tbody>${HODOV_LIST.map(o=>`<tr><td>${o.empCode}</td><td><b>${o.empName||''}</b></td><td>${o.hodName||o.hodEmpCode}</td><td class="muted">${o.setBy||''}</td><td class="muted">${o.setAt?new Date(o.setAt).toLocaleString():''}</td><td><button class="btn sm no" onclick="hovReset('${o.empCode}')">Reset to HR data</button></td></tr>`).join('')}</tbody></table></div>`:`<div class="note" style="text-align:center;padding:20px">No overrides set.</div>`}</div>`};

/* FLAGGED PUNCHES (Face B, 2026-12) - FLAGROWS is real-server-only (see its
   own declaration above) - the actual list fetch (wrapGo) and the real
   clear/block/unblock/clear-cooldown writes live in apConsoleBridgeWrite.js,
   same split as Device Management/Audit Trail above. Grouped by employee
   (same convention the pre-existing workforce.html Flagged Punches section
   already used) so HR reviews one person at a time, not one row per
   individual rejection/flag entry. */
function flagKindLabel(k){return k==='sface_under_review'?'SFace under review':k==='spoof'?'spoof':k==='spoof_suspected'?'suspected (shadow mode)':k==='device'?'unrecognized device login':k}
function flagGroupByEmp(){const byEmp={};FLAGROWS.forEach(i=>{const c=i.after&&i.after.empCode;if(!c)return;(byEmp[c]=byEmp[c]||[]).push(i)});return byEmp}
V.flaggedPunches=()=>{const byEmp=flagGroupByEmp(),codes=Object.keys(byEmp);
 return `<div class="card"><div class="hd"><div><h3>Flagged Punches</h3><div class="sub">Spoof suspects, unrecognized device logins & SFace under-review punches (Owner/Full access only)</div></div></div>
 <div class="note mb">3 flagged spoof attempts in one day auto-blocks that employee's punching. A login from an unrecognized or already-claimed device is blocked outright and listed here too. A punch's own SFace background re-check failing (mismatch, anti-buddy, cross-frame inconsistency, or missing/corrupt frames) never un-accepts the punch - it only flags it "Under review" here.</div>
 ${codes.length?codes.map(code=>{const entries=byEmp[code],latest=entries[0];
  const hasDevice=entries.some(e=>e.kind==='device'),hasSpoof=entries.some(e=>e.kind==='spoof'),hasSuspected=entries.some(e=>e.kind==='spoof_suspected'),hasSface=entries.some(e=>e.kind==='sface_under_review'),hasBlocked=entries.some(e=>e.kind==='blocked'),cooldownEntry=entries.find(e=>e.kind==='cooldown');
  const parts=[hasSpoof?flagKindLabel('spoof'):'',hasSuspected?flagKindLabel('spoof_suspected'):'',hasDevice?flagKindLabel('device'):'',hasSface?flagKindLabel('sface_under_review'):''].filter(Boolean).join(' + ');
  const blockedTag=hasBlocked?'<span class="c bad">⚠ CURRENTLY BLOCKED</span> · ':(hasSuspected&&!hasSpoof?'<span class="c warn">◔ SUSPECTED</span> · ':'');
  const cdMin=cooldownEntry?Math.max(1,Math.ceil((cooldownEntry.after.lockRemainingMs||0)/60000)):0;
  const cdTag=cooldownEntry?`<span class="c warn">⏳ COOLDOWN (~${cdMin} min left)</span> · `:'';
  const sfaceReasons=[...new Set(entries.filter(e=>e.kind==='sface_under_review').map(e=>e.after.reason).filter(Boolean))];
  return `<div class="row mb" style="justify-content:space-between;flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--bd);padding-bottom:8px">
   <span>${blockedTag}${cdTag}<b>${code}</b> — ${entries.length} flagged${parts?' ('+parts+')':''}${sfaceReasons.length?' · '+sfaceReasons.join(', '):''}, latest ${new Date(latest.at).toLocaleString()}</span>
   <span class="row" style="gap:6px">
    ${cooldownEntry?`<button class="btn sm no" onclick="flagAction('${code}','clearcooldown')">Clear cooldown</button>`:''}
    <button class="btn sm" onclick="flagAction('${code}','clear')">Clear</button>
    ${hasBlocked?`<button class="btn sm no" onclick="flagAction('${code}','unblock')">Unblock</button>`:`<button class="btn sm no" onclick="flagAction('${code}','block')">Block</button>`}
   </span>
  </div>`}).join(''):'<div class="note" style="text-align:center;padding:20px">No flagged punches.</div>'}
 </div>`};

/* ================= SHELL ================= */
const ALL=['emp','mgr'];
const NAV_E=[
 {g:'Self Service',id:'dashboard',l:'Dashboard',i:'⌂',r:['emp'],sub:'Today, shift, balances, proposals, holidays'},
 {id:'attendance',l:'Attendance Report',i:'▦',r:['emp'],sub:'Calendar & day-wise report'},
 {id:'card',l:'Attendance Card',i:'🗎',r:['emp'],sub:'Periodic attendance card — PDF export'},
 {id:'leave',l:'Leave & WFH',i:'✈',r:['emp'],sub:'Leave, half-day & work-from-home applications'},
 {id:'analytics',l:'My Analytics',i:'◔',r:['emp'],sub:'Deep personal analysis'},
 {id:'payslip',l:'My Payslip',i:'₹',r:['emp'],sub:'Attendance-linked salary'},
 {g:'Manager',id:'mgrhome',l:'Manager Home',i:'⌂',r:['mgr'],sub:'Team today, counts & pending approvals'},
 {id:'team',l:'Approvals & Team',i:'☷',r:['mgr'],sub:'Level-1 inbox, who is in today'},
 {id:'mgrboard',l:'Live board',i:'☰',r:['mgr'],sub:'Ordered by what needs attention first'},
 {id:'mgrmatrix',l:'Team matrix',i:'▦',r:['mgr'],sub:'Day-by-day grid for the current cycle'},
 {id:'reportees',l:'Team Overview',i:'☺',r:['mgr'],sub:'Monthly counts per team member'},
 {id:'reports',l:'Team Reports',i:'⎙',r:['mgr'],sub:'Team requests by type, status, date'},
 {g:'Company',id:'org',l:'Organisation',i:'⌬',r:ALL,sub:'Reporting hierarchy'}];
const NAV_C=[
 {g:'Today',id:'hrdash',l:'Overview',i:'⌂',r:['hr'],sub:'Today across all departments'},
 {g:'Requests',id:'hrleave',l:'Leave Applications',i:'✈',r:['hr'],sub:'Approve, send back or reject'},
 {id:'hrwfh',l:'WFH Applications',i:'🏠',r:['hr'],sub:'Work plan & monthly cap'},
 {id:'access',l:'Outdoor Duty Requests',i:'🧭',r:['hr'],sub:'Approve, edit dates or reject · auto-expiry'},
 {g:'Setup',id:'hods',l:'Department HODs',i:'👤',r:['hr'],sub:'Real HODs per department, live from Employee Data'},
 {id:'hodOverride',l:'Reporting Head Override',i:'🔀',r:['hr'],sub:'Fix self-HOD / unresolved reporting-head cases'},
 {id:'shifts',l:'Shifts',i:'🕘',r:['hr'],sub:'Create shifts · assign to departments & employees'},
 {id:'leaveassign',l:'Leave Assignment',i:'⊕',r:['hr'],sub:'Credit / debit leave · balances'},
 {id:'sites',l:'Office Locations',i:'📍',r:['hr'],sub:'Geo-fence pins & radius'},
 {id:'faces',l:'Face Registration',i:'🙂',r:['hr'],sub:'One-time face template per employee'},
 {id:'deviceMgmt',l:'Device Management',i:'📱',r:['hr'],sub:'Devices, blocked attempts & resets'},
 {id:'flaggedPunches',l:'Flagged Punches',i:'🚩',r:['hr'],sub:'Spoof suspects, device blocks & SFace under review'},
 {id:'holidays',l:'Holidays',i:'🎉',r:['hr'],sub:'Holiday master · attendance, payroll & SUBH'},
 {id:'policy',l:'Policy Engine',i:'⚖',r:['hr'],sub:'Rules, holidays, greeting templates'},
 {g:'Payroll & Reports',id:'payroll',l:'Payroll Run',i:'⚙',r:['hr'],sub:'8-step processing from attendance'},
 {id:'reports',l:'Reports',i:'⎙',r:['hr'],sub:'Requests & live punch audit'},
 {id:'org',l:'Organisation',i:'⌬',r:['hr'],sub:'Departments & HODs'},
 {id:'audit',l:'Audit Trail',i:'☰',r:['hr'],sub:'Every action, logged'},
 {g:'Admin',id:'sectionaccess',l:'Section Access',i:'🔐',r:['hr'],sub:'Who in the HR team can use this section'},
 {id:'blueprint',l:'App Blueprint',i:'◈',r:['hr'],sub:'Modules, processes & ESS comparison'}];
const NAV=APP==='console'?NAV_C:NAV_E;
const navOK=n=>n.r.includes(S.role)&&(APP!=='console'||canSee(n.id));
const WI_MODS=['Dashboard','Employee Data','Joining','Tenure','Workforce Movement','Demographics','Doer Management','Organization Chart','Health Insurance','Interview Panel','Letter Generator','Insights'];
function roleLine(){if(APP==='console'){const u=hrUser();return `Signed in as <b>${u?u.name:S.hrEmail}</b>${u?' · '+u.role:''}`}
 return `Logged in as <b>${S.role==='mgr'?'Manager':'Employee'}</b>${hasMgr(ME)?` <button class="swb" onclick="setRole('${S.role==='mgr'?'emp':'mgr'}')">⇄ Switch to ${S.role==='mgr'?'Employee':'Manager'}</button>`:''}`}
function signInSheet(){if(APP==='console'){openM(`<h3 style="margin:0 0 4px;color:var(--navy)">Demo · WI login</h3><div class="muted" style="font-size:12px;margin-bottom:8px">In the real app this is your Workforce Intelligence login</div><div class="sheetlist">${HRUSERS.concat([{email:'sales.exec@alcoverealty.in',name:'Sales Executive (no access)',role:'—',active:true}]).map(u=>`<a onclick="S.hrEmail='${u.email}';try{localStorage.setItem('attendx_hruser','${u.email}')}catch(_){};closeM();S.view='hub';render()"><i>${ini(u.name)}</i><div>${u.name}<small>${u.email} · ${u.role}${u.active?'':' · disabled'}</small></div></a>`).join('')}</div>`);return}
 openM(`<h3 style="margin:0 0 4px;color:var(--navy)">Demo · sign in as</h3><div class="muted" style="font-size:12px;margin-bottom:8px">HODs with manager access get the Switch to Manager button</div><div class="sheetlist">${EMPS.map(e=>`<a onclick="signIn('${e.id}')"><i>${ini(e.name)}</i><div>${e.name}${hasMgr(e.id)?' <span class="c ok">HOD</span>':''}<small>${e.id} · ${e.desig} · ${e.dept}</small></div></a>`).join('')}</div>`)}
function signIn(id){ME=id;try{localStorage.setItem('attendx_me',id)}catch(_){}S.role='emp';S.view='dashboard';closeM();render();toast('Signed in as '+emp(id).name)}
function hrQuickSheet(){const it=[['👤','Department HODs','hods'],['🕘','Create / assign shift','shifts'],['⊕','Assign leave','leaveassign'],['🧭','Outdoor duty requests','access'],['⚙','Payroll run','payroll']].filter(x=>canSee(x[2]));openM(`<h3 style="margin:0 0 6px;color:var(--navy)">Quick actions</h3><div class="sheetlist">${it.map(x=>`<a onclick="closeM();go('${x[2]}')"><i>${x[0]}</i><div>${x[1]}</div></a>`).join('')}</div>`)}
function go(v){S.view=v;closeM();toggleSb(false);render();window.scrollTo(0,0)}
const IC={faces:'<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="9.5" cy="10.5" r=".6"/><circle cx="14.5" cy="10.5" r=".6"/><path d="M9.5 15c1.4 1.2 3.6 1.2 5 0"/>',holidays:'<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M12 12.6l1.1 2.2 2.4.3-1.8 1.7.5 2.4-2.2-1.2-2.2 1.2.5-2.4-1.8-1.7 2.4-.3z"/>',
 hrdash:'<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
 hrleave:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4"/>',
 hrwfh:'<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
 access:'<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 5-4.8 2 2.2-5z"/>',
 hods:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.5a3.3 3.3 0 0 1 0 6.6M18.5 14.6c1.8.7 2.9 2.4 3.2 5"/>',
 shifts:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
 leaveassign:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 13v6M9 16h6"/>',
 sites:'<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
 policy:'<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
 payroll:'<rect x="2.5" y="6" width="19" height="13" rx="2"/><path d="M2.5 10h19"/><path d="M7 15h4"/>',
 reports:'<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
 org:'<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-2h12v2"/>',
 audit:'<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
 sectionaccess:'<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/>',
 blueprint:'<path d="M4 19.5V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2zM19 18v3H6"/>'};
const svg=(d,w)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"${w?` style="width:${w}px;height:${w}px"`:''}>${d}</svg>`;
const ICN={menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',back:'<path d="M19 12H5M11 6l-6 6 6 6"/>',sync:'<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',chev:'<path d="m9 6 6 6-6 6"/>'};
const BOT='<svg viewBox="0 0 32 32" width="30" height="30"><circle cx="16" cy="4.5" r="2" fill="#ffd166"/><path d="M16 6.5v3" stroke="#fff" stroke-width="2"/><rect x="5" y="9.5" width="22" height="17" rx="7" fill="#fff"/><rect x="2.5" y="15" width="3" height="6" rx="1.5" fill="#fff"/><rect x="26.5" y="15" width="3" height="6" rx="1.5" fill="#fff"/><rect x="8.5" y="13.5" width="15" height="9" rx="4.5" fill="#4338ca"/><path d="M12 17.5q1.3-1.3 2.6 0M17.4 17.5q1.3-1.3 2.6 0M13.5 20q2.5 1.6 5 0" stroke="#fff" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>';
const WI_SVG={back:'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>',
 menu:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>',
 refresh:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6"></path><path d="M1 20v-6h6"></path><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>',
 bot:'<svg width="34" height="34" viewBox="0 0 200 200" aria-hidden="true"><rect x="8" y="8" width="184" height="184" rx="52" fill="#4C55E8"></rect><line x1="100" y1="44" x2="100" y2="60" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round"></line><circle cx="100" cy="40" r="8" fill="#FFBE2E"></circle><rect x="46" y="90" width="14" height="34" rx="7" fill="#FFFFFF" fill-opacity="0.75"></rect><rect x="140" y="90" width="14" height="34" rx="7" fill="#FFFFFF" fill-opacity="0.75"></rect><rect x="56" y="60" width="88" height="86" rx="32" fill="#FFFFFF"></rect><rect x="68" y="78" width="64" height="46" rx="20" fill="#2A2F9E"></rect><path d="M81 103 Q87 95 93 103M107 103 Q113 95 119 103" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"></path><path d="M93 111 Q100 117 107 111" fill="none" stroke="#FFFFFF" stroke-width="4.5" stroke-linecap="round"></path></svg>',
 chev:'<svg class="wf-hub-tile-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>',
 logout:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>'};
const ico=(d,sz)=>`<svg viewBox="0 0 24 24" width="${sz||20}" height="${sz||20}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
/* WI drawer — existing menu items kept exactly; new item "Attendance & Payroll" (data-view="attendancePayroll") */
const WI_MENU=[['overview','Dashboard',IC.hrdash],['directory','Employee Data',IC.hods],['joining','Joining',IC.leaveassign],['tenure','Tenure',IC.shifts],['movement','Workforce Movement',IC.reports],['demographics','Demographics',IC.org],['doerManagement','Doer Management',IC.hods],['attendancePayroll','Attendance & Payroll',IC.hrleave],['orgChart','Organization Chart',IC.org],['healthInsurance','Health Insurance',IC.sectionaccess],['interviewPanel','Interview Panel',IC.hods],['letterGenerator','Letter Generator',IC.reports],['insights','Insights',IC.hrdash],['quality','Data Quality',IC.audit],['integrations','Integrations',IC.policy],['subhSettings','SUBH Settings',IC.policy],['profile','Profile',IC.hods]];
const HUB_DESC={faces:'Register each face once — punch matches it live in about a second',holidays:'Holiday master — no present marking, work earns Comp-off · SUBH reads it',hrdash:'Today across departments — in, late, leave, WFH, not punched',hrleave:'Approve, send back or reject leave applications',hrwfh:'Work-from-home requests with work plan & monthly cap',access:'Outdoor duty requests — approve, edit dates or reject',hods:'HOD per department and manager access in the app',shifts:'HO, Sales & Site shift rules, grace, late marks, OT Comp-off',leaveassign:'Credit Marriage / Bereavement, balances, Comp-off register',sites:'Office geo-fence pins and radius for normal punch',policy:'PX treatment, PL, WFH cap, statutory & templates',payroll:'8-step payroll from frozen attendance',reports:'Requests and live punch audit with photos',org:'Departments, HODs and members',audit:'Every punch, approval and setting change',sectionaccess:'Which HR team members can open this section',blueprint:'Modules, processes and ESS comparison'};
// Setup status card (2026-12, ROADMAP.md A6) - Owner/Full access only, same
// posture as the server's own GET /setup-status gate (gateView 'apSetup').
// Lazy-loaded once per page load the first time the hub renders - this data
// isn't part of the bridge's preloaded ME/EMPS/etc globals by design (kept
// out of the normal page-load path since it's admin-only and low-frequency).
let SETUP_STATUS=null,SETUP_STATUS_LOADING=false,SETUP_STATUS_ERROR=null;
function setupStatusLoad(){SETUP_STATUS_LOADING=true;SETUP_STATUS_ERROR=null;
  // No synchronous render() here - setupStatusCard() (below) is called FROM
  // WITHIN hubHTML(), itself called from render()'s own view-dispatch while
  // it's still mid-build; a reentrant render() here would re-enter and
  // rewrite #view's innerHTML out from under the render() call still
  // building it. The loading flag set above is picked up by setupStatusCard's
  // very next check, in THIS SAME synchronous call - no render() needed to
  // show the loading state. render() is only called from the completion
  // handlers below, which always run as a later microtask/event-handler
  // tick, safely outside any in-progress render() call stack.
  // render() itself is called from .finally(), wrapped in its own try/catch -
  // if render() (which does far more than just this card) ever throws for an
  // unrelated reason, that must never retroactively turn an already-
  // successful fetch into a reported error (a bare .then(success).catch(fail)
  // chain would do exactly that, since a throw from inside the success
  // handler is indistinguishable from a real fetch/data failure to the
  // shared .catch() below it).
  fetch('/api/attendance/setup-status').then(r=>r.json()).then(data=>{
    if(!data||!data.ok)throw new Error('bad response');
    SETUP_STATUS=data.status;SETUP_STATUS_LOADING=false
  }).catch(e=>{SETUP_STATUS_LOADING=false;SETUP_STATUS_ERROR=(e&&e.message)||'Could not load setup status'})
  .finally(()=>{try{render()}catch(_){}})}
function setupStatusRow(label,ok,txt){return `<div class="row" style="justify-content:space-between;padding:4px 0"><span>${label}</span><span><span class="c ${ok?'ok':'warn'}">${txt}</span></span></div>`}
function setupStatusCard(){
  const u=hrUser();if(!u||!(u.role==='Owner'||u.role==='Full access'))return '';
  if(!SETUP_STATUS&&!SETUP_STATUS_LOADING&&!SETUP_STATUS_ERROR)setupStatusLoad();
  if(SETUP_STATUS_LOADING)return `<div class="card mb"><h3>Setup status</h3><div class="muted" style="font-size:12.5px">Loading…</div></div>`;
  if(SETUP_STATUS_ERROR)return `<div class="card mb"><h3>Setup status</h3><div class="muted" style="font-size:12.5px">${SETUP_STATUS_ERROR} · <a onclick="setupStatusLoad()">Retry</a></div></div>`;
  if(!SETUP_STATUS)return '';
  const s=SETUP_STATUS;
  return `<div class="card mb"><div class="hd"><div><h3>Setup status</h3><div class="sub">Before trusting real punches · as of ${fd(s.date)}</div></div></div>
    ${setupStatusRow('Office locations',s.officeLocations.ok,s.officeLocations.count+' set')}
    ${setupStatusRow('Face registration',s.faces.totalActive>0&&s.faces.registered===s.faces.totalActive,s.faces.registered+'/'+s.faces.totalActive+' active employees')}
    ${setupStatusRow('Shift assignment',s.shiftAssignments.totalActive>0&&s.shiftAssignments.assigned===s.shiftAssignments.totalActive,s.shiftAssignments.assigned+'/'+s.shiftAssignments.totalActive+' active employees')}
    ${setupStatusRow('Leave opening balance',s.leaveOpeningBalance.totalActive>0&&s.leaveOpeningBalance.set===s.leaveOpeningBalance.totalActive,s.leaveOpeningBalance.set+'/'+s.leaveOpeningBalance.totalActive+' active employees')}
  </div>`}
function hubHTML(){let h='<div class="ap-hub">'+setupStatusCard(),g='',first=true;NAV_C.forEach(n=>{if(n.g)g=n.g;if(!canSee(n.id))return;if(n.g||first){h+=`<div class="wf-dash-section-label">${g.toUpperCase()}</div>`;first=false}const b=badgeN(n.id);
  h+=`<button type="button" class="wf-hub-tile wf-hub-tile--compact" style="margin-top:10px" data-ap-page="${n.id}" onclick="go('${n.id}')"><span class="wf-hub-tile-icon comms">${ico(IC[n.id]||IC.hrdash)}</span><span class="wf-hub-tile-main"><span class="wf-hub-tile-title">${n.l}</span><span class="wf-hub-tile-sub">${HUB_DESC[n.id]||n.sub}</span></span><span class="wf-hub-tile-end">${b?`<span class="wf-hub-tile-badge wi-count-badge danger">${b}</span>`:''}${WI_SVG.chev}</span></button>`});return h+'</div>'}
function wiBack(){if(S.view==='hub')toast('Back to Dashboard (WI)');else go('hub')}
function wiDrawer(open){const bd=$('#wiBd'),dr=$('#wiDr');if(!bd)return;bd.hidden=!open;dr.hidden=!open;$('#menuBtnAP')&&$('#menuBtnAP').setAttribute('aria-expanded',open?'true':'false')}
function wiMenu(v){wiDrawer(false);if(v==='attendancePayroll'){go('hub');return}toast(WI_MENU.find(x=>x[0]===v)[1]+' — existing WI section')}
function renderWI(){document.body.classList.add('wi');$('.main').classList.add('wf-shell');const u=hrUser();const ok=u&&u.active;
 if(ok&&S.view!=='hub'&&!(NAV_C.some(n=>n.id===S.view)&&canSee(S.view)))S.view='hub';
 if(!EMBEDDED){
 const w=$('#wih');w.className='wih wf-topbar';w.id='wih';
 w.innerHTML=`<div class="wf-brand"><button class="wf-icon-btn" id="menuBtnAP" title="Menu" aria-label="Open menu" aria-expanded="false" onclick="wiDrawer(true)">${WI_SVG.menu}</button><h1 class="wf-wordmark">Workforce<span>Intelligence</span></h1></div><div class="wf-topbar-actions"><button class="wf-icon-btn" title="Refresh" aria-label="Refresh" onclick="restore();render();toast('Refreshed')">${WI_SVG.refresh}</button><button class="wf-ai-btn" title="HR Assistant (AI agent)" aria-label="HR Assistant (AI agent)" onclick="toast('SUBH · HR Assistant')">${WI_SVG.bot}</button><button class="wf-avatar" title="${u?u.name+' · '+u.role:''}" onclick="signInSheet()">${ini(u?u.name:'?').slice(0,2)}</button></div>`;
 let layer=$('#wiLayer');if(!layer){layer=document.createElement('div');layer.id='wiLayer';document.body.appendChild(layer)}
 layer.innerHTML=`<div class="wf-drawer-backdrop" id="wiBd" hidden onclick="wiDrawer(false)"></div><nav class="wf-drawer" id="wiDr" hidden><div class="wf-drawer-head"><button class="wf-avatar lg">${ini(u?u.name:'?').slice(0,2)}</button><div class="wf-drawer-name">${u?u.name:'—'}</div><div class="wf-drawer-email">${u?u.email:S.hrEmail}</div></div>${WI_MENU.map(m=>`<button class="wf-drawer-item" data-view="${m[0]}" aria-pressed="${m[0]==='attendancePayroll'}" onclick="wiMenu('${m[0]}')">${ico(m[2],18)}${m[1]}${m[0]==='attendancePayroll'&&badgeN('hrleave')+badgeN('hrwfh')+badgeN('access')?`<span class="wi-count-badge danger" style="margin-left:auto">${badgeN('hrleave')+badgeN('hrwfh')+badgeN('access')}</span>`:''}</button>`).join('')}<div class="wf-drawer-spacer"></div><div class="wf-drawer-divider"></div><button class="wf-drawer-item danger" onclick="wiDrawer(false);toast('Logout — existing WI action')">${WI_SVG.logout}Logout</button></nav>`;
 }
 const cur=S.view==='hub'?{l:'Attendance & Payroll'}:NAV_C.find(n=>n.id===S.view);
 if(EMBEDDED)document.body.classList.add('embedded');
 const cyc_=['payroll','reports'].includes(S.view)?`<div style="margin:-6px 0 14px"><select class="inp" style="width:100%;max-width:340px" onchange="S.cycle=this.value;render()">${CYCLES.map(c=>`<option value="${c.key}" ${c.key===S.cycle?'selected':''}>${c.label.replace(' cycle','')}</option>`).join('')}</select></div>`:'';
 $('#view').innerHTML=`<section class="wf-view" id="attendancePayrollView"><div class="wf-page-head"><button class="wf-icon-btn" data-back aria-label="Back" onclick="wiBack()">${WI_SVG.back}</button><h2>${ok?cur.l:'Attendance & Payroll'}</h2></div>${ok?cyc_:''}`+(!ok?V.noaccess():S.view==='hub'?hubHTML():V[S.view]())+'</section>';
 if(S.view==='access'&&$('#oprev'))odaPrev();
 // WI embed bridge (see the block near EMBEDDED above) - every render
 // reports the current title/hub-state and content height; the FIRST
 // successful render also tells the parent it's safe to reveal the
 // iframe (parent was showing its own loading skeleton until then).
 apPostEmbed({type:'ap-embed-nav',atHub:S.view==='hub',title:ok?cur.l:'Attendance & Payroll'});
 apPostHeight();
 if(!EMBED_READY_SENT){EMBED_READY_SENT=true;apPostEmbed({type:'ap-embed-ready'})}}
const EMBEDDED=(()=>{try{return new URLSearchParams(location.search).get('embedded')==='1'}catch(_){return false}})();
// WI native embed bridge (2026-12, live-bug fix - A&P must behave as a
// real WI section inside WI's own shell, not a separate page) - same-
// origin postMessage only, active only when APP==='console'&&EMBEDDED
// (the standalone console-preview page and the ESS employee app are both
// completely untouched - EMBEDDED there is either false or unused).
// Height is relayed so the PARENT (workforce.js) can size the iframe to
// exactly this document's content, so the page has ONE scrollbar (WI's
// own) - never a nested one in here. The parent's own scroll position is
// relayed back because .modal/.toast are position:fixed, which inside a
// content-height-sized iframe would pin to the wrong place (the iframe's
// own huge box, not wherever the user is actually scrolled to in WI) -
// apPositionModal/apPositionToast below reposition them to track it.
let EMBED_VIEWPORT={scrollY:0,innerHeight:(typeof window!=='undefined'?window.innerHeight:800)};
let EMBED_READY_SENT=false;
function apPostEmbed(msg){if(!(APP==='console'&&EMBEDDED))return;if(window.parent===window)return;try{window.parent.postMessage(Object.assign({source:'ap-embed'},msg),location.origin)}catch(_){}}
function apPostHeight(){apPostEmbed({type:'ap-embed-resize',height:document.documentElement.scrollHeight})}
function apPositionModal(){if(!(APP==='console'&&EMBEDDED))return;const m=$('#modal');if(!m)return;m.style.top=EMBED_VIEWPORT.scrollY+'px';m.style.height=EMBED_VIEWPORT.innerHeight+'px'}
function apPositionToast(){if(!(APP==='console'&&EMBEDDED))return;const t=$('#toast');if(!t)return;t.style.top=(EMBED_VIEWPORT.scrollY+EMBED_VIEWPORT.innerHeight-70)+'px';t.style.bottom='auto'}
if(APP==='console'&&EMBEDDED){
 window.addEventListener('message',e=>{
  if(e.origin!==location.origin||!e.data||e.data.source!=='wi-ap-embed')return;
  if(e.data.type==='viewport'){EMBED_VIEWPORT={scrollY:e.data.scrollY||0,innerHeight:e.data.innerHeight||window.innerHeight};
   if(!$('#modal').classList.contains('hidden'))apPositionModal();
   apPositionToast()}
  else if(e.data.type==='go-hub'){go('hub')}
 });
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>apPostHeight()).observe(document.body);
}
function render(){
 if(APP==='console'){renderWI();return}
 if(APP==='ess'&&S.role==='mgr'&&!hasMgr(ME))S.role='emp';
 const noAcc=APP==='console'&&!(hrUser()&&hrUser().active);
 if(!noAcc&&!NAV.find(n=>n.id===S.view&&navOK(n)))S.view=(NAV.find(navOK)||{id:'noaccess'}).id;
 const R=allReq();const pend=S.role==='mgr'?R.filter(r=>r.status==='Pending'&&inTeam(r.emp)).length:0;
 let h='';if(APP==='console')h+=`<div class="grp">Workforce Intelligence</div>${WI_MODS.map(m=>`<a class="wim" onclick="toast('${m} — existing WI module')"><i>·</i>${m}</a>`).join('')}`;
 let lastG='',shown='';if(!noAcc)NAV.forEach(n=>{if(n.g)lastG=n.g;if(!navOK(n))return;if(shown!==lastG){h+=`<div class="grp">${lastG}</div>`;shown=lastG}h+=`<a class="${S.view===n.id?'on':''}" onclick="go('${n.id}')"><i>${n.i}</i>${n.l}${n.id==='team'&&pend?`<span class="badge">${pend}</span>`:''}${APP==='console'?badgeFor(n.id):''}</a>`});
 $('#nav').innerHTML=h;const cur=noAcc?{l:'Attendance & Payroll',sub:''}:NAV.find(n=>n.id===S.view);
 $('#title').innerHTML=`${(isM()&&(S.view==='dashboard'||S.view==='mgrhome'))?'Alcove <span class="g">AttendX</span>':cur.l}<small>${roleLine()}</small>`;
 $('#cycleSel').style.display=APP==='ess'?'none':'';$('#cycleSel').innerHTML=CYCLES.map(c=>`<option value="${c.key}" ${c.key===S.cycle?'selected':''}>${c.label}</option>`).join('');
 const nm=APP==='console'?(hrUser()||{name:'?'}).name:emp(ME).name;$('#uname').textContent=nm;$('#urole').textContent=APP==='console'?((hrUser()||{}).email||S.hrEmail):ME+' · '+emp(ME).dept;
 // ESS LIVE POLISH item 4 (2026-12) - header avatar shows the real photo
 // (once one is set) instead of initials, ESS only; console is unchanged.
 $('#uav').innerHTML=APP==='ess'?avatarInnerHTML(ME,nm):ini(nm);
 $('#view').innerHTML=noAcc?V.noaccess():(APP==='ess'&&['attendance','card','analytics','payslip','leave','reportees'].includes(S.view)?cycleBar():'')+V[S.view]();if(S.view==='leave')lvPrev();if(S.view==='access'&&$('#oprev'))odaPrev();
 // 3-way merge (2026-12, rebase onto bf9eae9) - FAB onclick branches to
 // mgrFabSheet() in manager mode (feature/manager-panel) AND the
 // ApPush.onRender() hook below (feature/push-notifications) are both
 // additive and independent of each other; combined here, neither changed.
 const bn=APP==='console'?BN.hr.filter(x=>!x||x[0]==='more'||canSee(x[0])):BN[S.role];$('#bnav').innerHTML=noAcc?'':bn.map(x=>x?`<a data-v="${x[0]}" class="${S.view===x[0]||(x[0]==='more'&&!bn.some(y=>y&&y[0]===S.view))?'on':''}" onclick="${x[0]==='more'?'moreSheet()':`go('${x[0]}')`}"><i>${x[1]}</i>${x[2]}${x[0]==='team'&&pend?`<span class="bd">${pend}</span>`:''}${APP==='console'?(n=>n?`<span class="bd">${n}</span>`:'')(badgeN(x[0])):''}</a>`:`<div class="fabw"><button class="fab" onclick="${APP==='console'?'hrQuickSheet()':(S.role==='mgr'?'mgrFabSheet()':'applySheet()')}" aria-label="Actions"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button></div>`).join('');
 // AttendX Web Push PWA (2026-12, feature/push-notifications) - a single,
 // tiny additive hook INSIDE render() itself (never a change to any
 // existing line above - push-client.js, its own separate file loaded
 // after this engine script, owns everything about what happens here).
 // Must be inside the function body (not after its closing brace) so it
 // actually re-runs every time render() is called again, not just once at
 // initial script load - caught by this round's own Playwright suite
 // (check-attendx-push-ui.js), which failed until this was fixed.
 if(window.ApPush&&window.ApPush.onRender)try{window.ApPush.onRender()}catch(_){}
}
/* ESS LIVE POLISH item 5 (2026-12) - bottom-nav icon size reverted to the
   ORIGINAL 22x22 (all four, including Home - its own separate smaller size
   is removed too) from before commit 68a2a54 shrank them to 19/20/20/20,
   per direct instruction + git history (`git show 68a2a54`). No other
   change on this line. */
/* ESS LIVE POLISH item 8 (2026-12, direct instruction) - Home icon SHAPE
   only, to match the manager panel's own Home icon (a simple house
   outline). Only the <path> d-attribute below changed (M3 10.5 12 3l9
   7.5V21H3z -> M3 11l9-8 9 8M5 10v10h14V10) - viewBox/width/height/fill/
   stroke/stroke-width/stroke-linecap/stroke-linejoin/label ("Home") and
   every other bottom-nav icon (Attendance/Leave-WFH/More) + the center
   "+" FAB are all untouched. */
const BN={emp:[['dashboard','<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8M5 10v10h14V10"/></svg>','Home'],['attendance','<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>','Attendance'],null,['leave','<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>','Leave/WFH'],['more','<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>','More']],
 mgr:[['mgrhome','<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8M5 10v10h14V10"/></svg>','Home'],['mgrboard','<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="7" r="3"/><circle cx="17" cy="9" r="2.3"/><path d="M3.5 20c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5M15 20c0-2.3 1.7-4.2 4-4.6"/></svg>','Team'],null,['team','<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 12l2 2 4-4"/><rect x="3" y="3" width="18" height="18" rx="2"/></svg>','Approvals'],['more','<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>','More']],
 hr:[['hrdash','⌂','Home'],['hrleave','✈','Leave'],null,['access','🧭','Outdoor'],['more','☰','More']]};
const badgeN=id=>id==='hrleave'?LEAVES.filter(l=>l.type!=='WFH'&&isPend(l.status)).length:id==='hrwfh'?LEAVES.filter(l=>l.type==='WFH'&&isPend(l.status)).length:id==='access'?ODR.filter(r=>r.status==='Pending').length:id==='flaggedPunches'?SFACE_UNDER_REVIEW_COUNT:0;
const badgeFor=id=>{const n=badgeN(id);return n?`<span class="badge">${n}</span>`:''};
// ESS MANAGER PANEL (2026-12) - setRole is the one place the Employee<->Manager
// switch actually happens. It is a pure in-SPA state change (S.role/S.view),
// never a reload/redirect - section A's "single most important functional
// requirement". A history.pushState entry is added (not a real navigation,
// just a state marker) so the phone/browser back button can reverse the
// switch via the popstate listener registered near the bottom of this file,
// without ever causing a real page load.
function setRole(r,fromPop){if(r===S.role)return;if(r==='mgr'&&!hasMgr(ME)){toast('Manager access is not enabled for you');return}
 const prevRole=S.role;S.role=r;S.view={emp:'dashboard',mgr:'mgrhome'}[r];closeM();
 document.body.classList.add('mgr-switch-out');
 setTimeout(()=>{render();window.scrollTo(0,0);document.body.classList.remove('mgr-switch-out');document.body.classList.add('mgr-switch-in');setTimeout(()=>document.body.classList.remove('mgr-switch-in'),320)},prevRole?170:0);
 if(!fromPop){try{history.pushState({axRole:r},'','')}catch(e){}}
 toast('Switched to '+{emp:'Employee',mgr:'Manager'}[r]+' view');
 // Manager mode: stale-while-revalidate - cached MGRC.data (if any, from the
 // background prefetch that already ran after Employee Home's own render)
 // shows instantly; a background refresh still runs regardless so the data
 // never goes stale while the manager keeps using the app.
 // Notifications prefs are deliberately NOT loaded here (2026-12, coordinator
 // decision) - the toggle UI is hidden until a separate push-notifications
 // build wires a real delivery mechanism; loading them now would have no
 // visible effect and would just be an extra unused fetch.
 if(r==='mgr'){mgrPrefetch();mgrPrefetchCompOff()}
}
// ESS LIVE POLISH item 4 (2026-12) - header avatar tap opens the profile-
// photo sheet directly (ESS only); the full profile/more sheet (essMore)
// stays reachable exactly as before via the bottom-nav "More" tab, so no
// existing navigation path is removed. Console (HR demo) is unchanged.
// ESS LIVE POLISH item 4 (2026-12, Owner decision #2) - added
// &&POLICY.photoEnabled to both conditions below: with the flag off, ESS
// collapses back to the exact original (pre-item 4) avatar-tap behaviour
// (moreSheet() on mobile - isM() - exactly like every other role/APP, the
// demo "sign in as another user" title on desktop).
$('#uav').onclick=()=>{if(APP==='ess'&&POLICY.photoEnabled)essPhotoSheet();else if(isM())moreSheet();else signInSheet()};document.querySelector('.chipu').style.cursor='pointer';document.querySelector('.chipu').title=(APP==='ess'&&POLICY.photoEnabled)?'Change profile photo':'Demo: sign in as another user';$('.chipu .nm').onclick=()=>signInSheet();
restore();if(!emp(ME))ME='ALC1042';
if(APP==='console'){document.title='Workforce Intelligence · Attendance & Payroll';document.querySelector('.brand').innerHTML='<b>Workforce <span>Intelligence</span></b><small>Attendance & Payroll · HR control</small>';S.view='hub';S.role='hr'}
else{document.title='AttendX · Alcove Employee App'}
if(APP==='ess')setTimeout(()=>{if(FACES[ME]&&!FACES[ME].demo&&window.isSecureContext)faceLoad();
 /* PUNCH SPEED (2026-12, direct instruction) - continuous GPS watch (3c)
    instead of a one-shot idle fix, so getLoc() has a recent fix already
    in hand at punch time; same "only if permission already granted"
    guard as before (never prompts early). Cache-first SW for the
    face-api model/script CDN fetches (3a) - scoped to that one origin
    only, see public/px-sw.js's own header; registration failure (older
    browser, no HTTPS in some embedded viewer) is silently ignored, the
    app works identically either way, just without the warm cache. */
 try{navigator.permissions&&navigator.permissions.query({name:'geolocation'}).then(q=>{if(q.state==='granted')startGpsWatch()}).catch(()=>{})}catch(_){}
 try{if('serviceWorker' in navigator&&window.isSecureContext)navigator.serviceWorker.register('/px-sw.js').catch(()=>{})}catch(_){}},1500);
window.addEventListener('storage',e=>{if(e.key&&e.key.startsWith('attendx_')&&e.key!=='attendx_me'&&e.key!=='attendx_hruser'){if(e.key==='attendx_faces'){try{FACES=JSON.parse(e.newValue||'{}')}catch(_){}}restore();render()}});
if(MQ.addEventListener)MQ.addEventListener('change',()=>{closeM();render()});else if(MQ.addListener)MQ.addListener(()=>{closeM();render()});
render();
// MANAGER PANEL (2026-12) - section A: once the signed-in user is a manager
// (hasMgr(ME) - the "effective approver for >=1 employee" check, reusing
// the same existing HOD/override-aware function V.org/V.team already rely
// on), prefetch the manager bootstrap bundle/data in the BACKGROUND, AFTER
// the employee Home has already rendered above (never blocking first
// paint) - so tapping "⇄ Manager" later shows real data instantly via
// MGRC's stale-while-revalidate cache instead of a cold fetch + skeleton.
if(APP==='ess'&&hasMgr(ME))setTimeout(()=>{mgrPrefetch();mgrPrefetchCompOff()},400);
// Phone/browser back button reverses the Employee<->Manager switch - a pure
// in-SPA state change via setRole (never a real page navigation/reload).
// setRole's own pushState call is the only history entry this app ever
// creates, so a popped state carrying {axRole:'mgr'} means "go forward into
// Manager", anything else (including the page's own initial, pre-push
// state) means "back to Employee" - matching the only two real app states
// this mechanism needs to arbitrate between.
if(APP==='ess')window.addEventListener('popstate',e=>{
 const want=(e.state&&e.state.axRole==='mgr')?'mgr':'emp';
 if(want==='mgr'&&!hasMgr(ME))return;
 if(want!==S.role)setRole(want,true);
});
