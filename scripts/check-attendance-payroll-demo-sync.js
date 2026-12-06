// AttendX "copy, don't rebuild" - demo SYNC guard (direct instruction,
// 2026-12). docs/attendance-payroll/Alcove_AttendX_Employee_App.html is the
// SOURCE OF TRUTH the owner edits directly; public/attendx-demo/demo.css and
// demo-engine.js are extracted, byte-for-byte copies of it served to real
// employees (see apBridgeService.js's own header for why server-side
// templating, not a client bridge, was chosen). Whenever the owner updates
// the source file, our copies must be re-synced to match EXACTLY - except
// for the small set of already-approved, already-documented exceptions
// (PROGRESS_REPORT.md's "Demo JS changes" list): saveSites/saveOdr/saveOda's
// declaration style (const arrow -> function, body byte-identical) and
// confirmPunch/faceLoop's match-decision block (SECURITY-FIRST). This suite
// re-derives our copies FROM the current source file by applying those exact,
// documented patches, then asserts byte-for-byte equality against what's
// actually committed - so ANY other, unaccounted drift (a forgotten sync, or
// an undocumented hand-edit of our own copies) fails loudly here, instead of
// silently diverging. Fully deterministic, zero real API calls, zero
// filesystem writes. Run with
// `node scripts/check-attendance-payroll-demo-sync.js`.
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

const SOURCE_PATH = path.join(__dirname, '..', 'docs', 'attendance-payroll', 'Alcove_AttendX_Employee_App.html');
const CSS_PATH = path.join(__dirname, '..', 'public', 'attendx-demo', 'demo.css');
const ENGINE_PATH = path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js');

