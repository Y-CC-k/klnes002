// magic-cube.js — 魔方遊戲教室（2×2×1 / 2×2×2 / 3×3×1 / 3×3×2 / 3×3×3）
// 通用轉動引擎：切片轉動（橫截面為正方形才合法）＋平面方塊旋轉/整列滑動；含跟做教學與自由計時練習。
import * as THREE from 'three';

// ---------- 關卡定義 ----------
const mvS = (ax, sl, dir) => ({ t: 's', ax, sl, dir });
const mvB = (cx, cy, dir) => ({ t: 'b', cx, cy, dir });
const mvH = (kind, idx, dir) => ({ t: 'h', kind, idx, dir });
const STAGES = [
  { id: '221', name: '2×2×1', w: 2, h: 2, d: 1, desc: '扁扁的四格磚：四種顏色各就各位。可用整列/整欄滑動與 2×2 方塊旋轉。', seq: [mvH('row', 0, 1), mvB(0, 0, -1), mvH('col', 1, 1)] },
  { id: '222', name: '2×2×2', w: 2, h: 2, d: 2, desc: '迷你魔方：每一面都是一片顏色。先學會轉前面（F）、右面（R）、上面（U）！', seq: [mvS('z', 1, -1), mvS('x', 1, -1)] },
  { id: '331', name: '3×3×1', w: 3, h: 3, d: 1, desc: '九格平面圖：用 2×2 方塊旋轉和整列滑行，把九種顏色排回圖案（數字是它們的家）。', seq: [mvB(0, 0, -1), mvH('row', 1, 1), mvB(1, 1, 1)] },
  { id: '332', name: '3×3×2', w: 3, h: 3, d: 2, desc: '長方體魔方：只有前面與後面的方向可以轉（側面轉了形狀會對不齊）。讓每一面變成單一顏色！', seq: [mvS('z', 1, -1), mvS('z', 0, 1)] },
  { id: '333', name: '3×3×3', w: 3, h: 3, d: 3, desc: '標準三階魔方：挑戰讓六個面都變成單一顏色！', seq: [mvS('x', 2, -1), mvS('y', 2, -1), mvS('z', 2, -1)] },
];
const FACE_DEFS = [ // BoxGeometry 材料順序 [+x,-x,+y,-y,+z,-z]
  { k: 'px', c: 0xe63946 }, { k: 'nx', c: 0xfb8500 }, { k: 'py', c: 0xf8f9fa },
  { k: 'ny', c: 0xffd60a }, { k: 'pz', c: 0x2dc653 }, { k: 'nz', c: 0x4361ee },
];
const INNER = 0x23232e;
const FLAT_COLORS = ['#ef476f','#ffd166','#06d6a0','#118ab2','#9b5de5','#f15bb5','#00c2a8','#fee440','#ff8500'];

// ---------- 場景 ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141824);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 300);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
scene.add(new THREE.AmbientLight(0xffffff, 0.75));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.castShadow = true;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xbfd4ff, 0.5);
fill.position.set(-8, 4, -6);
scene.add(fill);
let ground = null;

// 簡單音效
let audioCtx = null;
function beep(freq, dur = 0.12, type = 'sine', vol = 0.12) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t0); o.stop(t0 + dur + 0.02); 
  } catch (e) {}
}
const sfxMove = () => beep(500, 0.07, 'triangle', 0.1);
const sfxWin = () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.25, 'triangle', 0.14), i * 100));

