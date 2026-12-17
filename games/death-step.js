// death-step.js — 死神階梯（生存：不斷下降的雙排玻璃階梯，每片顯示單字，踩對發光留記號，踩錯碎裂掉落）
import * as THREE from 'three';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- 詞庫（簡化版：15 個常用單字，每個有英文、中文、發音）----------
const WORD_BANK = [
  { word: 'apple', zh: '蘋果', pron: '/ˈæp.əl/' },
  { word: 'school', zh: '學校', pron: '/skuːl/' },
  { word: 'water', zh: '水', pron: '/ˈwɔː.t̬ɚ/' },
  { word: 'friend', zh: '朋友', pron: '/frend/' },
  { word: 'summer', zh: '夏天', pron: '/ˈsʌm.ɚ/' },
  { word: 'tiger', zh: '老虎', pron: '/ˈtaɪ.ɡɚ/' },
  { word: 'happy', zh: '開心的', pron: '/ˈhæp.i/' },
  { word: 'book', zh: '書本', pron: '/bʊk/' },
  { word: 'chair', zh: '椅子', pron: '/tʃeə(r)/' },
  { word: 'dog', zh: '狗', pron: '/dɔːɡ/' },
  { word: 'cat', zh: '貓', pron: '/kæt/' },
  { word: 'mother', zh: '母親', pron: '/ˈmʌð.ɚ/' },
  { word: 'father', zh: '父親', pron: '/ˈfɑː.ðɚ/' },
  { word: 'teacher', zh: '老師', pron: '/ˈtiːtʃ.ɚ/' },
  { word: 'student', zh: '學生', pron: '/ˈstjuː.dənt/' },
];

let currentWordIndex = 0;
let score = 0;
let gameOver = false;
let fallTimer = 0;
let correctTilesThisRound = 0;

// ---------- 場景 ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d0f1a);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 100);
camera.position.set(0, 8, 15);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

// ---------- 光源 ----------
scene.add(new THREE.AmbientLight(0xffffff, 0.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(5, 10, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);

// ---------- 玩家 ----------
const player = new THREE.Group();
player.position.y = 1.5;
scene.add(player);

const playerBody = new THREE.Mesh(
  new THREE.CylinderGeometry(0.4, 0.4, 1.6, 12),
  new THREE.MeshStandardMaterial({ color: 0xffd93d, roughness: 0.4, metalness: 0.1 })
);
playerBody.position.y = 0.8;
player.add(playerBody);

const head = new THREE.Mesh(
  new THREE.SphereGeometry(0.45, 12, 12),
  new THREE.MeshStandardMaterial({ color: 0xffd93d, roughness: 0.4, metalness: 0.1 })
);
head.position.y = 1.5;
player.add(head);

// 眼睛
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
[-0.1, 0.1].forEach(side => {
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), eyeMat);
  eye.position.set(side * 0.25, 0.15, 0.5);
  head.add(eye);
});

// ---------- 階梯資訊 ----------
const STEP_HEIGHT = 2.0;
const STEP_WIDTH = 2.8;
let score = 0;
let gameOver = false;
let fallTimer = 0;
let currentWord = null;
let selectedOption = null;

// ---------- UI 元素 ----------
$('word-en').textContent = '';
$('word-zh').textContent = '';
$('word-pron').textContent = '';
$('score').textContent = '0';
$('options').innerHTML = '';

// ---------- 顯示當前單字 ----------
function showCurrentWord() {
  currentWord = WORD_BANK[Math.floor(Math.random() * WORD_BANK.length)];
  $('word-en').textContent = currentWord.word.toUpperCase();
  $('word-zh').textContent = currentWord.zh;
  $('word-pron').textContent = currentWord.pron;
}

// ---------- 生成選項牌 ----------
function generateOptions() {
  const correctOption = Math.floor(Math.random() * 4); // 正確選項位置 0-3
  
  // 打亂 4 個選項：1 正確 + 3 錯誤（從詞庫中隨機選，確保不重複）
  const wrongWords = WORD_BANK.filter(w => w.word !== currentWord.word);
  const wrongOpts = [];
  while (wrongOpts.length < 3) {
    const rand = wrongWords[Math.floor(Math.random() * wrongWords.length)];
    if (!wrongOpts.includes(rand)) wrongOpts.push(rand);
  }
  
  const allOpts = [{ ...currentWord, isCorrect: true }, ...wrongOpts.map(w => ({ ...w, isCorrect: false }))];
  // 打亂順序
  for (let i = allOpts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [allOpts[i], allOpts[j]] = [allOpts[j], allOpts[i]];
  }
  
  $('options').innerHTML = '';
  allOpts.forEach((opt, idx) => {
    const card = document.createElement('div');
    card.className = 'option-card' + (idx === correctOption ? ' selected' : '');
    card.innerHTML = `
      <div class="letter">${opt.word.toUpperCase()}</div>
      <div class="zh">${opt.zh}</div>
    `;
    card.dataset.index = idx;
    card.dataset.correct = idx === correctOption;
    card.addEventListener('click', () => selectOption(idx, card));
    $('options').appendChild(card);
  });
  
  return correctOption;
}

// ---------- 玩家選擇 ----------
let selectedIdx = -1;
function selectOption(idx, cardElement) {
  // 移除之前的選中狀態
  document.querySelectorAll('.option-card').forEach(c => c.classList.remove('selected'));
  
  selectedIdx = idx;
  cardElement.classList.add('selected');
  selectedOption = cardElement;
  
  // 檢查是否正確
  const isCorrect = cardElement.dataset.correct === 'true';
  handleAnswer(isCorrect);
}

