// desert-3d-maze.js — 神殿迷宮（移植自 Downloads/desert-3d-maze.html，素材/玩法照原檔）
// 調整：Three 0.187、移動改 dt 制（原檔為每幀固定步進）、寶石改學習水晶答題（shared wordbank）、新增觸控搖桿。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadDocumentBank } from '../shared/wordbank.js';
import { speakEnglish } from '../shared/utils.js';

// 1. 初始化場景、攝影機與渲染器
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf4a261);
scene.fog = new THREE.FogExp2(0xf4a261, 0.015);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 180);
camera.position.set(0, 18, 16);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

// 光源設置
const ambientLight = new THREE.AmbientLight(0xfff1d0, 0.68);
scene.add(ambientLight);

const sunLight = new THREE.DirectionalLight(0xffe5b4, 1.3);
sunLight.position.set(16, 28, 18);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
const d = 28;
sunLight.shadow.camera.left = -d;
sunLight.shadow.camera.right = d;
sunLight.shadow.camera.top = d;
sunLight.shadow.camera.bottom = -d;
scene.add(sunLight);

function toonMat(color, emissive = 0x000000, emissiveIntensity = 0.2) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.78,
    flatShading: true
  });
}

// 簡易音效（正確/錯誤/通關）
let audioCtx = null;
function beep(freq, dur = 0.15, type = 'sine', vol = 0.15, slideTo = null, delay = 0) {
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
  } catch (e) { /* 無聲降級 */ }
}
const sfxCorrect = () => { beep(660, 0.14, 'triangle', 0.16); beep(880, 0.2, 'sine', 0.14, null, 0.09); };
const sfxWrong = () => beep(180, 0.22, 'sawtooth', 0.12, 110);
const sfxWin = () => [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.3, 'triangle', 0.16, null, i * 0.11));

// 射擊史萊姆：發射光球（朝角色面朝方向），命中牆壁/史萊姆爆開；擊殺 -2 秒
let projectiles = [], bursts = [];
const shotGeo = new THREE.SphereGeometry(0.1, 10, 8);
const shotMat = new THREE.MeshBasicMaterial({ color: 0xffb703 });
const burstGeo = new THREE.SphereGeometry(0.09, 8, 6);
let lastShotAt = 0;
function spawnBurst(x, y, z, colorHex) {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true });
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(burstGeo, mat);
    m.position.set(x, y, z);
    const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 2.5;
    bursts.push({ mesh: m, vx: Math.cos(a) * sp, vy: 2.5 + Math.random() * 2.5, vz: Math.sin(a) * sp, life: 0.55 });
    scene.add(m);
  }
}
function shoot() {
  if (state.won || state.paused) return;
  const now = performance.now();
  if (now - lastShotAt < 350) return;
  lastShotAt = now;
  const rotY = playerGroup.rotation.y;
  const dir = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY));
  const mesh = new THREE.Mesh(shotGeo, shotMat);
  mesh.position.set(playerGroup.position.x + dir.x * 0.7, 0.95, playerGroup.position.z + dir.z * 0.7);
  scene.add(mesh);
  projectiles.push({ mesh, dir, life: 1100 });
  beep(880, 0.08, 'square', 0.1, 440);
}

// 2. 建立卡通沙漠探險家角色與隨身火把光源
const playerGroup = new THREE.Group();
const playerBody = new THREE.Group(); playerGroup.add(playerBody); // 可替換的角色本體（火把固定在 playerGroup 上）
function buildExplorer() {
  const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.25, 8), toonMat(0x2a9d8f));
  cloak.position.y = 0.625;
  cloak.castShadow = true;
  playerBody.add(cloak);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 10), toonMat(0xffddb3));
  head.position.y = 1.4;
  head.castShadow = true;
  playerBody.add(head);

  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.45, 0.25, 8), toonMat(0xe9c46a));
  hat.position.y = 1.66;
  playerBody.add(hat);
}
buildExplorer();

// 火把與點光源
const torchStick = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.7, 6), toonMat(0x6d4c41));
torchStick.position.set(0.55, 0.85, 0.25);
torchStick.rotation.x = 0.3;
playerGroup.add(torchStick);

const torchFlame = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), toonMat(0xffbe0b, 0xff5400, 1.5));
torchFlame.position.set(0.55, 1.22, 0.36);
playerGroup.add(torchFlame);

const torchLight = new THREE.PointLight(0xff9e00, 0, 14);
torchLight.position.set(0.55, 1.5, 0.36);
playerGroup.add(torchLight);

scene.add(playerGroup);

// 3. 迷宮演算法與關卡狀態
const state = {
  level: 1,
  cols: 11,
  rows: 11,
  cellSize: 2.2,
  startTime: 0,
  elapsed: 0,
  gemsCollected: 0,
  totalGems: 0,
  won: false,
  topDownView: false,
  torchMode: false,
  paused: false,
  camYaw: 0, camPitch: 0.88, camDist: 15, // 滑鼠視角：方位/仰角/距離（預設值等同原跟隨位置）
  slowUntil: 0 // 史萊姆碰觸減速結束時間（performance.now 基準）
};

const mazeGroup = new THREE.Group();
scene.add(mazeGroup);

let grid = [];
let wallBoxes = [];
let gems = [];
let slimes = [];
let goalPos = new THREE.Vector3();
let portalRing = null;

