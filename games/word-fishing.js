// word-fishing.js — 海洋單字釣魚王（聽力辨識＋收集圖鑑）
// 聽發音、看中文提示，移動浮標引「身上標著目標單字」的魚上鉤；釣起收入水族箱圖鑑（localStorage）。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadDocumentBank } from '../shared/wordbank.js';
import { speakEnglish } from '../shared/utils.js';
import { makeExplorerCharacter } from '../characters/explorer.js';
import { makeBeanCharacter, normalizeCharacterModel } from '../characters/bean.js';
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- 多人模式（Firebase Realtime Database，參考 hex-ocean-sandbox） ----------
let multi = null; // { db, ref, set, remove, onValue, onChildAdded, onChildChanged, onChildRemoved, playersRef, playerRef, connected }
const multiPlayers = new Map(); // id -> {group, nameSprite, nick, boatIdx, updatedAt}
const multiAvatars = [0x38bdf8, 0x2ec4b6, 0xffd93d, 0xff7b00, 0xe63946, 0x9b5de5, 0x4cc9f0, 0x06d6a0];
function pickAvatarColor(id) { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return multiAvatars[Math.abs(h) % multiAvatars.length]; }
function buildRemoteAvatar(id, color) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.9, 0.45), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
  body.position.y = 0.45; body.castShadow = true; group.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), new THREE.MeshStandardMaterial({ color: 0xffddb3, roughness: 0.6 }));
  head.position.y = 1.05; head.castShadow = true; group.add(head);
  const nameCanvas = document.createElement('canvas'); nameCanvas.width = 256; nameCanvas.height = 64;
  const nameCtx = nameCanvas.getContext('2d');
  const nameTex = new THREE.CanvasTexture(nameCanvas);
  const nameSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTex, transparent: true, depthWrite: false }));
  nameSprite.scale.set(1.6, 0.4, 1); nameSprite.position.y = 1.5; group.add(nameSprite);
  function setName(nick) {
    nameCtx.clearRect(0, 0, 256, 64);
    nameCtx.font = '900 34px Arial'; nameCtx.textAlign = 'center'; nameCtx.textBaseline = 'middle';
    nameCtx.lineWidth = 6; nameCtx.strokeStyle = 'rgba(4,32,54,0.9)'; nameCtx.strokeText(nick, 128, 32);
    nameCtx.fillStyle = '#ffffff'; nameCtx.fillText(nick, 128, 32);
    nameTex.needsUpdate = true;
  }
  return { group, body, head, nameSprite, setName };
}
function hashId(id) { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return Math.abs(h); }

const MULTI_KEY = 'wordFishingMulti';
let multiNick = '', multiRoom = '', multiOwnId = '';
let multiEnabled = false;
let bobberOwner = null; // 多人時浮標位置由 Firebase 共享，此處只記錄本機最後同步時間

const nickEl = $('nick-input'), roomEl = $('room-input'), multiBtn = $('btn-multi'),
      multiPanel = $('multi-panel'), multiStatus = $('multi-status'), multiPlayersEl = $('multi-players'),
      multiLeaveBtn = $('btn-multi-leave');
function updateMultiStatus(txt, color = '#7dd3fc') { if (multiStatus) { multiStatus.textContent = txt; multiStatus.style.color = color; } }
function renderMultiList() {
  if (!multiPlayersEl) return;
  let html = '';
  for (const [id, p] of multiPlayers) {
    const me = id === multiOwnId ? ' (我)' : '';
    html += `<div style="margin:4px 0;display:flex;align-items:center;gap:6px;"><span style="width:10px;height:10px;border-radius:50%;background:#${p.color.toString(16).padStart(6,'0')}"></span><span style="flex:1;font-size:12px;">${p.nick || ('玩家・'+id.slice(0,4))}${me}</span></div>`;
  }
  multiPlayersEl.innerHTML = html || '<div style="font-size:11px;color:#8fb0c8;">尚無其他玩家</div>';
}
function updateMultiPlayerCount() {
  const n = multiPlayers.size;
  const badge = $('multi-badge');
  if (badge) badge.textContent = `👥 ${n}`;
}
function saveMultiPrefs() { try { localStorage.setItem(MULTI_KEY, JSON.stringify({ nick: multiNick, room: multiRoom })); } catch (e) {} }
function loadMultiPrefs() { try { const s = JSON.parse(localStorage.getItem(MULTI_KEY) || '{}'); if (s.nick) { multiNick = s.nick; nickEl.value = s.nick; } if (s.room) { multiRoom = s.room; roomEl.value = s.room; } } catch (e) {} }