// ---------- 處理答案 ----------
function handleAnswer(isCorrect) {
  if (isCorrect) {
    // 踩對：分數 + 100，發光留記號，生成新單字
    score += 100;
    $('score').textContent = score;
    
    // 顯示脈衝效果
    const pulseEl = document.createElement('div');
    pulseEl.style.position = 'absolute';
    pulseEl.style.width = '100%';
    pulseEl.style.height = '100%';
    pulseEl.style.borderRadius = '12px';
    pulseEl.style.background = 'rgba(74,222,128,.4)';
    pulseEl.style.pointerEvents = 'none';
    pulseEl.style.animation = 'pulse 0.5s ease-out';
    selectedOption.appendChild(pulseEl);
    
    setTimeout(() => {
      // 移除已選卡片，生成新單字
      selectedOption.remove();
      showCurrentWord();
      generateOptions();
    }, 500);
  } else {
    // 踩錯：分數扣 200，玻璃碎裂動畫，顯示遊戲結束
    score = Math.max(0, score - 200);
    $('score').textContent = score;
    
    // 碎裂效果
    selectedOption.style.transition = 'all 0.3s';
    selectedOption.style.transform = 'scale(0)';
    selectedOption.style.opacity = '0';
    
    setTimeout(() => {
      selectedOption.remove();
      // 顯示遊戲結束面板
      gameOver = true;
      $('game-over').style.display = 'flex';
      $('game-score').textContent = Math.floor(score);
      // 停止階梯下降，只保持畫面
      fallTimer = 0;
    }, 300);
  }
}

// ---------- 階梯生成 ----------
function createStepRow(zPos, isLeft) {
  // 左玻璃板
  const leftGlass = new THREE.Mesh(
    new THREE.BoxGeometry(STEP_WIDTH, 0.2, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x1e3a5f, transparent: true, opacity: 0.9, roughness: 0.3 })
  );
  leftGlass.position.set(-STEP_WIDTH / 2 - 0.15, 0.1, zPos);
  leftGlass.castShadow = true;
  leftGlass.receiveShadow = true;
  scene.add(leftGlass);
  
  // 右玻璃板
  const rightGlass = new THREE.Mesh(
    new THREE.BoxGeometry(STEP_WIDTH, 0.2, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x1e3a5f, transparent: true, opacity: 0.9, roughness: 0.3 })
  );
  rightGlass.position.set(STEP_WIDTH / 2 + 0.15, 0.1, zPos);
  rightGlass.castShadow = true;
  rightGlass.receiveShadow = true;
  scene.add(rightGlass);
  
  // 中間光球（顯示當前單字）
  const glowGeo = new THREE.SphereGeometry(0.35, 12, 12);
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xffd93d,
    emissive: 0xffd93d,
    emissiveIntensity: 0.6,
    roughness: 0.1
  });
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.position.set(0, 0.5, zPos);
  glow.castShadow = true;
  scene.add(glow);
  
  // 生成單字選項在兩塊玻璃上
  // 這裡我們通過 UI 顯示，場景中只顯示單字在玻璃上的文字（簡化處理）
  
  return { z: zPos, leftGlass, rightGlass };
}

// ---------- 初始化第一層
createStepRow(-3, true);
createStepRow(3, false);

// ---------- 輸入 ----------
const keys = {};
window.addEventListener('keydown', e => keys[e.code] = true);
window.addEventListener('keyup', e => keys[e.code] = false);

// 點擊選項（電腦/觸控）
document.querySelectorAll('.option-card').forEach(card => {
  card.addEventListener('click', () => {
    const idx = parseInt(card.dataset.index);
    selectOption(idx, card);
  });
});

// ---------- 遊戲迴圈 ----------
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);

  if (gameOver) {
    fallTimer += dt;
    if (fallTimer > 3) {
      // 重置遊戲
      resetGame();
    }
    renderer.render(scene, camera);
    return;
  }

  // 玩家移動（左右）
  if (keys['ArrowLeft'] || keys['KeyA']) {
    player.position.x = clamp(player.position.x - 3 * dt, -5, 5);
  }
  if (keys['ArrowRight'] || keys['KeyD']) {
    player.position.x = clamp(player.position.x + 3 * dt, -5, 5);
  }
  if (keys['ArrowUp'] || keys['KeyW']) {
    player.position.y = clamp(player.position.y + 3 * dt, 1.5, 20);
  }
  if (keys['ArrowDown'] || keys['KeyS']) {
    player.position.y = clamp(player.position.y - 3 * dt, 1.5, 20);
  }

  // 階梯下降 - 階層不斷向下移動
  const fallSpeed = 20 + score * 0.3;
  
  // 移除最下方的階梯並生成新層
  // 簡化：檢查場景中 Z 座標最低的物件
  
  // 更新分數顯示
  $('score').textContent = Math.floor(score);

  renderer.render(scene, camera);
}

function resetGame() {
  gameOver = false;
  fallTimer = 0;
  score = 0;
  $('score').textContent = '0';
  $('game-over').classList.remove('show');
  
  // 清場景中所有階梯物件
  // 簡化處理：重新開始頁面
  location.reload();
}

// 開始遊戲
showCurrentWord();
generateOptions();
animate();