// 深度優先搜尋 (Recursive Backtracker) 生成完美迷宮
function generateMazeGrid(cols, rows) {
  const m = Array.from({ length: rows }, () => Array(cols).fill(1)); // 1=牆壁, 0=通道

  function carve(cx, cy) {
    m[cy][cx] = 0;
    const dirs = [
      [0, -2], [2, 0], [0, 2], [-2, 0]
    ].sort(() => Math.random() - 0.5);

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx > 0 && nx < cols - 1 && ny > 0 && ny < rows - 1 && m[ny][nx] === 1) {
        m[cy + dy / 2][cx + dx / 2] = 0;
        carve(nx, ny);
      }
    }
  }

  carve(1, 1);
  m[1][1] = 0;
  m[rows - 2][cols - 2] = 0;
  return m;
}

function gridToWorld(gx, gz) {
  const offsetX = -((state.cols - 1) * state.cellSize) / 2;
  const offsetZ = -((state.rows - 1) * state.cellSize) / 2;
  return new THREE.Vector3(
    offsetX + gx * state.cellSize,
    0,
    offsetZ + gz * state.cellSize
  );
}

// 史萊姆怪（跳躍巡邏綠史萊姆）：通道間隨機選下一格前進，碰到玩家觸發擊退懲罰
function makeSlime() {
  const group = new THREE.Group();
  const bodyG = new THREE.Group(); group.add(bodyG);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.55, 18, 14), toonMat(0x57cc4a, 0x1e6b12, 0.35));
  body.scale.set(1.05, 0.82, 1.0); body.position.y = 0.42; body.castShadow = true; bodyG.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), toonMat(0xb8f7a8, 0x2f8f1f, 0.25));
  belly.scale.set(0.9, 0.62, 0.55); belly.position.set(0, 0.34, 0.3); bodyG.add(belly);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x181828 });
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  [-0.2, 0.2].forEach(ex => {
    const w = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), whiteMat); w.position.set(ex, 0.55, 0.44); bodyG.add(w);
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), eyeMat); e.position.set(ex, 0.56, 0.53); bodyG.add(e);
  });
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 8, 16, Math.PI), eyeMat);
  mouth.position.set(0, 0.38, 0.5); mouth.rotation.z = Math.PI; bodyG.add(mouth);
  return { group, bodyG, target: null, thinkAt: 0, hopPhase: Math.random() * 6, stunUntil: 0, hitCd: 0, cellKey: '' };
}

// 每關主題（循環）：配色＋光源隨關卡變化，火把模式仍會覆蓋為暗色
const LEVEL_THEMES = [
  { name: '☀️ 沙漠神殿', bg: 0xf4a261, fogD: 0.015, floor: 0xe9c46a, wall: 0xd4a373, cap: 0xb07d4f, pyr: 0xe9c46a, rock: 0x9c6644, sun: 0xffe5b4, sunI: 1.3, amb: 0xfff1d0, ambI: 0.68 },
  { name: '🌅 落日峽谷', bg: 0xd95d39, fogD: 0.017, floor: 0xdd8a5a, wall: 0xc1664a, cap: 0xa34d33, pyr: 0xf2b880, rock: 0x7c3f2a, sun: 0xffb27d, sunI: 1.15, amb: 0xffd9b0, ambI: 0.6 },
  { name: '🌴 綠洲叢林', bg: 0x7fb069, fogD: 0.016, floor: 0xb5c48a, wall: 0x8a9a5b, cap: 0x5f7a4d, pyr: 0xe6d28a, rock: 0x6b7a52, sun: 0xe8f5c8, sunI: 1.2, amb: 0xeaf7d8, ambI: 0.62 },
  { name: '❄️ 冰霜神殿', bg: 0xa8dadc, fogD: 0.014, floor: 0xeaf6f6, wall: 0xbcd9e8, cap: 0x8fb8d8, pyr: 0xffffff, rock: 0x7d9bbd, sun: 0xdff4ff, sunI: 1.25, amb: 0xeafcff, ambI: 0.66 },
  { name: '🌙 星空夜殿', bg: 0x1d1b4b, fogD: 0.02, floor: 0x4a4468, wall: 0x6c6490, cap: 0x574f7d, pyr: 0xe9c46a, rock: 0x37315c, sun: 0x9db4ff, sunI: 0.55, amb: 0xb8c4ff, ambI: 0.42 },
  { name: '🌋 熔岩地穴', bg: 0x330f0a, fogD: 0.019, floor: 0x6b3a2a, wall: 0x8a4b32, cap: 0x6e3520, pyr: 0xff9e5e, rock: 0x3d1f16, sun: 0xff8a5e, sunI: 0.95, amb: 0xffc39e, ambI: 0.5 },
];
function themeForLevel(level) { return LEVEL_THEMES[(Math.max(1, level) - 1) % LEVEL_THEMES.length]; }