function main() {
  if (!fs.existsSync(SOURCE_PATH)) {
    console.log('[skip] source demo file not present in this checkout (' + SOURCE_PATH + ') - nothing to sync-check');
    console.log('\n0 passed, 0 failed');
    return;
  }
  const source = fs.readFileSync(SOURCE_PATH, 'utf8');
  const ourCss = fs.readFileSync(CSS_PATH, 'utf8');
  const ourEngine = fs.readFileSync(ENGINE_PATH, 'utf8');

  const styleMatch = source.match(/<style>([\s\S]*?)<\/style>/);
  check('source file has a <style> block to extract', !!styleMatch);
  if (styleMatch) {
    const sourceCss = styleMatch[1].replace(/^\n/, '');
    check('demo.css is byte-for-byte identical to the source file\'s own <style> block (no undocumented drift)', sourceCss === ourCss);
  }

  const scriptMatches = [...source.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  check('source file has exactly one bare <script> block to extract', scriptMatches.length === 1);
  if (scriptMatches.length === 1) {
    let sourceEngine = scriptMatches[0][1].replace(/^\n/, '');

    // Apply the exact, documented patches (PROGRESS_REPORT.md "Demo JS changes") -
    // anything that doesn't match these EXACT source strings fails loudly below,
    // rather than this script silently no-op-ing a stale patch.
        const patches = [
      ["const saveSites=()=>{try{localStorage.setItem('attendx_sites',JSON.stringify(SITES))}catch(_){}};",
        "function saveSites(){try{localStorage.setItem('attendx_sites',JSON.stringify(SITES))}catch(_){}}"],
      ["const saveOdr=()=>{try{localStorage.setItem('attendx_odr',JSON.stringify(ODR))}catch(_){}};",
        "function saveOdr(){try{localStorage.setItem('attendx_odr',JSON.stringify(ODR))}catch(_){}}"],
      ["const saveOda=()=>{try{localStorage.setItem('attendx_oda',JSON.stringify(ODA))}catch(_){}};",
        "function saveOda(){try{localStorage.setItem('attendx_oda',JSON.stringify(ODA))}catch(_){}}"],
      [" /* liveness: blink or slight head turn across frames */\n const L=fLive(r.landmarks),lv=CAM.live;lv.n++;lv.eMax=Math.max(lv.eMax,L.E);lv.eMin=Math.min(lv.eMin,L.E);lv.yMin=Math.min(lv.yMin,L.yaw);lv.yMax=Math.max(lv.yMax,L.yaw);\n if(!lv.ok&&POLICY.faceLive==='blink'&&lv.n>=3&&((lv.eMax>0&&lv.eMin<lv.eMax*.72)||(lv.yMax-lv.yMin)>.12)){lv.ok=true}\n /* automatic: no user action — the live face must match again on a following frame (rejects one-off false matches) */\n if(!lv.ok&&POLICY.faceLive!=='blink'&&CAM.match&&lv.n>CAM.mn&&fDist(r.descriptor,FACES[ME].d)<faceTh()){lv.ok=true}\n /* match */\n if(!CAM.match){CAM.tries++;const me=FACES[ME];const d=fDist(r.descriptor,me.d);const oth=fNearestOther(r.descriptor,ME);\n  if(oth&&oth.d<d&&oth.d<faceTh()){st.textContent='⚠ Face does not match '+emp(ME).name.split(' ')[0];ring.className='fring bad';fStep('fs1','bad');\n   if(CAM.tries===6)log(`Face punch ${CAM.type} rejected for ${ME} — face is closer to another registered employee`,'System')}\n  else if(d<faceTh()){CAM.match={d,score:fScore(d),ms:Math.round(performance.now()-CAM.t0)};CAM.mn=lv.n;fStep('fs1','ok')}\n  else{st.textContent='Face not matching — look straight, good light';ring.className='fring warn';\n   if(CAM.tries===40){log(`Face punch ${CAM.type} failed for ${ME} — no match after repeated attempts`,'System');$('#pbtns').innerHTML=`<button class=\"btn p\" onclick=\"punchSheet('${CAM.type}')\">↻ Try again</button><button class=\"btn\" onclick=\"closeM()\">Cancel</button>`}}}\n if(CAM.match){ring.className='fring ok';if(lv.ok){fStep('fs2','ok')}else{st.textContent='✓ '+emp(ME).name.split(' ')[0]+(POLICY.faceLive==='blink'?' · blink once':' · hold still');fStep('fs2','wait')}}",
        " /* liveness: blink or slight head turn across frames */\n const L=fLive(r.landmarks),lv=CAM.live;lv.n++;lv.eMax=Math.max(lv.eMax,L.E);lv.eMin=Math.min(lv.eMin,L.E);lv.yMin=Math.min(lv.yMin,L.yaw);lv.yMax=Math.max(lv.yMax,L.yaw);\n if(!lv.ok&&POLICY.faceLive==='blink'&&lv.n>=3&&((lv.eMax>0&&lv.eMin<lv.eMax*.72)||(lv.yMax-lv.yMin)>.12)){lv.ok=true}\n /* automatic - SECURITY-FIRST (direct instruction): no local FACES[ME].d check (never bridged to the\n    client, by design). Captures a SECOND live descriptor on a later frame instead of re-checking distance\n    locally - confirmPunch sends BOTH descriptors to the server, which verifies both against the real\n    stored template (see punchService.js's own livenessMode==='auto' branch). */\n if(!lv.ok&&POLICY.faceLive!=='blink'&&CAM.match&&lv.n>CAM.mn){CAM.match.descriptor2=Array.from(r.descriptor);lv.ok=true}\n /* match - SECURITY-FIRST (direct instruction): identity is verified server-side in confirmPunch(),\n    never locally against FACES[ME].d (never bridged to the client at all, by design - see\n    apBridgeService.buildFaces). This frame-quality capture only records a live descriptor to send. */\n if(!CAM.match){CAM.match={descriptor:Array.from(r.descriptor),ms:Math.round(performance.now()-CAM.t0)};CAM.mn=lv.n;fStep('fs1','ok')}\n if(CAM.match){ring.className='fring ok';if(lv.ok){fStep('fs2','ok')}else{st.textContent='✓ '+emp(ME).name.split(' ')[0]+(POLICY.faceLive==='blink'?' · blink once':' · hold still');fStep('fs2','wait')}}"],
      ["function confirmPunch(){if(!CAM.match||!CAM.pos)return;const now=new Date();const m=CAM.match;\n const st=todayState(ME);const p={id:Date.now(),emp:ME,type:CAM.type,date:ymd(now),sd:CAM.type==='OUT'&&st.open?st.sd:ymd(now),ts:now.toISOString(),lat:CAM.pos.lat,lng:CAM.pos.lng,acc:CAM.pos.acc,dist:CAM.pos.dist,inside:CAM.pos.inside,wfh:CAM.pos.wfh,mode:CAM.pos.mode,odaId:CAM.pos.odaId,duty:CAM.pos.duty,site:CAM.pos.site,\n  face:{score:m.score,dist:+m.d.toFixed(3),ms:m.ms,live:POLICY.faceLive==='off'?'off':POLICY.faceLive==='blink'?'blink passed':'auto passed',demo:!!m.demo},device:(navigator.userAgentData&&navigator.userAgentData.mobile)||/Mobi|Android|iPhone/.test(navigator.userAgent)?'Mobile':'Desktop',src:'Face match + GPS'};\n CAM.snap=fvSnap();stopCam();PUNCHES.push(p);savePunches();\n log(`Punch ${p.type} ${ME} · ${now.toLocaleTimeString('en-IN')} · face match ${m.score}% in ${m.ms} ms${m.demo?' (DEMO simulation)':''} · ${p.lat.toFixed(4)},${p.lng.toFixed(4)} ±${p.acc}m · ${p.mode==='OUTDOOR'?'OUTDOOR DUTY ('+p.duty+')':p.wfh?'WFH':'office: '+p.site} · ${p.device}`,emp(ME).name);\n fvSuccess(p,now);setTimeout(()=>{closeM();toast(`Punch ${p.type} marked at ${tStr(p.ts)} · face ${m.score}%`);render()},2200)}",
        "// SECURITY-FIRST (direct instruction): UI/animation/text/flow stay demo-identical, but the punch is\n// only ever saved once the server has independently verified the face descriptor distance against the\n// stored template (POLICY.faceTh), liveness, GPS geofence and server clock - confirmPunch never trusts\n// a locally-computed match. In 'auto' liveness mode, a SECOND live descriptor (captured on a later\n// frame, see faceLoop's own liveness block) is sent alongside the first - the server verifies BOTH\n// independently (see punchService.js), since the real stored template is never bridged to the client to\n// re-check locally. The one exception is the DEMO-ONLY \"simulate match\" button (demoFace(), gated to\n// AP_LOCAL_STORE via POLICY.demoMode - see apBridgeService), whose CAM.match carries demo:true and has\n// no real descriptor to verify - that path is left exactly as it was, synchronous and local.\nasync function confirmPunch(){if(!CAM.match||!CAM.pos)return;const m=CAM.match;\n if(m.demo){\n  const now=new Date();const st=todayState(ME);const p={id:Date.now(),emp:ME,type:CAM.type,date:ymd(now),sd:CAM.type==='OUT'&&st.open?st.sd:ymd(now),ts:now.toISOString(),lat:CAM.pos.lat,lng:CAM.pos.lng,acc:CAM.pos.acc,dist:CAM.pos.dist,inside:CAM.pos.inside,wfh:CAM.pos.wfh,mode:CAM.pos.mode,odaId:CAM.pos.odaId,duty:CAM.pos.duty,site:CAM.pos.site,\n   face:{score:m.score,dist:+m.d.toFixed(3),ms:m.ms,live:POLICY.faceLive==='off'?'off':POLICY.faceLive==='blink'?'blink passed':'auto passed',demo:true},device:(navigator.userAgentData&&navigator.userAgentData.mobile)||/Mobi|Android|iPhone/.test(navigator.userAgent)?'Mobile':'Desktop',src:'Face match + GPS'};\n  CAM.snap=fvSnap();stopCam();PUNCHES.push(p);savePunches();\n  log(`Punch ${p.type} ${ME} · ${now.toLocaleTimeString('en-IN')} · face match ${m.score}% in ${m.ms} ms (DEMO simulation) · ${p.lat.toFixed(4)},${p.lng.toFixed(4)} ±${p.acc}m · ${p.mode==='OUTDOOR'?'OUTDOOR DUTY ('+p.duty+')':p.wfh?'WFH':'office: '+p.site} · ${p.device}`,emp(ME).name);\n  fvSuccess(p,now);setTimeout(()=>{closeM();toast(`Punch ${p.type} marked at ${tStr(p.ts)} · face ${m.score}%`);render()},2200);\n  return}\n CAM.snap=fvSnap();stopCam();\n let result;\n try{const res=await fetch('/api/attendx/punch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:CAM.type,lat:CAM.pos.lat,lng:CAM.pos.lng,accuracyM:CAM.pos.acc,faceDescriptor:m.descriptor,faceDescriptor2:m.descriptor2||null,livenessPassed:CAM.live.ok,clientTimestamp:new Date().toISOString()})});result=await res.json()}\n catch(e){result={ok:false,error:'Could not reach the server — check connection and retry.'}}\n if(!result||!result.ok){CAM.match=null;CAM.done=false;const ring=$('#fring');if(ring)ring.className='fring bad';\n  const st=$('#fvst');if(st){st.className='fvst bad';st.innerHTML=`<span class=\"fvdot\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"#dc2626\" stroke-width=\"3\" stroke-linecap=\"round\"><path d=\"M7 7l10 10M17 7L7 17\"/></svg></span><b>${(result&&result.error)||'Verification failed'}</b>`}\n  const b=$('#pbtns');if(b)b.innerHTML=`<button class=\"btn p\" onclick=\"punchSheet('${CAM.type}')\">↻ Try again</button><button class=\"btn\" onclick=\"closeM()\">Cancel</button>`;\n  return}\n const r=result.record;const now=new Date(r.serverTs);\n const p={id:r.id,emp:ME,type:r.type,date:ymd(now),sd:r.shiftDate,ts:now.toISOString(),lat:r.lat,lng:r.lng,acc:r.accuracyM,dist:r.distanceM,inside:r.mode==='OFFICE',wfh:r.mode==='WFH',mode:r.mode,odaId:r.outdoorAccessId,duty:r.duty,site:r.site,\n  face:{score:r.face.score,dist:r.face.dist,ms:m.ms,live:r.face.live,demo:false},device:(navigator.userAgentData&&navigator.userAgentData.mobile)||/Mobi|Android|iPhone/.test(navigator.userAgent)?'Mobile':'Desktop',src:'Face match + GPS'};\n PUNCHES.push(p);savePunches();\n log(`Punch ${p.type} ${ME} · ${now.toLocaleTimeString('en-IN')} · face match ${p.face.score}% · ${p.lat.toFixed(4)},${p.lng.toFixed(4)} ±${p.acc}m · ${p.mode==='OUTDOOR'?'OUTDOOR DUTY ('+p.duty+')':p.wfh?'WFH':'office: '+p.site} · ${p.device}`,emp(ME).name);\n fvSuccess(p,now);setTimeout(()=>{closeM();toast(`Punch ${p.type} marked at ${tStr(p.ts)} · face ${p.face.score}%`);render()},2200)}"]
    ];

    patches.forEach(([from, to], i) => {
      check('approved patch #' + (i + 1) + ' own anchor text is still present, byte-for-byte, in the current source file (a stale/rewritten anchor must fail loudly, not silently no-op)', sourceEngine.includes(from));
      sourceEngine = sourceEngine.split(from).join(to);
    });

    check('after applying every approved, documented patch, demo-engine.js is byte-for-byte identical to the source file (no undocumented drift)', sourceEngine === ourEngine);
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main();
process.exit(fail ? 1 : 0);
