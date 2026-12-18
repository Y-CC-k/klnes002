// death-step.js — 死神階梯（v2 重構）
// 雙塔之間的懸空玻璃橋：每一階左右兩片玻璃各寫一個英文單字，
// 上方卡片顯示中文意思與音標；踩對玻璃發光留下記號，踩錯碎裂墜落。
import * as THREE from 'three';
import { speakEnglish } from '../shared/utils.js';
import { loadDocumentBank, docWordsFor, weeksOf } from '../shared/wordbank.js';
import { FIREBASE_CONFIG } from '../shared/firebase-config.js';
import { foldCards } from '../shared/cardfold.js';

// 說明／資訊卡片：各卡獨立的收合鈕（狀態會記住）
foldCards('#word-card', '#hint-bar', '#multi-panel');

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- 單字庫（中文＋音標；玻璃上顯示英文） ----------
const WORD_BANK = [
  { word: 'apple', zh: '蘋果', pron: '/ˈæp.əl/' },
  { word: 'school', zh: '學校', pron: '/skuːl/' },
  { word: 'water', zh: '水', pron: '/ˈwɔː.tɚ/' },
  { word: 'friend', zh: '朋友', pron: '/frend/' },
  { word: 'summer', zh: '夏天', pron: '/ˈsʌm.ɚ/' },
  { word: 'tiger', zh: '老虎', pron: '/ˈtaɪ.ɡɚ/' },
  { word: 'happy', zh: '開心的', pron: '/ˈhæp.i/' },
  { word: 'book', zh: '書本', pron: '/bʊk/' },
  { word: 'chair', zh: '椅子', pron: '/tʃɛr/' },
  { word: 'dog', zh: '狗', pron: '/dɔːɡ/' },
  { word: 'cat', zh: '貓', pron: '/kæt/' },
  { word: 'mother', zh: '母親', pron: '/ˈmʌð.ɚ/' },
  { word: 'father', zh: '父親', pron: '/ˈfɑː.ðɚ/' },
  { word: 'teacher', zh: '老師', pron: '/ˈtiːtʃ.ɚ/' },
  { word: 'student', zh: '學生', pron: '/ˈstuː.dənt/' },
];

// ---------- 場景 ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1020);
scene.fog = new THREE.Fog(0x0b1020, 24, 52);

const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 220);
camera.position.set(0, 5.6, 15.0);
camera.lookAt(0, 0.6, -1.5);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // 陰影節流：每 4 幀更新一次（見 animate）
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.prepend(renderer.domElement);

// ---------- 光源 ----------
scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x1b1030, 0.95));
const moon = new THREE.DirectionalLight(0xdfe9ff, 1.5);
moon.position.set(6, 14, 7);
moon.castShadow = true;
moon.shadow.mapSize.set(1024, 1024);
moon.shadow.camera.left = -16; moon.shadow.camera.right = 16;
moon.shadow.camera.top = 16; moon.shadow.camera.bottom = -16;
moon.shadow.camera.far = 44;
scene.add(moon);
const abyssLight = new THREE.PointLight(0xff6a3d, 1.2, 34);
abyssLight.position.set(0, -4, 0);
scene.add(abyssLight);

// ---------- 星空與深淵微光 ----------
{
  const n = 240, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = 32 + Math.random() * 46;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = 5 + Math.random() * 32;
    pos[i * 3 + 2] = Math.sin(a) * r - 8;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfe6ff, size: 0.28, transparent: true, opacity: 0.8 })));
}
const abyssGlow = new THREE.Mesh(
  new THREE.CircleGeometry(34, 40),
  new THREE.MeshBasicMaterial({ color: 0xff4d2e, transparent: true, opacity: 0.12, depthWrite: false })
);
abyssGlow.rotation.x = -Math.PI / 2;
abyssGlow.position.y = -7;
scene.add(abyssGlow);

// ---------- 視角（自由環繞／第一人稱／第三人稱；拖曳旋轉、滾輪縮放；以四元數定向避免極點翻轉） ----------
const orbit = { yaw: 0, pitch: 0.36, dist: 16 };
const orbitTarget = new THREE.Vector3(0, 0.4, 0.5);
const wrapPitch = p => ((p % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
const _qYaw = new THREE.Quaternion(), _qTilt = new THREE.Quaternion();
const _X_AXIS = new THREE.Vector3(1, 0, 0), _Y_AXIS = new THREE.Vector3(0, 1, 0);
const _camTmp = new THREE.Vector3(), _camTmp2 = new THREE.Vector3();
let camView = 'free'; // free | first | third
const VIEW_LABELS = { free: '🎥 視角：自由', first: '👁️ 視角：第一人稱', third: '🧍 視角：第三人稱' };
function cycleView() {
  camView = camView === 'free' ? 'first' : camView === 'first' ? 'third' : 'free';
  const b = $('btn-view');
  if (b) b.textContent = VIEW_LABELS[camView];
  if (camView !== 'first' && !falling) player.visible = true;
}
function updateCamera() {
  if (camView === 'first') {
    // 第一人稱：貼近史萊姆眼睛，拖曳可環顧四周
    player.visible = false;
    camera.position.set(player.position.x, player.position.y + 0.5, player.position.z);
    _qYaw.setFromAxisAngle(_Y_AXIS, orbit.yaw);
    _qTilt.setFromAxisAngle(_X_AXIS, -orbit.pitch);
    camera.quaternion.copy(_qYaw).multiply(_qTilt);
    return;
  }
  if (camView === 'third') {
    // 第三人稱：跟在角色後方（+Z），可左右環繞
    _camTmp.set(player.position.x, player.position.y + 1.1, player.position.z);
    _camTmp2.set(
      player.position.x + Math.sin(orbit.yaw) * 5.4,
      player.position.y + 2.7,
      player.position.z + Math.cos(orbit.yaw) * 5.4
    );
    camera.position.lerp(_camTmp2, 0.16);
    camera.lookAt(_camTmp);
    return;
  }
  const cp = Math.cos(orbit.pitch), sp = Math.sin(orbit.pitch);
  camera.position.set(
    orbitTarget.x + Math.sin(orbit.yaw) * cp * orbit.dist,
    orbitTarget.y + sp * orbit.dist,
    orbitTarget.z + Math.cos(orbit.yaw) * cp * orbit.dist
  );
  _qYaw.setFromAxisAngle(_Y_AXIS, orbit.yaw);
  _qTilt.setFromAxisAngle(_X_AXIS, -orbit.pitch);
  camera.quaternion.copy(_qYaw).multiply(_qTilt);
}
$('btn-view').addEventListener('click', cycleView);
updateCamera();

// ---------- 音效 ----------
let audioCtx = null;
function beep(freq, dur = 0.12, type = 'sine', vol = 0.12, slideTo = null, delay = 0) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime + delay;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  } catch (e) {}
}
const sfxStep = () => beep(520, 0.08, 'triangle', 0.1);
const sfxGood = () => { beep(660, 0.12, 'triangle', 0.14); beep(990, 0.18, 'sine', 0.12, null, 0.08); };
const sfxBreak = () => { beep(300, 0.22, 'sawtooth', 0.14, 90); beep(180, 0.3, 'square', 0.1, 60, 0.05); };
const sfxWin = () => [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.24, 'triangle', 0.14, null, i * 0.1));

