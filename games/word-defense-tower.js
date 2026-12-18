// word-defense-tower.js — 原 word-defense-tower.html 的 inline module 抽出至此（邏輯未改，僅 ./shared/ 改為 ../shared/）。
// 資源路徑（document/、characters/ 等）皆相對頁面根目錄，與本檔位置無關。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getDatabase, ref, set, update, get, onValue, serverTimestamp, onDisconnect, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js";
import { FIREBASE_CONFIG } from '../shared/firebase-config.js';
import { loadDocumentBank as loadBankShared } from '../shared/wordbank.js';
import { speakEnglish } from '../shared/utils.js';
import { foldCards } from '../shared/cardfold.js';

// 說明／資訊卡片：各卡獨立的收合鈕（狀態會記住）；既有 COLLAPSIBLE_PANELS 的小卡不受影響
foldCards('#controls-hint');

// 設定集中於 shared/firebase-config.js（原內嵌 apiKey 已失效，Google 回「API key not valid」，已修正）
let db=null;
try{ db=getDatabase(initializeApp(FIREBASE_CONFIG)); }catch(e){ console.error('Firebase 初始化失敗',e); }

const MAX_PLAYERS=5;
function towerMaxHp(){ return (G.wave&&G.wave.maxHp)?G.wave.maxHp:(G.mode==='local'?5:10); } // 耐久以單位計：單機 5 單位、多人 10 單位
const PALETTE=['#ff5da2','#38bdf8','#ffd93d','#6bcb77','#9b5de5','#ff8c42'];
const ROUTE_COLORS=[0x4ade80,0x38bdf8,0xf472b6];
const FALLBACK_WORDS=[['cat','貓'],['dog','狗'],['bird','鳥'],['fish','魚'],['apple','蘋果'],['water','水'],['happy','開心的'],['tiger','老虎'],['panda','熊貓'],['rabbit','兔子'],['banana','香蕉'],['orange','橘子'],['school','學校'],['teacher','老師'],['friend','朋友'],['summer','夏天'],['winter','冬天'],['mountain','山'],['river','河流'],['rainbow','彩虹'],['egg','蛋'],['milk','牛奶'],['sun','太陽'],['book','書']].map(([word,zh])=>({word,zh,hint:'',pos:'',phonetic:'',sentence:'',gradeName:'備案題庫',week:1}));
const $=(id)=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
function hashStr(s){let h=0;for(let i=0;i<s.length;i++){h=(h*31+s.charCodeAt(i))|0;}return Math.abs(h);}
function sanitizeRoom(id){const c=(id||'TD01').trim().replace(/[.#$\[\]\/]/g,'_').slice(0,32)||'TD01';return c==='_index'?'_index_room':c;}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function formatBeanNumber(n){return '#'+String(clamp(parseInt(n,10)||0,1,MAX_PLAYERS)).padStart(2,'0');}

/* 音效合成 */
let audioCtx=null, muted=false;
function ensureAudio(){ if(!audioCtx){ try{audioCtx=new (window.AudioContext||window.webkitAudioContext)();}catch(e){} } if(audioCtx&&audioCtx.state==='suspended') audioCtx.resume().catch(()=>{}); return audioCtx; }
function tone(freq,dur=0.15,type='sine',vol=0.2,slideTo=null){
  if(muted) return; const ctx=ensureAudio(); if(!ctx) return;
  const o=ctx.createOscillator(), g=ctx.createGain(); o.connect(g); g.connect(ctx.destination);
  const t=ctx.currentTime; o.type=type; o.frequency.setValueAtTime(freq,t);
  if(slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(slideTo,1),t+dur);
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(0.01,t+dur);
  o.start(t); o.stop(t+dur+0.02);
}
const sfx={
  click:()=>tone(660,0.08,'sine',0.12),
  zap:()=>{ tone(1250,0.2,'sawtooth',0.16,180); tone(1500,0.12,'square',0.07,320); },
  wrong:()=>tone(160,0.22,'sawtooth',0.18,90),
  thud:()=>{ tone(120,0.3,'triangle',0.3,55); tone(70,0.35,'sine',0.25,40); },
  waveclear:()=>{ [523,659,784,1046].forEach((f,i)=>setTimeout(()=>tone(f,0.3,'triangle',0.2),i*100)); },
  gameover:()=>{ [392,330,262,196].forEach((f,i)=>setTimeout(()=>tone(f,0.4,'triangle',0.2),i*180)); },
  lock:()=>tone(990,0.07,'sine',0.10),
  collapse:()=>tone(520,0.18,'sine',0.14,220),
  expand:()=>tone(260,0.18,'sine',0.14,560),
  swoosh:()=>tone(300,0.22,'sine',0.13,760),
};
/* 英文發音（Web Speech API）：語音就緒追蹤與唸字邏輯集中於 shared/utils.js */
function speakWord(word,interrupt=false){
  return speakEnglish(word, { rate: 0.95, interrupt, enabled: !!G.pronounce });
}
/* 出場不朗讀；僅擊殺時（killMonster）與隊友擊殺快照時呼叫 speakWord */

/* 全域狀態 */
const G={
  mode:'none', joined:false, spectator:false, isHost:false, exiting:false,
  myId:'p_'+Math.random().toString(36).slice(2,9), myName:'', myColor:PALETTE[0], myNumber:0,
  roomId:'TD01', hostOnline:false, hostName:'', hostId:'',
  docBank:{}, docLoaded:false,
  wave:null, waveId:null, monsters:new Map(), killedFx:new Set(), leakedFx:new Set(),
  lockedMid:null, typedPrefix:'', lastInputValid:true,
  combo:0, lastKillAt:0, killing:false,
  myScore:0, myKills:0, pronounce:true,
  lastActivityAt:0, idleWarned:false, // 閒置偵測：1 分鐘無操作視為離場
  lastPlayers:{}, clearShownFor:null, overShownFor:null, autoNextAt:0, shakeUntil:0,
  camYaw:0.55, camPitch:0.85, camDist:27,
};
let selectedColor=PALETTE[hashStr(G.myId)%PALETTE.length];
(function buildSwatches(){
  const wrap=$('color-swatches');
  PALETTE.forEach(c=>{
    const b=document.createElement('button'); b.className='swatch'+(c===selectedColor?' selected':''); b.style.background=c; b.title=c;
    b.addEventListener('click',()=>{ selectedColor=c; wrap.querySelectorAll('.swatch').forEach(el=>el.classList.toggle('selected',el===b)); sfx.click(); });
    wrap.appendChild(b);
  });
})();
const urlParams=new URLSearchParams(location.search);
if(urlParams.get('room')) $('room-input').value=sanitizeRoom(urlParams.get('room'));

/* document 題庫載入（邏輯集中於 shared/wordbank.js） */
async function loadDocumentBank(){
  G.docBank = await loadBankShared({ lettersOnly: true, onError: (g, e) => console.warn(`document/grade${g}.json 載入失敗`, e) });
  G.docLoaded = true;
  refreshTdWeekOptions(); renderBankInfo();
}
function docWordsFor(sel){
  const grades=sel==='all'?[3,4,5,6,7]:[parseInt(sel,10)];
  let merged=[]; grades.forEach(g=>{ if(G.docBank[g]) merged.push(...G.docBank[g]); });
  const seen=new Set();
  return merged.filter(w=>{ const k=w.word+'|'+w.zh; if(seen.has(k)) return false; seen.add(k); return true; });
}
function poolFor(gradeSel,weekSel){
  let list=docWordsFor(gradeSel||'all');
  if(weekSel&&weekSel!=='all') list=list.filter(w=>String(w.week)===String(weekSel));
  if(!list.length) list=docWordsFor(gradeSel||'all');
  if(!list.length) list=FALLBACK_WORDS;
  return list;
}
function renderBankInfo(){
  const el=$('td-bank-info'); if(!el) return;
  const counts=[3,4,5,6].map(g=>`${g}年級:${(G.docBank[g]||[]).length}`).join(' · ');
  const total=[3,4,5,6,7].reduce((s,g)=>s+((G.docBank[g]||[]).length),0);
  const warn=G.docLoaded&&total===0?' ⚠️ document 載入失敗（請用 node server.js 開啟），目前改用備案題庫。':'';
  el.innerHTML=`📖 document 題庫（${counts}）${warn}`;
}
function populateWeekSelect(gradeSel,weekSel){
  if(!weekSel) return;
  const weeks=[...new Set(docWordsFor(gradeSel).map(w=>w.week).filter(w=>w!==undefined&&w!==null&&w!==''))].sort((a,b)=>Number(a)-Number(b));
  const prev=weekSel.value;
  weekSel.innerHTML='<option value="all">全部週次</option>'+weeks.map(w=>`<option value="${w}">第${w}週</option>`).join('');
  if(weeks.some(w=>String(w)===String(prev))) weekSel.value=prev;
  else if(weeks.length) weekSel.value=String(weeks[0]); // 初始：該年級第一週
}
function updateSourceCountHint(){
  const hint=$('td-hud-count-hint'); if(!hint) return;
  const g=$('td-hud-grade-select')?$('td-hud-grade-select').value:'3';
  const w=$('td-hud-week-select')?$('td-hud-week-select').value:'all';
  const n=poolFor(g,w).length;
  hint.textContent=!G.docLoaded?'題庫載入中…':(n?`📚 ${g==='all'?'全部年級':g+'年級'}${w!=='all'?'・第'+w+'週':'・全部週次'}：共 ${n} 題`:'⚠️ document 載入失敗，將用備案題庫');
}
function refreshTdWeekOptions(){
  populateWeekSelect($('td-grade-select')?$('td-grade-select').value:'3',$('td-week-select'));
  populateWeekSelect($('td-hud-grade-select')?$('td-hud-grade-select').value:'3',$('td-hud-week-select'));
  updateSourceCountHint();
}

/* ================= Three.js 場景 ================= */
const container=$('scene-container');
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate=false; // 陰影節流：每 4 幀更新一次（見 animate）
renderer.outputColorSpace=THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x0b1026);
scene.fog=new THREE.Fog(0x141b3d,55,120);
const camera=new THREE.PerspectiveCamera(56,innerWidth/innerHeight,0.1,300);
camera.position.set(0,24,30);
scene.add(new THREE.HemisphereLight(0xbcd8ff,0x3b2a5e,0.95));
const sun=new THREE.DirectionalLight(0xffffff,1.8);
sun.position.set(16,30,12); sun.castShadow=true; sun.shadow.mapSize.set(2048,2048);
sun.shadow.camera.left=-28; sun.shadow.camera.right=28; sun.shadow.camera.top=28; sun.shadow.camera.bottom=-28; sun.shadow.camera.far=80;
scene.add(sun);
addEventListener('resize',()=>{ camera.aspect=innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth,innerHeight); });

const ARENA_R=22;
const ROUTE_ANGLES=[-Math.PI/2, Math.PI/6, Math.PI*5/6];
const ROUTES=ROUTE_ANGLES.map((a,i)=>({
  angle:a, color:ROUTE_COLORS[i],
  spawn:{x:Math.cos(a)*24,z:Math.sin(a)*24},
  end:{x:Math.cos(a)*2.7,z:Math.sin(a)*2.7},
}));
/* 場地（圓盤＋三條路線＋史萊姆池） */
const slimePool=new THREE.Mesh(new THREE.CircleGeometry(80,48),new THREE.MeshStandardMaterial({color:0xff69b4,roughness:0.3,transparent:true,opacity:0.75}));
slimePool.rotation.x=-Math.PI/2; slimePool.position.y=-2.6; scene.add(slimePool);
function groundTexture(){
  const c=document.createElement('canvas'); c.width=c.height=1024; const x=c.getContext('2d');
  x.fillStyle='#191238'; x.fillRect(0,0,1024,1024);
  const px=v=>512+v*(512/24);
  const g=x.createRadialGradient(512,512,40,512,512,512);
  g.addColorStop(0,'#4c3a8f'); g.addColorStop(0.82,'#33276b'); g.addColorStop(1,'#241a52');
  x.fillStyle=g; x.beginPath(); x.arc(512,512,ARENA_R*(512/24)+8,0,7); x.fill();
  ROUTES.forEach((r,i)=>{
    x.strokeStyle=['rgba(74,222,128,0.55)','rgba(56,189,248,0.55)','rgba(244,114,182,0.55)'][i];
    x.lineWidth=64; x.lineCap='round';
    x.beginPath(); x.moveTo(px(r.spawn.x),px(r.spawn.z)); x.lineTo(px(r.end.x),px(r.end.z)); x.stroke();
    x.strokeStyle='rgba(255,255,255,0.75)'; x.lineWidth=5; x.setLineDash([18,14]);
    x.beginPath(); x.moveTo(px(r.spawn.x),px(r.spawn.z)); x.lineTo(px(r.end.x),px(r.end.z)); x.stroke(); x.setLineDash([]);
  });
  x.strokeStyle='rgba(255,255,255,0.5)'; x.lineWidth=8;
  [7,13].forEach(r=>{ x.beginPath(); x.arc(512,512,r*(512/24),0,7); x.stroke(); });
  const cols=['#ff5da2','#ffd93d','#38bdf8','#4ade80','#ffffff'];
  for(let i=0;i<200;i++){ x.fillStyle=cols[i%cols.length]; const a=Math.random()*7,r=60+Math.random()*400; x.save(); x.translate(512+Math.cos(a)*r,512+Math.sin(a)*r); x.rotate(Math.random()*3); x.fillRect(-6,-3,12,6); x.restore(); }
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t;
}
const ground=new THREE.Mesh(new THREE.CircleGeometry(24,72),new THREE.MeshStandardMaterial({map:groundTexture(),roughness:0.6}));
ground.rotation.x=-Math.PI/2; ground.receiveShadow=true; scene.add(ground);
const rim=new THREE.Mesh(new THREE.TorusGeometry(ARENA_R,0.4,12,80),new THREE.MeshStandardMaterial({color:0x8b5cf6,roughness:0.4,emissive:0x2e1065}));
rim.rotation.x=Math.PI/2; rim.position.y=0.1; scene.add(rim);
/* 星空 */
{
  const N=420, pos=new Float32Array(N*3);
  for(let i=0;i<N;i++){ const a=Math.random()*Math.PI*2, r=55+Math.random()*60, y=12+Math.random()*45; pos[i*3]=Math.cos(a)*r; pos[i*3+1]=y; pos[i*3+2]=Math.sin(a)*r; }
  const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
  scene.add(new THREE.Points(geo,new THREE.PointsMaterial({color:0xdbeafe,size:0.35,transparent:true,opacity:0.9})));
}
/* 三個入口門 */
ROUTES.forEach((r,i)=>{
  const gate=new THREE.Group();
  const tor=new THREE.Mesh(new THREE.TorusGeometry(2.6,0.45,12,28,Math.PI),new THREE.MeshStandardMaterial({color:r.color,roughness:0.35,emissive:r.color,emissiveIntensity:0.25}));
  tor.castShadow=true; gate.add(tor);
  const orb=new THREE.Mesh(new THREE.SphereGeometry(0.55,14,12),new THREE.MeshStandardMaterial({color:r.color,emissive:r.color,emissiveIntensity:0.9,roughness:0.2}));
  orb.position.y=3.0; gate.add(orb);
  gate.position.set(r.spawn.x*0.92,0,r.spawn.z*0.92);
  gate.rotation.y=-r.angle+Math.PI/2;
  scene.add(gate);
});
/* 中央防禦塔 */
const tower=new THREE.Group(); scene.add(tower);
{
  const base=new THREE.Mesh(new THREE.CylinderGeometry(2.3,2.7,1.3,10),new THREE.MeshStandardMaterial({color:0x64748b,roughness:0.5}));
  base.position.y=0.65; base.castShadow=true; base.receiveShadow=true; tower.add(base);
  const col=new THREE.Mesh(new THREE.CylinderGeometry(1.05,1.35,3.0,12),new THREE.MeshStandardMaterial({color:0x7c5cbf,roughness:0.45}));
  col.position.y=2.7; col.castShadow=true; tower.add(col);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(1.45,0.18,10,28),new THREE.MeshStandardMaterial({color:0x38bdf8,emissive:0x0c4a6e,roughness:0.3}));
  ring.rotation.x=Math.PI/2; ring.position.y=4.15; tower.add(ring);
}
const towerHead=new THREE.Group(); towerHead.position.y=4.5; tower.add(towerHead);
const crystalMat=new THREE.MeshStandardMaterial({color:0x67e8f9,emissive:0x22d3ee,emissiveIntensity:1.1,roughness:0.15});
{
  const crystal=new THREE.Mesh(new THREE.IcosahedronGeometry(0.85,0),crystalMat);
  crystal.castShadow=true; towerHead.add(crystal);
  const barrel=new THREE.Mesh(new THREE.CylinderGeometry(0.22,0.3,2.4,12),new THREE.MeshStandardMaterial({color:0xcbd5e1,roughness:0.3,metalness:0.55}));
  barrel.rotation.x=Math.PI/2; barrel.position.set(0,0.15,1.35); barrel.castShadow=true; towerHead.add(barrel);
  const muzzle=new THREE.Mesh(new THREE.TorusGeometry(0.34,0.1,8,18),new THREE.MeshStandardMaterial({color:0x38bdf8,emissive:0x0369a1,roughness:0.3}));
  muzzle.position.set(0,0.15,2.5); towerHead.add(muzzle);
}
const towerAimYaw={v:0};
/* 粒子爆發 */
const bursts=[];
function burst(pos,colorHex,n=26,spread=3.2,up=6,size=0.2){
  const geo=new THREE.BufferGeometry(); const arr=new Float32Array(n*3); const vel=[];
  for(let i=0;i<n;i++){ arr[i*3]=pos.x; arr[i*3+1]=pos.y; arr[i*3+2]=pos.z; const a=Math.random()*Math.PI*2,s=Math.random()*spread;
    vel.push(new THREE.Vector3(Math.cos(a)*s,up*(0.4+Math.random()*0.8),Math.sin(a)*s)); }
  geo.setAttribute('position',new THREE.BufferAttribute(arr,3));
  const pts=new THREE.Points(geo,new THREE.PointsMaterial({color:colorHex,size,transparent:true,opacity:1}));
  scene.add(pts); bursts.push({pts,vel,life:0,ttl:0.9});
}
function updateBursts(dt){
  for(let i=bursts.length-1;i>=0;i--){
    const b=bursts[i]; b.life+=dt; const attr=b.pts.geometry.attributes.position;
    for(let j=0;j<b.vel.length;j++){ const v=b.vel[j]; v.y-=11*dt; attr.array[j*3]+=v.x*dt; attr.array[j*3+1]+=v.y*dt; attr.array[j*3+2]+=v.z*dt; }
    attr.needsUpdate=true; b.pts.material.opacity=Math.max(0,1-b.life/b.ttl);
    if(b.life>=b.ttl){ scene.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose(); bursts.splice(i,1); }
  }
}
/* 雷射 */
const lasers=[];
const laserGeo=new THREE.CylinderGeometry(0.09,0.09,1,8);
const laserCoreGeo=new THREE.CylinderGeometry(0.035,0.035,1,8);
function fireLaser(from,to,colorHex){
  const grp=new THREE.Group();
  const dir=new THREE.Vector3().subVectors(to,from); const len=dir.length(); dir.normalize();
  const mat=new THREE.MeshBasicMaterial({color:colorHex,transparent:true,opacity:0.85,blending:THREE.AdditiveBlending,depthWrite:false});
  const outer=new THREE.Mesh(laserGeo,mat);
  const core=new THREE.Mesh(laserCoreGeo,new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0.95,blending:THREE.AdditiveBlending,depthWrite:false}));
  [outer,core].forEach(mesh=>{
    mesh.position.copy(from).addScaledVector(dir,len/2);
    mesh.scale.set(1,len,1);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir);
    grp.add(mesh);
  });
  scene.add(grp);
  lasers.push({grp,life:0,ttl:0.22});
  burst(to,colorHex,20,2.4,5,0.18);
}
function updateLasers(dt){
  for(let i=lasers.length-1;i>=0;i--){
    const L=lasers[i]; L.life+=dt; const k=Math.max(0,1-L.life/L.ttl);
    L.grp.children.forEach(m=>{ m.material.opacity=k*(m.geometry===laserCoreGeo?0.95:0.85); const s=0.4+0.6*k; m.scale.x=s; m.scale.z=s; });
    if(L.life>=L.ttl){ scene.remove(L.grp); L.grp.children.forEach(m=>m.material.dispose()); lasers.splice(i,1); }
  }
}