function buildLevel() {
  while (mazeGroup.children.length > 0) mazeGroup.remove(mazeGroup.children[0]);
  wallBoxes = [];
  gems = [];
  slimes = [];
  for (const p of projectiles) scene.remove(p.mesh);
  projectiles = [];
  for (const b of bursts) scene.remove(b.mesh);
  bursts = [];
  state.kills = 0;
  state.won = false;
  state.paused = false;
  state.gemsCollected = 0;
  state.startTime = performance.now();
  document.getElementById('quiz-overlay').classList.remove('active');

  // 隨關卡擴大迷宮尺寸 (保持奇數)
  const size = Math.min(21, 9 + state.level * 2);
  state.cols = size;
  state.rows = size;
  grid = generateMazeGrid(state.cols, state.rows);

  const totalW = state.cols * state.cellSize;
  const totalD = state.rows * state.cellSize;

  // 本關主題（配色＋光源）
  const th = themeForLevel(state.level);
  state.theme = th;
  if (!state.torchMode) {
    scene.background.setHex(th.bg);
    scene.fog.color.setHex(th.bg);
    scene.fog.density = th.fogD;
    sunLight.color.setHex(th.sun); sunLight.intensity = th.sunI;
    ambientLight.color.setHex(th.amb); ambientLight.intensity = th.ambI;
  }

  // 沙漠沙地地板與浮空岩座
  const floorMesh = new THREE.Mesh(
    new THREE.BoxGeometry(totalW + 2.4, 1.0, totalD + 2.4),
    toonMat(th.floor)
  );
  floorMesh.position.y = -0.5;
  floorMesh.receiveShadow = true;
  mazeGroup.add(floorMesh);

  const baseRock = new THREE.Mesh(
    new THREE.ConeGeometry(Math.max(totalW, totalD) * 0.72, 6.5, 8),
    toonMat(th.rock)
  );
  baseRock.rotation.x = Math.PI;
  baseRock.rotation.y = Math.PI / 8;
  baseRock.position.y = -4.2;
  mazeGroup.add(baseRock);

  // 建立沙岩磚牆、神殿石柱與金字塔角塔
  const wallMat = toonMat(th.wall);
  const capMat = toonMat(th.cap);
  const cs = state.cellSize;

  const openCells = [];

  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const pos = gridToWorld(c, r);
      if (grid[r][c] === 1) {
        const isCorner = (r === 0 || r === state.rows - 1) && (c === 0 || c === state.cols - 1);
        const h = isCorner ? 2.5 : 1.55;

        const wall = new THREE.Mesh(new THREE.BoxGeometry(cs, h, cs), wallMat);
        wall.position.set(pos.x, h / 2, pos.z);
        wall.castShadow = true;
        wall.receiveShadow = true;
        mazeGroup.add(wall);

        // 牆頂裝飾石板或角落小金字塔
        if (isCorner) {
          const pyr = new THREE.Mesh(new THREE.ConeGeometry(cs * 0.72, 1.4, 4), toonMat(th.pyr));
          pyr.position.set(pos.x, h + 0.7, pos.z);
          pyr.rotation.y = Math.PI / 4;
          pyr.castShadow = true;
          mazeGroup.add(pyr);
        } else if ((r + c) % 3 === 0) {
          const cap = new THREE.Mesh(new THREE.BoxGeometry(cs * 1.04, 0.18, cs * 1.04), capMat);
          cap.position.set(pos.x, h + 0.09, pos.z);
          mazeGroup.add(cap);
        }

        // 儲存牆壁 AABB 碰撞箱
        wallBoxes.push({
          minX: pos.x - cs / 2,
          maxX: pos.x + cs / 2,
          minZ: pos.z - cs / 2,
          maxZ: pos.z + cs / 2
        });
      } else {
        if (!(c === 1 && r === 1) && !(c === state.cols - 2 && r === state.rows - 2)) {
          openCells.push({ c, r, pos });
        }
      }
    }
  }

  // 放置玩家至起點 (1, 1)
  const startPos = gridToWorld(1, 1);
  playerGroup.position.set(startPos.x, 0, startPos.z);

  // 放置終點發光神殿傳送門 (cols-2, rows-2)
  goalPos = gridToWorld(state.cols - 2, state.rows - 2);
  const goalBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.85, 0.95, 0.16, 16),
    toonMat(0x2a9d8f, 0x2a9d8f, 0.4)
  );
  goalBase.position.set(goalPos.x, 0.08, goalPos.z);
  mazeGroup.add(goalBase);

  portalRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.65, 0.1, 8, 20),
    toonMat(0x4cc9f0, 0x4cc9f0, 1.2)
  );
  portalRing.position.set(goalPos.x, 1.05, goalPos.z);
  mazeGroup.add(portalRing);

  // 撒下聖甲蟲寶石（學習水晶）：全迷宮均勻散佈——先按 3×3 區域輪流鋪點保證每角落都有，再補滿總數
  const gemTarget = Math.min(openCells.length, Math.max(8, Math.min(36, Math.round(openCells.length / 7))));
  const zoneCols = Math.max(1, Math.ceil(state.cols / 3)), zoneRows = Math.max(1, Math.ceil(state.rows / 3));
  const buckets = new Map();
  for (const cell of openCells) {
    const zk = Math.min(2, Math.floor(cell.c / zoneCols)) + ',' + Math.min(2, Math.floor(cell.r / zoneRows));
    if (!buckets.has(zk)) buckets.set(zk, []);
    buckets.get(zk).push(cell);
  }
  for (const arr of buckets.values()) arr.sort(() => Math.random() - 0.5);
  const bucketList = [...buckets.values()];
  const shuffledCells = [];
  let round = 0;
  while (shuffledCells.length < gemTarget) {
    let progressed = false;
    for (const arr of bucketList) {
      if (round < arr.length && shuffledCells.length < gemTarget) { shuffledCells.push(arr[round]); progressed = true; }
    }
    if (!progressed) break;
    round++;
  }
  shuffledCells.forEach(cell => {
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      toonMat(0x4cc9f0, 0x00b4d8, 0.8)
    );
    gem.position.set(cell.pos.x, 0.75, cell.pos.z);
    gem.castShadow = true;
    mazeGroup.add(gem);
    gems.push({ mesh: gem, collected: false });
  });

  // 放置史萊姆怪（離起點至少 6 格距離，隨關卡增加、上限 6 隻）
  const slimeCells = openCells.filter(cell => Math.abs(cell.c - 1) + Math.abs(cell.r - 1) >= 6)
    .sort(() => Math.random() - 0.5)
    .slice(0, Math.min(6, 1 + state.level));
  for (const cell of slimeCells) {
    const s = makeSlime();
    s.group.position.set(cell.pos.x, 0, cell.pos.z);
    s.cellKey = cell.c + ',' + cell.r;
    mazeGroup.add(s.group);
    slimes.push(s);
  }

  state.totalGems = gems.length;
  const uiTheme = document.getElementById('ui-theme');
  if (uiTheme) uiTheme.textContent = state.theme ? state.theme.name : '';
  document.getElementById('ui-level').textContent = state.level;
  document.getElementById('ui-gems').textContent = 0;
  document.getElementById('ui-total-gems').textContent = state.totalGems;
}