// ---------- 四支裝飾柱（柱身磚塊、柱頂大理石） ----------
function makeBrickTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#6e3a2e'; // 灰泥縫
  x.fillRect(0, 0, 256, 256);
  const bw = 64, bh = 32;
  for (let row = 0; row < 8; row++) {
    const off = (row % 2) * (bw / 2);
    for (let col = -1; col < 5; col++) {
      const shade = 0.82 + Math.random() * 0.34;
      const r = Math.floor(158 * shade), g = Math.floor(74 * shade), b = Math.floor(56 * shade);
      x.fillStyle = `rgb(${r},${g},${b})`;
      x.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1.6, 5);
  return t;
}
function makeMarbleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#f3efe6';
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 16; i++) {
    const gray = 90 + Math.random() * 90;
    x.strokeStyle = `rgba(${gray},${gray - 10},${gray - 22},${0.1 + Math.random() * 0.16})`;
    x.lineWidth = 0.6 + Math.random() * 1.8;
    x.beginPath();
    let px = Math.random() * 256, py = 0;
    x.moveTo(px, py);
    while (py < 256) {
      px += (Math.random() - 0.5) * 42;
      py += 10 + Math.random() * 22;
      x.lineTo(px, py);
    }
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const brickTex = makeBrickTexture();
const marbleTex = makeMarbleTexture();
const brickMat = new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.92 });
const marbleMat = new THREE.MeshStandardMaterial({ map: marbleTex, roughness: 0.32, metalness: 0.05 });
const crystals = []; // 柱頂水晶（主迴圈旋轉）
function makeGraniteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#8b8b93';
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const g = Math.floor(58 + Math.random() * 132);
    x.fillStyle = `rgba(${g},${g},${Math.min(255, g + 12)},${0.35 + Math.random() * 0.5})`;
    const s = Math.random() < 0.9 ? 1.4 : 2.8;
    x.fillRect(Math.random() * 256, Math.random() * 256, s, s);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const graniteMat = new THREE.MeshStandardMaterial({ map: makeGraniteTexture(), roughness: 0.55, metalness: 0.08 });

function buildPillar(x, z) {
  const g = new THREE.Group();
  const H = 5.2;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.9, H, 0.9), brickMat);
  shaft.position.y = H / 2;
  shaft.castShadow = true; shaft.receiveShadow = true;
  g.add(shaft);
  // 柱頂大理石：頸線＋頂板
  const neck = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.14, 1.08), marbleMat);
  neck.position.y = H + 0.02;
  neck.castShadow = true;
  g.add(neck);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.3, 1.32), marbleMat);
  cap.position.y = H + 0.24;
  cap.castShadow = true;
  g.add(cap);
  // 柱上立水晶（頂端旋轉發光）
  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.36, 0),
    new THREE.MeshStandardMaterial({ color: 0x8be9ff, emissive: 0x38bdf8, emissiveIntensity: 1.5, roughness: 0.15, metalness: 0.1 })
  );
  crystal.position.y = H + 0.85;
  crystal.castShadow = true;
  g.add(crystal);
  crystals.push(crystal);
  // 底座花崗岩
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.3, 1.15), graniteMat);
  base.position.y = 0.15;
  base.castShadow = true;
  g.add(base);
  g.position.set(x, 0, z);
  scene.add(g);
  return g;
}
for (const z of [8.6, -8.6]) for (const x of [-2.8, 2.8]) buildPillar(x, z); // 兩端各兩支，立於加寬後平台地面上，共四支

// 起點平台：烤漆金屬（亮面清漆＋金屬反射）；終點平台沿用石材
const enamelMat = new THREE.MeshPhysicalMaterial({
  color: 0x1b2b5e, metalness: 0.35, roughness: 0.18,
  clearcoat: 1.0, clearcoatRoughness: 0.1,
});
const stoneMat = new THREE.MeshStandardMaterial({ color: 0x3a4468, roughness: 0.7, metalness: 0.15 });