/* 史萊姆怪物 */
const slimeBodyGeo=new THREE.SphereGeometry(0.85,20,16);
const slimeEyeGeo=new THREE.SphereGeometry(0.16,10,8);
const slimePupilGeo=new THREE.SphereGeometry(0.075,8,8);
function drawWordSprite(m,typedLen,isLocked){
  const x=m.spriteCtx, W=512, H=192;
  x.clearRect(0,0,W,H);
  if(isLocked){ x.fillStyle='rgba(8,6,30,0.55)'; x.beginPath(); x.roundRect(6,6,W-12,H-12,28); x.fill();
    x.lineWidth=7; x.strokeStyle='#'+new THREE.Color(m.color).getHexString(); x.stroke(); }
  x.textAlign='left'; x.textBaseline='alphabetic';
  x.font='900 72px Arial';
  const ww=x.measureText(m.word).width; let cx=256-ww/2; const wy=76;
  for(let i=0;i<m.word.length;i++){
    const ch=m.word[i];
    x.lineWidth=11; x.strokeStyle='rgba(10,8,30,0.9)'; x.strokeText(ch,cx,wy);
    x.fillStyle=i<typedLen?'#ffd93d':'#ffffff'; x.fillText(ch,cx,wy);
    if(isLocked&&i===typedLen){ const cw=x.measureText(ch).width; x.fillStyle='#4ade80'; x.fillRect(cx,wy+8,cw,7); }
    cx+=x.measureText(ch).width;
  }
  x.textAlign='center';
  x.font='700 44px Arial'; x.lineWidth=8; x.strokeStyle='rgba(10,8,30,0.85)';
  x.strokeText(m.zh,256,134); x.fillStyle='#fde68a'; x.fillText(m.zh,256,134);
  if(m.phonetic){ x.font='34px Arial'; x.strokeText(m.phonetic,256,172); x.fillStyle='#a5f3fc'; x.fillText(m.phonetic,256,172); }
  m.spriteTex.needsUpdate=true;
}
function makeSlime(m){
  const group=new THREE.Group();
  const bodyG=new THREE.Group(); group.add(bodyG);
  const scaleF=m.boss?1.7:1;
  const bodyMat=new THREE.MeshStandardMaterial({color:m.color,roughness:0.35,transparent:true,opacity:0.96});
  const body=new THREE.Mesh(slimeBodyGeo,bodyMat);
  body.scale.set(1,0.78,1); body.position.y=0.66; body.castShadow=true; bodyG.add(body);
  const core=new THREE.Mesh(new THREE.SphereGeometry(0.38,14,12),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.4,transparent:true,opacity:0.85}));
  core.scale.set(1,0.8,0.7); core.position.set(0,0.62,0.42); bodyG.add(core);
  const eyeW=new THREE.MeshBasicMaterial({color:0xffffff}); const eyeB=new THREE.MeshBasicMaterial({color:0x141428});
  [-1,1].forEach(s=>{
    const ew=new THREE.Mesh(slimeEyeGeo,eyeW); ew.position.set(s*0.3,0.92,0.66); bodyG.add(ew);
    const eb=new THREE.Mesh(slimePupilGeo,eyeB); eb.position.set(s*0.3,0.92,0.8); bodyG.add(eb);
  });
  const canvas=document.createElement('canvas'); canvas.width=512; canvas.height=192;
  const ctx=canvas.getContext('2d');
  const tex=new THREE.CanvasTexture(canvas); tex.colorSpace=THREE.SRGBColorSpace;
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,transparent:true,depthTest:true}));
  sprite.scale.set(m.boss?5.2:4.7,m.boss?1.95:1.76,1);
  sprite.position.y=m.boss?3.4:2.95;
  group.add(sprite);
  group.scale.setScalar(scaleF);
  scene.add(group);
  m.group=group; m.bodyG=bodyG; m.sprite=sprite; m.spriteCtx=ctx; m.spriteTex=tex;
  drawWordSprite(m,0,false);
}
function disposeSlime(m){
  if(!m.group) return;
  scene.remove(m.group);
  m.group.traverse(o=>{
    if(o.geometry&&o.geometry!==slimeBodyGeo&&o.geometry!==slimeEyeGeo&&o.geometry!==slimePupilGeo) o.geometry.dispose();
    if(o.material){ (Array.isArray(o.material)?o.material:[o.material]).forEach(mm=>{ if(mm===m.sprite?.material){ if(mm.map) mm.map.dispose(); } mm.dispose(); }); }
  });
}
/* 不規則路線：依怪物編號 deterministic 產生多段蜿蜒路徑（所有玩家同步一致、Boss 較直） */
function seededRand(seed){
  let a=seed>>>0;
  return ()=>{ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
}
function monsterWaypoints(m){
  if(m._wps) return m._wps;
  const r=ROUTES[m.route];
  const rnd=seededRand(hashStr(m.mid||'demo'));
  const amp=(m.boss?2.0:5.2)+((m.curveOff||0)*0.4);
  const dx=r.end.x-r.spawn.x, dz=r.end.z-r.spawn.z, L=Math.hypot(dx,dz)||1;
  const px=-dz/L, pz=dx/L;
  const pts=[{x:r.spawn.x,z:r.spawn.z}];
  [0.2,0.42,0.64,0.85].forEach(t=>{
    const along=(rnd()-0.5)*2.4;
    const side=(rnd()-0.5)*2*amp*Math.sin(Math.PI*t)+(rnd()-0.5)*1.2;
    pts.push({ x:r.spawn.x+dx*t+px*side+(dx/L)*along, z:r.spawn.z+dz*t+pz*side+(dz/L)*along });
  });
  pts.push({x:r.end.x,z:r.end.z});
  m._wps=pts;
  return pts;
}
function routePoint(m,p){
  const pts=monsterWaypoints(m);
  const seg=pts.length-1;
  const fp=clamp(p,0,1)*seg;
  const i=Math.min(seg-1,Math.floor(fp));
  const u=fp-i;
  const p0=pts[Math.max(0,i-1)], p1=pts[i], p2=pts[i+1], p3=pts[Math.min(seg,i+2)];
  const cr=(a,b,c,d)=>0.5*((2*b)+(-a+c)*u+(2*a-5*b+4*c-d)*u*u+(-a+3*b-3*c+d)*u*u*u);
  return { x:cr(p0.x,p1.x,p2.x,p3.x), z:cr(p0.z,p1.z,p2.z,p3.z) };
}
function monsterProgress(m,nowMs){
  if(!G.wave) return -1;
  return (nowMs-(G.wave.startedAt+m.spawnDelay))/m.travelMs;
}
function isResolved(mid){
  if(!G.wave) return true;
  return !!((G.wave.kills&&G.wave.kills[mid])||(G.wave.leaks&&G.wave.leaks[mid]));
}
function isAliveMonster(m,nowMs){
  const p=monsterProgress(m,nowMs);
  return p>=0&&p<1&&!m.dying&&!isResolved(m.mid);
}

/* 波次生成 */
function shuffleArr(a){ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }
function buildWaveData(waveNum,gradeSel,weekSel,prevWave){
  const poolAll=poolFor(gradeSel,weekSel);
  const pool=shuffleArr([...poolAll]);
  const count=Math.min(7+waveNum,20);
  const picks=[];
  for(let i=0;i<count;i++) picks.push(pool[i%pool.length]);
  let bossIdx=-1;
  if(waveNum%5===0){
    let best=pool[0]; for(const w of pool) if(w.word.length>best.word.length) best=w;
    bossIdx=count-1; picks[bossIdx]=best;
  }
  const interval=Math.max(2100-waveNum*110,1100); // 出怪放慢：約 2 秒一隻起跳
  const baseTravel=Math.max(18500-waveNum*450,10000);
  const monsters={};
  picks.forEach((w,i)=>{
    const boss=i===bossIdx;
    const mid=`m${waveNum}_${i}`;
    const travel=Math.round((baseTravel+w.word.length*650)*(boss?1.45:1)); // 長單字走更慢，才打得完
    monsters[mid]={
      mid, word:w.word, zh:w.zh, phonetic:w.phonetic||'', sentence:w.sentence||'',
      route:i%3, curveOff:(((hashStr(mid)%5)-2)*1.1),
      spawnDelay:i*interval, travelMs:travel, boss,
      dmg:boss?2:1, scoreBase:w.word.length*10+(boss?100:0), // 漏怪單位：普通 1、Boss 2
      color:boss?0xf59e0b:ROUTE_COLORS[i%3],
    };
  });
  const maxHp=G.mode==='local'?5:10;
  const healHp=prevWave?Math.min(maxHp,(prevWave.hp??maxHp)+1):maxHp; // 過波回復 1 單位
  return {
    waveId:'w'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),
    waveNum, grade:gradeSel, week:weekSel,
    startedAt:Date.now(), hp:healHp, maxHp:maxHp, phase:'playing',
    monsters, kills:{}, leaks:{},
  };
}
function clearMonsters(){ for(const m of G.monsters.values()) disposeSlime(m); G.monsters.clear(); }
function rebuildWave(wave){
  clearMonsters();
  G.wave=wave; G.waveId=wave.waveId;
  G.killedFx=new Set(Object.keys(wave.kills||{}));
  G.leakedFx=new Set(Object.keys(wave.leaks||{}));
  G.lockedMid=null; G.typedPrefix=''; G.clearShownFor=null; G.overShownFor=null;
  const list=Object.values(wave.monsters||{}).sort((a,b)=>a.spawnDelay-b.spawnDelay||a.mid.localeCompare(b.mid));
  const nowMs=Date.now();
  for(const data of list){
    const m={...data,phase:Math.random()*9,spoken:false,dying:0,leakClaiming:false};
    makeSlime(m);
    if(isResolved(m.mid)){ m.group.visible=false; m.dying=-1; }
    else if(monsterProgress(m,nowMs)>0.15){ m.spoken=true; } // 中途加入一段時間的怪不補唸；剛開波(p≈0)要正常出場朗讀
    G.monsters.set(m.mid,m);
  }
  const inp=$('type-input'); if(inp){ inp.value=''; inp.classList.remove('error'); }
  focusTypeInput(); // 開波後直接打字，不用先點輸入框
  $('result-panel').classList.remove('on');
  updateLockHint(); renderWaveHUD();
}
async function startWave(waveNum,gradeSel,weekSel,prevWaveId){
  if(!G.joined||G.spectator) return;
  ensureAudio();
  const prevWave=G.wave&&G.wave.waveNum===waveNum-1?G.wave:null;
  const waveData=buildWaveData(waveNum,gradeSel,weekSel,prevWave);
  if(G.mode==='local'){
    rebuildWave(waveData);
    announce(`第 ${waveNum} 波！`);
    sfx.go();
    return;
  }
  if(G.mode!=='firebase'||!waveRef) return;
  try{
    const res=await runTransaction(waveRef,(cur)=>{
      if(prevWaveId&&cur&&cur.waveId!==prevWaveId) return; // 已被別人搶先開新波
      return waveData;
    });
    if(res.committed){ announce(`第 ${waveNum} 波！`); sfx.go(); }
    else toast('已經有人開了下一波囉');
  }catch(e){ console.error(e); toast('⚠️ 開波失敗，請檢查 Firebase 規則'); }
}
function startNextWave(){
  if(!G.wave) return;
  startWave(G.wave.waveNum+1,G.wave.grade,G.wave.week,G.wave.waveId);
}