async function initMulti() {
  if (!nickEl || !roomEl || !multiBtn || !multiPanel) return;
  loadMultiPrefs();
  multiBtn.addEventListener('click', async () => {
    const nick = (nickEl.value || '').trim() || '玩家';
    const room = (roomEl.value || 'fishing1').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'fishing1';
    multiNick = nick; multiRoom = room; multiOwnId = 'fish:' + nick + ':' + Date.now();
    saveMultiPrefs();
    multiBtn.textContent = '連線中…'; multiBtn.disabled = true;
    try {
      const [{ initializeApp }, { getDatabase, ref, set, remove, onValue, onChildAdded, onChildChanged, onChildRemoved }] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js'),
      ]);
      const app = initializeApp(FIREBASE_CONFIG);
      const db = getDatabase(app);
      const path = `SProoms/${multiRoom}`;
      const playersRef = ref(db, `${path}/players`);
      const playerRef = ref(db, `${path}/players/${multiOwnId}`);
      const bobberRef = ref(db, `${path}/bobber`);
      const catchRef = ref(db, `${path}/catches`);
      multi = { db, ref, set, remove, onValue, onChildAdded, onChildChanged, onChildRemoved, playersRef, playerRef, bobberRef, catchRef };

      // 本機玩家進入
      onValue(ref(db, '.info/connected'), (snap) => {
        if (snap.val() === true && multi) {
          onDisconnect(playerRef).remove().catch(() => {});
          set(playerRef, { nick: multiNick, id: multiOwnId, color: pickAvatarColor(multiOwnId), boat: currentBoat, x: 0.25, y: 0.7, z: 0, yaw: fisherRig ? fisherRig.rotation.y : 0, updatedAt: Date.now() }).catch(() => {});
        }
        updateMultiStatus(multi ? '🌐 已連線多人房間：' + multiRoom : '本機單人模式', multi ? '#2ec4b6' : '#7dd3fc');
        updateMultiPlayerCount();
      });

      onChildAdded(playersRef, (snap) => upsertMultiPlayer(snap.key, snap.val()));
      onChildChanged(playersRef, (snap) => upsertMultiPlayer(snap.key, snap.val()));
      onChildRemoved(playersRef, (snap) => { const p = multiPlayers.get(snap.key); if (p) { scene.remove(p.group); multiPlayers.delete(snap.key); renderMultiList(); updateMultiPlayerCount(); } });

      // 共享浮標位置（所有人看到同一個浮標 → 多人合作釣魚）
      onValue(bobberRef, (snap) => {
        const v = snap.val();
        if (v && multiEnabled) {
          const myId = multiOwnId;
          // 若是其他人更新，同步本機浮標；若是自己，不覆寫（避免打架）
          if (v.uid !== myId) {
            bobberTarget.set(v.x || 0, 0, v.z || 0);
          }
        }
      });
      // 本機浮標位置定期上傳
      setInterval(() => {
        if (multi && multiEnabled && bobber) {
          set(bobberRef, { uid: multiOwnId, x: bobber.position.x, z: bobber.position.z, t: Date.now() }).catch(() => {});
        }
      }, 200);

      // 釣魚結果廣播
      onChildAdded(catchRef, (snap) => {
        const v = snap.val();
        if (!v || v.uid === multiOwnId) return;
        toast(`🎣 ${v.nick || '某人'} 釣到了 ${v.word}！`);
        // 遠端玩家角色做釣魚動畫
        const p = multiPlayers.get(v.uid);
        if (p) { p.group.rotation.y += Math.PI; setTimeout(() => { p.group.rotation.y -= Math.PI; }, 400); }
      });

      multiPanel.classList.add('show');
      multiBtn.textContent = '🔌 已進入房間';
      multiLeaveBtn.style.display = '';
      multiEnabled = true;
      renderMultiList(); updateMultiPlayerCount();
    } catch (err) {
      console.warn('多人模式初始化失敗，保持單人模式', err);
      updateMultiStatus('⚠️ 多人連線失敗（單人模式）', '#fca5a5');
      multiBtn.textContent = '🔌 進入多人房間'; multiBtn.disabled = false;
    }
  });
  multiLeaveBtn.addEventListener('click', () => {
    if (multi && multi.playerRef) { multi.remove(multi.playerRef).catch(() => {}); multi = null; }
    multiEnabled = false;
    multiPlayers.forEach(p => scene.remove(p.group));
    multiPlayers.clear();
    multiPanel.classList.remove('show');
    multiBtn.textContent = '🔌 進入多人房間'; multiBtn.disabled = false;
    multiLeaveBtn.style.display = 'none';
    updateMultiStatus('本機單人模式', '#7dd3fc'); updateMultiPlayerCount(); renderMultiList();
  });
}
function upsertMultiPlayer(id, val) {
  if (!id || id === multiOwnId || !val) return;
  let p = multiPlayers.get(id);
  if (!p) {
    const color = val.color != null ? val.color : pickAvatarColor(id);
    p = buildRemoteAvatar(id, color);
    p.setName(val.nick || ('玩家・' + id.slice(0, 4)));
    scene.add(p.group);
    multiPlayers.set(id, p);
  }
  p.group.position.set(val.x || 0.25, val.y || 0.7, val.z || 0);
  if (val.yaw != null) p.group.rotation.y = val.yaw;
  p.updatedAt = val.updatedAt || Date.now();
  renderMultiList(); updateMultiPlayerCount();
}
function broadcastCatch(word) {
  if (!multi || !multiEnabled || !multi.catchRef) return;
  set(multi.catchRef.push(), { uid: multiOwnId, nick: multiNick, word, t: Date.now() }).catch(() => {});
}

// ---------- 場景 ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9be2ff);
scene.fog = new THREE.FogExp2(0x9be2ff, 0.007); // 極淡霧，讓海天連接像海洋積木一樣乾淨
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 300);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
scene.add(new THREE.AmbientLight(0xffffff, 0.75));
const sun = new THREE.DirectionalLight(0xfff2d8, 1.5);
sun.position.set(10, 16, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -16; sun.shadow.camera.right = 16; sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -16;
scene.add(sun);

// ---------- 無限天空：漸層天穹＋太陽＋漂移雲朵 ----------
{
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x1565c0) },
      midColor: { value: new THREE.Color(0x7cc8f0) },
      bottomColor: { value: new THREE.Color(0x9be2ff) }, // 與海洋積木地平線同色 → 海天交界無接縫
      sunDir: { value: new THREE.Vector3(10, 16, 7).normalize() },
      sunColor: { value: new THREE.Color(0xfff2cc) },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 topColor; uniform vec3 midColor; uniform vec3 bottomColor; uniform vec3 sunDir; uniform vec3 sunColor;
      void main(){
        float h = vDir.y;
        // 與海洋積木相同的天空漸層：地平線→天頂快速過渡，只在交界處留薄薄一層水氣
        vec3 col = mix(bottomColor, topColor, pow(clamp(h, 0.0, 1.0), 0.4));
        float haze = pow(1.0 - clamp(abs(h), 0.0, 1.0), 6.0);
        col = mix(col, bottomColor, haze * 0.65);
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        col += sunColor * (pow(s, 350.0) * 1.1 + pow(s, 8.0) * 0.16);  // 太陽圓盤＋暈光
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(260, 32, 16), skyMat);
  scene.add(sky);
}
const cloudGroup = new THREE.Group();
scene.add(cloudGroup);
{
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  const blob = (x, y, r) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };
  blob(70, 76, 40); blob(110, 60, 52); blob(155, 72, 42); blob(190, 82, 28); blob(120, 90, 44);
  const cloudTex = new THREE.CanvasTexture(c);
  for (let i = 0; i < 7; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.5 + Math.random() * 0.3, depthWrite: false, fog: false }));
    const ang = Math.random() * Math.PI * 2, rad = 120 + Math.random() * 100;
    sp.position.set(Math.cos(ang) * rad, 30 + Math.random() * 45, Math.sin(ang) * rad);
    const s = 26 + Math.random() * 30;
    sp.scale.set(s, s * 0.45, 1);
    cloudGroup.add(sp);
  }
}

// 音效（小鈴鐺/撥水用 WebAudio 合成）
let audioCtx = null;
function beep(freq, dur = 0.12, type = 'sine', vol = 0.12, slideTo = null, delay = 0) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime + delay;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  } catch (e) {}
}
const sfxGood = () => { beep(660, 0.14, 'triangle', 0.16); beep(880, 0.22, 'sine', 0.14, null, 0.09); };
const sfxSplash = () => { beep(300, 0.16, 'sine', 0.12, 120); beep(520, 0.1, 'triangle', 0.07, 240, 0.05); };

// ---------- 海面與小船 ----------
const waterGeo = new THREE.PlaneGeometry(90, 90, 48, 48);
waterGeo.rotateX(-Math.PI / 2);
const waterBase = waterGeo.attributes.position.array.slice();
const water = new THREE.Mesh(waterGeo, new THREE.MeshStandardMaterial({ color: 0x9fdcf4, transparent: true, opacity: 0.3, roughness: 0.35, metalness: 0.08, depthWrite: false }));
water.receiveShadow = true;
scene.add(water);
// 無限海面：遠景大平面延伸到地平線（位置遠低於近景波浪浪谷，絕對不蓋住在水面游動的魚），與霧色融合成無邊海景
const farSea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: 0x0277bd, roughness: 0.35, metalness: 0.08 }));
farSea.rotation.x = -Math.PI / 2;
farSea.position.y = -0.75; // 拉更低，絕對不蓋住在水面游動的魚
scene.add(farSea);
function waveY(x, z, t) { return Math.sin(x * 0.35 + t * 1.4) * 0.09 + Math.cos(z * 0.3 + t * 1.1) * 0.09; }

