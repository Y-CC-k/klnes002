// lava-word-climb.js — 單字階梯塔（岩漿上漲＋形近字二選一跳躍，Firebase 多人同步）
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadDocumentBank } from '../shared/wordbank.js';
import { speakEnglish } from '../shared/utils.js';
import { makeExplorerCharacter } from '../characters/explorer.js';
import { makeBeanCharacter, normalizeCharacterModel } from '../characters/bean.js';
import { multi, multiEnabled, multiOwnId, initMulti, setOwnPlayerPos, broadcastCatch } from './lava-multi.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- 場景 ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x112b3c);
scene.fog = new THREE.FogExp2(0x112b3c, 0.025);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
scene.add(new THREE.AmbientLight(0xffffff, 0.6));
const sun = new THREE.DirectionalLight(0xfff2d8, 1.2);
sun.position.set(15, 30, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -22; sun.shadow.camera.right = 22; sun.shadow.camera.top = 22; sun.shadow.camera.bottom = -22;
scene.add(sun);
initMulti({ scene });

// ---------- 無限天空（同釣魚王/海洋積木色系）----------
{
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x1565c0) },
      bottomColor: { value: new THREE.Color(0x4fc3f7) },
      sunDir: { value: new THREE.Vector3(15, 30, 10).normalize() },
      sunColor: { value: new THREE.Color(0xfff2cc) },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 topColor; uniform vec3 bottomColor; uniform vec3 sunDir; uniform vec3 sunColor;
      void main(){
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(bottomColor, topColor, pow(h, 0.5));
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        col += sunColor * (pow(s, 300.0) * 1.0 + pow(s, 8.0) * 0.12);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), skyMat);
  scene.add(sky);
}

// ---------- 岩漿（持續上漲）----------
const lavaGeo = new THREE.PlaneGeometry(400, 400);
lavaGeo.rotateX(-Math.PI / 2);
const lavaMat = new THREE.MeshStandardMaterial({ color: 0xff3d00, emissive: 0xff6a00, emissiveIntensity: 0.8, roughness: 0.4, metalness: 0.2 });
const lava = new THREE.Mesh(lavaGeo, lavaMat);
lava.position.y = -6;
lava.receiveShadow = true;
scene.add(lava);
let lavaY = -6;
const lavaSpeed = 0.06; // 單位/秒，隨層數加快

// ---------- 階梯塔（螺旋石板）----------
const stairs = new THREE.Group();
scene.add(stairs);
const STEP_RADIUS = 7, STEP_RISE = 2.6, STEP_DEPTH = 2.2;
let maxLayer = 0; // 目前最高建好的層

function makeStair(layer) {
  const g = new THREE.Group();
  // 左右兩塊懸空石板（中間空隙）
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5b6b7b, roughness: 0.8, flatShading: true });
  for (const side of [-1, 1]) {
    const stone = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.5, 3.4), stoneMat);
    stone.position.set(side * 2.1, 0, 0);
    stone.castShadow = true; stone.receiveShadow = true;
    g.add(stone);
  }
  // 中間支柱（讓石板看�懸空）
  const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.5, 0.25), new THREE.MeshStandardMaterial({ color: 0x37474f, roughness: 0.9 }));
  pillar.position.set(0, 0, 0); pillar.castShadow = true; g.add(pillar);
  g.position.set(0, layer * STEP_RISE, 0);
  g.rotation.y = (layer * 0.55) % (Math.PI * 2);
  stairs.add(g);
  return g;
}
const stairGroups = [];
for (let i = 0; i < 12; i++) stairGroups.push(makeStair(i));
maxLayer = 11;