/* 擊殺 / 漏怪 */
function towerMuzzlePos(){ return new THREE.Vector3(0,4.65,0); }
function laserToMonster(m){
  const target=new THREE.Vector3(m.group.position.x,1.0,m.group.position.z);
  fireLaser(towerMuzzlePos(),target,m.boss?0xffd93d:0x67e8f9);
}
function startDying(m){
  if(m.dying!==0) return;
  m.dying=0.3;
  if(m.sprite) m.sprite.visible=false;
}
function addComboScore(m){
  const nowMs=Date.now();
  G.combo=(nowMs-G.lastKillAt<4000)?G.combo+1:1;
  G.lastKillAt=nowMs;
  const points=m.scoreBase+Math.max(0,G.combo-1)*5;
  updateComboUI(true);
  return points;
}
async function awardScore(points){
  if(G.mode==='local'){ G.myScore+=points; G.myKills++; renderPlayersList(); renderMePanel(); return; }
  if(!myPlayerRef) return;
  try{
    await runTransaction(myPlayerRef,p=>{
      if(!p) return;
      p.score=(p.score||0)+points; p.kills=(p.kills||0)+1;
      return p;
    });
  }catch(e){ console.error('計分失敗',e); }
}
async function claimKill(m){
  if(G.mode==='local'){
    if(G.wave.kills[m.mid]) return false;
    G.wave.kills[m.mid]={byId:G.myId,byName:G.myName,color:G.myColor,ts:Date.now(),word:m.word};
    return true;
  }
  try{
    const res=await runTransaction(ref(db,`tdRooms/${G.roomId}/wave/kills/${m.mid}`),cur=>{
      if(cur) return;
      return {byId:G.myId,byName:G.myName,color:G.myColor,ts:Date.now(),word:m.word};
    });
    return res.committed;
  }catch(e){ console.error('擊殺交易失敗',e); return false; }
}
async function killMonster(m){
  if(G.killing||!m||m.dying) return;
  G.killing=true;
  const committed=await claimKill(m);
  G.killing=false;
  if(!committed){
    toast(`「${m.word}」已被隊友打掉了！`);
    sfx.wrong();
    const inp=$('type-input'); if(inp) inp.value='';
    setLocked(null,0);
    return;
  }
  G.killedFx.add(m.mid);
  laserToMonster(m);
  burst(new THREE.Vector3(m.group.position.x,1.2,m.group.position.z),m.boss?0xffd93d:m.color,34,3.4,7,0.22);
  startDying(m);
  const points=addComboScore(m);
  await awardScore(points);
  sfx.zap();
  speakWord(m.word,true);
  toast(`💥 ${m.word}（${m.zh}）+${points} 分${G.combo>1?` · COMBO x${G.combo}`:''}`);
  const inp=$('type-input'); if(inp){ inp.value=''; inp.classList.remove('error'); }
  setLocked(null,0);
  renderPlayersList(); renderMePanel();
}
async function claimLeak(m){
  if(G.mode==='local'){
    if(G.wave.leaks[m.mid]) return false;
    G.wave.leaks[m.mid]={ts:Date.now(),word:m.word};
    G.wave.hp=Math.max(0,(G.wave.hp??towerMaxHp())-m.dmg);
    return true;
  }
  let committed=false;
  try{
    const res=await runTransaction(waveRef,w=>{
      if(!w) return;
      w.leaks=w.leaks||{};
      if(w.leaks[m.mid]) return;
      w.leaks[m.mid]={ts:Date.now(),word:m.word};
      w.hp=Math.max(0,(w.hp??(w.maxHp||10))-m.dmg);
      committed=true;
      return w;
    });
    return committed;
  }catch(e){ console.error('漏怪交易失敗',e); return false; }
}
async function leakMonster(m){
  if(m.leakClaiming||m.dying) return;
  m.leakClaiming=true;
  const committed=await claimLeak(m);
  if(!committed){ m.leakClaiming=false; return; }
  G.leakedFx.add(m.mid);
  fxImpact(m);
  if(G.lockedMid===m.mid) setLocked(null,0);
}
function fxImpact(m){
  const endP=routePoint(m,1);
  burst(new THREE.Vector3(endP.x,1.4,endP.z),0xef4444,40,4,8,0.26);
  burst(new THREE.Vector3(0,2.2,0),0xff923d,24,3,6,0.22);
  startDying(m);
  sfx.thud();
  G.shakeUntil=performance.now()+320;
  toast(`💥 ${m.word} 衝進防禦塔！耐久 −${m.dmg}`);
  if(navigator.vibrate) navigator.vibrate(120);
}
function resolvedCount(){
  if(!G.wave) return 0;
  return Object.keys(G.wave.kills||{}).length+Object.keys(G.wave.leaks||{}).length;
}
function totalMonsters(){ return G.wave?Object.keys(G.wave.monsters||{}).length:0; }
/* 主持人即第一位玩家：號碼最小的在線玩家（單機時自己為第一玩家） */
function firstPlayerId(){
  if(G.mode==='local') return G.myId;
  if(G.hostOnline&&G.hostId) return G.hostId; // 主持人（房間建立者）即第一玩家/主持人
  const online=allEntries().filter(e=>e.online!==false);
  if(!online.length) return null;
  online.sort((a,b)=>((a.number||99)-(b.number||99))||a.id.localeCompare(b.id));
  return online[0].id;
}
function isWaveLeader(){ return !!G.myId&&firstPlayerId()===G.myId; }
function checkWaveEnd(){
  if(!G.wave||G.wave.phase==='over') return;
  const nowMs=Date.now();
  if((G.wave.hp??towerMaxHp())<=0){
    if(G.mode==='local'){ G.wave.phase='over'; }
    else if(isWaveLeader()){ update(waveRef,{phase:'over'}).catch(()=>{}); }
    if(G.overShownFor!==G.wave.waveId){
      G.overShownFor=G.wave.waveId;
      showResults();
    }
    return;
  }
  if(totalMonsters()>0&&resolvedCount()>=totalMonsters()){
    if(G.clearShownFor!==G.wave.waveId){
      G.clearShownFor=G.wave.waveId;
      G.autoNextAt=nowMs+3000;
      announce('🎉 這一波守住了！');
      sfx.waveclear();
    }
    // 第一位玩家（主持人）3 秒後自動下一波；其他玩家可手動按下一波
    if(isWaveLeader()&&nowMs>=G.autoNextAt&&G.waveId===G.wave.waveId&&resolvedCount()>=totalMonsters()&&(G.wave.hp??1)>0){
      G.autoNextAt=nowMs+60000; // 防止重複觸發
      startNextWave();
    }
  }
}