// 起點與終點平台
function buildPlatform(z, mat = stoneMat, width = 7.2) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.35, 2.0),
    mat
  );
  m.position.set(0, -0.18, z);
  m.receiveShadow = true; m.castShadow = true;
  scene.add(m);
  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.2, 0.08, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x7dd3fc, emissive: 0x0ea5e9, emissiveIntensity: 0.9 })
  );
  rim.position.set(0, 0.02, z - 0.95);
  scene.add(rim);
}
const START_PLATFORM_Z = 8.6;
const END_PLATFORM_Z = -8.6;
buildPlatform(START_PLATFORM_Z, enamelMat); // 尺寸維持與終點平台一致（不加寬、不加長）
buildPlatform(END_PLATFORM_Z);

// ---------- 玻璃橋 ----------
const STEPS = 8;
const STEP_GAP = 2.0;
const START_Z = 7.4;
const SIDE_X = 1.4; // 兩片玻璃間隔拉開，清楚分成左右兩塊
const stepZ = i => START_Z - i * STEP_GAP; // 7.4 → -6.6

const glassGeo = new THREE.BoxGeometry(1.9, 0.14, 1.25);
const glassEdgeGeo = new THREE.EdgesGeometry(glassGeo);
const glassEdgeMat = new THREE.LineBasicMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.55 });
const labelGeo = new THREE.PlaneGeometry(1.85, 0.95);
const frameGeo = new THREE.BoxGeometry(1.95, 0.07, 0.2);
const frameMat = new THREE.MeshStandardMaterial({ color: 0x1b2340, roughness: 0.6, metalness: 0.3 });

function makeLabelTexture(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 512, 256);
  const t = text.length > 9 ? text.slice(0, 9) : text;
  x.font = '900 104px "Segoe UI", Arial, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 16; x.strokeStyle = 'rgba(8,20,40,.92)';
  x.strokeText(t, 256, 132);
  x.fillStyle = '#eaf6ff';
  x.fillText(t, 256, 132);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------- 單字來源：document/grade3-6.json（可選年級＋週次）；載入失敗用備案題庫 ----------
let wordBank = {};
let quizGrade = '3';
let quizWeek = 'all';
function activeWords() {
  let list = docWordsFor(wordBank, quizGrade);
  if (quizWeek !== 'all') {
    const f = list.filter(w => String(w.week) === String(quizWeek));
    if (f.length) list = f;
  }
  if (!list.length) list = WORD_BANK;
  return list;
}
const gradeSel = $('grade-select'), weekSel = $('week-select');
function populateWeeks() {
  const prev = weekSel.value;
  const weeks = weeksOf(wordBank, quizGrade);
  weekSel.innerHTML = '<option value="all">全部週次</option>' + weeks.map(w => `<option value="${w}">第${w}週</option>`).join('');
  weekSel.value = [...weekSel.options].some(o => o.value === prev) ? prev : 'all';
  quizWeek = weekSel.value;
}
gradeSel.addEventListener('change', () => { quizGrade = gradeSel.value; populateWeeks(); restart(); });
weekSel.addEventListener('change', () => { quizWeek = weekSel.value; restart(); });
loadDocumentBank({ grades: [3, 4, 5, 6], lettersOnly: true })
  .then(bank => { wordBank = bank; populateWeeks(); })
  .catch(() => { wordBank = {}; populateWeeks(); });

let wordPool = [];
function refillPool() {
  const seen = new Set();
  const arr = activeWords().filter(w => {
    const k = String(w.word).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  wordPool = arr;
}
function nextWordPair() {
  const list = activeWords();
  if (wordPool.length < 2) refillPool();
  const target = wordPool.pop() || list[Math.floor(Math.random() * list.length)];
  let decoy = wordPool.pop();
  if (!decoy || String(decoy.word).toLowerCase() === String(target.word).toLowerCase()) {
    const others = list.filter(w => String(w.word).toLowerCase() !== String(target.word).toLowerCase());
    decoy = others.length ? others[Math.floor(Math.random() * others.length)] : target;
  }
  return { target, decoy };
}

function makeGlassPanel(side) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x9fe8ff, transparent: true, opacity: 0.22,
    roughness: 0.06, metalness: 0.0,
    clearcoat: 1.0, clearcoatRoughness: 0.06,
    ior: 1.45, side: THREE.DoubleSide,
    emissive: 0x0a2740, emissiveIntensity: 0.4,
  });
  const mesh = new THREE.Mesh(glassGeo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.position.x = side * SIDE_X;
  mesh.userData.side = side;
  // 玻璃邊線：讓每一片讀起來是獨立的一片玻璃
  const edge = new THREE.LineSegments(glassEdgeGeo, glassEdgeMat);
  mesh.add(edge);
  const labelMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
  const label = new THREE.Mesh(labelGeo, labelMat);
  label.rotation.x = -Math.PI / 2;
  label.position.y = 0.085;
  label.userData.side = side;
  mesh.add(label);
  return { mesh, mat, labelMat };
}