// 4. 圓形角色與矩形牆壁碰撞解決 (支援貼牆滑行)
function resolveMazeCollisions(pos, radius) {
  for (const box of wallBoxes) {
    const closestX = Math.max(box.minX, Math.min(pos.x, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(pos.z, box.maxZ));

    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const overlap = radius - dist;
        pos.x += (dx / dist) * overlap;
        pos.z += (dz / dist) * overlap;
      } else {
        pos.x += radius;
      }
    }
  }
}

// 5. 學習水晶答題（題庫來自 shared/wordbank 的 document/grade*.json）
const FALLBACK_WORDS = [
  { word: 'apple', chinese: '蘋果', phonetic: '/ˈæp.əl/', pos: 'n.', sentence: 'I eat an apple every day.', week: 1 },
  { word: 'school', chinese: '學校', phonetic: '/skuːl/', pos: 'n.', sentence: 'We go to school by bus.', week: 1 },
  { word: 'water', chinese: '水', phonetic: '/ˈwɔː.t̬ɚ/', pos: 'n.', sentence: 'I drink water after sports.', week: 1 },
  { word: 'friend', chinese: '朋友', phonetic: '/frend/', pos: 'n.', sentence: 'My friend helps me.', week: 1 },
  { word: 'summer', chinese: '夏天', phonetic: '/ˈsʌm.ɚ/', pos: 'n.', sentence: 'Summer is hot.', week: 1 },
];
let wordBank = {};
let quizGrade = 3, quizWeek = 'all';
let quizCurrent = null, quizOpenAt = 0, lastQuizWord = '';

const quizGradeSel = document.getElementById('quiz-grade-select');
const quizWeekSel = document.getElementById('quiz-week-select');
function populateQuizWeeks() {
  const prev = quizWeekSel.value;
  const list = wordBank[quizGrade] || [];
  const weeks = [...new Set(list.map(w => w.week).filter(w => w !== undefined && w !== null && w !== ''))].sort((a, b) => Number(a) - Number(b));
  quizWeekSel.innerHTML = '<option value="all">全部週次</option>' + weeks.map(w => `<option value="${w}">第${w}週</option>`).join('');
  quizWeekSel.value = [...quizWeekSel.options].some(o => o.value === prev) ? prev : 'all';
  quizWeek = quizWeekSel.value;
}
quizGradeSel.addEventListener('change', () => { quizGrade = parseInt(quizGradeSel.value, 10) || 3; populateQuizWeeks(); });
quizWeekSel.addEventListener('change', () => { quizWeek = quizWeekSel.value; });
loadDocumentBank().then(bank => { wordBank = bank; populateQuizWeeks(); }).catch(() => { wordBank = {}; populateQuizWeeks(); });

function pickQuizWord() {
  let pool = (wordBank[quizGrade] || []).filter(w => quizWeek === 'all' || String(w.week) === String(quizWeek));
  if (!pool.length) pool = wordBank[quizGrade] || [];
  if (!pool.length) pool = FALLBACK_WORDS;
  let opts = pool.filter(w => w.word.toLowerCase() !== lastQuizWord);
  if (!opts.length) opts = pool;
  const pick = opts[Math.floor(Math.random() * opts.length)];
  lastQuizWord = pick.word.toLowerCase();
  return pick;
}