/* 鎖定與輸入 */
const typeInput=$('type-input');
function focusTypeInput(){
  if(G.spectator||!typeInput) return;
  try{ typeInput.focus({preventScroll:true}); }catch(e){ try{ typeInput.focus(); }catch(e2){} }
}
function aliveMonsters(nowMs){
  return [...G.monsters.values()].filter(m=>isAliveMonster(m,nowMs));
}
function closestMonster(list,nowMs){
  let best=null,bestP=-1;
  for(const m of list){ const p=monsterProgress(m,nowMs); if(p>bestP){bestP=p;best=m;} }
  return best;
}
function drawMonsterWord(m){
  const typed=(G.lockedMid===m.mid)?G.typedPrefix.length:0;
  drawWordSprite(m,typed,G.lockedMid===m.mid);
}
function setLocked(mid,typedLen){
  const prev=G.lockedMid;
  G.lockedMid=mid; G.typedPrefix=mid?typeInput.value.trim().toLowerCase():'';
  if(prev&&prev!==mid){ const pm=G.monsters.get(prev); if(pm&&pm.spriteTex) drawMonsterWord(pm); }
  if(mid){ const nm=G.monsters.get(mid); if(nm&&nm.spriteTex) drawMonsterWord(nm); }
  updateLockHint();
}
function updateLockHint(){
  const el=$('lock-hint'); if(!el) return;
  const m=G.lockedMid?G.monsters.get(G.lockedMid):null;
  if(m&&!m.dying&&!isResolved(m.mid)){
    el.innerHTML=`🎯 鎖定：<span class="lw">${escapeHtml(m.word)}</span> <span class="lz">（${escapeHtml(m.zh)}）</span> 繼續打完就會發射！`;
  } else {
    el.textContent='⌨️ 在下方打字，輸入任一史萊姆的單字即可鎖定攻擊';
  }
}
function onTypeInput(){
  const val=typeInput.value.trim().toLowerCase();
  typeInput.value=typeInput.value.toLowerCase();
  const nowMs=Date.now();
  if(!val){ setLocked(null,0); typeInput.classList.remove('error'); G.lastInputValid=true; return; }
  const alive=aliveMonsters(nowMs);
  const exact=alive.filter(m=>m.word===val);
  if(exact.length){
    const target=closestMonster(exact,nowMs);
    typeInput.classList.remove('error'); G.lastInputValid=true;
    killMonster(target);
    return;
  }
  const prefix=alive.filter(m=>m.word.startsWith(val));
  if(prefix.length){
    if(G.lastInputValid) sfx.lock();
    typeInput.classList.remove('error'); G.lastInputValid=true;
    const target=closestMonster(prefix,nowMs);
    if(G.lockedMid!==target.mid||G.typedPrefix!==val) setLocked(target.mid,val.length);
    else { G.typedPrefix=val; drawMonsterWord(target); }
  } else {
    if(G.lastInputValid){ sfx.wrong(); G.combo=0; updateComboUI(false); }
    G.lastInputValid=false;
    typeInput.classList.remove('error'); void typeInput.offsetWidth; typeInput.classList.add('error');
    setLocked(null,0);
  }
}
typeInput.addEventListener('input',onTypeInput);
typeInput.addEventListener('keydown',e=>{ if(e.code==='Enter'){ e.preventDefault(); } });
/* 隨處打字直接聚焦：未聚焦輸入框時按任意可見字元，先把焦點轉到輸入框再輸入 */
document.addEventListener('keydown',e=>{
  if(!G.joined||G.spectator||!e.key||e.key.length!==1) return;
  if(document.activeElement===typeInput) return;
  const tag=(e.target&&e.target.tagName)||'';
  if(/INPUT|SELECT|TEXTAREA/.test(tag)) return;
  const ov=document.getElementById('td-settings-overlay');
  if(ov&&ov.style.display==='flex') return; // 設定視窗開啟時不搶焦點（下拉選單操作優先）
  focusTypeInput();
});
function updateComboUI(pop){
  const el=$('combo-badge'); if(!el) return;
  el.textContent=G.combo>1?`🔥 COMBO x${G.combo}`:(G.combo===1?'🔥 x1':'');
  if(pop){ el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
}

/* 怪物更新 */
function updateMonsters(nowMs){
  if(!G.wave) return;
  const over=G.wave.phase==='over';
  for(const m of G.monsters.values()){
    if(m.dying>0){
      m.dying-=0.016;
      const s=Math.max(0.01,m.dying/0.3)*(m.boss?1.7:1);
      if(m.group) m.group.scale.setScalar(s);
      if(m.dying<=0&&m.group) m.group.visible=false;
      continue;
    }
    if(m.dying<0) continue; // 已結算（中途加入時）
    const p=monsterProgress(m,nowMs);
    if(p<0){ if(m.group) m.group.visible=false; continue; }
    if(m.group) m.group.visible=true;
    m.spoken=true; // 出場不朗讀（只有打到/擊殺時才唸）
    if(p>=1){ if(!over) leakMonster(m); continue; }
    if(over) continue;
    const pos=routePoint(m,clamp(p,0,1));
    const pos2=routePoint(m,clamp(p+0.02,0,1));
    const heading=Math.atan2(pos2.x-pos.x,pos2.z-pos.z);
    const hop=Math.abs(Math.sin(nowMs/170+m.phase));
    if(m.group){
      m.group.position.set(pos.x,hop*0.38*(m.boss?1.3:1),pos.z);
      m.group.rotation.y=heading;
    }
    if(m.bodyG){
      const squash=1+Math.sin(nowMs/170+m.phase)*0.10;
      m.bodyG.scale.set(squash,1/Math.max(0.6,squash)*0.9,squash);
    }
  }
}
function updateTowerHead(dt){
  let targetYaw=towerAimYaw.v;
  const nowMs=Date.now();
  const locked=G.lockedMid?G.monsters.get(G.lockedMid):null;
  let target=null;
  if(locked&&isAliveMonster(locked,nowMs)) target=locked;
  else { const alive=aliveMonsters(nowMs); target=closestMonster(alive,nowMs); }
  if(target&&target.group){ targetYaw=Math.atan2(target.group.position.x,target.group.position.z); }
  else targetYaw=Math.sin(performance.now()/1600)*0.9;
  let dh=targetYaw-towerAimYaw.v;
  while(dh>Math.PI)dh-=Math.PI*2; while(dh<-Math.PI)dh+=Math.PI*2;
  towerAimYaw.v+=dh*Math.min(1,dt*10);
  towerHead.rotation.y=towerAimYaw.v;
  crystalMat.emissiveIntensity=1.0+Math.sin(performance.now()/300)*0.35+(target?0.5:0);
}

/* ================= HUD ================= */
const announceEl=$('center-announce'); let announceTimer=null;
function announce(txt){
  announceEl.textContent=txt; announceEl.classList.remove('show'); void announceEl.offsetWidth;
  announceEl.classList.add('show');
  clearTimeout(announceTimer); announceTimer=setTimeout(()=>announceEl.classList.remove('show'),1650);
}
const toastEl=$('toast'); let toastTimer=null;
function toast(txt,ms=2000){
  toastEl.textContent=txt; toastEl.classList.add('show');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>toastEl.classList.remove('show'),ms);
}
function allEntries(){
  if(G.mode==='local'){
    return [{id:G.myId,number:1,name:G.myName,color:G.myColor,score:G.myScore,kills:G.myKills,online:true,isMe:true}];
  }
  return Object.entries(G.lastPlayers)
    .filter(([,p])=>p&&p.name&&!p.isHost)
    .map(([id,p])=>({id,number:p.number||0,name:p.name,color:p.color||'#888',score:p.score||0,kills:p.kills||0,online:!!p.online,isMe:id===G.myId}));
}
function renderMePanel(){
  if(G.spectator){
    $('me-name').textContent='🖥️ 大眾觀看'; $('me-num').textContent='--'; $('me-dot').style.background='#64748b';
    $('me-room').textContent=G.roomId; $('me-role').textContent='觀眾';
    $('me-status').textContent='觀賽中'; return;
  }
  $('me-dot').style.background=G.myColor;
  $('me-num').textContent=formatBeanNumber(G.myNumber||1);
  $('me-name').textContent=G.myName;
  $('me-room').textContent=G.roomId;
  $('me-role').textContent=G.mode==='local'?'單機守城':(isWaveLeader()?'👑 第一玩家（主持人）':'玩家');
  const entry=allEntries().find(e=>e.isMe);
  $('me-score').textContent=entry?entry.score:G.myScore;
  $('me-kills').textContent=entry?entry.kills:G.myKills;
  const hp=G.wave?(G.wave.hp??towerMaxHp()):towerMaxHp();
  const warnAt=Math.ceil(towerMaxHp()*0.5);
  const st=$('me-status');
  st.textContent=!G.wave?'⏳ 等待開波':(G.wave.phase==='over'?'💥 已結束':(hp<=warnAt?'🛡️ 防禦緊繃！':'🏰 守城中'));
  st.style.color=hp<=warnAt?'#fca5a5':'#7dd3fc';
}
function renderPlayersList(){
  const el=$('players-list'); if(!el) return;
  const entries=allEntries().sort((a,b)=>(b.score-a.score)||a.name.localeCompare(b.name));
  $('players-count').textContent=`${entries.filter(e=>e.online!==false).length}/${MAX_PLAYERS} 人`;
  if(!entries.length){ el.innerHTML='<div style="color:#64748b;font-size:13px;">尚無玩家入場</div>'; return; }
  el.innerHTML=entries.map(e=>`
    <div class="prow ${e.isMe?'me':''}">
      <span class="pnum">${formatBeanNumber(e.number||((hashStr(e.id)%MAX_PLAYERS)+1))}</span>
      <span style="width:11px;height:11px;border-radius:50%;background:${escapeHtml(e.color)};border:1.5px solid #fff;flex-shrink:0;"></span>
      <span class="pname">${escapeHtml(e.name)}${e.isMe?'（你）':''}${e.online===false?' <span style="color:#64748b">離線</span>':''}</span>
      <span class="pkills">💥${e.kills}</span>
      <span class="pscore">${e.score}</span>
    </div>`).join('');
}
function renderWaveHUD(){
  const maxHp=towerMaxHp();
  const hp=G.wave?(G.wave.hp??maxHp):maxHp;
  const pct=clamp(hp/maxHp*100,0,100);
  const dangerAt=Math.max(1,Math.ceil(maxHp*0.25)), warnAt=Math.ceil(maxHp*0.5);
  const bar=$('hp-bar'); bar.style.width=pct+'%';
  bar.className=hp<=dangerAt?'danger':(hp<=warnAt?'warn':'');
  const ht=$('hp-text'); ht.textContent=G.wave?`♥ ${hp} / ${maxHp} 單位`:'--';
  ht.className=hp<=dangerAt?'danger':'';
  if(!G.wave){
    $('wave-title').textContent='🏰 單字防禦塔';
    $('wave-sub').textContent=G.spectator?'等待主持人開波':'按「⚙️ 守城設定」選年級週次開始';
    const tb0=$('tower-start-btn');
    if(tb0){ tb0.textContent='▶️ 開始第 1 波'; tb0.style.display=G.spectator?'none':'block'; }
    return;
  }
  $('wave-title').textContent=G.wave.phase==='over'?'💥 防禦塔被攻破！':`🏰 第 ${G.wave.waveNum} 波`;
  const left=totalMonsters()-resolvedCount();
  $('wave-sub').textContent=G.wave.phase==='over'?`撐到第 ${G.wave.waveNum} 波`:`${G.wave.grade==='all'?'全部年級':G.wave.grade+'年級'}${G.wave.week&&G.wave.week!=='all'?'・第'+G.wave.week+'週':''} ｜ 剩餘史萊姆 ${left} 隻`;
  const cleared=G.wave.phase!=='over'&&totalMonsters()>0&&resolvedCount()>=totalMonsters()&&hp>0;
  const panel=$('wave-clear-panel');
  if(panel) panel.style.display=cleared?'flex':'none';
  if(cleared) $('wave-clear-text').textContent=`🎉 第 ${G.wave.waveNum} 波守住了！耐久 ♥${hp}`;
  const startLabel=!G.wave?'▶️ 開始第 1 波':(G.wave.phase==='over'?'🔄 重新開始（第 1 波）':`▶️ 開始下一波（第 ${G.wave.waveNum+1} 波）`);
  const sb=$('td-start-btn'); if(sb) sb.textContent=startLabel;
  const hb=$('td-hud-start-btn'); if(hb) hb.textContent=startLabel;
  const tb=$('tower-start-btn');
  if(tb){ tb.textContent=startLabel; tb.style.display=(!G.spectator&&(G.wave.phase==='over'||cleared))?'block':'none'; }
}
function showResults(){
  if(!G.wave) return;
  sfx.gameover();
  const entry=allEntries().find(e=>e.isMe);
  const myScore=entry?entry.score:G.myScore;
  const myKills=entry?entry.kills:G.myKills;
  const teamKills=Object.keys(G.wave.kills||{}).length;
  $('result-title').textContent='💥 防禦塔被攻破了！';
  $('result-stats').innerHTML=`撐到第 <b>${G.wave.waveNum}</b> 波<br>你的分數 <b>${myScore}</b> ｜ 擊破 <b>${myKills}</b> 隻<br><span style="font-size:13px;color:#94a3b8;">全隊共擊破 ${teamKills} 隻史萊姆</span>`;
  const restartBtn=$('result-restart-btn');
  if(restartBtn) restartBtn.style.display=G.spectator?'none':'block';
  $('result-panel').classList.add('on');
}
$('result-close-btn').addEventListener('click',()=>{ $('result-panel').classList.remove('on'); sfx.click(); });
$('result-restart-btn').addEventListener('click',async ()=>{
  if(G.wave){ await startWave(1,G.wave.grade,G.wave.week,G.wave.waveId); }
});
let hudAcc=0;
function tickHUD(){
  if(!G.joined) return;
  // 閒置檢查（觀戰模式不適用，避免大眾觀看被自動踢出）
  if(!G.spectator&&G.lastActivityAt>0){
    const idleMs=Date.now()-G.lastActivityAt;
    if(idleMs>=60000){ autoLeaveIdle(); return; }
    if(idleMs>=50000&&!G.idleWarned){ G.idleWarned=true; toast('⏰ 閒置即將滿 1 分鐘，10 秒後自動離場（按任意鍵可繼續）',3200); sfx.warn(); }
  }
  if(G.combo>0&&Date.now()-G.lastKillAt>4000){ G.combo=0; updateComboUI(false); }
  renderWaveHUD(); renderMePanel();
  layoutLeftStack(); layoutPanelDocks();
  checkWaveEnd();
}
function layoutLeftStack(){
  const btn=$('td-settings-btn'), me=$('me-panel');
  if(!me) return;
  const btnVisible=!!(btn&&btn.offsetHeight>0);
  me.style.top=btnVisible?((btn.offsetTop+btn.offsetHeight+10)+'px'):'12px';
}