const steps = []; // { group, left, right, target, correctSide, done }
function buildSteps() {
  for (let i = 0; i < STEPS; i++) {
    const pair = nextWordPair();
    const correctSide = Math.random() < 0.5 ? -1 : 1;
    const group = new THREE.Group();
    group.position.z = stepZ(i);

    const left = makeGlassPanel(-1);
    const right = makeGlassPanel(1);
    const leftWord = correctSide === -1 ? pair.target : pair.decoy;
    const rightWord = correctSide === -1 ? pair.decoy : pair.target;
    left.labelMat.map = makeLabelTexture(leftWord.word);
    right.labelMat.map = makeLabelTexture(rightWord.word);
    left.labelMat.needsUpdate = true;
    right.labelMat.needsUpdate = true;
    left.word = leftWord; right.word = rightWord;

    for (const side of [-1, 1]) {
      const frame = new THREE.Mesh(frameGeo, frameMat);
      frame.position.set(side * SIDE_X, -0.13, 0);
      group.add(frame);
    }
    group.add(left.mesh, right.mesh);
    scene.add(group);
    steps.push({ group, left, right, target: pair.target, correctSide, done: false });
  }
  applyClaimsToSteps(); // 套用多人房間中別人走過的記號
}
function disposeSteps() {
  for (const s of steps) {
    scene.remove(s.group);
    for (const p of [s.left, s.right]) {
      p.mesh.traverse(o => { if (o.isSprite) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
      if (p.labelMat.map) p.labelMat.map.dispose();
      p.labelMat.dispose();
      p.mat.dispose();
    }
  }
  steps.length = 0;
}

// ---------- 玩家 ----------
const player = new THREE.Group();
{
  // 史萊姆角色：壓扁的果凍身體＋肚皮＋大眼睛＋微笑（面向 -Z 前進方向）
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x57cc4a, roughness: 0.32 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 22, 18), bodyMat);
  body.scale.set(1.06, 0.8, 0.96);
  body.position.y = 0.34;
  body.castShadow = true;
  player.add(body);
  const belly = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xb8f7a8, roughness: 0.45 })
  );
  belly.scale.set(0.95, 0.6, 0.5);
  belly.position.set(0, 0.26, -0.32);
  player.add(belly);
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x181828 });
  [-0.15, 0.15].forEach(ex => {
    const w = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), whiteMat);
    w.position.set(ex, 0.44, -0.33);
    player.add(w);
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), eyeMat);
    e.position.set(ex, 0.45, -0.4);
    player.add(e);
  });
  const mouth = new THREE.Mesh(
    new THREE.TorusGeometry(0.1, 0.022, 8, 16, Math.PI),
    eyeMat
  );
  mouth.position.set(0, 0.3, -0.4);
  mouth.rotation.z = Math.PI; // 微笑（半圓開口朝上）
  player.add(mouth);
}
player.position.set(0, 0.15, START_PLATFORM_Z);
player.scale.setScalar(1.35 * 3 / 5); // 3/5 大小
scene.add(player);

// ---------- 遊戲狀態 ----------
let current = 0;        // 目前第幾階
let score = 0;
let busy = false;       // 跳躍/判定中
let over = false;       // 失敗
let won = false;        // 通關
let falling = false;    // 玩家墜落中
let selectedSide = null;
let roundSeq = 0;       // 局數序號：重新開始後讓舊的延遲碎裂略過
const merges = [];      // 答對後左右兩片玻璃合併的動畫 {st, t}
let hop = null;         // { from, to, t, dur, arc, onDone }
const shards = [];      // 碎玻璃

function updateCard() {
  const st = steps[current];
  if (!st) return;
  $('card-zh').textContent = st.target.zh || st.target.chinese;
  $('card-pron').textContent = st.target.pron || st.target.phonetic || '';
  $('step-count').textContent = `第 ${level} / ${MAX_LEVELS} 關 · ${current + 1} / ${STEPS} 階`;
}

// ---------- 互動 ----------
function setSelectedSide(side) {
  selectedSide = side;
  const st = steps[current];
  if (!st) return;
  for (const [p, s] of [[st.left, -1], [st.right, 1]]) {
    if (st.done) continue;
    if (s === side) { p.mat.emissive.set(0xffd93d); p.mat.emissiveIntensity = 0.85; }
    else { p.mat.emissive.set(0x0a2740); p.mat.emissiveIntensity = 0.5; }
  }
}

// ←/→：人物實際左右跳一步到所選玻璃上方（僅移位，不判定生死）
function sidestep(side) {
  if (busy || over || won || falling || hop) return;
  setSelectedSide(side);
  const target = new THREE.Vector3(side * SIDE_X, 0.15, player.position.z);
  if (Math.abs(player.position.x - target.x) < 0.01) return;
  startHop(target, 0.16, 0.32, null);
}

function choose(side) {
  if (busy || over || won || falling || hop) return;
  const st = steps[current];
  if (!st || st.done) return;
  busy = true;
  const panel = side === -1 ? st.left : st.right;
  const targetPos = new THREE.Vector3(side * SIDE_X, 0.15, st.group.position.z);
  startHop(targetPos, 0.34, 0.85, () => {
    if (side === st.correctSide) onCorrect(st, panel);
    else onWrong(st, panel);
  });
}

function makeCheckSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.font = '900 96px Arial';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 12; x.strokeStyle = 'rgba(6,40,24,.9)';
  x.strokeText('✓', 64, 70);
  x.fillStyle = '#4ade80';
  x.fillText('✓', 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(0.55, 0.55, 1);
  return sp;
}

function onCorrect(st, panel) {
  st.done = true;
  // 輕微的綠色記號：保留玻璃透明感，只加綠光與打勾，不整片變大色塊
  panel.mat.color.set(0xa7f3c8);
  panel.mat.emissive.set(0x16a34a);
  panel.mat.emissiveIntensity = 0.45;
  panel.mat.opacity = 0.4;
  const mark = makeCheckSprite();
  mark.position.set(0, 0.85, 0);
  panel.mesh.add(mark);
  merges.push({ st, t: 0, panel }); // 左右兩片滑向中央合併成一塊
  const followed = !!st.remoteMark; // 跟隨別人留下的安全記號：不計分
  sfxGood();
  if (followed) {
    toast('👣 跟著前人的記號走，這階不加分');
  } else {
    score += 100;
    $('score').textContent = score;
    reportClaim(st); // 多人：第一個走過的人留下記號讓後面的玩家跟著走
  }
  current++;
  if (current >= STEPS) { winGame(); return; }
  // 合併後站到正中央
  startHop(new THREE.Vector3(0, 0.15, st.group.position.z), 0.22, 0.35, null);
  setTimeout(() => {
    setSelectedSide(null);
    updateCard();
    busy = false;
  }, 380);
}