const boat = new THREE.Group();
scene.add(boat);
// 船隻外觀（船身/甲板/帆/旗/配件配色），釣手、水族箱、釣竿是船體的子物件不隨外觀改變
const BOATS = {
  classic: { name: '🛶 經典木船', desc: '溫暖的原木色小船，白色三角帆', hull: 0x8a5a33, deck: 0xd9b380, sail: 0xfff6e5, flag: 0xe63946, mast: true },
  speedboat: { name: '🚤 紅色快艇', desc: '亮紅船身＋透明擋風玻璃', hull: 0xe63946, deck: 0xf8f9fa, sail: 0xffffff, flag: 0x4361ee, mast: false, windshield: true },
  sailblue: { name: '⛵ 藍帆小艇', desc: '寶藍船身配天藍色帆', hull: 0x4361ee, deck: 0xd9b380, sail: 0x7dd3fc, flag: 0xffd93d, mast: true },
  pink: { name: '🌸 粉紅小船', desc: '夢幻粉紅船身配桃紅旗', hull: 0xff8fab, deck: 0xffe5ec, sail: 0xffc2d4, flag: 0xff5da2, mast: true },
  workboat: { name: '🎣 釣魚工作船', desc: '青色船身＋遮陽棚，專業釣魚船', hull: 0x2a9d8f, deck: 0xe8f5f3, sail: 0xffffff, flag: 0xfb8500, mast: false, canopy: true },
};
let currentBoat = 'classic';
const boatDecor = new THREE.Group();
boat.add(boatDecor);
// 雕塑船體：由方塊頂點修整出尖船頭、船尾微收、V 型船底與舷邊外張（取代原本方塊＋三角錐）
function sculptHullGeometry() {
  const len = 3.9, hgt = 0.72, wid = 1.85;
  const g = new THREE.BoxGeometry(len, hgt, wid, 16, 3, 8);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const tx = x / len + 0.5; // 0=船尾 1=船頭
    let zs = 1;
    if (tx > 0.72) { const k = (tx - 0.72) / 0.28; zs *= 1 - 0.88 * Math.pow(k, 1.6); }
    if (tx < 0.1) { const k = (0.1 - tx) / 0.1; zs *= 1 - 0.3 * k; }
    if (y > 0) zs *= 1.07; // 舷邊外張
    z *= zs;
    if (y < 0) {
      const side = Math.abs(z) / (wid / 2);
      y += side * side * 0.3; // V 型船底：兩側上提
      if (tx > 0.8) y += (tx - 0.8) * 1.1; // 船頭底部上揚
    }
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}
function buildBoatDecor(id) {
  const st = BOATS[id] || BOATS.classic;
  while (boatDecor.children.length) {
    const c = boatDecor.children[0];
    boatDecor.remove(c);
    c.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }
  const glossy = !st.mast; // 快艇/工作船用亮面船身，帆船用霧面木質
  const hullMat = new THREE.MeshStandardMaterial({ color: st.hull, roughness: glossy ? 0.38 : 0.72, metalness: glossy ? 0.1 : 0 });
  const darkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(st.hull).multiplyScalar(0.66), roughness: 0.8 });
  const hull = new THREE.Mesh(sculptHullGeometry(), hullMat);
  hull.position.y = 0.3; hull.castShadow = true; boatDecor.add(hull);
  // 舷側條紋（只放在中段直線區）
  for (const s of [-1, 1]) for (const yy of [0.44, 0.14]) {
    const strake = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.07, 0.05), darkMat);
    strake.position.set(-0.25, yy, s * 0.96); boatDecor.add(strake);
  }
  // 甲板拼板（5 條交錯色調）
  const deckBase = new THREE.Color(st.deck);
  for (let i = 0; i < 5; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.06, 0.29), new THREE.MeshStandardMaterial({ color: deckBase.clone().multiplyScalar(i % 2 ? 0.92 : 1.02), roughness: 0.85 }));
    plank.position.set(-0.1, 0.68, -0.6 + i * 0.3);
    boatDecor.add(plank);
  }
  // 舷邊壓條（兩側＋船尾）
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.08, 0.1), darkMat);
    rail.position.set(-0.1, 0.72, s * 0.88); boatDecor.add(rail);
  }
  const sternRail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 1.4), darkMat);
  sternRail.position.set(-1.78, 0.72, 0); boatDecor.add(sternRail);
  if (st.mast) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 2.6, 8), hullMat);
    mast.position.set(-1.05, 1.95, 0); mast.castShadow = true; boatDecor.add(mast);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.7, 6), hullMat);
    boom.position.set(-0.25, 1.15, 0); boom.rotation.z = Math.PI / 2 - 0.22; boatDecor.add(boom);
    const sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0); sailShape.lineTo(1.55, 0.3); sailShape.lineTo(0.08, 1.85); sailShape.lineTo(0, 0);
    const sail = new THREE.Mesh(new THREE.ShapeGeometry(sailShape), new THREE.MeshStandardMaterial({ color: st.sail, side: THREE.DoubleSide, roughness: 0.9 }));
    sail.position.set(-1.0, 1.05, 0); sail.castShadow = true; boatDecor.add(sail);
    const rigPts = [
      new THREE.Vector3(-1.05, 3.2, 0), new THREE.Vector3(1.85, 0.8, 0),
      new THREE.Vector3(-1.05, 3.2, 0), new THREE.Vector3(-1.8, 0.8, 0.55),
      new THREE.Vector3(-1.05, 3.2, 0), new THREE.Vector3(-1.8, 0.8, -0.55),
    ];
    const rig = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rigPts), new THREE.LineBasicMaterial({ color: 0x5b4a36, transparent: true, opacity: 0.85 }));
    boatDecor.add(rig);
    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 3), new THREE.MeshStandardMaterial({ color: st.flag, flatShading: true }));
    flag.position.set(-0.78, 3.18, 0); flag.rotation.z = -Math.PI / 2; boatDecor.add(flag);
  } else {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.0, 6), hullMat);
    pole.position.set(-1.62, 1.05, 0); boatDecor.add(pole);
    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 3), new THREE.MeshStandardMaterial({ color: st.flag, flatShading: true }));
    flag.position.set(-1.35, 1.42, 0); flag.rotation.z = -Math.PI / 2; boatDecor.add(flag);
  }
  if (st.windshield) {
    const ws = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.55, 1.3), new THREE.MeshBasicMaterial({ color: 0x9be8ff, transparent: true, opacity: 0.4 }));
    ws.position.set(1.15, 0.95, 0); ws.rotation.z = -0.35; boatDecor.add(ws);
    for (const s of [-1, 1]) { // 座椅＋椅背
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.52), darkMat);
      seat.position.set(0.15, 0.82, s * 0.38); boatDecor.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.52), darkMat);
      back.position.set(-0.12, 1.05, s * 0.38); back.rotation.z = 0.18; boatDecor.add(back);
    }
    const motor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.52, 0.3), new THREE.MeshStandardMaterial({ color: 0x22242c, roughness: 0.5, metalness: 0.3 }));
    motor.position.set(-2.02, 0.55, 0); motor.castShadow = true; boatDecor.add(motor);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.08), motor.material);
    shaft.position.set(-2.08, 0.05, 0); boatDecor.add(shaft);
  }
  if (st.canopy) {
    const roofMat = new THREE.MeshStandardMaterial({ color: st.deck, roughness: 0.85 });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 1.55), roofMat);
    roof.position.set(-0.85, 2.05, 0); roof.castShadow = true; boatDecor.add(roof);
    for (const [px, pz] of [[-1.7, -0.65], [-1.7, 0.65], [0.0, -0.65], [0.0, 0.65]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.35, 6), hullMat);
      pole.position.set(px, 1.35, pz); boatDecor.add(pole);
    }
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.72, 1.25), new THREE.MeshStandardMaterial({ color: st.deck, roughness: 0.8 }));
    cabin.position.set(-1.2, 1.05, 0); cabin.castShadow = true; boatDecor.add(cabin);
    const winMat = new THREE.MeshStandardMaterial({ color: 0x16324a, roughness: 0.2, metalness: 0.4 });
    for (const s of [-1, 1]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.34, 0.04), winMat);
      win.position.set(-1.2, 1.18, s * 0.64); boatDecor.add(win);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.09, 10, 20), new THREE.MeshStandardMaterial({ color: 0xff7b00, roughness: 0.6 }));
    ring.position.set(-0.62, 1.15, 0.66); boatDecor.add(ring);
    for (const [cx2, cz2] of [[1.15, -0.35], [1.15, 0.35]]) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.55), darkMat);
      crate.position.set(cx2, 0.92, cz2); crate.castShadow = true; boatDecor.add(crate);
    }
  }
}
function selectBoat(id) {
  if (!BOATS[id]) id = 'classic';
  currentBoat = id;
  buildBoatDecor(id);
  const sel = document.getElementById('boat-select');
  if (sel) sel.value = id;
  try { localStorage.setItem('wordFishingBoat', id); } catch (e) {}
}
document.getElementById('boat-select')?.addEventListener('change', e => selectBoat(e.target.value));
{
  let savedBoat = 'classic';
  try { const s = localStorage.getItem('wordFishingBoat'); if (s && BOATS[s]) savedBoat = s; } catch (e) {}
  selectBoat(savedBoat);
}
// 站在船上的釣手（可選擇人物：探險家／糖豆人／characters/ GLB 人物，與跑酷賽、神殿迷宮同一人物池）
// fisherRig 每幀轉向浮標方向（人物＋釣竿一起朝向）
const fisherRig = new THREE.Group();
fisherRig.position.set(0.25, 0.7, 0);
boat.add(fisherRig);
const fisher = new THREE.Group();
fisherRig.add(fisher);
fisher.add(makeExplorerCharacter());
const FISHING_CHARACTERS = {
  a: 'a.glb', b: 'b.glb', c: 'c.glb', d: 'd.glb',
  santa: 'lazarosv-santa-3183.glb',
  snowman: 'u_tt01jp30jo-snowman-4528.glb',
  snowman2: 'pixellabs-snowman-3549.glb',
  snowman3: 'pixellabs-snowman-3075.glb',
  penguin: 'pixellabs-cute-penguin-5764.glb',
  gingerbread: 'eiacreations-gingerbread-man-6985.glb',
  bear: 'tiny_planet_friends_3d-bear-3100.glb',
  bear2: 'wings_of_freedom-bear-3111.glb',
  boy: 'tiny_planet_friends_3d-boy-3198.glb',
};
const fisherLoader = new GLTFLoader();
fisherLoader.setMeshoptDecoder(MeshoptDecoder);
let fisherToken = 0;
function setFisherCharacter(id) {
  const token = ++fisherToken;
  while (fisher.children.length) fisher.remove(fisher.children[0]);
  try { localStorage.setItem('wordFishingCharacter', id); } catch (e) {}
  if (id === 'explorer') { placeRodGrip(0.38, 0.8, 0.22); fisher.add(makeExplorerCharacter()); return; }
  if (id === 'bean') {
    placeRodGrip(0.55, 1.0, 0.28); // 糖豆人右手臂位置
    const m = makeBeanCharacter('#ff5da2', '01');
    normalizeCharacterModel(m);
    fisher.add(m);
    return;
  }
  const file = FISHING_CHARACTERS[id];
  if (!file) { placeRodGrip(0.38, 0.8, 0.22); fisher.add(makeExplorerCharacter()); return; }
  placeRodGrip(0.5, 1.0, 0.28); // GLB 人物手臂約略位置（正規化後高度 1.8）
  fisherLoader.load('characters/' + file, gltf => {
    if (token !== fisherToken) return; // 已切換到別的角色，忽略過期回呼
    const model = gltf.scene;
    normalizeCharacterModel(model);
    model.traverse(o => { if (o.isMesh) o.castShadow = true; });
    fisher.add(model);
  }, undefined, () => { if (token === fisherToken) fisher.add(makeExplorerCharacter()); }); // 載入失敗退回探險家
}
const charSelectEl = document.getElementById('char-select');
if (charSelectEl) {
  charSelectEl.addEventListener('change', () => setFisherCharacter(charSelectEl.value));
  try {
    const saved = localStorage.getItem('wordFishingCharacter');
    if (saved && saved !== 'explorer' && (saved === 'bean' || FISHING_CHARACTERS[saved])) {
      charSelectEl.value = saved;
      setFisherCharacter(saved);
    }
  } catch (e) {}
}
// 釣竿＋釣線＋浮標
const rodGroup = new THREE.Group(); // 竿柄基部 = 手掌握把點（隨角色切換在 setFisherCharacter 更新）
rodGroup.position.set(0.38, 0.8, 0.22);
rodGroup.rotation.set(0.95, 0, -0.2); // 竿身朝 rig 前方（+Z）微向外，rig 轉向浮標時釣竿跟著指過去
fisherRig.add(rodGroup);
function placeRodGrip(x, y, z) { rodGroup.position.set(x, y, z); }
// 有弧度的釣竿：彎向竿尖（+Z）且下粗上細
const rodCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0, 1.1, 0.02),
  new THREE.Vector3(0, 2.1, 0.14),
  new THREE.Vector3(0, 2.8, 0.42),
  new THREE.Vector3(0, 3.05, 0.62),
]);
function subCurve(curve, t0, t1, n = 12) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(curve.getPoint(t0 + (t1 - t0) * i / n));
  return new THREE.CatmullRomCurve3(pts);
}
const rodMat = new THREE.MeshStandardMaterial({ color: 0x6d4c41, roughness: 0.7 });
{
  const lower = new THREE.Mesh(new THREE.TubeGeometry(subCurve(rodCurve, 0, 0.52), 16, 0.032, 6, false), rodMat);
  const upper = new THREE.Mesh(new THREE.TubeGeometry(subCurve(rodCurve, 0.5, 1), 20, 0.015, 6, false), rodMat);
  rodGroup.add(lower, upper);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0xd9b380, roughness: 0.9 }));
  grip.position.y = 0.22; rodGroup.add(grip);
  const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 10), new THREE.MeshStandardMaterial({ color: 0x37474f, metalness: 0.5, roughness: 0.4 }));
  reel.position.set(0, 0.4, 0.1); reel.rotation.x = Math.PI / 2; rodGroup.add(reel);
}
const rodTip = new THREE.Object3D();
rodTip.position.copy(rodCurve.getPoint(1));
rodGroup.add(rodTip);
const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
const fishLine = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }));
scene.add(fishLine);