/* 相機（繞場拖曳） */
let camDrag=null;
renderer.domElement.addEventListener('pointerdown',e=>{ camDrag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false}; renderer.domElement.setPointerCapture(e.pointerId); ensureAudio(); });
renderer.domElement.addEventListener('pointermove',e=>{
  if(!camDrag||e.pointerId!==camDrag.id) return;
  const dx=e.clientX-camDrag.x, dy=e.clientY-camDrag.y;
  if(Math.abs(dx)+Math.abs(dy)>3) camDrag.moved=true;
  camDrag.x=e.clientX; camDrag.y=e.clientY;
  if(G.spectator) return;
  G.camYaw-=dx*0.005; G.camPitch=clamp(G.camPitch+dy*0.004,0.25,1.35);
});
const camEnd=e=>{
  if(camDrag&&e.pointerId===camDrag.id){
    if(!camDrag.moved&&!G.spectator) typeInput.focus();
    camDrag=null;
  }
};
renderer.domElement.addEventListener('pointerup',camEnd);
renderer.domElement.addEventListener('pointercancel',camEnd);
renderer.domElement.addEventListener('wheel',e=>{ if(!G.spectator) G.camDist=clamp(G.camDist+e.deltaY*0.03,18,48); },{passive:true});
renderer.domElement.addEventListener('contextmenu',e=>e.preventDefault());
function updateCamera(dt,now){
  let yaw,pitch,dist;
  if(G.spectator||!G.joined){ yaw=now*0.00006; pitch=0.85; dist=34; }
  else { yaw=G.camYaw; pitch=G.camPitch; dist=G.camDist; }
  const off=new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(dist);
  const desired=new THREE.Vector3(0,2,0).add(off);
  if(now<G.shakeUntil){ desired.x+=(Math.random()-0.5)*0.7; desired.y+=(Math.random()-0.5)*0.5; }
  camera.position.lerp(desired,1-Math.exp(-dt*5));
  camera.lookAt(0,1.6,0);
}

