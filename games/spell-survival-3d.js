// spell-survival-3d.js — 原 spell-survival-3d.html 的 inline module 抽出至此（邏輯未改，僅 ./shared/ 改為 ../shared/）。
// 資源路徑（document/、characters/ 等）皆相對頁面根目錄，與本檔位置無關。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getDatabase, ref, set, update, get, onValue, serverTimestamp, onDisconnect, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js";
import { FIREBASE_CONFIG } from '../shared/firebase-config.js';
import { loadDocumentBank as loadBankShared } from '../shared/wordbank.js';
import { speakEnglish } from '../shared/utils.js';

/* ================= Firebase（沿用既有專案，設定集中於 shared/firebase-config.js） ================= */
let db = null;
try { db = getDatabase(initializeApp(FIREBASE_CONFIG)); } catch(e){ console.error('Firebase 初始化失敗', e); }

/* ================= 單字題庫（英文, 中文意思, 提示） ================= */
const PRESET_BANK = [
  ['cat','貓','會喵喵叫的小動物'],['dog','狗','人類最好的朋友'],['bird','鳥','會飛的小動物'],
  ['fish','魚','住在水裡'],['egg','蛋','小雞的家，煎來吃'],['milk','牛奶','乳牛擠出來的飲料'],
  ['sun','太陽','早上從東邊升起'],['book','書','可以翻頁閱讀的'],['school','學校','每天去上課的地方'],
  ['apple','蘋果','水果店裡紅紅的水果'],['happy','開心的','心情好時'],['water','水','口渴要喝的'],
  ['tiger','老虎','叢林裡的大貓'],['panda','熊貓','愛吃竹子的動物'],['rabbit','兔子','耳朵長長的動物'],
  ['banana','香蕉','猴子喜歡的水果'],['orange','橘子','橘色、酸酸甜甜的水果'],['school','學校','去上課的地方'],
  ['teacher','老師','在教室教我們的人'],['friend','朋友','一起玩的好夥伴'],['summer','夏天','最熱的季節'],
  ['winter','冬天','最冷的季節，會下雪'],['mountain','山','高高的'],['river','河流','水流的地方'],
  ['rainbow','彩虹','雨後天上出現的七彩橋'],['butterfly','蝴蝶','花叢裡飛舞的昆蟲'],['elephant','大象','耳朵大大的動物'],
  ['chocolate','巧克力','甜甜的糖果'],['umbrella','雨傘','下雨時撐著'],['computer','電腦','可以打遊戲的機器'],
  ['library','圖書館','可以借書的地方'],['hospital','醫院','生病去的地方'],['playground','遊樂場','盪鞦韆溜滑梯的地方'],
  ['adventure','冒險','刺激的旅程'],['sunshine','陽光','溫暖的太陽光'],['breakfast','早餐','早上吃的飯'],
  ['birthday','生日','蛋糕和蠟燭的日子'],['telephone','電話','可以跟遠方的朋友講話'],['basketball','籃球','投進籃筐的球類運動'],
  ['strawberry','草莓','紅紅的小水果，上面有籽'],['crocodile','鱷魚','嘴巴大大的爬蟲類'],['mountain','高山','爬上去很累'],
  ['watermelon','西瓜','夏天吃、綠皮紅肉'],['pineapple','鳳梨','刺刺的水果，黃黃的'],
].map(([word,zh,hint])=>({word,zh,hint}));
const PALETTE = ['#ff5da2','#38bdf8','#ffd93d','#6bcb77','#9b5de5','#ff8c42','#ef476f','#00c9c8','#f72585','#4cc9f0'];
const MAX_PLAYERS = 30;
const BOT_NAMES = ['阿瓜','米粒','豆豆','企鵝哥','巧克力','布丁','小丸子','泡泡','星星','雷雷','棉花糖','啾啾','波波','牛奶','起司','薯條','檸檬','西瓜','草莓','藍莓','葡萄','芒果','櫻桃','蘋果','香蕉','橘子','小熊','兔兔','貓咪'];
const $ = (id)=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
function hashStr(s){let h=0;for(let i=0;i<s.length;i++){h=(h*31+s.charCodeAt(i))|0;}return Math.abs(h);}
function sanitizeRoom(id){const c=(id||'SPELL01').trim().replace(/[.#$\[\]\/]/g,'_').slice(0,32)||'SPELL01';return c==='_index'?'_index_room':c;}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

/* ================= 音效合成 ================= */
let audioCtx=null, muted=false;
function ensureAudio(){ if(!audioCtx){ try{audioCtx=new (window.AudioContext||window.webkitAudioContext)();}catch(e){} } if(audioCtx&&audioCtx.state==='suspended') audioCtx.resume().catch(()=>{}); return audioCtx; }
function tone(freq,dur=0.15,type='sine',vol=0.22,slideTo=null){
  if(muted) return; const ctx=ensureAudio(); if(!ctx) return;
  const o=ctx.createOscillator(), g=ctx.createGain(); o.connect(g); g.connect(ctx.destination);
  const t=ctx.currentTime; o.type=type; o.frequency.setValueAtTime(freq,t);
  if(slideTo) o.frequency.exponentialRampToValueAtTime(slideTo,t+dur);
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(0.01,t+dur);
  o.start(t); o.stop(t+dur+0.02);
}
const sfx={
  correct:(i)=>{ tone(520*Math.pow(1.122,i),0.28,'triangle',0.28); setTimeout(()=>tone(780*Math.pow(1.122,i),0.22,'sine',0.18),60); },
  wrong:()=>tone(160,0.25,'sawtooth',0.20,90),
  jump:()=>tone(300,0.18,'sine',0.15,620),
  dive:()=>tone(700,0.22,'sine',0.16,240),
  count:()=>tone(440,0.15,'square',0.16),
  go:()=>{ tone(880,0.35,'square',0.22); setTimeout(()=>tone(1174,0.3,'triangle',0.2),90); },
  finish:()=>{ [523,659,784,1046].forEach((f,i)=>setTimeout(()=>tone(f,0.32,'triangle',0.24),i*110)); },
  splash:()=>{ tone(220,0.4,'sine',0.22,60); tone(140,0.5,'triangle',0.18,50); },
  click:()=>tone(660,0.08,'sine',0.12),
  land:()=>tone(150,0.14,'triangle',0.16,70),
  step:()=>tone(170+Math.random()*50,0.07,'triangle',0.045,120),
  collapse:()=>tone(520,0.18,'sine',0.14,220),
  expand:()=>tone(260,0.18,'sine',0.14,560),
  swoosh:()=>tone(300,0.22,'sine',0.13,760),
  warn:()=>tone(880,0.09,'square',0.13),
};

/* 背景音樂（自由練習）：WebAudio 合成循環琶音＋低音，無外部音樂檔；跟隨全域靜音 */
let bgmEnabled=true, bgmTimer=null, bgmGain=null, bgmStep=0, bgmNextAt=0;
const BGM_CHORDS=[{root:48,off:[0,4,7,12]},{root:45,off:[0,3,7,12]},{root:41,off:[0,4,7,12]},{root:43,off:[0,4,7,12]}]; // C Am F G
const BGM_PATTERN=[0,1,2,1,0,1,2,3];
function midiFreq(m){ return 440*Math.pow(2,(m-69)/12); }
function bgmNote(freq,at,dur,type,vol){
  const ctx=audioCtx; if(!ctx||!bgmGain) return;
  const o=ctx.createOscillator(), g=ctx.createGain();
  o.type=type; o.frequency.setValueAtTime(freq,at);
  g.gain.setValueAtTime(0,at); g.gain.linearRampToValueAtTime(vol,at+0.03); g.gain.exponentialRampToValueAtTime(0.001,at+dur);
  o.connect(g); g.connect(bgmGain); o.start(at); o.stop(at+dur+0.05);
}
function bgmPlayStep(step,at){
  const bar=Math.floor(step/8)%4; const ch=BGM_CHORDS[bar]; const pos=step%8;
  if(pos===0) bgmNote(midiFreq(ch.root),at,0.9,'sine',0.10);
  bgmNote(midiFreq(ch.root+12+ch.off[BGM_PATTERN[pos]]),at,0.26,'triangle',0.05);
  if(pos%4===0) bgmNote(midiFreq(ch.root+24),at,0.5,'sine',0.022);
}
function startBGM(){
  if(!bgmEnabled||bgmTimer) return;
  const ctx=ensureAudio(); if(!ctx) return;
  if(!bgmGain){ bgmGain=ctx.createGain(); bgmGain.gain.value=muted?0:0.9; bgmGain.connect(ctx.destination); }
  bgmStep=0; bgmNextAt=ctx.currentTime+0.08;
  const stepDur=60/112/2;
  bgmTimer=setInterval(()=>{
    if(!audioCtx) return;
    while(bgmNextAt<audioCtx.currentTime+0.35){ bgmPlayStep(bgmStep,bgmNextAt); bgmStep++; bgmNextAt+=stepDur; }
  },90);
  updateBgmBtn();
}
function stopBGM(){ if(bgmTimer){ clearInterval(bgmTimer); bgmTimer=null; } }
function updateBgmBtn(){ const b=document.getElementById('free-bgm-btn'); if(b) b.textContent=bgmEnabled?'🎵 背景音樂：開（自由練習）':'🎵 背景音樂：關'; }

/* ================= 全域狀態 ================= */
const G = {
  mode:'none', // firebase | local
  joined:false, spectator:false, isHost:false, exiting:false,
  myId:'p_'+Math.random().toString(36).slice(2,9), myName:'', myColor:PALETTE[0], myNumber:0,
  roomId:'SPELL01',
  round:null, roundId:null, lastPhaseShown:'', resultShownFor:null, hostFinishSent:null,
  claims:{}, tiles:[], tileById:new Map(),
  lastPlayers:{}, remotes:new Map(), bots:[], falling:[],
  docBank:{}, docLoaded:false, // document/grade*.json 題庫（依年級）
  hostOnline:false, hostName:'', // 主持人 presence（無主持人時開放自由練習）
  me:null, // 本地玩家 bean 物件
  localScores:{}, hostWordIdx:0, lastWord:'',
  revealTimer:null, revealIdx:0, revealedTiles:new Set(),
  sessionSavedAt:0, baselineClearedAt:null, firstClearedSeen:false,
  camYaw:0, camPitch:0.42, camDist:11.5,
};
let selectedColor = PALETTE[hashStr(G.myId)%PALETTE.length];
// 登入顏色選擇
(function buildSwatches(){
  const wrap=$('color-swatches');
  PALETTE.forEach(c=>{
    const b=document.createElement('button'); b.className='swatch'+(c===selectedColor?' selected':''); b.style.background=c; b.title=c;
    b.addEventListener('click',()=>{ selectedColor=c; wrap.querySelectorAll('.swatch').forEach(el=>el.classList.toggle('selected',el===b)); sfx.click(); });
    wrap.appendChild(b);
  });
  // 開始圖卡的 26 個字母磚（A–Z）
  const strip=$('alpha-strip');
  if(strip){
    'abcdefghijklmnopqrstuvwxyz'.split('').forEach((ch,i)=>{
      const s=document.createElement('span'); s.className='alpha-tile';
      s.style.background=PALETTE[i%PALETTE.length]; s.textContent=ch;
      strip.appendChild(s);
    });
  }
})();
const urlParams=new URLSearchParams(location.search);
if(urlParams.get('room')) $('room-input').value=sanitizeRoom(urlParams.get('room'));

/* ================= Three.js 場景 ================= */
const container=$('scene-container');
const renderer=new THREE.WebGLRenderer({antialias:true});
const lowEndDevice=((navigator.hardwareConcurrency||8)<=4)||/Android|iPhone|iPad/i.test(navigator.userAgent); // 低階裝置降畫質（學校平板/舊手機）
renderer.setPixelRatio(Math.min(devicePixelRatio,lowEndDevice?1.5:2));
renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=!lowEndDevice; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.outputColorSpace=THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x8ed8ff);
scene.fog=new THREE.Fog(0xbdefff,55,110);
const camera=new THREE.PerspectiveCamera(58,innerWidth/innerHeight,0.1,300);
camera.position.set(0,16,28);
const hemi=new THREE.HemisphereLight(0xeaf6ff,0x8a6cff,0.95); scene.add(hemi);
const sun=new THREE.DirectionalLight(0xffffff,1.9);
sun.position.set(18,30,12); sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);
sun.shadow.camera.left=-30; sun.shadow.camera.right=30; sun.shadow.camera.top=30; sun.shadow.camera.bottom=-30; sun.shadow.camera.far=80;
scene.add(sun);
addEventListener('resize',()=>{ camera.aspect=innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth,innerHeight); });

const ARENA_R=22;
/* 史萊姆池 */
const slimeGeo=new THREE.CircleGeometry(75,48);
const slimeOrig=slimeGeo.attributes.position.array.slice();
const slime=new THREE.Mesh(slimeGeo,new THREE.MeshStandardMaterial({color:0xff69b4,roughness:0.25,metalness:0.05,transparent:true,opacity:0.96}));
slime.rotation.x=-Math.PI/2; slime.position.y=-2.8; scene.add(slime);
const bubbles=[];
for(let i=0;i<26;i++){
  const a=Math.random()*Math.PI*2, r=25+Math.random()*42;
  const b=new THREE.Mesh(new THREE.SphereGeometry(0.5+Math.random()*0.9,12,10),new THREE.MeshStandardMaterial({color:0xff9fd0,roughness:0.3,transparent:true,opacity:0.85}));
  b.position.set(Math.cos(a)*r,-2.75,Math.sin(a)*r); b.userData.ph=Math.random()*9; scene.add(b); bubbles.push(b);
}
/* 場地（圓柱＋彩色側面＋圖案圓頂） */
function arenaTopTexture(){
  const c=document.createElement('canvas'); c.width=c.height=1024; const x=c.getContext('2d');
  const g=x.createRadialGradient(512,512,60,512,512,512); g.addColorStop(0,'#58c7ff'); g.addColorStop(0.75,'#3aa7ff'); g.addColorStop(1,'#7c3aed');
  x.fillStyle=g; x.fillRect(0,0,1024,1024);
  x.strokeStyle='rgba(255,255,255,0.55)'; x.lineWidth=10;
  [150,280,410].forEach(r=>{ x.beginPath(); x.arc(512,512,r,0,Math.PI*2); x.stroke(); });
  const cols=['#ff5da2','#ffd93d','#6bcb77','#ffffff','#ff8c42'];
  for(let i=0;i<260;i++){ x.fillStyle=cols[i%cols.length]; const a=Math.random()*Math.PI*2,r=80+Math.random()*420; x.save(); x.translate(512+Math.cos(a)*r,512+Math.sin(a)*r); x.rotate(Math.random()*3); x.fillRect(-7,-3,14,6); x.restore(); }
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t;
}
function arenaSideTexture(){
  const c=document.createElement('canvas'); c.width=1024; c.height=128; const x=c.getContext('2d');
  const cols=['#ff5da2','#ffd93d','#38bdf8','#6bcb77','#9b5de5','#ff8c42'];
  for(let i=0;i<24;i++){ x.fillStyle=cols[i%cols.length]; x.fillRect(i*1024/24,0,1024/24,128); }
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.wrapS=THREE.RepeatWrapping; t.repeat.set(3,1); return t;
}
const arena=new THREE.Mesh(new THREE.CylinderGeometry(ARENA_R,ARENA_R*0.94,1.1,72),
  [new THREE.MeshStandardMaterial({map:arenaSideTexture(),roughness:0.5}),
   new THREE.MeshStandardMaterial({map:arenaTopTexture(),roughness:0.55}),
   new THREE.MeshStandardMaterial({color:0x334155})]);