const bobber = new THREE.Group();
{
  const bottom = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.4 }));
  bottom.scale.y = 0.75; bobber.add(bottom);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
  top.position.y = 0.13; top.scale.y = 0.7; bobber.add(top);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3, 6), new THREE.MeshStandardMaterial({ color: 0xffd166 }));
  ant.position.y = 0.3; bobber.add(ant);
}
scene.add(bobber);
const bobberTarget = new THREE.Vector3(4.5, 0, 3.5);

// 水族箱（船邊透明箱，釣起的魚會在裡面游；木框底座＋礫石＋水草珊瑚＋氣泡）
const tankGroup = new THREE.Group();
tankGroup.position.set(-0.7, 0.55, 1.9);
boat.add(tankGroup);
const tankPlants = [], tankBubbles = [];
{
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.7 });
  const glass = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.15, 1.15), new THREE.MeshBasicMaterial({ color: 0x9be8ff, transparent: true, opacity: 0.14, depthWrite: false }));
  tankGroup.add(glass);
  // 底座與支腳（伸入水中固定在船邊）
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.16, 1.32), frameMat);
  base.position.y = -0.62; base.castShadow = true; tankGroup.add(base);
  for (const [lx, lz] of [[-1.25, -0.5], [-1.25, 0.5], [1.25, -0.5], [1.25, 0.5]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.55, 0.12), frameMat);
    leg.position.set(lx, -0.95, lz); tankGroup.add(leg);
  }
  // 頂框與角柱
  for (const s of [-1, 1]) {
    const rimLong = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.09, 0.12), frameMat);
    rimLong.position.set(0, 0.58, s * 0.6); tankGroup.add(rimLong);
    const rimShort = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 1.28), frameMat);
    rimShort.position.set(s * 1.38, 0.58, 0); tankGroup.add(rimShort);
  }
  for (const [px, pz] of [[-1.35, -0.58], [-1.35, 0.58], [1.35, -0.58], [1.35, 0.58]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.15, 0.09), frameMat);
    post.position.set(px, 0, pz); tankGroup.add(post);
  }
  // 沙底與礫石
  const sand = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.14, 1.07), new THREE.MeshStandardMaterial({ color: 0xe9d8a6, roughness: 1 }));
  sand.position.y = -0.47; tankGroup.add(sand);
  const pebbleMats = [0x9b8b7a, 0xb8a88f, 0x7d7466, 0xcbbfa5].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
  const pebbleGeo = new THREE.SphereGeometry(0.06, 8, 6);
  for (let i = 0; i < 30; i++) {
    const peb = new THREE.Mesh(pebbleGeo, pebbleMats[i % pebbleMats.length]);
    peb.position.set(-1.2 + Math.random() * 2.4, -0.4, -0.45 + Math.random() * 0.9);
    peb.scale.set(1 + Math.random(), 0.55, 1 + Math.random() * 0.6);
    tankGroup.add(peb);
  }
  // 水草（3 簇，頂端會輕擺）
  const weedMat = new THREE.MeshStandardMaterial({ color: 0x2fbf71, roughness: 0.8 });
  for (const gx of [-0.95, 0.05, 0.9]) {
    const cluster = new THREE.Group();
    cluster.position.set(gx, -0.42, Math.random() * 0.4 - 0.2);
    for (let k = 0; k < 3; k++) {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.55 + Math.random() * 0.35, 6), weedMat);
      blade.position.set((k - 1) * 0.09, 0.3, (k % 2 ? 0.07 : -0.07));
      blade.rotation.z = (k - 1) * 0.22;
      cluster.add(blade);
    }
    cluster.userData.ph = Math.random() * 6;
    tankGroup.add(cluster);
    tankPlants.push(cluster);
  }
  // 珊瑚與海星
  const coralMat = new THREE.MeshStandardMaterial({ color: 0xff8fab, roughness: 0.7 });
  for (let k = 0; k < 4; k++) {
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.055, 0.42, 6), coralMat);
    branch.position.set(0.95 + (k - 1.5) * 0.09, -0.22, 0.28 + (k % 2) * 0.1);
    branch.rotation.z = (k - 1.5) * 0.35;
    tankGroup.add(branch);
  }
  const star = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.09, 5), new THREE.MeshStandardMaterial({ color: 0xff9f45, roughness: 0.8 }));
  star.position.set(-0.55, -0.38, 0.35); star.rotation.y = 0.6; tankGroup.add(star);
  // 上升氣泡
  const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 });
  for (let i = 0; i < 7; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.03 + Math.random() * 0.03, 8, 6), bubbleMat);
    b.position.set(-1.1 + Math.random() * 2.2, -0.45 + Math.random() * 0.9, -0.4 + Math.random() * 0.8);
    b.userData.sp = 0.25 + Math.random() * 0.35;
    tankGroup.add(b);
    tankBubbles.push(b);
  }
}
const tankFishes = []; // {mesh, tail, angle, speed, r, yOff, phase}
function addTankFish(colorHex) {
  const f = makeFishMesh(colorHex, '', true);
  f.group.scale.setScalar(0.38);
  tankGroup.add(f.group);
  tankFishes.push({ ...f, angle: Math.random() * 6.28, speed: 0.5 + Math.random() * 0.5, r: 0.75 + Math.random() * 0.35, phase: Math.random() * 6 });
  while (tankFishes.length > 12) {
    const old = tankFishes.shift();
    tankGroup.remove(old.group);
    // 釋放被淘汰迷你魚的 GPU 資源（幾何與材質皆為該魚專屬）
    old.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }
}