// ---------- 單字與題庫 ----------
const FALLBACK_WORDS = [
  { word: 'quiet', zh: '安靜的', chinese: '安靜的', similar: 'quite', week: 1, gradeName: '三年級' },
  { word: 'quite', zh: '相當', chinese: '相當', similar: 'quiet', week: 1, gradeName: '三年級' },
  { word: 'right', zh: '正確的', chinese: '正確的', similar: 'light', week: 2, gradeName: '三年級' },
  { word: 'light', zh: '輕的', chinese: '輕的', similar: 'right', week: 2, gradeName: '三年級' },
  { word: 'where', zh: '在哪裡', chinese: '在哪裡', similar: 'were', week: 2, gradeName: '三年級' },
  { word: 'were', zh: '曾經是', chinese: '曾經是', similar: 'where', week: 2, gradeName: '三年級' },
  { word: 'their', zh: '他們的', chinese: '他們的', similar: 'there', week: 3, gradeName: '四年級' },
  { word: 'there', zh: '那裡', chinese: '那裡', similar: 'their', week: 3, gradeName: '四年級' },
  { word: 'write', zh: '寫', chinese: '寫', similar: 'right', week: 3, gradeName: '四年級' },
  { word: 'whole', zh: '整個', chinese: '整個', similar: 'hole', week: 4, gradeName: '四年級' },
  { word: 'hole', zh: '洞', chinese: '洞', similar: 'whole', week: 4, gradeName: '四年級' },
];
let wordBank = {};
let quizGrade = 3, quizWeek = 'all';
let pool = [];
let target = null, decoy = null;
let soundOn = true;
let layer = 0, score = 0, hp = 3;
let lastTargetWord = '';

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
  updateUI();
}
function populateWeeks() {
  const prev = weekSel.value;
  const list = wordBank[quizGrade] || [];
  const weeks = [...new Set(list.map(w => w.week).filter(w => w !== undefined && w !== null && w !== ''))].sort((a, b) => Number(a) - Number(b));
  weekSel.innerHTML = '<option value="all">全部週次</option>' + weeks.map(w => `<option value="${w}">第${w}週</option>`).join('');
  weekSel.value = [...weekSel.options].some(o => o.value === prev) ? prev : 'all';
  quizWeek = weekSel.value;
}
gradeSel.addEventListener('change', () => { quizGrade = parseInt(gradeSel.value, 10) || 3; populateWeeks(); rebuildPool(); nextLayer(true); });
weekSel.addEventListener('change', () => { quizWeek = weekSel.value; rebuildPool(); nextLayer(true); });
loadDocumentBank({ lettersOnly: true }).then(bank => { wordBank = bank; populateWeeks(); rebuildPool(); nextLayer(true); }).catch(() => { wordBank = {}; rebuildPool(); nextLayer(true); });

function speakTarget() {
  if (soundOn && target) speakEnglish(target.word, { rate: 0.85, interrupt: true });
}
function updateUI() {
  $('ui-layer').textContent = layer;
  $('ui-score').textContent = score;
  $('ui-hp').textContent = hp;
  $('progress-fill').style.width = Math.round((layer / Math.max(1, maxLayer)) * 100) + '%';
}
let toastTimer = null;
function toast(msg, ms = 2200) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
function nextLayer(announceIt = false) {
  if (!pool.length) rebuildPool();
  let cands = pool.filter(w => w.similar);
  if (!cands.length) cands = pool;
  target = cands[Math.floor(Math.random() * cands.length)];
  decoy = pool.find(w => w.word.toLowerCase() === target.similar.toLowerCase());
  if (!decoy) decoy = pool.find(w => w.word.toLowerCase() !== target.word.toLowerCase()) || target;
  lastTargetWord = target.word.toLowerCase();
  $('target-zh').textContent = `「${target.zh || target.chinese}」`;
  $('target-meta').textContent = `${target.gradeName || ''} · ${target.word} vs ${decoy.word}`;
  updateUI();
  if (announceIt) speakTarget();
}

// ---------- 人物（與釣魚王同一人物池）----------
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
const player = new THREE.Group();
player.position.set(0, 1.3, 0);
scene.add(player);
let playerYaw = 0, playerSpeed = 0;
const fisherRig = new THREE.Group(); fisherRig.position.set(0, 0, 0); player.add(fisherRig);
const fisher = new THREE.Group(); fisherRig.add(fisher);
fisher.add(makeExplorerCharacter());
const fisherLoader = new GLTFLoader(); fisherLoader.setMeshoptDecoder(MeshoptDecoder);
let fisherToken = 0;
function setFisherCharacter(id) {
  const token = ++fisherToken;
  while (fisher.children.length) fisher.remove(fisher.children[0]);
  try { localStorage.setItem('lavaCharacter', id); } catch (e) {}
  if (id === 'explorer') { fisher.add(makeExplorerCharacter()); return; }
  if (id === 'bean') {
    const m = makeBeanCharacter('#ff5da2', '01'); normalizeCharacterModel(m); fisher.add(m); return;
  }
  const file = FISHING_CHARACTERS[id];
  if (!file) { fisher.add(makeExplorerCharacter()); return; }
  fisherLoader.load('characters/' + file, gltf => {
    if (token !== fisherToken) return;
    const model = gltf.scene; normalizeCharacterModel(model);
    model.traverse(o => { if (o.isMesh) o.castShadow = true; });
    fisher.add(model);
  }, undefined, () => { if (token === fisherToken) fisher.add(makeExplorerCharacter()); });
}
const charSelectEl = $('char-select');
if (charSelectEl) {
  charSelectEl.addEventListener('change', () => setFisherCharacter(charSelectEl.value));
  try {
    const saved = localStorage.getItem('lavaCharacter');
    if (saved && saved !== 'explorer' && (saved === 'bean' || FISHING_CHARACTERS[saved])) {
      charSelectEl.value = saved; setFisherCharacter(saved);
    }
  } catch (e) {}
}