/* ================= Firebase ================= */
let roomRef=null, playersRef=null, waveRef=null, myPlayerRef=null, myHostRef=null;
let offPlayers=null, offWave=null, offHost=null, offCleared=null;
function roomPath(){ return `tdRooms/${G.roomId}`; }
function handlePlayersSnapshot(val){
  G.lastPlayers=val||{};
  renderPlayersList(); renderMePanel();
}
function handleWaveSnapshot(wave){
  if(G.exiting) return;
  if(!wave){
    if(G.wave){ G.wave=null; G.waveId=null; clearMonsters(); renderWaveHUD(); }
    return;
  }
  const isNew=wave.waveId!==G.waveId;
  const prevKills=new Set(G.wave&&G.wave.waveId===wave.waveId?Object.keys(wave.kills||{}):[]);
  const prevLeaks=new Set(G.wave&&G.wave.waveId===wave.waveId?Object.keys(wave.leaks||{}):[]);
  const oldKills=G.wave&&G.wave.waveId===wave.waveId?new Set(Object.keys(G.wave.kills||{})):new Set();
  const oldLeaks=G.wave&&G.wave.waveId===wave.waveId?new Set(Object.keys(G.wave.leaks||{})):new Set();
  if(isNew){
    rebuildWave(wave);
    toast(`🏰 第 ${wave.waveNum} 波來襲！史萊姆從三方進攻 Type!`,2400);
    return;
  }
  G.wave=wave;
  // 新擊殺（別人打的）：雷射＋爆發＋朗讀
  for(const mid of Object.keys(wave.kills||{})){
    if(oldKills.has(mid)||G.killedFx.has(mid)) continue;
    G.killedFx.add(mid);
    const m=G.monsters.get(mid);
    if(m&&m.group&&m.group.visible){
      laserToMonster(m);
      burst(new THREE.Vector3(m.group.position.x,1.2,m.group.position.z),wave.kills[mid].color?new THREE.Color(wave.kills[mid].color).getHex():0x67e8f9,24,3,6,0.2);
      startDying(m);
      speakWord(wave.kills[mid].word||m.word,false);
      if(G.lockedMid===mid) setLocked(null,0);
    }
  }
  // 新漏怪（別人那台判定的）：塔受衝擊特效
  for(const mid of Object.keys(wave.leaks||{})){
    if(oldLeaks.has(mid)||G.leakedFx.has(mid)) continue;
    G.leakedFx.add(mid);
    const m=G.monsters.get(mid);
    if(m){ const endP=routePoint(m,1); m.group.position.set(endP.x,0.4,endP.z); fxImpact(m); if(G.lockedMid===mid) setLocked(null,0); }
  }
  renderWaveHUD(); renderPlayersList();
}