// ---------- 魚 ----------
const FISH_COLORS = [0xff8fab, 0xffd166, 0x06d6a0, 0x4cc9f0, 0x9b5de5, 0xff7b00];
function makeFishMesh(colorHex, labelText = '', mini = false) {
  const group = new THREE.Group();
  const bodyG = new THREE.Group(); group.add(bodyG);
  const col = new THREE.MeshStandardMaterial({ color: colorHex, emissive: colorHex, emissiveIntensity: 0.32, roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 12), col);
  body.scale.set(1.55, 0.72, 0.5); body.castShadow = true; bodyG.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: colorHex, emissiveIntensity: 0.12, roughness: 0.6 }));
  belly.scale.set(1.3, 0.5, 0.42); belly.position.set(0.12, -0.1, 0); bodyG.add(belly);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.72, 4), col);
  tail.position.set(-0.92, 0, 0); tail.rotation.z = Math.PI / 2; tail.scale.set(1, 1, 0.28); bodyG.add(tail);
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.4, 4), col);
  fin.position.set(-0.05, 0.38, 0); fin.scale.set(1, 1, 0.3); bodyG.add(fin);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x181828 });
  [-1, 1].forEach(side => {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), eyeMat);
    e.position.set(0.58, 0.08, side * 0.2); bodyG.add(e);
  });
  let labelCanvas = null, labelCtx = null, labelTex = null, labelSprite = null;
  if (!mini) {
    labelCanvas = document.createElement('canvas'); labelCanvas.width = 256; labelCanvas.height = 96;
    labelCtx = labelCanvas.getContext('2d');
    labelTex = new THREE.CanvasTexture(labelCanvas);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    labelSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false }));
    labelSprite.scale.set(2.3, 0.86, 1);
    labelSprite.position.y = 0.95;
    group.add(labelSprite);
  }
  return { group, bodyG, tail, labelCanvas, labelCtx, labelTex, labelSprite };
}
function drawFishLabel(f, word) {
  if (!f.labelCtx) return;
  const x = f.labelCtx;
  x.clearRect(0, 0, 256, 96);
  const size = word.length > 8 ? 40 : 54;
  x.font = `900 ${size}px Arial`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 10; x.strokeStyle = 'rgba(4,32,54,0.9)';
  x.strokeText(word, 128, 50);
  x.fillStyle = '#ffffff';
  x.fillText(word, 128, 50);
  f.labelTex.needsUpdate = true;
}