const quizOverlay = document.getElementById('quiz-overlay');
const quizInput = document.getElementById('quiz-input');
const quizFeedback = document.getElementById('quiz-feedback');
function openQuiz(gem) {
  quizCurrent = { entry: pickQuizWord(), gem };
  state.paused = true;
  quizOpenAt = performance.now();
  const e = quizCurrent.entry;
  document.getElementById('quiz-meaning').textContent = e.chinese;
  document.getElementById('quiz-meta').textContent = `${e.gradeName || ''}${e.pos ? ' · ' + e.pos : ''}${e.phonetic ? ' · ' + e.phonetic : ''}`;
  document.getElementById('quiz-sentence').textContent = e.sentence ? `「${e.sentence}」` : '';
  quizInput.value = '';
  quizFeedback.textContent = '';
  quizOverlay.classList.add('active');
  setTimeout(() => quizInput.focus(), 30);
}
function closeQuiz(correct) {
  if (!quizCurrent) return;
  state.startTime += performance.now() - quizOpenAt; // 答題時間不計入迷宮計時
  state.paused = false;
  quizOverlay.classList.remove('active');
  if (correct) {
    quizCurrent.gem.collected = true;
    quizCurrent.gem.mesh.visible = false;
    state.gemsCollected += 1;
    document.getElementById('ui-gems').textContent = state.gemsCollected;
    sfxCorrect();
  }
  quizCurrent = null;
}
function submitQuiz() {
  if (!quizCurrent) return;
  const ans = quizInput.value.trim().toLowerCase();
  const word = quizCurrent.entry.word.toLowerCase();
  if (ans === word) {
    quizFeedback.textContent = '✅ 答對了！';
    quizFeedback.style.color = '#4ade80';
    setTimeout(() => closeQuiz(true), 260);
  } else if (ans) {
    quizFeedback.textContent = `❌ 正確答案是 ${quizCurrent.entry.word}，看看發音再往前走吧`;
    quizFeedback.style.color = '#f87171';
    sfxWrong();
    setTimeout(() => closeQuiz(false), 650);
  }
}
document.getElementById('quiz-submit-btn').addEventListener('click', submitQuiz);
document.getElementById('quiz-skip-btn').addEventListener('click', () => closeQuiz(false));
document.getElementById('quiz-speak-btn').addEventListener('click', () => { if (quizCurrent) speakEnglish(quizCurrent.entry.word, { rate: 0.85, interrupt: true }); });
quizInput.addEventListener('keydown', (e) => { if (e.code === 'Enter') submitQuiz(); e.stopPropagation(); });

// 角色選擇：探險家（程序）／糖豆人（程序，拼字生存戰造型）／characters/ 資料夾 GLB 人物
const MAZE_CHARACTERS = {
  a: 'a.glb', b: 'b.glb', c: 'c.glb', d: 'd.glb', // 跑酷賽 A–D 角色（同一資料夾共用）
  santa: 'lazarosv-santa-3183.glb',
  snowman: 'u_tt01jp30jo-snowman-4528.glb',
  penguin: 'pixellabs-cute-penguin-5764.glb',
  gingerbread: 'eiacreations-gingerbread-man-6985.glb',
  bear: 'tiny_planet_friends_3d-bear-3100.glb',
  boy: 'tiny_planet_friends_3d-boy-3198.glb',
};
function makeBeanCharacter(colorHex, bibText) {
  const group = new THREE.Group();
  const bodyG = new THREE.Group(); group.add(bodyG);
  const col = new THREE.Color(colorHex);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 0.55, 6, 18), new THREE.MeshStandardMaterial({ color: col, roughness: 0.38 }));
  body.position.y = 0.98; body.castShadow = true; bodyG.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 14), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, transparent: true, opacity: 0.9 }));
  belly.scale.set(0.82, 1.0, 0.55); belly.position.set(0, 0.78, 0.30); bodyG.add(belly);
  const bibCanvas = document.createElement('canvas'); bibCanvas.width = 256; bibCanvas.height = 192;
  const bx = bibCanvas.getContext('2d');
  bx.fillStyle = '#ffffff'; bx.beginPath(); bx.roundRect(10, 10, 236, 172, 30); bx.fill();
  bx.lineWidth = 14; bx.strokeStyle = colorHex; bx.stroke();
  bx.font = '900 88px "Arial Black", Arial, sans-serif'; bx.textAlign = 'center'; bx.textBaseline = 'middle';
  bx.fillStyle = '#26304d'; bx.fillText(bibText, 128, 102);
  const bibTex = new THREE.CanvasTexture(bibCanvas); bibTex.colorSpace = THREE.SRGBColorSpace;
  [false, true].forEach(isBack => {
    const bib = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.4), new THREE.MeshBasicMaterial({ map: bibTex, transparent: true }));
    bib.position.set(0, 0.92, isBack ? -0.515 : 0.545);
    if (isBack) bib.rotation.y = Math.PI;
    bodyG.add(bib);
  });
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 16), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }));
  face.scale.set(1.05, 0.82, 0.5); face.position.set(0, 1.32, 0.38); bodyG.add(face);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x181828 });
  [-0.13, 0.13].forEach(ex => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), eyeMat); e.position.set(ex, 1.36, 0.55); bodyG.add(e); });
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 8, 16, Math.PI), eyeMat);
  mouth.position.set(0, 1.22, 0.555); mouth.rotation.z = Math.PI; bodyG.add(mouth);
  [-1, 1].forEach(side => {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 4, 10), new THREE.MeshStandardMaterial({ color: col, roughness: 0.42 }));
    arm.position.set(side * 0.58, 0.98, 0); arm.rotation.z = side * 0.5; arm.castShadow = true; bodyG.add(arm);
  });
  return group;
}
const charLoader = new GLTFLoader();
charLoader.setMeshoptDecoder(MeshoptDecoder); // characters/ 的 GLB 可能使用 Meshopt 壓縮
let playerCharToken = 0;
function setPlayerCharacter(id) {
  const token = ++playerCharToken;
  while (playerBody.children.length) playerBody.remove(playerBody.children[0]);
  try { localStorage.setItem('desertMazeCharacter', id); } catch (e) {}
  if (id === 'explorer') { buildExplorer(); return; }
  if (id === 'bean') {
    const model = makeBeanCharacter('#ff5da2', '01');
    const bb = new THREE.Box3().setFromObject(model);
    const size = bb.getSize(new THREE.Vector3());
    if (size.y > 0) model.scale.setScalar(1.8 / size.y);
    const sb = new THREE.Box3().setFromObject(model);
    const ctr = sb.getCenter(new THREE.Vector3());
    model.position.set(-ctr.x, -sb.min.y, -ctr.z);
    playerBody.add(model);
    return;
  }
  const file = MAZE_CHARACTERS[id];
  if (!file) { buildExplorer(); return; }
  charLoader.load('characters/' + file, (gltf) => {
    if (token !== playerCharToken) return; // 已切換到別的角色，忽略過期回呼
    const model = gltf.scene;
    const bb = new THREE.Box3().setFromObject(model);
    const size = bb.getSize(new THREE.Vector3());
    if (size.y > 0) model.scale.setScalar(1.8 / size.y); // 正規化到目標高度（比照浮島冒險裝飾載入方式）
    const sb = new THREE.Box3().setFromObject(model);
    const ctr = sb.getCenter(new THREE.Vector3());
    model.position.set(-ctr.x, -sb.min.y, -ctr.z); // 置中貼地
    model.traverse(o => { if (o.isMesh) o.castShadow = true; });
    playerBody.add(model);
  }, undefined, () => { if (token === playerCharToken) buildExplorer(); }); // 載入失敗退回探險家
}
const charSelectEl = document.getElementById('char-select');
if (charSelectEl) {
  charSelectEl.addEventListener('change', () => setPlayerCharacter(charSelectEl.value));
  try {
    const saved = localStorage.getItem('desertMazeCharacter');
    if (saved && saved !== 'explorer' && (saved === 'bean' || MAZE_CHARACTERS[saved])) {
      charSelectEl.value = saved;
      setPlayerCharacter(saved);
    }
  } catch (e) {}
}