// ---------- 岩漿上漲迴圈（placeholder，後續接人物碰撞）----------
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  // 岩漿上漲
  lavaY += lavaSpeed * dt;
  lava.position.y = lavaY;
  // 人物重力（若掉進岩漿）
  player.position.y += playerSpeed * dt;
  playerSpeed -= 22 * dt; // 重力
  const groundY = layer * STEP_RISE + 1.3;
  if (player.position.y < groundY) {
    player.position.y = groundY; playerSpeed = 0;
  }
  if (player.position.y < lavaY + 1.3) { hp = 0; toast('💀 掉進岩漿了！'); }
  // 攝影機跟隨人物
  const camYaw = playerYaw;
  camera.position.set(
    Math.sin(camYaw) * 10, 6, Math.cos(camYaw) * 10
  );
  camera.lookAt(player.position.x, player.position.y + 1.2, player.position.z);
  if (multiEnabled) setOwnPlayerPos(player.position.x, player.position.y, player.position.z, playerYaw, layer);
  renderer.render(scene, camera);
}
nextLayer(true);
animate();

// ---------- 輸入控制 ----------
const keys = {};
window.addEventListener('keydown', e => { keys[e.code] = true; });
window.addEventListener('keyup', e => { keys[e.code] = false; });
setInterval(() => {
  if (keys['ArrowLeft'])  playerYaw += 0.1;
  if (keys['ArrowRight']) playerYaw -= 0.1;
  player.rotation.y = playerYaw;
  const move = 0.14;
  if (keys['KeyW'] || keys['ArrowUp']) {
    player.position.x -= Math.sin(playerYaw) * move;
    player.position.z -= Math.cos(playerYaw) * move;
  }
  if (keys['KeyS'] || keys['ArrowDown']) {
    player.position.x += Math.sin(playerYaw) * move;
    player.position.z += Math.cos(playerYaw) * move;
  }
  if (keys['Space'] && playerSpeed === 0) playerSpeed = 6.5;
}, 16);

// ---------- 石板碰撞與下一層 -----------
function currentStairIndex() { return Math.floor(player.position.y / STEP_RISE + 0.5); }
function stonePosition(stairIdx, side) {
  const sg = stairGroups[stairIdx];
  if (!sg) return null;
  const y = stairIdx * STEP_RISE + 0.5;
  const rot = sg.rotation.y;
  const sx = side * 2.1;
  const wx = sg.position.x + sx * Math.cos(rot);
  const wz = sg.position.z + sx * Math.sin(rot);
  return new THREE.Vector3(wx, y, wz);
}
function checkStairLanding() {
  const idx = currentStairIndex();
  if (idx < 0 || idx >= stairGroups.length || idx <= lastScoredLayer) return;
  const sg = stairGroups[idx];
  const p = player.position;
  let landedSide = 0;
  for (const side of [-1, 1]) {
    const sp = stonePosition(idx, side);
    if (!sp) continue;
    const d = Math.hypot(p.x - sp.x, p.z - sp.z);
    if (d < 2.2 && p.y >= idx * STEP_RISE - 0.4 && p.y <= idx * STEP_RISE + 1.0) { landedSide = side; break; }
  }
  if (!landedSide) return;
  lastScoredLayer = idx;
  // 左(-1) = 目標單字，右(1) = 相近錯誤單字
  if (landedSide === -1) {
    layer = Math.max(layer, idx + 1);
    score += 100;
    toast('✅ 踩對 ' + target.word + '！');
    broadcastCatch(target.word, true);
    speakEnglish(target.word, { rate: 0.85, interrupt: true });
    nextLayer(false);
  } else {
    hp--;
    toast('❌ 那是 ' + decoy.word + '！');
    broadcastCatch(decoy.word, false);
    if (hp <= 0) { toast('💀 生命歸零，重新開始'); layer = 0; score = 0; hp = 3; nextLayer(true); }
  }
  updateUI();
}
// 每幀檢查是否踩中石板（在 animate 內呼叫）
let lastStairCheck = 0;
let lastScoredLayer = -1;
const _origAnimate = animate;
animate = function() {
  _origAnimate.call(this);
  const now = performance.now();
  if (now - lastStairCheck > 100) { lastStairCheck = now; checkStairLanding(); }
};

// ---------- 無限塔：隨層數續建石板 ----------
function ensureStairsUpTo(targetLayer) {
  while (stairGroups.length <= targetLayer) {
    const li = stairGroups.length;
    stairGroups.push(makeStair(li));
    maxLayer = li;
  }
}
setInterval(() => { ensureStairsUpTo(layer + 3); }, 500);