function onWrong(st, panel) {
  over = true;
  if (multiEnabled && multi) multi.update(multi.playerRef, { alive: false, updatedAt: Date.now() }).catch(() => {});
  shatter(panel);
  // 橋上所有尚未答過的玻璃依距離依序碎裂（已答對留下記號的不碎）
  const seq = roundSeq;
  let delay = 90;
  for (let i = current; i < steps.length; i++) {
    const s = steps[i];
    if (s.done) continue;
    for (const p of [s.left, s.right]) {
      if (p === panel || !p.mesh.visible) continue;
      setTimeout(() => {
        if (seq !== roundSeq || !p.mesh.visible) return; // 已重開新局則略過
        shatter(p);
        beep(240 + Math.random() * 120, 0.1, 'triangle', 0.05, 90);
      }, delay);
      delay += 70;
    }
  }
  falling = true;
  sfxBreak();
  setTimeout(() => showOverlay(false, st.target), 950);
}

function winGame() {
  won = true;
  busy = true;
  score += 300;
  $('score').textContent = score;
  const endPos = new THREE.Vector3(0, 0.15, END_PLATFORM_Z);
  startHop(endPos, 0.7, 1.4, () => {
    sfxWin();
    setTimeout(() => showOverlay(true), 350);
  });
}

function startHop(to, dur, arc, onDone) {
  hop = { from: player.position.clone(), to: to.clone(), t: 0, dur, arc, onDone };
  sfxStep();
}

// ---------- 碎玻璃 ----------
function shatter(panel) {
  panel.mesh.visible = false;
  const base = new THREE.Vector3();
  panel.mesh.getWorldPosition(base);
  const mat = new THREE.MeshStandardMaterial({ color: 0x9be2ff, transparent: true, opacity: 0.85, roughness: 0.2 });
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(0.2 + Math.random() * 0.22, 0.05, 0.16 + Math.random() * 0.22),
      mat.clone()
    );
    m.position.copy(base).add(new THREE.Vector3((Math.random() - 0.5) * 1.6, Math.random() * 0.2, (Math.random() - 0.5) * 1.0));
    scene.add(m);
    shards.push({
      mesh: m,
      vx: (Math.random() - 0.5) * 3.4, vy: 1.6 + Math.random() * 3.2, vz: (Math.random() - 0.5) * 3.4,
      rx: (Math.random() - 0.5) * 9, rz: (Math.random() - 0.5) * 9, life: 1.5,
    });
  }
}

// ---------- 結算 ----------
const SCORE_KEY = 'deathStepScoresV1';
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function loadScores() {
  try { const a = JSON.parse(localStorage.getItem(SCORE_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function saveRun() {
  const list = loadScores();
  const nick = multiEnabled ? multiNick : (($('nick-input') && $('nick-input').value.trim()) || '你');
  list.push({ nick, score, level, ts: Date.now() });
  list.sort((a, b) => b.score - a.score);
  const top = list.slice(0, 8);
  try { localStorage.setItem(SCORE_KEY, JSON.stringify(top)); } catch (e) {}
  return top;
}
function renderLeaderboard(top) {
  const el = $('leader-board');
  if (!el) return;
  const list = top || loadScores();
  const rows = list.map((r, i) =>
    `<div class="lb-row"><span class="lb-rank">${i + 1}</span><span class="lb-name">${escapeHtml(r.nick || '玩家')}</span><span class="lb-score">${r.score || 0}</span></div>`
  ).join('');
  el.innerHTML = '<div class="lb-title">🏆 排行榜（本機前 8 名）</div>' +
    (rows || '<div class="lb-empty">還沒有紀錄，完成一局就會上榜！</div>');
}
function showOverlay(isWin, wordEntry) {
  $('ov-icon').textContent = isWin ? '🏆' : '💀';
  $('ov-title').textContent = isWin ? '走過死神階梯！' : '踩錯玻璃了！';
  $('ov-msg').innerHTML = isWin
    ? `第 ${level} 關完成！你成功走到對面高塔！<br>總分 <b>${score}</b>`
    : `正確答案是 <b>${wordEntry.word}</b>（${wordEntry.zh || wordEntry.chinese}）<br>本局分數 <b>${score}</b>`;
  const finalLevel = level >= MAX_LEVELS;
  $('btn-next-level').style.display = (isWin && !finalLevel) ? '' : 'none';
  if (!isWin || finalLevel) renderLeaderboard(saveRun()); // 一輪結束才進榜
  else renderLeaderboard();
  $('overlay').classList.add('active');
  if (isWin) speakEnglish('Great job! You survived the glass bridge.', { rate: 0.9 });
  else speakEnglish(wordEntry.word, { rate: 0.85, interrupt: true });
}

// ---------- 重新開始 ----------
function restart(resetScore = true) {
  roundSeq++;
  wordPool = []; // 重新依目前年級/週次範圍抽題
  merges.length = 0;
  $('overlay').classList.remove('active');
  disposeSteps();
  for (const s of shards) { scene.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh.material.dispose(); }
  shards.length = 0;
  hop = null;
  current = 0;
  if (resetScore) { score = 0; $('score').textContent = '0'; }
  busy = false; over = false; won = false; falling = false;
  selectedSide = null;
  player.position.set(0, 0.15, START_PLATFORM_Z);
  player.rotation.set(0, 0, 0);
  player.visible = true;
  buildSteps();
  updateCard();
}

// ---------- 滑鼠/觸控點選玻璃 ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function pickSide(e) {
  const st = steps[current];
  if (!st) return null;
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects([st.left.mesh, st.right.mesh], true);
  if (!hits.length) return null;
  let obj = hits[0].object;
  while (obj && obj.userData.side === undefined) obj = obj.parent;
  return obj ? obj.userData.side : null;
}
// 拖曳 = 旋轉視角；點一下玻璃板 = 選擇
let dragState = null;
renderer.domElement.addEventListener('pointerdown', e => {
  dragState = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false };
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) {}
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!dragState || e.pointerId !== dragState.id) return;
  const dx = e.clientX - dragState.x, dy = e.clientY - dragState.y;
  dragState.x = e.clientX; dragState.y = e.clientY;
  if (!dragState.moved && Math.hypot(e.clientX - dragState.x0, e.clientY - dragState.y0) < 6) return;
  dragState.moved = true;
  orbit.yaw -= dx * 0.005;
  orbit.pitch = wrapPitch(orbit.pitch + dy * 0.005); // 無限仰角：可繞到橋下往上看
});
renderer.domElement.addEventListener('pointerup', e => {
  if (!dragState || e.pointerId !== dragState.id) return;
  const wasMoved = dragState.moved;
  dragState = null;
  if (!wasMoved) {
    const side = pickSide(e);
    if (side !== null) choose(side);
  }
});
renderer.domElement.addEventListener('pointercancel', () => { dragState = null; });
renderer.domElement.addEventListener('wheel', e => {
  e.preventDefault();
  orbit.dist = clamp(orbit.dist * (e.deltaY > 0 ? 1.09 : 0.92), 7, 30);
}, { passive: false });