const fishes = [];
for (let i = 0; i < 6; i++) {
  const f = makeFishMesh(FISH_COLORS[i]);
  scene.add(f.group);
  fishes.push({ ...f, word: '', entry: null, wander: new THREE.Vector3(), speed: 1.2, biteT: 0, fleeUntil: 0, phase: Math.random() * 6.28, caught: false });
}

// ---------- 圖鑑存檔 ----------
const COLL_KEY = 'wordFishingCollectionV1';
function loadCollection() { try { return JSON.parse(localStorage.getItem(COLL_KEY) || '{}'); } catch (e) { return {}; } }
let collection = loadCollection();
function saveCollection() { try { localStorage.setItem(COLL_KEY, JSON.stringify(collection)); } catch (e) {} }

// ---------- 題庫與目標 ----------
const FALLBACK_WORDS = [
  { word: 'apple', zh: '蘋果', chinese: '蘋果', phonetic: '/ˈæp.əl/', pos: 'n.', sentence: 'I eat an apple.', week: 1, gradeName: '備案' },
  { word: 'school', zh: '學校', chinese: '學校', phonetic: '/skuːl/', pos: 'n.', sentence: 'We go to school.', week: 1, gradeName: '備案' },
  { word: 'water', zh: '水', chinese: '水', phonetic: '/ˈwɔː.t̬ɚ/', pos: 'n.', sentence: 'I drink water.', week: 1, gradeName: '備案' },
  { word: 'fish', zh: '魚', chinese: '魚', phonetic: '/fɪʃ/', pos: 'n.', sentence: 'The fish swim fast.', week: 1, gradeName: '備案' },
  { word: 'friend', zh: '朋友', chinese: '朋友', phonetic: '/frend/', pos: 'n.', sentence: 'My friend helps me.', week: 1, gradeName: '備案' },
  { word: 'summer', zh: '夏天', chinese: '夏天', phonetic: '/ˈsʌm.ɚ/', pos: 'n.', sentence: 'Summer is hot.', week: 1, gradeName: '備案' },
  { word: 'tiger', zh: '老虎', chinese: '老虎', phonetic: '/ˈtaɪ.ɡɚ/', pos: 'n.', sentence: 'The tiger is big.', week: 1, gradeName: '備案' },
  { word: 'happy', zh: '開心的', chinese: '開心的', phonetic: '/ˈhæp.i/', pos: 'adj.', sentence: 'I am happy.', week: 1, gradeName: '備案' },
];
let wordBank = {};
let quizGrade = 3, quizWeek = 'all';
let pool = [];
let target = null;
let soundOn = true;
let caughtCount = 0, streak = 0, score = 0;
let lastTargetWord = '';
let jumping = null; // {fish, t, from, to}
const rings = []; // 撥水漣漪

const gradeSel = $('grade-select'), weekSel = $('week-select');
function rebuildPool() {
  let list = wordBank[quizGrade] || [];
  if (quizWeek !== 'all') {
    const filtered = list.filter(w => String(w.week) === String(quizWeek));
    if (filtered.length) list = filtered;
  }
  if (!list.length) list = Object.values(wordBank).flat();
  if (!list.length) list = FALLBACK_WORDS;
  const seen = new Set();
  pool = list.filter(w => { const k = w.word.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  updateProgress();
}
function populateWeeks() {
  const prev = weekSel.value;
  const list = wordBank[quizGrade] || [];
  const weeks = [...new Set(list.map(w => w.week).filter(w => w !== undefined && w !== null && w !== ''))].sort((a, b) => Number(a) - Number(b));
  weekSel.innerHTML = '<option value="all">全部週次</option>' + weeks.map(w => `<option value="${w}">第${w}週</option>`).join('');
  weekSel.value = [...weekSel.options].some(o => o.value === prev) ? prev : 'all';
  quizWeek = weekSel.value;
}
gradeSel.addEventListener('change', () => { quizGrade = parseInt(gradeSel.value, 10) || 3; populateWeeks(); rebuildPool(); nextRound(true); });
weekSel.addEventListener('change', () => { quizWeek = weekSel.value; rebuildPool(); nextRound(true); });
loadDocumentBank({ lettersOnly: true }).then(bank => { wordBank = bank; populateWeeks(); rebuildPool(); nextRound(true); }).catch(() => { wordBank = {}; rebuildPool(); nextRound(true); });

function speakTarget() {
  if (soundOn && target) speakEnglish(target.word, { rate: 0.82, interrupt: true });
}
function updateProgress() {
  const owned = pool.filter(w => collection[w.word.toLowerCase()]).length;
  $('ui-coll-count').textContent = owned;
  $('ui-coll-total').textContent = pool.length ? `/ ${pool.length}` : '';
  $('progress-fill').style.width = pool.length ? `${Math.round(owned / pool.length * 100)}%` : '0%';
}
function updateStats() {
  $('ui-caught').textContent = caughtCount;
  $('ui-streak').textContent = streak;
  $('ui-score').textContent = score;
  updateProgress();
}
let toastTimer = null;
function toast(msg, ms = 2400) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
function randomDiscPos(rMin, rMax) {
  const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
  return new THREE.Vector3(Math.cos(a) * r, -0.85, Math.sin(a) * r);
}
function nextRound(announceIt = false) {
  if (!pool.length) rebuildPool();
  let opts = pool.filter(w => w.word.toLowerCase() !== lastTargetWord);
  if (!opts.length) opts = pool;
  target = opts[Math.floor(Math.random() * opts.length)];
  lastTargetWord = target.word.toLowerCase();
  // 候選：目標 + 5 個不重複單字
  const others = pool.filter(w => w.word.toLowerCase() !== target.word.toLowerCase());
  for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
  const choices = [target, ...others.slice(0, 5)];
  for (let i = choices.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [choices[i], choices[j]] = [choices[j], choices[i]]; }
  fishes.forEach((f, i) => {
    const entry = choices[i % choices.length];
    f.entry = entry;
    f.word = entry.word;
    f.caught = false;
    f.biteT = 0;
    f.fleeUntil = 0;
    f.group.visible = true;
    f.group.position.copy(randomDiscPos(5, 12));
    f.wander.copy(randomDiscPos(4, 12));
    drawFishLabel(f, entry.word);
  });
  $('target-zh').textContent = `「${target.zh || target.chinese}」`;
  $('target-meta').textContent = `${target.gradeName || ''}${target.week ? ` · 第${target.week}週` : ''}`;
  updateStats();
  if (announceIt) speakTarget();
}
function spawnRing(x, z, colorHex) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 8, 24), new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.06, z);
  scene.add(m);
  rings.push({ mesh: m, t: 0 });
}
function resolveBite(f) {
  f.biteT = 0;
  const bx = bobber.position.x, bz = bobber.position.z;
  spawnRing(bx, bz, 0xbdefff);
  if (f.word.toLowerCase() === target.word.toLowerCase()) {
    streak++;
    score += 100 + (streak - 1) * 20;
    caughtCount++;
    const key = f.word.toLowerCase();
    const prev = collection[key];
    collection[key] = { zh: f.entry.zh || f.entry.chinese, count: (prev?.count || 0) + 1, ts: Date.now() };
    saveCollection();
    renderCollection();
    sfxGood();
    speakEnglish(f.word, { rate: 0.85, interrupt: true });
    toast(`🎉 釣到了 ${f.word}！${streak >= 3 ? `🔥 連續答對 ${streak} 次！` : ''}`);
    const tankPos = new THREE.Vector3();
    tankGroup.getWorldPosition(tankPos);
    jumping = { fish: f, t: 0, from: f.group.position.clone(), to: tankPos, colorHex: parseInt(f.group.children[0].children[0].material.color.getHex()) };
    f.caught = true;
    updateStats();
  } else {
    streak = 0;
    f.fleeUntil = performance.now() + 1400;
    sfxSplash();
    toast(`💧 那是 ${f.word}（${f.entry.zh || f.entry.chinese}），仔細聽再來！`);
    updateStats();
    setTimeout(() => speakTarget(), 500);
  }
}