/* 入場/離場 */
const SESSION_KEY='td-session-v1';
function loadSession(){ try{return JSON.parse(sessionStorage.getItem(SESSION_KEY));}catch(e){return null;} }
function saveSession(){
  if(!G.joined) return;
  try{ sessionStorage.setItem(SESSION_KEY,JSON.stringify({mode:G.mode,spectator:G.spectator,isHost:G.isHost,roomId:G.roomId,myId:G.myId,myName:G.myName,myColor:G.myColor,myNumber:G.myNumber,savedAt:Date.now()})); }catch(e){}
}
function showLoginError(msg){ const el=$('login-error'); el.style.display='block'; el.textContent=msg; }
function showFirebaseHelp(err){
  const el=$('login-error'); el.style.display='block';
  const code=String((err&&(err.code||err.message))||'permission_denied').slice(0,140);
  const rulesText='{\n  "rules": {\n    "tdRooms": { ".read": true, ".write": true }\n  }\n}';
  el.innerHTML='⚠️ <b>無法寫入 Firebase（權限被拒）</b><br>錯誤：'+escapeHtml(code)+'<br>請到 <b>Firebase Console → Build → Realtime Database → Rules（規則）</b> 貼上以下規則並按「發佈 / Publish」，再重新整理入場：'
    +'<pre style="background:#0b1026;color:#bbf7d0;border:1px solid #475569;border-radius:10px;padding:10px 12px;margin:8px 0;font-size:12.5px;overflow-x:auto;user-select:text;">'+escapeHtml(rulesText)+'</pre>'
    +'不想設定也能用「🤖 單機守城」直接玩。';
}
function handleFirebaseListenerError(err){
  // 監聽錯誤不再強制離場（避免進去即被彈出）：只提示，遊戲繼續進行
  console.error(err);
  if(G.exiting) return;
  showFirebaseHelp(err);
  toast('⚠️ Firebase 同步錯誤（網路/規則），遊戲繼續進行',2800);
}
function renderSettingsBtnVisibility(){
  const btn=$('td-settings-btn'); if(!btn) return;
  const show=G.joined&&!G.spectator&&(G.mode==='local'||isWaveLeader()||!G.hostOnline); // 主持人/第一玩家可開設定；主持人不在線時第一在線玩家接手
  btn.style.display=show?'block':'none';
  layoutLeftStack();
}
async function enterFirebase(opts={}){
  if(G.joined) return;
  ensureAudio();
  if(!db){ showLoginError('⚠️ Firebase 初始化失敗，請改用「單機守城」。'); return; }
  G.mode='firebase'; G.spectator=!!opts.spectator;
  G.isHost=false; // 不另設主持人：第一位進場玩家自動接任主持人（見下方 shouldBeHost）
  G.roomId=sanitizeRoom(opts.roomId||$('room-input').value);
  if(opts.myId) G.myId=opts.myId;
  G.myName=G.spectator?'觀眾':((opts.myName||$('name-input').value.trim())||(G.isHost?'主持人':'守城者_'+Math.floor(Math.random()*999))).slice(0,12);
  G.myColor=opts.myColor||selectedColor||PALETTE[hashStr(G.myId)%PALETTE.length];
  G.joined=true; G.exiting=false;
  roomRef=ref(db,roomPath()); playersRef=ref(db,`${roomPath()}/players`);
  waveRef=ref(db,`${roomPath()}/wave`);
  $('login-screen').style.display='none';
  $('hud').classList.add('on');
  $('type-input').closest('#input-wrap').style.display=G.spectator?'none':'block';
  $('lock-hint').style.display=G.spectator?'none':'block';
  closeTdSettings();
  // 要有主持人才有房間號：空房間由第一位進場玩家建立並接任主持人；已有玩家但主持人離線時不開放新加入（回歸成員除外）
  let preHostOn=false, preFirstOnlineId=null;
  if(!G.spectator){
    try{
      const roomSnap=(await get(roomRef)).val()||{};
      preHostOn=!!(roomSnap.host&&roomSnap.host.online);
      const isReturning=!!(roomSnap.players&&roomSnap.players[G.myId]);
      const onlinePlayers=Object.entries(roomSnap.players||{}).filter(([,p])=>p&&p.online&&p.name)
        .map(([id,p])=>({id,number:p.number||99})).sort((a,b)=>a.number-b.number||a.id.localeCompare(b.id));
      preFirstOnlineId=onlinePlayers.length?onlinePlayers[0].id:null;
      if(!preHostOn&&!isReturning&&onlinePlayers.length>0){
        showLoginError(`⚠️ 房間號「${G.roomId}」目前沒有主持人在線——要有主持人才有房間號。請等待主持人（第一位玩家）回來後再加入。`);
        $('login-screen').style.display='flex'; $('hud').classList.remove('on'); G.joined=false;
        return;
      }
    }catch(e){
      // 連線失敗不彈回大廳：自動切換單機守城繼續玩
      console.error(e); showFirebaseHelp(e);
      $('hud').classList.remove('on'); G.joined=false; G.mode='none';
      enterLocal();
      toast('⚠️ Firebase 連線失敗，已自動切換【單機守城】（多人連線請發佈 tdRooms 規則）',3200);
      return;
    }
  }
  if(!G.spectator){
    myPlayerRef=ref(db,`${roomPath()}/players/${G.myId}`);
    try{
      const res=await runTransaction(playersRef,(players)=>{
        players=players||{};
        const existing=players[G.myId];
        const onlineCount=Object.values(players).filter(p=>p&&p.online&&p.name).length;
        if(!existing&&onlineCount>=MAX_PLAYERS) return;
        const used=new Set(Object.values(players).filter(p=>p&&p.number).map(p=>p.number));
        let num=existing&&existing.number;
        if(!num){ for(let i=1;i<=MAX_PLAYERS;i++){ if(!used.has(i)){ num=i; break; } } }
        if(!num) return;
        players[G.myId]={...(existing||{}),name:G.myName,color:G.myColor,online:true,number:num,score:(existing&&existing.score)||0,kills:(existing&&existing.kills)||0,ts:Date.now()};
        return players;
      });
      if(!res.committed){
        showLoginError(`⚠️ 房間「${G.roomId}」已滿 ${MAX_PLAYERS} 人（或號碼已發完）。請改用「大眾觀看」或換房號。`);
        $('login-screen').style.display='flex'; $('hud').classList.remove('on'); G.joined=false;
        return;
      }
      const saved=res.snapshot.val()||{};
      G.myNumber=(saved[G.myId]&&saved[G.myId].number)||opts.myNumber||1;
      G.myScore=(saved[G.myId]&&saved[G.myId].score)||0;
      G.myKills=(saved[G.myId]&&saved[G.myId].kills)||0;
      onDisconnect(myPlayerRef).remove(); // 離線（關分頁/斷線）時自動清空房間人員紀錄
    }catch(e){
      // 寫入被拒（規則未發佈）不彈回大廳：自動切換單機守城繼續玩
      console.error(e);
      showFirebaseHelp(e);
      $('hud').classList.remove('on'); G.joined=false; G.mode='none';
      enterLocal();
      toast('⚠️ Firebase 寫入被拒，已自動切換【單機守城】（多人連線請發佈 tdRooms 規則）',3200);
      return;
    }
    // 第一玩家即主持人：空房間第一位（#01）或主持人離線時的第一位在線玩家，自動寫入 host 節點接任
    const shouldBeHost=(G.myNumber===1)||(!preHostOn&&(!preFirstOnlineId||preFirstOnlineId===G.myId));
    if(shouldBeHost){
      myHostRef=ref(db,`${roomPath()}/host`);
      try{ await update(myHostRef,{id:G.myId,name:G.myName,online:true,ts:serverTimestamp()}); onDisconnect(myHostRef).remove(); G.hostOnline=true; G.hostId=G.myId; G.hostName=G.myName; }catch(e){}
      // 新主持人進場時順手清空房間裡的離線舊人員紀錄（不含自己）
      try{
        const stale={};
        Object.entries(saved).forEach(([pid,p])=>{ if(pid!==G.myId&&p&&!p.online) stale[pid]=null; });
        if(Object.keys(stale).length) update(playersRef,stale).catch(()=>{});
      }catch(e){}
    }
  } else myPlayerRef=null;
  saveSession();
  markActivity();
  renderSettingsBtnVisibility();
  offPlayers=onValue(playersRef,snap=>handlePlayersSnapshot(snap.val()||{}),err=>handleFirebaseListenerError(err));
  offWave=onValue(waveRef,snap=>handleWaveSnapshot(snap.val()),err=>handleFirebaseListenerError(err));
  offHost=onValue(ref(db,`${roomPath()}/host`),snap=>{
    const h=snap.val()||{};
    G.hostOnline=!!h.online; G.hostName=h.name||''; G.hostId=h.id||'';
    renderSettingsBtnVisibility(); renderMePanel();
  },err=>handleFirebaseListenerError(err));
  offCleared=onValue(ref(db,`${roomPath()}/clearedAt`),snap=>{
    const clearedAt=snap.val()||0;
    if(clearedAt&&clearedAt!==G._clearedBaseline){
      if(G._clearedBaseline===undefined){ G._clearedBaseline=clearedAt; return; }
      exitToLogin(true);
    }
  },err=>handleFirebaseListenerError(err));
  renderMePanel(); renderPlayersList(); renderWaveHUD();
  if(!G.spectator){ focusTypeInput(); setTimeout(focusTypeInput,350); }
  toast(G.spectator?'🖥️ 大眾觀看模式':`🎉 歡迎 ${formatBeanNumber(G.myNumber)} ${G.myName}！${G.myNumber===1?'你是第一位玩家（主持人），可在⚙️設定選年級週次開波':'在下方輸入框打字攻擊史萊姆！'}`,2800);
}
function enterLocal(opts={}){
  if(G.joined) return;
  ensureAudio();
  G.mode='local'; G.spectator=false; G.isHost=false; G.roomId='LOCAL';
  if(opts.myId) G.myId=opts.myId;
  G.myName=(opts.myName||$('name-input').value.trim()||'守城者').slice(0,12);
  G.myColor=opts.myColor||selectedColor;
  G.myNumber=1; G.myScore=0; G.myKills=0;
  G.joined=true; G.exiting=false;
  $('login-screen').style.display='none';
  $('hud').classList.add('on');
  closeTdSettings();
  saveSession();
  markActivity();
  renderSettingsBtnVisibility();
  renderMePanel(); renderPlayersList(); renderWaveHUD();
  toast('🤖 單機守城：按左上⚙️守城設定選年級週次（初始三年級第一週）開波！',3000);
  focusTypeInput(); setTimeout(focusTypeInput,350);
}
function stopAllVoices(){ try{ if('speechSynthesis' in window) speechSynthesis.cancel(); }catch(e){} }
function exitToLogin(wasCleared=false){
  if(G.exiting&&!wasCleared) return;
  G.exiting=true;
  try{ if(offPlayers) offPlayers(); }catch(e){}
  try{ if(offWave) offWave(); }catch(e){}
  try{ if(offHost) offHost(); }catch(e){}
  try{ if(offCleared) offCleared(); }catch(e){}
  offPlayers=offWave=offHost=offCleared=null;
  if(myPlayerRef){ try{ onDisconnect(myPlayerRef).cancel(); }catch(e){} }
  if(myHostRef){ try{ onDisconnect(myHostRef).cancel(); }catch(e){} }
  stopAllVoices();
  clearMonsters(); G.wave=null; G.waveId=null; G.lastPlayers={};
  lasers.forEach(L=>{ scene.remove(L.grp); }); lasers.length=0;
  G.joined=false; G.isHost=false; G.spectator=false; G.mode='none'; G.exiting=false; G.hostOnline=false; G.hostName='';
  myPlayerRef=myHostRef=null;
  try{ sessionStorage.removeItem(SESSION_KEY); }catch(e){}
  closeTdSettings();
  $('td-settings-btn').style.display='none';
  $('hud').classList.remove('on');
  $('result-panel').classList.remove('on');
  $('login-screen').style.display='flex';
  makeDemoSlimes();
}
async function doLogout(){
  if(!G.joined) return;
  ensureAudio(); sfx.click();
  if(!confirm('確定登出回到大廳？'+(G.mode==='firebase'&&!G.spectator&&!G.isHost?'你的名字會從隊伍移除。':''))) return;
  if(G.mode==='firebase'&&myPlayerRef&&!G.spectator){
    try{ onDisconnect(myPlayerRef).cancel(); await set(myPlayerRef,null); }catch(e){}
  }
  exitToLogin(false);
}
$('exit-btn').addEventListener('click',doLogout);
/* 閒置離場：連續 1 分鐘無操作（打字/點擊/滾輪）視為離場，清除人員並回大廳；50 秒先警告 */
function markActivity(){ G.lastActivityAt=Date.now(); G.idleWarned=false; }
document.addEventListener('keydown',markActivity);
document.addEventListener('pointerdown',markActivity);
document.addEventListener('wheel',markActivity,{passive:true});
document.addEventListener('touchstart',markActivity,{passive:true});
async function autoLeaveIdle(){
  if(!G.joined||G.spectator||G.exiting) return;
  toast('⏰ 1 分鐘無操作，自動離場',2500);
  try{
    if(G.mode==='firebase'){
      if(myPlayerRef){ try{ onDisconnect(myPlayerRef).cancel(); }catch(e){} await set(myPlayerRef,null).catch(()=>{}); }
      if(myHostRef&&G.hostId===G.myId){ try{ onDisconnect(myHostRef).cancel(); }catch(e){} await set(myHostRef,null).catch(()=>{}); }
    }
  }finally{ exitToLogin(false); }
}
/* 不另設登出鍵：離場使用面板內按鈕 */
function attemptRestoreSession(){
  const s=loadSession(); if(!s) return;
  if(s.mode==='local'){ enterLocal({myId:s.myId,myName:s.myName,myColor:s.myColor,myNumber:s.myNumber}); return; }
  if(s.spectator){ enterFirebase({spectator:true,roomId:s.roomId,myId:s.myId}); return; }
  enterFirebase({isHost:!!s.isHost,roomId:s.roomId,myId:s.myId,myName:s.myName,myColor:s.myColor,myNumber:s.myNumber});
}
/* 登入按鈕 */
$('join-player-btn').addEventListener('click',()=>{ ensureAudio(); sfx.click(); enterFirebase({isHost:false}); });
$('join-spectate-btn').addEventListener('click',()=>{ ensureAudio(); sfx.click(); enterFirebase({spectator:true}); });
$('join-local-btn').addEventListener('click',()=>{ ensureAudio(); sfx.click(); enterLocal(); });
[$('room-input'),$('name-input')].forEach(el=>el.addEventListener('keydown',e=>{ if(e.key==='Enter') enterFirebase({isHost:false}); }));
/* 設定視窗 */
function openTdSettings(){
  const o=document.getElementById('td-settings-overlay'); if(o) o.style.display='flex';
  // 歸零/清場僅第一位玩家（主持人）可見可用
  const leader=isWaveLeader();
  ['td-reset-btn','td-clear-btn'].forEach(id=>{ const b=$(id); if(b) b.style.display=leader?'block':'none'; });
  renderBankInfo(); sfx.swoosh();
}
function closeTdSettings(){ const o=document.getElementById('td-settings-overlay'); if(o) o.style.display='none'; focusTypeInput(); }
$('td-settings-btn').addEventListener('click',e=>{ e.stopPropagation(); ensureAudio(); openTdSettings(); });
$('td-settings-close').addEventListener('click',()=>{ sfx.click(); closeTdSettings(); });
$('td-settings-overlay').addEventListener('click',e=>{ if(e.target===$('td-settings-overlay')) closeTdSettings(); });
document.addEventListener('keydown',e=>{ if(e.code==='Escape') closeTdSettings(); });
async function startFromSettings(gradeSel,weekSel){
  if(G.mode==='firebase'&&G.hostOnline&&!isWaveLeader()){ toast('👑 主持人在線，請等主持人（第一玩家）開波'); return; }
  const wn=G.wave&&G.wave.phase!=='over'?G.wave.waveNum+1:1;
  await startWave(wn,gradeSel,weekSel,G.wave?G.wave.waveId:null);
}
// 年級/週次下拉雙向同步（主畫面面板 ↔ 設定視窗）
['td-grade-select','td-hud-grade-select'].forEach(id=>{
  const el=$(id); if(!el) return;
  el.addEventListener('change',()=>{
    ['td-grade-select','td-hud-grade-select'].forEach(oid=>{ const o=$(oid); if(o) o.value=el.value; });
    sfx.click(); refreshTdWeekOptions(); renderBankInfo();
  });
});
['td-week-select','td-hud-week-select'].forEach(id=>{
  const el=$(id); if(!el) return;
  el.addEventListener('change',()=>{
    ['td-week-select','td-hud-week-select'].forEach(oid=>{ const o=$(oid); if(o&&[...o.options].some(op=>op.value===el.value)) o.value=el.value; });
    sfx.click(); updateSourceCountHint(); renderBankInfo();
  });
});
$('td-start-btn').addEventListener('click',async ()=>{
  closeTdSettings();
  await startFromSettings($('td-grade-select').value,$('td-week-select').value);
});
/* 主畫面單字來源面板已移除，單字來源統一在守城設定視窗內選年級週次 */
$('td-reset-btn').addEventListener('click',async ()=>{
  if(!isWaveLeader()){ toast('只有第一位玩家（主持人）可以歸零'); return; }
  if(!confirm('重新開局？所有玩家分數與擊破數歸零，波次回到第 1 波。')) return;
  if(G.mode==='local'){ G.myScore=0; G.myKills=0; renderPlayersList(); renderMePanel(); toast('🔄 已歸零，按⚙️設定開始第 1 波'); return; }
  if(!myPlayerRef&&G.mode==='firebase') return;
  const updates={};
  Object.keys(G.lastPlayers).forEach(id=>{ updates[`players/${id}/score`]=0; updates[`players/${id}/kills`]=0; });
  if(roomRef) await update(roomRef,updates).catch(()=>{});
  G.myScore=0; G.myKills=0;
  toast('🔄 分數已歸零');
});
$('td-clear-btn').addEventListener('click',async ()=>{
  if(!confirm('確定結束活動並清場？所有人將離場，資料無法復原。')) return;
  if(G.mode==='local'){ exitToLogin(false); return; }
  if(!isWaveLeader()||!roomRef){ toast('只有第一位玩家（主持人）可以清場'); return; }
  try{ await set(roomRef,{clearedAt:serverTimestamp()}); }catch(e){ console.error(e); toast('⚠️ 清場失敗，請檢查 Firebase 規則'); }
});
$('next-wave-btn').addEventListener('click',()=>{ sfx.click(); startNextWave(); });
$('tower-start-btn').addEventListener('click',async ()=>{ await startFromSettings($('td-grade-select').value,$('td-week-select').value); });
$('pronounce-btn').addEventListener('click',()=>{
  G.pronounce=!G.pronounce;
  $('pronounce-btn').textContent=G.pronounce?'🔊 發音開':'🔇 發音關';
  if(!G.pronounce) stopAllVoices(); else { ensureAudio(); sfx.click(); }
});