// 6. 鍵盤、觸控搖桿與 UI 按鈕控制
const keys = {};
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'Space') e.preventDefault(); // 避免已聚焦的按鈕被空白鍵觸發
  if (e.code === 'Space' || e.code === 'KeyF') shoot();
});
window.addEventListener('keyup', e => { keys[e.code] = false; });

const joyVec = { x: 0, y: 0 };
const joyBase = document.getElementById('joy-base');
const joyKnob = document.getElementById('joy-knob');
let joyPointerId = null;
function joyReset() { joyVec.x = 0; joyVec.y = 0; joyKnob.style.transform = 'translate(0px,0px)'; joyPointerId = null; }
joyBase.addEventListener('pointerdown', e => { joyPointerId = e.pointerId; joyBase.setPointerCapture(e.pointerId); joyMove(e); });
joyBase.addEventListener('pointermove', e => { if (e.pointerId === joyPointerId) joyMove(e); });
joyBase.addEventListener('pointerup', joyReset);
joyBase.addEventListener('pointercancel', joyReset);
document.getElementById('shoot-btn')?.addEventListener('pointerdown', e => { e.preventDefault(); shoot(); });
function joyMove(e) {
  const r = joyBase.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2);
  let dy = e.clientY - (r.top + r.height / 2);
  const max = r.width / 2 - 6;
  const len = Math.hypot(dx, dy);
  if (len > max) { dx = dx / len * max; dy = dy / len * max; }
  joyKnob.style.transform = `translate(${dx}px,${dy}px)`;
  joyVec.x = dx / max; joyVec.y = dy / max;
}

document.getElementById('btn-new').addEventListener('click', () => {
  document.getElementById('win-overlay').classList.remove('active');
  buildLevel();
});

document.getElementById('btn-next').addEventListener('click', () => {
  state.level += 1;
  document.getElementById('win-overlay').classList.remove('active');
  buildLevel();
});

document.getElementById('btn-cam').addEventListener('click', () => {
  state.topDownView = !state.topDownView;
});

document.getElementById('btn-torch').addEventListener('click', () => {
  state.torchMode = !state.torchMode;
  if (state.torchMode) {
    scene.background.setHex(0x140d07);
    scene.fog.color.setHex(0x140d07);
    ambientLight.intensity = 0.14;
    sunLight.intensity = 0.18;
    torchLight.intensity = 3.2;
  } else {
    const th = state.theme || LEVEL_THEMES[0]; // 回到本關主題色（非固定沙漠色）
    scene.background.setHex(th.bg);
    scene.fog.color.setHex(th.bg);
    scene.fog.density = th.fogD;
    ambientLight.color.setHex(th.amb);
    ambientLight.intensity = th.ambI;
    sunLight.color.setHex(th.sun);
    sunLight.intensity = th.sunI;
    torchLight.intensity = 0;
  }
});

