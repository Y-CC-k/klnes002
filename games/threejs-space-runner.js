// threejs-space-runner.js — 原 threejs-space-runner.html 的 inline module 抽出至此（邏輯未改，僅 ./shared/ 改為 ../shared/）。
// 資源路徑（document/、characters/ 等）皆相對頁面根目錄，與本檔位置無關。
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

    // Web Audio API 合成音效引擎（無需外部音檔，移植自參考 v3）
    class SoundEngine {
      constructor() {
        this.ctx = null;
        this.muted = false;
      }
      init() {
        if (!this.ctx) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return;
          this.ctx = new AudioCtx();
        }
        if (this.ctx.state === 'suspended') this.ctx.resume();
      }
      toggleMute() {
        this.muted = !this.muted;
        return this.muted;
      }
      playMove() {
        if (this.muted || !this.ctx) return;
        this.init();
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(420, now + 0.08);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.085);
      }
      playJump() {
        if (this.muted || !this.ctx) return;
        this.init();
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(580, now + 0.18);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
      }
      playDive() {
        if (this.muted || !this.ctx) return;
        this.init();
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.16);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.18);
      }
      playShieldActivate() {
        if (this.muted || !this.ctx) return;
        this.init();
        const now = this.ctx.currentTime;
        [330, 440, 659.25].forEach((f, idx) => {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f * 0.8, now + idx * 0.04);
          osc.frequency.exponentialRampToValueAtTime(f * 1.4, now + idx * 0.04 + 0.35);
          gain.gain.setValueAtTime(0.11, now + idx * 0.04);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.04 + 0.38);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(now + idx * 0.04);
          osc.stop(now + idx * 0.04 + 0.4);
        });
      }
      playShieldSmash() {
        if (this.muted || !this.ctx) return;
        this.init();
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const oscGain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.32);
        oscGain.gain.setValueAtTime(0.22, now);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.connect(oscGain);
        oscGain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.35);
        this.playNoiseBurst(0.25, 1400, 0.18);
      }
      playShieldExpire() {
        if (this.muted || !this.ctx) return;
        this.init();
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(480, now);
        osc.frequency.exponentialRampToValueAtTime(220, now + 0.25);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.27);
      }
      playExplosion() {
        if (this.muted || !this.ctx) return;
        this.init();
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(130, now);
        osc.frequency.exponentialRampToValueAtTime(28, now + 0.65);
        gain.gain.setValueAtTime(0.28, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.7);
        this.playNoiseBurst(0.6, 650, 0.28);
      }
      playNoiseBurst(duration, filterFreq, volume) {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const bufferSize = Math.floor(this.ctx.sampleRate * duration);
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(filterFreq, now);
        filter.frequency.exponentialRampToValueAtTime(100, now + duration);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        noise.start(now);
        noise.stop(now + duration);
      }
    }
    const sound = new SoundEngine();

    // 遊戲參數設定
    const LANE_WIDTH = 3.2;
    const LANES = [-LANE_WIDTH, 0, LANE_WIDTH];
    const INITIAL_SPEED = 26;
    const MAX_SPEED = 65;
    const SPEED_INCREMENT = 0.8;

    // 狀態變數
    let isPlaying = false;
    let score = 0;
    let runSeconds = 0; // 本局存活秒數（答題暫停時不計），供排行榜同分排序
    // 鏡頭震動與頓幀：撞擊瞬間的 0.15 秒隨機微幅位移 + 30 毫秒畫面凍結
    let shakeTimer = 0, shakeDuration = 0.15, shakeStrength = 0.3, hitstopTimer = 0;
    function triggerImpact(strength = 0.28) {
      shakeTimer = shakeDuration = 0.15;
      shakeStrength = strength;
      hitstopTimer = Math.max(hitstopTimer, 0.03);
    }
    let highScore = Number(localStorage.getItem('space_runner_high_score') || 0);
    let currentLane = 1; // 0: 左, 1: 中, 2: 右
    let gameSpeed = INITIAL_SPEED;
    let spawnTimer = 0;
    let obstacles = [];
    let stars = null;
    let isJumping = false;
    let playerVelocityY = 0;
    // 雙人競速狀態（二號玩家，模式選單切換）
    let is2P = false;
    let isOnlineMode = false;
    let opponentChar = null; // 線上對手所選角色（決定影子分身模型）
    let lane2 = 1, jumping2 = false, diveTimer2 = 0, vy2 = 0;
    let hp2 = 5, invulnTimer2 = 0, score2 = 0, alive2 = true;
    let hasShield2 = false, shieldTimer2 = 0;
    let player2Mixer = null, player2Actions = {}, player2Model = null, player2CharId = null;
    let quizScoreTarget = 'p1'; // 答題分數歸屬：'p1' | 'p2'
    const JUMP_VELOCITY = 12; // 跳躍初速
    const GRAVITY = 30; // 重力加速度（最高點約 2.4 單位，剛好越過障礙物）
    const FAST_FALL_VEL = -24; // 空中俯衝急速下墜速度
    const DIVE_DURATION = 0.65; // 地面俯衝持續時間（秒）
    let diveTimer = 0; // > 0 代表正處於俯衝壓低狀態
    const _oneScale = new THREE.Vector3(1, 1, 1);

    // DOM 元素
    const canvas = document.getElementById('game-canvas');
    const scoreEl = document.getElementById('score');
    const highScoreEl = document.getElementById('high-score');
    const hpDisplayEl = document.getElementById('hp-display');
    const damageFlashEl = document.getElementById('damage-flash');
    const overlay = document.getElementById('overlay');
    const overlayTitle = document.getElementById('overlay-title');
    const overlayDesc = document.getElementById('overlay-desc');
    const finalScorePanel = document.getElementById('final-score-panel');
    const awardPanelEl = document.getElementById('award-panel');
    const awardOverlayEl = document.getElementById('award-overlay');
    const finalScoreEl = document.getElementById('final-score');
    const startBtn = document.getElementById('start-btn');
    const trackSelectEl = document.getElementById('track-select');
    const themeSelectEl = document.getElementById('theme-select');
    const viewSelectEl = document.getElementById('view-select');
    const characterSelectEl = document.getElementById('character-select');
    const modeSelectEl = document.getElementById('mode-select');
    const hudP2El = document.getElementById('hud-p2');
    const score2El = document.getElementById('score2');
    const hp2DisplayEl = document.getElementById('hp2-display');
    const gradeSelectEl = document.getElementById('grade-select');
    const weekSelectEl = document.getElementById('week-select');
    const learnStatusEl = document.getElementById('learn-status');
    const quizOverlayEl = document.getElementById('quiz-overlay');
    const quizChineseEl = document.getElementById('quiz-chinese');
    const quizMetaEl = document.getElementById('quiz-meta');
    const quizSentenceEl = document.getElementById('quiz-sentence');
    const quizInputEl = document.getElementById('quiz-input');
    const quizFeedbackEl = document.getElementById('quiz-feedback');
    const quizDisplayEl = document.getElementById('quiz-display');
    const quizOptionsEl = document.getElementById('quiz-options');
    const quizAudioRowEl = document.getElementById('quiz-audio-row');
    const btnQuizPlayAudioEl = document.getElementById('btn-quiz-play-audio');
    const btnQuizSubmitEl = document.getElementById('btn-quiz-submit');
    const quizToastEl = document.getElementById('quiz-toast');
    const helpOverlayEl = document.getElementById('help-overlay');
    const shieldBoxEl = document.getElementById('shield-box');
    const shieldStatusEl = document.getElementById('shield-status');
    const floatingMsgEl = document.getElementById('floating-msg');
    const curveIndicatorEl = document.getElementById('curve-indicator');
    const soundToggleBtn = document.getElementById('sound-toggle');
    const nicknameInputEl = document.getElementById('nickname-input');
    const nickname2InputEl = document.getElementById('nickname2-input');
    const leaderboardListEl = document.getElementById('leaderboard-list');

    highScoreEl.textContent = Math.floor(highScore);

    // 排行榜（前 10 名，存於 localStorage）與暱稱
    const LEADERBOARD_KEY = 'space_runner_leaderboard';
    // 排行榜 API 位址：透過伺服器（8765 連接埠）開啟頁面時用相對路徑，
    // 這樣任何裝置連到同一台伺服器都會寫入同一個 leaderboard.db；
    // 直接開檔案或 GitHub Pages（靜態網站本身沒有資料庫）時退回本機 8765，
    // 僅在「該台裝置有跑 node server.js」時才連得上，否則只存 localStorage。
    // ===== Supabase 線上排行榜（所有裝置 / GitHub Pages 共用同一份成績）=====
    // 填入 Supabase 專案的 Project URL 與 anon public key（Settings → API）後啟用；
    // 留空時退回本機 server.js（8765）→ localStorage。
    const SUPABASE_URL = 'https://uhunwwvjzuaauklzzuwk.supabase.co';
    const SUPABASE_ANON_KEY = 'sb_publishable_hxvVG4tC6-r-ZMge_5lLpQ_eiHArMyh';
    const supabaseEnabled = /^https:\/\//.test(SUPABASE_URL) && SUPABASE_ANON_KEY.length > 20;

    const LEADERBOARD_API_URL =
      (window.location.protocol === 'http:' || window.location.protocol === 'https:') && window.location.port === '8765'
        ? '/api/leaderboard'
        : 'http://localhost:8765/api/leaderboard';
    // 排序：先比總分，同分時存活秒數較多者優先
    function compareLeaderboard(a, b) {
      return (b.score - a.score) || ((b.seconds || 0) - (a.seconds || 0));
    }
    function loadLeaderboard() {
      try {
        const arr = JSON.parse(localStorage.getItem(LEADERBOARD_KEY) || '[]');
        if (!Array.isArray(arr)) return [];
        return arr
          .filter((r) => r && r.name && Number.isFinite(r.score))
          .map((r) => ({ ...r, seconds: Number.isFinite(r.seconds) ? Math.floor(r.seconds) : 0 }))
          .sort(compareLeaderboard)
          .slice(0, 10);
      } catch (e) { return []; }
    }
    function saveLeaderboardRecord(name, scoreValue, secondsValue = 0) {
      const records = loadLeaderboard();
      records.push({ name: name || '小騎士', score: Math.floor(scoreValue), seconds: Math.max(0, Math.floor(secondsValue)), date: new Date().toISOString() });
      records.sort(compareLeaderboard);
      const top = records.slice(0, 10);
      try { localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(top)); } catch (e) {}
      return top;
    }
    function currentNickname() {
      return ((nicknameInputEl && nicknameInputEl.value) || '').trim().slice(0, 12) || '小騎士';
    }
    function currentNickname2() {
      return ((nickname2InputEl && nickname2InputEl.value) || '').trim().slice(0, 12) || '二號玩家';
    }
    function renderLeaderboard() {
      if (!leaderboardListEl) return;
      const records = loadLeaderboard();
      const myName = currentNickname();
      if (!records.length) {
        leaderboardListEl.innerHTML = '<div class="lb-empty">尚無紀錄，快來挑戰！</div>';
        return;
      }
      const medals = ['🥇', '🥈', '🥉'];
      leaderboardListEl.innerHTML = records.map((r, i) => {
        const rank = medals[i] || `${i + 1}`;
        const me = r.name === myName || r.name === currentNickname2() ? ' me' : '';
        return `<div class="leaderboard-row${me}"><span class="lb-rank">${rank}</span><span class="lb-name"></span><span class="lb-seconds">${Math.floor(r.seconds || 0)} 秒 ／</span><span class="lb-score">${Math.floor(r.score)}</span></div>`;
      }).join('');
      // 暱稱為使用者輸入，以 textContent 填寫避免 HTML 注入
      leaderboardListEl.querySelectorAll('.lb-name').forEach((el, i) => { el.textContent = records[i].name; });
    }
    if (nicknameInputEl) {
      try { nicknameInputEl.value = localStorage.getItem('spaceRunnerNickname') || ''; } catch (e) {}
      nicknameInputEl.addEventListener('input', () => {
        try { localStorage.setItem('spaceRunnerNickname', currentNickname()); } catch (e) {}
        renderLeaderboard();
      });
    }
    if (nickname2InputEl) {
      try { nickname2InputEl.value = localStorage.getItem('spaceRunnerNickname2') || ''; } catch (e) {}
      nickname2InputEl.addEventListener('input', () => {
        try { localStorage.setItem('spaceRunnerNickname2', currentNickname2()); } catch (e) {}
        renderLeaderboard();
      });
    }
    renderLeaderboard();

    // 靜音切換（按鈕或 M 鍵）與浮動訊息提示
    function toggleSoundUI() {
      const isMuted = sound.toggleMute();
      if (soundToggleBtn) {
        soundToggleBtn.textContent = isMuted ? '🔇' : '🔊';
        soundToggleBtn.classList.toggle('muted', isMuted);
      }
    }
    soundToggleBtn?.addEventListener('click', toggleSoundUI);

    // 遊戲說明詳細視窗（點 ❓ 開啟，開啟時暫停）
    let helpActive = false;
    function openHelp() {
      helpActive = true;
      helpOverlayEl?.classList.remove('hidden');
      quizAudio.pause();
      btnQuizPlayAudioEl && (btnQuizPlayAudioEl.textContent = '🔊 播放題目音檔');
      try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
    }
    function closeHelp() {
      helpActive = false;
      helpOverlayEl?.classList.add('hidden');
    }
    document.getElementById('help-toggle')?.addEventListener('click', openHelp);
    document.getElementById('btn-help-close')?.addEventListener('click', closeHelp);
    document.getElementById('btn-help-x')?.addEventListener('click', closeHelp);
    helpOverlayEl?.addEventListener('click', (e) => { if (e.target === helpOverlayEl) closeHelp(); });

    // 曲道方向指示（依目前彎曲係數顯示左彎／右彎／地平線下潛，文字無變化時不更新 DOM）
    let lastCurveText = '';
    function updateCurveIndicator() {
      if (!curveIndicatorEl) return;
      const x = curveUniforms.uCurveX.value;
      const text = x > 0.0015 ? '曲道：右彎 ↷' : x < -0.0015 ? '曲道：左彎 ↶' : '曲道：地平線下潛 ↓';
      if (text !== lastCurveText) {
        lastCurveText = text;
        curveIndicatorEl.textContent = text;
      }
    }

    let msgTimeout = null;
    function showFloatingMessage(text, color = '#facc15') {
      if (!floatingMsgEl) return;
      floatingMsgEl.textContent = text;
      floatingMsgEl.style.color = color;
      floatingMsgEl.classList.add('show');
      clearTimeout(msgTimeout);
      msgTimeout = setTimeout(() => floatingMsgEl.classList.remove('show'), 900);
    }

    // 排行榜同步：Supabase（線上共用）優先，其次本機 server.js（8765）；都連不上時保留 localStorage 紀錄
    async function fetchRemoteLeaderboard() {
      if (supabaseEnabled) {
        try {
          const res = await fetch(
            `${SUPABASE_URL}/rest/v1/leaderboard?select=nickname,score,seconds,created_at&order=score.desc,seconds.desc,id.asc&limit=10`,
            { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } }
          );
          if (!res.ok) throw new Error('supabase get ' + res.status);
          const rows = await res.json();
          return {
            via: 'supabase',
            records: rows.map((r) => ({ name: r.nickname, score: r.score, seconds: r.seconds || 0, date: r.created_at })),
          };
        } catch (e) { /* Supabase 連不上時退回本機伺服器 */ }
      }
      const res = await fetch(LEADERBOARD_API_URL);
      if (!res.ok) throw new Error('local api ' + res.status);
      return { via: 'local', records: await res.json() };
    }
    async function insertRemoteLeaderboard(name, scoreValue, secondsValue) {
      const score = Math.floor(scoreValue);
      const seconds = Math.max(0, Math.floor(secondsValue || 0));
      if (supabaseEnabled) {
        try {
          const res = await fetch(`${SUPABASE_URL}/rest/v1/leaderboard`, {
            method: 'POST',
            headers: {
              apikey: SUPABASE_ANON_KEY,
              Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
              'Content-Type': 'application/json',
              Prefer: 'return=minimal',
            },
            body: JSON.stringify({ nickname: name || '小騎士', score, seconds }),
          });
          if (!res.ok) throw new Error('supabase post ' + res.status);
          return 'supabase';
        } catch (e) { /* Supabase 連不上時退回本機伺服器 */ }
      }
      const res = await fetch(LEADERBOARD_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name || '小騎士', score, seconds }),
      });
      if (!res.ok) throw new Error('local api post ' + res.status);
      return 'local';
    }
    async function syncLeaderboardFromServer() {
      try {
        const { records } = await fetchRemoteLeaderboard();
        if (Array.isArray(records) && records.length) {
          try { localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(records.slice(0, 10))); } catch (e) {}
          renderLeaderboard();
        }
      } catch (e) { /* 離線模式：沿用 localStorage */ }
    }
    async function pushLeaderboardRecord(name, scoreValue, secondsValue) {
      try {
        await insertRemoteLeaderboard(name, scoreValue, secondsValue);
        await syncLeaderboardFromServer();
      } catch (e) { /* 伺服器未啟動時只存 localStorage */ }
    }
    syncLeaderboardFromServer();

    // 1. 初始化場景、攝影機與渲染器
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050510);
    scene.fog = new THREE.FogExp2(0x050510, 0.018);
    // 賽道群組（所有曲道材質的物件都掛在這裡）
    const trackGroup = new THREE.Group();
    scene.add(trackGroup);

    // 全域曲道 Uniforms（參考 v5：只在 GPU 頂點著色器彎曲視覺，不影響碰撞座標）
    const curveUniforms = {
      uCurveX: { value: 0.0 }, // 遠端左右彎曲係數
      uCurveY: { value: -0.0022 }, // 遠端地平線下沉係數
      uCurveStart: { value: 6.0 }, // 從玩家前方多少距離開始彎曲
    };
    function applyCurvedShader(material) {
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uCurveX = curveUniforms.uCurveX;
        shader.uniforms.uCurveY = curveUniforms.uCurveY;
        shader.uniforms.uCurveStart = curveUniforms.uCurveStart;
        shader.vertexShader = `
          uniform float uCurveX;
          uniform float uCurveY;
          uniform float uCurveStart;
          ${shader.vertexShader}
        `.replace(
          '#include <project_vertex>',
          `
          vec4 mvPosition = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
          #endif
          vec4 worldPos = modelMatrix * mvPosition;
          float distAhead = max(0.0, (4.0 - worldPos.z) - uCurveStart);
          float distSq = distAhead * distAhead;
          worldPos.x += uCurveX * distSq;
          worldPos.y += uCurveY * distSq;
          mvPosition = viewMatrix * worldPos;
          gl_Position = projectionMatrix * mvPosition;
          `
        );
      };
      material.customProgramCacheKey = () => 'curved-world-v5';
      return material;
    }

    // 分段網格（縱向線分段才能平滑彎曲；取代 THREE.GridHelper 的整線段）
    function makeCurvedGrid(centerColor, gridColor) {
      const size = 160;
      const step = 4;
      const positions = [];
      const colors = [];
      const cCenter = new THREE.Color(centerColor);
      const cGrid = new THREE.Color(gridColor);
      const pushSeg = (x1, z1, x2, z2, c) => {
        positions.push(x1, 0, z1, x2, 0, z2);
        colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
      };
      for (let x = -size / 2; x <= size / 2; x += step) {
        const c = x === 0 ? cCenter : cGrid;
        for (let z = -size / 2; z < size / 2; z += step) pushSeg(x, z, x, z + step, c);
      }
      for (let z = -size / 2; z <= size / 2; z += step) {
        const c = z === 0 ? cCenter : cGrid;
        pushSeg(-size / 2, z, size / 2, z, c);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const mat = applyCurvedShader(new THREE.LineBasicMaterial({ vertexColors: true }));
      return new THREE.LineSegments(geo, mat);
    }

    // 遠方霓虹拱門（隨曲道一起彎曲，循環滾動）
    const arches = [];
    const archGeo = new THREE.TorusGeometry(6.2, 0.09, 8, 36, Math.PI);
    const archMat = applyCurvedShader(new THREE.MeshBasicMaterial({
      color: 0x00f0ff, transparent: true, opacity: 0.45,
    }));
    for (let i = 0; i < 8; i++) {
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.position.set(0, 0, -15 - i * 22);
      trackGroup.add(arch);
      arches.push(arch);
    }

    const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 150);
    camera.position.set(0, 4.5, 8.5);
    camera.lookAt(0, 1, -10);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    } catch (e) {
      // WebGL 無法建立時不要只剩一片白畫面：顯示可讀的重新啟動提示
      const msg = document.createElement('div');
      msg.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#050510;color:#f8fafc;font-size:18px;line-height:1.7;text-align:center;padding:24px;z-index:999;';
      msg.textContent = '瀏覽器無法啟用 WebGL 3D 繪圖（畫面會一片空白）。請關閉其他分頁或重新啟動瀏覽器後，重新開啟遊戲。';
      document.body.appendChild(msg);
      throw e;
    }
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    // 2. 燈光配置
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0x38bdf8, 1.5);
    dirLight.position.set(5, 12, 8);
    scene.add(dirLight);

    const backLight = new THREE.PointLight(0x818cf8, 2, 20);
    backLight.position.set(0, 3, 6);
    scene.add(backLight);

    // 3. 建立賽道與網格地板（天空賽道：馬卡龍粉彩；沙漠賽道：見下方 applyTrackTheme）
    // 路面底色：霧紫灰，讓粉彩線條在深色太空背景中跳出
    const roadBaseMat = applyCurvedShader(new THREE.MeshStandardMaterial({ color: 0x39304f, roughness: 1, metalness: 0 }));
    const roadBase = new THREE.Mesh(
      new THREE.PlaneGeometry(LANE_WIDTH * 3.3, 160, 12, 90),
      roadBaseMat
    );
    roadBase.rotation.x = -Math.PI / 2;
    roadBase.position.set(0, -0.02, -60);
    trackGroup.add(roadBase);

    let gridHelper = makeCurvedGrid(0xffb7d5, 0xb3a6e0);
    gridHelper.position.z = -60;
    trackGroup.add(gridHelper);

    // 跑道邊界光條：左粉紅、右天空藍（沙漠改為落日橘／陽光黃）
    const railGeo = new THREE.BoxGeometry(0.15, 0.15, 160, 1, 1, 90);
    const leftRailMat = applyCurvedShader(new THREE.MeshBasicMaterial({ color: 0xff9ec7 }));
    const leftRail = new THREE.Mesh(railGeo, leftRailMat);
    leftRail.position.set(-LANE_WIDTH * 1.6, 0.08, -60);
    const rightRailMat = applyCurvedShader(new THREE.MeshBasicMaterial({ color: 0x8fd8f2 }));
    const rightRail = new THREE.Mesh(railGeo, rightRailMat);
    rightRail.position.set(LANE_WIDTH * 1.6, 0.08, -60);
    trackGroup.add(leftRail, rightRail);

    // 車道分隔線：左鵝黃、右薄荷綠（沙漠改為赤陶／橄欖綠）
    const dividerGeo = new THREE.BoxGeometry(0.12, 0.08, 160, 1, 1, 90);
    const leftDividerMat = applyCurvedShader(new THREE.MeshBasicMaterial({ color: 0xffd98e }));
    const leftDivider = new THREE.Mesh(dividerGeo, leftDividerMat);
    leftDivider.position.set(-LANE_WIDTH / 2, 0.06, -60);
    const rightDividerMat = applyCurvedShader(new THREE.MeshBasicMaterial({ color: 0x9fe8c0 }));
    const rightDivider = new THREE.Mesh(dividerGeo, rightDividerMat);
    rightDivider.position.set(LANE_WIDTH / 2, 0.06, -60);
    trackGroup.add(leftDivider, rightDivider);

    // 沙漠路景模板：沙丘、金字塔、仙人掌、岩石，隨路面向玩家流動並循環回收
    const desertDecor = new THREE.Group();
    const desertItems = [];
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xdcb978, roughness: 1 });
    const pyramidMat = new THREE.MeshStandardMaterial({ color: 0xcfa15c, roughness: 1, flatShading: true });
    const cactusMat = new THREE.MeshStandardMaterial({ color: 0x5da864, roughness: 0.9 });
    const rockMat = applyCurvedShader(new THREE.MeshStandardMaterial({ color: 0x9a7b5f, roughness: 1, flatShading: true }));

    // 以下造型參考沙漠卡通生成器參考頁（金字塔、沙丘、仙人掌與載具）
    function createToonMat(color, roughness = 0.8) {
      return applyCurvedShader(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05, flatShading: true }));
    }

    function makeDunesTemplate() {
      const g = new THREE.Group();
      const mats = [createToonMat(0xf9d89c, 0.88), createToonMat(0xf4c27a, 0.9), createToonMat(0xe5a95c, 0.92)];
      [
        { x: -1.6, z: -1.2, rx: 3.8, ry: 1.35, rz: 2.8, rotY: 0.4, m: 0 },
        { x: 0.6, z: 0.8, rx: 4.2, ry: 1.55, rz: 3.1, rotY: -0.3, m: 1 },
        { x: 1.8, z: -0.4, rx: 3.0, ry: 1.1, rz: 2.4, rotY: 0.8, m: 2 },
      ].forEach((dc) => {
        const dune = new THREE.Mesh(
          new THREE.SphereGeometry(1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
          mats[dc.m]
        );
        dune.scale.set(dc.rx, dc.ry, dc.rz);
        dune.position.set(dc.x, -0.06, dc.z);
        dune.rotation.y = dc.rotY;
        g.add(dune);
      });
      return g;
    }

    function makePyramidTemplate() {
      const g = new THREE.Group();
      const size = 3.4;
      const height = 3.6;
      const bodyMat = createToonMat(0xe8b059, 0.85);
      const stepMat = createToonMat(0xd49a42, 0.88);
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd700, roughness: 0.3, metalness: 0.45, flatShading: true });

      for (let i = 0; i < 3; i++) {
        const s = size * (1.12 - i * 0.04);
        const step = new THREE.Mesh(new THREE.BoxGeometry(s, 0.18, s), stepMat);
        step.position.y = 0.09 + i * 0.16;
        g.add(step);
      }
      const radius = size * 0.707;
      const mainCone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 4), bodyMat);
      mainCone.position.y = 0.45 + height / 2;
      mainCone.rotation.y = Math.PI / 4;
      g.add(mainCone);
      const capH = height * 0.18;
      const goldCap = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.18, capH, 4), goldMat);
      goldCap.position.y = 0.45 + height - capH / 2 + 0.02;
      goldCap.rotation.y = Math.PI / 4;
      g.add(goldCap);

      const portalW = size * 0.28;
      const portalH = height * 0.24;
      const portal = new THREE.Mesh(new THREE.BoxGeometry(portalW, portalH, size * 0.25), stepMat);
      portal.position.set(0, 0.45 + portalH / 2, size * 0.42);
      g.add(portal);
      const darkDoor = new THREE.Mesh(new THREE.BoxGeometry(portalW * 0.45, portalH * 0.65, 0.1), createToonMat(0x3e2723));
      darkDoor.position.set(0, 0.45 + portalH * 0.35, size * 0.54);
      g.add(darkDoor);

      // 旁邊一座小金字塔
      const subStep = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.18, 1.9), stepMat);
      subStep.position.set(3.1, 0.09, -1.3);
      g.add(subStep);
      const subCone = new THREE.Mesh(new THREE.ConeGeometry(1.25, 1.7, 4), bodyMat);
      subCone.position.set(3.1, 0.18 + 1.7 / 2, -1.3);
      subCone.rotation.y = Math.PI / 4;
      g.add(subCone);
      return g;
    }

    function makeCactusTemplate(style) {
      const cactus = new THREE.Group();
      const greenMain = createToonMat(0x558b2f);
      const greenLight = createToonMat(0x7cb342);
      const flowerMat = createToonMat(0xff4081);
      const yellowFlowerMat = createToonMat(0xffd600);

      if (style === 'saguaro') {
        const h = 1.4 + Math.random() * 0.6;
        const mainStem = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, h, 8), greenMain);
        mainStem.position.y = h / 2;
        cactus.add(mainStem);
        const topCap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), greenMain);
        topCap.position.y = h;
        cactus.add(topCap);
        const flower = new THREE.Mesh(new THREE.DodecahedronGeometry(0.09, 0), flowerMat);
        flower.position.y = h + 0.18;
        cactus.add(flower);
        const armLh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.35, 7), greenLight);
        armLh.rotation.z = Math.PI / 2;
        armLh.position.set(-0.22, h * 0.52, 0);
        cactus.add(armLh);
        const armLv = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.55, 7), greenLight);
        armLv.position.set(-0.38, h * 0.52 + 0.25, 0);
        cactus.add(armLv);
        const armRh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.32, 7), greenLight);
        armRh.rotation.z = Math.PI / 2;
        armRh.position.set(0.2, h * 0.38, 0);
        cactus.add(armRh);
        const armRv = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.48, 7), greenLight);
        armRv.position.set(0.35, h * 0.38 + 0.22, 0);
        cactus.add(armRv);
      } else if (style === 'barrel') {
        [
          { x: 0, z: 0, r: 0.34, mat: greenMain },
          { x: 0.32, z: 0.18, r: 0.22, mat: greenLight },
          { x: -0.28, z: 0.22, r: 0.2, mat: greenLight },
          { x: 0.1, z: -0.3, r: 0.18, mat: greenMain },
        ].forEach((b) => {
          const sphere = new THREE.Mesh(new THREE.DodecahedronGeometry(b.r, 1), b.mat);
          sphere.scale.set(1, 0.88, 1);
          sphere.position.set(b.x, b.r * 0.72, b.z);
          cactus.add(sphere);
          const bloom = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 5), yellowFlowerMat);
          bloom.position.set(b.x, b.r * 1.5, b.z);
          cactus.add(bloom);
        });
      } else {
        const pad1 = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.55, 8), greenMain);
        pad1.scale.set(1, 1, 0.35);
        pad1.position.y = 0.28;
        cactus.add(pad1);
        const pad2 = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.45, 8), greenLight);
        pad2.scale.set(1, 1, 0.35);
        pad2.position.set(-0.22, 0.65, 0.04);
        pad2.rotation.z = 0.35;
        cactus.add(pad2);
        const pad3 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.42, 8), greenLight);
        pad3.scale.set(1, 1, 0.35);
        pad3.position.set(0.24, 0.62, -0.03);
        pad3.rotation.z = -0.38;
        cactus.add(pad3);
        const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), flowerMat);
        fruit.position.set(-0.28, 0.88, 0.04);
        cactus.add(fruit);
      }
      return cactus;
    }

    function makeRockTemplate() {
      const g = new THREE.Group();
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), rockMat);
      rock.scale.set(1.5, 0.95, 1.15);
      rock.position.y = 0.55;
      g.add(rock);
      return g;
    }

    // 沙漠載具：駱駝、飛毯、篷車、沙船
    function createCamel() {
      const group = new THREE.Group();
      const furMat = createToonMat(0xd4a373);
      const darkFurMat = createToonMat(0xa98467);
      const blanketMat = createToonMat(0xc0392b);
      const trimMat = createToonMat(0xf1c40f);
      const woodMat = createToonMat(0x6d4c41);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.58, 1.15), furMat);
      body.position.y = 0.95;
      group.add(body);
      const hump = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), darkFurMat);
      hump.scale.set(0.85, 1.1, 1.1);
      hump.position.set(0, 1.35, -0.05);
      group.add(hump);
      const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.32, 0.72), blanketMat);
      blanket.position.set(0, 1.12, -0.05);
      group.add(blanket);
      const border = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.08, 0.75), trimMat);
      border.position.set(0, 0.98, -0.05);
      group.add(border);
      [-0.48, 0.48].forEach((cx) => {
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.42), woodMat);
        crate.position.set(cx, 1.05, -0.05);
        group.add(crate);
      });
      const neck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.26), furMat);
      neck.position.set(0, 1.32, 0.62);
      neck.rotation.x = 0.32;
      group.add(neck);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.44), furMat);
      head.position.set(0, 1.65, 0.82);
      group.add(head);
      [-0.15, 0.15].forEach((ex) => {
        const eye = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.06), createToonMat(0x222222));
        eye.position.set(ex, 1.69, 0.88);
        group.add(eye);
        const ear = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.08), darkFurMat);
        ear.position.set(ex * 0.9, 1.82, 0.68);
        group.add(ear);
      });
      [
        { x: -0.22, z: 0.42 }, { x: 0.22, z: 0.42 },
        { x: -0.22, z: -0.42 }, { x: 0.22, z: -0.42 },
      ].forEach((lc) => {
        const legPivot = new THREE.Group();
        legPivot.name = 'vehLeg';
        legPivot.position.set(lc.x, 0.72, lc.z);
        const legMesh = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.72, 0.15), furMat);
        legMesh.position.y = -0.36;
        legPivot.add(legMesh);
        group.add(legPivot);
      });
      return group;
    }

    function createMagicCarpet() {
      const group = new THREE.Group();
      const rugMat = createToonMat(0x8e44ad);
      const borderMat = createToonMat(0xf1c40f);
      const innerMat = createToonMat(0xe74c3c);
      const pillowMat = createToonMat(0x1abc9c);
      const segCount = 6;
      const segLen = 0.34;
      for (let i = 0; i < segCount; i++) {
        const segGroup = new THREE.Group();
        segGroup.name = 'vehSeg';
        segGroup.position.z = (i - (segCount - 1) / 2) * segLen;
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.06, segLen + 0.02), borderMat);
        segGroup.add(base);
        const main = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.07, segLen + 0.02), rugMat);
        segGroup.add(main);
        if (i >= 1 && i <= 4) {
          const pattern = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, segLen + 0.01), innerMat);
          segGroup.add(pattern);
        }
        group.add(segGroup);
      }
      [[-0.68, -0.95], [0.68, -0.95], [-0.68, 0.95], [0.68, 0.95]].forEach(([tx, tz]) => {
        const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.25, 5), borderMat);
        tassel.position.set(tx, -0.05, tz);
        tassel.rotation.x = tz > 0 ? -0.4 : 0.4;
        group.add(tassel);
      });
      const pillow = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.16, 8), pillowMat);
      pillow.position.set(0, 0.1, -0.15);
      group.add(pillow);
      const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), borderMat);
      lamp.scale.set(1.4, 0.8, 0.8);
      lamp.position.set(0.25, 0.12, 0.35);
      group.add(lamp);
      return group;
    }

    function createDesertWagon() {
      const group = new THREE.Group();
      const woodMat = createToonMat(0x795548);
      const darkWoodMat = createToonMat(0x4e342e);
      const clothMat1 = createToonMat(0xfff3e0);
      const clothMat2 = createToonMat(0xe67e22);
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.38, 1.85), woodMat);
      bed.position.y = 0.55;
      group.add(bed);
      const canopySegments = 5;
      const canopyLen = 1.75 / canopySegments;
      for (let i = 0; i < canopySegments; i++) {
        const arch = new THREE.Mesh(
          new THREE.CylinderGeometry(0.58, 0.58, canopyLen, 10, 1, false, 0, Math.PI),
          i % 2 === 0 ? clothMat1 : clothMat2
        );
        arch.rotation.z = Math.PI / 2;
        arch.rotation.y = Math.PI / 2;
        arch.position.set(0, 0.74, -0.875 + canopyLen / 2 + i * canopyLen);
        group.add(arch);
      }
      [-0.25, 0.25].forEach((sx) => {
        const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.9), darkWoodMat);
        shaft.position.set(sx, 0.45, 1.3);
        shaft.rotation.x = 0.15;
        group.add(shaft);
      });
      [
        { x: -0.66, y: 0.38, z: 0.55, r: 0.38 },
        { x: 0.66, y: 0.38, z: 0.55, r: 0.38 },
        { x: -0.66, y: 0.44, z: -0.58, r: 0.44 },
        { x: 0.66, y: 0.44, z: -0.58, r: 0.44 },
      ].forEach((wc) => {
        const wheelGroup = new THREE.Group();
        wheelGroup.name = 'vehWheel';
        wheelGroup.position.set(wc.x, wc.y, wc.z);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(wc.r, wc.r, 0.1, 12), darkWoodMat);
        rim.rotation.z = Math.PI / 2;
        wheelGroup.add(rim);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(wc.r * 0.55, wc.r * 0.55, 0.12, 8), woodMat);
        hub.rotation.z = Math.PI / 2;
        wheelGroup.add(hub);
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.14, wc.r * 1.8, 0.06), darkWoodMat);
        wheelGroup.add(spoke);
        group.add(wheelGroup);
      });
      return group;
    }

    function createSandSkiff() {
      const group = new THREE.Group();
      const hullMat = createToonMat(0xd35400);
      const deckMat = createToonMat(0xf5cba7);
      const woodMat = createToonMat(0x5d4037);
      const sailMat = createToonMat(0xfdfefe);
      const stripeMat = createToonMat(0x2980b9);
      const hull = new THREE.Mesh(new THREE.ConeGeometry(0.65, 2.1, 6), hullMat);
      hull.rotation.x = Math.PI / 2;
      hull.scale.set(1.0, 1.0, 0.48);
      hull.position.set(0, 0.35, 0.1);
      group.add(hull);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, 1.35), deckMat);
      deck.position.set(0, 0.48, -0.05);
      group.add(deck);
      [-0.45, 0.45].forEach((rx) => {
        const runner = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 1.85), woodMat);
        runner.position.set(rx, 0.05, 0);
        group.add(runner);
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.12), woodMat);
        strut.position.set(rx * 0.85, 0.2, 0);
        strut.rotation.z = rx > 0 ? 0.3 : -0.3;
        group.add(strut);
      });
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 2.1, 6), woodMat);
      mast.position.set(0, 1.4, 0.15);
      group.add(mast);
      const sailGroup = new THREE.Group();
      sailGroup.name = 'vehSail';
      sailGroup.position.set(0, 1.45, 0.1);
      const sailMain = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.65, 4), sailMat);
      sailMain.scale.set(0.18, 1.0, 1.0);
      sailMain.position.set(0, 0, -0.32);
      sailGroup.add(sailMain);
      const sailBand = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.85), stripeMat);
      sailBand.position.set(0, -0.25, -0.35);
      sailGroup.add(sailBand);
      group.add(sailGroup);
      return group;
    }

    const desertTemplates = [
      makeDunesTemplate(),
      makePyramidTemplate(),
      makeCactusTemplate('saguaro'),
      makeCactusTemplate('barrel'),
      makeCactusTemplate('prickly'),
      makeRockTemplate(),
    ];
    for (let i = 0; i < 26; i++) {
      const item = desertTemplates[Math.floor(Math.random() * desertTemplates.length)].clone(true);
      const side = Math.random() < 0.5 ? -1 : 1;
      item.position.set(side * (9 + Math.random() * 24), 0, 10 - Math.random() * 150);
      item.rotation.y = Math.random() * Math.PI * 2;
      item.scale.setScalar(0.7 + Math.random() * 1.1);
      desertDecor.add(item);
      desertItems.push(item);
    }

    // 沙漠載具路景（駱駝／飛毯／篷車／沙船，面向玩家方向，各型輪流取用）
    const desertVehicleTemplates = [createCamel(), createMagicCarpet(), createDesertWagon(), createSandSkiff()];
    const DESERT_VEHICLE_TYPES = ['camel', 'carpet', 'wagon', 'skiff'];
    desertVehicleTemplates.forEach((t, idx) => { t.userData.vehicleType = DESERT_VEHICLE_TYPES[idx]; });
    for (let i = 0; i < 6; i++) {
      const template = desertVehicleTemplates[i % desertVehicleTemplates.length];
      const item = template.clone(true);
      const side = Math.random() < 0.5 ? -1 : 1;
      const s = 1.5 + Math.random() * 0.7;
      item.scale.setScalar(s);
      item.position.set(side * (9 + Math.random() * 5), 0, 8 - Math.random() * 145);
      item.rotation.y = (Math.random() - 0.5) * 0.3;
      const parts = { legs: [], wheels: [], segs: [], sail: null };
      item.traverse((o) => {
        if (o.name === 'vehLeg') parts.legs.push(o);
        else if (o.name === 'vehWheel') parts.wheels.push(o);
        else if (o.name === 'vehSeg') parts.segs.push(o);
        else if (o.name === 'vehSail') parts.sail = o;
      });
      item.userData.animParts = parts;
      item.userData.phase = Math.random() * 6;
      desertDecor.add(item);
      desertItems.push(item);
    }
    // 遠方太陽
    const desertSun = new THREE.Mesh(
      new THREE.SphereGeometry(6, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0xffdf8a, fog: false })
    );
    desertSun.position.set(-28, 24, -125);
    desertDecor.add(desertSun);

    trackGroup.add(desertDecor);

    // 森林賽道路景群組（樹木模型在下方 gltfLoader 區段載入後填入）
    const forestDecor = new THREE.Group();
    trackGroup.add(forestDecor);

    // 城市街道賽道路景群組（suburban 建築模型在下方載入後填入）
    const cityDecor = new THREE.Group();
    trackGroup.add(cityDecor);

    // 賽道主題切換：sky = 天空賽道（預設）、desert = 沙漠賽道、forest = 森林賽道、city = 城市街道賽道
    let currentTrack = 'sky';
    try {
      const savedTrack = localStorage.getItem('spaceRunnerTrack');
      if (savedTrack === 'desert' || savedTrack === 'sky' || savedTrack === 'forest' || savedTrack === 'city') currentTrack = savedTrack;
    } catch (e) {}

    function setGridColors(centerColor, gridColor) {
      const z = gridHelper.position.z;
      trackGroup.remove(gridHelper);
      gridHelper.geometry.dispose();
      gridHelper.material.dispose();
      gridHelper = makeCurvedGrid(centerColor, gridColor);
      gridHelper.position.z = z;
      trackGroup.add(gridHelper);
    }

    function applyTrackTheme(theme) {
      currentTrack = theme === 'desert' || theme === 'forest' || theme === 'city' ? theme : 'sky';
      try { localStorage.setItem('spaceRunnerTrack', currentTrack); } catch (e) {}
      if (trackSelectEl) trackSelectEl.value = currentTrack;
      const desert = currentTrack === 'desert';
      const forest = currentTrack === 'forest';
      const city = currentTrack === 'city';

      scene.background.set(city ? 0x93a7c4 : forest ? 0xa9c68f : desert ? 0xf2c078 : 0x050510);
      scene.fog.color.set(city ? 0xa7b8cc : forest ? 0xb7d2a3 : desert ? 0xeec27f : 0x050510);
      scene.fog.density = city ? 0.012 : forest ? 0.013 : desert ? 0.011 : 0.018;
      ambientLight.color.set(city ? 0xdbeafe : forest ? 0xe8f5d8 : desert ? 0xffe6bf : 0xffffff);
      ambientLight.intensity = city ? 0.7 : forest ? 0.75 : desert ? 0.85 : 0.6;
      dirLight.color.set(city ? 0xffd9b0 : forest ? 0xe6ffb8 : desert ? 0xffd9a0 : 0x38bdf8);
      dirLight.intensity = city ? 1.9 : forest ? 1.8 : desert ? 2.1 : 1.5;
      backLight.intensity = currentTrack === 'sky' ? 2 : 0.4;
      roadBaseMat.color.set(city ? 0x46505c : forest ? 0x8f7d5a : desert ? 0xdcb978 : 0x39304f);
      leftRailMat.color.set(city ? 0x9aa7b8 : forest ? 0xffa94d : desert ? 0xff8a5c : 0xff9ec7);
      rightRailMat.color.set(city ? 0xf1f5f9 : forest ? 0xffd98e : desert ? 0xffe08a : 0x8fd8f2);
      leftDividerMat.color.set(city ? 0xf8fafc : forest ? 0x7fb069 : desert ? 0xc2703e : 0xffd98e);
      rightDividerMat.color.set(city ? 0xfacc15 : forest ? 0xe3c878 : desert ? 0xa9bd6a : 0x9fe8c0);
      setGridColors(
        city ? 0xe5e7eb : forest ? 0x6d9e4a : desert ? 0xb45309 : 0xffb7d5,
        city ? 0x7c8798 : forest ? 0xb3bd8f : desert ? 0xcaa26a : 0xb3a6e0
      );
      if (stars) stars.visible = true;
      desertDecor.visible = desert;
      forestDecor.visible = forest;
      cityDecor.visible = city;
    }
    if (trackSelectEl) {
      trackSelectEl.addEventListener('change', () => applyTrackTheme(trackSelectEl.value));
    }
    applyTrackTheme(currentTrack);

    // 4. 建立玩家模型（b.glb）
    const playerGroup = new THREE.Group();
    let playerMixer = null;
    let playerActions = {};

    function playAnimFor(mixer, actions, name, loop = THREE.LoopRepeat) {
      let action = actions[name] || (name === 'sprint' ? actions.walk : null) || actions['idle'];
      if (!action || !mixer) return;
      Object.values(actions).forEach((a) => a.stop());
      action.reset();
      action.setLoop(loop, Infinity);
      action.clampWhenFinished = loop !== THREE.LoopRepeat;
      action.play();
    }
    function playPlayerAnimation(name, loop = THREE.LoopRepeat) {
      playAnimFor(playerMixer, playerActions, name, loop);
    }

    const gltfLoader = new GLTFLoader();
    gltfLoader.setMeshoptDecoder(MeshoptDecoder); // b.glb 使用 Meshopt 壓縮

    // 可選角色：A 方塊小人（a.glb）／B 騎士（b.glb，有骨架動畫）／C 圓球夥伴（c.glb）／D 積木小人（d.glb，有 walk/jump 動畫）
    let playerModel = null;
    let playerLoadToken = 0;
    // 角色對照表：id → characters/ 內的 GLB 檔（bean = 程序化糖豆人，無外部模型檔）
    const PLAYER_CHARACTERS = {
      a: 'a.glb', b: 'b.glb', c: 'c.glb', d: 'd.glb',
      santa: 'lazarosv-santa-3183.glb',
      snowman: 'u_tt01jp30jo-snowman-4528.glb',
      snowman2: 'pixellabs-snowman-3549.glb',
      penguin: 'pixellabs-cute-penguin-5764.glb',
      gingerbread: 'eiacreations-gingerbread-man-6985.glb',
      bear: 'tiny_planet_friends_3d-bear-3100.glb',
      bear2: 'wings_of_freedom-bear-3111.glb',
      boy: 'tiny_planet_friends_3d-boy-3198.glb',
      bean: null,
    };
    // 糖豆人（比照拼字生存戰造型：膠囊身體＋號碼布，面向 +Z，與 GLB 角色同一套正規化）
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
    // 以模型實際邊界調整大小（高度 1.8）、轉向 -Z、置中貼地（GLB 與程序糖豆人共用）
    function normalizeCharacterModel(model) {
      const initBox = new THREE.Box3().setFromObject(model);
      const initSize = initBox.getSize(new THREE.Vector3());
      if (initSize.y > 0) model.scale.setScalar(1.8 / initSize.y);
      model.rotation.y = Math.PI;
      const box = new THREE.Box3().setFromObject(model);
      const center = box.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -box.min.y, -center.z);
      model.userData.baseY = model.position.y;
    }
    let currentCharacter = 'b';
    try {
      const savedChar = localStorage.getItem('spaceRunnerCharacter');
      if (savedChar && Object.prototype.hasOwnProperty.call(PLAYER_CHARACTERS, savedChar)) currentCharacter = savedChar;
    } catch (e) {}

    function loadPlayerCharacter(charId) {
      const token = ++playerLoadToken;
      if (playerModel) {
        playerGroup.remove(playerModel);
        playerModel = null;
      }
      playerMixer = null;
      playerActions = {};
      if (charId === 'bean') {
        const model = makeBeanCharacter('#ff5da2', '01');
        normalizeCharacterModel(model);
        playerGroup.add(model);
        playerModel = model;
        return;
      }
      const charFile = PLAYER_CHARACTERS[charId] || 'b.glb';
      gltfLoader.load(
        `characters/${charFile}`,
        (gltf) => {
          if (token !== playerLoadToken) return; // 已切換到別的角色，忽略過期回呼
          const model = gltf.scene;

          normalizeCharacterModel(model);

          playerGroup.add(model);
          playerModel = model;

          if (gltf.animations && gltf.animations.length) {
            playerMixer = new THREE.AnimationMixer(model);
            gltf.animations.forEach((clip) => {
              playerActions[clip.name] = playerMixer.clipAction(clip);
            });
            playPlayerAnimation('sprint');
          }
        },
        undefined,
        (error) => {
          if (token === playerLoadToken) console.error(`無法載入角色 ${charId}.glb：`, error);
        }
      );
    }
    if (characterSelectEl) {
      characterSelectEl.value = currentCharacter;
      characterSelectEl.addEventListener('change', () => {
        currentCharacter = characterSelectEl.value;
        try { localStorage.setItem('spaceRunnerCharacter', currentCharacter); } catch (e) {}
        loadPlayerCharacter(currentCharacter);
      });
    }
    loadPlayerCharacter(currentCharacter);

    // 二號玩家載入（角色與一號不同：優先 B，未選 B 時依序取其他角色）
    let player2LoadToken = 0;
    function loadPlayer2Character(charId) {
      const token = ++player2LoadToken;
      if (player2Model) {
        player2Group.remove(player2Model);
        player2Model = null;
      }
      player2Mixer = null;
      player2Actions = {};
      player2CharId = charId;
      if (charId === 'bean') {
        const model = makeBeanCharacter('#38bdf8', '02');
        normalizeCharacterModel(model);
        player2Group.add(model);
        player2Model = model;
        return;
      }
      const charFile2 = PLAYER_CHARACTERS[charId] || 'b.glb';
      gltfLoader.load(
        `characters/${charFile2}`,
        (gltf) => {
          if (token !== player2LoadToken) return;
          const model = gltf.scene;
          normalizeCharacterModel(model);
          player2Group.add(model);
          player2Model = model;
          if (gltf.animations && gltf.animations.length) {
            player2Mixer = new THREE.AnimationMixer(model);
            gltf.animations.forEach((clip) => {
              player2Actions[clip.name] = player2Mixer.clipAction(clip);
            });
            playAnimFor(player2Mixer, player2Actions, 'sprint');
          }
        },
        undefined,
        (error) => {
          if (token === player2LoadToken) console.error(`無法載入二號角色 ${charId}.glb：`, error);
        }
      );
    }
    function ensurePlayer2() {
      const desired = opponentChar || ['b', 'a', 'c', 'd', 'bean', 'santa', 'snowman', 'penguin', 'gingerbread', 'bear', 'boy'].find((c) => c !== currentCharacter) || 'b';
      if (player2CharId !== desired) loadPlayer2Character(desired);
    }

    // 模式切換：1p 單人 / 2p 雙人競速（本機）/ online 線上雙人（PeerJS，存本機，下次開啟套用）
    try {
      const savedMode = localStorage.getItem('spaceRunnerMode');
      is2P = savedMode === '2p';
      isOnlineMode = savedMode === 'online';
    } catch (e) {}
    function applyMode(modeVal) {
      const mode = modeVal === true ? '2p' : modeVal === false ? '1p' : modeVal;
      is2P = mode === '2p';
      isOnlineMode = mode === 'online';
      try { localStorage.setItem('spaceRunnerMode', mode); } catch (e) {}
      if (modeSelectEl) modeSelectEl.value = mode;
      if (hudP2El) hudP2El.style.display = is2P || isOnlineMode ? 'block' : 'none';
      const nick2Label = document.getElementById('label-nickname2');
      if (nick2Label) nick2Label.style.display = is2P ? '' : 'none';
      if (nickname2InputEl) nickname2InputEl.style.display = is2P ? '' : 'none';
      const tp2 = document.getElementById('touch-controls-p2');
      if (tp2) tp2.style.display = is2P ? 'flex' : 'none';
      const onlinePanel = document.getElementById('online-panel');
      if (onlinePanel) onlinePanel.style.display = isOnlineMode ? 'flex' : 'none';
      if (is2P) {
        ensurePlayer2();
        player2Group.visible = true;
      } else {
        player2Group.visible = false;
      }
      if (!isOnlineMode) stopOnlineTransport();
    }
    if (modeSelectEl) {
      modeSelectEl.value = isOnlineMode ? 'online' : is2P ? '2p' : '1p';
      modeSelectEl.addEventListener('change', () => applyMode(modeSelectEl.value));
    }

    // 線上雙人（PeerJS WebRTC，免伺服器；兩台電腦各開本頁以房號連線）
    let onlineRole = null, onlinePeer = null, onlineConn = null;
    let onlineRaceStarted = false, onlineRaceEnded = false, localAlive = true;
    let opponentFinished = false; // 對手已陣亡（自己可繼續玩到陣亡才結算）
    let onlineStateTimer = null, opponentState = null, onlineStartRetryTimer = null;

    function setOnlineStatus(text) {
      const el = document.getElementById('online-status');
      if (el) el.textContent = text;
    }
    function onlineSend(data) {
      if (onlineConn && onlineConn.open) onlineConn.send(data);
    }
    function localRaceState() {
      return {
        score: Math.floor(score),
        seconds: Math.floor(runSeconds),
        hp,
        alive: localAlive,
        x: playerGroup.position.x,
        y: playerGroup.position.y,
        rz: playerGroup.rotation.z,
        jumping: isJumping,
        dive: diveTimer > 0,
        char: currentCharacter,
      };
    }
    function sendOnlineState() {
      if (onlineRaceStarted && !onlineRaceEnded) onlineSend({ type: 'state', state: localRaceState() });
    }
    function startOnlineStateTimer() {
      stopOnlineStateTimer();
      onlineStateTimer = setInterval(sendOnlineState, 200);
    }
    function stopOnlineStateTimer() {
      if (onlineStateTimer) { clearInterval(onlineStateTimer); onlineStateTimer = null; }
    }
    function stopOnlineStartRetry() {
      if (onlineStartRetryTimer) { clearInterval(onlineStartRetryTimer); onlineStartRetryTimer = null; }
    }
    function stopOnlineTransport() {
      stopOnlineStateTimer();
      stopOnlineStartRetry();
      onlineRaceStarted = false;
      onlineRaceEnded = false;
      opponentFinished = false;
      onlineRole = null;
      opponentState = null;
      if (onlineConn) { try { onlineConn.close(); } catch (e) {} onlineConn = null; }
      if (onlinePeer) { try { onlinePeer.destroy(); } catch (e) {} onlinePeer = null; }
    }
    function setupOnlineConn() {
      onlineConn.on('data', handleOnlineData);
      onlineConn.on('close', () => {
        if (!onlineRaceStarted || onlineRaceEnded) { setOnlineStatus('對手已離線'); return; }
        if (!localAlive) {
          // 自己已陣亡、對手離線：以最後已知分數判定
          const mine = Math.floor(score);
          const theirs = opponentState ? Math.floor(opponentState.score || 0) : 0;
          setOnlineStatus('對手已離線，以最後分數判定');
          endOnlineRace(mine > theirs ? true : mine < theirs ? false : 'draw');
        } else if (opponentFinished) {
          // 對手已先陣亡又離線：自己繼續玩到陣亡才結算
          setOnlineStatus('對手已陣亡並離線，你可繼續挑戰最高分');
          showFloatingMessage('對手已陣亡！繼續挑戰到陣亡再結算', '#4ade80');
        } else {
          setOnlineStatus('對手已離線，判定獲勝');
          endOnlineRace(true);
        }
      });
    }
    function handleOnlineData(data) {
      if (!data) return;
      if (data.type === 'state') {
        opponentState = data.state;
        if (data.state.char && data.state.char !== opponentChar) {
          opponentChar = data.state.char;
          ensurePlayer2();
        }
        if (score2El) score2El.textContent = Math.floor(data.state.score || 0);
        if (hp2DisplayEl) {
          const ohp = Math.max(0, Math.min(5, data.state.hp ?? 5));
          hp2DisplayEl.textContent = '❤️'.repeat(ohp) + '🖤'.repeat(5 - ohp);
        }
        if (onlineRaceStarted && !onlineRaceEnded && data.state.alive === false && !opponentFinished) {
          opponentFinished = true;
          if (localAlive) {
            // 對手先陣亡：自己繼續玩，直到自己陣亡才結算（不結束本局）
            showFloatingMessage('對手已陣亡！繼續挑戰到陣亡再結算', '#4ade80');
            setOnlineStatus('對手已陣亡，你可繼續挑戰最高分，陣亡後再結算');
          } else {
            // 雙方皆陣亡：以分數判定（平手為 draw）
            const mine = Math.floor(score);
            const theirs = Math.floor(data.state.score || 0);
            endOnlineRace(mine > theirs ? true : mine < theirs ? false : 'draw');
          }
        }
      } else if (data.type === 'start') {
        beginOnlineRace();
      } else if (data.type === 'finish') {
        // 對手已結束（先陣亡或後陣亡），雙方以最終分數結算
        if (data.score != null && opponentState) {
          opponentState = { ...opponentState, alive: false, score: data.score, seconds: data.seconds ?? opponentState.seconds };
        }
        opponentFinished = true;
        if (onlineRaceStarted && !onlineRaceEnded && !localAlive) {
          const mine = Math.floor(score);
          const theirs = Math.floor(data.score ?? (opponentState ? opponentState.score || 0 : 0));
          endOnlineRace(mine > theirs ? true : mine < theirs ? false : 'draw');
        }
      } else if (data.type === 'ackWin') {
        // 對手確認其獲勝（我已陣亡在先）
        if (onlineRaceStarted && !onlineRaceEnded && !localAlive) endOnlineRace(false);
      } else if (data.type === 'startAck') {
        stopOnlineStartRetry(); // 對手已收到開始訊號並開賽
      } else if (data.type === 'hello') {
        setOnlineStatus(`對手「${data.nickname || '二號玩家'}」已加入，等待房主開始`);
        const btn = document.getElementById('btn-online-start');
        if (btn && onlineRole === 'host') btn.disabled = false;
      }
    }
    // 線上對手影子分身（使用 player2Group 渲染對方角色，位置由狀態包同步）
    let ghostPrevJumping = false;
    let ghostPrevDive = false;
    function updateOnlineGhost(delta) {
      if (!isOnlineMode || !opponentState) return;
      ensurePlayer2();
      if (opponentState.alive === false) { player2Group.visible = false; return; } // 對手已陣亡，影子分身退場
      player2Group.visible = true;
      const tx = opponentState.x || 0;
      const ty = opponentState.y || 0;
      player2Group.position.x += (tx - player2Group.position.x) * Math.min(1, 10 * delta);
      player2Group.position.y += (ty - player2Group.position.y) * Math.min(1, 12 * delta);
      player2Group.position.z = 0.8;
      player2Group.rotation.z += ((opponentState.rz || 0) - player2Group.rotation.z) * Math.min(1, 10 * delta);
      if (opponentState.dive) {
        player2Group.rotation.x = -0.18;
        player2Group.scale.set(1.12, 0.58, 1.08);
      } else {
        player2Group.rotation.x += (0 - player2Group.rotation.x) * Math.min(1, 15 * delta);
        player2Group.scale.lerp(_oneScale, Math.min(1, 15 * delta));
      }
      if (player2Mixer) player2Mixer.update(delta);
      const nowJumping = !!opponentState.jumping;
      if (nowJumping && !ghostPrevJumping) playAnimFor(player2Mixer, player2Actions, 'jump', THREE.LoopOnce);
      else if (!nowJumping && ghostPrevJumping && !opponentState.dive) playAnimFor(player2Mixer, player2Actions, 'sprint');
      if (opponentState.dive && !ghostPrevDive) playAnimFor(player2Mixer, player2Actions, 'crouch', THREE.LoopRepeat);
      ghostPrevJumping = nowJumping;
      ghostPrevDive = !!opponentState.dive;
      if (!player2Mixer && player2Model) {
        const bob = !nowJumping && !opponentState.dive ? Math.abs(Math.sin(clock.elapsedTime * 10)) * 0.08 : 0;
        player2Model.position.y = (player2Model.userData.baseY || 0) + bob;
      }
    }

    function beginOnlineRace() {
      if (onlineRaceStarted) return; // 重複的開始訊息不重啟
      onlineRaceEnded = false;
      localAlive = true;
      opponentFinished = false;
      onlineRaceStarted = true;
      try {
        startGame();
      } catch (e) {
        onlineRaceStarted = false;
        console.error('線上開賽失敗：', e);
        setOnlineStatus('開賽失敗：' + e.message);
        return;
      }
      startOnlineStateTimer();
      onlineSend({ type: 'startAck' });
    }
    function endOnlineRace(won) {
      if (onlineRaceEnded) return;
      onlineRaceEnded = true;
      stopOnlineStateTimer();
      stopOnlineStartRetry();
      isPlaying = false;
      deactivateShield(false);
      if (won === true) sound.playShieldActivate();
      const myScore = Math.floor(score);
      const oppScore = opponentState ? Math.floor(opponentState.score || 0) : 0;
      let isNewRecord = false;
      if (myScore > highScore) {
        highScore = myScore;
        localStorage.setItem('space_runner_high_score', highScore);
        highScoreEl.textContent = highScore;
        isNewRecord = true;
      }
      if (myScore > 0) {
        saveLeaderboardRecord(currentNickname(), myScore, runSeconds);
        pushLeaderboardRecord(currentNickname(), myScore, runSeconds);
      }
      renderLeaderboard();
      overlayTitle.textContent = won === 'draw' ? '平手！' : won ? '您獲勝了！' : '對方獲勝！';
      overlayDesc.textContent = `您 ${myScore} 分 · 對手 ${oppScore} 分`;
      finalScoreEl.textContent = myScore;
      finalScorePanel.classList.add('visible');
      showAward(myScore, isNewRecord, currentNickname());
      startBtn.textContent = '再玩一次';
      overlay.classList.remove('hidden');
      onlineRaceStarted = false; // 比賽結束，回到未開賽狀態（可重新建立／加入房間）
      setOnlineStatus(won === 'draw' ? '平手！可重新建立房間再來一局' : won ? '恭喜獲勝！可重新建立房間再來一局' : '惜敗，再建立房間挑戰一次');
    }
    function genRoomCode() {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = '';
      for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
      return code;
    }
    document.getElementById('btn-create-room')?.addEventListener('click', () => {
      if (typeof Peer === 'undefined') { setOnlineStatus('PeerJS 載入失敗，請檢查網路'); return; }
      stopOnlineTransport();
      onlineRole = 'host';
      const code = genRoomCode();
      onlinePeer = new Peer('klnes-runner-' + code, { config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] } });
      setOnlineStatus('建立房間中…');
      onlinePeer.on('open', () => {
        document.getElementById('room-code-display').textContent = '房號：' + code;
        setOnlineStatus(`房號 ${code}，等待對手加入…`);
      });
      onlinePeer.on('connection', (conn) => {
        onlineConn = conn;
        setupOnlineConn();
        conn.on('open', () => setOnlineStatus('對手連線已建立，等待其加入確認…'));
        // 尚未收到對手的 hello 前不啟用開始鈕（避免開始訊息在連線完全建立前送出而漏接）
        setOnlineStatus('對手連線中，等待其加入確認…');
      });
      onlinePeer.on('error', (err) => {
        setOnlineStatus('連線錯誤：' + err.type + '（房號可能被占用，換一組再建立）');
      });
    });
    document.getElementById('btn-join-room')?.addEventListener('click', () => {
      if (typeof Peer === 'undefined') { setOnlineStatus('PeerJS 載入失敗，請檢查網路'); return; }
      const code = (document.getElementById('room-code-input')?.value || '').trim().toUpperCase();
      if (!code) { setOnlineStatus('請先輸入房號'); return; }
      stopOnlineTransport();
      onlineRole = 'guest';
      onlinePeer = new Peer({ config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] } });
      setOnlineStatus('連線中…');
      let joinAttempts = 0;
      const attemptConnect = () => {
        onlineConn = onlinePeer.connect('klnes-runner-' + code, { reliable: true });
        setupOnlineConn();
        onlineConn.on('open', () => {
          setOnlineStatus('已加入房間，等待房主開始…');
          onlineSend({ type: 'hello', nickname: currentNickname() });
          // 持續送出加入確認直到開賽（避免第一則 hello 在房主端處理前遺失）
          const helloTimer = setInterval(() => {
            if (!onlineRaceStarted && onlineConn && onlineConn.open) {
              onlineSend({ type: 'hello', nickname: currentNickname() });
            } else {
              clearInterval(helloTimer);
            }
          }, 1000);
        });
      };
      onlinePeer.on('open', attemptConnect);
      onlinePeer.on('error', (err) => {
        if (err.type === 'peer-unavailable' && joinAttempts < 3) {
          joinAttempts++;
          setOnlineStatus(`找不到此房號（第 ${joinAttempts} 次重試，請確認房主已建立房間並保持頁面開啟）`);
          setTimeout(attemptConnect, 1200);
        } else {
          setOnlineStatus(err.type === 'peer-unavailable' ? '找不到此房號：請確認房號正確、房主頁面仍開啟且已點「建立房間」' : '連線錯誤：' + err.type);
        }
      });
    });
    document.getElementById('btn-online-start')?.addEventListener('click', () => {
      if (onlineRole !== 'host') return;
      onlineSend({ type: 'start' });
      beginOnlineRace();
      // 開始訊息重送直到對方回覆 startAck（避免連線尚未完全建立時漏接）
      stopOnlineStartRetry();
      onlineStartRetryTimer = setInterval(() => {
        if (!onlineRaceStarted || onlineRaceEnded) { stopOnlineStartRetry(); return; }
        onlineSend({ type: 'start' });
      }, 800);
    });
    // 初始套用延到 player2Group 建立後（見下方 groundShadow2 建立處）

    // 森林賽道樹木（trees 資料夾，高度與槺榔大冒險來源設定一致；4.glb 為露營場景不採用）
    const TREE_FILES = [
      { f: 'trees/2.glb', h: 10 },
      { f: 'trees/3.glb', h: 3.5 },
      { f: 'trees/5.glb', h: 10 },
      { f: 'trees/6.glb', h: 13 },
      { f: 'trees/7.glb', h: 14 },
    ];
    const forestTemplates = [];
    const forestItems = [];
    let forestLoaded = 0;

    function spawnForestTrees() {
      for (let i = 0; i < 30; i++) {
        const item = forestTemplates[Math.floor(Math.random() * forestTemplates.length)].clone(true);
        const side = Math.random() < 0.5 ? -1 : 1;
        item.position.set(side * (8 + Math.random() * 20), 0, 12 - Math.random() * 150);
        item.rotation.y = Math.random() * Math.PI * 2;
        item.scale.setScalar(0.85 + Math.random() * 0.45);
        forestDecor.add(item);
        forestItems.push(item);
      }
    }
    function forestSettled() {
      forestLoaded++;
      if (forestLoaded === TREE_FILES.length && forestTemplates.length && forestItems.length === 0) {
        spawnForestTrees();
      }
    }

    TREE_FILES.forEach((def) => {
      gltfLoader.load(
        def.f,
        (gltf) => {
          const model = gltf.scene;
          model.traverse((o) => {
            if (o.isMesh && o.material) {
              (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => applyCurvedShader(m));
            }
          });
          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3());
          // 依高度表縮放（寬深另以 13 為上限，與來源 normalizeProp 一致）
          const scale = Math.min(
            def.h / (size.y || 1),
            13 / (size.x || 1),
            13 / (size.z || 1)
          );
          model.scale.setScalar(scale);
          const scaledBox = new THREE.Box3().setFromObject(model);
          const center = scaledBox.getCenter(new THREE.Vector3());
          model.position.set(-center.x, -scaledBox.min.y, -center.z);
          const holder = new THREE.Group();
          holder.add(model);
          forestTemplates.push(holder);
          forestSettled();
        },
        undefined,
        (error) => {
          console.error(`無法載入樹木模型 ${def.f}：`, error);
          forestSettled();
        }
      );
    });

    // 城市街道賽道建物（suburban 資料夾：a–u 型建築 + 行道樹，共用 Textures/colormap.png）
    const CITY_FILES = Array.from({ length: 21 }, (_, i) => ({
      f: `suburban/building-type-${String.fromCharCode(97 + i)}.glb`,
      h: 9 + ((i * 37) % 7), // 高度 9~15 隨機感（固定表避免每次不同）
    })).concat([
      { f: 'suburban/tree-large.glb', h: 7, tree: true },
      { f: 'suburban/tree-small.glb', h: 4.5, tree: true },
    ]);
    const cityTemplates = [];
    const cityItems = [];
    let cityLoaded = 0;

    // 房屋顏色自由變化：每次出現從粉彩調色盤抽一種著色（複製材質後乘上色票；樹木不著色）
    const HOUSE_TINTS = [0xffffff, 0xffe3c2, 0xcfe8ff, 0xd8f3dc, 0xfff1a8, 0xffd6e8, 0xdccfff, 0xffc9b8, 0xbfe3dd, 0xfde68a];
    function tintHouse(item) {
      const tint = HOUSE_TINTS[Math.floor(Math.random() * HOUSE_TINTS.length)];
      item.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const oldMat = o.material;
        const mat = oldMat.clone();
        mat.color.set(tint);
        o.material = mat;
        if (oldMat.userData && oldMat.userData.__tinted) oldMat.dispose();
        mat.userData.__tinted = true;
      });
    }

    function spawnCityItems() {
      for (let i = 0; i < 26; i++) {
        const template = cityTemplates[Math.floor(Math.random() * cityTemplates.length)];
        const item = template.clone(true);
        const side = Math.random() < 0.5 ? -1 : 1;
        const s = 0.85 + Math.random() * 0.4;
        item.scale.setScalar(s);
        // 依建物深度退到車道外：路緣 5.3 + 建物朝向道路的半深 + 人行道間隙
        const halfDepth = ((template.userData && template.userData.halfZ) || 3) * s;
        item.position.set(side * (5.3 + halfDepth + 1.8 + Math.random() * 4), 0, 12 - Math.random() * 155);
        // 建築正面朝向道路（左側朝 +X、右側朝 -X），些微隨機偏角
        item.rotation.y = (side < 0 ? Math.PI / 2 : -Math.PI / 2) + (Math.random() - 0.5) * 0.15;
        if (!(template.userData && template.userData.isTree)) tintHouse(item);
        cityDecor.add(item);
        cityItems.push(item);
      }
    }
    function citySettled() {
      cityLoaded++;
      if (cityLoaded === CITY_FILES.length && cityTemplates.length && cityItems.length === 0) {
        spawnCityItems();
      }
    }

    CITY_FILES.forEach((def) => {
      gltfLoader.load(
        def.f,
        (gltf) => {
          const model = gltf.scene;
          model.traverse((o) => {
            if (o.isMesh && o.material) {
              (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => applyCurvedShader(m));
            }
          });
          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3());
          const scale = Math.min(
            def.h / (size.y || 1),
            12 / (size.x || 1),
            12 / (size.z || 1)
          );
          model.scale.setScalar(scale);
          const scaledBox = new THREE.Box3().setFromObject(model);
          const center = scaledBox.getCenter(new THREE.Vector3());
          model.position.set(-center.x, -scaledBox.min.y, -center.z);
          const holder = new THREE.Group();
          holder.add(model);
          const scaledSize = scaledBox.getSize(new THREE.Vector3());
          holder.userData.halfX = scaledSize.x / 2;
          holder.userData.halfZ = scaledSize.z / 2;
          holder.userData.isTree = !!def.tree;
          cityTemplates.push(holder);
          citySettled();
        },
        undefined,
        (error) => {
          console.error(`無法載入建築模型 ${def.f}：`, error);
          citySettled();
        }
      );
    });

    playerGroup.position.set(0, 0, 2);
    scene.add(playerGroup);

    // 能量護盾球罩（半透明綠色，啟動時包覆騎士）
    const shieldDomeMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.32,
    });
    const shieldDome = new THREE.Mesh(new THREE.SphereGeometry(1.55, 24, 24), shieldDomeMat);
    shieldDome.position.y = 0.95;
    shieldDome.visible = false;
    playerGroup.add(shieldDome);

    // 地面定位光圈（跳得越高光圈越小，幫助判斷落點車道）
    const groundShadowGeo = new THREE.RingGeometry(0.4, 0.95, 24);
    groundShadowGeo.rotateX(-Math.PI / 2);
    const groundShadow = new THREE.Mesh(groundShadowGeo, new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    }));
    groundShadow.position.set(0, 0.03, 2);
    groundShadow.visible = false;
    trackGroup.add(groundShadow);

    // 二號玩家（雙人競速）：模型群組、護盾球罩與落地光圈（位置在 z=0.8，略在前方）
    const player2Group = new THREE.Group();
    const shieldDome2Mat = new THREE.MeshStandardMaterial({
      color: 0xfb923c, emissive: 0xea580c, emissiveIntensity: 0.5, transparent: true, opacity: 0.32,
    });
    const shieldDome2 = new THREE.Mesh(new THREE.SphereGeometry(1.55, 24, 24), shieldDome2Mat);
    shieldDome2.position.y = 0.95;
    shieldDome2.visible = false;
    player2Group.add(shieldDome2);
    player2Group.position.set(0, 0, 0.8);
    player2Group.visible = false;
    scene.add(player2Group);
    const groundShadow2 = new THREE.Mesh(groundShadowGeo, new THREE.MeshBasicMaterial({
      color: 0xfb923c, transparent: true, opacity: 0.45, side: THREE.DoubleSide,
    }));
    groundShadow2.position.set(0, 0.03, 0.8);
    groundShadow2.visible = false;
    trackGroup.add(groundShadow2);
    applyMode(isOnlineMode ? 'online' : is2P ? '2p' : '1p'); // 群組就緒後再套用模式

    // 視角切換：third = 第三人稱（預設，每次開啟皆為第三人稱）、first = 第一人稱（遊戲中按 V 也可切換）
    let currentView = 'third';
    // 第一人稱攝影機平滑跟隨用的暫存座標（避免視角突然翻轉）
    let fpCamX = 0, fpCamY = 1.6, fpLookX = 0;
    function applyView(view) {
      currentView = view === 'first' ? 'first' : 'third';
      if (viewSelectEl) viewSelectEl.value = currentView;
      fpCamX = playerGroup.position.x;
      fpCamY = playerGroup.position.y + 1.6;
      fpLookX = playerGroup.position.x * 0.6;
    }
    if (viewSelectEl) {
      viewSelectEl.value = currentView;
      viewSelectEl.addEventListener('change', () => applyView(viewSelectEl.value));
    }

    // 5. 建立背景星空粒子（圓形柔邊小圓點貼圖，避免預設方點）
    function makeRoundDotTexture() {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const ctx = c.getContext('2d');
      const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.4, 'rgba(255,255,255,0.9)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    }
    function createStars() {
      const starCount = 600;
      const positions = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 120;
        positions[i * 3 + 1] = Math.random() * 50 + 2;
        positions[i * 3 + 2] = -Math.random() * 140 + 10;
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const starMat = new THREE.PointsMaterial({
        color: 0xe2e8f0,
        size: 0.5,
        map: makeRoundDotTexture(),
        transparent: true,
        depthWrite: false,
        alphaTest: 0.01,
      });
      stars = new THREE.Points(starGeo, starMat);
      trackGroup.add(stars);
    }
    createStars();
    if (stars) stars.visible = true; // 所有賽道天空皆顯示圓形星點

    // 6. 障礙物生成系統（主題道具可選：聖誕節／萬聖節，開場選單切換）
    const OBSTACLE_THEMES = {
      christmas: [
        "christmas/arkiweez-candycane-5975.glb",
        "christmas/dezyne_3d-merry-christmas-1533.glb",
        "characters/eiacreations-gingerbread-man-6985.glb",
        "christmas/gino_48-christmas-ball-3176.glb",
        "christmas/gino_48-gift-6776.glb",
        "christmas/junikastudio-gift-157.glb",
        "christmas/lazarosv-present-4093.glb",
        "characters/lazarosv-santa-3183.glb",
        "christmas/mafe70-christmas-3336.glb",
        "christmas/pixellabs-christmas-2708.glb",
        "characters/pixellabs-cute-penguin-5764.glb",
        "christmas/pixellabs-snow-3062.glb",
        "characters/pixellabs-snowman-3075.glb",
        "characters/pixellabs-snowman-3549.glb",
        "christmas/pixellabs-wooden-signpost-6626.glb",
        "christmas/the_iop-christmas-3045.glb",
        "christmas/the_iop-christmas-tree-2994.glb",
        "characters/tiny_planet_friends_3d-bear-3100.glb",
        "christmas/tiny_planet_friends_3d-bell-3049.glb",
        "characters/tiny_planet_friends_3d-boy-3198.glb",
        "christmas/tiny_planet_friends_3d-christmas-3142.glb",
        "christmas/tiny_planet_friends_3d-christmas-3144.glb",
        "christmas/tiny_planet_friends_3d-decorate-3101.glb",
        "christmas/tiny_planet_friends_3d-hat-3194.glb",
        "christmas/tiny_planet_friends_3d-pine-tree-3146.glb",
        "christmas/tiny_planet_friends_3d-sleigh-3076.glb",
        "christmas/tiny_planet_friends_3d-sock-3078.glb",
        "christmas/tiny_planet_friends_3d-star-3034.glb",
        "christmas/tiny_planet_friends_3d-the-bag-3104.glb",
        "christmas/tiny_planet_friends_3d-thiết-kế-3048.glb",
        "characters/u_tt01jp30jo-snowman-4528.glb",
        "characters/wings_of_freedom-bear-3111.glb",
        "christmas/wings_of_freedom-christmas-3058.glb",
        "christmas/wings_of_freedom-noel-3014.glb",
        "christmas/wings_of_freedom-pine-3182.glb",
        "christmas/wings_of_freedom-pine-tree-3153.glb",
        "christmas/wings_of_freedom-sock-3108.glb",
        "christmas/wings_of_freedom-village-3155.glb",
      ],
      halloween: [
        'obstacles/Coffin.glb',
        'obstacles/Grave.glb',
        'obstacles/Gravestone-lrEHKjTy29.glb',
        'obstacles/Jackolantern.glb',
        'obstacles/Pumpkin Orange Jacko.glb',
        'obstacles/Skull.glb',
        'obstacles/Ribcage.glb',
        'obstacles/Skull Candle.glb',
        'obstacles/Shrine.glb',
        'obstacles/Bench-cp2QnHh7bf.glb',
      ],
    };
    let obstacleTemplates = [];
    const obstaclePool = new Map(); // tplIdx -> 可重用的障礙物 holder（須在首次套用主題前初始化）
    let obstacleTemplateTheme = null;
    let obstacleLoadToken = 0;

    function loadObstacleTemplates(theme) {
      if (obstacleTemplateTheme === theme) return;
      // 切換主題時清除場上舊障礙物並清空舊池（模板索引對應已改變）
      obstacles.forEach((o) => {
        trackGroup.remove(o.mesh);
        o.mesh.visible = false;
      });
      obstacles = [];
      obstaclePool.clear();
      obstacleTemplates = [];
      obstacleTemplateTheme = theme;
      const token = ++obstacleLoadToken;

      OBSTACLE_THEMES[theme].forEach((file) => {
        gltfLoader.load(
          file,
          (gltf) => {
            if (token !== obstacleLoadToken) return;
            const model = gltf.scene;
            model.traverse((o) => {
              if (o.isMesh && o.material) {
                (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => applyCurvedShader(m));
              }
            });
            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());

            // 縮放進車道目標範圍（寬 2.2 × 高 1.8 × 深 2.2），保持模型比例
            const scale = Math.min(
              2.2 / (size.x || 1),
              1.8 / (size.y || 1),
              2.2 / (size.z || 1)
            );
            model.scale.setScalar(scale);

            // 聖誕老人模型原向朝 -Z，不翻轉（正面朝向玩家）
            if (!file.includes('santa')) model.rotation.y = Math.PI;

            // 置中並貼地，外包一層群組讓之後 clone 定位車道時不遺失內部偏移
            const scaledBox = new THREE.Box3().setFromObject(model);
            const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
            model.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);

            const holder = new THREE.Group();
            holder.add(model);
            obstacleTemplates.push(holder);
          },
          undefined,
          (error) => {
            if (token === obstacleLoadToken) console.error(`無法載入障礙物模型 ${file}：`, error);
          }
        );
      });
    }

    let currentObstacleTheme = 'christmas';
    try {
      const savedTheme = localStorage.getItem('spaceRunnerObstacleTheme');
      if (savedTheme === 'halloween' || savedTheme === 'christmas') currentObstacleTheme = savedTheme;
    } catch (e) {}
    function applyObstacleTheme(theme) {
      currentObstacleTheme = theme === 'halloween' ? 'halloween' : 'christmas';
      try { localStorage.setItem('spaceRunnerObstacleTheme', currentObstacleTheme); } catch (e) {}
      if (themeSelectEl) themeSelectEl.value = currentObstacleTheme;
      if (overlayDesc) {
        overlayDesc.textContent =
          currentObstacleTheme === 'christmas'
            ? '操控騎士穿梭在無盡星際軌道，閃避迎面而來的聖誕節障礙物，挑戰最高分！'
            : '操控騎士穿梭在無盡星際軌道，閃避迎面而來的萬聖節障礙物，挑戰最高分！';
      }
      loadObstacleTemplates(currentObstacleTheme);
    }
    if (themeSelectEl) {
      themeSelectEl.addEventListener('change', () => applyObstacleTheme(themeSelectEl.value));
    }
    applyObstacleTheme(currentObstacleTheme);

    // 立體障礙物：低矮柵欄（跳越，橘色）與高空橫樑（俯衝鑽過，紫色），與全高主題障礙物並存
    const lowBarrierGeo = new THREE.BoxGeometry(2.6, 0.85, 0.6);
    const lowBarrierMat = applyCurvedShader(new THREE.MeshStandardMaterial({
      color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.75, roughness: 0.2,
    }));
    const postGeo = new THREE.BoxGeometry(0.25, 1.1, 0.7);
    const postMat = applyCurvedShader(new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.8 }));
    const highBeamGeo = new THREE.BoxGeometry(2.7, 1.4, 0.8);
    const highBeamMat = applyCurvedShader(new THREE.MeshStandardMaterial({
      color: 0xa855f7, emissive: 0x7e22ce, emissiveIntensity: 0.75, roughness: 0.2,
    }));
    const pillarGeo = new THREE.BoxGeometry(0.22, 3.2, 0.7);
    const lowPool = [];
    const highPool = [];

    function createVerticalObstacle(type) {
      const group = new THREE.Group();
      if (type === 'low') {
        const bar = new THREE.Mesh(lowBarrierGeo, lowBarrierMat);
        bar.position.y = 0.45;
        group.add(bar);
        [-1.3, 1.3].forEach((px) => {
          const post = new THREE.Mesh(postGeo, postMat);
          post.position.set(px, 0.55, 0);
          group.add(post);
        });
        return { mesh: group, hitboxMesh: bar };
      }
      const beam = new THREE.Mesh(highBeamGeo, highBeamMat);
      beam.position.y = 2.25; // 底部約 1.55：站立（高 1.8）會撞到，俯衝壓低（高約 1.04）可鑽過
      group.add(beam);
      [-1.35, 1.35].forEach((px) => {
        const pillar = new THREE.Mesh(pillarGeo, postMat);
        pillar.position.set(px, 1.6, 0);
        group.add(pillar);
      });
      return { mesh: group, hitboxMesh: beam };
    }
    function obtainVerticalObstacle(type) {
      const pool = type === 'low' ? lowPool : highPool;
      if (pool.length) {
        const rec = pool.pop();
        rec.mesh.visible = true;
        return rec;
      }
      return createVerticalObstacle(type);
    }

    // 物件池：障礙物回收重複利用，避免每次生成都 clone 新 Mesh 觸發 GC（obstaclePool 已在上方宣告）
    function obtainObstacle(tplIdx) {
      const pool = obstaclePool.get(tplIdx);
      if (pool && pool.length) {
        const mesh = pool.pop();
        mesh.visible = true;
        return mesh;
      }
      return obstacleTemplates[tplIdx].clone(true);
    }
    function releaseObstacle(obs) {
      trackGroup.remove(obs.mesh);
      obs.mesh.visible = false;
      if (obs.type === 'low' || obs.type === 'high') {
        const vpool = obs.type === 'low' ? lowPool : highPool;
        if (vpool.length < 4) vpool.push({ mesh: obs.mesh, hitboxMesh: obs.hitboxMesh });
        return;
      }
      if (!obstaclePool.has(obs.tplIdx)) obstaclePool.set(obs.tplIdx, []);
      const pool = obstaclePool.get(obs.tplIdx);
      if (pool.length < 4) pool.push(obs.mesh);
    }

    function spawnObstacle() {
      if (obstacleTemplates.length === 0) return;

      // 隨機選擇 1 到 2 條車道生成障礙物，確保至少留一條生路；
      // 水晶前方 26 單位內的車道不刷障礙物，避免障礙物緊貼水晶後方（全部被擋時放寬）
      const crystalBlocked = new Set(
        items.filter((item) => Math.abs(item.group.position.z + 95) < 26).map((item) => LANES.indexOf(item.group.position.x))
      );
      let availableLanes = [0, 1, 2].filter((lane) => !crystalBlocked.has(lane));
      if (availableLanes.length === 0) availableLanes = [0, 1, 2];
      const count = Math.min(availableLanes.length, Math.random() < 0.45 && gameSpeed > 32 ? 2 : 1);

      for (let i = 0; i < count; i++) {
        const randIdx = Math.floor(Math.random() * availableLanes.length);
        const laneIndex = availableLanes.splice(randIdx, 1)[0];

        // 障礙類型：低柵欄 25%（跳越）、高空橫樑 25%（俯衝鑽過）、其餘為全高萬聖節障礙物
        const roll = Math.random();
        const type = roll < 0.25 ? 'low' : roll < 0.5 ? 'high' : 'full';
        let mesh, hitboxMesh, tplIdx = -1;
        let coverLanes = [laneIndex];
        let centerX = LANES[laneIndex];
        if (type === 'full') {
          tplIdx = Math.floor(Math.random() * obstacleTemplates.length);
          mesh = obtainObstacle(tplIdx);
          hitboxMesh = mesh;
        } else {
          const rec = obtainVerticalObstacle(type);
          mesh = rec.mesh;
          hitboxMesh = rec.hitboxMesh;
          if (type === 'low' && availableLanes.length > 0 && Math.random() < 0.5) {
            // 低柵欄橫跨兩道：占掉相鄰車道（同波不再生成其他障礙物），寬度拉至約 5.5 單位
            const neighbor = availableLanes.splice(
              Math.floor(Math.random() * availableLanes.length),
              1
            )[0];
            coverLanes = [laneIndex, neighbor];
            centerX = (LANES[laneIndex] + LANES[neighbor]) / 2;
            mesh.scale.x = 2.1;
          } else {
            mesh.scale.x = 1;
          }
        }
        mesh.position.set(centerX, 0, -95);
        mesh.rotation.y = type === 'full' ? (Math.random() - 0.5) * 0.3 : 0;
        trackGroup.add(mesh);

        obstacles.push({
          mesh,
          hitboxMesh,
          type,
          styleBonusAwarded: false,
          color: type === 'low' ? 0xf97316 : type === 'high' ? 0xa855f7 : 0xf59e0b,
          lane: laneIndex,
          lanes: coverLanes,
          tplIdx
        });
      }

      // 安全車道偶爾生成能量護盾道具（無護盾時約 18% 機率）
      if (availableLanes.length > 0 && !hasShield && Math.random() < 0.18) {
        const safeLane = availableLanes[Math.floor(Math.random() * availableLanes.length)];
        const shieldMesh = new THREE.Mesh(shieldPickupGeo, shieldPickupMat);
        shieldMesh.position.set(LANES[safeLane], 1.0, -95);
        trackGroup.add(shieldMesh);
        shieldItems.push({ mesh: shieldMesh });
      }
    }

    // 6b. 水晶收集品（程式即時生成，無外部模型檔案）
    const crystalGeo = new THREE.OctahedronGeometry(0.72);
    crystalGeo.scale(1, 1.6, 1); // Y 軸拉伸 1.6 倍
    const crystalMat = applyCurvedShader(new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x0e7490,
      emissiveIntensity: 1.3,
      roughness: 0.25,
      metalness: 0.1,
      flatShading: true
    }));
    const crystalBaseGeo = new THREE.TorusGeometry(0.95, 0.09, 12, 32);
    crystalBaseGeo.rotateX(Math.PI / 2); // 平放在地面
    const crystalBaseMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xb45309,
      emissiveIntensity: 0.9,
      roughness: 0.35,
      metalness: 0.6
    });
    let items = [];
    const CRYSTAL_COUNT = 10;
    const QUIZ_CORRECT_SCORE = 10; // 答對加分（水晶本身不再加分）
    const QUIZ_WRONG_SCORE = -2; // 答錯扣分（不低於 0）
    let crystalsRemaining = 0; // 本局還差幾顆才收集滿 10 顆（吃到才扣，沒吃到會再出現）
    let learningCrystalsCollected = 0; // 本局已吃到的學習水晶數（獎狀統計用）
    let crystalTimer = 0;
    let nextCrystalDelay = 2; // 下一顆出現前的隨機等待秒數

    // 在前方生成距離（z = -95）找一條空車道，與其他水晶／障礙物至少相距 22 單位
    function findOpenPoint() {
      const lanes = [...LANES].sort(() => Math.random() - 0.5);
      const z = -95;
      for (const x of lanes) {
        const clearOfItems = items.every(
          (item) =>
            Math.hypot(item.group.position.x - x, item.group.position.z - z) > 22
        );
        const clearOfObstacles = obstacles.every(
          (obs) => Math.hypot(obs.mesh.position.x - x, obs.mesh.position.z - z) > 22
        );
        if (clearOfItems && clearOfObstacles) return { x, z };
      }
      return null;
    }

    // 每局開始先備妥 10 顆水晶，實際出現時間在遊戲中隨機決定
    function spawnItems() {
      crystalsRemaining = CRYSTAL_COUNT;
      crystalTimer = 0;
      nextCrystalDelay = 1 + Math.random() * 2; // 第一顆在 1~3 秒後出現
    }

    // 生成一顆水晶；前方無空車道時回傳 false，稍後再試
    function spawnCrystal() {
      const point = findOpenPoint();
      if (!point) return false;

      const group = new THREE.Group();

      const crystal = new THREE.Mesh(crystalGeo, crystalMat);
      crystal.position.y = 1.35;

      const base = new THREE.Mesh(crystalBaseGeo, crystalBaseMat);
      base.position.y = 0.09;

      group.add(crystal, base);
      group.position.set(point.x, 0, point.z);
      trackGroup.add(group);

      items.push({ group, crystal, phase: Math.random() * Math.PI * 2 });
      // 注意：這裡不扣額度，吃到水晶時才扣；沒吃到的會在之後再出現
      return true;
    }

    // 6c. 學習活動（document/gradeN.json：年級 + 週次單字）
    // 碰到水晶 -> 跳出小卡並暫停全部活動；答對 +10、答錯 −2，送出後直接繼續並顯示結果提示
    let learnGrade = 3, learnWeek = 1;
    try { learnGrade = Math.min(7, Math.max(3, parseInt(localStorage.getItem('spaceRunnerGrade') || '3', 10) || 3)); } catch (e) {}
    try { learnWeek = Math.max(1, parseInt(localStorage.getItem('spaceRunnerWeek') || '1', 10) || 1); } catch (e) {}
    let learnData = {}; // grade -> parsed json
    let quizActive = false, quizCurrent = null, lastQuizWord = '', quizToastTimer = null;
    let pendingQuizAnswer = null;
    const quizAudio = new Audio();
    function escapeHtml(s) {
      return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function normalizeAnswer(s) {
      return String(s || '').toLowerCase().replace(/\s*\(.*?\)\s*/g, '').trim().replace(/\s+/g, ' ');
    }
    function currentLearnWords() {
      const g = learnData[learnGrade];
      if (!g || !Array.isArray(g.weeks)) return [];
      const w = g.weeks.find((x) => x.week === learnWeek);
      return w && Array.isArray(w.content)
        ? w.content.filter((it) => it && ((it.word && it.chinese) || it.quizType))
        : [];
    }
    function updateLearnStatus() {
      if (!learnStatusEl) return;
      const g = learnData[learnGrade];
      const name = (g && g.gradeName) || ({ 3: '三年級', 4: '四年級', 5: '五年級', 6: '六年級', 7: '成長' }[learnGrade] || learnGrade + '年級');
      const n = currentLearnWords().length;
      const weekEntry = g && Array.isArray(g.weeks) ? g.weeks.find((x) => x.week === learnWeek) : null;
      const weekText = (weekEntry && weekEntry.weekLabel) || `第 ${learnWeek} 週`;
      learnStatusEl.textContent = g ? `📚 ${name} ${weekText} · ${n} 個單字（碰到水晶時答題）` : `📚 ${name} 第 ${learnWeek} 週 · 單字載入中...`;
    }
    function populateWeekSelect() {
      if (!weekSelectEl) return;
      const g = learnData[learnGrade];
      weekSelectEl.innerHTML = '';
      if (g && Array.isArray(g.weeks) && g.weeks.length) {
        const weeks = [...g.weeks].sort((a, b) => a.week - b.week);
        if (!weeks.some((w) => w.week === learnWeek)) learnWeek = weeks[0].week;
        weeks.forEach((w) => {
          const opt = document.createElement('option');
          opt.value = String(w.week);
          opt.textContent = w.weekLabel || '第 ' + w.week + ' 週';
          weekSelectEl.appendChild(opt);
        });
      } else {
        if (learnWeek > 36) learnWeek = 36;
        for (let w = 1; w <= 36; w++) {
          const opt = document.createElement('option');
          opt.value = String(w);
          opt.textContent = '第 ' + w + ' 週';
          weekSelectEl.appendChild(opt);
        }
      }
      weekSelectEl.value = String(learnWeek);
    }
    async function loadLearnGrade(g) {
      if (learnData[g]) { if (g === learnGrade) { populateWeekSelect(); updateLearnStatus(); } return true; }
      try {
        const res = await fetch(`document/grade${g}.json`, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('grade json ' + res.status);
        learnData[g] = await res.json();
      } catch (e) { console.warn('學習單字載入失敗:', e); return false; }
      if (g === learnGrade) { populateWeekSelect(); updateLearnStatus(); }
      return true;
    }
    if (gradeSelectEl && weekSelectEl) {
      gradeSelectEl.value = String(learnGrade);
      populateWeekSelect();
      gradeSelectEl.addEventListener('change', () => {
        learnGrade = Math.min(7, Math.max(3, parseInt(gradeSelectEl.value, 10) || 3));
        try { localStorage.setItem('spaceRunnerGrade', String(learnGrade)); } catch (e) {}
        loadLearnGrade(learnGrade);
        updateLearnStatus();
      });
      weekSelectEl.addEventListener('change', () => {
        learnWeek = Math.max(1, parseInt(weekSelectEl.value, 10) || 1);
        try { localStorage.setItem('spaceRunnerWeek', String(learnWeek)); } catch (e) {}
        updateLearnStatus();
      });
      updateLearnStatus();
      loadLearnGrade(learnGrade);
    }
    function speakEnglish(text) {
      if (!text) return;
      try {
        if (!('speechSynthesis' in window)) { quizFeedbackEl.textContent = '此瀏覽器不支援語音發音'; return; }
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US';
        u.rate = 0.85;
        const v = window.speechSynthesis.getVoices().find((x) => (x.lang || '').toLowerCase().startsWith('en'));
        if (v) u.voice = v;
        window.speechSynthesis.speak(u);
      } catch (e) { console.warn('發音失敗:', e); }
    }
    function pickQuizWord() {
      const pool = currentLearnWords();
      if (!pool.length) return null;
      let pick = pool[Math.floor(Math.random() * pool.length)];
      for (let i = 0; i < 5 && pool.length > 1 && normalizeAnswer(pick.word) === lastQuizWord; i++) {
        pick = pool[Math.floor(Math.random() * pool.length)];
      }
      lastQuizWord = normalizeAnswer(pick.word);
      return pick;
    }
    // 聽力題型顯示（仿 ENG_01：字母圖 / 大字母組合 / 字詞配圖 / 純聽音）
    function buildEngDisplay(entry) {
      if (!quizDisplayEl) return;
      quizDisplayEl.innerHTML = '';
      const d = entry.display || {};
      if (d.kind === 'letter-image' && d.image) {
        const img = document.createElement('img');
        img.className = 'letter';
        img.src = d.image;
        img.alt = d.imageAlt || '';
        quizDisplayEl.appendChild(img);
      } else if (d.kind === 'letter-text') {
        const div = document.createElement('div');
        div.className = 'quiz-big-pair';
        div.textContent = d.text || '';
        quizDisplayEl.appendChild(div);
      } else if (d.kind === 'word-picture') {
        const flex = document.createElement('div');
        flex.className = 'quiz-word-flex';
        const pat = document.createElement('div');
        pat.className = 'quiz-word-pattern';
        const blank = document.createElement('span');
        blank.className = 'quiz-blank';
        blank.id = 'quiz-blank';
        blank.innerHTML = '&nbsp;';
        const rest = document.createElement('span');
        rest.textContent = String(d.wordPattern || '').replace(/^_+/, '');
        pat.append(blank, rest);
        flex.appendChild(pat);
        if (d.image) {
          const img = document.createElement('img');
          img.className = 'pic';
          img.src = d.image;
          img.alt = d.imageAlt || '';
          flex.appendChild(img);
        }
        quizDisplayEl.appendChild(flex);
      } else if (d.kind === 'picture' && d.image) {
        const img = document.createElement('img');
        img.className = 'pic';
        img.src = d.image;
        img.alt = d.imageAlt || '題目圖片';
        quizDisplayEl.appendChild(img);
      } else if (d.kind === 'text') {
        const div = document.createElement('div');
        div.className = 'quiz-text-display';
        div.textContent = d.text || '';
        quizDisplayEl.appendChild(div);
      } else if (d.kind === 'pattern') {
        const div = document.createElement('div');
        div.className = 'quiz-word-pattern';
        const parts = String(d.text || '').split(/(_+)/);
        parts.forEach((part) => {
          if (/^_+$/.test(part)) {
            const blank = document.createElement('span');
            blank.className = 'quiz-blank';
            blank.id = 'quiz-blank';
            blank.innerHTML = '&nbsp;';
            div.appendChild(blank);
          } else if (part) {
            div.appendChild(document.createTextNode(part));
          }
        });
        quizDisplayEl.appendChild(div);
      } else if (d.kind === 'images') {
        const row = document.createElement('div');
        row.className = 'quiz-images-row';
        (d.images || []).forEach((src) => {
          const img = document.createElement('img');
          img.src = src;
          img.alt = '題目字母圖';
          row.appendChild(img);
        });
        quizDisplayEl.appendChild(row);
      } else if (d.kind === 'picture-text' || d.kind === 'text-picture') {
        const stack = document.createElement('div');
        stack.className = 'quiz-display-stack';
        const textDiv = document.createElement('div');
        textDiv.className = d.kind === 'picture-text' ? 'quiz-dialogue-text' : 'quiz-text-display';
        textDiv.textContent = d.text || '';
        stack.appendChild(textDiv);
        if (d.image) {
          const img = document.createElement('img');
          img.className = 'pic';
          img.src = d.image;
          img.alt = d.imageAlt || '題目圖片';
          stack.appendChild(img);
        }
        quizDisplayEl.appendChild(stack);
      } else {
        const wrap = document.createElement('div');
        wrap.className = 'quiz-listen-only';
        const ear = document.createElement('div');
        ear.className = 'quiz-ear';
        ear.textContent = '👂';
        const p = document.createElement('p');
        p.textContent = d.hint || '聽發音，選出正確的字母';
        wrap.append(ear, p);
        quizDisplayEl.appendChild(wrap);
      }
    }

    function selectQuizOption(btn, value) {
      pendingQuizAnswer = value;
      quizOptionsEl?.querySelectorAll('.quiz-option').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      const blank = document.getElementById('quiz-blank');
      if (blank) {
        blank.textContent = value;
        blank.classList.add('filled');
      }
    }

    function buildEngOptions(entry) {
      if (!quizOptionsEl) return;
      quizOptionsEl.innerHTML = '';
      quizOptionsEl.style.pointerEvents = '';
      (entry.options || []).forEach((opt) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'quiz-option' + (opt.image ? ' has-img' : '');
        if (opt.image) {
          const img = document.createElement('img');
          img.className = 'quiz-opt-img';
          img.src = opt.image;
          img.alt = opt.label || '';
          btn.appendChild(img);
        }
        if (opt.label) {
          const span = document.createElement('span');
          span.textContent = opt.label;
          btn.appendChild(span);
        }
        btn.addEventListener('click', () => selectQuizOption(btn, opt.value));
        quizOptionsEl.appendChild(btn);
      });
    }

    function openQuiz() {
      if (quizActive || !isPlaying) return false;
      const entry = pickQuizWord();
      if (!entry) { console.warn('學習單字尚未載入'); return false; }
      quizCurrent = entry;
      quizActive = true; // animate 迴圈見到 quizActive 即暫停（含計時與星空流動）
      const isEng = !!entry.quizType;
      // 一般單字題與聽力題（加強週）切換顯示區
      quizChineseEl.style.display = isEng ? 'none' : '';
      quizMetaEl.style.display = isEng ? 'none' : '';
      quizSentenceEl.style.display = isEng ? 'none' : '';
      if (quizAudioRowEl) quizAudioRowEl.style.display = isEng ? 'none' : '';
      const isWrite = isEng && !!entry.writeInput;
      quizInputEl.style.display = isEng && !isWrite ? 'none' : '';
      if (quizDisplayEl) quizDisplayEl.style.display = isEng ? '' : 'none';
      if (btnQuizPlayAudioEl) btnQuizPlayAudioEl.style.display = isEng && entry.audio ? '' : 'none';
      if (quizOptionsEl) quizOptionsEl.style.display = isEng && !isWrite ? '' : 'none';

      if (isEng) {
        pendingQuizAnswer = null;
        buildEngDisplay(entry);
        buildEngOptions(entry);
        if (isWrite) {
          quizInputEl.value = '';
          quizInputEl.disabled = false;
          quizInputEl.placeholder = entry.writeInput.placeholder || '輸入答案';
        }
        quizAudio.pause();
        if (btnQuizPlayAudioEl) btnQuizPlayAudioEl.textContent = '🔊 播放題目音檔';
      } else {
        quizChineseEl.textContent = entry.chinese;
        quizMetaEl.textContent = [entry.phonetic, entry.pos].filter(Boolean).join('  ');
        quizSentenceEl.textContent = entry.sentence || '';
        quizInputEl.value = '';
        quizInputEl.disabled = false;
        quizInputEl.placeholder = '輸入英文單字';
      }
      quizFeedbackEl.textContent = '';
      quizFeedbackEl.className = '';
      quizOverlayEl.classList.remove('hidden');
      try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
      if (!isEng || isWrite) setTimeout(() => { try { quizInputEl.focus(); } catch (e) {} }, 60);
      return true;
    }
    function hideQuiz() {
      quizActive = false;
      quizCurrent = null;
      quizOverlayEl.classList.add('hidden');
      quizAudio.pause();
      try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
    }
    function showQuizToast(ok, expected) {
      quizToastEl.textContent = ok
        ? `✅ 答對了！+${QUIZ_CORRECT_SCORE} 分 · 單字：${expected}`
        : `❌ 答錯了 ${QUIZ_WRONG_SCORE} 分 · 正確單字：${expected}`;
      quizToastEl.className = `visible ${ok ? 'ok' : 'no'}`;
      clearTimeout(quizToastTimer);
      quizToastTimer = setTimeout(() => { quizToastEl.className = ''; }, 2600);
    }
    function submitQuiz() {
      if (!quizActive || !quizCurrent) return;
      if (quizCurrent.quizType) {
        // 聽力題（加強週）：以點選的選項作答
        const submitted = quizCurrent.writeInput ? quizInputEl.value.trim() : pendingQuizAnswer;
        if (!submitted) {
          quizFeedbackEl.textContent = quizCurrent.writeInput ? '請先輸入答案！' : '請先選擇答案！';
          quizFeedbackEl.className = 'no';
          return;
        }
        const expected = normalizeAnswer(quizCurrent.answer);
        const ok = normalizeAnswer(submitted) === expected;
        if (quizScoreTarget === 'p2') {
        score2 = ok ? score2 + QUIZ_CORRECT_SCORE : Math.max(0, score2 + QUIZ_WRONG_SCORE);
      } else {
        score = ok ? score + QUIZ_CORRECT_SCORE : Math.max(0, score + QUIZ_WRONG_SCORE);
      }
        scoreEl.textContent = Math.floor(score);
        if (score2El) score2El.textContent = Math.floor(score2);
        quizAudio.pause();
        hideQuiz(); // 送出後直接繼續探險，不再停留在卡片上等待
        showQuizToast(ok, expected);
        return;
      }
      const val = quizInputEl.value.trim();
      if (!val) {
        quizFeedbackEl.textContent = '請先輸入英文單字！';
        quizFeedbackEl.className = 'no';
        quizInputEl.focus();
        return;
      }
      const expected = normalizeAnswer(quizCurrent.word);
      const ok = normalizeAnswer(val) === expected;
      if (quizScoreTarget === 'p2') {
        score2 = ok ? score2 + QUIZ_CORRECT_SCORE : Math.max(0, score2 + QUIZ_WRONG_SCORE);
      } else {
        score = ok ? score + QUIZ_CORRECT_SCORE : Math.max(0, score + QUIZ_WRONG_SCORE);
      }
      scoreEl.textContent = Math.floor(score);
      if (score2El) score2El.textContent = Math.floor(score2);
      quizFeedbackEl.textContent = ok ? `✅ 答對了！+${QUIZ_CORRECT_SCORE} 分` : `❌ 答錯了 ${QUIZ_WRONG_SCORE} 分`;
      quizFeedbackEl.className = ok ? 'ok' : 'no';
      hideQuiz(); // 送出後直接繼續探險，結果以提示條顯示
      showQuizToast(ok, expected);
    }
    document.getElementById('btn-quiz-word-audio')?.addEventListener('click', () => { if (quizCurrent) speakEnglish(quizCurrent.word); });
    document.getElementById('btn-quiz-sentence-audio')?.addEventListener('click', () => { if (quizCurrent) speakEnglish(quizCurrent.sentence || ''); });
    btnQuizSubmitEl?.addEventListener('click', submitQuiz);
    quizInputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); submitQuiz(); } // 空白鍵也可代替 Enter 送出
    });

    // 聽力題題目音檔播放（ENG_01/audio/*.mp3）
    quizAudio.onended = () => {
      if (btnQuizPlayAudioEl) btnQuizPlayAudioEl.textContent = '🔊 播放題目音檔';
    };
    btnQuizPlayAudioEl?.addEventListener('click', () => {
      if (!quizCurrent || !quizCurrent.audio) return;
      const targetSrc = new URL(quizCurrent.audio, location.href).href;
      if (quizAudio.src !== targetSrc) quizAudio.src = targetSrc;
      if (quizAudio.paused) {
        quizAudio.play().catch(() => {});
        btnQuizPlayAudioEl.textContent = '⏸ 暫停題目音檔';
      } else {
        quizAudio.pause();
        btnQuizPlayAudioEl.textContent = '🔊 播放題目音檔';
      }
    });

    // 6d. 史萊姆（程式即時生成，無外部模型檔；移植自槺榔大冒險並依跑酷玩法調整）
    // 本遊戲無倒數計時：擊破獎勵改為分數（綠10、紅20、紫30、金50）；擊破改為跳過史萊姆（空格跳躍，在空中越過即擊破）
    const SLIME_VARIANTS = [
      { name: '綠', color: 0x4ade80, emissive: 0x14532d, seconds: 3, points: 10, speedMul: 0.9, weight: 40 },
      { name: '紅', color: 0xe04545, emissive: 0x7f1d1d, seconds: 5, points: 20, speedMul: 1.0, weight: 30 },
      { name: '紫', color: 0xa855f7, emissive: 0x581c87, seconds: 8, points: 30, speedMul: 1.15, weight: 20 },
      { name: '金', color: 0xfacc15, emissive: 0x854d0e, seconds: 12, points: 50, speedMul: 1.3, weight: 10 },
    ];
    SLIME_VARIANTS.forEach((v) => {
      v.mat = applyCurvedShader(new THREE.MeshStandardMaterial({ color: v.color, emissive: v.emissive, emissiveIntensity: 0.35, roughness: 0.55 }));
    });
    function pickSlimeVariant() {
      let r = Math.random() * 100;
      for (const v of SLIME_VARIANTS) { if ((r -= v.weight) <= 0) return v; }
      return SLIME_VARIANTS[0];
    }
    const slimeBodyGeo = new THREE.SphereGeometry(0.85, 18, 14);
    const slimeEyeGeo = new THREE.SphereGeometry(0.16, 8, 8);
    const slimePupilGeo = new THREE.SphereGeometry(0.08, 8, 8);
    const slimeEyeMat = applyCurvedShader(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const slimePupilMat = applyCurvedShader(new THREE.MeshBasicMaterial({ color: 0x1a1a1a }));
    const slimeParticleGeo = new THREE.TetrahedronGeometry(0.16);

    const MAX_HP = 5;
    let hp = MAX_HP;
    let invulnTimer = 0; // 受傷無敵幀剩餘秒數
    let damageFlashTimer = null;
    let slimes = [];
    let particles = [];
    let slimesToSpawn = 0;
    let slimeTimer = 0;
    let nextSlimeDelay = 4;

    function updateHpHUD() {
      if (hpDisplayEl) hpDisplayEl.textContent = '❤️'.repeat(Math.max(0, hp)) + '🖤'.repeat(Math.max(0, MAX_HP - hp));
    }
    updateHpHUD();

    // 粒子物件池：預先建立固定數量，爆發時取用、壽命結束歸還（不再 new/dispose 材質）
    const particlePool = [];
    const PARTICLE_POOL_SIZE = 84;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(slimeParticleGeo, applyCurvedShader(new THREE.MeshBasicMaterial({ color: 0xffffff })));
      mesh.visible = false;
      trackGroup.add(mesh);
      particlePool.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 0.9 });
    }

    function burstParticles(pos, color) {
      for (let i = 0; i < 14; i++) {
        const p = particlePool.pop();
        if (!p) break; // 池已耗盡，本次爆發粒子減少（不額外建立新物件）
        p.mesh.material.color.set(color);
        p.mesh.visible = true;
        p.mesh.position.copy(pos);
        p.mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        p.mesh.scale.setScalar(1);
        p.vel.set((Math.random() - 0.5) * 6, Math.random() * 6 + 2, (Math.random() - 0.5) * 6);
        p.life = 0.55 + Math.random() * 0.35;
        p.maxLife = 0.9;
        particles.push(p);
      }
    }

    function spawnSlime() {
      const lanes = [...LANES].sort(() => Math.random() - 0.5);
      const z = -95;
      for (const x of lanes) {
        const clear = (p) => Math.hypot(p.x - x, p.z - z) > 7;
        const ok =
          obstacles.every((o) => clear(o.mesh.position)) &&
          items.every((it) => clear(it.group.position)) &&
          slimes.every((s) => clear(s.group.position));
        if (!ok) continue;

        const variant = pickSlimeVariant();
        const group = new THREE.Group();
        const inner = new THREE.Group();
        const body = new THREE.Mesh(slimeBodyGeo, variant.mat);
        body.scale.set(1, 0.78, 1);
        body.position.y = 0.62;
        inner.add(body);
        [-0.3, 0.3].forEach((ex) => {
          const eye = new THREE.Mesh(slimeEyeGeo, slimeEyeMat);
          eye.position.set(ex, 0.82, 0.68);
          inner.add(eye);
          const pupil = new THREE.Mesh(slimePupilGeo, slimePupilMat);
          pupil.position.set(ex, 0.82, 0.82);
          inner.add(pupil);
        });
        group.add(inner);
        group.position.set(x, 0, z);
        trackGroup.add(group);
        slimes.push({
          group,
          inner,
          body,
          variant,
          targetX: LANES[Math.floor(Math.random() * LANES.length)],
          speed: (2.6 + Math.random() * 1.4) * variant.speedMul, // 橫向巡邏等速（單位/秒）
          phase: Math.random() * 6,
          hopT: Math.random() * 6,
          dead: false,
        });
        slimesToSpawn--;
        return true;
      }
      return false;
    }

    function killSlime(s, scorer = 'p1') {
      s.dead = true;
      const gain = s.variant.points; // 無倒數計時：依顏色給分（綠10、紅20、紫30、金50）
      if (scorer === 'p2') {
        score2 += gain;
        if (score2El) score2El.textContent = Math.floor(score2);
      } else {
        score += gain;
        scoreEl.textContent = Math.floor(score);
      }
      burstParticles(new THREE.Vector3(s.group.position.x, 0.9, s.group.position.z), s.variant.color);
      trackGroup.remove(s.group);
    }

    function damagePlayer(s) {
      hp--;
      invulnTimer = 1.5;
      updateHpHUD();
      // 擊退：往遠離史萊姆的方向推 1.4 單位（夾在路道範圍內）
      const dir = playerGroup.position.x >= s.group.position.x ? 1 : -1;
      playerGroup.position.x = THREE.MathUtils.clamp(playerGroup.position.x + dir * 1.4, -LANE_WIDTH, LANE_WIDTH);
      // 紅光閃爍
      if (damageFlashEl) {
        damageFlashEl.classList.add('show');
        clearTimeout(damageFlashTimer);
        damageFlashTimer = setTimeout(() => damageFlashEl.classList.remove('show'), 220);
      }
      if (hp <= 0) {
        if (is2P) eliminatePlayer1();
        else endGame();
      }
    }

    function updateSlimes(delta) {
      if (invulnTimer > 0) invulnTimer -= delta;

      // 史萊姆隨機時間逐隻出現（每局共 8 隻）
      if (slimesToSpawn > 0) {
        slimeTimer += delta;
        if (slimeTimer >= nextSlimeDelay) {
          slimeTimer = 0;
          nextSlimeDelay = spawnSlime() ? 4 + Math.random() * 4 : 0.5;
        }
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= delta;
        p.vel.y -= 18 * delta;
        p.mesh.position.addScaledVector(p.vel, delta);
        if (p.mesh.position.y < 0.1) { p.mesh.position.y = 0.1; p.vel.y *= -0.4; }
        p.mesh.rotation.x += delta * 6;
        p.mesh.rotation.y += delta * 7;
        const k = Math.max(0, p.life / p.maxLife);
        p.mesh.scale.setScalar(k);
        if (p.life <= 0) {
          p.mesh.visible = false; // 歸還物件池重複利用
          particles.splice(i, 1);
          particlePool.push(p);
        }
      }

      for (let i = slimes.length - 1; i >= 0; i--) {
        const s = slimes[i];
        s.group.position.z += gameSpeed * delta; // 隨世界前進

        // 橫向巡邏：等速前往隨機目標車道，到達後再選下一個
        const dx = s.targetX - s.group.position.x;
        const step = s.speed * delta;
        if (Math.abs(dx) <= step) {
          s.group.position.x = s.targetX;
          s.targetX = LANES[Math.floor(Math.random() * LANES.length)];
        } else {
          s.group.position.x += Math.sign(dx) * step;
        }

        // 跳躍感 + 身體壓扁動畫，並朝移動方向轉向
        s.hopT += delta * (3 + s.speed * 1.6);
        const hopSin = Math.sin(s.hopT + s.phase);
        s.inner.position.y = Math.abs(hopSin) * 0.32;
        s.body.scale.y = 0.78 * (1 + hopSin * 0.12);
        const desiredRot = dx > 0.05 ? Math.PI / 2 : dx < -0.05 ? -Math.PI / 2 : 0;
        s.inner.rotation.y += (desiredRot - s.inner.rotation.y) * Math.min(1, 6 * delta);

        // 碰撞：跳過史萊姆即擊破（消失＋同色粒子，不重生、不增生）；踩到也擊破；其餘碰到扣血
        obstacleBox.setFromObject(s.group);
        obstacleBox.expandByScalar(-0.08);
        const jumpedOver =
          isJumping &&
          playerGroup.position.y > 0.8 &&
          Math.abs(s.group.position.x - playerGroup.position.x) < 1.5 &&
          Math.abs(s.group.position.z - playerGroup.position.z) < 1.3;
        if (jumpedOver && !playerBox.intersectsBox(obstacleBox)) {
          killSlime(s);
          slimes.splice(i, 1);
          continue;
        }
        if (playerBox.intersectsBox(obstacleBox)) {
          const stomping = isJumping && playerVelocityY < 0 && playerGroup.position.y > 0.45;
          if (stomping) {
            killSlime(s);
            slimes.splice(i, 1);
            playerVelocityY = 9; // 踩扁後彈起
            isJumping = true;
            playPlayerAnimation('jump', THREE.LoopOnce);
            continue;
          }
          if (invulnTimer <= 0) {
            damagePlayer(s);
            if (!isPlaying) break; // 生命歸零已結束遊戲
          }
        }

        // 雙人模式：二號玩家跳過／踩扁擊破（分數歸二號）或碰到扣血
        if (is2P && alive2 && !s.dead) {
          const jumpedOver2 =
            jumping2 &&
            player2Group.position.y > 0.8 &&
            Math.abs(s.group.position.x - player2Group.position.x) < 1.5 &&
            Math.abs(s.group.position.z - player2Group.position.z) < 1.3;
          player2Box.setFromObject(player2Group);
          player2Box.expandByScalar(-0.18);
          const hit2 = player2Box.intersectsBox(obstacleBox);
          if (jumpedOver2 && !hit2) {
            killSlime(s, 'p2');
            slimes.splice(i, 1);
            continue;
          }
          if (hit2) {
            const stomping2 = jumping2 && vy2 < 0 && player2Group.position.y > 0.45;
            if (stomping2) {
              killSlime(s, 'p2');
              slimes.splice(i, 1);
              vy2 = 9;
              jumping2 = true;
              playAnimFor(player2Mixer, player2Actions, 'jump', THREE.LoopOnce);
              continue;
            }
            if (invulnTimer2 <= 0) {
              hp2--;
              invulnTimer2 = 1.5;
              updateHp2HUD();
              const dir2 = player2Group.position.x >= s.group.position.x ? 1 : -1;
              player2Group.position.x = THREE.MathUtils.clamp(
                player2Group.position.x + dir2 * 1.4,
                -LANE_WIDTH,
                LANE_WIDTH
              );
              if (damageFlashEl) {
                damageFlashEl.classList.add('show');
                clearTimeout(damageFlashTimer);
                damageFlashTimer = setTimeout(() => damageFlashEl.classList.remove('show'), 220);
              }
              if (hp2 <= 0) {
                eliminatePlayer2();
                break;
              }
            }
          }
        }

        if (s.group.position.z > 12) {
          trackGroup.remove(s.group);
          slimes.splice(i, 1);
        }
      }
    }

    // 6e. 能量護盾道具（綠色光環；拾取後 12 秒內撞到障礙物會撞碎它並 +100 分，護盾隨之消耗）
    const SHIELD_DURATION = 12;
    const shieldPickupGeo = new THREE.TorusGeometry(0.65, 0.2, 12, 24);
    const shieldPickupMat = applyCurvedShader(new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x059669,
      emissiveIntensity: 0.7,
      metalness: 0.5,
      roughness: 0.2,
    }));
    let shieldItems = [];
    let hasShield = false;
    let shieldTimer = 0;

    function activateShield() {
      hasShield = true;
      shieldTimer = SHIELD_DURATION;
      shieldDome.visible = true;
      if (shieldBoxEl) shieldBoxEl.classList.add('active');
      if (shieldStatusEl) shieldStatusEl.textContent = `${SHIELD_DURATION.toFixed(1)}s`;
      sound.playShieldActivate();
      showFloatingMessage('獲得能量護盾！', '#34d399');
    }

    function deactivateShield(playExpireSound = false) {
      if (hasShield && playExpireSound) sound.playShieldExpire();
      hasShield = false;
      shieldTimer = 0;
      shieldDome.visible = false;
      if (shieldBoxEl) shieldBoxEl.classList.remove('active');
    }

    // 二號玩家護盾與競速結束
    function activateShield2() {
      hasShield2 = true;
      shieldTimer2 = SHIELD_DURATION;
      shieldDome2.visible = true;
      sound.playShieldActivate();
      showFloatingMessage('二號玩家獲得能量護盾！', '#fb923c');
    }
    function deactivateShield2(playExpireSound = false) {
      if (hasShield2 && playExpireSound) sound.playShieldExpire();
      hasShield2 = false;
      shieldTimer2 = 0;
      shieldDome2.visible = false;
    }
    function updateHp2HUD() {
      if (hp2DisplayEl) hp2DisplayEl.textContent = '❤️'.repeat(Math.max(0, hp2)) + '🖤'.repeat(Math.max(0, 5 - hp2));
    }
    updateHp2HUD();

    function endRace(winner) {
      isPlaying = false;
      deactivateShield(false);
      deactivateShield2(false);
      sound.playExplosion();
      triggerImpact(0.5);
      groundShadow.visible = false;
      groundShadow2.visible = false;
      const winnerScore = Math.floor(winner === 'p1' ? score : score2);
      let isNewRecord = false;
      if (winnerScore > highScore) {
        highScore = winnerScore;
        localStorage.setItem('space_runner_high_score', highScore);
        highScoreEl.textContent = highScore;
        isNewRecord = true;
      }
      const winnerName = winner === 'p1' ? currentNickname() : currentNickname2();
      if (winnerScore > 0) {
        saveLeaderboardRecord(winnerName, winnerScore, runSeconds);
        pushLeaderboardRecord(winnerName, winnerScore, runSeconds);
      }
      renderLeaderboard();
      overlayTitle.textContent = winner === 'p1' ? '一號玩家獲勝！' : '二號玩家獲勝！';
      overlayDesc.textContent = `一號 ${Math.floor(score)} 分 · 二號 ${Math.floor(score2)} 分`;
      finalScoreEl.textContent = winnerScore;
      finalScorePanel.classList.add('visible');
      showAward(winnerScore, isNewRecord, winnerName);
      startBtn.textContent = '再玩一次';
      overlay.classList.remove('hidden');
    }
    function eliminatePlayer1() {
      playPlayerAnimation('die', THREE.LoopOnce);
      endRace('p2');
    }
    function eliminatePlayer2() {
      alive2 = false;
      playAnimFor(player2Mixer, player2Actions, 'die', THREE.LoopOnce);
      endRace('p1');
    }

    // 二號玩家物理（換道、跳躍、俯衝、護盾計時、落地光圈）
    function updatePlayer2(delta) {
      if (!is2P || !alive2) return;
      if (invulnTimer2 > 0) invulnTimer2 -= delta;
      player2Group.visible = invulnTimer2 > 0 ? Math.floor(clock.elapsedTime * 12) % 2 === 0 : true;

      const targetX2 = LANES[lane2];
      const diffX2 = targetX2 - player2Group.position.x;
      player2Group.position.x += diffX2 * 14 * delta;
      player2Group.rotation.z = -diffX2 * 0.28;

      const wasDiving2 = diveTimer2 > 0;
      if (diveTimer2 > 0) diveTimer2 -= delta;
      if (jumping2) {
        vy2 -= GRAVITY * delta;
        player2Group.position.y += vy2 * delta;
        player2Group.rotation.x = THREE.MathUtils.clamp(vy2 * 0.032, -0.45, 0.45);
        player2Group.scale.set(1, 1, 1);
        if (player2Group.position.y <= 0) {
          player2Group.position.y = 0;
          vy2 = 0;
          jumping2 = false;
          if (diveTimer2 > 0) playAnimFor(player2Mixer, player2Actions, 'crouch', THREE.LoopRepeat);
          else {
            player2Group.rotation.x = 0;
            playAnimFor(player2Mixer, player2Actions, 'sprint');
          }
        }
      } else if (diveTimer2 > 0) {
        player2Group.rotation.x = -0.18;
        player2Group.scale.set(1.12, 0.58, 1.08);
      } else {
        if (wasDiving2) playAnimFor(player2Mixer, player2Actions, 'sprint');
        player2Group.rotation.x += (0 - player2Group.rotation.x) * Math.min(1, 15 * delta);
        player2Group.scale.lerp(_oneScale, Math.min(1, 15 * delta));
      }

      if (!player2Mixer && player2Model) {
        const bob = !jumping2 && diveTimer2 <= 0 ? Math.abs(Math.sin(clock.elapsedTime * 10)) * 0.08 : 0;
        player2Model.position.y = (player2Model.userData.baseY || 0) + bob;
      }

      if (hasShield2) {
        shieldTimer2 -= delta;
        shieldDome2.rotation.y += 1.5 * delta;
        shieldDome2Mat.opacity = 0.25 + Math.sin(clock.elapsedTime * 8) * 0.1;
        if (shieldTimer2 <= 0) deactivateShield2(true);
      }

      groundShadow2.visible = true;
      groundShadow2.position.x = player2Group.position.x;
      groundShadow2.position.z = player2Group.position.z;
      const h2 = Math.max(0, player2Group.position.y);
      groundShadow2.scale.setScalar(Math.max(0.45, 1 - h2 * 0.18));
      groundShadow2.material.opacity = Math.max(0.18, 0.5 - h2 * 0.1);
    }

    // 7. 玩家控制
    function moveLeft() {
      if (!isPlaying || quizActive) return;
      if (currentLane > 0) {
        currentLane--;
        sound.playMove();
      }
    }

    function moveRight() {
      if (!isPlaying || quizActive) return;
      if (currentLane < 2) {
        currentLane++;
        sound.playMove();
      }
    }

    function jump() {
      if (!isPlaying || quizActive || isJumping) return;
      isJumping = true;
      diveTimer = 0; // 起跳取消俯衝壓低
      playerVelocityY = JUMP_VELOCITY;
      sound.playJump();
      playPlayerAnimation('jump', THREE.LoopOnce);
    }

    function dive() {
      if (!isPlaying || quizActive) return;
      if (isJumping) {
        // 空中俯衝 = 急速下墜（Fast Fall），落定後接續地面俯衝姿態
        playerVelocityY = FAST_FALL_VEL;
        diveTimer = DIVE_DURATION;
      } else {
        // 地面俯衝 = 低姿鑽過高空橫樑
        diveTimer = DIVE_DURATION;
        playPlayerAnimation('crouch', THREE.LoopRepeat);
      }
      sound.playDive();
    }

    // 二號玩家控制（方向鍵）
    function moveLeft2() {
      if (!isPlaying || quizActive || !is2P || !alive2) return;
      if (lane2 > 0) { lane2--; sound.playMove(); }
    }
    function moveRight2() {
      if (!isPlaying || quizActive || !is2P || !alive2) return;
      if (lane2 < 2) { lane2++; sound.playMove(); }
    }
    function jump2() {
      if (!isPlaying || quizActive || !is2P || !alive2 || jumping2) return;
      jumping2 = true;
      diveTimer2 = 0;
      vy2 = JUMP_VELOCITY;
      sound.playJump();
      playAnimFor(player2Mixer, player2Actions, 'jump', THREE.LoopOnce);
    }
    function dive2() {
      if (!isPlaying || quizActive || !is2P || !alive2) return;
      if (jumping2) {
        vy2 = FAST_FALL_VEL;
        diveTimer2 = DIVE_DURATION;
      } else {
        diveTimer2 = DIVE_DURATION;
        playAnimFor(player2Mixer, player2Actions, 'crouch', THREE.LoopRepeat);
      }
      sound.playDive();
    }

    window.addEventListener('keydown', (e) => {
      // 說明視窗開啟時僅 Esc 可關閉
      if (helpActive) {
        if (e.key === 'Escape') closeHelp();
        return;
      }
      // 答題中或在輸入框／選單中打字時，不觸發遊戲控制
      if (quizActive) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (is2P) {
        if (e.key === 'a' || e.key === 'A') moveLeft();
        else if (e.key === 'd' || e.key === 'D') moveRight();
        else if (e.key === ' ' || e.key === 'w' || e.key === 'W') { e.preventDefault(); jump(); }
        else if (e.key === 's' || e.key === 'S') dive();
        else if (e.key === 'ArrowLeft') moveLeft2();
        else if (e.key === 'ArrowRight') moveRight2();
        else if (e.key === 'ArrowUp') { e.preventDefault(); jump2(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); dive2(); }
        else if (e.key === 'm' || e.key === 'M') toggleSoundUI();
        else if (e.key === 'v' || e.key === 'V') applyView(currentView === 'first' ? 'third' : 'first');
        else if (e.key === 'Enter' && !isPlaying) startGame();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        moveLeft();
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        moveRight();
      } else if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault(); // 避免 Space 觸發已聚焦的按鈕或捲動頁面
        jump();
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        dive();
      } else if (e.key === 'm' || e.key === 'M') {
        toggleSoundUI();
      } else if (e.key === 'v' || e.key === 'V') {
        applyView(currentView === 'first' ? 'third' : 'first');
      } else if (e.key === 'Enter' && !isPlaying) {
        startGame();
      }
    });

    // 方向控制按鈕：pointerdown 同時支援滑鼠左鍵與觸控，按下即反應
    document.getElementById('btn-left').addEventListener('pointerdown', moveLeft);
    document.getElementById('btn-jump').addEventListener('pointerdown', jump);
    document.getElementById('btn-right').addEventListener('pointerdown', moveRight);
    document.getElementById('btn-dive').addEventListener('pointerdown', dive);
    document.getElementById('btn2-left').addEventListener('pointerdown', moveLeft2);
    document.getElementById('btn2-jump').addEventListener('pointerdown', jump2);
    document.getElementById('btn2-dive').addEventListener('pointerdown', dive2);
    document.getElementById('btn2-right').addEventListener('pointerdown', moveRight2);

    // 手機滑動手勢：上下左右滑動直接操控
    let touchStartX = 0;
    let touchStartY = 0;
    canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length > 0) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }
    }, { passive: true });
    canvas.addEventListener('touchend', (e) => {
      if (!isPlaying || quizActive || e.changedTouches.length === 0) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) moveLeft();
        else moveRight();
      } else if (dy < 0) {
        jump();
      } else {
        dive();
      }
    }, { passive: true });

    // 8. 遊戲流程控制
    function startGame() {
      if (isOnlineMode && !onlineRaceStarted) {
        showFloatingMessage('請先建立或加入線上房間開始競速', '#facc15');
        setOnlineStatus('請先建立或加入房間，並由房主按「開始競速」');
        return;
      }
      sound.init();
      // 清除舊障礙物與水晶
      obstacles.forEach(obs => releaseObstacle(obs));
      obstacles = [];
      items.forEach(item => trackGroup.remove(item.group));
      items = [];
      slimes.forEach(s => trackGroup.remove(s.group));
      slimes = [];
      particles.forEach((p) => { p.mesh.visible = false; particlePool.push(p); });
      particles = [];
      shieldItems.forEach(s => trackGroup.remove(s.mesh));
      shieldItems = [];
      deactivateShield(false);

      score = 0;
      runSeconds = 0;
      learningCrystalsCollected = 0;
      currentLane = 1;
      gameSpeed = INITIAL_SPEED;
      spawnTimer = 0;
      playerGroup.position.x = 0;
      playerGroup.position.y = 0;
      playerGroup.rotation.x = 0;
      playerGroup.rotation.y = 0;
      playerGroup.rotation.z = 0;
      isJumping = false;
      playerVelocityY = 0;
      diveTimer = 0;
      playerGroup.scale.set(1, 1, 1);
      groundShadow.position.set(0, 0.03, 2);
      spawnItems(); // 每局在路道上方隨機生成 10 顆水晶
      slimesToSpawn = 8; // 史萊姆改為隨機時間逐隻出現（每局共 8 隻）
      slimeTimer = 0;
      nextSlimeDelay = 3 + Math.random() * 2;
      hp = MAX_HP;
      invulnTimer = 0;
      localAlive = true;
      updateHpHUD();
      // 二號玩家重置
      lane2 = 1;
      jumping2 = false;
      diveTimer2 = 0;
      vy2 = 0;
      hp2 = 5;
      invulnTimer2 = 0;
      score2 = 0;
      alive2 = true;
      deactivateShield2(false);
      player2Group.position.set(0, 0, 0.8);
      player2Group.rotation.set(0, 0, 0);
      player2Group.scale.set(1, 1, 1);
      if (is2P) player2Group.visible = true;
      updateHp2HUD();
      if (score2El) score2El.textContent = '0';
      if (damageFlashEl) damageFlashEl.classList.remove('show');
      hideQuiz();
      quizToastEl.className = '';
      if (awardPanelEl) awardPanelEl.style.display = 'none';
      if (awardOverlayEl) awardOverlayEl.style.display = 'none';
      playPlayerAnimation('sprint');
      startBtn.blur(); // 避免之後按 Space 又觸發「開始遊戲」按鈕

      scoreEl.textContent = '0';
      overlay.classList.add('hidden');
      isPlaying = true;
    }

    // 獎章與獎狀階級定義（參考 v6；門檻依本遊戲分數尺度調整）
    const AWARD_TIERS = [
      {
        minScore: 1500, cls: 'tier-legendary', name: '星河傳奇統帥', stamp: 'LEGENDARY ACE',
        desc: '超越極限的傳奇騎士，在劇烈彎道與障礙陣列中如履平地。',
        border: '#f472b6', accent: '#f472b6', glow: 'rgba(244, 114, 182, 0.55)',
        gradient: 'linear-gradient(135deg, #f472b6, #c084fc, #38bdf8)',
        primaryColor: '#f472b6', secondaryColor: '#38bdf8', ribbonColor: '#8b5cf6',
      },
      {
        minScore: 900, cls: 'tier-platinum', name: '超光速王牌指揮官', stamp: 'PLATINUM COMMANDER',
        desc: '具備頂尖空間感與閃電反應力，征服高密度障礙陣列的菁英騎士。',
        border: '#38bdf8', accent: '#38bdf8', glow: 'rgba(56, 189, 248, 0.5)',
        gradient: 'linear-gradient(135deg, #38bdf8, #818cf8, #e0f2fe)',
        primaryColor: '#38bdf8', secondaryColor: '#818cf8', ribbonColor: '#0284c7',
      },
      {
        minScore: 500, cls: 'tier-gold', name: '星際黃金領航員', stamp: 'GOLD NAVIGATOR',
        desc: '精準掌握曲道偏折與跳躍俯衝時機，在賽道上寫下耀眼戰績。',
        border: '#fbbf24', accent: '#fbbf24', glow: 'rgba(251, 191, 36, 0.45)',
        gradient: 'linear-gradient(135deg, #fde047, #f59e0b, #d97706)',
        primaryColor: '#fbbf24', secondaryColor: '#d97706', ribbonColor: '#b45309',
      },
      {
        minScore: 250, cls: 'tier-silver', name: '軌道白銀先鋒', stamp: 'SILVER VANGUARD',
        desc: '順利適應動態曲道視覺干擾，穩定推進並完成中距離挑戰。',
        border: '#cbd5e1', accent: '#e2e8f0', glow: 'rgba(203, 213, 225, 0.4)',
        gradient: 'linear-gradient(135deg, #f8fafc, #94a3b8, #cbd5e1)',
        primaryColor: '#e2e8f0', secondaryColor: '#64748b', ribbonColor: '#475569',
      },
      {
        minScore: 0, cls: 'tier-cadet', name: '英文單字見習飛行員', stamp: 'CADET WINGS',
        desc: '完成首次挑戰，累積寶貴的閃避、跳躍俯衝與英文單字經驗。',
        border: '#d97706', accent: '#f59e0b', glow: 'rgba(217, 119, 6, 0.38)',
        gradient: 'linear-gradient(135deg, #f59e0b, #b45309, #78350f)',
        primaryColor: '#d97706', secondaryColor: '#92400e', ribbonColor: '#78350f',
      },
    ];

    function createMedalSVG(tier) {
      return `
        <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="medalGrad" x1="20" y1="20" x2="100" y2="100" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="${tier.primaryColor}"/>
              <stop offset="100%" stop-color="${tier.secondaryColor}"/>
            </linearGradient>
            <linearGradient id="ribbonGrad" x1="40" y1="0" x2="80" y2="45" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="${tier.ribbonColor}"/>
              <stop offset="100%" stop-color="#0f172a"/>
            </linearGradient>
          </defs>
          <path d="M40 8 L54 44 L44 48 L28 12 Z" fill="url(#ribbonGrad)" stroke="${tier.primaryColor}" stroke-width="1.2"/>
          <path d="M80 8 L66 44 L76 48 L92 12 Z" fill="url(#ribbonGrad)" stroke="${tier.primaryColor}" stroke-width="1.2"/>
          <circle cx="60" cy="70" r="38" fill="#0f172a" stroke="url(#medalGrad)" stroke-width="4"/>
          <circle cx="60" cy="70" r="31" fill="none" stroke="${tier.primaryColor}" stroke-width="1.2" stroke-dasharray="4 3"/>
          <circle cx="60" cy="70" r="24" fill="url(#medalGrad)" fill-opacity="0.22"/>
          <polygon points="60,48 66,64 82,66 69,76 73,91 60,82 47,91 51,76 38,66 54,64" fill="url(#medalGrad)"/>
          <circle cx="60" cy="70" r="5" fill="#ffffff"/>
        </svg>
      `;
    }

    function showAward(finalInt, isNewRecord, recipientName) {
      if (!awardPanelEl) return;
      const tier = AWARD_TIERS.find((t) => finalInt >= t.minScore) || AWARD_TIERS[AWARD_TIERS.length - 1];
      awardPanelEl.className = `award-card ${tier.cls || ''}`; // 五種獎狀版式
      awardPanelEl.style.setProperty('--tier-border', tier.border);
      awardPanelEl.style.setProperty('--tier-accent', tier.accent);
      awardPanelEl.style.setProperty('--tier-glow', tier.glow);
      awardPanelEl.style.setProperty('--tier-gradient', tier.gradient);

      const medalBox = document.getElementById('medal-svg-box');
      if (medalBox) medalBox.innerHTML = createMedalSVG(tier);
      const nickEl = document.getElementById('cert-nickname');
      if (nickEl) nickEl.textContent = recipientName || currentNickname();
      const rankNameEl = document.getElementById('award-rank-name');
      if (rankNameEl) rankNameEl.textContent = tier.name;
      const rankDescEl = document.getElementById('award-rank-desc');
      if (rankDescEl) rankDescEl.textContent = tier.desc;
      const starsEl = document.getElementById('cert-stars');
      if (starsEl) {
        const starCount = 5 - AWARD_TIERS.indexOf(tier); // 見習1星 → 傳奇5星，類推
        starsEl.textContent = '★'.repeat(starCount) + '☆'.repeat(5 - starCount);
      }
      const stampEl = document.getElementById('cert-stamp');
      if (stampEl) stampEl.textContent = tier.stamp;

      const scoreEl2 = document.getElementById('cert-score');
      if (scoreEl2) scoreEl2.textContent = finalInt.toLocaleString();
      const crystalsEl = document.getElementById('cert-crystals');
      if (crystalsEl) crystalsEl.textContent = learningCrystalsCollected;
      const secondsEl = document.getElementById('cert-seconds');
      if (secondsEl) secondsEl.textContent = `${Math.floor(runSeconds)} 秒`;
      const bestEl = document.getElementById('cert-best-score');
      if (bestEl) bestEl.textContent = Math.floor(highScore).toLocaleString();

      const now = new Date();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const dateEl = document.getElementById('cert-date');
      if (dateEl) dateEl.textContent = dateStr;
      const serialEl = document.getElementById('cert-serial');
      if (serialEl) serialEl.textContent = `NO. KR-${Math.floor(100000 + Math.random() * 900000)}`;

      const ribbon = document.getElementById('new-record-badge');
      if (ribbon) ribbon.style.display = isNewRecord ? 'inline-block' : 'none';

      awardPanelEl.style.display = 'block';
      if (awardOverlayEl) awardOverlayEl.style.display = 'flex'; // 獎狀獨立視窗浮現
    }

    // 獎狀日期初始值設為今天（正式頒發時 showAward 會以當下日期覆寫）
    {
      const _now = new Date();
      const _dateEl = document.getElementById('cert-date');
      if (_dateEl) {
        _dateEl.textContent = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}-${String(_now.getDate()).padStart(2, '0')}`;
      }
    }

    function endGame() {
      // 線上競速中陣亡：先回報對手；對手若已先結束就立即結算，否則等待對手陣亡後再結算
      if (isOnlineMode && onlineRaceStarted && !onlineRaceEnded) {
        isPlaying = false;
        localAlive = false;
        deactivateShield(false);
        sound.playExplosion();
        triggerImpact(0.5);
        groundShadow.visible = false;
        groundShadow2.visible = false;
        playPlayerAnimation('die', THREE.LoopOnce);
        sendOnlineState();
        if (opponentFinished || (opponentState && opponentState.alive === false)) {
          opponentFinished = true;
          onlineSend({ type: 'finish', score: Math.floor(score), seconds: Math.floor(runSeconds) });
          const mine = Math.floor(score);
          const theirs = opponentState ? Math.floor(opponentState.score || 0) : 0;
          endOnlineRace(mine > theirs ? true : mine < theirs ? false : 'draw');
        } else {
          showFloatingMessage('已陣亡，等待對手結果…', '#f87171');
        }
        return;
      }
      isPlaying = false;
      deactivateShield(false);
      sound.playExplosion();
      triggerImpact(0.5); // 爆炸鏡頭震動（較強）+ 頓幀
      groundShadow.visible = false;
      groundShadow2.visible = false;
      isJumping = false;
      playerVelocityY = 0;
      playerGroup.position.y = 0;
      playerGroup.rotation.x = 0;
      playPlayerAnimation('die', THREE.LoopOnce);
      const finalInt = Math.floor(score);
      let isNewRecord = false;
      if (finalInt > highScore) {
        highScore = finalInt;
        localStorage.setItem('space_runner_high_score', highScore);
        highScoreEl.textContent = highScore;
        isNewRecord = true;
      }

      // 本局成績寫入排行榜（前 10 名），並重新渲染卡片
      if (finalInt > 0) {
        saveLeaderboardRecord(currentNickname(), finalInt, runSeconds);
        pushLeaderboardRecord(currentNickname(), finalInt, runSeconds); // 同步寫入 SQL
      }
      renderLeaderboard();

      overlayTitle.textContent = '騎士倒下了！遊戲結束';
      overlayDesc.textContent = '再試一次，看看你這次能突破多遠的星際距離！';
      finalScoreEl.textContent = finalInt;
      finalScorePanel.classList.add('visible');
      showAward(finalInt, isNewRecord); // 獎狀卡片（獎牌＋階級＋統計）
      startBtn.textContent = '再玩一次';
      overlay.classList.remove('hidden');
    }

    startBtn.addEventListener('click', startGame);
    document.getElementById('btn-award-restart')?.addEventListener('click', () => {
      if (awardOverlayEl) awardOverlayEl.style.display = 'none';
      startGame();
    });
    document.getElementById('btn-award-close')?.addEventListener('click', () => {
      if (awardOverlayEl) awardOverlayEl.style.display = 'none';
    });

    // 視窗縮放自適應
    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // 9. 主遊戲迴圈
    const clock = new THREE.Clock();
    const playerBox = new THREE.Box3();
    const obstacleBox = new THREE.Box3();
    const player2Box = new THREE.Box3();

    function animate() {
      requestAnimationFrame(animate);
      const delta = Math.min(clock.getDelta(), 0.1);

      // 學習卡／說明視窗開啟時暫停全部活動（仍呼叫 getDelta 避免恢復時跳幀）
      if (quizActive || helpActive) {
        renderer.render(scene, camera);
        return;
      }

      // 頓幀：撞擊瞬間凍結約 30 毫秒（仍呼叫 getDelta，震動計時隨之暫停）
      if (hitstopTimer > 0) {
        hitstopTimer -= delta;
        renderer.render(scene, camera);
        return;
      }

      if (isPlaying) {
        // 隨時間提升速度與分數
        gameSpeed = Math.min(MAX_SPEED, gameSpeed + SPEED_INCREMENT * delta);
        score += gameSpeed * delta * 0.5;
        if (is2P) {
          score2 += gameSpeed * delta * 0.5;
          if (score2El) score2El.textContent = Math.floor(score2);
        }
        runSeconds += delta; // 存活秒數（答題暫停時不計）

        // 護盾倒數（歸零時失效並播放降頻提示）
        if (hasShield) {
          shieldTimer -= delta;
          if (shieldStatusEl) shieldStatusEl.textContent = `${Math.max(0, shieldTimer).toFixed(1)}s`;
          shieldDome.rotation.y += 1.5 * delta;
          shieldDomeMat.opacity = 0.25 + Math.sin(clock.elapsedTime * 8) * 0.1;
          if (shieldTimer <= 0) {
            deactivateShield(true);
            showFloatingMessage('能量護盾已耗盡', '#94a3b8');
          }
        }
        scoreEl.textContent = Math.floor(score);

        // 平滑移動飛船到目標車道並加入傾斜動畫
        const targetX = LANES[currentLane];
        const diffX = targetX - playerGroup.position.x;
        playerGroup.position.x += diffX * 14 * delta;
        playerGroup.rotation.z = -diffX * 0.28;

        // 立體跳躍與俯衝物理（參考 v4；騎士以壓扁＋前傾呈現俯衝低姿）
        const wasDiving = diveTimer > 0;
        if (diveTimer > 0) diveTimer -= delta;

        if (isJumping) {
          playerVelocityY -= GRAVITY * delta;
          playerGroup.position.y += playerVelocityY * delta;
          playerGroup.rotation.x = THREE.MathUtils.clamp(playerVelocityY * 0.032, -0.45, 0.45);
          playerGroup.scale.set(1, 1, 1);
          if (playerGroup.position.y <= 0) {
            playerGroup.position.y = 0;
            playerVelocityY = 0;
            isJumping = false;
            if (diveTimer > 0) {
              playPlayerAnimation('crouch', THREE.LoopRepeat);
            } else {
              playerGroup.rotation.x = 0;
              playPlayerAnimation('sprint');
            }
          }
        } else if (diveTimer > 0) {
          playerGroup.rotation.x = -0.18;
          playerGroup.scale.set(1.12, 0.58, 1.08);
        } else {
          if (wasDiving) playPlayerAnimation('sprint');
          playerGroup.rotation.x += (0 - playerGroup.rotation.x) * Math.min(1, 15 * delta);
          playerGroup.scale.lerp(_oneScale, Math.min(1, 15 * delta));
        }

        // 地面定位光圈：跟隨落點車道，跳得越高光圈越小、越淡
        groundShadow.visible = true;
        groundShadow.position.x = playerGroup.position.x;
        groundShadow.position.z = playerGroup.position.z;
        const heightOffset = Math.max(0, playerGroup.position.y);
        groundShadow.scale.setScalar(Math.max(0.45, 1 - heightOffset * 0.18));
        groundShadow.material.opacity = Math.max(0.18, 0.5 - heightOffset * 0.1);

        // 二號玩家物理（雙人模式）
        if (is2P) updatePlayer2(delta);
        else if (isOnlineMode) updateOnlineGhost(delta);

        // 地板網格捲動效果
        gridHelper.position.z += gameSpeed * delta;
        if (gridHelper.position.z > -58) {
          gridHelper.position.z = -60;
        }

        // 生成障礙物
        spawnTimer += delta;
        const spawnInterval = Math.max(0.45, 1.35 - (gameSpeed - INITIAL_SPEED) * 0.02);
        if (spawnTimer >= spawnInterval) {
          spawnObstacle();
          spawnTimer = 0;
        }

        // 更新障礙物位置與碰撞偵測
        playerBox.setFromObject(playerGroup);
        // 稍微縮小碰撞箱提升操作手感
        playerBox.expandByScalar(-0.18);

        for (let i = obstacles.length - 1; i >= 0; i--) {
          const obs = obstacles[i];
          obs.mesh.position.z += gameSpeed * delta;

          obs.mesh.updateMatrixWorld(true);
          obstacleBox.setFromObject(obs.hitboxMesh || obs.mesh);
          obstacleBox.expandByScalar(-0.08);

          if (playerBox.intersectsBox(obstacleBox)) {
            if (hasShield) {
              // 護盾撞碎障礙物：不失敗、+100 分，護盾隨之消耗
              deactivateShield(false);
              score += 100;
              scoreEl.textContent = Math.floor(score);
              sound.playShieldSmash();
              triggerImpact(0.28); // 鏡頭震動 + 頓幀
              burstParticles(obs.mesh.position, obs.color || 0xf59e0b);
              showFloatingMessage('護盾撞碎障礙 +100！', '#34d399');
              releaseObstacle(obs);
              obstacles.splice(i, 1);
              continue;
            }
            if (is2P) eliminatePlayer1();
            else endGame();
            break;
          }

          // 雙人模式：二號玩家獨立碰撞（護盾撞碎或淘汰）
          if (is2P && alive2) {
            player2Box.setFromObject(player2Group);
            player2Box.expandByScalar(-0.18);
            if (player2Box.intersectsBox(obstacleBox)) {
              if (hasShield2) {
                deactivateShield2(false);
                score2 += 100;
                if (score2El) score2El.textContent = Math.floor(score2);
                sound.playShieldSmash();
                triggerImpact(0.28);
                burstParticles(obs.mesh.position, obs.color || 0xf59e0b);
                showFloatingMessage('二號護盾撞碎障礙 +100！', '#fb923c');
                releaseObstacle(obs);
                obstacles.splice(i, 1);
                continue;
              }
              eliminatePlayer2();
              break;
            }
          }

          // 立體閃避技巧加分：跳越低柵欄／俯衝鑽過高空橫樑（各限一次，須在玩家車道）
          if (!obs.styleBonusAwarded && obs.mesh.position.z > playerGroup.position.z + 0.8) {
            if ((obs.lanes || [obs.lane]).includes(currentLane)) {
              if (obs.type === 'low' && playerGroup.position.y > 0.95) {
                obs.styleBonusAwarded = true;
                score += 40;
                scoreEl.textContent = Math.floor(score);
                showFloatingMessage('飛越柵欄 +40！', '#fb923c');
              } else if (obs.type === 'high' && diveTimer > 0) {
                obs.styleBonusAwarded = true;
                score += 40;
                scoreEl.textContent = Math.floor(score);
                showFloatingMessage('俯衝閃避 +40！', '#c084fc');
              }
            }
          }

          // 二號玩家立體技巧加分（與一號共用每障礙一次旗標）
          if (is2P && alive2 && !obs.styleBonusAwarded && obs.mesh.position.z > player2Group.position.z + 0.8) {
            if ((obs.lanes || [obs.lane]).includes(lane2)) {
              if (obs.type === 'low' && player2Group.position.y > 0.95) {
                obs.styleBonusAwarded = true;
                score2 += 40;
                if (score2El) score2El.textContent = Math.floor(score2);
                showFloatingMessage('二號飛越柵欄 +40！', '#fb923c');
              } else if (obs.type === 'high' && diveTimer2 > 0) {
                obs.styleBonusAwarded = true;
                score2 += 40;
                if (score2El) score2El.textContent = Math.floor(score2);
                showFloatingMessage('二號俯衝閃避 +40！', '#c084fc');
              }
            }
          }

          // 移除超出畫面的障礙物
          if (obs.mesh.position.z > 12) {
            releaseObstacle(obs);
            obstacles.splice(i, 1);
          }
        }

        // 水晶在隨機時間逐顆出現，直到收集滿 CRYSTAL_COUNT 顆才不再出現
        if (crystalsRemaining > 0) {
          crystalTimer += delta;
          if (crystalTimer >= nextCrystalDelay) {
            crystalTimer = 0;
            nextCrystalDelay = spawnCrystal()
              ? 2 + Math.random() * 3 // 成功後隔 2~5 秒再出下一顆
              : 0.5; // 前方無空車道，0.5 秒後再試
          }
        }

        // 更新水晶：往玩家前進、持續旋轉上下浮動，碰到即收集
        if (isPlaying) {
          for (let i = items.length - 1; i >= 0; i--) {
            const item = items[i];
            item.group.position.z += gameSpeed * delta;
            item.crystal.rotation.y += 2.2 * delta;
            item.crystal.position.y =
              1.35 + Math.sin(clock.elapsedTime * 2 + item.phase) * 0.25;

            obstacleBox.setFromObject(item.group);
            obstacleBox.expandByScalar(0.1); // 稍放大拾取範圍
            if (playerBox.intersectsBox(obstacleBox)) {
              crystalsRemaining--; // 吃到才扣額度，滿 10 顆後停止生成
              learningCrystalsCollected++;
              trackGroup.remove(item.group);
              items.splice(i, 1);
              quizScoreTarget = 'p1';
              openQuiz(); // 跳出學習卡並暫停；水晶本身不加分，分數只來自答題
              continue;
            }

            // 雙人模式：二號玩家碰到水晶（分數歸拾取者，答題分數由其取得）
            if (is2P && alive2) {
              player2Box.setFromObject(player2Group);
              player2Box.expandByScalar(-0.18);
              obstacleBox.setFromObject(item.group);
              obstacleBox.expandByScalar(0.1);
              if (player2Box.intersectsBox(obstacleBox)) {
                crystalsRemaining--;
                learningCrystalsCollected++;
                trackGroup.remove(item.group);
                items.splice(i, 1);
                quizScoreTarget = 'p2';
                openQuiz();
                continue;
              }
            }

            // 移除超出畫面的水晶
            if (item.group.position.z > 12) {
              trackGroup.remove(item.group);
              items.splice(i, 1);
            }
          }
        }
      } else {
        // 待機畫面緩慢旋轉展示飛船
        playerGroup.rotation.y = Math.sin(clock.elapsedTime * 1.2) * 0.25;
      }

      // 玩家模型動畫
      if (playerMixer) playerMixer.update(delta);
      // 無骨架動畫的角色（A/C）以程式化彈跳補足移動感
      if (!playerMixer && playerModel) {
        const bob =
          isPlaying && !isJumping && diveTimer <= 0
            ? Math.abs(Math.sin(clock.elapsedTime * 10)) * 0.08
            : 0;
        playerModel.position.y = (playerModel.userData.baseY || 0) + bob;
      }

      // 護盾道更新：前進旋轉，碰到即拾取（+80 分並啟動護盾）
      for (let i = shieldItems.length - 1; i >= 0; i--) {
        const item = shieldItems[i];
        item.mesh.position.z += gameSpeed * delta;
        item.mesh.rotation.y += 2.8 * delta;
        obstacleBox.setFromObject(item.mesh);
        obstacleBox.expandByScalar(0.15);
        if (playerBox.intersectsBox(obstacleBox)) {
          score += 80;
          scoreEl.textContent = Math.floor(score);
          activateShield();
          burstParticles(item.mesh.position, 0x34d399);
          trackGroup.remove(item.mesh);
          shieldItems.splice(i, 1);
          continue;
        }
        if (item.mesh.position.z > 12) {
          trackGroup.remove(item.mesh);
          shieldItems.splice(i, 1);
        }
      }

      // 雙人模式：二號玩家拾取護盾（各自獨立護盾）
      if (is2P && alive2) {
        for (let i = shieldItems.length - 1; i >= 0; i--) {
          const item = shieldItems[i];
          player2Box.setFromObject(player2Group);
          player2Box.expandByScalar(-0.18);
          obstacleBox.setFromObject(item.mesh);
          obstacleBox.expandByScalar(0.15);
          if (player2Box.intersectsBox(obstacleBox)) {
            score2 += 80;
            if (score2El) score2El.textContent = Math.floor(score2);
            activateShield2();
            burstParticles(item.mesh.position, 0x34d399);
            trackGroup.remove(item.mesh);
            shieldItems.splice(i, 1);
          }
        }
      }

      // 史萊姆生成、巡邏跳動、碰撞（踩扁／扣血）
      if (isPlaying) updateSlimes(delta);

      // 沙漠／森林／城市路景隨路面向玩家流動，超出後回收到遠方
      const decorList =
        currentTrack === 'desert'
          ? desertItems
          : currentTrack === 'forest'
            ? forestItems
            : currentTrack === 'city'
              ? cityItems
              : null;
      if (decorList) {
        const decorSpeed = (isPlaying ? gameSpeed : 6) * 0.6; // 景物放慢：與賽道速度脫鉤，呈現距離視差
        for (const item of decorList) {
          item.position.z += decorSpeed * delta;
          if (item.position.z > 18) {
            item.position.z -= 160;
            const newSide = Math.random() < 0.5 ? -1 : 1;
            if (currentTrack === 'city') {
              // 建物回收後仍退在車道外、面向道路，並重新隨機換色（樹木除外）
              const halfDepth = ((item.userData && item.userData.halfZ) || 3) * item.scale.x;
              item.position.x = newSide * (5.3 + halfDepth + 1.8 + Math.random() * 4);
              item.rotation.y =
                (newSide < 0 ? Math.PI / 2 : -Math.PI / 2) + (Math.random() - 0.5) * 0.15;
              if (!(item.userData && item.userData.isTree)) tintHouse(item);
            } else {
              item.position.x = newSide * (9 + Math.random() * 20);
              // 載具回收後仍面向玩家方向，其他路景隨機朝向
              item.rotation.y = item.userData.vehicleType
                ? (Math.random() - 0.5) * 0.3
                : Math.random() * Math.PI * 2;
            }
          }

          // 沙漠載具動畫（駱駝擺腿、飛毯波浪、篷車車輪、沙船風帆）
          const vt = item.userData.vehicleType;
          if (vt) {
            const t = clock.elapsedTime + (item.userData.phase || 0);
            const parts = item.userData.animParts || {};
            if (vt === 'camel') {
              (parts.legs || []).forEach((leg, idx) => {
                leg.rotation.x = Math.sin(t * 6 + (idx % 2 ? Math.PI : 0)) * 0.5;
              });
              item.position.y = Math.abs(Math.sin(t * 6)) * 0.06 * item.scale.x;
            } else if (vt === 'carpet') {
              item.position.y = (1.2 + Math.sin(t * 3) * 0.22) * item.scale.x;
              (parts.segs || []).forEach((seg, idx) => {
                seg.rotation.x = Math.sin(t * 3 - idx * 0.6) * 0.18;
              });
            } else if (vt === 'wagon') {
              (parts.wheels || []).forEach((w) => { w.rotation.x = t * 3; });
              item.position.y = Math.abs(Math.sin(t * 10)) * 0.025 * item.scale.x;
            } else if (vt === 'skiff') {
              if (parts.sail) parts.sail.rotation.y = Math.sin(t * 2) * 0.18;
              item.position.y = Math.sin(t * 4) * 0.03 * item.scale.x;
            }
          }
        }
      }

      // 星空持續向前流動
      if (stars) {
        const pos = stars.geometry.attributes.position.array;
        const starSpeed = isPlaying ? gameSpeed * 0.6 : 6;
        for (let i = 0; i < pos.length; i += 3) {
          pos[i + 2] += starSpeed * delta;
          if (pos[i + 2] > 12) {
            pos[i + 2] = -130;
          }
        }
        stars.geometry.attributes.position.needsUpdate = true;
      }

      // 動態視覺曲道（參考 v5）：遠方賽道、拱門與物件隨時間左右彎曲並下沉地平線
      const targetCurveX = Math.sin(clock.elapsedTime * 0.42) * 0.0042 + Math.cos(clock.elapsedTime * 0.19) * 0.0022;
      const targetCurveY = -0.0021 + Math.sin(clock.elapsedTime * 0.31) * 0.0011;
      curveUniforms.uCurveX.value += (targetCurveX - curveUniforms.uCurveX.value) * Math.min(1, delta * 2);
      curveUniforms.uCurveY.value += (targetCurveY - curveUniforms.uCurveY.value) * Math.min(1, delta * 2);
      updateCurveIndicator();
      const archSpeed = isPlaying ? gameSpeed : 6;
      for (const arch of arches) {
        arch.position.z += archSpeed * delta;
        if (arch.position.z > 14) arch.position.z -= 176;
      }

      // 視角攝影機：第一人稱時平滑跟隨玩家位置（含跳躍高度），不加側傾避免翻轉感
      if (currentView === 'first') {
        playerGroup.visible = false;
        fpCamX += (playerGroup.position.x - fpCamX) * Math.min(1, 4 * delta);
        fpCamY += ((playerGroup.position.y + 1.6) - fpCamY) * Math.min(1, 10 * delta);
        fpLookX += ((playerGroup.position.x * 0.6) - fpLookX) * Math.min(1, 3.5 * delta);
        camera.position.set(fpCamX, fpCamY, playerGroup.position.z + 0.5);
        camera.lookAt(fpLookX, playerGroup.position.y + 1.4, playerGroup.position.z - 10);
      } else {
        // 無敵幀期間閃爍模型
        playerGroup.visible = invulnTimer > 0 ? Math.floor(clock.elapsedTime * 12) % 2 === 0 : true;
        camera.position.set(0, 4.5, 8.5);
        camera.lookAt(0, 1, -10);
      }

      // 鏡頭震動：剩餘時間內隨機微幅位移（頓幀期間不衰減，恢復後繼續）
      if (shakeTimer > 0) {
        shakeTimer -= delta;
        const s = shakeStrength * Math.max(0, shakeTimer / shakeDuration);
        camera.position.x += (Math.random() - 0.5) * 2 * s;
        camera.position.y += (Math.random() - 0.5) * 2 * s;
      }

      renderer.render(scene, camera);
    }

    animate();
  