arena.position.y=-0.55; arena.receiveShadow=true; scene.add(arena);
const rim=new THREE.Mesh(new THREE.TorusGeometry(ARENA_R,0.42,14,90),new THREE.MeshStandardMaterial({color:0xffd93d,roughness:0.35,emissive:0x664d00}));
rim.rotation.x=Math.PI/2; rim.position.y=0.12; rim.castShadow=true; scene.add(rim);
/* 中央頒獎台 */
const podium=new THREE.Mesh(new THREE.CylinderGeometry(3.1,3.4,0.45,40),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.35}));
podium.position.y=0.22; podium.receiveShadow=true; podium.castShadow=true; scene.add(podium);
const podiumRing=new THREE.Mesh(new THREE.TorusGeometry(3.1,0.14,10,50),new THREE.MeshStandardMaterial({color:0xff5da2,emissive:0x881144,roughness:0.3}));
podiumRing.rotation.x=Math.PI/2; podiumRing.position.y=0.46; scene.add(podiumRing);
/* 雲朵、柱子、拱門裝飾 */
const decorAnim=[];
function makeCloud(x,y,z,s){
  const g=new THREE.Group(); const m=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1,transparent:true,opacity:0.95});
  [[0,0,0,2.2],[2,0.2,0,1.6],[-2,0.1,0,1.5],[0.8,0.7,0,1.4]].forEach(([a,b,c,r])=>{ const mm=new THREE.Mesh(new THREE.SphereGeometry(r,14,10),m); mm.position.set(a,b,c); mm.scale.y=0.55; g.add(mm); });
  g.position.set(x,y,z); g.scale.setScalar(s); scene.add(g); decorAnim.push({g,ph:Math.random()*9,baseX:x});
}
makeCloud(-30,15,-38,1.6); makeCloud(34,17,-30,1.3); makeCloud(8,19,-48,1.9); makeCloud(-42,13,8,1.2); makeCloud(44,14,14,1.5); makeCloud(0,21,44,1.4);
for(let i=0;i<8;i++){
  const a=i/8*Math.PI*2+0.39, x=Math.cos(a)*27, z=Math.sin(a)*27;
  const col=new THREE.Color(PALETTE[i%PALETTE.length]);
  const pillar=new THREE.Mesh(new THREE.CylinderGeometry(0.9,1.15,7,16),new THREE.MeshStandardMaterial({color:col,roughness:0.45}));
  pillar.position.set(x,0.7,z); pillar.castShadow=true; scene.add(pillar);
  const ball=new THREE.Mesh(new THREE.SphereGeometry(1.25,18,14),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.3}));
  ball.position.set(x,4.9,z); ball.castShadow=true; scene.add(ball); decorAnim.push({g:ball,ph:i*1.3,ball:true,baseY:4.9});
}
for(let i=0;i<4;i++){
  const a=i/4*Math.PI*2+0.78;
  const arch=new THREE.Group();
  const tor=new THREE.Mesh(new THREE.TorusGeometry(4.2,0.5,12,28,Math.PI),new THREE.MeshStandardMaterial({color:new THREE.Color(PALETTE[(i*2)%PALETTE.length]),roughness:0.4}));
  tor.castShadow=true; arch.add(tor);
  arch.position.set(Math.cos(a)*20.5,0,Math.sin(a)*20.5); arch.rotation.y=-a+Math.PI/2; scene.add(arch);
}
/* 環境五彩紙屑 */
const CONF_N=260, confPos=new Float32Array(CONF_N*3), confCol=new Float32Array(CONF_N*3);
for(let i=0;i<CONF_N;i++){
  const a=Math.random()*Math.PI*2,r=Math.random()*34;
  confPos[i*3]=Math.cos(a)*r; confPos[i*3+1]=Math.random()*20; confPos[i*3+2]=Math.sin(a)*r;
  const c=new THREE.Color(PALETTE[i%PALETTE.length]); confCol[i*3]=c.r; confCol[i*3+1]=c.g; confCol[i*3+2]=c.b;
}
const confGeo=new THREE.BufferGeometry();
confGeo.setAttribute('position',new THREE.BufferAttribute(confPos,3));
confGeo.setAttribute('color',new THREE.BufferAttribute(confCol,3));
const confetti=new THREE.Points(confGeo,new THREE.PointsMaterial({size:0.22,vertexColors:true,transparent:true,opacity:0.85}));
scene.add(confetti);
/* 爆發粒子 */
const bursts=[];
function burst(pos,colorHex,n=26,spread=3.4,up=6.5,size=0.2){
  const geo=new THREE.BufferGeometry(); const arr=new Float32Array(n*3); const vel=[];
  for(let i=0;i<n;i++){ arr[i*3]=pos.x; arr[i*3+1]=pos.y; arr[i*3+2]=pos.z;
    const a=Math.random()*Math.PI*2, s=Math.random()*spread;
    vel.push(new THREE.Vector3(Math.cos(a)*s,up*(0.4+Math.random()*0.8),Math.sin(a)*s)); }
  geo.setAttribute('position',new THREE.BufferAttribute(arr,3));
  const mat=new THREE.PointsMaterial({color:colorHex,size,transparent:true,opacity:1});
  const pts=new THREE.Points(geo,mat); scene.add(pts);
  bursts.push({pts,vel,life:0,ttl:0.95});
}
function updateBursts(dt){
  for(let i=bursts.length-1;i>=0;i--){
    const b=bursts[i]; b.life+=dt;
    const attr=b.pts.geometry.attributes.position;
    for(let j=0;j<b.vel.length;j++){ const v=b.vel[j]; v.y-=11*dt;
      attr.array[j*3]+=v.x*dt; attr.array[j*3+1]+=v.y*dt; attr.array[j*3+2]+=v.z*dt; }
    attr.needsUpdate=true; b.pts.material.opacity=Math.max(0,1-b.life/b.ttl);
    if(b.life>=b.ttl){ scene.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose(); bursts.splice(i,1); }
  }
}

/* ================= 字母磚塊 ================= */
const tileBodyGeo=new RoundedBoxGeometry(2.35,0.55,2.35,3,0.14);
const tileLetterGeo=new THREE.PlaneGeometry(1.95,1.95);
const letterTexCache=new Map();
function letterTexture(letter){
  // 顯示大小寫與單字原文一致（不強制轉大寫）
  if(letterTexCache.has(letter)) return letterTexCache.get(letter);
  const c=document.createElement('canvas'); c.width=c.height=256; const x=c.getContext('2d');
  x.font='900 158px "Arial Black", Arial, sans-serif'; x.textAlign='center'; x.textBaseline='middle';
  x.lineWidth=18; x.strokeStyle='rgba(255,255,255,0.95)';
  x.strokeText(letter,128,140);
  x.fillStyle='#26304d'; x.fillText(letter,128,140);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4;
  letterTexCache.set(letter,t); return t;
}
function clearTiles(){
  for(const t of G.tiles){ scene.remove(t.group); t.bodyMat.dispose(); t.letterMat.dispose(); }
  G.tiles=[]; G.tileById.clear(); G.revealedTiles.clear();
  if(G.revealTimer){ clearInterval(G.revealTimer); G.revealTimer=null; }
}
function createTiles(tileList){
  clearTiles();
  const now=performance.now();
  tileList.forEach((td,i)=>{
    const group=new THREE.Group();
    const bodyMat=new THREE.MeshStandardMaterial({color:new THREE.Color(td.color||'#ffffff'),roughness:0.35,metalness:0.02});
    const body=new THREE.Mesh(tileBodyGeo,bodyMat); body.castShadow=true; body.receiveShadow=true; group.add(body);
    const letterMat=new THREE.MeshBasicMaterial({map:letterTexture(td.letter),transparent:true});
    const lp=new THREE.Mesh(tileLetterGeo,letterMat); lp.rotation.x=-Math.PI/2; lp.position.y=0.285; group.add(lp);
    group.position.set(td.x,0.28,td.z);
    group.scale.setScalar(0.01);
    scene.add(group);
    const tile={id:td.id,letter:String(td.letter),x:td.x,z:td.z,color:td.color,group,bodyMat,letterMat,
      baseY:0.28,spawnAt:now+i*55,bounceAt:0,wrongUntil:0,claimedByMe:false,claimedByOther:null,idx:i};
    G.tiles.push(tile); G.tileById.set(tile.id,tile);
  });
  applyClaimsToTiles();
}
function applyClaimsToTiles(){
  for(const t of G.tiles){
    const cl=G.claims && G.claims[t.id];
    if(cl && cl.pid!==G.myId){ t.claimedByOther=cl; }
    else if(t.claimedByOther && (!cl || cl.pid===G.myId)) { if(!(G.me&&G.me.claimed.has(t.id))) t.claimedByOther=null; }
  }
}
function tileUnder(x,z){
  for(const t of G.tiles){ if(Math.abs(x-t.x)<1.18 && Math.abs(z-t.z)<1.18) return t; }
  return null;
}
function easeOutBack(x){ const c=1.70158; return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2); }
function updateTiles(now){
  for(const t of G.tiles){
    const born=clamp((now-t.spawnAt)/480,0,1);
    let targetY=t.baseY;
    if(t.claimedByMe) targetY=t.baseY-0.15;
    // 正確踩亮彈跳
    const bounceAge=(now-t.bounceAt)/600;
    if(t.bounceAt && bounceAge<1) targetY-=Math.sin(bounceAge*Math.PI)*0.22;
    if(!t.claimedByMe && !t.claimedByOther) targetY+=Math.sin(now/650+t.idx*1.7)*0.018;
    t.group.position.y=lerp(t.group.position.y,targetY,0.35);
    const sc=Math.max(0.01,easeOutBack(born)); t.group.scale.setScalar(sc);
    // 搖晃（踩錯）
    if(now<t.wrongUntil){ t.group.position.x=t.x+Math.sin(now*0.09)*0.09*((t.wrongUntil-now)/450); }
    else t.group.position.x=t.x;
    // 顏色狀態
    if(now<t.wrongUntil){ t.bodyMat.color.set(0xef4444); t.bodyMat.emissive.setHex(0x7f1d1d); }
    else if(G.revealedTiles.has(t.id)){ t.bodyMat.color.set(0xfacc15); t.bodyMat.emissive.setHex(0x854d0e); }
    else if(t.claimedByMe){ t.bodyMat.color.set(G.myColor); t.bodyMat.emissive.setHex(0x14532d); }
    else if(t.claimedByOther){ t.bodyMat.color.set(t.claimedByOther.color||'#64748b'); t.bodyMat.emissive.setHex(0x111827); }
    else { t.bodyMat.color.set(t.color); t.bodyMat.emissive.setHex(0x000000); }
  }
}
/* 生成磚塊布局（主持人決定，全體一致） */
function genTileLayout(wordEntry,mode){
  const word=wordEntry.word.toLowerCase();
  const letters=[];
  const copies = mode==='exclusive' ? 3 : 1;
  for(let c=0;c<copies;c++) word.split('').forEach(ch=>letters.push(ch));
  const nDistr = clamp(Math.round(word.length*0.7),3,8);
  const alpha='abcdefghijklmnopqrstuvwxyz';
  const uniq=[...new Set(word.split(''))];
  for(let i=0;i<nDistr;i++){
    if(Math.random()<0.35 && uniq.length) letters.push(uniq[Math.floor(Math.random()*uniq.length)]);
    else letters.push(alpha[Math.floor(Math.random()*26)]);
  }
  // 位置網格（避開中央頒獎台）
  const pts=[];
  for(let x=-17.5;x<=17.6;x+=3.45) for(let z=-17.5;z<=17.6;z+=3.45){
    const jx=x+(Math.random()-0.5)*0.9, jz=z+(Math.random()-0.5)*0.9;
    const d=Math.hypot(jx,jz);
    if(d>5.2 && d<19.2) pts.push({x:Math.round(jx*10)/10,z:Math.round(jz*10)/10});
  }
  for(let i=pts.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [pts[i],pts[j]]=[pts[j],pts[i]]; }
  for(let i=letters.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [letters[i],letters[j]]=[letters[j],letters[i]]; }
  return letters.map((ch,i)=>({ id:'t'+i+'_'+Math.random().toString(36).slice(2,6), letter:ch,
    x:pts[i].x, z:pts[i].z, color:PALETTE[Math.floor(Math.random()*PALETTE.length)] }));
}

/* ================= 糖豆人角色 ================= */
function nameSprite(text,colorHex,isMe){
  const c=document.createElement('canvas'); c.width=512; c.height=128; const x=c.getContext('2d');
  x.fillStyle=isMe?'rgba(120,53,15,0.88)':'rgba(15,10,40,0.78)';
  x.beginPath(); x.roundRect(46,22,420,84,42); x.fill();
  x.lineWidth=6; x.strokeStyle=colorHex; x.stroke();
  x.font='900 52px "Segoe UI", Arial'; x.textAlign='center'; x.textBaseline='middle'; x.fillStyle='#fff';
  x.fillText(text.slice(0,10),256,66);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace;
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthTest:true}));
  sp.scale.set(2.35,0.59,1); sp.position.y=2.32; return sp;
}
function formatBeanNumber(n){
  const v=clamp(parseInt(n,10)||0,1,MAX_PLAYERS);
  return '#'+String(v).padStart(2,'0');
}
function displayBeanNumber(entryOrBean){
  const n=entryOrBean&&(entryOrBean.number||0);
  if(n) return formatBeanNumber(n);
  const id=entryOrBean&&entryOrBean.id?entryOrBean.id:'';
  return formatBeanNumber((hashStr(id)%MAX_PLAYERS)+1);
}
const bibTexCache=new Map(), cachedBibTextures=new Set(); // 號碼布紋理是固定集合（號碼×顏色），快取共用避免每隻角色重建
function bibTexture(number,colorHex){
  const cacheKey=number+'|'+colorHex;
  if(bibTexCache.has(cacheKey)) return bibTexCache.get(cacheKey);
  const c=document.createElement('canvas'); c.width=256; c.height=192; const x=c.getContext('2d');
  x.fillStyle='#ffffff'; x.beginPath(); x.roundRect(10,10,236,172,30); x.fill();
  x.lineWidth=14; x.strokeStyle=colorHex||'#26304d'; x.stroke();
  x.font='900 88px "Arial Black", Arial, sans-serif'; x.textAlign='center'; x.textBaseline='middle';
  x.fillStyle='#26304d'; x.fillText(formatBeanNumber(number),128,102);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; bibTexCache.set(cacheKey,t); cachedBibTextures.add(t); return t;
}
function makeBean(colorHex,name,id,isMe,number){
  const group=new THREE.Group();
  const bodyG=new THREE.Group(); group.add(bodyG);
  const col=new THREE.Color(colorHex);
  const bodyMat=new THREE.MeshStandardMaterial({color:col,roughness:0.38});
  const body=new THREE.Mesh(new THREE.CapsuleGeometry(0.5,0.55,6,18),bodyMat);
  body.position.y=0.98; body.castShadow=true; bodyG.add(body);
  const belly=new THREE.Mesh(new THREE.SphereGeometry(0.42,18,14),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.5,transparent:true,opacity:0.9}));
  belly.scale.set(0.82,1.0,0.55); belly.position.set(0,0.78,0.30); bodyG.add(belly);
  // 號碼布（胸前 + 背後各一塊，讓其他玩家從任何角度都認得出你是幾號）
  const beanNumber = number ? clamp(parseInt(number,10)||1,1,MAX_PLAYERS) : ((hashStr(id)%MAX_PLAYERS)+1);
  const bibMats=[];
  [false,true].forEach(isBack=>{
    const bibMat=new THREE.MeshBasicMaterial({map:bibTexture(beanNumber,colorHex),transparent:true});
    const bib=new THREE.Mesh(new THREE.PlaneGeometry(0.54,0.4),bibMat);
    bib.position.set(0,0.92,isBack?-0.515:0.545);
    if(isBack) bib.rotation.y=Math.PI;
    bodyG.add(bib); bibMats.push(bibMat);
  });
  const face=new THREE.Mesh(new THREE.SphereGeometry(0.34,20,16),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.45}));
  face.scale.set(1.05,0.82,0.5); face.position.set(0,1.32,0.38); bodyG.add(face);
  const eyeMat=new THREE.MeshBasicMaterial({color:0x181828});
  [-0.13,0.13].forEach(ex=>{ const e=new THREE.Mesh(new THREE.SphereGeometry(0.06,10,8),eyeMat); e.position.set(ex,1.36,0.55); bodyG.add(e); });
  const mouth=new THREE.Mesh(new THREE.TorusGeometry(0.11,0.022,8,16,Math.PI),eyeMat);
  mouth.position.set(0,1.22,0.555); mouth.rotation.z=Math.PI; bodyG.add(mouth);
  const arms=[];
  [-1,1].forEach(side=>{
    const pivot=new THREE.Group(); pivot.position.set(side*0.52,1.12,0);
    const arm=new THREE.Mesh(new THREE.CapsuleGeometry(0.11,0.3,4,10),bodyMat);
    arm.position.y=-0.24; arm.castShadow=true; pivot.add(arm); bodyG.add(pivot); arms.push(pivot);
  });
  const feet=[];
  [-1,1].forEach(side=>{
    const f=new THREE.Mesh(new THREE.SphereGeometry(0.17,12,10),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.5}));
    f.scale.set(1,0.55,1.3); f.position.set(side*0.2,0.09,0.06); f.castShadow=true; bodyG.add(f); feet.push(f);
  });
  const sprite=nameSprite(name,colorHex,isMe); group.add(sprite);
  let arrow=null;
  if(isMe){
    arrow=new THREE.Mesh(new THREE.ConeGeometry(0.24,0.5,4),new THREE.MeshStandardMaterial({color:0xffd93d,emissive:0x996a00,roughness:0.3}));
    arrow.rotation.x=Math.PI; arrow.position.y=2.85; group.add(arrow);
  }
  scene.add(group);
  const bean={id,name,color:colorHex,group,bodyG,bodyMat,arms,feet,arrow,sprite,number:beanNumber,
    setNumber(n){
      const v=clamp(parseInt(n,10)||beanNumber,1,MAX_PLAYERS); bean.number=v;
      const tex=bibTexture(v,colorHex);
      bibMats.forEach(m=>{ if(m.map) m.map.dispose(); m.map=tex; m.needsUpdate=true; });
    },
    pos:new THREE.Vector3(), vel:new THREE.Vector3(), heading:Math.random()*6.28,
    targetPos:new THREE.Vector3(), targetHeading:0, progress:0, claimed:new Set(), mistakes:0,
    status:'waiting', finishedAt:0, lastTileId:null, bobPhase:Math.random()*9, grounded:true,
    vy:0, slowUntil:0, diveUntil:0, diveCdUntil:0, landSquash:0, lastStepAt:0, lastStepTile:null,
    scoredRound:null, celebrateAt:0, splashed:false, isBot:false, speedMul:1, thinkAt:0, targetTile:null, jumpCd:0};
  return bean;
}
const SPAWN_SLOTS=[];
[4.2,5.7,7.2].forEach((radius,ring)=>{
  for(let i=0;i<10;i++){ const a=(i/10)*Math.PI*2+ring*0.31; SPAWN_SLOTS.push(new THREE.Vector3(Math.cos(a)*radius,0,Math.sin(a)*radius)); }
});
function spawnPosFor(id,slotHint){
  const hint=parseInt(slotHint,10);
  const idx=hint?clamp(hint-1,0,MAX_PLAYERS-1):(hashStr(id)%MAX_PLAYERS);
  return SPAWN_SLOTS[idx].clone();
}
/* 死亡等待區：中央圓圈（頒獎台）內的固定站位，依號碼排開，半徑縮放至頒獎台範圍 */
function deathCirclePosFor(bean){
  const slot=clamp((parseInt(bean&&bean.number,10)||1)-1,0,MAX_PLAYERS-1);
  const p=SPAWN_SLOTS[slot].clone().multiplyScalar(0.35);
  p.y=0.45;
  return p;
}
function disposeBean(b){
  scene.remove(b.group);
  b.group.traverse(o=>{ if(o.geometry) o.geometry.dispose(); if(o.material){ (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{ if(m.map&&!cachedBibTextures.has(m.map)) m.map.dispose(); m.dispose(); }); } }); // 共用號碼布紋理不釋放
}
function beanAnim(b,dt,now){
  const speed=Math.hypot(b.vel.x,b.vel.z);
  const sf=clamp(speed/9,0,1.4);
  b.bobPhase+=dt*(3+speed*1.35);
  const bobY=b.grounded?Math.abs(Math.sin(b.bobPhase))*0.14*sf:0;
  b.bodyG.position.y=bobY;
  const diving=now<b.diveUntil;
  b.bodyG.rotation.x=lerp(b.bodyG.rotation.x, diving?1.05:(b.grounded?sf*0.16:-0.08),0.22);
  const swing=Math.sin(b.bobPhase)*0.85*sf;
  if(b.arms[0]) b.arms[0].rotation.x=diving?-2.4:swing;
  if(b.arms[1]) b.arms[1].rotation.x=diving?-2.4:-swing;
  if(b.feet[0]) b.feet[0].position.z=0.06+Math.sin(b.bobPhase)*0.16*sf;
  if(b.feet[1]) b.feet[1].position.z=0.06-Math.sin(b.bobPhase)*0.16*sf;
  let sy=1, sxz=1;
  if(!b.grounded && b.vy>1){ sy=1.09; sxz=0.96; }
  if(now<b.landSquash){ sy=0.82; sxz=1.12; }
  b.bodyG.scale.set(sxz,sy,sxz);
  b.group.position.copy(b.pos);
  // 朝向平滑
  let dh=b.heading-b.group.rotation.y;
  while(dh>Math.PI)dh-=Math.PI*2; while(dh<-Math.PI)dh+=Math.PI*2;
  b.group.rotation.y+=dh*Math.min(1,dt*14);
  if(b.arrow&&b.arrow.visible) b.arrow.position.y=2.85+Math.sin(now/220)*0.14;
}
function groundHeightAt(x,z){
  if(Math.hypot(x,z)<3.15) return 0.45;
  const t=tileUnder(x,z);
  if(t) return 0.56;
  return 0;
}