// ---------- 狀態 ----------
let W = 2, H = 2, D = 1, stage = STAGES[0];
let pieces = [];
let mode = 'guided'; // guided | free
let steps = [], stepIdx = 0;
let history = [];
let busy = false;
let wonRound = false;
let timerStart = 0, timerRun = false;
let hlPieces = [];
const orbit = { yaw: 0.7, pitch: 0.62, dist: 10 };
// 仰角以 2π 取餘：連續同方向拖曳可一直繞圈、不會卡在上限（sin/cos 週期性，接縫無感）
const wrapPitch = p => ((p % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
const _qYaw = new THREE.Quaternion(), _qTilt = new THREE.Quaternion();
const _X_AXIS = new THREE.Vector3(1, 0, 0), _Y_AXIS = new THREE.Vector3(0, 1, 0);
let dragOrbitOnly = true; // 預設拖曳 = 手動旋轉視角（含上下翻轉）；切換為轉層模式後才在魔方表面拖曳轉層
const activePointers = new Map();
let pinchState = null;
const tweens = [];
const pieceGeo = new THREE.BoxGeometry(0.94, 0.94, 0.94);
const progress = (() => { try { return JSON.parse(localStorage.getItem('magicCubeProgressV1') || '{}'); } catch (e) { return {}; } })();
function saveProgress() { try { localStorage.setItem('magicCubeProgressV1', JSON.stringify(progress)); } catch (e) {} }

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const centerOf = i => i; // placeholder replaced below by cellCenter
function cellCenter(ix, iy, iz) { return new THREE.Vector3(ix - (W - 1) / 2, iy - (H - 1) / 2, iz - (D - 1) / 2); }
function isFlat() { return D === 1; }

// ---------- 合法步定義 ----------
function legalMoves() {
  const ms = [];
  if (W === H) for (let k = 0; k < D; k++) ms.push(mvS('z', k, 1), mvS('z', k, -1));
  if (H === D) for (let k = 0; k < W; k++) ms.push(mvS('x', k, 1), mvS('x', k, -1));
  if (W === D) for (let k = 0; k < H; k++) ms.push(mvS('y', k, 1), mvS('y', k, -1));
  if (isFlat()) {
    for (let cx = 0; cx < W - 1; cx++) for (let cy = 0; cy < H - 1; cy++) ms.push(mvB(cx, cy, 1), mvB(cx, cy, -1));
    for (let r = 0; r < H; r++) ms.push(mvH('row', r, 1), mvH('row', r, -1));
    for (let c = 0; c < W; c++) ms.push(mvH('col', c, 1), mvH('col', c, -1));
  }
  return ms;
}
function moveKey(m) {
  if (m.t === 's') return `s:${m.ax}:${m.sl}:${m.dir}`;
  if (m.t === 'b') return `b:${m.cx},${m.cy}:${m.dir}`;
  return `h:${m.kind}:${m.idx}:${m.dir}`;
}
const moveEq = (a, b) => moveKey(a) === moveKey(b);
function invertMove(m) {
  if (m.t === 's') return mvS(m.ax, m.sl, -m.dir);
  if (m.t === 'b') return mvB(m.cx, m.cy, -m.dir);
  return mvH(m.kind, m.idx, -m.dir);
}
function piecesOf(m) {
  if (m.t === 's') return pieces.filter(p => m.ax === 'x' ? p.ix === m.sl : m.ax === 'y' ? p.iy === m.sl : p.iz === m.sl);
  if (m.t === 'b') return pieces.filter(p => p.ix >= m.cx && p.ix <= m.cx + 1 && p.iy >= m.cy && p.iy <= m.cy + 1);
  return pieces.filter(p => m.kind === 'row' ? p.iy === m.idx : p.ix === m.idx);
}

// ---------- 建構 ----------
function flatNumberTexture(num, colorCss) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = colorCss; x.fillRect(0, 0, 128, 128);
  x.font = '900 64px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 10; x.strokeStyle = 'rgba(0,0,0,.45)'; x.strokeText(String(num), 64, 68);
  x.fillStyle = '#ffffff'; x.fillText(String(num), 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function buildStage(st) {
  stage = st; W = st.w; H = st.h; D = st.d;
  for (const p of pieces) {
    scene.remove(p.mesh);
    p.mesh.material.forEach(mt => { if (mt.map) mt.map.dispose(); mt.dispose(); });
  }
  pieces = [];
  tweens.length = 0; busy = false; hlPieces = [];
  const flat = isFlat();
  for (let iy = 0; iy < H; iy++) for (let ix = 0; ix < W; ix++) for (let iz = 0; iz < D; iz++) {
    const faceColors = [];
    const mats = FACE_DEFS.map((fd, k) => {
      let col = INNER;
      if (fd.k === 'px' && ix === W - 1) col = fd.c;
      if (fd.k === 'nx' && ix === 0) col = fd.c;
      if (fd.k === 'py' && iy === H - 1) col = fd.c;
      if (fd.k === 'ny' && iy === 0) col = fd.c;
      if (fd.k === 'pz' && iz === D - 1) col = fd.c;
      if (fd.k === 'nz' && iz === 0) col = fd.c;
      faceColors.push(col);
      return new THREE.MeshStandardMaterial({ color: col, roughness: 0.42, metalness: 0.05 });
    });
    if (flat) {
      const homeIdx = (H - 1 - iy) * W + ix; // 由上往下數的格號
      const css = FLAT_COLORS[homeIdx % FLAT_COLORS.length];
      mats[4].map = flatNumberTexture(homeIdx + 1, css);
      mats[4].color.setHex(0xffffff);
      mats[4].needsUpdate = true;
      mats[5].color.set(css).multiplyScalar(0.55);
      faceColors[4] = new THREE.Color(css).getHex();
      faceColors[5] = faceColors[4];
    }
    const mesh = new THREE.Mesh(pieceGeo, mats);
    mesh.position.copy(cellCenter(ix, iy, iz));
    mesh.castShadow = true; mesh.receiveShadow = true;
    const piece = { mesh, ix, iy, iz, hx: ix, hy: iy, hz: iz, faceColors };
    mesh.userData.piece = piece;
    scene.add(mesh);
    pieces.push(piece);
  }
  // 地面與燈光範圍依尺寸
  if (ground) { scene.remove(ground); ground.geometry.dispose(); }
  const maxDim = Math.max(W, H, D);
  ground = new THREE.Mesh(new THREE.CircleGeometry(maxDim * 1.35, 40), new THREE.ShadowMaterial({ opacity: 0.28 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -H / 2 - 0.02;
  ground.receiveShadow = true;
  scene.add(ground);
  sun.position.set(maxDim * 1.4, maxDim * 2.0, maxDim * 0.9);
  const sc = sun.shadow.camera;
  sc.left = -maxDim; sc.right = maxDim; sc.top = maxDim; sc.bottom = -maxDim; sc.far = maxDim * 6;
  sc.updateProjectionMatrix();
  orbit.dist = clamp(maxDim * 3.4, 8, 26);
  orbit.yaw = 0.7; orbit.pitch = 0.62;
  $('stage-desc').textContent = st.desc;
  $('ui-best').textContent = progress[st.id]?.bestSec != null ? progress[st.id].bestSec.toFixed(1) + 's' : '--';
  renderTabs(); renderMoveButtons();
}

// ---------- 轉動執行 ----------
function snapPiece(p) {
  p.ix = Math.round(p.mesh.position.x + (W - 1) / 2);
  p.iy = Math.round(p.mesh.position.y + (H - 1) / 2);
  p.iz = Math.round(p.mesh.position.z + (D - 1) / 2);
  p.mesh.position.copy(cellCenter(p.ix, p.iy, p.iz));
  const m4 = new THREE.Matrix4().makeRotationFromQuaternion(p.mesh.quaternion);
  const e = m4.elements;
  for (let i = 0; i < 16; i++) e[i] = Math.round(e[i]);
  p.mesh.quaternion.setFromRotationMatrix(m4);
}
const AXIS_VEC = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
function rotateInstant(list, point, axis, angle) {
  const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
  for (const p of list) {
    p.mesh.position.sub(point).applyAxisAngle(axis, angle).add(point);
    p.mesh.quaternion.premultiply(q);
  }
  list.forEach(snapPiece);
}
function addTween(dur, onUpdate, onDone) { tweens.push({ t: 0, dur, onUpdate, onDone }); }
function moveGeometry(m) {
  // 回傳 {list, point, axis, angle}
  const list = piecesOf(m);
  if (m.t === 's') return { list, point: new THREE.Vector3(0, 0, 0), axis: AXIS_VEC[m.ax], angle: m.dir * Math.PI / 2 };
  const cx = ((m.cx - (W - 1) / 2) + (m.cx + 1 - (W - 1) / 2)) / 2;
  const cy = ((m.cy - (H - 1) / 2) + (m.cy + 1 - (H - 1) / 2)) / 2;
  return { list, point: new THREE.Vector3(cx, cy, 0), axis: AXIS_VEC.z, angle: m.dir * Math.PI / 2 };
}
function shiftTargets(m) {
  const map = new Map();
  for (const p of piecesOf(m)) {
    let nx = p.ix, ny = p.iy;
    if (m.kind === 'row') nx = ((p.ix + m.dir) % W + W) % W;
    else ny = m.dir > 0 ? ((p.iy - 1 + H) % H) : ((p.iy + 1) % H); // col dir+1 = 向下（-Y）
    map.set(p, { x: nx, y: ny });
  }
  return map;
}
function performMoveRaw(m, instant, onDone) {
  if (m.t === 'h') {
    const targets = shiftTargets(m);
    const list = [...targets.keys()];
    if (instant) {
      for (const p of list) { const t = targets.get(p); p.mesh.position.copy(cellCenter(t.x, t.y, p.iz)); }
      list.forEach(snapPiece);
      if (onDone) onDone();
      return;
    }
    busy = true;
    const starts = list.map(p => p.mesh.position.clone());
    const ends = list.map(p => { const t = targets.get(p); return cellCenter(t.x, t.y, p.iz); });
    addTween(0.22, k => {
      list.forEach((p, i) => p.mesh.position.lerpVectors(starts[i], ends[i], k));
    }, () => { list.forEach(snapPiece); busy = false; if (onDone) onDone(); });
    return;
  }
  const g = moveGeometry(m);
  if (instant) {
    rotateInstant(g.list, g.point, g.axis, g.angle);
    if (onDone) onDone();
    return;
  }
  busy = true;
  const pivot = new THREE.Group();
  pivot.position.copy(g.point);
  scene.add(pivot);
  pivot.updateMatrixWorld(true);
  for (const p of g.list) pivot.attach(p.mesh);
  addTween(0.2, k => {
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    pivot.quaternion.setFromAxisAngle(g.axis, g.angle * e);
  }, () => {
    pivot.updateMatrixWorld(true);
    for (const p of g.list) scene.attach(p.mesh);
    scene.remove(pivot);
    g.list.forEach(snapPiece);
    busy = false;
    if (onDone) onDone();
  });
}

// ---------- 解題判定 ----------
const FACE_NORMALS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
function isSolved() {
  if (isFlat()) return pieces.every(p => p.ix === p.hx && p.iy === p.hy && p.iz === p.hz);
  const byDir = new Map();
  const v = new THREE.Vector3();
  for (const p of pieces) {
    for (let k = 0; k < 6; k++) {
      const col = p.faceColors[k];
      if (col === INNER) continue;
      v.set(FACE_NORMALS[k][0], FACE_NORMALS[k][1], FACE_NORMALS[k][2]).applyQuaternion(p.mesh.quaternion);
      const ax = Math.abs(v.x) > 0.5 ? 'x' : Math.abs(v.y) > 0.5 ? 'y' : 'z';
      const key = ax + (v[ax] > 0 ? '+' : '-');
      if (!byDir.has(key)) byDir.set(key, new Set());
      byDir.get(key).add(col);
    }
  }
  return byDir.size === 6 && [...byDir.values()].every(s => s.size === 1);
}

// ---------- 說明文字 ----------
function faceNameOf(m) {
  if (m.ax === 'z') return m.sl === D - 1 ? '前面' : m.sl === 0 ? '後面' : '前後中間層';
  if (m.ax === 'x') return m.sl === W - 1 ? '右面' : m.sl === 0 ? '左面' : '左右中間層';
  return m.sl === H - 1 ? '上面' : m.sl === 0 ? '下面' : '上下中間層';
}
function describeMove(m) {
  if (m.t === 's') {
    const maxIdx = m.ax === 'x' ? W - 1 : m.ax === 'y' ? H - 1 : D - 1;
    const isMax = m.sl === maxIdx, isMin = m.sl === 0;
    const cw = isMax ? m.dir < 0 : isMin ? m.dir > 0 : null;
    const dirText = cw === null ? (m.dir > 0 ? '逆時針轉' : '順時針轉') : cw ? '順時針轉' : '逆時針轉';
    return `把${faceNameOf(m)}${dirText} 90°`;
  }
  if (m.t === 'b') {
    const vert = m.cy === H - 2 ? '上' : m.cy === 0 ? '下' : '中';
    const horiz = m.cx === 0 ? '左' : m.cx === W - 2 ? '右' : '中';
    return `把${vert}${horiz}的 2×2 方塊${m.dir > 0 ? '逆時針' : '順時針'}轉 90°`;
  }
  if (m.kind === 'row') return `把由下往上第 ${m.idx + 1} 列${m.dir > 0 ? '向右' : '向左'}滑一格`;
  return `把由左往右第 ${m.idx + 1} 欄${m.dir > 0 ? '向下' : '向上'}滑一格`;
}
function moveLabel(m) {
  if (m.t === 's') {
    const maxIdx = m.ax === 'x' ? W - 1 : m.ax === 'y' ? H - 1 : D - 1;
    const isMax = m.sl === maxIdx, isMin = m.sl === 0;
    const letter = m.ax === 'z' ? (isMax ? 'F' : isMin ? 'B' : 'Z中') : m.ax === 'x' ? (isMax ? 'R' : isMin ? 'L' : 'X中') : (isMax ? 'U' : isMin ? 'D' : 'Y中');
    if (!isMax && !isMin) return letter + (m.dir > 0 ? '↺' : '↻');
    const prime = (isMax && m.dir > 0) || (isMin && m.dir < 0);
    return letter + (prime ? "'" : '');
  }
  if (m.t === 'b') {
    const vert = m.cy === H - 2 ? '上' : m.cy === 0 ? '下' : '中';
    const horiz = m.cx === 0 ? '左' : m.cx === W - 2 ? '右' : '中';
    return `方塊${vert}${horiz}${m.dir > 0 ? '↺' : '↻'}`;
  }
  return m.kind === 'row' ? `列${m.idx + 1}${m.dir > 0 ? '→' : '←'}` : `欄${m.idx + 1}${m.dir > 0 ? '↓' : '↑'}`;
}

// ---------- 高亮 ----------
function setHighlight(list) {
  clearHighlight();
  hlPieces = list || [];
  for (const p of hlPieces) for (const mt of p.mesh.material) mt.emissive.setHex(0xff9f1c);
}
function clearHighlight() {
  for (const p of hlPieces) for (const mt of p.mesh.material) mt.emissiveIntensity = 0;
  hlPieces = [];
}

// ---------- 模式流程 ----------
function startTimer() { timerStart = performance.now(); timerRun = true; }
function elapsedSec() { return timerRun ? (performance.now() - timerStart) / 1000 : 0; }
function updateStats() { $('ui-moves').textContent = history.length; }
function showStep() {
  clearHighlight();
  const box = $('guide-box');
  if (mode !== 'guided' || stepIdx >= steps.length) { box.classList.remove('show'); renderMoveButtons(); return; }
  box.classList.add('show');
  $('guide-step').textContent = `第 ${stepIdx + 1} 步 / 共 ${steps.length} 步`;
  $('guide-text').textContent = describeMove(steps[stepIdx]) + '（亮起的那層就是它，也可按下方亮起的按鈕）';
  setHighlight(piecesOf(steps[stepIdx]));
  renderMoveButtons();
}
function checkWin() {
  if (wonRound || !isSolved()) return;
  wonRound = true;
  clearHighlight();
  sfxWin();
  const secs = mode === 'free' ? elapsedSec() : 0;
  const entry = progress[stage.id] || {};
  entry.done = true;
  if (mode === 'free' && secs > 0 && (entry.bestSec == null || secs < entry.bestSec)) entry.bestSec = Math.round(secs * 10) / 10;
  progress[stage.id] = entry;
  saveProgress();
  if (entry.bestSec != null) $('ui-best').textContent = entry.bestSec.toFixed(1) + 's';
  renderTabs();
  $('win-title').textContent = mode === 'guided' ? '🎓 跟做完成！' : '🏆 完成！';
  $('win-summary').textContent = mode === 'guided'
    ? `你照著步驟把 ${stage.name} 還原了！可以挑戰下一關或自由練習搶時間。`
    : `用時 ${secs.toFixed(1)} 秒 · 步數 ${history.length}${entry.bestSec != null ? ` · 最佳 ${entry.bestSec.toFixed(1)} 秒` : ''}`;
  const idx = STAGES.indexOf(stage);
  $('btn-win-next').style.display = idx < STAGES.length - 1 ? '' : 'none';
  $('win-overlay').classList.add('active');
}
function playerMove(m) {
  if (busy || wonRound) return;
  if (mode === 'free' && !timerRun) startTimer();
  performMoveRaw(m, false, () => {
    history.push(m);
    sfxMove();
    updateStats();
    if (mode === 'guided' && stepIdx < steps.length && moveEq(m, steps[stepIdx])) {
      stepIdx++;
      showStep();
    }
    checkWin();
  });
}
function applyScramble(list) {
  for (const m of list) performMoveRaw(m, true, null);
}
function loadStage(st, md) {
  buildStage(st);
  history = [];
  wonRound = false;
  timerRun = false;
  timerStart = performance.now();
  $('ui-time').textContent = '0.0';
  $('win-overlay').classList.remove('active');
  mode = md;
  if (md === 'guided') {
    applyScramble(st.seq);
    steps = st.seq.slice().reverse().map(invertMove);
    stepIdx = 0;
    startTimer();
    showStep();
  } else {
    steps = []; stepIdx = 0;
    const all = legalMoves();
    const n = 8 + STAGES.indexOf(st) * 3;
    const seq = [];
    let prev = null;
    for (let i = 0; i < n; i++) {
      let cand = all.filter(x => !prev || !moveEq(invertMove(prev), x));
      const pick = cand[Math.floor(Math.random() * cand.length)];
      seq.push(pick); prev = pick;
    }
    applyScramble(seq);
    $('guide-box').classList.remove('show');
    clearHighlight();
    renderMoveButtons();
  }
  updateStats();
  try { localStorage.setItem('magicCubeLastStage', st.id); } catch (e) {}
}
function scrambleFree() {
  if (busy) return;
  history = []; wonRound = false; timerRun = false;
  $('ui-time').textContent = '0.0';
  $('win-overlay').classList.remove('active');
  buildStage(stage);
  loadStage(stage, 'free');
}
function undoLast() {
  if (busy || !history.length || wonRound) return;
  const m = history.pop();
  performMoveRaw(invertMove(m), false, () => {
    updateStats();
    if (mode === 'guided' && stepIdx > 0 && moveEq(m, steps[stepIdx - 1])) { stepIdx--; showStep(); }
  });
}

// ---------- UI ----------
function renderTabs() {
  const wrap = $('stage-tabs');
  wrap.innerHTML = '';
  for (const st of STAGES) {
    const b = document.createElement('button');
    b.className = 'stage-tab' + (st === stage ? ' active' : '') + (progress[st.id]?.done ? ' done' : '');
    b.textContent = st.name;
    b.addEventListener('click', () => loadStage(st, mode));
    wrap.appendChild(b);
  }
}
function renderMoveButtons() {
  const wrap = $('move-buttons');
  wrap.innerHTML = '';
  const expected = (mode === 'guided' && stepIdx < steps.length) ? steps[stepIdx] : null;
  for (const m of legalMoves()) {
    const b = document.createElement('button');
    b.className = 'move-btn' + (expected && moveEq(m, expected) ? ' hint-next' : '');
    b.textContent = moveLabel(m);
    b.title = describeMove(m);
    b.addEventListener('click', () => playerMove(m));
    wrap.appendChild(b);
  }
}
$('btn-guided').addEventListener('click', () => loadStage(stage, 'guided'));
$('btn-free').addEventListener('click', () => loadStage(stage, 'free'));
$('btn-scramble').addEventListener('click', scrambleFree);
$('btn-undo').addEventListener('click', undoLast);
$('btn-reset').addEventListener('click', () => {
  buildStage(stage);
  history = []; steps = []; stepIdx = 0; wonRound = false; timerRun = false;
  $('ui-time').textContent = '0.0';
  $('win-overlay').classList.remove('active');
  $('guide-box').classList.remove('show');
  clearHighlight();
  renderMoveButtons();
  updateStats();
});
$('btn-win-again').addEventListener('click', () => loadStage(stage, mode));
$('btn-win-next').addEventListener('click', () => {
  const idx = STAGES.indexOf(stage);
  if (idx < STAGES.length - 1) loadStage(STAGES[idx + 1], 'guided');
});
$('btn-win-close').addEventListener('click', () => $('win-overlay').classList.remove('active'));
$('btn-dragmode').addEventListener('click', () => {
  dragOrbitOnly = !dragOrbitOnly;
  $('btn-dragmode').textContent = dragOrbitOnly ? '🎥 拖曳：旋轉視角模式' : '🖐️ 拖曳：轉層模式';
});

// ---------- 拖曳操作（轉層 / 視角） ----------
const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
let dragInfo = null;
function pickPiece(e) {
  pointerNdc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObjects(pieces.map(p => p.mesh), false);
  return hits.length ? hits[0] : null;
}
function dominantAxis(v) {
  const ax = Math.abs(v.x) >= Math.abs(v.y) && Math.abs(v.x) >= Math.abs(v.z) ? 'x' : Math.abs(v.y) >= Math.abs(v.z) ? 'y' : 'z';
  return { ax, sign: v[ax] >= 0 ? 1 : -1 };
}
renderer.domElement.addEventListener('pointerdown', e => {
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    pinchState = { mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2, dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1 };
    dragInfo = null;
    return;
  }
  if (activePointers.size > 2) return;
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) {}
  const hit = (e.button === 2 || dragOrbitOnly) ? null : pickPiece(e); // 右鍵/視角模式：永遠旋轉（不用找空白處）
  if (hit) {
    const piece = hit.object.userData.piece;
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    const nd = dominantAxis(n);
    dragInfo = { kind: 'cube', id: e.pointerId, piece, normalAx: nd.ax, normalSign: nd.sign, sx: e.clientX, sy: e.clientY, turned: false, dead: false };
  } else {
    dragInfo = { kind: 'orbit', id: e.pointerId, x: e.clientX, y: e.clientY };
  }
});
renderer.domElement.addEventListener('pointermove', e => {
  if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinchState && activePointers.size === 2) {
    const pts = [...activePointers.values()];
    const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
    orbit.yaw -= (mx - pinchState.mx) * 0.005;
    orbit.pitch = wrapPitch(orbit.pitch + (my - pinchState.my) * 0.006);
    const maxDim = Math.max(W, H, D);
    orbit.dist = clamp(orbit.dist * (pinchState.dist / dist), maxDim * 1.3, maxDim * 6 + 12);
    pinchState = { mx, my, dist };
    return;
  }
  if (!dragInfo || e.pointerId !== dragInfo.id) return;
  if (dragInfo.kind === 'orbit') {
    orbit.yaw -= (e.clientX - dragInfo.x) * 0.005;
    orbit.pitch = wrapPitch(orbit.pitch + (e.clientY - dragInfo.y) * 0.006); // 連續拖曳可一直繞圈不停（含正下方，接縫處自動取餘）
    dragInfo.x = e.clientX; dragInfo.y = e.clientY;
    return;
  }
  if (dragInfo.turned || dragInfo.dead) return;
  const dx = e.clientX - dragInfo.sx, dy = e.clientY - dragInfo.sy;
  if (Math.hypot(dx, dy) < 26) return;
  // 螢幕拖曳方向轉世界方向
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const dragWorld = right.multiplyScalar(dx).add(up.multiplyScalar(-dy));
  let move = null;
  if (isFlat() && dragInfo.normalAx === 'z') {
    // 平面：水平拖曳=整列滑動、垂直=整欄滑動（方塊旋轉用下方按鈕）
    if (Math.abs(dx) >= Math.abs(dy)) move = mvH('row', dragInfo.piece.iy, dragWorld.x >= 0 ? 1 : -1);
    else move = mvH('col', dragInfo.piece.ix, dragWorld.y >= 0 ? -1 : 1);
  } else if (!isFlat()) {
    const N = new THREE.Vector3();
    N[dragInfo.normalAx] = dragInfo.normalSign;
    // 候選切線：與法線垂直的兩軸 ±
    let best = null;
    for (const ax of ['x', 'y', 'z']) {
      if (ax === dragInfo.normalAx) continue;
      for (const s of [1, -1]) {
        const T = new THREE.Vector3(); T[ax] = s;
        const score = dragWorld.dot(T);
        if (!best || Math.abs(score) > Math.abs(best.score)) best = { T, score };
      }
    }
    if (best && Math.abs(best.score) > 0.001) {
      const A = new THREE.Vector3().crossVectors(N, best.T); // 旋轉軸（帶號）
      const ad = dominantAxis(A);
      const p = dragInfo.piece;
      const sl = ad.ax === 'x' ? p.ix : ad.ax === 'y' ? p.iy : p.iz;
      move = mvS(ad.ax, sl, ad.sign);
    }
  }
  if (move && legalMoves().some(x => moveEq(x, move))) {
    dragInfo.turned = true;
    playerMove(move);
  } else {
    dragInfo.dead = true; // 此方向不合法（如長方體側面拖曳），忽略本次操作
  }
});
const endDrag = e => {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchState = null;
  if (dragInfo && e.pointerId === dragInfo.id) dragInfo = null;
};
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('keydown', e => {
  if (e.code === 'ArrowLeft') orbit.yaw += 0.22;
  else if (e.code === 'ArrowRight') orbit.yaw -= 0.22;
  else if (e.code === 'ArrowUp') orbit.pitch = wrapPitch(orbit.pitch + 0.18);
  else if (e.code === 'ArrowDown') orbit.pitch = wrapPitch(orbit.pitch - 0.18);
});
renderer.domElement.addEventListener('pointerup', endDrag);
renderer.domElement.addEventListener('pointercancel', endDrag);
renderer.domElement.addEventListener('wheel', e => {
  e.preventDefault();
  const maxDim = Math.max(W, H, D);
  orbit.dist = clamp(orbit.dist * (e.deltaY > 0 ? 1.09 : 0.92), maxDim * 1.3, maxDim * 6 + 12);
}, { passive: false });
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- 主迴圈 ----------
const clock = new THREE.Clock();
let lastTimeText = '';
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t += dt;
    const k = clamp(tw.t / tw.dur, 0, 1);
    tw.onUpdate(k);
    if (k >= 1) { tweens.splice(i, 1); tw.onDone && tw.onDone(); }
  }
  if (hlPieces.length) {
    const v = 0.32 + 0.22 * Math.sin(performance.now() * 0.008);
    for (const p of hlPieces) for (const mt of p.mesh.material) mt.emissiveIntensity = v;
  }
  // 相機環繞
  const cp = Math.cos(orbit.pitch), sp = Math.sin(orbit.pitch);
  camera.position.set(
    Math.sin(orbit.yaw) * cp * orbit.dist,
    sp * orbit.dist,
    Math.cos(orbit.yaw) * cp * orbit.dist
  );
  // 四元數定向（yaw 繞 Y、pitch 繞 X 取負）：仰角連續翻過正上方/正下方時 up 向量不翻轉，畫面不跳走（取代 lookAt）
  _qYaw.setFromAxisAngle(_Y_AXIS, orbit.yaw);
  _qTilt.setFromAxisAngle(_X_AXIS, -orbit.pitch);
  camera.quaternion.copy(_qYaw).multiply(_qTilt);
  if (ground) ground.visible = camera.position.y > ground.position.y; // 從底部觀看時隱藏地面避免遮擋
  // 計時器文字（節流到 0.1 秒）
  if (timerRun && !wonRound) {
    const txt = elapsedSec().toFixed(1);
    if (txt !== lastTimeText) { lastTimeText = txt; $('ui-time').textContent = txt; }
  }
  renderer.render(scene, camera);
}

// 初始關卡：上次的進度或第一關（跟做教學）
let initialStage = STAGES[0];
try {
  const last = localStorage.getItem('magicCubeLastStage');
  const found = STAGES.find(s => s.id === last);
  if (found) initialStage = found;
} catch (e) {}
loadStage(initialStage, 'guided');
animate();