// ---------- 鍵盤 ----------
window.addEventListener('keydown', e => {
  if (e.code === 'KeyR') { restart(); return; }
  if (over || won) return;
  if (e.code === 'ArrowLeft') { sidestep(-1); speakTarget(); }
  else if (e.code === 'ArrowRight') { sidestep(1); speakTarget(); }
  else if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (selectedSide !== null) choose(selectedSide);
  }
});
function speakTarget() {
  const st = steps[current];
  if (st) speakEnglish(st.target.word, { rate: 0.85, interrupt: true });
}
$('btn-speak').addEventListener('click', speakTarget);

// ---------- 多人模式（Firebase Realtime Database：共享橋面記號＋玩家位置） ----------
const MULTI_KEY = 'deathStepMulti';
let multi = null; // { db, ref, set, update, remove, onValue, roomRef, playerRef }
let multiNick = '', multiRoom = '', multiOwnId = '';
let multiEnabled = false;
const multiPlayers = new Map(); // id -> { group, nick, color, alive, setName, wasAlive }
const remoteClaims = {}; // `${level}-${idx}` -> { side, nick, color }
const MULTI_COLORS = [0x38bdf8, 0x2ec4b6, 0xffd93d, 0xff7b00, 0xe63946, 0x9b5de5, 0x4cc9f0, 0x06d6a0];
function pickMultiColor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return MULTI_COLORS[Math.abs(h) % MULTI_COLORS.length];
}
function makeNameSprite(text, colorHex) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  function draw(nick) {
    x.clearRect(0, 0, 256, 64);
    x.font = '900 34px "Segoe UI", Arial';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.lineWidth = 7; x.strokeStyle = 'rgba(4,16,34,.9)';
    x.strokeText(nick, 128, 32);
    x.fillStyle = '#' + colorHex.toString(16).padStart(6, '0');
    x.fillText(nick, 128, 32);
    tex.needsUpdate = true;
  }
  draw(text);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(1.5, 0.38, 1);
  return { sprite: sp, setName: draw };
}
function buildRemoteBean(id, nick, colorHex) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 18, 14),
    new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, transparent: true, opacity: 0.92 })
  );
  body.scale.set(1.05, 0.8, 0.95);
  body.position.y = 0.33;
  group.add(body);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x181828 });
  [-0.14, 0.14].forEach(ex => {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), eyeMat);
    e.position.set(ex, 0.44, -0.33);
    group.add(e);
  });
  const name = makeNameSprite(nick, colorHex);
  name.sprite.position.y = 1.05;
  group.add(name.sprite);
  group.scale.setScalar(0.81);
  scene.add(group);
  return { group, setName: name.setName, nick, color: colorHex, alive: true };
}
function renderMultiList() {
  const el = $('multi-players');
  if (!el) return;
  let html = '';
  for (const r of multiPlayers.values()) html += `<div>● ${r.nick || '玩家'}${r.alive === false ? ' 💀' : ''}</div>`;
  el.innerHTML = html || '<div style="color:#7a8ba3;">尚無其他玩家</div>';
}
function syncRemotePlayers(val) {
  const seen = new Set();
  for (const [id, p] of Object.entries(val || {})) {
    if (id === multiOwnId || !p) continue;
    seen.add(id);
    let r = multiPlayers.get(id);
    if (!r) {
      r = buildRemoteBean(id, p.nick || '玩家', p.color || pickMultiColor(id));
      multiPlayers.set(id, r);
    }
    if (p.nick && p.nick !== r.nick) { r.nick = p.nick; r.setName(p.nick); }
    r.alive = p.alive !== false;
    const sameLevel = (parseInt(p.level, 10) || 1) === level;
    const stepIdx = clamp(parseInt(p.step, 10) || 0, 0, STEPS - 1);
    r.group.visible = sameLevel && r.alive;
    if (r.group.visible) r.group.position.set(clamp(parseFloat(p.x) || 0, -6, 6), 0.15, stepZ(stepIdx));
    if (r.wasAlive === true && r.alive === false) toast(`💀 ${r.nick} 掉下橋了！`);
    r.wasAlive = r.alive;
  }
  for (const [id, r] of multiPlayers) {
    if (!seen.has(id)) { scene.remove(r.group); multiPlayers.delete(id); }
  }
  renderMultiList();
}
function applyClaimsToSteps() {
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (st.done || st.remoteMark) continue;
    const cl = remoteClaims[`${level}-${i}`];
    if (!cl || cl.side !== st.correctSide) continue;
    const p = cl.side === -1 ? st.left : st.right;
    p.mat.color.set(0x86efac);
    p.mat.emissive.set(0x15803d);
    p.mat.emissiveIntensity = 0.7;
    const ns = makeNameSprite(cl.nick || '玩家', cl.color || 0x4ade80);
    ns.sprite.position.set(0, 0.9, 0);
    p.mesh.add(ns.sprite);
    st.remoteMark = true;
  }
}
function reportClaim(st) {
  if (!multiEnabled || !multi) return;
  const idx = steps.indexOf(st);
  if (idx < 0) return;
  multi.set(multi.ref(multi.db, `deathStepRooms/${multiRoom}/claims/${level}-${idx}`), {
    side: st.correctSide, nick: multiNick, color: pickMultiColor(multiOwnId), at: Date.now(),
  }).catch(() => {});
}
function initMulti() {
  const nickEl = $('nick-input'), roomEl = $('room-input'), btn = $('btn-multi'),
        leaveBtn = $('btn-multi-leave'), statusEl = $('multi-status');
  if (!nickEl || !roomEl || !btn) return;
  try {
    const s = JSON.parse(localStorage.getItem(MULTI_KEY) || '{}');
    if (s.nick) nickEl.value = s.nick;
    if (s.room) roomEl.value = s.room;
  } catch (e) {}
  btn.addEventListener('click', async () => {
    if (multi) return;
    multiNick = (nickEl.value || '').trim() || '玩家';
    multiRoom = (roomEl.value || 'DEATH01').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'DEATH01';
    multiOwnId = 'ds:' + multiNick + ':' + Math.random().toString(36).slice(2, 7);
    try { localStorage.setItem(MULTI_KEY, JSON.stringify({ nick: multiNick, room: multiRoom })); } catch (e) {}
    btn.disabled = true; btn.textContent = '連線中…';
    try {
      const [{ initializeApp }, { getDatabase, ref, set, update, remove, onValue, onDisconnect }] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js'),
      ]);
      const db = getDatabase(initializeApp(FIREBASE_CONFIG));
      const roomRef = ref(db, `deathStepRooms/${multiRoom}`);
      const playerRef = ref(db, `deathStepRooms/${multiRoom}/players/${multiOwnId}`);
      multi = { db, ref, set, update, remove, onValue, roomRef, playerRef };
      multiEnabled = true;
      onDisconnect(playerRef).remove().catch(() => {});
      await set(playerRef, {
        nick: multiNick, color: pickMultiColor(multiOwnId), level,
        step: current, x: player.position.x, alive: !over, score, updatedAt: Date.now(),
      });
      onValue(ref(db, `deathStepRooms/${multiRoom}/players`), snap => syncRemotePlayers(snap.val()));
      onValue(ref(db, `deathStepRooms/${multiRoom}/claims`), snap => {
        const val = snap.val() || {};
        for (const k of Object.keys(remoteClaims)) delete remoteClaims[k];
        Object.assign(remoteClaims, val);
        applyClaimsToSteps(); // 只補上新記號，不重複標記
      });
      btn.textContent = '✅ 已進入 ' + multiRoom;
      leaveBtn.style.display = '';
      statusEl.textContent = '🌐 已連線：' + multiRoom;
      statusEl.style.color = '#2ec4b6';
      toast('👥 已進入多人房間 ' + multiRoom);
    } catch (e) {
      console.warn('多人連線失敗', e);
      multi = null; multiEnabled = false;
      btn.disabled = false; btn.textContent = '🎮 進入房間';
      statusEl.textContent = '⚠️ 連線失敗（維持單人）';
      statusEl.style.color = '#fca5a5';
    }
  });
  leaveBtn.addEventListener('click', () => {
    if (multi) multi.remove(multi.playerRef).catch(() => {});
    multi = null; multiEnabled = false;
    for (const r of multiPlayers.values()) scene.remove(r.group);
    multiPlayers.clear();
    btn.disabled = false; btn.textContent = '🎮 進入房間';
    leaveBtn.style.display = 'none';
    statusEl.textContent = '單人模式';
    statusEl.style.color = '#9fb2cc';
    renderMultiList();
  });
}
// 自身狀態定期同步（位置、階數、存活）
setInterval(() => {
  if (!multiEnabled || !multi) return;
  multi.update(multi.playerRef, {
    level, step: current, x: player.position.x, alive: !over, score, updatedAt: Date.now(),
  }).catch(() => {});
}, 300);