/* ================= 備案題庫（不自訂：僅內建，document 載入失敗時使用） ================= */
function fullBank(){ const seen=new Set(); const out=[];
  for(const w of PRESET_BANK){ const k=w.word.toLowerCase(); if(!seen.has(k)){ seen.add(k); out.push(w); } }
  return out;
}
function renderBankInfo(){
  const el=$('host-bank-info'); if(!el) return;
  const docCounts=[3,4,5,6].map(g=>`${g}年級:${(G.docBank&&G.docBank[g]?G.docBank[g].length:0)}`).join(' · ');
  const docTotal=[3,4,5,6,7].reduce((s,g)=>s+((G.docBank&&G.docBank[g])?G.docBank[g].length:0),0);
  const eff=effectivePickBank();
  const warn = G.docLoaded&&docTotal===0 ? '<br><span style="color:#fbbf24;">⚠️ document 載入失敗（file:// 直接開會被瀏覽器擋，請用 node server.js 開啟），目前改用備案題庫。</span>' : '';
  el.innerHTML=`📖 document 題庫（${docCounts}）<br>🎲 目前來源共 <b style="color:#4ade80;">${eff.length}</b> 題，隨機出題盡量不重複上一題${warn}`;
}

/* 發音偏好 + 錯題本（localStorage） */
const escapeRegExp = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let speakEnabled = (() => { try { return localStorage.getItem('spellSpeakEnabled') !== '0'; } catch (e) { return true; } })();
function setSpeakEnabled(v){
  speakEnabled = v;
  try { localStorage.setItem('spellSpeakEnabled', v ? '1' : '0'); } catch (e) {}
  const b = $('q-speak-btn');
  if (b) { b.textContent = v ? '🔊' : '🔇'; b.title = v ? '發音：開（每次新題會唸單字，點按可重唸）' : '發音：關（點按開啟）'; }
}
function loadWrongBook(){ try { const a = JSON.parse(localStorage.getItem('spellWrongWords') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function saveWrongBook(list){ try { localStorage.setItem('spellWrongWords', JSON.stringify(list.slice(0, 200))); } catch (e) {} updateFreeCountHint(); }
function recordWrongWord(entry){
  if (!entry || !entry.word) return;
  const list = loadWrongBook();
  const ex = list.find((w) => w.word === entry.word);
  if (ex) { ex.count = (ex.count || 1) + 1; ex.lastAt = Date.now(); }
  else list.unshift({ ...entry, count: 1, lastAt: Date.now() });
  saveWrongBook(list);
}
function clearWrongWord(word){ saveWrongBook(loadWrongBook().filter((w) => w.word !== word)); }
function wrongBookEnabled(){ const el = $('free-wrongbook-toggle'); return !el || el.checked; }

/* document/grade*.json 題庫載入（單字來源，邏輯集中於 shared/wordbank.js；七年級為聽力題、純字母單字為 0，不載入） */
async function loadDocumentBank(){
  G.docBank = await loadBankShared({ grades: [3, 4, 5, 6], lettersOnly: true, onError: (g, e) => console.warn(`document/grade${g}.json 載入失敗（file:// 直接開啟會失敗，請用 node server.js）`, e) });
  G.docLoaded = true;
  refreshWordSourceWeeks();
  renderBankInfo();
  refreshFreeWeekOptions();
  renderFreePanelVisibility();
}
function docWordsFor(sel){
  const grades = sel==='all' ? [3,4,5,6,7] : [parseInt(sel,10)];
  let merged=[]; grades.forEach(g=>{ if(G.docBank&&G.docBank[g]) merged.push(...G.docBank[g]); });
  const seen=new Set();
  return merged.filter(w=>{ const k=w.word+'|'+w.zh; if(seen.has(k)) return false; seen.add(k); return true; });
}
function effectivePickBank(){
  const selEl=document.getElementById('word-source-select');
  const v=selEl?selEl.value:'all';
  if(v==='fallback') return fullBank();
  let doc=docWordsFor(v);
  const wkEl=document.getElementById('word-source-week-select');
  const w=wkEl?wkEl.value:'all';
  if(w&&w!=='all'){
    const filtered=doc.filter(e=>String(e.week)===String(w));
    if(filtered.length) doc=filtered; // 依年級＋週次下拉選取單字來源
  }
  return doc.length?doc:fullBank(); // document 未載入（file://）時自動用備案題庫
}
function refreshWordSourceWeeks(){
  const sel=$('word-source-week-select'); if(!sel) return;
  const src=$('word-source-select'); const v=src?src.value:'all';
  if(v==='fallback'){ sel.innerHTML='<option value="all">全部週次（備案題庫）</option>'; sel.disabled=true; return; }
  sel.disabled=false;
  const weeks=[...new Set(docWordsFor(v).map(e=>e.week).filter(w=>w!==undefined&&w!==null&&w!==''))].sort((a,b)=>Number(a)-Number(b));
  const prev=sel.value;
  sel.innerHTML='<option value="all">全部週次</option>'+weeks.map(w=>`<option value="${w}">第${w}週</option>`).join('');
  if(weeks.some(w=>String(w)===String(prev))) sel.value=prev;
  else if(weeks.length) sel.value=String(weeks[0]); // 初始預設該年級第一週
}

/* 自由練習（無主持人時自選年級＋週次） */
function freePracticeBank(gradeSel,weekSel){
  let list=docWordsFor(gradeSel||'all');
  if(weekSel&&weekSel!=='all') list=list.filter(w=>String(w.week)===String(weekSel));
  return list;
}
function pickFreeWord(gradeSel,weekSel){
  let bank=freePracticeBank(gradeSel,weekSel);
  if(!bank.length) bank=docWordsFor(gradeSel||'all');       // 該週沒題 → 退回該年級全部週次
  if(!bank.length) bank=effectivePickBank();                 // document 未載入 → 備案題庫
  if(!bank.length) return null;
  if(wrongBookEnabled()){
    const inBank=loadWrongBook().filter(w=>bank.some(b=>b.word===w.word));
    if(inBank.length && Math.random()<0.65){
      let wopts=inBank.filter(w=>w.word!==String(G.lastWord||'').toLowerCase());
      if(!wopts.length) wopts=inBank;
      return wopts[Math.floor(Math.random()*wopts.length)];
    }
  }
  let opts=bank.filter(w=>w.word.toLowerCase()!==String(G.lastWord||'').toLowerCase());
  if(!opts.length) opts=bank;
  return opts[Math.floor(Math.random()*opts.length)];
}
function updateFreeCountHint(){
  const hint=$('free-count-hint'); if(!hint) return;
  const g=$('free-grade-select')?$('free-grade-select').value:'all';
  const w=$('free-week-select')?$('free-week-select').value:'all';
  const n=freePracticeBank(g,w).length;
  const wbN=loadWrongBook().length;
  const wbTxt=wbN?` ｜ 📕 錯題本 ${wbN} 題`:'';
  hint.textContent = n>0 ? `📚 目前 ${n} 題可練${wbTxt}` : ((G.docLoaded ? '（這個範圍沒題，將自動用該年級全部週次）' : '題庫載入中…')+wbTxt);
}
function refreshFreeWeekOptions(){
  const sel=$('free-week-select'); if(!sel) return;
  const g=$('free-grade-select')?$('free-grade-select').value:'all';
  const weeks=[...new Set(docWordsFor(g).map(w=>w.week).filter(w=>w!==undefined&&w!==null&&w!==''))].sort((a,b)=>Number(a)-Number(b));
  const prev=sel.value;
  sel.innerHTML='<option value="all">全部週次</option>'+weeks.map(w=>`<option value="${w}">第${w}週</option>`).join('');
  if(weeks.some(w=>String(w)===String(prev))) sel.value=prev;
  else if(weeks.length) sel.value=String(weeks[0]); // 初始預設：三年級第一週（該年級第一週）
  updateFreeCountHint();
}
function renderFreePanelVisibility(){
  const el=$('free-panel'); if(!el) return;
  const show=G.joined&&!G.spectator&&(G.mode==='local'||(!G.isHost&&!G.hostOnline));
  el.style.display=show?'block':'none';
  const st=$('free-host-status');
  if(st) st.textContent=G.mode==='local'?'單機練習：可自由選年級週次開局':(G.hostOnline?`主持人${G.hostName?' '+G.hostName:''} 在線中（由主持人出題）`:'目前無主持人，可自行開回合練習');
  const bw=$('free-bot-wrap');
  if(bw) bw.style.display=G.mode==='local'?'block':'none'; // 機器人拉軸只在單機練習出現
}
async function startFreePractice(){
  if(!G.joined||G.spectator) return;
  ensureAudio();
  const gradeSel=$('free-grade-select')?$('free-grade-select').value:'all';
  const weekSel=$('free-week-select')?$('free-week-select').value:'all';
  const entry=pickFreeWord(gradeSel,weekSel);
  if(!entry){ toast('⚠️ 找不到可練的單字（document 題庫可能未載入），請改用備案題庫'); return; }
  if(G.mode==='local'){
    startRoundLocal(entry);
    startBGM();
    toast(`🎯 自由練習：${entry.gradeName||''} ${entry.week?('第'+entry.week+'週 '):''}${entry.zh}（${entry.word.length} 個字母）`);
    return;
  }
  if(G.mode!=='firebase') return;
  // 開局前再確認一次主持人是否真的不在線（避免主持人正要出題時被搶局）
  try{
    const snap=await get(ref(db,`${roomPath()}/host`));
    const h=snap.val()||{};
    if(h.online){ G.hostOnline=true; G.hostName=h.name||''; renderFreePanelVisibility(); toast('👑 主持人已在線，改由主持人出題喔'); return; }
  }catch(e){ /* 讀不到 host 節點時視為無主持人 */ }
  if(G.round&&(phaseNow()==='playing')&&!confirm('目前有一回合正在進行，確定換一題重新開始自由練習？')) return;
  await startRoundFirebase(entry,{allowNonHost:true});
  startBGM();
  toast(`🎯 自由練習開始：${entry.gradeName||''} ${entry.week?('第'+entry.week+'週 '):''}${entry.zh}（${entry.word.length} 個字母）`);
}

/* ================= 權威回合/流程 ================= */
const serverNow=()=>Date.now()+(G.serverOffset||0); // 對齊 Firebase 伺服器時間，避免各端時鐘差造成提早/延遲淘汰
function phaseNow(){
  if(!G.round) return 'lobby';
  if(G.round.phase==='finished') return 'finished';
  const now=serverNow();
  if(now>=(G.round.endsAt||Infinity)) return 'ended';
  if(now>=(G.round.countdownEndsAt||0)) return 'playing';
  return 'countdown';
}
function remainingSec(){
  if(!G.round) return 0;
  const now=serverNow();
  if(now<(G.round.countdownEndsAt||0)) return G.round.durationSec||0;
  return Math.max(0,((G.round.endsAt||now)-now)/1000);
}
function makeRoundData(entry,mode,durationSec,level=1){
  const word=entry.word.toLowerCase();
  const dur=durationSec&&durationSec>0?durationSec:clamp(16+word.length*4,24,65);
  const now=serverNow();
  const countdownEndsAt=now+3600;
  const tiles=genTileLayout(entry,mode);
  const tilesObj={}; tiles.forEach(t=>tilesObj[t.id]=t);
  return {
    roundId:'r'+now.toString(36)+Math.random().toString(36).slice(2,5),
    level:level||1,
    phase:'countdown', word, meaning:entry.zh||word, hint:entry.hint||'', pos:entry.pos||'',
    phonetic:entry.phonetic||'', sentence:entry.sentence||'', gradeName:entry.gradeName||'',
    mode, durationSec:dur, countdownEndsAt, endsAt:countdownEndsAt+dur*1000,
    startedAt:serverTimestamp(), tiles:tilesObj, claims:{},
  };
}
function resetLocalRoundState(round){
  G.claims=round.claims||{};
  createTiles(Object.values(round.tiles||{}));
  deleteTileStates();
  // 關卡制：只有存活者（finished）進入下一關；淘汰者不復活、留在死亡圈觀戰；第一關/中途加入（waiting）可參賽
  const level=round.level||1;
  const isFirstLevel=level<=1;
  if(G.me){
    const keepAlive=isFirstLevel||G.me.status==='finished'||G.me.status==='waiting';
    if(keepAlive){
      G.me.progress=0; G.me.claimed.clear(); G.me.mistakes=0; G.me.status='alive'; G.me.inDeathCircle=false; G.me.wanderTarget=null;
      G.me.finishedAt=0; G.me.lastTileId=null; G.me.lastStepTile=null;
      const sp=spawnPosFor(G.me.id,G.myNumber||G.me.number); G.me.pos.copy(sp); G.me.vel.set(0,0,0); G.me.vy=0;
      G.me.heading=Math.atan2(-sp.x,-sp.z);
      if(G.me.group){ G.me.group.visible=true; G.me.group.scale.set(1,1,1); }
      if(G.mode==='firebase'&&roomRef&&myPlayerRef&&!G.spectator){
        update(myPlayerRef,{progress:0,status:'alive',roundId:round.roundId,lastTileId:null,mistakes:0,finishedAt:0}).catch(()=>{});
      }
    } else {
      G.me.progress=0; G.me.claimed.clear(); G.me.status='eliminated'; G.me.finishedAt=0; G.me.lastTileId=null; G.me.lastStepTile=null;
      if(G.mode==='firebase'&&roomRef&&myPlayerRef&&!G.spectator){
        update(myPlayerRef,{progress:0,status:'eliminated',roundId:round.roundId,lastTileId:null,finishedAt:0}).catch(()=>{});
      }
    }
  }
  for(const b of G.bots){
    const keepAlive=isFirstLevel||b.status==='finished'||b.status==='waiting';
    if(keepAlive){
      b.progress=0; b.claimed.clear(); b.mistakes=0; b.status='alive'; b.finishedAt=0; b.lastTileId=null; b.targetTile=null; b.splashed=false; b.inDeathCircle=false; b.wanderTarget=null;
      const sp=spawnPosFor(b.id,b.number); b.pos.copy(sp); b.vel.set(0,0,0); b.vy=0; b.group.visible=true; b.group.scale.set(1,1,1);
    } else {
      b.progress=0; b.claimed.clear(); b.status='eliminated'; b.finishedAt=0; b.lastTileId=null; b.targetTile=null;
    }
  }
  // 遠端玩家：存活者歸位出生點繼續下一關；淘汰者留在死亡圈觀戰不復活
  for(const [id,r] of G.remotes){
    const keepAlive=isFirstLevel||r.status==='finished'||r.status==='waiting';
    if(keepAlive){
      const sp=spawnPosFor(id,r.number); r.pos.copy(sp); r.targetPos.copy(sp); r.vel.set(0,0,0); r.vy=0; r.group.visible=true; r.group.scale.set(1,1,1);
      r.progress=0; r.status='alive'; r.claimed.clear(); r.splashed=false; r.lastTileId=null; r.finishedAt=0; r.inDeathCircle=false;
    } else {
      r.progress=0; r.status='eliminated'; r.claimed.clear(); r.finishedAt=0;
    }
  }
  G.falling=G.falling.filter(f=>false);
  G.resultShownFor=null; G.lastPhaseShown='';
  renderQuestionHUD(); renderMePanel(); renderLeaderboard();
}
function deleteTileStates(){ /* claimedByMe 在 createTiles 後依 me.claimed 重建（新回合為空） */ }

async function startRoundFirebase(entry,opts={}){
  if((!G.isHost&&!opts.allowNonHost)||!roomRef) return; // allowNonHost=無主持人時的自由練習開局
  const mode=$('mode-select').value;
  const durSel=parseInt($('duration-select').value||'0',10);
  const round=makeRoundData(entry,mode,durSel,opts.level||nextSequentialLevel());
  await update(roomRef,{round, clearedAt:null});
  // 重置所有在線玩家進度
  const updates={};
  Object.entries(G.lastPlayers).forEach(([id,p])=>{ if(p&&p.online) updates[`players/${id}/progress`]=0; });
  if(Object.keys(updates).length) await update(roomRef,updates).catch(()=>{});
  G.lastWord=entry.word;
}
async function startRoundLocal(entry,levelOpt){
  const mode=$('mode-select').value;
  const durSel=parseInt($('duration-select').value||'0',10);
  const round=makeRoundData(entry,mode,durSel,levelOpt||nextSequentialLevel());
  // serverTimestamp 在本機模式改用數字
  round.startedAt=Date.now();
  G.round=round; G.roundId=round.roundId;
  resetLocalRoundState(round);
  G.lastWord=entry.word;
}
/* 關卡制：有存活者時下一關 = 上一關+1；全滅/無上一關時從第 1 關開始 */
function survivorsExist(){
  // 只算現在在場（在線）的存活者；無在場存活者則不進下一關、結束比賽
  if(G.mode==='local') return (G.me&&G.me.status==='finished')||G.bots.some(b=>b.status==='finished');
  return Object.values(G.lastPlayers||{}).some(p=>p&&p.online&&p.status==='finished');
}
function nextSequentialLevel(){ return (G.round&&survivorsExist())?(G.round.level||1)+1:1; }
/* 依關卡選字：目標字長隨關卡增加（第1關約3字母，之後逐關+1，上限9） */
function pickWordForLevel(level){
  const pool=effectivePickBank();
  if(!pool.length) return pickRandomWord();
  const targetLen=clamp(2+(level||1),3,9);
  let cand=pool.filter(w=>w.word.length===targetLen);
  if(!cand.length) cand=pool.filter(w=>w.word.length<=targetLen+1);
  if(!cand.length) cand=pool;
  let opts=cand.filter(w=>w.word.toLowerCase()!==String(G.lastWord||'').toLowerCase());
  if(!opts.length) opts=cand;
  return opts[Math.floor(Math.random()*opts.length)];
}
function pickRandomWord(){
  const bank=effectivePickBank();
  let opts=bank.filter(w=>w.word.toLowerCase()!==String(G.lastWord||'').toLowerCase());
  if(!opts.length) opts=bank;
  return opts[Math.floor(Math.random()*opts.length)];
}
async function endRoundFirebase(){
  if(!G.isHost||!roomRef||!G.round) return;
  await update(roundRefNode(),{phase:'finished',finishedAt:serverTimestamp()}).catch(()=>{});
}
function roundRefNode(){ return ref(db,`spellRooms/${G.roomId}/round`); }

/* ---------- 完成 / 淘汰 / 分數 ---------- */
function allBeanEntries(){
  const out=[];
  if(G.mode==='local'){
    if(G.me) out.push({id:G.me.id,number:G.me.number||G.myNumber||1,name:G.me.name,color:G.me.color,progress:G.me.progress,status:G.me.status,finishedAt:G.me.finishedAt,score:G.localScores[G.me.id]||0,isMe:true});
    for(const b of G.bots) out.push({id:b.id,number:b.number,name:b.name,color:b.color,progress:b.progress,status:b.status,finishedAt:b.finishedAt,score:b.score||0,isBot:true});
  } else {
    for(const [id,p] of Object.entries(G.lastPlayers)){
      if(!p||!p.name||p.isHost) continue;
      if(p.roundId!==G.roundId && G.round){ /* 仍顯示，進度視為本回合 */ }
      out.push({id,number:p.number||0,name:p.name,color:p.color||'#888',progress:p.progress||0,status:p.status||'waiting',finishedAt:p.finishedAt||0,score:p.score||0,online:!!p.online,isMe:id===G.myId});
    }
    if(G.spectator && !out.length){}
  }
  return out;
}
async function awardMyScore(points,finished){
  if(G.mode==='local'){
    G.localScores[G.me.id]=(G.localScores[G.me.id]||0)+points;
    if(finished) G.me.survives=(G.me.survives||0)+1;
    return;
  }
  if(!myPlayerRef||!G.round) return;
  const rid=G.round.roundId;
  try{
    await runTransaction(myPlayerRef,(p)=>{
      if(!p) return;
      if(p.lastScoredRound===rid) return;
      p.lastScoredRound=rid;
      p.score=(p.score||0)+points;
      if(finished){ p.survives=(p.survives||0)+1; if(points>=170) p.wins=(p.wins||0)+1; }
      else p.eliminations=(p.eliminations||0)+1;
      return p;
    });
  }catch(e){ console.error('計分失敗',e); }
}
async function finishMe(){
  if(!G.me||G.me.status==='finished'||G.me.status==='eliminated') return;
  G.me.status='finished'; G.me.finishedAt=Date.now();
  const remain=Math.ceil(remainingSec());
  const wordLen=(G.round?G.round.word.length:5);
  const finishOrder=allBeanEntries().filter(e=>e.status==='finished').length; // 含自己
  const points=100+remain*2+Math.max(0,(12-finishOrder)*4);
  G.me._pendingPoints=points;
  playWinFX(G.me);
  announce('🎉 拼完了！存活！');
  toast(`✅ ${G.round.word} 完成！+${points} 分`);
  sfx.finish();
  if(speakEnabled&&G.round) speakEnglish(G.round.word,{rate:0.9,interrupt:true});
  clearWrongWord(G.round.word); // 拼對了：從錯題本結業
  renderMePanel(); renderLeaderboard(); renderQuestionHUD();
  if(G.mode==='firebase'&&myPlayerRef&&!G.spectator){
    try{
      await update(myPlayerRef,{status:'finished',finishedAt:G.me.finishedAt,progress:G.me.progress,roundId:G.round.roundId});
      await awardMyScore(points,true);
    }catch(e){}
  } else if(G.mode==='local'){
    await awardMyScore(points,true);
    renderMePanel(); renderLeaderboard();
  }
}
function finishBot(b){
  if(b.status==='finished') return;
  b.status='finished'; b.finishedAt=Date.now()+Math.random()*400;
  const remain=Math.ceil(remainingSec());
  b.score=(b.score||0)+100+remain*2;
  playWinFX(b);
}
function playWinFX(bean){
  burst(new THREE.Vector3(bean.pos.x,2.2,bean.pos.z),0xffd93d,42,4.5,8,0.22);
  burst(new THREE.Vector3(bean.pos.x,2.2,bean.pos.z),0x4ade80,30,3.4,7,0.2);
}
function eliminateBean(bean,isMe){
  if(bean.status==='finished'||bean.status==='eliminated') return;
  bean.status='eliminated';
  if(!G.falling.find(f=>f.bean===bean)) G.falling.push({bean,t:0,splashed:false});
  // 陷阱黑洞圈
  const hole=new THREE.Mesh(new THREE.CircleGeometry(0.95,24),new THREE.MeshBasicMaterial({color:0x2a0a2e,transparent:true,opacity:0.75}));
  hole.rotation.x=-Math.PI/2; hole.position.set(bean.pos.x,0.03,bean.pos.z); scene.add(hole);
  G.falling.push({hole,t:0});
  if(isMe){
    announce('🫠 掉進史萊姆！');
    toast(`💔 只拼到 ${bean.progress}/${G.round?G.round.word.length:0}，差一點點…`);
    if(G.round&&G.round.word){
      recordWrongWord({word:G.round.word,zh:G.round.meaning||G.round.word,phonetic:G.round.phonetic||'',sentence:G.round.sentence||'',pos:G.round.pos||'',gradeName:G.round.gradeName||'',hint:G.round.hint||''});
      if(speakEnabled) speakEnglish(G.round.word,{rate:0.85,interrupt:true}); // 淘汰揭曉時唸出正解，幫助記憶
    }
    const pts=bean.progress*10;
    if(pts>0) awardMyScore(pts,false);
    if(G.mode==='firebase'&&myPlayerRef&&!G.round._elimReported){
      G.round._elimReported=true;
      update(myPlayerRef,{status:'eliminated',roundId:G.round.roundId}).catch(()=>{});
    }
    renderMePanel();
  }
  if(bean.isBot){ bean.score=(bean.score||0)+bean.progress*10; }
  renderLeaderboard();
}
function updateFalling(dt){
  const slimeY=-2.55;
  for(let i=G.falling.length-1;i>=0;i--){
    const f=G.falling[i];
    if(f.hole){ f.t+=dt; const s=1+f.t*1.5; f.hole.scale.set(s,s,s); f.hole.material.opacity=Math.max(0,0.75-f.t*0.5);
      if(f.t>1.4){ scene.remove(f.hole); f.hole.geometry.dispose(); f.hole.material.dispose(); G.falling.splice(i,1);} continue; }
    const b=f.bean; f.t+=dt;
    b.vy-=16*dt; b.pos.y+=b.vy*dt;
    b.group.position.copy(b.pos);
    b.group.rotation.y+=dt*1.6;
    b.bodyG.rotation.x=lerp(b.bodyG.rotation.x,-0.5,0.1);
    if(!f.splashed&&b.pos.y<0.3){
      f.splashed=true; b.splashed=true;
      burst(new THREE.Vector3(b.pos.x,0.85,b.pos.z),0xff69b4,36,3.2,5.5,0.27);
      if(b===G.me) sfx.splash();
    }
    if(b.pos.y<slimeY-0.6){
      const s=Math.max(0.05,b.group.scale.x-dt*0.9); b.group.scale.set(s,s,s);
    }
    if(b.pos.y<slimeY-2.2||f.t>3.2){
      // 掉進史萊姆後：關進中央圓圈區觀戰，只能原地跳來跳去（下一回合重置才離開）
      const dp=deathCirclePosFor(b);
      b.pos.copy(dp); b.vy=0; b.vel.set(0,0,0); b.grounded=true;
      b.heading=Math.atan2(-dp.x,-dp.z);
      b.group.scale.set(1,1,1); b.group.visible=true; b.group.position.copy(dp);
      b.inDeathCircle=true; b.celebrateAt=performance.now()+250;
      if(b===G.me){ sfx.land(); toast('⭕ 你被關進中央圓圈區了，只能原地跳跳看別人拼！'); }
      G.falling.splice(i,1);
    }
  }
}

/* ---------- 踩磚判定 ---------- */
let steppingLock=false;
async function tryStepOnTile(bean,tile,isMe){
  if(!G.round||phaseNow()!=='playing') return;
  if(bean.status!=='alive') return;
  if(isMe&&steppingLock) return; // 独佔交易進行中，避免同時踩亮下一塊造成競態
  const now=performance.now();
  if(now-bean.lastStepAt<330) return;
  if(tile.id===bean.lastStepTile && now-bean.lastStepAt<900) return;
  bean.lastStepAt=now; bean.lastStepTile=tile.id;
  const word=G.round.word.toUpperCase(); // 比對用大寫；顯示用原文大小寫
  const displayWord=G.round.word;
  const expected=word[bean.progress];
  if(!expected) return;
  // 自己已踩亮的磚不能再算一次
  if(bean.claimed.has(tile.id)) return;
  const isCorrect = tile.letter.toUpperCase()===expected;
  if(isCorrect){
    // 獨佔模式：已被別人搶走
    if(G.round.mode==='exclusive' && G.claims && G.claims[tile.id] && G.claims[tile.id].pid!==bean.id){
      tile.wrongUntil=now+420;
      if(isMe){ sfx.wrong(); toast(`⚔️ 「${tile.letter}」已被 ${escapeHtml(G.claims[tile.id].name||'別人')} 搶佔！找別塊 ${displayWord[bean.progress]}`); bean.slowUntil=Date.now()+380; }
      return;
    }
    if(isMe && G.round.mode==='exclusive' && G.mode==='firebase' && !steppingLock){
      steppingLock=true;
      try{
        const claimRef=ref(db,`spellRooms/${G.roomId}/round/claims/${tile.id}`);
        const res=await runTransaction(claimRef,(cur)=>{
          if(cur) return; // 已被佔 → 放棄
          return {pid:G.myId,name:G.myName,color:G.myColor,ts:Date.now()};
        });
        const val=res.snapshot.val();
        if(!val||val.pid!==G.myId){
          steppingLock=false;
          tile.wrongUntil=performance.now()+420; sfx.wrong();
          toast(`⚔️ 手慢了！「${tile.letter}」被搶走了`);
          bean.slowUntil=Date.now()+380;
          return;
        }
        if(G.claims) G.claims[tile.id]={pid:G.myId,name:G.myName,color:G.myColor};
        tile.claimedByOther=null;
      }catch(e){ console.error('搶佔交易失敗',e); }
      steppingLock=false;
    }
    // 正確！
    bean.claimed.add(tile.id); bean.lastTileId=tile.id;
    bean.progress++;
    tile.bounceAt=performance.now();
    if(isMe){
      tile.claimedByMe=true;
      sfx.correct(bean.progress-1);
      burst(new THREE.Vector3(tile.x,1.1,tile.z),0x4ade80,20,2.6,5,0.19);
      toast(`✔ ${tile.letter}！ ${bean.progress} / ${word.length}`);
      if(G.mode==='firebase'&&myPlayerRef&&!G.spectator){
        update(myPlayerRef,{progress:bean.progress,lastTileId:tile.id,roundId:G.round.roundId,status:bean.progress>=word.length?'finished':'alive'}).catch(()=>{});
      }
      renderQuestionHUD(); renderMePanel(); renderLeaderboard();
      if(bean.progress>=word.length) finishMe();
    } else {
      tile.bounceAt=performance.now();
      burst(new THREE.Vector3(tile.x,1.1,tile.z),new THREE.Color(bean.color).getHex(),14,2.2,4.5,0.17);
      if(bean.isBot && bean.progress>=word.length) finishBot(bean);
    }
  } else {
    // 踩錯
    bean.mistakes++;
    tile.wrongUntil=performance.now()+450;
    if(isMe){
      sfx.wrong();
      bean.slowUntil=Date.now()+450;
      toast(`✘ 這是 ${tile.letter}，下一個要找的是第 ${bean.progress+1} 個字母…`);
      renderMePanel();
      if(G.mode==='firebase'&&myPlayerRef&&!G.spectator)
        update(myPlayerRef,{mistakes:bean.mistakes,roundId:G.round.roundId}).catch(()=>{});
    }
  }
}

/* ================= 輸入 ================= */
const keys=new Set();
let joyVec={x:0,y:0};
let jumpBufferUntil=0, lastGroundedAt=0, nextFootstepAt=0;
addEventListener('keydown',e=>{
  if(e.target&&/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  keys.add(e.code);
  if(e.code==='Space'){ e.preventDefault(); jumpBufferUntil=performance.now()+150; ensureAudio(); }
  if(e.code==='KeyF') tryDive();
  if(e.code==='KeyC'){ G.camYaw=G.me?G.me.heading+Math.PI:0; sfx.swoosh(); }
  if(e.code==='KeyM') toggleMute();
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',()=>keys.clear());
// 虛擬搖桿
(function(){
  const base=$('joy-base'), knob=$('joy-knob'); let activeId=null;
  function setKnob(dx,dy){ knob.style.transform=`translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`; }
  base.addEventListener('pointerdown',e=>{ activeId=e.pointerId; base.setPointerCapture(e.pointerId); move(e); ensureAudio(); });
  base.addEventListener('pointermove',e=>{ if(e.pointerId===activeId) move(e); });
  const end=e=>{ if(e.pointerId===activeId){ activeId=null; joyVec={x:0,y:0}; setKnob(0,0); } };
  base.addEventListener('pointerup',end); base.addEventListener('pointercancel',end);
  function move(e){
    const r=base.getBoundingClientRect();
    let dx=e.clientX-(r.left+r.width/2), dy=e.clientY-(r.top+r.height/2);
    const max=r.width/2-8, d=Math.hypot(dx,dy);
    if(d>max){ dx=dx/d*max; dy=dy/d*max; }
    joyVec={x:dx/max,y:dy/max}; setKnob(dx,dy);
  }
})();
$('jump-btn').addEventListener('pointerdown',e=>{ e.preventDefault(); jumpBufferUntil=performance.now()+150; ensureAudio(); });
$('dive-btn').addEventListener('pointerdown',e=>{ e.preventDefault(); tryDive(); ensureAudio(); });
// 鏡頭拖曳 / 縮放
let camDrag=null;
renderer.domElement.addEventListener('pointerdown',e=>{ camDrag={id:e.pointerId,x:e.clientX,y:e.clientY}; renderer.domElement.setPointerCapture(e.pointerId); ensureAudio(); });
renderer.domElement.addEventListener('pointermove',e=>{
  if(!camDrag||e.pointerId!==camDrag.id) return;
  const dx=e.clientX-camDrag.x, dy=e.clientY-camDrag.y; camDrag.x=e.clientX; camDrag.y=e.clientY;
  if(G.spectator||!G.me) return;
  G.camYaw-=dx*0.005; G.camPitch=clamp(G.camPitch+dy*0.004,0.08,1.25);
});
const camEnd=e=>{ if(camDrag&&e.pointerId===camDrag.id) camDrag=null; };
renderer.domElement.addEventListener('pointerup',camEnd); renderer.domElement.addEventListener('pointercancel',camEnd);
renderer.domElement.addEventListener('wheel',e=>{ if(!G.spectator&&G.me){ G.camDist=clamp(G.camDist+e.deltaY*0.02,6,20); } },{passive:true});
renderer.domElement.addEventListener('contextmenu',e=>e.preventDefault());

function tryDive(){
  const b=G.me; if(!b||b.status==='eliminated'||G.spectator) return; // 等待中也能俯衝玩耍
  const now=Date.now(); if(now<b.diveCdUntil) return;
  b.diveUntil=now+280; b.diveCdUntil=now+1100;
  if(b.grounded){ b.vy=4.2; b.grounded=false; }
  sfx.dive();
}
function toggleMute(){ muted=!muted; $('mute-btn').textContent=muted?'🔇 音效關':'🔊 音效開'; if(bgmGain) bgmGain.gain.value=muted?0:0.9; }
$('mute-btn').addEventListener('click',()=>{ ensureAudio(); toggleMute(); });

/* ================= 本地玩家物理 ================= */
const UP=new THREE.Vector3(0,1,0);
function updateLocalPlayer(dt,nowMs){
  const b=G.me; if(!b||G.spectator) return;
  if(G.falling.find(f=>f.bean===b)) return; // 已被淘汰下墜中，不再套用地面物理（否則會卡在地板上）
  if(b.status==='eliminated'){
    // 死亡後關在中央圓圈區：輸入無效、不能走動，只會原地自己跳來跳去
    if(b.inDeathCircle){
      const nowP=performance.now();
      b.vel.set(0,0,0);
      b.vy-=25*dt; b.pos.y+=b.vy*dt;
      if(b.pos.y<=0.45){ if(!b.grounded&&b.vy<-4) b.landSquash=nowP+140; b.pos.y=0.45; b.vy=0; b.grounded=true; }
      else if(b.pos.y>0.47) b.grounded=false;
      if(b.grounded&&nowP>(b.celebrateAt||0)){ b.celebrateAt=nowP+650+Math.random()*850; b.vy=5.6; b.grounded=false; }
      beanAnim(b,dt,nowMs);
      syncPositionToFirebase(nowMs);
    }
    return;
  }
  const playing=phaseNow()==='playing';
  // 進場即可自由走動：大廳等待 / 倒數 / 拼字中 / 拼完存活後都可移動；踩磚仍只在 playing 時判定
  const control = b.status!=='eliminated';
  let ix=0,iz=0;
  if(control){
    if(keys.has('KeyW')||keys.has('ArrowUp')) iz+=1;
    if(keys.has('KeyS')||keys.has('ArrowDown')) iz-=1;
    if(keys.has('KeyA')||keys.has('ArrowLeft')) ix-=1;
    if(keys.has('KeyD')||keys.has('ArrowRight')) ix+=1;
    ix+=joyVec.x; iz+=-joyVec.y;
  }
  const fwd=new THREE.Vector3(-Math.sin(G.camYaw),0,-Math.cos(G.camYaw));
  const right=new THREE.Vector3().crossVectors(fwd,UP).normalize();
  const move=new THREE.Vector3();
  if(ix||iz){ move.addScaledVector(fwd,iz).addScaledVector(right,ix); if(move.lengthSq()>0) move.normalize(); }
  const sprint=(keys.has('ShiftLeft')||keys.has('ShiftRight'))?1.38:1;
  const diving=Date.now()<b.diveUntil;
  let speed=control?9.2*sprint:0;
  if(Date.now()<b.slowUntil) speed*=0.42;
  if(diving) speed=17;
  const targetVx=move.x*speed, targetVz=move.z*speed;
  const accel=b.grounded?14:4.5;
  b.vel.x=lerp(b.vel.x,targetVx,1-Math.exp(-dt*accel));
  b.vel.z=lerp(b.vel.z,targetVz,1-Math.exp(-dt*accel));
  if(move.lengthSq()>0.01 && !diving) b.heading=Math.atan2(move.x,move.z);
  if(diving){ const hv=new THREE.Vector3(Math.sin(b.heading),0,Math.cos(b.heading)); b.vel.x=hv.x*14; b.vel.z=hv.z*14; }
  // 跳躍（緩衝 + 土狼時間）
  const nowP=performance.now();
  if(nowP<jumpBufferUntil && (b.grounded||nowP-lastGroundedAt<110) && control){
    b.vy=8.6; b.grounded=false; jumpBufferUntil=0; lastGroundedAt=0; sfx.jump();
  }
  // 重力
  b.vy-=25*dt; if(b.vy<-22) b.vy=-22;
  b.pos.x+=b.vel.x*dt; b.pos.z+=b.vel.z*dt; b.pos.y+=b.vy*dt;
  // 螚界
  const rr=Math.hypot(b.pos.x,b.pos.z);
  if(rr>ARENA_R-0.85){ const s=(ARENA_R-0.85)/rr; b.pos.x*=s; b.pos.z*=s; }
  // 地面
  const gh=groundHeightAt(b.pos.x,b.pos.z);
  if(b.pos.y<=gh){
    if(!b.grounded&&b.vy<-4){ b.landSquash=nowP+140; sfx.land(); }
    b.pos.y=gh; b.vy=0;
    if(!b.grounded){ b.grounded=true; }
    lastGroundedAt=nowP;
  } else if(b.pos.y>gh+0.02){ b.grounded=false; }
  // 與其他玩家推擠（柔和）
  const others=[...G.remotes.values(),...G.bots];
  for(const o of others){
    if(!o.group.visible) continue;
    const dx=b.pos.x-o.pos.x, dz=b.pos.z-o.pos.z, d=Math.hypot(dx,dz);
    if(d>0.001&&d<0.92){ const push=(0.92-d)*0.5; b.pos.x+=dx/d*push; b.pos.z+=dz/d*push; }
  }
  // 踩磚
  if(control&&b.pos.y<1.45){
    const t=tileUnder(b.pos.x,b.pos.z);
    if(t) tryStepOnTile(b,t,true);
  }
  // 慶祝跳躍
  if(b.status==='finished'&&nowP>b.celebrateAt){ b.celebrateAt=nowP+700+Math.random()*800; if(b.grounded){ b.vy=5.4; b.grounded=false; sfx.jump(); } }
  beanAnim(b,dt,nowMs);
  // 走路/奔跑腳步聲（落地時停，衝刺時較快）
  const hSpeed=Math.hypot(b.vel.x,b.vel.z);
  if(b.grounded&&hSpeed>3&&nowP>nextFootstepAt){ nextFootstepAt=nowP+(hSpeed>11?230:330); sfx.step(); }
  syncPositionToFirebase(nowMs);
}
/* Firebase 位置同步（節流） */
let lastSyncAt=0, lastSyncPos=new THREE.Vector3(1e9,0,0);
function syncPositionToFirebase(nowMs){
  if(G.mode!=='firebase'||G.spectator||!myPlayerRef||!G.me) return;
  const syncInterval=Object.keys(G.lastPlayers).length>18?260:170; // 30 人同場時自動降低同步頻率
  if(nowMs-lastSyncAt<syncInterval) return;
  if(G.me.pos.distanceTo(lastSyncPos)<0.06 && nowMs-lastSyncAt<1000) return;
  lastSyncAt=nowMs; lastSyncPos.copy(G.me.pos);
  update(myPlayerRef,{x:+G.me.pos.x.toFixed(2),y:+G.me.pos.y.toFixed(2),z:+G.me.pos.z.toFixed(2),rot:+G.me.heading.toFixed(2),ts:serverTimestamp()}).catch(()=>{});
}
/* 機器人 */
const BOT_DIFF={
  easy:{label:'簡單',correct:0.70,speed:[5.8,7.2],think:[420,750],nearest:0.55},
  normal:{label:'普通',correct:0.86,speed:[7.4,9.5],think:[280,530],nearest:0.70},
  hard:{label:'困難',correct:0.97,speed:[8.6,10.6],think:[160,330],nearest:0.88},
};
function currentBotDifficulty(){
  const freeSel=$('free-bot-difficulty-select'), hostSel=$('bot-difficulty-select');
  const freeVisible=$('free-panel')&&$('free-panel').style.display!=='none';
  const v=freeVisible&&freeSel?freeSel.value:(hostSel?hostSel.value:'normal');
  return BOT_DIFF[v]?v:'normal';
}
function applyBotDifficulty(key){
  const d=BOT_DIFF[key]||BOT_DIFF.normal;
  for(const b of G.bots){ b.diffKey=key; b.correctChance=d.correct; b.thinkMin=d.think[0]; b.thinkMax=d.think[1]; b.nearestP=d.nearest; b.speedMul=d.speed[0]+Math.random()*(d.speed[1]-d.speed[0]); }
}
function updateBots(dt,nowMs){
  const playing=phaseNow()==='playing';
  for(const b of G.bots){
    if(G.falling.find(f=>f.bean===b)) continue;
    if(b.status==='finished'){
      if(performance.now()>b.celebrateAt){ b.celebrateAt=performance.now()+800+Math.random()*900; if(b.grounded){ b.vy=5.2; b.grounded=false; } }
      b.vel.x*=0.8; b.vel.z*=0.8;
    } else if(b.status==='alive'&&playing){
      const nowP=performance.now();
      if(nowP>b.thinkAt||!b.targetTile){
        b.thinkAt=nowP+(b.thinkMin??280)+Math.random()*(((b.thinkMax??530)-(b.thinkMin??280)));
        const expected=G.round.word.toUpperCase()[b.progress];
        const correct=G.tiles.filter(t=>t.letter.toUpperCase()===expected&&!b.claimed.has(t.id));
        if(correct.length&&Math.random()<(b.correctChance??0.86)){
          correct.sort((a,c2)=>Math.hypot(a.x-b.pos.x,a.z-b.pos.z)-Math.hypot(c2.x-b.pos.x,c2.z-b.pos.z));
          b.targetTile=Math.random()<(b.nearestP??0.7)?correct[0]:correct[Math.floor(Math.random()*Math.min(3,correct.length))];
        } else if(G.tiles.length){
          b.targetTile=G.tiles[Math.floor(Math.random()*G.tiles.length)];
        }
      }
      if(b.targetTile){
        const dx=b.targetTile.x-b.pos.x, dz=b.targetTile.z-b.pos.z, d=Math.hypot(dx,dz);
        let sp=b.speedMul||8.2;
        if(G.me&&!G.spectator&&G.me.status==='alive'){ const lp=G.me.progress||0; if(b.progress>lp+1) sp*=0.9; else if(b.progress<lp-1) sp*=1.12; } // 橡皮筋：bot 領先太多放慢、落後太多加速
        if(d>0.4){ b.vel.x=dx/d*sp; b.vel.z=dz/d*sp; b.heading=Math.atan2(dx,dz); }
        else { b.vel.x*=0.6; b.vel.z*=0.6; }
        if(d<2.6&&b.grounded&&nowP>b.jumpCd&&Math.random()<0.012){ b.vy=7.6; b.grounded=false; b.jumpCd=nowP+700; }
        b.pos.x+=b.vel.x*dt; b.pos.z+=b.vel.z*dt;
      }
      // 踩磚
      const t=tileUnder(b.pos.x,b.pos.z);
      if(t&&b.pos.y<1.45) tryStepOnTile(b,t,false);
    } else if(b.status==='eliminated'&&b.inDeathCircle){
      // 死亡後關在中央圓圈：不走動，只原地跳（下方重力/地面會套用頒獎台高度）
      if(b.grounded&&performance.now()>(b.celebrateAt||0)){ b.celebrateAt=performance.now()+650+Math.random()*850; b.vy=5.6; b.grounded=false; }
      b.vel.x=0; b.vel.z=0;
    } else if(b.status==='waiting'||b.status==='alive'){
      // 非比賽時間（進場等待／倒數）：機器人自由散步，不會搶先踩磚
      const nowP=performance.now();
      if(!b.wanderTarget||nowP>b.thinkAt||Math.hypot(b.wanderTarget.x-b.pos.x,b.wanderTarget.z-b.pos.z)<0.7){
        const a=Math.random()*Math.PI*2, r=3.5+Math.random()*13.5;
        b.wanderTarget={x:Math.cos(a)*r,z:Math.sin(a)*r};
        b.thinkAt=nowP+2600+Math.random()*2400;
      }
      const dx=b.wanderTarget.x-b.pos.x, dz=b.wanderTarget.z-b.pos.z, d=Math.hypot(dx,dz);
      if(d>0.4){ b.vel.x=dx/d*3.6; b.vel.z=dz/d*3.6; b.heading=Math.atan2(dx,dz); }
      else { b.vel.x*=0.7; b.vel.z*=0.7; }
      if(b.grounded&&Math.random()<0.004){ b.vy=6.4; b.grounded=false; }
      b.pos.x+=b.vel.x*dt; b.pos.z+=b.vel.z*dt;
    }
    // 重力/地面
    b.vy-=25*dt; b.pos.y+=b.vy*dt;
    const rr=Math.hypot(b.pos.x,b.pos.z);
    if(rr>ARENA_R-0.85){ const s=(ARENA_R-0.85)/rr; b.pos.x*=s; b.pos.z*=s; }
    const gh=groundHeightAt(b.pos.x,b.pos.z);
    if(b.pos.y<=gh){ if(!b.grounded&&b.vy<-4)b.landSquash=performance.now()+140; b.pos.y=gh; b.vy=0; b.grounded=true; }
    else if(b.pos.y>gh+0.02) b.grounded=false;
    beanAnim(b,dt,nowMs);
  }
}
/* 遠端玩家 */
const _remoteDiff=new THREE.Vector3(), _remotePrev=new THREE.Vector3(); // 遠端插值熱路徑共用向量，避免每幀每人配置
function updateRemotes(dt,nowMs){
  for(const r of G.remotes.values()){
    if(G.falling.find(f=>f.bean===r)) continue;
    if(r.status==='eliminated'&&r.inDeathCircle){
      // 死亡後關在中央圓圈：不套用遠端位置插值，只在本機原地跳來跳去
      const nowP=performance.now();
      r.vel.set(0,0,0);
      r.vy-=25*dt; r.pos.y+=r.vy*dt;
      if(r.pos.y<=0.45){ if(!r.grounded&&r.vy<-4) r.landSquash=nowP+140; r.pos.y=0.45; r.vy=0; r.grounded=true; }
      else if(r.pos.y>0.47) r.grounded=false;
      if(r.grounded&&nowP>(r.celebrateAt||0)){ r.celebrateAt=nowP+650+Math.random()*850; r.vy=5.6; r.grounded=false; }
      beanAnim(r,dt,nowMs);
      continue;
    }
    const diff=_remoteDiff.subVectors(r.targetPos,r.pos);
    const dist=diff.length();
    if(dist>0.02){
      const step=Math.min(dist,dt*11);
      const prev=_remotePrev.copy(r.pos);
      r.pos.addScaledVector(diff.normalize(),step);
      r.vel.copy(r.pos).sub(prev).divideScalar(Math.max(dt,0.001));
      if(Math.hypot(r.vel.x,r.vel.z)>0.4) r.heading=r.targetHeading;
      r.grounded=r.pos.y<=groundHeightAt(r.pos.x,r.pos.z)+0.05;
    } else { r.vel.set(0,0,0); }
    if(r.status==='finished'&&performance.now()>r.celebrateAt){ r.celebrateAt=performance.now()+900+Math.random()*900; r.vy=4.6; }
    if(r.vy!==0&&r.vy!==undefined){ /* 簡單慶祝彈跳 */ }
    beanAnim(r,dt,nowMs);
  }
}

/* ================= HUD ================= */
const announceEl=$('center-announce'); let announceTimer=null;
function announce(txt){
  announceEl.textContent=txt; announceEl.classList.remove('show'); void announceEl.offsetWidth;
  announceEl.classList.add('show');
  clearTimeout(announceTimer); announceTimer=setTimeout(()=>announceEl.classList.remove('show'),1650);
}
const toastEl=$('toast'); let toastTimer=null;
function toast(txt,ms=1900){
  toastEl.textContent=txt; toastEl.classList.add('show');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>toastEl.classList.remove('show'),ms);
}
function statusLabel(p){
  if(G.spectator&&p.isMe===undefined) {}
  switch(p.status){
    case 'finished': return ['✅ 存活','#4ade80'];
    case 'eliminated': return ['🫠 已淘汰','#f472b6'];
    case 'alive': return ['🏃 拼字中','#7dd3fc'];
    default: return ['⏳ 等待','#94a3b8'];
  }
}
// 漸進提示階段：1=常駐線索（年級·詞性·音標） 2=挖空例句 3=第一個字母
function hintStageNow(){
  if (!G.round) return 1;
  const ph = phaseNow();
  if (ph === 'finished' || ph === 'ended') return 3;
  if (ph !== 'playing') return 1;
  const total = G.round.durationSec || 30;
  const frac = clamp(remainingSec() / total, 0, 1);
  const mk = (G.me && !G.spectator) ? (G.me.mistakes || 0) : 0;
  return (frac <= 0.18 || mk >= 3) ? 3 : (frac <= 0.4 || mk >= 2) ? 2 : 1;
}
function renderQuestionHUD(){
  const round=G.round;
  const slots=$('word-slots'); slots.innerHTML='';
  if(!round){
    $('q-round-label').textContent='等待主持人開始…';
    $('q-meaning').textContent='🏁 準備進場';
    $('q-hint').textContent=G.joined?'等待主持人公布單字（也可以自己當主持人！）':'';
    $('timer-phase').textContent='等待中'; $('timer-text').textContent='--'; $('timer-bar').style.width='0%';
    return;
  }
  const word=round.word; // 字母格顯示與單字原文同大小寫
  $('q-meaning').textContent=`「${round.meaning}」`;
  const clueParts=[];
  if(round.gradeName) clueParts.push(round.gradeName);
  if(round.pos) clueParts.push(round.pos);
  if(round.phonetic) clueParts.push(round.phonetic);
  let hintText=clueParts.length?`💡 ${clueParts.join(' · ')}`:(round.hint?`💡 ${round.hint}`:'');
  const hintStage=hintStageNow();
  if(hintStage>=2 && round.sentence){
    // 例句含答案，進階提示時把單字挖空再顯示
    const blanked=round.sentence.replace(new RegExp(`\\b${escapeRegExp(word)}\\b`,'i'),'____');
    if(blanked!==round.sentence) hintText+=(hintText?' ｜ ':'💡 ')+'✏️ '+blanked;
  }
  if(hintStage>=3 && word) hintText+=(hintText?' ｜ ':'💡 ')+`🔤 第一個字母：${word[0].toUpperCase()}`;
  $('q-hint').textContent=hintText;
  $('mode-badge').textContent=round.mode==='exclusive'?'⚔️ 獨佔搶佔模式':'🧩 個人進度模式';
  const ph=phaseNow();
  $('q-round-label').textContent=`第 ${round.level||1} 關・`+(ph==='finished'||ph==='ended'?'🏁 本關結束':ph==='countdown'?'⏱ 倒數準備…':ph==='playing'?'💨 開始拼字！':'等待開始');
  const myProg=G.spectator?( (ph==='finished'||ph==='ended')?word.length:0 ):(G.me?G.me.progress:0);
  const showAnswer=(ph==='finished'||ph==='ended');
  for(let i=0;i<word.length;i++){
    const d=document.createElement('div'); d.className='slot';
    if(showAnswer){ d.classList.add('filled'); d.textContent=word[i]; }
    else if(i<myProg){ d.classList.add('filled'); d.textContent=word[i]; }
    else { d.textContent='＿'; if(i===myProg&&ph==='playing') d.classList.add('next'); }
    slots.appendChild(d);
  }
}
function renderMePanel(){
  if(G.spectator){
    $('me-name').textContent='🖥️ 大眾觀看'; $('me-num').textContent='--'; $('me-dot').style.background='#64748b';
    $('me-room').textContent=G.roomId; $('me-role').textContent='觀眾';
    $('me-status').textContent='觀賽中'; return;
  }
  const me=G.me; if(!me) return;
  $('me-dot').style.background=me.color;
  $('me-num').textContent=formatBeanNumber(G.myNumber||me.number||1);
  $('me-name').textContent=me.name;
  $('me-room').textContent=G.roomId;
  $('me-role').textContent=G.mode==='local'?'單機練習':(G.isHost?'👑 主持人+玩家':'玩家');
  const entry=allBeanEntries().find(e=>e.id===me.id);
  $('me-score').textContent=entry?entry.score:0;
  $('me-survives').textContent=me.survives||(myPlayerRef&&G.lastPlayers[G.myId]?G.lastPlayers[G.myId].survives||0:0);
  const wl=G.round?G.round.word.length:0;
  $('me-progress-text').textContent=`${me.progress} / ${wl}`;
  $('me-mistakes').textContent=me.mistakes;
  $('me-progress-fill').style.width=wl?((me.progress/wl)*100)+'%':'0%';
  let [lbl,col]=statusLabel(me);
  if(me.status==='eliminated'&&me.inDeathCircle) lbl='🫠 已淘汰・中央圓圈觀戰';
  const st=$('me-status'); st.textContent=lbl; st.style.color=col;
}
function renderLeaderboard(){
  const list=$('leader-list'); if(!list) return;
  let entries=allBeanEntries();
  const wl=G.round?G.round.word.length:0;
  entries.sort((a,b)=>{
    if(a.status==='finished'&&b.status==='finished') return (a.finishedAt||0)-(b.finishedAt||0);
    if(a.status==='finished') return -1; if(b.status==='finished') return 1;
    if(a.status==='alive'&&b.status!=='alive') return -1; if(b.status==='alive'&&a.status!=='alive') return 1;
    return (b.progress-a.progress)||(b.score-a.score)||a.name.localeCompare(b.name);
  });
  const onlineCount=entries.filter(e=>e.online!==false).length;
  $('leader-count').textContent=`${onlineCount}/${MAX_PLAYERS} 人在場`;
  if(!entries.length){ list.innerHTML='<div style="color:#64748b;font-size:13px;">尚無玩家入場</div>'; return; }
  list.innerHTML=entries.map((e,i)=>{
    const pct=wl?Math.round(e.progress/wl*100):0;
    const icon=e.status==='finished'?'👑':e.status==='eliminated'?'🫠':e.status==='alive'?'🏃':'⏳';
    return `<div class="leader-row ${e.isMe?'me':''} ${e.status} ${e.online===false?'eliminated':''}">
      <span class="leader-rank">${i+1}</span>
      <span style="width:11px;height:11px;border-radius:50%;background:${escapeHtml(e.color)};border:1.5px solid #fff;flex-shrink:0;"></span>
      <span class="leader-num">${displayBeanNumber(e)}</span>
      <span class="leader-name">${icon} ${escapeHtml(e.name)}${e.isMe?'（你）':''}</span>
      <span class="leader-prog">${e.progress}/${wl}</span>
      <span class="leader-score">${e.score}</span></div>
      <div class="lbar"><i style="width:${pct}%"></i></div>`;
  }).join('');
  $('host-online-count').textContent=G.isHost||G.mode==='local'?`在線 ${onlineCount}/${MAX_PLAYERS} 人`:'';
}
/* 小地圖 */
const mmCtx=$('minimap').getContext('2d');
function drawMinimap(){
  const S=232, c=S/2, scale=S/(ARENA_R*2+6); // 卡片放大：畫布 232px（zoomScale 依此自動放大圖面）
  // 方位與地圖同方向：小地圖隨鏡頭旋轉，畫面上方永遠是角色前方（W 鍵方向）
  let cyaw=0;
  if(G.me&&!G.spectator) cyaw=G.camYaw;
  else cyaw=Math.atan2(camera.position.x,camera.position.z); // 觀戰鏡頭由場地位置推導
  const cosY=Math.cos(cyaw), sinY=Math.sin(cyaw);
  // 卡片大小不變、圖面放大到填滿卡片：整座場地完整呈現不裁切，避免部分字母被遮住
  const focus={x:0,z:0};
  const zoomScale=S/(ARENA_R*2+1);
  const mapPt=(x,z)=>{
    const dx=x-focus.x, dz=z-focus.z;
    return [c+(dx*cosY-dz*sinY)*zoomScale, c+(dx*sinY+dz*cosY)*zoomScale];
  };
  mmCtx.clearRect(0,0,S,S);
  const [cenX,cenY]=mapPt(0,0);
  mmCtx.fillStyle='#123a6b'; mmCtx.beginPath(); mmCtx.arc(c,c,c-2,0,7); mmCtx.fill();
  mmCtx.fillStyle='#ff69b4'; mmCtx.beginPath(); mmCtx.arc(cenX,cenY,ARENA_R*zoomScale,0,7); mmCtx.fill(); // 史萊姆池（場外）
  mmCtx.fillStyle='#3aa7ff'; mmCtx.beginPath(); mmCtx.arc(cenX,cenY,ARENA_R*zoomScale,0,7); mmCtx.fill();
  mmCtx.fillStyle='#fff'; mmCtx.beginPath(); mmCtx.arc(cenX,cenY,3.1*zoomScale,0,7); mmCtx.fill();
  mmCtx.textAlign='center';
  for(const t of G.tiles){
    const [x,y]=mapPt(t.x,t.z), s=clamp(3.8*zoomScale,12,20); // 圖面放大：磚塊標記與字母跟著放大（超出卡片範圍跳過）
    if(x<-18||x>S+18||y<-18||y>S+18) continue;
    mmCtx.fillStyle=t.claimedByMe?(G.myColor||'#22c55e'):(t.claimedByOther?(t.claimedByOther.color||'#64748b'):t.color);
    mmCtx.fillRect(x-s/2,y-s/2,s,s);
    mmCtx.font=`900 ${Math.max(11,s*0.82)}px Arial`;
    mmCtx.lineWidth=3; mmCtx.strokeStyle='rgba(255,255,255,0.9)';
    mmCtx.strokeText(t.letter,x,y+s*0.3);
    mmCtx.fillStyle='rgba(10,10,30,0.92)';
    mmCtx.fillText(t.letter,x,y+s*0.3);
  }
  const dot=(p,color,isMe)=>{
    const [x,y]=mapPt(p.x,p.z);
    mmCtx.fillStyle=color; mmCtx.beginPath(); mmCtx.arc(x,y,isMe?7:5.5,0,7); mmCtx.fill();
    if(isMe){ mmCtx.lineWidth=2.5; mmCtx.strokeStyle='#fff'; mmCtx.stroke();
      const hd=(p.heading||G.me?.heading||0)-cyaw;
      mmCtx.strokeStyle='#ffd93d'; mmCtx.lineWidth=3; mmCtx.beginPath(); mmCtx.moveTo(x,y);
      mmCtx.lineTo(x+Math.sin(hd)*15,y+Math.cos(hd)*15); mmCtx.stroke(); }
  };
  // 只顯示字母位置圖：不畫其他玩家/機器人，僅保留自己的位置與方向箭頭作對照
  if(G.me&&!G.spectator) dot(G.me.pos,G.me.color,true);
  // N（北）跟著地圖旋轉，永遠指向世界北方（固定在卡片邊緣方位）
  mmCtx.fillStyle='#fff'; mmCtx.font='900 16px Arial';
  mmCtx.fillText('N',c+sinY*(c-14),c-cosY*(c-14)+5);
}
/* 相機 */
const camTarget=new THREE.Vector3(0,1,0);
function updateCamera(dt,now){
  if(G.spectator||!G.me||!G.joined){
    const a=now*0.000045;
    const desired=new THREE.Vector3(Math.sin(a)*27,15.5,Math.cos(a)*27);
    camera.position.lerp(desired,1-Math.exp(-dt*1.2));
    camera.lookAt(0,0.8,0);
    return;
  }
  const b=G.me;
  // 淘汰後鏡頭慢慢拉高
  let dist=G.camDist, pitch=G.camPitch;
  if(b.status==='eliminated'){ dist=Math.min(20,G.camDist+5); pitch=0.75; }
  const off=new THREE.Vector3(
    Math.sin(G.camYaw)*Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(G.camYaw)*Math.cos(pitch)).multiplyScalar(dist);
  const desired=new THREE.Vector3().copy(b.pos).add(off); desired.y=Math.max(desired.y,b.pos.y+1.2,1.1);
  camera.position.lerp(desired,1-Math.exp(-dt*7));
  const look=new THREE.Vector3().copy(b.pos); look.y+=1.35;
  camera.lookAt(look);
}
/* 計時器 / 階段切換（每 100ms） */
let lastCountSec=-1, lastWarnSec=-1;
function tickHUD(){
  if(!G.joined) return;
  layoutPanelDocks(); // 收合小卡的置頂停靠列跟隨同側展開卡片高度
  const ph=phaseNow();
  // 倒數 3-2-1
  if(ph==='countdown'&&G.round){
    const left=Math.ceil((G.round.countdownEndsAt-serverNow())/1000);
    if(left!==lastCountSec&&left>0){ lastCountSec=left; announce(String(left)); sfx.count(); }
    $('timer-phase').textContent='準備…'; $('timer-text').textContent=left+'';
    const total=G.round.durationSec||30;
    $('timer-bar').style.width='100%'; $('timer-bar').className='';
    $('timer-text').className='';
  } else if(ph==='playing'){
    if(G.lastPhaseShown!=='playing:'+G.roundId){ G.lastPhaseShown='playing:'+G.roundId; announce('GO! 💨'); sfx.go(); lastCountSec=-1; lastWarnSec=-1; renderQuestionHUD(); G._hintStage=hintStageNow(); if(speakEnabled&&G.round) speakEnglish(G.round.word,{rate:0.85}); }
    { const stNow=hintStageNow(); if(stNow!==G._hintStage){ G._hintStage=stNow; renderQuestionHUD(); } } // 時間/錯誤達門檻時升級提示
    const rem=remainingSec();
    // 最後 5 秒警示滴答（一秒一聲，歸零前提醒史萊姆要上來了）
    const secLeft=Math.ceil(rem);
    if(secLeft<=5&&secLeft>=1&&secLeft!==lastWarnSec){ lastWarnSec=secLeft; sfx.warn(); }
    const total=G.round.durationSec||30;
    const pct=clamp(rem/total*100,0,100);
    const bar=$('timer-bar'); bar.style.width=pct+'%';
    bar.className=rem<=5?'danger':(rem<=10?'warn':'');
    const tt=$('timer-text'); tt.textContent=Math.ceil(rem)+' 秒'; tt.className=rem<=5?'danger':'';
    $('timer-phase').textContent=rem<=5?'⚠️ 史萊姆要上來了！':(G.me&&G.me.status==='finished'?'✅ 已存活，等待其他人…':'🏃 拼字中…');
  } else if(ph==='finished'||ph==='ended'){
    if(G.lastPhaseShown!=='fin:'+G.roundId){
      G.lastPhaseShown='fin:'+G.roundId; lastCountSec=-1;
      handleRoundTimeout();
    }
    $('timer-phase').textContent='回合結束'; $('timer-text').textContent='0 秒';
    $('timer-bar').style.width='0%'; $('timer-bar').className='danger';
  } else {
    $('timer-phase').textContent='等待主持人'; $('timer-text').textContent='--';
    $('timer-bar').style.width='0%'; $('timer-bar').className='';
  }
}
function handleRoundTimeout(){
  // 未完成者掉進史萊姆
  if(G.round&&(phaseNow()==='ended'||G.round.phase==='finished')){
    if(G.me&&!G.spectator&&G.me.status==='alive') eliminateBean(G.me,true);
    for(const b of G.bots) if(b.status==='alive') eliminateBean(b,false);
    for(const r of G.remotes.values()) if(r.status==='alive') eliminateBean(r,false);
    // 主持人把 phase 寫成 finished（只送一次）
    if(G.mode==='firebase'&&G.isHost&&G.round.phase!=='finished'&&G.hostFinishSent!==G.round.roundId){
      G.hostFinishSent=G.round.roundId;
      setTimeout(()=>{ if(G.round&&G.round.roundId===G.hostFinishSent) endRoundFirebase(); },700);
    } else if(G.mode==='firebase'&&!G.isHost&&!G.hostOnline&&G.round.phase!=='finished'&&G.hostFinishSent!==G.round.roundId){
      // 房主離線接管：先等 2 秒讓房主寫，逾時由任一在線玩家以 transaction 認領結束回合
      G.hostFinishSent=G.round.roundId;
      const rid=G.round.roundId;
      setTimeout(async()=>{
        if(!G.round||G.round.roundId!==rid||G.hostOnline) return;
        try{ await runTransaction(roundRefNode(),(cur)=>{ if(cur&&cur.phase!=='finished'){ cur.phase='finished'; cur.finishedAt=Date.now(); } return cur; }); }catch(e){}
      },2000);
    }
  }
  renderQuestionHUD(); renderLeaderboard(); renderMePanel();
  startRevealSequence();
  setTimeout(()=>{ if(G.round&&G.resultShownFor!==G.round.roundId) showResults(); },1900);
  // 存活者自動進入下一關繼續出題（4.5 秒後開下一關；主持人/單機負責開關，無主持人時由存活玩家用自由練習面板手動開）
  const endedRoundId=G.round?G.round.roundId:null;
  const endedLevel=G.round?(G.round.level||1):1;
  setTimeout(()=>{
    if(!G.round||G.round.roundId!==endedRoundId||!survivorsExist()) return;
    if(G.mode==='local'){
      if(G.me&&G.me.status==='finished') startRoundLocal(pickWordForLevel(endedLevel+1),endedLevel+1);
    } else if(G.mode==='firebase'&&G.isHost){
      startRoundFirebase(pickWordForLevel(endedLevel+1),{level:endedLevel+1});
    }
  },4500);
}
function startRevealSequence(){
  if(!G.round) return;
  if(G.revealTimer) clearInterval(G.revealTimer);
  G.revealIdx=0; G.revealedTiles.clear();
  const word=G.round.word.toUpperCase();
  const used=new Set();
  const sequence=word.split('').map(ch=>{
    const t=G.tiles.find(tt=>tt.letter.toUpperCase()===ch&&!used.has(tt.id));
    if(t) used.add(t.id);
    return t||null;
  });
  let i=0;
  const stepFn=()=>{
    if(i>=sequence.length){ clearInterval(G.revealTimer); G.revealTimer=null; return; }
    const t=sequence[i++];
    if(t){ G.revealedTiles.add(t.id); t.bounceAt=performance.now();
      burst(new THREE.Vector3(t.x,1.2,t.z),0xfacc15,16,2.2,5,0.18); }
  };
  stepFn();
  G.revealTimer=setInterval(stepFn,620);
}
function showResults(){
  if(!G.round) return;
  G.resultShownFor=G.round.roundId;
  const word=G.round.word; // 答案顯示與字母磚同大小寫（原文）
  const entries=allBeanEntries();
  const survivors=entries.filter(e=>e.status==='finished').sort((a,b)=>(a.finishedAt||0)-(b.finishedAt||0));
  const eliminated=entries.filter(e=>e.status!=='finished').sort((a,b)=>(b.progress-a.progress));
  $('result-title').textContent= survivors.length?`🎉 第 ${G.round.level||1} 關結束！有 ${survivors.length} 人拼完存活`:`🫠 第 ${G.round.level||1} 關結束！全員掉進史萊姆…`;
  $('result-answer').innerHTML=`正確答案：<span class="ans">${escapeHtml(G.round.word)}</span> ＝ ${escapeHtml(G.round.meaning)}${G.round.sentence?`<br><span style="font-size:14px;color:#cbd5e1;">📖 ${escapeHtml(G.round.sentence)}${G.round.phonetic?`（${escapeHtml(G.round.phonetic)}）`:''}</span>`:''}${survivors.length?`<br><span style="color:#4ade80;font-weight:800;">✅ 存活者將自動進入第 ${(G.round.level||1)+1} 關繼續挑戰！</span>`:''}`;
  $('result-survivors').innerHTML=survivors.length?survivors.map((e,i)=>`${i===0?'👑 ':''}${i+1}. <b style="color:#ffd93d">${displayBeanNumber(e)}</b> <span style="color:${escapeHtml(e.color)}">●</span> ${escapeHtml(e.name)} <span style="color:#94a3b8">（${e.finishedAt?new Date(e.finishedAt).toLocaleTimeString('zh-TW',{hour12:false,minute:'2-digit',second:'2-digit'}):''} 拼完）</span>`).join('<br>'):'<span style="color:#64748b">沒有人拼完…下次加油！</span>';
  $('result-eliminated').innerHTML=eliminated.length?eliminated.map(e=>`🫠 <b style="color:#ffd93d">${displayBeanNumber(e)}</b> ${escapeHtml(e.name)} <span style="color:#94a3b8">拼到 ${e.progress}/${word.length}</span>`).join('<br>'):'<span style="color:#64748b">全員存活！太厲害了</span>';
  $('result-panel').classList.add('on');
}
$('result-close-btn').addEventListener('click',()=>{ $('result-panel').classList.remove('on'); sfx.click(); });

/* ================= Firebase 房間 ================= */
let roomRef=null, playersRef=null, myPlayerRef=null, myHostRef=null, roundRef=null;
let offPlayers=null, offRound=null, offCleared=null, offHost=null;
function roomPath(){ return `spellRooms/${G.roomId}`; }
function ensureRemoteAvatar(id,p){
  if(id===G.myId) return;
  let r=G.remotes.get(id);
  if(!r){
    r=makeBean(p.color||PALETTE[hashStr(id)%PALETTE.length],p.name||'玩家',id,false,p.number);
    const sp=spawnPosFor(id,r.number); r.pos.copy(sp); r.targetPos.copy(sp);
    G.remotes.set(id,r);
  }
  if(p.number&&r.number!==p.number) r.setNumber(p.number);
  const prevRound=r._fbRoundId;
  r.targetPos.set(p.x||0,p.y||0,p.z||0);
  if(p.rot!==undefined) r.targetHeading=p.rot;
  const prevStatus=r.status;
  r.progress=p.progress||0; r.status=p.status||'waiting'; r.finishedAt=p.finishedAt||0;
  // 對方同步到中央圓圈站位時，標記為死亡圈內（本機只讓它原地跳，不跟隨插值）
  if(r.status==='eliminated'&&p.x!==undefined&&Math.hypot(p.x||0,p.z||0)<3.1&&(p.y||0)>=0.3){
    r.inDeathCircle=true;
    if(!G.falling.find(f=>f.bean===r)){ r.group.visible=true; r.group.scale.set(1,1,1); }
  }
  if(p.lastTileId&&p.lastTileId!==r.lastTileId){
    r.lastTileId=p.lastTileId;
    const t=G.tileById.get(p.lastTileId);
    if(t){ t.bounceAt=performance.now(); burst(new THREE.Vector3(t.x,1.1,t.z),new THREE.Color(r.color).getHex(),12,2,4.5,0.17); }
  }
  if(prevRound!==p.roundId && p.roundId){
    r._fbRoundId=p.roundId;
    const sp=spawnPosFor(id,p.number||r.number); r.targetPos.copy(sp);
    if(!G.falling.find(f=>f.bean===r)) r.pos.copy(sp);
    r.group.visible=true; r.group.scale.set(1,1,1); r.splashed=false; r.inDeathCircle=false;
  }
  if(prevStatus!=='eliminated'&&r.status==='eliminated'&&!G.falling.find(f=>f.bean===r)){
    G.falling.push({bean:r,t:0,splashed:false});
  }
  if(r.status==='finished'&&prevStatus!=='finished'){ playWinFX(r); }
  r.group.visible = !(r.status==='eliminated'&&r.pos.y<-4);
  // 離線者半透明灰一點：改 name sprite 不易，降速即可（略）
}
function removeRemote(id){
  const r=G.remotes.get(id); if(!r) return;
  disposeBean(r); G.remotes.delete(id);
}
function handlePlayersSnapshot(val){
  const prev=G.lastPlayers||{};
  G.lastPlayers=val||{};
  // 新增/更新遠端
  for(const [id,p] of Object.entries(G.lastPlayers)){
    if(!p||!p.name) continue;
    if(id===G.myId) continue;
    ensureRemoteAvatar(id,p);
  }
  // 被刪的遠端移除
  for(const id of [...G.remotes.keys()]){ if(!G.lastPlayers[id]) removeRemote(id); }
  renderLeaderboard(); renderMePanel();
}
function handleRoundSnapshot(round){
  if(G.exiting) return;
  if(!round){
    if(G.round){ G.round=null; G.roundId=null; clearTiles(); renderQuestionHUD(); }
    return;
  }
  const isNew = round.roundId!==G.roundId;
  G.round=round;
  G.claims=round.claims||{};
  if(isNew){
    G.roundId=round.roundId; G.hostFinishSent=null;
    $('result-panel').classList.remove('on');
    resetLocalRoundState(round);
    toast(`📣 新回合！「${round.meaning}」共 ${round.word.length} 個字母，倒數準備…`,2600);
  } else {
    applyClaimsToTiles();
    // phase 變 finished 時 HUD tick 會處理
  }
  renderQuestionHUD();
}

/* ---------- 入場 / 離場 ---------- */
const SESSION_KEY='spell-survival-session-v1';
function loadSession(){ try{return JSON.parse(sessionStorage.getItem(SESSION_KEY));}catch(e){return null;} }
function saveSession(){
  if(!G.joined) return;
  G.sessionSavedAt=Date.now();
  try{ sessionStorage.setItem(SESSION_KEY,JSON.stringify({mode:G.mode,spectator:G.spectator,isHost:G.isHost,roomId:G.roomId,myId:G.myId,myName:G.myName,myColor:G.myColor,myNumber:G.myNumber,savedAt:G.sessionSavedAt})); }catch(e){}
}
function showLoginError(msg){
  const el=$('login-error'); el.style.display='block'; el.style.textAlign='center'; el.textContent=msg;
}
function showFirebaseHelp(err){
  const el=$('login-error'); el.style.display='block'; el.style.textAlign='left';
  const code=String((err&&(err.code||err.message))||'permission_denied').slice(0,140);
  const rulesText='{\n  "rules": {\n    "spellRooms": { ".read": true, ".write": true },\n    "rooms": { ".read": true, ".write": true }\n  }\n}';
  el.innerHTML='⚠️ <b>無法寫入 Firebase（權限被拒）</b><br>'
    +'錯誤：'+escapeHtml(code)+'<br>'
    +'請到 <b>Firebase Console → Build → Realtime Database → Rules（規則）</b>，把現有內容換成下面這段，再按右上 <b>「發佈 / Publish」</b>，然後重新整理這頁再入場：'
    +'<pre style="background:#0b1026;color:#bbf7d0;border:1px solid #475569;border-radius:10px;padding:10px 12px;margin:8px 0;font-size:12.5px;overflow-x:auto;user-select:text;">'+escapeHtml(rulesText)+'</pre>'
    +'發佈後若仍失敗，請確認網路與「Realtime Database 已建立（不是還沒建立的狀態）」。不想設定時可先用「🤖 單機練習」直接玩。';
}
function handleFirebaseListenerError(err){
  console.error(err);
  if(G.exiting) return;
  showFirebaseHelp(err);
  exitToLogin(false);
}
function attemptRestoreSession(){
  const s=loadSession();
  if(!s) return;
  G.sessionSavedAt=s.savedAt||0;
  if(s.mode==='local'){ enterLocal({roomId:s.roomId,myId:s.myId,myName:s.myName,myColor:s.myColor,myNumber:s.myNumber,restore:true}); return; }
  if(s.spectator){ enterFirebase({spectator:true,roomId:s.roomId,myId:s.myId,restore:true}); return; }
  enterFirebase({isHost:!!s.isHost,roomId:s.roomId,myId:s.myId,myName:s.myName,myColor:s.myColor,myNumber:s.myNumber,restore:true});
}
async function enterFirebase(opts={}){
  if(G.joined) return;
  ensureAudio();
  if(!db){ showLoginError('⚠️ Firebase 初始化失敗，請改用「單機練習」或檢查網路。'); return; }
  G.mode='firebase'; G.spectator=!!opts.spectator;
  G.isHost=!G.spectator&&!!opts.isHost;
  G.roomId=sanitizeRoom(opts.roomId||$('room-input').value);
  if(opts.myId) G.myId=opts.myId;
  G.myName=G.spectator?'觀眾':((opts.myName||$('name-input').value.trim())||(G.isHost?'主持人':'糖豆_'+Math.floor(Math.random()*999))).slice(0,12);
  G.myColor=opts.myColor||selectedColor||PALETTE[hashStr(G.myId)%PALETTE.length];
  G.joined=true; G.exiting=false; G.firstClearedSeen=false; G.baselineClearedAt=null;
  roomRef=ref(db,roomPath()); playersRef=ref(db,`${roomPath()}/players`);
  roundRef=ref(db,`${roomPath()}/round`);
  try{ onValue(ref(db,'.info/serverTimeOffset'),s=>{ G.serverOffset=s.val()||0; }); }catch(e){}
  $('login-screen').style.display='none';
  $('hud').classList.add('on');
  $('host-settings-btn').style.display=G.isHost?'block':'none';
  closeHostSettings();
  $('local-bot-wrap').style.display='none';
  if(!G.spectator){
    myPlayerRef=ref(db,`${roomPath()}/players/${G.myId}`);
    try{
      // 交易確保：最多 30 人 + 自動分配最小未用號碼（#01–#30），回來的人保留原號碼
      const res=await runTransaction(playersRef,(players)=>{
        players=players||{};
        const existing=players[G.myId];
        const onlineCount=Object.values(players).filter(p=>p&&p.online&&p.name&&!p.isHost).length;
        if(!existing&&onlineCount>=MAX_PLAYERS) return; // 滿房 → 放棄交易
        const used=new Set(Object.values(players).filter(p=>p&&p.number).map(p=>p.number));
        let num=existing&&existing.number;
        if(!num){ for(let i=1;i<=MAX_PLAYERS;i++){ if(!used.has(i)){ num=i; break; } } }
        if(!num) return; // 號碼已發完（含離線保留號碼）
        players[G.myId]={...(existing||{}),name:G.myName,color:G.myColor,online:true,isHost:false,number:num,score:(existing&&existing.score)||0,ts:Date.now()};
        return players;
      });
      if(!res.committed){
        showLoginError(`⚠️ 房間「${G.roomId}」已滿 ${MAX_PLAYERS} 人（或 01–30 號碼已發完）。請改用「大眾觀看」或換一個房號。`);
        $('login-screen').style.display='flex'; $('hud').classList.remove('on'); G.joined=false; G.me=null;
        return;
      }
      const savedPlayer=res.snapshot.val()||{};
      G.myNumber=(savedPlayer[G.myId]&&savedPlayer[G.myId].number)||opts.myNumber||1;
      G.me=makeBean(G.myColor,G.myName,G.myId,true,G.myNumber);
      const sp=spawnPosFor(G.myId,G.myNumber); G.me.pos.copy(sp); G.me.targetPos.copy(sp);
      onDisconnect(myPlayerRef).update({online:false});
    }catch(e){
      console.error(e);
      showFirebaseHelp(e);
      $('login-screen').style.display='flex'; $('hud').classList.remove('on'); G.joined=false; if(G.me){ disposeBean(G.me); G.me=null; }
      return;
    }
    if(G.isHost){
      myHostRef=ref(db,`${roomPath()}/host`);
      try{ await update(myHostRef,{id:G.myId,name:G.myName,online:true,ts:serverTimestamp()}); onDisconnect(myHostRef).update({online:false}); }catch(e){}
    }
  } else {
    myPlayerRef=null;
  }
  saveSession();
  renderBankInfo();
  // 監聽
  offPlayers=onValue(playersRef,snap=>handlePlayersSnapshot(snap.val()||{}),err=>handleFirebaseListenerError(err));
  offRound=onValue(roundRef,snap=>handleRoundSnapshot(snap.val()),err=>handleFirebaseListenerError(err));
  offCleared=onValue(ref(db,`${roomPath()}/clearedAt`),snap=>{
    const clearedAt=snap.val()||0;
    if(!G.firstClearedSeen){ G.firstClearedSeen=true; G.baselineClearedAt=clearedAt;
      if(clearedAt&&G.sessionSavedAt&&clearedAt>G.sessionSavedAt){ exitToLogin(true); } return; }
    if(clearedAt&&clearedAt!==G.baselineClearedAt){ exitToLogin(true); }
  },err=>handleFirebaseListenerError(err));
  // 主持人 presence：不在線時開放給玩家自由練習（自選年級週次）
  offHost=onValue(ref(db,`${roomPath()}/host`),snap=>{
    const h=snap.val()||{};
    G.hostOnline=!!h.online; G.hostName=h.name||'';
    renderFreePanelVisibility();
  },err=>handleFirebaseListenerError(err));
  renderMePanel(); renderLeaderboard(); renderQuestionHUD(); renderFreePanelVisibility();
  toast(G.spectator?'🖥️ 大眾觀看模式：鏡頭自動環繞場地':`🎉 歡迎 ${formatBeanNumber(G.myNumber)} ${G.myName}！${G.isHost?'你是主持人（也是參賽者），可以直接開始第一回合':'先自由走動熱身，等主持人開始'}`,2800);
  // 若無現在在場（上一場已過期且無在線存活者）則結束比賽：清除舊回合回到等待，主持人重新開場即從第 1 關開始
  setTimeout(()=>{
    if(!G.joined||G.mode!=='firebase'||!G.round) return;
    const expired=Date.now()>(G.round.endsAt||0);
    const onlineSurvivors=Object.values(G.lastPlayers||{}).some(p=>p&&p.online&&p.status==='finished');
    if(expired&&!onlineSurvivors&&(G.isHost||!G.hostOnline)){
      update(roomRef,{round:null}).then(()=>toast('🏁 無在場存活者，比賽已結束並清除上一場，等待主持人開新場',3200)).catch(()=>{});
    }
  },1200);
}
function setBotCount(n,announceChange=true){
  n=clamp(parseInt(n,10)||0,0,10); // 單機練習機器人最多 10 隻
  const scores={}; G.bots.forEach(b=>{ scores[b.id]=b.score||0; });
  while(G.bots.length>n){ const b=G.bots.pop(); disposeBean(b); }
  while(G.bots.length<n){
    const i=G.bots.length, bid='bot_'+i;
    const b=makeBean(PALETTE[(i+3)%PALETTE.length],BOT_NAMES[i]||('機器人'+(i+1)),bid,false,i+2);
    b.isBot=true; { const dk=currentBotDifficulty(), dd=BOT_DIFF[dk]; b.diffKey=dk; b.correctChance=dd.correct; b.thinkMin=dd.think[0]; b.thinkMax=dd.think[1]; b.nearestP=dd.nearest; b.speedMul=dd.speed[0]+Math.random()*(dd.speed[1]-dd.speed[0]); } b.score=scores[bid]||0;
    if(G.round&&phaseNow()==='playing') b.status='alive';
    const s=spawnPosFor(bid,i+2); b.pos.copy(s);
    G.bots.push(b);
  }
  const slider=$('bot-count'); if(slider) slider.value=String(n);
  const freeSlider=$('free-bot-count'); if(freeSlider) freeSlider.value=String(n);
  const label=$('bot-count-label'); if(label) label.textContent=`目前共 ${n+1} 人（你 #01 + ${n} 位機器人）`;
  const freeLabel=$('free-bot-count-label'); if(freeLabel) freeLabel.textContent=`你 #01 + ${n} 位機器人 = 共 ${n+1} 人`;
  renderLeaderboard(); renderMePanel();
  if(announceChange) toast(`🤖 已調整：你 #01 + ${n} 位機器人，共 ${n+1} 人`);
}
function enterLocal(opts={}){
  if(G.joined) return;
  ensureAudio();
  G.mode='local'; G.spectator=false; G.isHost=true;
  G.roomId='LOCAL';
  if(opts.myId) G.myId=opts.myId;
  G.myName=(opts.myName||$('name-input').value.trim()||'小糖豆').slice(0,12);
  G.myColor=opts.myColor||selectedColor;
  G.joined=true; G.exiting=false;
  $('login-screen').style.display='none';
  $('hud').classList.add('on');
  $('host-settings-btn').style.display='block';
  $('local-bot-wrap').style.display='block';
  G.myNumber=1;
  G.me=makeBean(G.myColor,G.myName,G.myId,true,1);
  const sp=spawnPosFor(G.myId,1); G.me.pos.copy(sp);
  G.localScores={[G.myId]:0};
  // 機器人預設 10 位（#02–#11），拉軸可調整為 0–10 位（單機練習最多 10 隻）
  G.bots=[];
  setBotCount(10,false);
  saveSession();
  renderBankInfo(); renderMePanel(); renderLeaderboard(); renderQuestionHUD(); renderFreePanelVisibility(); refreshFreeWeekOptions();
  startBGM(); // 單機自由練習背景音樂自動開始
  toast('🤖 單機練習：你 #01 + 10 位機器人共 11 人（最多 10 隻），可在左側自由練習自選年級週次！',3000);
  announce('READY?');
}
function exitToLogin(wasCleared=false){
  if(G.exiting&&!wasCleared) return;
  G.exiting=true;
  try{ if(offPlayers) offPlayers(); }catch(e){}
  try{ if(offRound) offRound(); }catch(e){}
  try{ if(offCleared) offCleared(); }catch(e){}
  try{ if(offHost) offHost(); }catch(e){}
  offPlayers=offRound=offCleared=offHost=null;
  if(myPlayerRef){ try{ onDisconnect(myPlayerRef).cancel(); }catch(e){} }
  if(myHostRef){ try{ onDisconnect(myHostRef).cancel(); }catch(e){} }
  // 移除遠端與機器人與自己
  for(const id of [...G.remotes.keys()]) removeRemote(id);
  for(const b of G.bots) disposeBean(b);
  G.bots=[];
  if(G.me){ disposeBean(G.me); G.me=null; }
  clearTiles();
  G.round=null; G.roundId=null; G.lastPlayers={}; G.falling=[];
  G.joined=false; G.isHost=false; G.spectator=false; G.mode='none'; G.exiting=false;
  myPlayerRef=myHostRef=null;
  try{ sessionStorage.removeItem(SESSION_KEY); }catch(e){}
  $('hud').classList.remove('on');
  $('result-panel').classList.remove('on');
  $('host-settings-btn').style.display='none';
  closeHostSettings();
  $('local-bot-wrap').style.display='none';
  $('free-panel').style.display='none';
  stopBGM();
  G.hostOnline=false; G.hostName='';
  G.myNumber=0;
  $('login-screen').style.display='flex';
  G.camYaw=0;
  makeDemoTiles();
  if(wasCleared) toast('🧹 房間已被主持人清場，已回到大廳');
}
$('exit-btn').addEventListener('click',async ()=>{
  if(!G.joined) return;
  ensureAudio(); sfx.click();
  if(!confirm('確定離場回到大廳？'+(G.mode==='firebase'&&!G.spectator&&!G.isHost?'你的名字會從名單移除。':''))) return;
  if(G.mode==='firebase'&&myPlayerRef&&!G.spectator){
    try{ onDisconnect(myPlayerRef).cancel(); await set(myPlayerRef,null); }catch(e){}
  }
  exitToLogin(false);
});

/* 登入按鈕 */
$('join-player-btn').addEventListener('click',()=>{ ensureAudio(); sfx.click(); enterFirebase({isHost:false}); });
$('join-host-btn').addEventListener('click',()=>{ ensureAudio(); sfx.click(); enterFirebase({isHost:true}); });
$('join-spectate-btn').addEventListener('click',()=>{ ensureAudio(); sfx.click(); enterFirebase({spectator:true}); });
$('join-local-btn').addEventListener('click',()=>{ ensureAudio(); sfx.click(); enterLocal(); });
[$('room-input'),$('name-input')].forEach(el=>el.addEventListener('keydown',e=>{ if(e.key==='Enter') enterFirebase({isHost:false}); }));

/* 主持人控制台 */
function hostStartFromEntry(entry){
  ensureAudio(); sfx.go();
  const lvl=nextSequentialLevel();
  if(G.mode==='local') startRoundLocal(entry,lvl);
  else if(G.mode==='firebase'&&G.isHost) startRoundFirebase(entry,{level:lvl});
}
/* 主持人設定視窗開關（平時以按鈕呈現，點開才看得到控制台） */
function openHostSettings(){
  const o=document.getElementById('host-settings-overlay'); if(o) o.style.display='flex';
  // 單機練習時設定視窗只留機器人拉軸（出題改用左側自由練習面板的年級週次）
  const isLocal=G.mode==='local';
  document.querySelectorAll('#host-panel > label, #host-panel > select').forEach(el=>{ el.style.display=isLocal?'none':''; });
  const bi=document.getElementById('host-bank-info'); if(bi) bi.style.display=isLocal?'none':'';
  sfx.swoosh();
}
function closeHostSettings(){ const o=document.getElementById('host-settings-overlay'); if(o) o.style.display='none'; }
$('host-settings-btn').addEventListener('click',e=>{ e.stopPropagation(); ensureAudio(); openHostSettings(); });
$('host-settings-close').addEventListener('click',()=>{ sfx.click(); closeHostSettings(); });
$('host-settings-overlay').addEventListener('click',e=>{ if(e.target===$('host-settings-overlay')) closeHostSettings(); });
document.addEventListener('keydown',e=>{ if(e.code==='Escape') closeHostSettings(); });
$('host-start-btn').addEventListener('click',()=>hostStartFromEntry(pickWordForLevel(nextSequentialLevel())));
$('host-end-btn').addEventListener('click',async ()=>{
  if(G.mode==='local'){ if(G.round){ G.round.phase='finished'; G.lastPhaseShown=''; handleRoundTimeout(); } }
  else if(G.isHost){ await endRoundFirebase(); }
});
$('host-reset-btn').addEventListener('click',async ()=>{
  if(!confirm('開始新場次？所有玩家分數歸零（玩家不用離場）。')) return;
  ensureAudio();
  if(G.mode==='local'){
    G.localScores={}; if(G.me){G.me.survives=0;}
    for(const b of G.bots) b.score=0;
    renderLeaderboard(); renderMePanel(); toast('🔄 分數已歸零，新場次開始！');
  } else if(G.isHost){
    const updates={};
    Object.keys(G.lastPlayers).forEach(id=>{ updates[`players/${id}/score`]=0; updates[`players/${id}/survives`]=0; updates[`players/${id}/wins`]=0; updates[`players/${id}/eliminations`]=0; updates[`players/${id}/lastScoredRound`]=null; });
    await update(roomRef,updates).catch(()=>{});
    toast('🔄 分數已歸零，新場次開始！');
  }
});
$('host-clear-btn').addEventListener('click',async ()=>{
  if(!confirm('確定結束活動並清場？所有人將離場，資料無法復原。')) return;
  if(G.mode==='local'){ exitToLogin(false); return; }
  if(!G.isHost||!roomRef) return;
  try{
    await set(roomRef,{clearedAt:serverTimestamp()});
  }catch(e){ console.error(e); toast('⚠️ 清場失敗，請檢查 Firebase 規則'); }
});
$('bot-count').addEventListener('input',e=>{
  const n=clamp(parseInt(e.target.value,10)||0,0,10);
  $('bot-count-label').textContent=`目前共 ${n+1} 人（你 #01 + ${n} 位機器人）`;
});
$('bot-count').addEventListener('change',e=>{
  if(G.mode==='local') setBotCount(parseInt(e.target.value,10));
});
$('free-bot-count').addEventListener('input',e=>{
  const n=clamp(parseInt(e.target.value,10)||0,0,10);
  $('free-bot-count-label').textContent=`你 #01 + ${n} 位機器人 = 共 ${n+1} 人`;
  const hs=$('bot-count'); if(hs) hs.value=String(n);
});
$('free-bot-count').addEventListener('change',e=>{
  if(G.mode==='local') setBotCount(parseInt(e.target.value,10));
});
$('word-source-select').addEventListener('change',()=>{ sfx.click(); refreshWordSourceWeeks(); renderBankInfo(); toast(`📖 單字來源已切換，目前共 ${effectivePickBank().length} 題`); });
$('word-source-week-select').addEventListener('change',()=>{ sfx.click(); renderBankInfo(); toast(`📖 週次已切換，目前共 ${effectivePickBank().length} 題`); });
$('free-grade-select').addEventListener('change',()=>{ sfx.click(); refreshFreeWeekOptions(); });
$('free-week-select').addEventListener('change',()=>{ sfx.click(); updateFreeCountHint(); });
$('free-start-btn').addEventListener('click',()=>startFreePractice())
$('q-speak-btn')?.addEventListener('click',()=>{ setSpeakEnabled(!speakEnabled); if(speakEnabled&&G.round) speakEnglish(G.round.word,{rate:0.85,interrupt:true}); });
$('free-wrongbook-toggle')?.addEventListener('change',()=>updateFreeCountHint());
$('free-wrongbook-clear')?.addEventListener('click',()=>{ saveWrongBook([]); toast('🧹 錯題本已清空'); });
setSpeakEnabled(speakEnabled);
document.addEventListener('visibilitychange',()=>{
  const ov=$('pause-overlay'); if(!ov) return;
  if(document.hidden){ if(G.joined) ov.style.display='flex'; return; }
  ov.style.display='none';
  if(!G.joined) return;
  renderQuestionHUD(); renderLeaderboard(); renderMePanel(); tickHUD();
  if(G.mode==='firebase'&&db){ get(ref(db,`${roomPath()}/round`)).then(s=>{ const r=s.val(); if(r) handleRoundSnapshot(r); }).catch(()=>{}); }
});
$('bot-difficulty-select')?.addEventListener('change',e=>{ applyBotDifficulty(e.target.value); toast(`🤖 機器人難度：${(BOT_DIFF[e.target.value]||{}).label||e.target.value}（立即套用現有機器人）`); });
$('free-bot-difficulty-select')?.addEventListener('change',e=>{ applyBotDifficulty(e.target.value); toast(`🤖 機器人難度：${(BOT_DIFF[e.target.value]||{}).label||e.target.value}（立即套用現有機器人）`); });;
$('free-bgm-btn').addEventListener('click',()=>{ ensureAudio(); bgmEnabled=!bgmEnabled; if(bgmEnabled){ startBGM(); sfx.click(); } else { stopBGM(); } updateBgmBtn(); });
$('mode-select').addEventListener('change',()=>{ sfx.click(); });
$('duration-select').addEventListener('change',()=>{ sfx.click(); });

/* 介面小卡可關閉/打開：關閉後標題列移至頂部停靠列置頂排列，按 ＋ 回到原卡片；狀態會記住 */
const COLLAPSIBLE_PANELS=[
  {id:'me-panel',title:'👤 我的狀態',side:'left'},
  {id:'free-panel',title:'🎯 自由練習',side:'left'},
  {id:'leader-panel',title:'🏆 即時戰況',side:'right'},
];
function loadPanelState(){ try{ return JSON.parse(localStorage.getItem('spell-panels-v1'))||{}; }catch(e){ return {}; } }
function ensurePanelDocks(){
  const hud=document.getElementById('hud'); if(!hud) return;
  ['left','right'].forEach(side=>{
    if(document.getElementById('dock-'+side)) return;
    const d=document.createElement('div'); d.id='dock-'+side; hud.appendChild(d);
  });
}
/* 停靠列置於同側展開中卡片下方（沒有展開卡片時貼齊上方 12px） */
function layoutPanelDocks(){
  const left=document.getElementById('dock-left'), right=document.getElementById('dock-right');
  if(!left||!right) return;
  const me=document.getElementById('me-panel');
  const freeEl=document.getElementById('free-panel');
  const hostBtn=document.getElementById('host-settings-btn');
  // 主持人設定置頂左側（寬度與左側小卡一致）：它在最上方，我的狀態往下排
  const hostBtnVisible=!!(hostBtn&&hostBtn.offsetHeight>0);
  if(me) me.style.top=hostBtnVisible?((hostBtn.offsetTop+hostBtn.offsetHeight+10)+'px'):'12px';
  const meOpen=!!(me&&!me.classList.contains('collapsed')&&me.offsetHeight>0);
  const leftBaseTop=hostBtnVisible?(hostBtn.offsetTop+hostBtn.offsetHeight+10):12;
  // 左側小卡自動上下排列：自由練習緊貼「我的狀態」下方（收合時補到主持人按鈕下方），避免部分疊到
  if(freeEl&&window.innerWidth>900&&!freeEl.classList.contains('collapsed')&&freeEl.offsetHeight>0){
    freeEl.style.top=(meOpen?(me.offsetTop+me.offsetHeight+12):leftBaseTop)+'px';
  }
  const visibleLeft=[hostBtn,me,freeEl].filter(p=>p&&!p.classList.contains('collapsed')&&p.offsetHeight>0);
  left.style.top=visibleLeft.length?((visibleLeft[visibleLeft.length-1].offsetTop+visibleLeft[visibleLeft.length-1].offsetHeight+10)+'px'):'12px';
  const rail=document.getElementById('right-rail');
  const railKids=rail?[...rail.querySelectorAll('.panel')]:[];
  const railOpen=railKids.some(p=>!p.classList.contains('collapsed')&&p.offsetHeight>0);
  right.style.top=railOpen?((rail.offsetTop+rail.offsetHeight+10)+'px'):'12px';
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
  try{ localStorage.setItem('spell-panels-v1',JSON.stringify(st)); }catch(e){}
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

/* ================= 主迴圈 ================= */
function makeDemoTiles(){
  const word='SPELL';
  const pos=[];
  for(let i=0;i<9;i++){ const a=i/9*Math.PI*2; pos.push({x:Math.cos(a)*11,z:Math.sin(a)*11}); }
  const letters=['s','p','e','l','l','★','🍬','3','d'];
  createTiles(letters.map((ch,i)=>({id:'demo'+i,letter:ch,x:pos[i].x,z:pos[i].z,color:PALETTE[i%PALETTE.length]})));
}
initPanelCollapse();
loadDocumentBank(); // 單字來源：./document/grade3-6.json（失敗時自動改用備案題庫）
makeDemoTiles();
const clock=new THREE.Clock();
let hudAcc=0, mmAcc=0, announcedLobby=false;
function animate(){
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),0.05);
  const now=performance.now();
  const nowMs=Date.now();
  // 場景動畫
  const posAttr=slimeGeo.attributes.position;
  const phase=phaseNow();
  const dangerBoost=(phase==='playing'&&remainingSec()<=5)?1:0;
  slime.position.y=lerp(slime.position.y, dangerBoost?-1.35:-2.8, dt*1.2);
  for(let i=0;i<posAttr.count;i++){
    const ox=slimeOrig[i*3], oy=slimeOrig[i*3+1];
    posAttr.array[i*3+2]=Math.sin(ox*0.35+now*0.002)*0.16+Math.cos(oy*0.3+now*0.0016)*0.16;
  }
  posAttr.needsUpdate=true; slimeGeo.computeVertexNormals();
  for(const b of bubbles){ const s=1+Math.sin(now/600+b.userData.ph)*0.18; b.scale.set(s,s*(dangerBoost?1.4:1),s); b.position.y=slime.position.y+0.15; }
  for(const d of decorAnim){
    if(d.ball){ d.g.position.y=d.baseY+Math.sin(now/700+d.ph)*0.18; }
    else { d.g.position.x=d.baseX+Math.sin(now/2400+d.ph)*1.6; }
  }
  const cp=confGeo.attributes.position;
  for(let i=0;i<CONF_N;i++){ cp.array[i*3+1]-=dt*1.1; if(cp.array[i*3+1]<0) cp.array[i*3+1]=19+Math.random()*3; }
  cp.needsUpdate=true; confetti.rotation.y+=dt*0.02;
  updateBursts(dt);
  updateTiles(now);
  // 角色
  if(G.joined&&G.me&&!G.spectator) updateLocalPlayer(dt,nowMs);
  if(G.mode==='local') updateBots(dt,nowMs);
  if(G.mode==='firebase') updateRemotes(dt,nowMs);
  updateFalling(dt);
  updateCamera(dt,now);
  hudAcc+=dt;
  if(hudAcc>0.1){ hudAcc=0; tickHUD(); }
  mmAcc+=dt;
  if(mmAcc>0.18){ mmAcc=0; if(G.joined) drawMinimap(); }
  renderer.render(scene,camera);
}
animate();
// 進場前先給一點提示字（HUD 在登入時不顯示，不影響）
setTimeout(()=>{ if(!G.joined&&!urlParams.get('spectate')&&!urlParams.get('display')) attemptRestoreSession(); },350);
// URL 直接要求觀看模式
if(urlParams.get('spectate')==='1'||urlParams.get('display')==='1'){
  setTimeout(()=>{ if(!G.joined) enterFirebase({spectator:true,roomId:urlParams.get('room')||'SPELL01'}); },450);
}