// ---------- 圖鑑面板 ----------
function renderCollection() {
  const grid = $('coll-grid');
  const entries = Object.entries(collection).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
  grid.innerHTML = '';
  if (!entries.length) {
    grid.innerHTML = '<div style="color:#a9cbe8;font-size:12.5px;">還沒有釣到魚，快去聽聲音釣第一隻吧！</div>';
    return;
  }
  for (const [word, info] of entries) {
    const chip = document.createElement('button');
    chip.className = 'coll-chip';
    chip.innerHTML = `🔊 ${word} <span class="zh">${info.zh || ''}${info.count > 1 ? ` ×${info.count}` : ''}</span>`;
    chip.addEventListener('click', () => { speakEnglish(word, { rate: 0.85, interrupt: true }); toast(`🔊 ${word} — ${info.zh || ''}`); });
    grid.appendChild(chip);
  }
}
$('btn-collection').addEventListener('click', () => { renderCollection(); $('collection-panel').classList.toggle('show'); });
$('btn-coll-close').addEventListener('click', () => $('collection-panel').classList.remove('show'));
// 面板收合：左面板收起後只剩單字目標卡；說明面板收起後只剩 ❓ 小按鈕
$('btn-collapse-left').addEventListener('click', () => {
  const p = $('left-panel');
  p.classList.toggle('collapsed');
  $('btn-collapse-left').textContent = p.classList.contains('collapsed') ? '+' : '－';
});
$('btn-collapse-hint').addEventListener('click', () => { $('hint-panel').style.display = 'none'; $('btn-show-hint').style.display = 'block'; });
$('btn-show-hint').addEventListener('click', () => { $('hint-panel').style.display = ''; $('btn-show-hint').style.display = 'none'; });
$('btn-coll-clear').addEventListener('click', () => {
  collection = {};
  saveCollection();
  renderCollection();
  updateStats();
  toast('🧹 圖鑑已清空，重新收集吧！');
});
$('btn-speak').addEventListener('click', () => speakTarget());
$('btn-newtarget').addEventListener('click', () => nextRound(true));
$('btn-sound').addEventListener('click', () => {
  soundOn = !soundOn;
  $('btn-sound').textContent = soundOn ? '朗讀：開' : '朗讀：關';
  if (soundOn) speakTarget();
});