// ---------- 主迴圈 ----------
const clock = new THREE.Clock();
let shadowTick = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = performance.now() / 1000;
  if ((shadowTick++ & 3) === 0) renderer.shadowMap.needsUpdate = true; // 陰影每 4 幀更新

  // 跳躍補間
  if (hop) {
    hop.t += dt / hop.dur;
    const k = clamp(hop.t, 0, 1);
    player.position.lerpVectors(hop.from, hop.to, k);
    player.position.y += Math.sin(k * Math.PI) * hop.arc;
    player.rotation.z = Math.sin(k * Math.PI) * 0.25;
    if (k >= 1) {
      player.rotation.z = 0;
      const done = hop.onDone;
      hop = null;
      if (done) done();
    }
  } else if (falling) {
    player.position.y -= 9.5 * dt;
    player.rotation.x += dt * 3.2;
    player.rotation.z += dt * 2.1;
    if (player.position.y < -9) player.visible = false;
  } else if (!over && !won) {
    // 待機小彈跳
    player.position.y = 0.15 + Math.abs(Math.sin(t * 2.2)) * 0.05;
  }

  // 碎玻璃物理
  for (let i = shards.length - 1; i >= 0; i--) {
    const s = shards[i];
    s.life -= dt;
    s.vy -= 9 * dt;
    s.mesh.position.x += s.vx * dt;
    s.mesh.position.y += s.vy * dt;
    s.mesh.position.z += s.vz * dt;
    s.mesh.rotation.x += s.rx * dt;
    s.mesh.rotation.z += s.rz * dt;
    s.mesh.material.opacity = Math.max(0, s.life / 1.5) * 0.85;
    if (s.life <= 0) {
      scene.remove(s.mesh);
      s.mesh.geometry.dispose();
      s.mesh.material.dispose();
      shards.splice(i, 1);
    }
  }

  // 塔頂寶石旋轉與浮動

  // 答對後：左右兩片玻璃滑向中央、拼成一塊完整的安全階
  for (let i = merges.length - 1; i >= 0; i--) {
    const m = merges[i];
    m.t = Math.min(1, m.t + dt / 0.35);
    const k = m.t * m.t * (3 - 2 * m.t);
    const x = SIDE_X + (0.95 - SIDE_X) * k; // 1.4 → 0.95（兩片剛好相接）
    if (m.st.left.mesh.visible) m.st.left.mesh.position.x = -x;
    if (m.st.right.mesh.visible) m.st.right.mesh.position.x = x;
    if (m.t > 0.5) {
      for (const p of [m.st.left, m.st.right]) {
        if (!p.mesh.visible) continue;
        p.mat.color.set(0xa7f3c8);
        p.mat.emissive.set(0x16a34a);
        p.mat.emissiveIntensity = 0.4;
        p.mat.opacity = 0.4;
      }
      // 錯誤單字淡出，只留正確單字在合併後的玻璃上
      const other = m.st.left === m.panel ? m.st.right : m.st.left;
      if (other.mesh.visible && other.labelMat.opacity > 0.1) {
        other.labelMat.opacity = Math.max(0.1, other.labelMat.opacity - dt * 3);
      }
    }
    if (m.t >= 1) merges.splice(i, 1);
  }

  // 柱頂水晶旋轉與浮動
  crystals.forEach((c, i) => {
    c.rotation.y += dt * 1.4;
    c.position.y = 6.05 + Math.sin(t * 1.8 + i * 1.3) * 0.08;
  });

  // 下一階提示微微起伏＋預先亮起（目前的階柔和發光，選邊為黃、已答為綠）
  const st = steps[current];
  if (st && !st.done) {
    st.left.mesh.position.y = Math.sin(t * 2 + 0.4) * 0.015;
    st.right.mesh.position.y = Math.sin(t * 2) * 0.015;
    const glow = 0.55 + Math.sin(t * 3) * 0.2;
    for (const [p, s] of [[st.left, -1], [st.right, 1]]) {
      if (s === selectedSide) { p.mat.emissive.set(0xffd93d); p.mat.emissiveIntensity = 0.95; }
      else { p.mat.emissive.set(0x0ea5e9); p.mat.emissiveIntensity = glow; }
    }
  }

  abyssGlow.material.opacity = 0.1 + Math.sin(t * 1.3) * 0.03;

  updateCamera();
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
$('btn-retry').addEventListener('click', restart);

  // ---------- 關卡與場景主題（過關後換景） ----------
  const THEMES = [
    { name: '月夜星空', bg: 0x0b1020, abyss: 0xff4d2e, crystalEm: 0x38bdf8, crystal: 0x8be9ff },
    { name: '紫霞神殿', bg: 0x160b2a, abyss: 0x9d4edd, crystalEm: 0xc084fc, crystal: 0xe9d5ff },
    { name: '翡翠森林', bg: 0x07140d, abyss: 0x2d6a4f, crystalEm: 0x34d399, crystal: 0xa7f3d0 },
    { name: '熔岩地穴', bg: 0x1a0806, abyss: 0xff6a3d, crystalEm: 0xfb7185, crystal: 0xffc2d4 },
    { name: '冰霜神殿', bg: 0x081420, abyss: 0x38bdf8, crystalEm: 0x7dd3fc, crystal: 0xdff4ff },
  ];
  let level = 1;
  const MAX_LEVELS = 8;
  function applyTheme() {
    const th = THEMES[(level - 1) % THEMES.length];
    scene.background.setHex(th.bg);
    scene.fog.color.setHex(th.bg);
    abyssGlow.material.color.setHex(th.abyss);
    abyssLight.color.setHex(th.abyss);
    for (const c of crystals) { c.material.emissive.setHex(th.crystalEm); c.material.color.setHex(th.crystal); }
    const sub = $('subtitle');
    if (sub) sub.textContent = `第 ${level} / ${MAX_LEVELS} 關 · ${th.name}｜看中文提示，選出正確的英文單字玻璃`;
  }
  function nextLevel() {
    if (level >= MAX_LEVELS) return; // 8 關為上限，結束後看排行榜
    level++;
    applyTheme();
    restart(false); // 換景重開，分數延續
  }
  $('btn-next-level').addEventListener('click', nextLevel);
  initMulti();

// ---------- 初始化 ----------
buildSteps();
updateCard();
animate();

// 除錯/測試接口（不影響遊戲）
window.__deathStep = {
  version: 'v19',
  steps,
  choose,
  nextLevel,
  cycleView,
  get camView() { return camView; },
  get current() { return current; },
  get level() { return level; },
  get orbit() { return orbit; },
  get playerX() { return player.position.x; },
  get words() { return activeWords(); },
};