// 滑鼠視角：拖曳旋轉（方位＋仰角）、滾輪調整遠近（只綁 canvas，不影響 HUD/搖桿）
let camDrag = null;
renderer.domElement.addEventListener('pointerdown', e => {
  camDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() };
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) {}
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!camDrag || e.pointerId !== camDrag.id) return;
  const dx = e.clientX - camDrag.x, dy = e.clientY - camDrag.y;
  camDrag.x = e.clientX; camDrag.y = e.clientY;
  state.camYaw -= dx * 0.005;
  state.camPitch = Math.min(1.35, Math.max(0.18, state.camPitch + dy * 0.004));
});
const endCamDrag = e => {
  if (!camDrag || e.pointerId !== camDrag.id) return;
  const moved = Math.hypot(e.clientX - camDrag.x0, e.clientY - camDrag.y0);
  const dur = performance.now() - camDrag.t0;
  camDrag = null;
  if (moved < 6 && dur < 400) shoot(); // 點擊（非拖曳）= 朝面朝方向射擊
};
renderer.domElement.addEventListener('pointerup', endCamDrag);
renderer.domElement.addEventListener('pointercancel', endCamDrag);
renderer.domElement.addEventListener('wheel', e => {
  e.preventDefault();
  state.camDist = Math.min(34, Math.max(6, state.camDist * (e.deltaY > 0 ? 1.09 : 0.92)));
}, { passive: false });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// 7. 主動畫迴圈
const clock = new THREE.Clock();
const _dir = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _topCam = new THREE.Vector3();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (state.torchMode) torchLight.intensity = 3.1 + Math.sin(now * 0.03) * 0.35 + Math.sin(now * 0.11) * 0.2; // 火把閃爍
  if (state.torchMode) torchFlame.scale.setScalar(1 + Math.sin(now * 0.02) * 0.18);

  if (!state.won) {
    if (!state.paused) {
      state.elapsed = ((now - state.startTime) / 1000).toFixed(1);
      document.getElementById('ui-time').textContent = state.elapsed;

      let moveX = joyVec.x, moveZ = joyVec.y;
      if (keys['KeyW'] || keys['ArrowUp']) moveZ -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) moveZ += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) moveX -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) moveX += 1;

      _dir.set(moveX, 0, moveZ);
      if (_dir.lengthSq() > 0.001) {
        if (_dir.lengthSq() > 1) _dir.normalize();
        const speed = 7.5 * dt * (now < state.slowUntil ? 0.45 : 1); // 史萊姆碰觸後短暫減速 // 原檔 0.125/幀 ≈ 60fps 下 7.5/s，改 dt 制避免不同刷新率變速
        playerGroup.position.addScaledVector(_dir, speed);
        resolveMazeCollisions(playerGroup.position, 0.48);

        // 角色平滑轉向移動方向與微幅上下彈跳
        const targetAngle = Math.atan2(_dir.x, _dir.z);
        playerGroup.rotation.y = targetAngle;
        playerGroup.position.y = Math.abs(Math.sin(now * 0.014)) * 0.12;
      } else {
        playerGroup.position.y = 0;
      }

      // 檢查寶石收集（碰到 → 學習水晶答題）
      for (const g of gems) {
        if (g.collected) continue;
        g.mesh.rotation.y += 0.04;
        g.mesh.position.y = 0.75 + Math.sin(now * 0.005) * 0.12;

        const dx = playerGroup.position.x - g.mesh.position.x;
        const dz = playerGroup.position.z - g.mesh.position.z;
        if (dx * dx + dz * dz < 0.85 * 0.85) {
          openQuiz(g);
          break;
        }
      }

      // 史萊姆怪：跳躍巡邏 + 碰觸懲罰
      for (const s of slimes) {
        if (s.dead) continue;
        s.hopPhase += dt * 7;
        const hop = Math.abs(Math.sin(s.hopPhase));
        s.group.position.y = hop * 0.26;
        const sy = 0.8 + hop * 0.2, sxz = 1 + (1 - hop) * 0.1;
        s.bodyG.scale.set(sxz, sy, sxz);
        if (now < s.stunUntil) continue;
        const sp = s.group.position;
        if (!s.target || Math.hypot(s.target.x - sp.x, s.target.z - sp.z) < 0.45 || now > s.thinkAt) {
          const cs = state.cellSize;
          const offX = -((state.cols - 1) * cs) / 2, offZ = -((state.rows - 1) * cs) / 2;
          const gx = Math.round((sp.x - offX) / cs), gz = Math.round((sp.z - offZ) / cs);
          const neighbors = [];
          for (const [dx, dz] of [[0,-1],[1,0],[0,1],[-1,0]]) {
            const nx = gx + dx, nz = gz + dz;
            if (nx < 0 || nz < 0 || nx >= state.cols || nz >= state.rows || grid[nz][nx] === 1) continue;
            neighbors.push({ x: offX + nx * cs, z: offZ + nz * cs, key: nx + ',' + nz });
          }
          const fresh = neighbors.filter(n => n.key !== s.cellKey); // 避免立刻回頭
          const pool = fresh.length ? fresh : neighbors; // 死路才允許回頭
          if (pool.length) { const pick = pool[Math.floor(Math.random() * pool.length)]; s.target = pick; s.cellKey = pick.key; }
          else s.target = null;
          s.thinkAt = now + 2600 + Math.random() * 1600;
        }
        if (s.target) {
          const dx = s.target.x - sp.x, dz = s.target.z - sp.z;
          const dd = Math.hypot(dx, dz);
          if (dd > 0.05) {
            sp.x += dx / dd * 2.3 * dt; sp.z += dz / dd * 2.3 * dt;
            s.group.rotation.y = Math.atan2(dx, dz);
          }
          resolveMazeCollisions(sp, 0.5);
        }
        // 碰觸玩家：擊退 + 減速 + 時間 +3 秒，史萊姆自身昏迷片刻
        if (now > s.hitCd) {
          const pdx = playerGroup.position.x - sp.x, pdz = playerGroup.position.z - sp.z;
          const pd = Math.hypot(pdx, pdz);
          if (pd < 0.95 && pd > 0.001) {
            s.hitCd = now + 1400; s.stunUntil = now + 700;
            playerGroup.position.x += pdx / pd * 1.5;
            playerGroup.position.z += pdz / pd * 1.5;
            resolveMazeCollisions(playerGroup.position, 0.48);
            state.slowUntil = now + 850;
            state.startTime -= 3000; // 計時懲罰 +3 秒
            beep(140, 0.22, 'sawtooth', 0.16, 70);
            const timeEl = document.getElementById('ui-time');
            timeEl.style.color = '#f87171';
            setTimeout(() => { timeEl.style.color = ''; }, 700);
          }
        }
      }

      // 射擊光球飛行與命中（牆壁格判定）
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.life -= dt * 1000;
        p.mesh.position.addScaledVector(p.dir, 15 * dt);
        const px = p.mesh.position.x, pz = p.mesh.position.z;
        let dead = p.life <= 0;
        if (!dead) {
          const cs = state.cellSize;
          const offX = -((state.cols - 1) * cs) / 2, offZ = -((state.rows - 1) * cs) / 2;
          const gx = Math.round((px - offX) / cs), gz = Math.round((pz - offZ) / cs);
          if (gx < 0 || gz < 0 || gx >= state.cols || gz >= state.rows || grid[gz][gx] === 1) {
            dead = true;
            spawnBurst(px, 0.95, pz, 0xffd166);
          }
        }
        if (!dead) {
          for (const s of slimes) {
            if (s.dead) continue;
            const dx = s.group.position.x - px, dz = s.group.position.z - pz;
            if (dx * dx + dz * dz < 0.75 * 0.75) {
              s.dead = true; s.group.visible = false;
              spawnBurst(s.group.position.x, 0.6, s.group.position.z, 0x57cc4a);
              beep(220, 0.18, 'triangle', 0.16, 60);
              state.startTime += 2000; // 擊殺獎勵 -2 秒
              state.kills = (state.kills || 0) + 1;
              dead = true;
              break;
            }
          }
        }
        if (dead) { scene.remove(p.mesh); projectiles.splice(i, 1); }
      }
      // 爆開粒子（重力彈跳、逐漸縮小）
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.life -= dt;
        b.vy -= 9 * dt;
        b.mesh.position.x += b.vx * dt; b.mesh.position.y += b.vy * dt; b.mesh.position.z += b.vz * dt;
        if (b.mesh.position.y < 0.08) { b.mesh.position.y = 0.08; b.vy *= -0.4; }
        b.mesh.scale.setScalar(Math.max(0.01, b.life / 0.55));
        if (b.life <= 0) { scene.remove(b.mesh); b.mesh.material.dispose(); bursts.splice(i, 1); }
      }

      // 檢查是否抵達終點傳送門
      const gx = playerGroup.position.x - goalPos.x;
      const gz = playerGroup.position.z - goalPos.z;
      if (gx * gx + gz * gz < 0.95 * 0.95) {
        state.won = true;
        sfxWin();
        document.getElementById('win-summary').textContent =
          `通關時間：${state.elapsed} 秒 ｜ 答對寶石：${state.gemsCollected} / ${state.totalGems} ｜ 擊殺史萊姆：${state.kills || 0}`;
        document.getElementById('win-overlay').classList.add('active');
      }
    }
  }

  if (portalRing) {
    portalRing.rotation.y += 0.03;
  }

  // 攝影機視角切換 (第三人稱斜角跟隨 vs 全景俯瞰)，兩者皆可滑鼠旋轉/縮放
  if (state.topDownView) {
    const scale = state.camDist / 15;
    const height = state.cols * 2.15 * scale;
    const zoff = 4.5 * scale;
    _topCam.set(Math.sin(state.camYaw) * zoff, height, Math.cos(state.camYaw) * zoff);
    camera.position.lerp(_topCam, 0.08);
    camera.lookAt(0, 0, 0);
  } else {
    const cp = Math.cos(state.camPitch), sp = Math.sin(state.camPitch);
    _camTarget.set(
      playerGroup.position.x + Math.sin(state.camYaw) * cp * state.camDist,
      Math.max(1.2, sp * state.camDist),
      playerGroup.position.z + Math.cos(state.camYaw) * cp * state.camDist
    );
    camera.position.lerp(_camTarget, 0.12);
    camera.lookAt(playerGroup.position.x, 0.6, playerGroup.position.z);
  }

  renderer.render(scene, camera);
}

buildLevel();
requestAnimationFrame(animate);