// ---------- 視角與浮標操作 ----------
const orbit = { yaw: 0.7, pitch: 0.58, dist: 13 };
let dragOrbitOnly = false;
const pointers = new Map();
let pinchState = null;
let dragInfo = null;
const raycaster = new THREE.Raycaster();
const waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function pointerToWater(e) {
  const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const out = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(waterPlane, out)) return null;
  const len = Math.hypot(out.x, out.z);
  if (len > 60) { out.x *= 60 / len; out.z *= 60 / len; } // 無限海面：浮標可操作到更遠處
  return out;
}
const canvas = renderer.domElement;
canvas.addEventListener('pointermove', e => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinchState && pointers.size === 2) {
    const pts = [...pointers.values()];
    const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
    orbit.yaw -= (mx - pinchState.mx) * 0.005;
    orbit.pitch += (my - pinchState.my) * 0.005; // 無限 pitch：可仰望天空、俯視海面，360° 環繞
    orbit.dist = clamp(orbit.dist * (pinchState.dist / dist), 7, 26);
    pinchState = { mx, my, dist };
    return;
  }
  if (dragInfo && dragInfo.kind === 'orbit' && e.pointerId === dragInfo.id) {
    orbit.yaw -= (e.clientX - dragInfo.x) * 0.005;
    orbit.pitch += (e.clientY - dragInfo.y) * 0.005; // 無限 pitch
    dragInfo.x = e.clientX; dragInfo.y = e.clientY;
    return;
  }
  // 滑鼠懸停 / 觸控拖曳：移動浮標
  if (e.pointerType === 'mouse' || !dragOrbitOnly) {
    const p = pointerToWater(e);
    if (p) bobberTarget.set(p.x, 0, p.z);
  }
});
canvas.addEventListener('pointerdown', e => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const pts = [...pointers.values()];
    pinchState = { mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2, dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1 };
    dragInfo = null;
    return;
  }
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  // 桌面左鍵拖曳 = 旋轉視角；觸控拖曳 = 移動浮標（除非視角模式）；右鍵永遠旋轉
  const orbitDrag = dragOrbitOnly || e.button === 2 || e.pointerType === 'mouse';
  if (orbitDrag) dragInfo = { kind: 'orbit', id: e.pointerId, x: e.clientX, y: e.clientY };
  else {
    dragInfo = { kind: 'bob', id: e.pointerId };
    const p = pointerToWater(e);
    if (p) bobberTarget.set(p.x, 0, p.z);
  }
});
const endPointer = e => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchState = null;
  if (dragInfo && e.pointerId === dragInfo.id) dragInfo = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  orbit.dist = clamp(orbit.dist * (e.deltaY > 0 ? 1.09 : 0.92), 7, 26);
}, { passive: false });
window.addEventListener('keydown', e => {
  if (e.code === 'ArrowLeft') orbit.yaw += 0.22;
  else if (e.code === 'ArrowRight') orbit.yaw -= 0.22;
  else if (e.code === 'ArrowUp') orbit.pitch += 0.12;   // 無限 pitch
  else if (e.code === 'ArrowDown') orbit.pitch -= 0.12; // 無限 pitch
});
$('btn-dragmode').addEventListener('click', () => {
  dragOrbitOnly = !dragOrbitOnly;
  $('btn-dragmode').textContent = dragOrbitOnly ? '🎥 拖曳：旋轉視角模式' : '🖐️ 拖曳：控制浮標';
});
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- 主迴圈 ----------
const clock = new THREE.Clock();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
bobber.position.set(bobberTarget.x, 0, bobberTarget.z);
// 依既有圖鑑重建水族箱迷你魚
{
  const recent = Object.entries(collection).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0)).slice(0, 12);
  const palette = [0xff8fab, 0xffd166, 0x06d6a0, 0x4cc9f0, 0x9b5de5, 0xff7b00];
  recent.forEach(([, info], i) => { void info; addTankFish(palette[i % palette.length]); });
}
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();
  const t = now / 1000;
  // 雲朵緩慢漂移
  cloudGroup.rotation.y += dt * 0.004;
  // 海面波浪
  const pos = waterGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = waterBase[i * 3], z = waterBase[i * 3 + 2];
    pos.array[i * 3 + 1] = waveY(x, z, t);
  }
  pos.needsUpdate = true;
  waterGeo.computeVertexNormals();
  // 小船浮動
  boat.position.y = waveY(0, 0, t) * 0.55;
  boat.rotation.z = Math.sin(t * 0.9) * 0.04;
  boat.rotation.x = Math.cos(t * 0.7) * 0.03;
  // 浮標：跟隨目標 + 波浪 + 咬勾抖動
  bobber.position.x += (bobberTarget.x - bobber.position.x) * Math.min(1, dt * 7);
  bobber.position.z += (bobberTarget.z - bobber.position.z) * Math.min(1, dt * 7);
  let biteShake = 0;
  for (const f of fishes) if (!f.caught && f.biteT > 0.08) biteShake = Math.max(biteShake, f.biteT);
  bobber.position.y = waveY(bobber.position.x, bobber.position.z, t) + 0.08 + (biteShake ? Math.sin(now * 0.09) * 0.05 * biteShake * 4 : 0);
  // 人物＋釣竿朝向浮標（平滑轉向，取最短弧）
  {
    const targetYaw = Math.atan2(bobber.position.x - 0.25, bobber.position.z);
    let d = targetYaw - fisherRig.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    fisherRig.rotation.y += d * Math.min(1, dt * 6);
  }
  // 釣線
  rodTip.getWorldPosition(_v1);
  _v2.copy(bobber.position); _v2.y += 0.32;
  const lp = fishLine.geometry.attributes.position;
  lp.setXYZ(0, _v1.x, _v1.y, _v1.z);
  lp.setXYZ(1, _v2.x, _v2.y, _v2.z);
  lp.needsUpdate = true;
  // 魚群游動與吸引
  let biteFish = null;
  for (const f of fishes) {
    if (f.caught) continue;
    const fp = f.group.position;
    const dBob = Math.hypot(fp.x - bobber.position.x, fp.z - bobber.position.z);
    const attracted = dBob < 4.2 && !jumping;
    let tx, tz, spd;
    if (now < f.fleeUntil) {
      // 受驚逃逸：遠離浮標方向加速
      const dx = fp.x - bobber.position.x, dz = fp.z - bobber.position.z;
      const dd = Math.hypot(dx, dz) || 1;
      tx = fp.x + dx / dd * 3; tz = fp.z + dz / dd * 3;
      spd = 5.2;
    } else if (attracted) {
      tx = bobber.position.x; tz = bobber.position.z;
      spd = (f.word.toLowerCase() === (target?.word || '').toLowerCase()) ? 2.9 : 1.9;
    } else {
      if (Math.hypot(f.wander.x - fp.x, f.wander.z - fp.z) < 0.7) f.wander.copy(randomDiscPos(4, 12.5));
      tx = f.wander.x; tz = f.wander.z;
      spd = 1.25;
    }
    const dx = tx - fp.x, dz = tz - fp.z;
    const dd = Math.hypot(dx, dz);
    if (dd > 0.05) {
      fp.x += dx / dd * spd * dt;
      fp.z += dz / dd * spd * dt;
      f.group.rotation.y = Math.atan2(-dz, dx);
      const r2 = Math.hypot(fp.x, fp.z);
      if (r2 > 14.5) { fp.x *= 14.5 / r2; fp.z *= 14.5 / r2; f.wander.set(-fp.x, -0.85, -fp.z); }
    }
    fp.y = -0.85 + Math.sin(now * 0.002 + f.phase) * 0.16;
    f.tail.rotation.y = Math.sin(now * 0.02 + f.phase) * 0.55;
    // 咬勾累積
    if (dBob < 0.95 && !jumping) {
      f.biteT += dt;
      if (f.biteT > 0.45 && !biteFish) biteFish = f;
    } else f.biteT = 0;
  }
  if (biteFish && !jumping) resolveBite(biteFish);
  // 釣起跳入水族箱動畫
  if (jumping) {
    jumping.t += dt / 0.9;
    const j = jumping;
    const k = clamp(j.t, 0, 1);
    j.fish.group.position.lerpVectors(j.from, j.to, k);
    j.fish.group.position.y = THREE.MathUtils.lerp(j.from.y, j.to.y, k) + Math.sin(k * Math.PI) * 2.2;
    j.fish.group.scale.setScalar(1 - k * 0.55);
    j.fish.group.rotation.y += dt * 7;
    if (j.t >= 1) {
      j.fish.group.visible = false;
      addTankFish(j.colorHex);
      jumping = null;
      setTimeout(() => nextRound(false), 250);
    }
  }
  // 水草搖曳＋氣泡上升
  for (const p of tankPlants) p.rotation.z = Math.sin(now * 0.002 + p.userData.ph) * 0.12;
  for (const b of tankBubbles) {
    b.position.y += b.userData.sp * dt;
    if (b.position.y > 0.5) b.position.y = -0.45;
  }
  // 水族箱迷你魚繞圈
  for (const tf of tankFishes) {
    tf.angle += dt * tf.speed;
    tf.group.position.set(Math.cos(tf.angle) * tf.r, -0.1 + Math.sin(now * 0.003 + tf.phase) * 0.18, Math.sin(tf.angle) * tf.r * 0.38);
    tf.group.rotation.y = Math.atan2(-Math.cos(tf.angle) * tf.r * 0.38, -Math.sin(tf.angle) * tf.r);
    tf.tail.rotation.y = Math.sin(now * 0.025 + tf.phase) * 0.6;
  }
  // 漣漪
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.t += dt / 0.7;
    const s = 0.5 + r.t * 3.2;
    r.mesh.scale.set(s, s, s);
    r.mesh.material.opacity = 0.9 * (1 - r.t);
    r.mesh.position.y = waveY(r.mesh.position.x, r.mesh.position.z, t) + 0.05;
    if (r.t >= 1) { scene.remove(r.mesh); r.mesh.geometry.dispose(); r.mesh.material.dispose(); rings.splice(i, 1); }
  }
  // 相機環繞（以四元數定向避免極點翻轉跳畫面，角度取餘可連續轉；lookAt 隨角度轉動，可俯視海面下方）
  const cp = Math.cos(orbit.pitch), sp = Math.sin(orbit.pitch);
  camera.position.set(
    Math.sin(orbit.yaw) * cp * orbit.dist,
    sp * orbit.dist + 1.2,
    Math.cos(orbit.yaw) * cp * orbit.dist
  );
  camera.lookAt(
    camera.position.x - Math.sin(orbit.yaw) * cp,
    camera.position.y - sp,
    camera.position.z - Math.cos(orbit.yaw) * cp
  );
  renderer.render(scene, camera);
}
nextRound(true);
animate();