/* 示範史萊姆（大廳背景） */
function makeDemoSlimes(){
  clearMonsters();
  const demo=[{mid:'demo0',word:'cat',zh:'貓',phonetic:'/kæt/',route:0,curveOff:0,boss:false,color:ROUTE_COLORS[0],phase:1},
              {mid:'demo1',word:'apple',zh:'蘋果',phonetic:'/ˈæpəl/',route:1,curveOff:1.5,boss:false,color:ROUTE_COLORS[1],phase:3},
              {mid:'demo2',word:'tiger',zh:'老虎',phonetic:'/ˈtaɪɡər/',route:2,curveOff:-1.5,boss:true,color:0xf59e0b,phase:5}];
  demo.forEach((d,i)=>{
    const m={...d,spawnDelay:0,travelMs:999999,dying:0,spoken:true,leakClaiming:false};
    makeSlime(m);
    const p=[0.25,0.45,0.3][i];
    const pos=routePoint(m,p); const pos2=routePoint(m,p+0.02);
    m.group.position.set(pos.x,0.2,pos.z);
    m.group.rotation.y=Math.atan2(pos2.x-pos.x,pos2.z-pos.z);
    G.monsters.set(m.mid,m);
  });
}
makeDemoSlimes();

/* 主迴圈 */
const clock=new THREE.Clock();
let shadowTick=0;
function animate(){
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),0.05);
  if((shadowTick++&3)===0) renderer.shadowMap.needsUpdate=true; // 陰影每 4 幀更新
  const nowMs=Date.now();
  const nowP=performance.now();
  if(G.joined&&G.wave) updateMonsters(nowMs);
  else {
    // 大廳示範史萊姆原地跳動
    for(const m of G.monsters.values()){
      if(m.bodyG){ const sq=1+Math.sin(nowP/200+m.phase)*0.08; m.bodyG.scale.set(sq,1/Math.max(0.6,sq)*0.9,sq); }
      if(m.group) m.group.position.y=Math.abs(Math.sin(nowP/300+m.phase))*0.35;
    }
  }
  updateTowerHead(dt);
  updateLasers(dt);
  updateBursts(dt);
  updateCamera(dt,nowP);
  hudAcc+=dt;
  if(hudAcc>0.12){ hudAcc=0; tickHUD(); }
  renderer.render(scene,camera);
}
/* 小卡可關閉/打開：關閉後標題列移至頂部停靠列置頂排列，按 ＋ 回到原卡片；狀態會記住 */
const COLLAPSIBLE_PANELS=[
  {id:'me-panel',title:'👤 我的狀態',side:'left'},
  {id:'players-panel',title:'👥 守城隊伍',side:'right'},
];
function loadPanelState(){ try{ return JSON.parse(localStorage.getItem('td-panels-v1'))||{}; }catch(e){ return {}; } }
function ensurePanelDocks(){
  const hud=document.getElementById('hud'); if(!hud) return;
  ['left','right'].forEach(side=>{
    if(document.getElementById('dock-'+side)) return;
    const d=document.createElement('div'); d.id='dock-'+side; hud.appendChild(d);
  });
}
/* 停靠列置於同側展開中卡片下方（沒有展開卡片時貼齊上方） */
function layoutPanelDocks(){
  const left=document.getElementById('dock-left'), right=document.getElementById('dock-right');
  if(!left||!right) return;
  const btn=document.getElementById('td-settings-btn'), me=document.getElementById('me-panel');
  const btnVisible=!!(btn&&btn.offsetHeight>0);
  if(me) me.style.top=btnVisible?((btn.offsetTop+btn.offsetHeight+10)+'px'):'12px';
  const visibleLeft=[btn,me].filter(p=>p&&!p.classList.contains('collapsed')&&p.offsetHeight>0);
  left.style.top=visibleLeft.length?((visibleLeft[visibleLeft.length-1].offsetTop+visibleLeft[visibleLeft.length-1].offsetHeight+10)+'px'):'12px';
  const pp=document.getElementById('players-panel');
  const ppOpen=!!(pp&&!pp.classList.contains('collapsed')&&pp.offsetHeight>0);
  right.style.top=ppOpen?((pp.offsetTop+pp.offsetHeight+10)+'px'):'12px';
}
function sortDock(dock){ [...dock.children].sort((a,b)=>(+a.dataset.order||0)-(+b.dataset.order||0)).forEach(c=>dock.appendChild(c)); }
function setPanelCollapsed(panelId,collapsed){
  const el=document.getElementById(panelId); if(!el) return;
  ensurePanelDocks();
  el.classList.toggle('collapsed',collapsed);
  const bar=document.querySelector(`.collapse-bar[data-panel-id="${panelId}"]`);
  if(bar){
    if(collapsed){
      const cfg=COLLAPSIBLE_PANELS.find(c=>c.id===panelId);
      const dock=document.getElementById('dock-'+((cfg&&cfg.side)||'left'));
      if(dock){ dock.appendChild(bar); sortDock(dock); }
    } else {
      el.insertBefore(bar,el.firstChild);
    }
    const btn=bar.querySelector('.panel-toggle-btn');
    if(btn){ btn.textContent=collapsed?'＋':'×'; btn.title=collapsed?'打開此卡片':'關閉此卡片'; }
  }
  const st=loadPanelState(); st[panelId]=collapsed;
  try{ localStorage.setItem('td-panels-v1',JSON.stringify(st)); }catch(e){}
  layoutPanelDocks();
}
function initPanelCollapse(){
  ensurePanelDocks();
  const state=loadPanelState();
  COLLAPSIBLE_PANELS.forEach((cfg,idx)=>{
    const el=document.getElementById(cfg.id); if(!el||el.querySelector('.collapse-bar')) return;
    const bar=document.createElement('div'); bar.className='collapse-bar';
    bar.dataset.panelId=cfg.id; bar.dataset.order=String(idx);
    bar.innerHTML=`<span class="bar-title">${cfg.title}</span><span class="spacer"></span>`;
    const btn=document.createElement('button'); btn.type='button'; btn.className='panel-toggle-btn'; btn.title='關閉此卡片'; btn.textContent='×';
    btn.addEventListener('click',e=>{ e.stopPropagation(); ensureAudio(); const next=!el.classList.contains('collapsed'); setPanelCollapsed(cfg.id,next); if(next) sfx.collapse(); else sfx.expand(); });
    bar.appendChild(btn);
    el.insertBefore(bar,el.firstChild);
    setPanelCollapsed(cfg.id,!!state[cfg.id]);
  });
  layoutPanelDocks();
}
initPanelCollapse();
loadDocumentBank();
refreshTdWeekOptions();
animate();
setTimeout(()=>{ if(!G.joined&&!urlParams.get('spectate')&&!urlParams.get('display')) attemptRestoreSession(); },350);
if(urlParams.get('spectate')==='1'||urlParams.get('display')==='1'){
  setTimeout(()=>{ if(!G.joined) enterFirebase({spectator:true,roomId:urlParams.get('room')||'TD01'}); },450);
}
