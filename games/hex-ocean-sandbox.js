// hex-ocean-sandbox.js — 原 hex-ocean-sandbox.html 的 inline module 抽出至此（邏輯未改，僅 ./shared/ 改為 ../shared/）。
// 資源路徑（document/、characters/ 等）皆相對頁面根目錄，與本檔位置無關。
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import RAPIER from 'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.14.0/rapier.es.js';
    import { firebaseConfigWithOverride } from '../shared/firebase-config.js';
    import { loadDocumentBank as loadBankShared } from '../shared/wordbank.js';
    import { speakEnglish } from '../shared/utils.js';

    const statusEl = document.getElementById('status');
    const netStatusEl = document.getElementById('netStatus');

    const FIREBASE_CONFIG = firebaseConfigWithOverride(location.search);
    const firebaseConfigured = Object.values(FIREBASE_CONFIG).every(
      (v) => typeof v === 'string' && v.length > 0 && !v.includes('YOUR_')
    );
    const storedRoomId = (() => {
      try { return localStorage.getItem('hexRoomId') || sessionStorage.getItem('hexRoomId'); } catch (e) { return null; }
    })();
    const ROOM_ID = (new URLSearchParams(location.search).get('room') || storedRoomId || 'room2')
      .replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'room2';
    function autoNicknameFor(id) {
      try {
        const saved = localStorage.getItem('hexAutoNickname');
        if (saved) return saved;
        const tail = String(id).replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase()
          || Math.random().toString(36).slice(2, 6).toUpperCase();
        const nick = '玩家-' + tail;
        localStorage.setItem('hexAutoNickname', nick);
        return nick;
      } catch (e) {
        return '玩家';
      }
    }
    function getDisplayNickname() {
      try {
        const saved = (localStorage.getItem('hexNickname') || '').trim();
        if (saved) return saved.slice(0, 12);
        const id = localStorage.getItem('hexOceanPlayerId') || sessionStorage.getItem('hexOceanPlayerId') || '';
        return autoNicknameFor(id || 'player');
      } catch (e) {
        return '玩家';
      }
    }
    function computePlayerId() {
      try {
        const savedNick = (localStorage.getItem('hexNickname') || '').trim();
        if (savedNick) return 'nick:' + savedNick.replace(/[.#$\[\]\/]/g, '_').slice(0, 32);
        let id = localStorage.getItem('hexOceanPlayerId') || sessionStorage.getItem('hexOceanPlayerId');
        if (!id) {
          id = (crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now() + Math.random().toString(16).slice(2));
        }
        localStorage.setItem('hexOceanPlayerId', id);
        return id;
      } catch (e) {
        return 'p' + Date.now() + Math.random().toString(16).slice(2);
      }
    }
    let ownPlayerId = computePlayerId();
    let net = null;
    let netConnected = false;
    let netSetupFailed = false;
    let onlineCount = 0;
    let loggedOutFlag = false;
    let buildMode = 'land';
    let selectedPropKey = 'mushroom';
    const propBarEl = document.getElementById('propBar');
    const settingsOverlayEl = document.getElementById('settingsOverlay');
    document.getElementById('settingsBtn')?.addEventListener('click', () => settingsOverlayEl?.classList.add('on'));
    document.getElementById('settingsClose')?.addEventListener('click', () => settingsOverlayEl?.classList.remove('on'));
    settingsOverlayEl?.addEventListener('click', (e) => {
      if (e.target === settingsOverlayEl) settingsOverlayEl.classList.remove('on');
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') settingsOverlayEl?.classList.remove('on');
    });
    const dbHostEl = document.getElementById('dbHost');
    if (dbHostEl) {
      try { dbHostEl.textContent = new URL(FIREBASE_CONFIG.databaseURL).host; }
      catch (e) { dbHostEl.textContent = FIREBASE_CONFIG.databaseURL || '—'; }
    }
    document.getElementById('pingBtn')?.addEventListener('click', async () => {
      const pingEl = document.getElementById('pingText');
      if (!pingEl) return;
      if (!net) { pingEl.textContent = loggedOutFlag ? '尚未登入' : '未連線（本機模式）'; return; }
      pingEl.textContent = '測試中…';
      try {
        const t0 = performance.now();
        await net.get(net.tilesRef);
        pingEl.textContent = `已連線 · ${Math.max(1, Math.round(performance.now() - t0))} ms`;
      } catch (e) {
        pingEl.textContent = '連線失敗';
      }
    });
    document.getElementById('reconnectBtn')?.addEventListener('click', () => {
      if (loggedOutFlag) {
        try { sessionStorage.removeItem('hexLoggedOut'); } catch (e) { /* ignore */ }
      }
      location.reload();
    });
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        buildMode = btn.dataset.mode || 'land';
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
        propBarEl?.classList.toggle('on', buildMode === 'prop');
      });
    });
    const nickInputEl = document.getElementById('nickInput');
    const roomInputEl = document.getElementById('roomInput');
    try {
      const savedNick = localStorage.getItem('hexNickname');
      if (nickInputEl && savedNick) nickInputEl.value = savedNick;
      else if (nickInputEl) nickInputEl.placeholder = '自動代號：' + getDisplayNickname();
    } catch (e) { /* ignore */ }
    if (roomInputEl) roomInputEl.value = ROOM_ID;
    document.getElementById('settingsApplyBtn')?.addEventListener('click', () => {
      const nick = (nickInputEl?.value || '').trim().slice(0, 12);
      try {
        if (nick) localStorage.setItem('hexNickname', nick);
        else localStorage.removeItem('hexNickname');
      } catch (e) { /* ignore */ }
      const newRoom = (roomInputEl?.value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
      if (newRoom && newRoom !== ROOM_ID) {
        try {
          localStorage.setItem('hexRoomId', newRoom);
          sessionStorage.setItem('hexRoomId', newRoom);
          sessionStorage.removeItem('hexLoggedOut');
        } catch (e) { /* ignore */ }
        location.reload();
        return;
      }
      if (computePlayerId() !== ownPlayerId) {
        location.reload();
        return;
      }
      window.dispatchEvent(new CustomEvent('hexNicknameChanged', { detail: nick }));
      settingsOverlayEl?.classList.remove('on');
    });

    async function init() {
      await RAPIER.init();
      const world = new RAPIER.World({ x: 0.0, y: -22.0, z: 0.0 });

      const scene = new THREE.Scene();
      const skyColor = new THREE.Color(0x9be2ff);
      scene.background = skyColor;
      scene.fog = new THREE.FogExp2(0x9be2ff, 0.0085);

      const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 1000);
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      document.body.appendChild(renderer.domElement);

      scene.add(new THREE.AmbientLight(0xffffff, 0.8));
      const dirLight = new THREE.DirectionalLight(0xfff8e7, 1.0);
      dirLight.position.set(18, 32, 14);
      scene.add(dirLight);

      const HEX_RADIUS = 1.0;
      const HEX_HEIGHT = 0.55;
      const SQRT3 = Math.sqrt(3);

      function hexToWorld(q, r) {
        return {
          x: HEX_RADIUS * 1.5 * q,
          z: HEX_RADIUS * SQRT3 * (r + q * 0.5),
        };
      }

      function worldToHex(x, z) {
        const qf = (2 / 3) * x / HEX_RADIUS;
        const rf = (-x / 3 + (SQRT3 / 3) * z) / HEX_RADIUS;
        const sf = -qf - rf;

        let q = Math.round(qf);
        let r = Math.round(rf);
        let s = Math.round(sf);

        const qDiff = Math.abs(q - qf);
        const rDiff = Math.abs(r - rf);
        const sDiff = Math.abs(s - sf);

        if (qDiff > rDiff && qDiff > sDiff) q = -r - s;
        else if (rDiff > sDiff) r = -q - s;
        return { q, r };
      }

      let hexGeo = new THREE.CylinderGeometry(HEX_RADIUS * 0.985, HEX_RADIUS * 0.985, HEX_HEIGHT, 6);
      hexGeo.rotateY(Math.PI / 6);

      const hexMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 });
      const MAX_TILES = 10000;
      const hexInstanced = new THREE.InstancedMesh(hexGeo, hexMat, MAX_TILES);
      hexInstanced.count = 0;
      scene.add(hexInstanced);

      const biomes = [
        { name: '草地', color: '#4caf50' },
        { name: '沙灘', color: '#fdd835' },
        { name: '石板路', color: '#90a4ae' },
        { name: '木棧橋', color: '#a1887f' },
        { name: '紅磚屋基', color: '#e57373' },
      ];
      let selectedColor = biomes[0].color;
      const paletteEl = document.getElementById('palette');
      biomes.forEach((b, i) => {
        const btn = document.createElement('div');
        btn.className = 'swatch' + (i === 0 ? ' active' : '');
        btn.style.background = b.color;
        btn.title = b.name;
        btn.onclick = () => {
          document.querySelectorAll('.swatch').forEach(el => el.classList.remove('active'));
          btn.classList.add('active');
          selectedColor = b.color;
        };
        paletteEl.appendChild(btn);
      });

      let ownSpawnTile = { q: 0, r: 0 };
      const remotePlayers = new Map();
      const HEX_DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
      const CLICK_RANGE = 10 * HEX_RADIUS * SQRT3;
      const tileMap = new Map();
      const props = new Map();
      const propFitCache = new Map();
      let decorPropsReady = false;
      const FISH_COLORS = [0xff8fab, 0xffd166, 0x06d6a0, 0x4cc9f0, 0x9b5de5, 0xff7b00];
      const fishes = [];
      const boats = [];
      let lastRemoteProps = null;
      let membersData = {};
      let tilesSyncReady = false;
      let propsSyncReady = false;
      const MEMBER_TTL_MS = 24 * 60 * 60 * 1000;
      const dummy = new THREE.Object3D();

      function updateStatus() {
        statusEl.textContent = `已鋪設六角磚：${tileMap.size} 塊`;
      }

      function rebuildInstances() {
        let idx = 0;
        for (const tile of tileMap.values()) {
          dummy.position.set(tile.wx, 0, tile.wz);
          dummy.updateMatrix();
          hexInstanced.setMatrixAt(idx, dummy.matrix);
          hexInstanced.setColorAt(idx, tile.color);
          idx++;
        }
        hexInstanced.count = idx;
        hexInstanced.instanceMatrix.needsUpdate = true;
        if (hexInstanced.instanceColor) hexInstanced.instanceColor.needsUpdate = true;
        hexInstanced.computeBoundingSphere();
        updateStatus();
      }

      function addHexTile(q, r, hexColor = selectedColor, allowIsolated = false, syncDB = true, ownerId = ownPlayerId) {
        const key = `${q},${r}`;
        if (tileMap.has(key)) return;
        if (!allowIsolated) {
          const dirs = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
          const connected = dirs.some(([dq, dr]) => tileMap.has(`${q + dq},${r + dr}`));
          if (!connected) return;
        }

        const { x: wx, z: wz } = hexToWorld(q, r);
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(wx, 0, wz));
        const collider = world.createCollider(
          RAPIER.ColliderDesc.cylinder(HEX_HEIGHT * 0.5, HEX_RADIUS * 0.92),
          body
        );

        tileMap.set(key, {
          q, r, wx, wz,
          color: new THREE.Color(hexColor),
          body, collider, ownerId,
        });
        rebuildInstances();
        if (syncDB) syncTileAdd(tileMap.get(key));
        const remoteProp = lastRemoteProps && lastRemoteProps[`${q}_${r}`];
        if (decorPropsReady && remoteProp && remoteProp.type && !props.has(key)) placeProp(q, r, remoteProp.type, false, remoteProp.updatedBy || null);
      }

      function removeHexTile(q, r, syncDB = true) {
        const key = `${q},${r}`;
        const tile = tileMap.get(key);
        if (!tile || tileMap.size <= 1) return;
        world.removeRigidBody(tile.body);
        tileMap.delete(key);
        removeProp(q, r, syncDB);
        rebuildInstances();
        if (syncDB) syncTileRemove(q, r);
      }

      function updateNetStatus() {
        if (!netStatusEl) return;
        if (loggedOutFlag) {
          netStatusEl.textContent = '🌐 已登出（本機模式）';
        } else if (!firebaseConfigured) {
          netStatusEl.textContent = '🌐 本機單人模式（尚未設定 Firebase）';
        } else if (netSetupFailed) {
          netStatusEl.textContent = '🌐 Firebase 連線失敗（本機模式）';
        } else {
          netStatusEl.textContent = `🌐 ${netConnected ? '已連線' : '連線中…'} · 房間 ${ROOM_ID} · 線上 ${onlineCount} 人（地圖存雲端）`;
        }
        updateAuthButton();
      }

      function updateAuthButton() {
        const btn = document.getElementById('authBtn');
        if (!btn) return;
        if (!firebaseConfigured || netSetupFailed) { btn.style.display = 'none'; return; }
        btn.style.display = 'block';
        btn.textContent = loggedOutFlag ? '登入' : '登出';
      }

      async function handleAuthButton() {
        if (loggedOutFlag) {
          try { sessionStorage.removeItem('hexLoggedOut'); } catch (e) { /* ignore */ }
          location.reload();
          return;
        }
        if (!net) return;
        try { sessionStorage.setItem('hexLoggedOut', '1'); } catch (e) { /* ignore */ }
        try { await net.remove(net.playerRef); } catch (e) { /* ignore */ }
        location.reload();
      }

      document.getElementById('authBtn')?.addEventListener('click', () => { handleAuthButton(); });

      function syncTileAdd(tile) {
        if (!net) return;
        net.set(net.ref(net.db, `SProoms/${ROOM_ID}/tiles/${tile.q}_${tile.r}`), {
          q: tile.q, r: tile.r,
          color: '#' + tile.color.getHexString(),
          updatedBy: ownPlayerId, ts: Date.now(),
        }).catch(() => {});
      }

      function syncTileRemove(q, r) {
        if (!net) return;
        net.remove(net.ref(net.db, `SProoms/${ROOM_ID}/tiles/${q}_${r}`)).catch(() => {});
      }

      function syncPropAdd(prop) {
        if (!net) return;
        net.set(net.ref(net.db, `SProoms/${ROOM_ID}/props/${prop.q}_${prop.r}`), {
          q: prop.q, r: prop.r, type: prop.type,
          updatedBy: ownPlayerId, ts: Date.now(),
        }).catch(() => {});
      }

      function syncPropRemove(q, r) {
        if (!net) return;
        net.remove(net.ref(net.db, `SProoms/${ROOM_ID}/props/${q}_${r}`)).catch(() => {});
      }

      async function setupFirebase() {
        if (!firebaseConfigured) return null;
        try { loggedOutFlag = sessionStorage.getItem('hexLoggedOut') === '1'; } catch (e) { /* ignore */ }
        if (loggedOutFlag) return null;
        try {
          const [{ initializeApp }, {
            getDatabase, ref, set, remove, onValue, get, runTransaction,
            onChildAdded, onChildChanged, onChildRemoved, onDisconnect,
          }] = await Promise.all([
            import('https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js'),
            import('https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js'),
          ]);
          const app = initializeApp(FIREBASE_CONFIG);
          const db = getDatabase(app);
          const tilesRef = ref(db, `SProoms/${ROOM_ID}/tiles`);
          const propsRef = ref(db, `SProoms/${ROOM_ID}/props`);
          const membersRef = ref(db, `SProoms/${ROOM_ID}/members`);
          const memberRef = ref(db, `SProoms/${ROOM_ID}/members/${ownPlayerId}`);
          const playersRef = ref(db, `SProoms/${ROOM_ID}/players`);
          const playerRef = ref(db, `SProoms/${ROOM_ID}/players/${ownPlayerId}`);
          let spawnTile = { q: 0, r: 0 };
          try {
            const withTimeout = (p, ms) => Promise.race([
              p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)),
            ]);
            const mineRef = ref(db, `SProoms/${ROOM_ID}/spawnByPlayer/${ownPlayerId}`);
            const mineSnap = await withTimeout(get(mineRef), 3000);
            if (mineSnap.exists() && typeof mineSnap.val() === 'number') {
              spawnTile = spawnTileForIndex(mineSnap.val());
            } else {
              const counterRef = ref(db, `SProoms/${ROOM_ID}/meta/nextSpawn`);
              const tx = await withTimeout(runTransaction(counterRef, (cur) => (cur || 0) + 1), 3000);
              const slot = Math.max((tx.snapshot.val() || 1) - 1, 0);
              spawnTile = spawnTileForIndex(slot);
              await withTimeout(set(mineRef, slot), 3000).catch(() => {});
            }
          } catch (e) {
            let h = 0;
            for (let i = 0; i < ownPlayerId.length; i++) h = (h * 31 + ownPlayerId.charCodeAt(i)) | 0;
            spawnTile = spawnTileForIndex(Math.abs(h) % 49);
          }
          ownSpawnTile = spawnTile;
          const spawnWorld = hexToWorld(spawnTile.q, spawnTile.r);
          onChildAdded(playersRef, (snap) => upsertRemotePlayer(snap.key, snap.val()));
          onChildChanged(playersRef, (snap) => upsertRemotePlayer(snap.key, snap.val()));
          onChildRemoved(playersRef, (snap) => removeRemotePlayer(snap.key));
          onValue(playersRef, (snap) => {
            const v = snap.val();
            onlineCount = v ? Object.keys(v).length : 0;
            updateNetStatus();
          });
          onValue(ref(db, '.info/connected'), (snap) => {
            netConnected = snap.val() === true;
            if (netConnected) {
              onDisconnect(playerRef).remove().catch(() => {});
              const memberPayload = { nick: getDisplayNickname(), lastSeen: Date.now() };
              set(memberRef, memberPayload).catch(() => {});
              onDisconnect(memberRef).set(memberPayload).catch(() => {});
              set(playerRef, { nick: getDisplayNickname(), x: spawnWorld.x, y: 2, z: spawnWorld.z, heading: Math.PI, walkPhase: 0, grounded: false, updatedAt: Date.now() }).catch(() => {});
            }
            updateNetStatus();
          });
          window.addEventListener('beforeunload', () => { remove(playerRef).catch(() => {}); });
          onValue(membersRef, (snap) => {
            membersData = snap.val() || {};
            cleanupExpiredMembers();
          });
          const heartbeatTimer = setInterval(() => {
            if (!netConnected) return;
            const memberPayload = { nick: getDisplayNickname(), lastSeen: Date.now() };
            set(memberRef, memberPayload).catch(() => {});
            onDisconnect(memberRef).set(memberPayload).catch(() => {});
          }, 60000);
          window.addEventListener('beforeunload', () => clearInterval(heartbeatTimer));
          onValue(propsRef, (snap) => {
            propsSyncReady = true;
            reconcileProps(snap.val());
          });
          return { db, ref, set, remove, onValue, get, tilesRef, propsRef, playersRef, playerRef };
        } catch (err) {
          console.warn('Firebase 初始化失敗，改用本機單人模式', err);
          netSetupFailed = true;
          updateNetStatus();
          return null;
        }
      }

      function reconcileTiles(data) {
        const remote = data || {};
        for (const key of Array.from(tileMap.keys())) {
          if (!remote[key]) {
            const t = tileMap.get(key);
            if (t) removeHexTile(t.q, t.r, false);
          }
        }
        Object.entries(remote).forEach(([key, val]) => {
          if (!val || typeof val !== 'object') return;
          const parts = key.split('_');
          const q = Number.isFinite(val.q) ? val.q : parseInt(parts[0], 10);
          const r = Number.isFinite(val.r) ? val.r : parseInt(parts[1], 10);
          if (!Number.isFinite(q) || !Number.isFinite(r)) return;
          const existing = tileMap.get(`${q},${r}`);
          if (!existing) {
            addHexTile(q, r, val.color || '#4caf50', true, false, val.updatedBy || null);
          } else if (val.color && ('#' + existing.color.getHexString()).toLowerCase() !== String(val.color).toLowerCase()) {
            existing.color.set(val.color);
            rebuildInstances();
          }
        });
        if (lastRemoteProps) reconcileProps(lastRemoteProps);
      }

      function reconcileProps(data) {
        lastRemoteProps = data || {};
        if (!decorPropsReady) return;
        for (const key of Array.from(props.keys())) {
          if (!lastRemoteProps[key]) {
            const p = props.get(key);
            if (p) removeProp(p.q, p.r, false);
          }
        }
        Object.entries(lastRemoteProps).forEach(([key, val]) => {
          if (!val || typeof val !== 'object' || !val.type) return;
          const [q, r] = key.split('_').map(Number);
          if (!Number.isFinite(q) || !Number.isFinite(r)) return;
          if (!tileMap.has(`${q},${r}`)) return;
          const existing = props.get(`${q},${r}`);
          if (!existing) placeProp(q, r, val.type, false, val.updatedBy || null);
          else if (existing.type !== val.type) placeProp(q, r, val.type, false, val.updatedBy || null);
        });
      }

      const AVATAR_COLORS = [
        { torso: 0x1e88e5, backpack: 0xff7043 },
        { torso: 0x43a047, backpack: 0xfdd835 },
        { torso: 0x8e24aa, backpack: 0x00acc1 },
        { torso: 0xfb8c00, backpack: 0x3949ab },
        { torso: 0xe53935, backpack: 0x00897b },
        { torso: 0x00acc1, backpack: 0xec407a },
      ];
      function pickAvatarColors(id) {
        let h = 0;
        for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
        return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
      }

      function upsertRemotePlayer(id, val) {
        if (!id || id === ownPlayerId || !val) return;
        const now = val.updatedAt || Date.now();
        const target = new THREE.Vector3(val.x || 0, val.y || 0, val.z || 0);
        let p = remotePlayers.get(id);
        if (!p) {
          const built = buildBlockPerson(pickAvatarColors(id));
          built.group.position.copy(target);
          scene.add(built.group);
          const nameText = val.nick || ('玩家・' + String(id).slice(0, 4));
          built.nameSprite = makeNameSprite(nameText);
          built.nameSprite.position.y = 1.2;
          built.group.add(built.nameSprite);
          p = {
            ...built,
            target: target.clone(),
            heading: val.heading || 0, headingTarget: val.heading || 0,
            walkPhase: val.walkPhase || 0, walkBlend: 0, speed: 0,
            grounded: val.grounded !== false, updatedAt: now,
            nameText, nameSprite: built.nameSprite,
          };
          remotePlayers.set(id, p);
        } else {
          const dist = Math.hypot(target.x - p.target.x, target.z - p.target.z);
          const dtSnap = Math.max((now - p.updatedAt) / 1000, 0.05);
          p.speed = dist / dtSnap;
          if (dist > 6) p.group.position.copy(target);
          p.target.copy(target);
          p.headingTarget = val.heading ?? p.headingTarget;
          p.walkPhase = val.walkPhase ?? p.walkPhase;
          p.grounded = val.grounded !== false;
          p.updatedAt = now;
          const newNameText = val.nick || ('玩家・' + String(id).slice(0, 4));
          if (newNameText !== p.nameText) {
            p.nameText = newNameText;
            p.nameSprite?.userData.setText(newNameText);
          }
        }
      }

      function removeRemotePlayer(id) {
        const p = remotePlayers.get(id);
        if (!p) return;
        scene.remove(p.group);
        remotePlayers.delete(id);
      }

      function updateRemotePlayers(dt) {
        const dtEff = dt > 0 ? dt : 0.016;
        const tNow = performance.now() / 1000;
        for (const p of remotePlayers.values()) {
          p.group.position.x = THREE.MathUtils.damp(p.group.position.x, p.target.x, 12, dtEff);
          p.group.position.y = THREE.MathUtils.damp(p.group.position.y, p.target.y, 12, dtEff);
          p.group.position.z = THREE.MathUtils.damp(p.group.position.z, p.target.z, 12, dtEff);
          const diff = Math.atan2(Math.sin(p.headingTarget - p.heading), Math.cos(p.headingTarget - p.heading));
          p.heading += diff * (1 - Math.exp(-12 * dtEff));
          p.group.rotation.y = p.heading;
          const distXZ = Math.hypot(p.target.x - p.group.position.x, p.target.z - p.group.position.z);
          const moving = p.grounded && p.speed > 0.4 && distXZ > 0.05;
          p.walkBlend = THREE.MathUtils.damp(p.walkBlend, moving ? 1 : 0, 10, dtEff);
          const swing = Math.sin(p.walkPhase);
          let tLegL, tLegR, tArmL, tArmR;
          if (!p.grounded) {
            tLegL = -0.5; tLegR = 0.3; tArmL = -2.4; tArmR = -2.4;
          } else {
            tLegL = swing * 0.7 * p.walkBlend;
            tLegR = -swing * 0.7 * p.walkBlend;
            tArmL = -swing * 0.65 * p.walkBlend;
            tArmR = swing * 0.65 * p.walkBlend;
          }
          p.legL.rotation.x = THREE.MathUtils.damp(p.legL.rotation.x, tLegL, 18, dtEff);
          p.legR.rotation.x = THREE.MathUtils.damp(p.legR.rotation.x, tLegR, 18, dtEff);
          p.armL.rotation.x = THREE.MathUtils.damp(p.armL.rotation.x, tArmL, 18, dtEff);
          p.armR.rotation.x = THREE.MathUtils.damp(p.armR.rotation.x, tArmR, 18, dtEff);
          p.model.position.y = Math.abs(Math.sin(p.walkPhase)) * 0.06 * p.walkBlend
            + Math.max(0, Math.sin(tNow * 2)) * 0.015 * (1 - p.walkBlend);
          p.headGroup.rotation.z = Math.sin(p.walkPhase) * 0.04 * p.walkBlend;
          p.headGroup.rotation.x = moving ? 0.05 : Math.sin(tNow * 1.6) * 0.04;
        }
      }

      let playerEnergy = (() => {
        try {
          const v = parseInt(localStorage.getItem('hexEnergy'), 10);
          if (Number.isFinite(v)) return Math.max(0, Math.min(99, v));
        } catch (e) { /* ignore */ }
        return 3;
      })();
      function savePlayerEnergy() {
        try { localStorage.setItem('hexEnergy', String(playerEnergy)); } catch (e) { /* ignore */ }
      }
      function updateEnergyText() {
        const el = document.getElementById('energyText');
        if (el) el.textContent = String(playerEnergy);
      }

      function spawnTileForIndex(i) {
        const col = i % 7;
        const row = Math.floor(i / 7);
        return { q: col * 10 - 30, r: row * 10 - 30 };
      }

      let missionIndex = 0;
      let missionCorrectCount = 0;
      let missionTimeLeft = 0;
      let missionTimerAcc = 0;
      function ownComponentSet() {
        let start = worldToHex(playerBody.translation().x, playerBody.translation().z);
        if (!tileMap.has(`${start.q},${start.r}`)) start = ownSpawnTile;
        const comp = new Set();
        if (!tileMap.has(`${start.q},${start.r}`)) return comp;
        const stack = [start];
        comp.add(`${start.q},${start.r}`);
        while (stack.length) {
          const cur = stack.pop();
          for (const [dq, dr] of HEX_DIRS) {
            const nk = `${cur.q + dq},${cur.r + dr}`;
            if (tileMap.has(nk) && !comp.has(nk)) {
              comp.add(nk);
              stack.push({ q: cur.q + dq, r: cur.r + dr });
            }
          }
        }
        return comp;
      }
      function nearestOtherDist() {
        const comp = ownComponentSet();
        if (!comp.size) return Infinity;
        let best = Infinity;
        for (const k of tileMap.keys()) {
          if (comp.has(k)) continue;
          const [q, r] = k.split(',').map(Number);
          for (const ck of comp) {
            const [cq, cr] = ck.split(',').map(Number);
            const dq = q - cq;
            const dr = r - cr;
            const d = (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
            if (d < best) best = d;
          }
        }
        return best;
      }
      function updateMissionText() {
        const el = document.getElementById('missionText');
        if (!el) return;
        if (missionIndex === 0) {
          const d = nearestOtherDist();
          el.textContent = d === Infinity ? '🏗️ 蓋橋連島：附近沒有別的土地' : d <= 1 ? '🏗️ 蓋橋連島：已連通！' : `🏗️ 蓋橋連島：最近的土地還差 ${d} 格`;
        } else {
          el.textContent = `⏱️ 限時競賽：${Math.max(0, Math.ceil(missionTimeLeft))} 秒內答對 ${missionCorrectCount}/3 題`;
        }
      }
      function advanceMission() {
        missionIndex = missionIndex === 0 ? 1 : 0;
        missionCorrectCount = 0;
        missionTimeLeft = 60;
        updateMissionText();
      }
      function missionTick(dt) {
        missionTimerAcc += dt;
        if (missionTimerAcc < 0.5) return;
        missionTimerAcc = 0;
        if (missionIndex === 0) {
          if (nearestOtherDist() <= 1) {
            playerHp = Math.min(30, playerHp + 5);
            savePlayerHp();
            playerEnergy = Math.min(99, playerEnergy + 5);
            savePlayerEnergy();
            updateHpText();
            advanceMission();
          } else {
            updateMissionText();
          }
        } else {
          missionTimeLeft -= 0.5;
          if (missionTimeLeft <= 0) {
            missionIndex = 0;
            missionCorrectCount = 0;
            updateMissionText();
          } else {
            updateMissionText();
          }
        }
      }

      function cleanupExpiredMembers() {
        if (!net || !tilesSyncReady || !propsSyncReady) return;
        const now = Date.now();
        for (const [id, val] of Object.entries(membersData)) {
          if (id === ownPlayerId) continue;
          if (remotePlayers.has(id)) continue;
          const lastSeen = Number(val && val.lastSeen) || 0;
          if (!lastSeen || now - lastSeen < MEMBER_TTL_MS) continue;
          for (const [key, tile] of Array.from(tileMap.entries())) {
            if (tile.ownerId === id) removeHexTile(tile.q, tile.r, true);
          }
          for (const [key, prop] of Array.from(props.entries())) {
            if (prop.ownerId === id) removeProp(prop.q, prop.r, true);
          }
          const stillOwns = [...tileMap.values()].some((t) => t.ownerId === id)
            || [...props.values()].some((p) => p.ownerId === id);
          if (!stillOwns) net.remove(net.ref(net.db, `SProoms/${ROOM_ID}/members/${id}`)).catch(() => {});
        }
      }
      setInterval(cleanupExpiredMembers, 5 * 60 * 1000);

      function seedRandomCluster(baseQ = 0, baseR = 0) {
        const tiles = [{ q: baseQ, r: baseR }];
        const occupied = new Set([`${baseQ},${baseR}`]);
        while (tiles.length < 6) {
          const base = tiles[Math.floor(Math.random() * tiles.length)];
          const [dq, dr] = HEX_DIRS[Math.floor(Math.random() * HEX_DIRS.length)];
          const q = base.q + dq;
          const r = base.r + dr;
          const key = `${q},${r}`;
          if (!occupied.has(key)) {
            occupied.add(key);
            tiles.push({ q, r });
          }
        }
        tiles.forEach((t, i) => {
          const color = i === 0 ? '#4caf50' : (Math.random() < 0.35 ? '#fdd835' : '#4caf50');
          addHexTile(t.q, t.r, color, true);
        });
      }
      net = await setupFirebase();
      updateNetStatus();
      if (net) {
        let tilesReady = false;
        setTimeout(() => {
          if (!tilesReady) { tilesReady = true; seedRandomCluster(ownSpawnTile.q, ownSpawnTile.r); }
        }, 4000);
        net.onValue(net.tilesRef, (snap) => {
          tilesSyncReady = true;
          if (!tilesReady) {
            tilesReady = true;
            if (!snap.exists()) { seedRandomCluster(ownSpawnTile.q, ownSpawnTile.r); return; }
            reconcileTiles(snap.val());
            seedRandomCluster(ownSpawnTile.q, ownSpawnTile.r);
            return;
          }
          reconcileTiles(snap.val());
        }, (err) => {
          tilesSyncReady = true;
          console.warn('Firebase 地圖同步失敗，改用本機模式', err);
          netSetupFailed = true;
          updateNetStatus();
          if (!tilesReady) { tilesReady = true; seedRandomCluster(ownSpawnTile.q, ownSpawnTile.r); }
        });
      } else {
        seedRandomCluster(ownSpawnTile.q, ownSpawnTile.r);
      }

      const OCEAN_SIZE = 2400;
      const OCEAN_SEGMENTS = 480;
      const OCEAN_SEG_SIZE = OCEAN_SIZE / OCEAN_SEGMENTS;
      const oceanGeo = new THREE.PlaneGeometry(OCEAN_SIZE, OCEAN_SIZE, OCEAN_SEGMENTS, OCEAN_SEGMENTS);
      oceanGeo.rotateX(-Math.PI / 2);
      const waveGLSL = `
        float waveHeight(vec2 p, float t) {
          return sin(p.x * 0.45 + t * 2.0) * 0.08
               + cos(p.y * 0.40 + t * 1.6) * 0.08;
        }
      `;
      const oceanUniforms = {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color('#0277bd') },
        uShallow: { value: new THREE.Color('#29b6f6') },
        uHorizon: { value: new THREE.Color('#9be2ff') },
        uFogDensity: { value: 0.0085 },
      };
      const oceanMat = new THREE.ShaderMaterial({
        uniforms: oceanUniforms,
        transparent: true,
        vertexShader: `
          uniform float uTime;
          varying vec3 vWorldPos;
          ${waveGLSL}
          void main() {
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            worldPos.y += waveHeight(worldPos.xz, uTime);
            vWorldPos = worldPos.xyz;
            gl_Position = projectionMatrix * viewMatrix * worldPos;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uDeep;
          uniform vec3 uShallow;
          uniform vec3 uHorizon;
          uniform float uFogDensity;
          varying vec3 vWorldPos;
          ${waveGLSL}
          void main() {
            float wave = waveHeight(vWorldPos.xz, uTime);
            float t = clamp(0.42 + wave * 0.85, 0.0, 1.0);
            vec3 col = mix(uDeep, uShallow, t);
            float foam = smoothstep(0.15, 0.16, wave);
            col = mix(col, vec3(1.0), foam * 0.08);
            float dist = distance(vWorldPos, cameraPosition);
            float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
            col = mix(col, uHorizon, clamp(fogFactor, 0.0, 1.0));
            gl_FragColor = vec4(col, 0.94);
            #include <colorspace_fragment>
          }
        `,
      });
      const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
      oceanMesh.position.y = -0.15;
      oceanMesh.frustumCulled = false;
      scene.add(oceanMesh);
      spawnFishes(10);

      const skyUniforms = {
        uTime: { value: 0 },
        uHorizon: { value: new THREE.Color('#9be2ff') },
        uZenith: { value: new THREE.Color('#1565c0') },
        uSunDir: { value: new THREE.Vector3(18, 32, 14).normalize() },
        uSunColor: { value: new THREE.Color('#fff2bf') },
      };
      const skyMat = new THREE.ShaderMaterial({
        uniforms: skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uHorizon;
          uniform vec3 uZenith;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          varying vec3 vDir;
          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                       mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
          }
          float fbm(vec2 p) {
            float v = 0.0;
            float amp = 0.5;
            for (int i = 0; i < 4; i++) {
              v += amp * noise(p);
              p = p * 2.03 + vec2(11.3, 7.7);
              amp *= 0.5;
            }
            return v;
          }
          void main() {
            vec3 dir = normalize(vDir);
            float h = dir.y;
            vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.4));
            col = mix(col, uHorizon, (1.0 - smoothstep(-0.25, 0.0, h)) * 0.6);
            float sunAmt = max(dot(dir, uSunDir), 0.0);
            col += uSunColor * (pow(sunAmt, 350.0) * 1.1 + pow(sunAmt, 8.0) * 0.16);
            if (dir.y > 0.01) {
              vec2 uv = dir.xz / (dir.y + 0.12) * 1.35 + vec2(uTime * 0.008, uTime * 0.004);
              float cloud = smoothstep(0.55, 0.75, fbm(uv));
              float horizonFade = smoothstep(0.01, 0.12, dir.y);
              col = mix(col, vec3(1.0), cloud * 0.72 * horizonFade);
            }
            float haze = pow(1.0 - clamp(abs(h), 0.0, 1.0), 6.0);
            col = mix(col, uHorizon, haze * 0.65);
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }
        `,
      });
      const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(850, 32, 15), skyMat);
      skyMesh.frustumCulled = false;
      skyMesh.renderOrder = -1;
      scene.add(skyMesh);

      const raycaster = new THREE.Raycaster();
      const mouse = new THREE.Vector2();
      const buildPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const intersectPoint = new THREE.Vector3();

      let hoveredHex = null;

      let dragLastX = null;
      let dragLastY = null;
      let rightDrag = null;
      const panOffset = new THREE.Vector3();
      let camAngle = 0;
      let camDist = 11;
      let camPitch = 0.7;

      function updateHoveredHex(clientX, clientY) {
        mouse.x = (clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(clientY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouse, camera);
        if (raycaster.ray.intersectPlane(buildPlane, intersectPoint)) {
          hoveredHex = worldToHex(intersectPoint.x, intersectPoint.z);
        } else {
          hoveredHex = null;
        }
      }

      function panMap(dx, dy) {
        const right = new THREE.Vector3(Math.cos(camAngle), 0, -Math.sin(camAngle));
        const forward = new THREE.Vector3(-Math.sin(camAngle), 0, -Math.cos(camAngle));
        const factor = 0.004 + camDist * 0.0015;
        panOffset.addScaledVector(right, -dx * factor);
        panOffset.addScaledVector(forward, dy * factor);
        if (panOffset.length() > 140) panOffset.setLength(140);
      }

      window.addEventListener('mousemove', (e) => {
        if (dragLastX !== null) {
          camAngle += (e.clientX - dragLastX) * 0.005;
          const dy = e.clientY - (dragLastY ?? e.clientY);
          camPitch = Math.max(0.12, Math.min(1.35, camPitch - dy * 0.004));
          dragLastX = e.clientX;
          dragLastY = e.clientY;
        }
        if (rightDrag) {
          const dx = e.clientX - rightDrag.lastX;
          const dy = e.clientY - rightDrag.lastY;
          if (Math.hypot(e.clientX - rightDrag.startX, e.clientY - rightDrag.startY) > 4) rightDrag.moved = true;
          panMap(dx, dy);
          rightDrag.lastX = e.clientX;
          rightDrag.lastY = e.clientY;
        }
        updateHoveredHex(e.clientX, e.clientY);
      });

      const quizOverlayEl = document.getElementById('quizOverlay');
      const quizTitleEl = document.getElementById('quizTitle');
      const quizMetaEl = document.getElementById('quizMeta');
      const quizPromptEl = document.getElementById('quizPrompt');
      const quizHintEl = document.getElementById('quizHint');
      const quizInputEl = document.getElementById('quizInput');
      const quizErrorEl = document.getElementById('quizError');
      const gradeSelectEl = document.getElementById('gradeSelect');
      const weekSelectEl = document.getElementById('weekSelect');
      const bankInfoEl = document.getElementById('bankInfo');
      const FALLBACK_WORDS = [
        ['cat', '貓'], ['dog', '狗'], ['bird', '鳥'], ['fish', '魚'], ['apple', '蘋果'], ['water', '水'],
        ['happy', '開心的'], ['tiger', '老虎'], ['panda', '熊貓'], ['rabbit', '兔子'], ['banana', '香蕉'],
        ['orange', '橘子'], ['school', '學校'], ['teacher', '老師'], ['friend', '朋友'], ['sun', '太陽'],
        ['book', '書'], ['egg', '蛋'], ['milk', '牛奶'], ['mountain', '山'], ['river', '河流'], ['rainbow', '彩虹'],
      ].map(([word, zh]) => ({ word, chinese: zh, phonetic: '', gradeName: '備案題庫', week: 1 }));
      let docBank = {};
      let docLoaded = false;
      let pendingAction = null;
      let currentWord = null;
      let lastQuizWord = null;
      let quizQuestionNo = 0;
      let playerHp = (() => {
        try {
          const v = parseInt(localStorage.getItem('hexPlayerHp'), 10);
          if (Number.isFinite(v)) return Math.max(0, Math.min(30, v));
        } catch (e) { /* ignore */ }
        return 30;
      })();
      function savePlayerHp() {
        try { localStorage.setItem('hexPlayerHp', String(playerHp)); } catch (e) { /* ignore */ }
      }
      function updateHpText() {
        const el = document.getElementById('hpText');
        if (el) el.textContent = String(playerHp);
        updateEnergyText();
        if (quizMetaEl && currentWord) {
          quizMetaEl.textContent = `${currentWord.gradeName || ''} · 第${currentWord.week ?? 1}週 · 第${quizQuestionNo}題 · ❤️ ${playerHp} · ⚡${playerEnergy}`;
        }
      }
      updateHpText();

      function docWordsFor(sel) {
        const grades = sel === 'all' ? [3, 4, 5, 6, 7] : [parseInt(sel, 10)];
        let merged = [];
        grades.forEach((g) => { if (docBank[g]) merged.push(...docBank[g]); });
        const seen = new Set();
        return merged.filter((w) => {
          const k = w.word + '|' + w.chinese;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }
      function poolFor() {
        let list = docWordsFor(gradeSelectEl?.value || 'all');
        const wk = weekSelectEl?.value || 'all';
        if (wk !== 'all') list = list.filter((w) => String(w.week) === String(wk));
        if (!list.length) list = docWordsFor(gradeSelectEl?.value || 'all');
        if (!list.length) list = FALLBACK_WORDS;
        return list;
      }
      function renderBankInfo() {
        if (!bankInfoEl) return;
        const counts = [3, 4, 5, 6, 7].map((g) => `${g}年級:${(docBank[g] || []).length}`).join(' · ');
        const total = [3, 4, 5, 6, 7].reduce((s, g) => s + ((docBank[g] || []).length), 0);
        const warn = docLoaded && total === 0 ? ' ⚠️ 題庫載入失敗，目前改用備案題庫。' : '';
        bankInfoEl.textContent = `📚 document 題庫（${counts}）｜目前選取共 ${poolFor().length} 題${warn}`;
      }
      function populateWeekSelect() {
        if (!weekSelectEl) return;
        const prev = weekSelectEl.value;
        const weeks = [...new Set(docWordsFor(gradeSelectEl?.value || 'all').map((w) => w.week).filter((w) => w !== undefined && w !== null && w !== ''))].sort((a, b) => Number(a) - Number(b));
        weekSelectEl.innerHTML = '<option value="all">全部週次</option>' + weeks.map((w) => `<option value="${w}">第${w}週</option>`).join('');
        if (prev !== 'all' && [...weekSelectEl.options].some((o) => o.value === prev)) weekSelectEl.value = prev;
        else if (weeks.length) weekSelectEl.value = String(weeks[0]);
      }
      async function loadDocumentBank() {
        docBank = await loadBankShared();
        docLoaded = true;
        populateWeekSelect();
        renderBankInfo();
      }
      loadDocumentBank();
      gradeSelectEl?.addEventListener('change', () => { populateWeekSelect(); renderBankInfo(); });
      weekSelectEl?.addEventListener('change', () => { renderBankInfo(); });

      function pickRandomWord() {
        let pool = poolFor().filter((w) => w.word !== lastQuizWord);
        if (!pool.length) pool = poolFor();
        if (!pool.length) return FALLBACK_WORDS[0];
        const pick = pool[Math.floor(Math.random() * pool.length)];
        lastQuizWord = pick.word;
        return pick;
      }
      function openQuiz() {
        currentWord = pickRandomWord(); quizQuestionNo++;
        quizTitleEl.textContent = pendingAction?.type === 'remove' ? '🧹 回答正確才能打掉土地' : '🧱 回答正確才能新增土地';
        quizMetaEl.textContent = `${currentWord.gradeName || ''} · 第${currentWord.week ?? 1}週 · 第${quizQuestionNo}題 · ❤️ ${playerHp} · ⚡${playerEnergy}`;
        quizPromptEl.textContent = currentWord.chinese;
        quizHintEl.textContent = currentWord.phonetic ? `/${currentWord.phonetic.replace(/^\/|\/$/g, '')}/` : '';
        quizInputEl.value = '';
        quizErrorEl.textContent = '';
        quizOverlayEl?.classList.add('on');
        setTimeout(() => quizInputEl?.focus(), 50);
      }
      function cancelQuiz() {
        pendingAction = null;
        currentWord = null;
        quizOverlayEl?.classList.remove('on');
      }
      function submitQuiz() {
        if (!pendingAction || !currentWord) return;
        const ans = (quizInputEl?.value || '').trim().toLowerCase();
        if (ans !== currentWord.word.toLowerCase()) {
          playerHp = Math.max(0, playerHp - 2);
          playerEnergy = Math.max(0, playerEnergy - 1);
          savePlayerEnergy();
          savePlayerHp();
          if (playerHp <= 0) {
            playerHp = 30;
            savePlayerHp();
            playerEnergy = Math.max(playerEnergy, 3);
            savePlayerEnergy();
            quizErrorEl.textContent = '💔 血量歸零，已補滿 30，這次不蓋地';
            updateHpText();
            pendingAction = null;
            currentWord = null;
            quizOverlayEl?.classList.remove('on');
            return;
          }
          quizErrorEl.textContent = `❌ 不對喔，血量 -2（剩 ${playerHp}），換下一題`;
          currentWord = pickRandomWord(); quizQuestionNo++;
          quizMetaEl.textContent = `${currentWord.gradeName || ''} · 第${currentWord.week ?? 1}週 · 第${quizQuestionNo}題 · ❤️ ${playerHp} · ⚡${playerEnergy}`;
          quizPromptEl.textContent = currentWord.chinese;
          quizPromptEl.classList.remove('quiz-pop');
          void quizPromptEl.offsetWidth;
          quizPromptEl.classList.add('quiz-pop');
          quizHintEl.textContent = currentWord.phonetic ? `/${currentWord.phonetic.replace(/^\/|\/$/g, '')}/` : '';
          quizInputEl.value = '';
          updateHpText();
          quizInputEl?.focus();
          return;
        }
        playerHp = Math.min(30, playerHp + 1);
        savePlayerHp();
        playerEnergy = Math.min(99, playerEnergy + 1);
        savePlayerEnergy();
        if (missionIndex === 1) {
          missionCorrectCount++;
          if (missionCorrectCount >= 3) {
            playerEnergy = Math.min(99, playerEnergy + 5);
            savePlayerEnergy();
            updateHpText();
            advanceMission();
          } else {
            updateMissionText();
          }
        }
        const action = pendingAction;
        cancelQuiz();
        updateHpText();
        if (action.type === 'add') {
          if (playerEnergy >= 1) {
            playerEnergy--;
            savePlayerEnergy();
            updateHpText();
            addHexTile(action.q, action.r, selectedColor);
          }
        } else if (action.type === 'remove') {
          if (playerEnergy >= 1) {
            playerEnergy--;
            savePlayerEnergy();
            updateHpText();
            removeHexTile(action.q, action.r);
          }
        }
      }
      function withinBuildRange(q, r) {
        const pp = playerBody.translation();
        const ph = worldToHex(pp.x, pp.z);
        const dq = q - ph.q;
        const dr = r - ph.r;
        const dist = (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
        return dist <= 1;
      }
      function requestTileAction(type, q, r) {
        const tw = hexToWorld(q, r);
        const pp = playerBody.translation();
        if (Math.hypot(tw.x - pp.x, tw.z - pp.z) > CLICK_RANGE) return;
        if (!withinBuildRange(q, r)) return;
        if (type === 'add') {
          if (tileMap.has(`${q},${r}`)) return;
          const connected = HEX_DIRS.some(([dq, dr]) => tileMap.has(`${q + dq},${r + dr}`));
          if (!connected) return;
        } else {
          if (!tileMap.has(`${q},${r}`)) return;
          if (type === 'remove' && props.has(`${q},${r}`)) { removeProp(q, r); return; }
          if (tileMap.size <= 1) return;
        }
        pendingAction = { type, q, r };
        openQuiz();
      }
      document.getElementById('quizSubmit')?.addEventListener('click', submitQuiz);
      document.getElementById('quizCancel')?.addEventListener('click', cancelQuiz);
      document.getElementById('quizClose')?.addEventListener('click', cancelQuiz);
      quizInputEl?.addEventListener('keydown', (e) => {
        if (e.code === 'Enter') submitQuiz();
        e.stopPropagation();
      });
      function speakCurrentWord() {
        if (currentWord) speakEnglish(currentWord.word, { rate: 0.9, interrupt: true });
      }
      document.getElementById('quizSpeakBtn')?.addEventListener('click', speakCurrentWord);
      quizHintEl?.addEventListener('click', speakCurrentWord);
      if ('speechSynthesis' in window) {
        try { speechSynthesis.addEventListener('voiceschanged', () => {}); } catch (e) { /* ignore */ }
      }
      quizOverlayEl?.addEventListener('click', (e) => {
        if (e.target === quizOverlayEl) cancelQuiz();
      });

      window.addEventListener('contextmenu', (e) => e.preventDefault());

      function handleRightClick(hex) {
        if (!hex) return;
        if (buildMode === 'prop') {
          if (!withinBuildRange(hex.q, hex.r)) return;
          removeProp(hex.q, hex.r);
          return;
        }
        requestTileAction('remove', hex.q, hex.r);
      }

      window.addEventListener('mousedown', (e) => {
        if (e.target !== renderer.domElement) return;
        updateHoveredHex(e.clientX, e.clientY);
        if (e.button === 2) {
          rightDrag = { startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false };
          return;
        }
        if (e.button === 0) { dragLastX = e.clientX; dragLastY = e.clientY; }
        if (!hoveredHex) return;
        if (buildMode === 'prop') {
          if (!withinBuildRange(hoveredHex.q, hoveredHex.r)) return;
          if (e.button === 0) placeProp(hoveredHex.q, hoveredHex.r, selectedPropKey);
          return;
        }
        if (e.button === 0) {
          if (buildMode === 'remove') requestTileAction('remove', hoveredHex.q, hoveredHex.r);
          else requestTileAction('add', hoveredHex.q, hoveredHex.r);
        }
      });
      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) { dragLastX = null; dragLastY = null; }
        if (e.button === 2 && rightDrag) {
          const wasMoved = rightDrag.moved;
          rightDrag = null;
          if (!wasMoved) handleRightClick(hoveredHex);
        }
      });
      window.addEventListener('blur', () => {
        dragLastX = null;
        dragLastY = null;
        rightDrag = null;
      });

      const playerRadius = 0.28;
      const playerHalfH = 0.38;

      function makeNameSprite(text) {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        const draw = (t) => {
          ctx.clearRect(0, 0, 256, 64);
          ctx.fillStyle = 'rgba(15,23,42,0.82)';
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') ctx.roundRect(18, 10, 220, 44, 22);
          else ctx.rect(18, 10, 220, 44);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,.75)';
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = '900 30px "Segoe UI","Microsoft JhengHei",sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(t || '', 128, 34);
        };
        draw(text);
        const tex = new THREE.CanvasTexture(canvas);
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
        sprite.scale.set(1.7, 0.425, 1);
        sprite.userData.setText = (t) => { draw(t); tex.needsUpdate = true; };
        return sprite;
      }

      function buildBlockPerson(colors = {}) {
        const torso = colors.torso ?? 0x1e88e5;
        const backpack = colors.backpack ?? 0xff7043;
        const group = new THREE.Group();
        const model = new THREE.Group();
        group.add(model);

        function block(color, w, h, d, x, y, z, parent = model) {
          const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            new THREE.MeshStandardMaterial({ color, roughness: 0.55 })
          );
          mesh.position.set(x, y, z);
          parent.add(mesh);
          return mesh;
        }
        function makeLimb(px, py) {
          const pivot = new THREE.Group();
          pivot.position.set(px, py, 0);
          model.add(pivot);
          return pivot;
        }

        const legR = makeLimb(-0.13, -0.24);
        const legL = makeLimb(0.13, -0.24);
        block(0x37474f, 0.17, 0.42, 0.19, 0, -0.21, 0, legR);
        block(0x37474f, 0.17, 0.42, 0.19, 0, -0.21, 0, legL);
        block(0xd84315, 0.18, 0.09, 0.28, 0, -0.375, 0.04, legR);
        block(0xd84315, 0.18, 0.09, 0.28, 0, -0.375, 0.04, legL);

        block(0x263238, 0.44, 0.18, 0.25, 0, -0.19, 0);
        block(torso, 0.46, 0.48, 0.26, 0, 0.12, 0);
        block(backpack, 0.34, 0.40, 0.14, 0, 0.14, -0.21);

        const armR = makeLimb(-0.31, 0.30);
        const armL = makeLimb(0.31, 0.30);
        block(torso, 0.14, 0.40, 0.16, 0, -0.18, 0, armR);
        block(torso, 0.14, 0.40, 0.16, 0, -0.18, 0, armL);
        block(0xf2c078, 0.13, 0.13, 0.15, 0, -0.43, 0, armR);
        block(0xf2c078, 0.13, 0.13, 0.15, 0, -0.43, 0, armL);

        const headGroup = new THREE.Group();
        headGroup.position.set(0, 0.36, 0);
        model.add(headGroup);
        block(0xf2c078, 0.38, 0.36, 0.38, 0, 0.17, 0, headGroup);
        block(0x4e342e, 0.42, 0.12, 0.42, 0, 0.36, 0, headGroup);
        block(0x212121, 0.05, 0.07, 0.02, -0.09, 0.20, 0.20, headGroup);
        block(0x212121, 0.05, 0.07, 0.02, 0.09, 0.20, 0.20, headGroup);
        block(0xe0a45c, 0.09, 0.11, 0.08, 0, 0.12, 0.21, headGroup);
        block(0x212121, 0.12, 0.03, 0.02, 0, 0.03, 0.20, headGroup);

        return { group, model, legL, legR, armL, armR, headGroup };
      }

      // ── 自然造景道具 ──
      function createMushroomCluster() {
        const group = new THREE.Group();
        const stemMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.75, flatShading: true });
        const spotMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });

        const specs = [
          { x: 0, z: 0, h: 0.95, r: 0.55, color: 0xef4444, glow: 0xf43f5e, tiltZ: 0.06 },
          { x: -0.45, z: 0.25, h: 0.62, r: 0.36, color: 0x8b5cf6, glow: 0xa78bfa, tiltZ: 0.18 },
          { x: 0.42, z: 0.2, h: 0.5, r: 0.3, color: 0x06b6d4, glow: 0x22d3ee, tiltZ: -0.16 }
        ];

        specs.forEach((s) => {
          const mush = new THREE.Group();
          mush.position.set(s.x, 0, s.z);
          mush.rotation.z = s.tiltZ;

          const stem = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.24, s.r * 0.34, s.h, 9), stemMat);
          stem.position.y = s.h / 2;
          stem.castShadow = true;
          mush.add(stem);

          const capMat = new THREE.MeshStandardMaterial({
            color: s.color,
            emissive: s.glow,
            emissiveIntensity: 0.35,
            roughness: 0.55,
            flatShading: true
          });

          const cap = new THREE.Mesh(
            new THREE.SphereGeometry(s.r, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
            capMat
          );
          cap.position.y = s.h * 0.85;
          cap.castShadow = true;
          mush.add(cap);

          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            const spot = new THREE.Mesh(new THREE.SphereGeometry(s.r * 0.13, 6, 6), spotMat);
            spot.position.set(
              Math.cos(a) * s.r * 0.68,
              s.h * 0.85 + s.r * 0.48,
              Math.sin(a) * s.r * 0.68
            );
            mush.add(spot);
          }

          group.add(mush);
        });

        return group;
      }

      function createSakuraTree() {
        const group = new THREE.Group();
        const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a2c18, roughness: 0.9, flatShading: true });
        const blossomMat1 = new THREE.MeshStandardMaterial({ color: 0xf9a8d4, roughness: 0.7, flatShading: true });
        const blossomMat2 = new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.7, flatShading: true });

        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 1.35, 8), barkMat);
        trunk.position.y = 0.675;
        trunk.castShadow = true;
        group.add(trunk);

        const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.75, 6), barkMat);
        branch.position.set(0.24, 1.25, 0.08);
        branch.rotation.z = -0.55;
        branch.castShadow = true;
        group.add(branch);

        const canopyGroup = new THREE.Group();
        canopyGroup.position.y = 1.65;

        const puffs = [
          { x: 0, y: 0.35, z: 0, r: 0.78, mat: blossomMat1 },
          { x: -0.52, y: 0.05, z: 0.25, r: 0.56, mat: blossomMat2 },
          { x: 0.55, y: 0.1, z: -0.2, r: 0.6, mat: blossomMat1 },
          { x: 0.1, y: 0.0, z: 0.52, r: 0.52, mat: blossomMat2 },
          { x: -0.15, y: 0.08, z: -0.5, r: 0.54, mat: blossomMat1 }
        ];

        puffs.forEach((p) => {
          const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(p.r, 1), p.mat);
          puff.position.set(p.x, p.y, p.z);
          puff.castShadow = true;
          puff.receiveShadow = true;
          canopyGroup.add(puff);
        });

        group.add(canopyGroup);
        group.userData.sway = canopyGroup;

        return group;
      }

      function createMossyFallenLog() {
        const group = new THREE.Group();
        const barkMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9, flatShading: true });
        const innerWoodMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 });
        const mossMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.85, flatShading: true });
        const flowerMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 });

        const outerLog = new THREE.Mesh(
          new THREE.CylinderGeometry(0.34, 0.38, 1.85, 10, 1, true),
          barkMat
        );
        outerLog.rotation.z = Math.PI / 2;
        outerLog.position.y = 0.32;
        outerLog.castShadow = true;
        group.add(outerLog);

        const innerLog = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.27, 1.86, 10, 1, true),
          innerWoodMat
        );
        innerLog.rotation.z = Math.PI / 2;
        innerLog.position.y = 0.32;
        group.add(innerLog);

        const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.42, 7), barkMat);
        stub.position.set(-0.35, 0.62, 0.12);
        stub.rotation.set(0.3, 0, 0.45);
        stub.castShadow = true;
        group.add(stub);

        [-0.4, 0.15, 0.55].forEach((mx, idx) => {
          const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 - idx * 0.02, 0), mossMat);
          moss.scale.set(1.3, 0.55, 1.1);
          moss.position.set(mx, 0.62, (idx % 2 === 0 ? 0.08 : -0.08));
          moss.castShadow = true;
          group.add(moss);

          const flower = new THREE.Mesh(new THREE.DodecahedronGeometry(0.07, 0), flowerMat);
          flower.position.set(mx + 0.05, 0.74, 0.05);
          group.add(flower);
        });

        return group;
      }

      function createLotusPondPatch() {
        const group = new THREE.Group();
        const waterMat = new THREE.MeshStandardMaterial({
          color: 0x0ea5e9,
          roughness: 0.15,
          metalness: 0.25,
          transparent: true,
          opacity: 0.88
        });
        const rimMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.9, flatShading: true });
        const padMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.65 });
        const petalMat = new THREE.MeshStandardMaterial({ color: 0xfda4af, roughness: 0.45, flatShading: true });

        const water = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.08, 24), waterMat);
        water.position.y = 0.04;
        water.receiveShadow = true;
        group.add(water);

        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14 + (i % 3) * 0.03, 0), rimMat);
          pebble.scale.set(1.2, 0.65, 1);
          pebble.position.set(Math.cos(a) * 0.92, 0.08, Math.sin(a) * 0.92);
          pebble.rotation.y = a;
          pebble.castShadow = true;
          group.add(pebble);
        }

        const padCoords = [
          { x: -0.25, z: 0.15, r: 0.28, hasFlower: true },
          { x: 0.3, z: -0.2, r: 0.24, hasFlower: true },
          { x: 0.18, z: 0.34, r: 0.2, hasFlower: false }
        ];

        padCoords.forEach((p) => {
          const pad = new THREE.Mesh(
            new THREE.CylinderGeometry(p.r, p.r, 0.02, 16, 1, false, 0.3, Math.PI * 1.82),
            padMat
          );
          pad.position.set(p.x, 0.09, p.z);
          group.add(pad);

          if (p.hasFlower) {
            const flower = new THREE.Group();
            flower.position.set(p.x, 0.13, p.z);
            for (let k = 0; k < 6; k++) {
              const petal = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 4), petalMat);
              const pa = (k / 6) * Math.PI * 2;
              petal.position.set(Math.cos(pa) * 0.06, 0.04, Math.sin(pa) * 0.06);
              petal.rotation.z = -Math.cos(pa) * 0.55;
              petal.rotation.x = Math.sin(pa) * 0.55;
              flower.add(petal);
            }
            group.add(flower);
          }
        });

        return group;
      }

      function createMossyStoneArch() {
        const group = new THREE.Group();
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.88, flatShading: true });
        const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.9, flatShading: true });
        const mossMat = new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.85, flatShading: true });

        [-0.78, 0.78].forEach((px) => {
          for (let tier = 0; tier < 3; tier++) {
            const block = new THREE.Mesh(
              new THREE.BoxGeometry(0.46 - tier * 0.02, 0.52, 0.48 - tier * 0.02),
              tier % 2 === 0 ? stoneMat : darkStoneMat
            );
            block.position.set(px, 0.26 + tier * 0.52, 0);
            block.rotation.y = (tier % 2 === 0 ? 0.04 : -0.04);
            block.castShadow = true;
            block.receiveShadow = true;
            group.add(block);
          }
        });

        const archBlocks = 7;
        for (let i = 0; i < archBlocks; i++) {
          const angle = Math.PI * (0.12 + (i / (archBlocks - 1)) * 0.76);
          const radius = 0.85;
          const archStone = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.5), stoneMat);
          archStone.position.set(Math.cos(angle) * radius, 1.52 + Math.sin(angle) * 0.75, 0);
          archStone.rotation.z = angle - Math.PI / 2;
          archStone.castShadow = true;
          group.add(archStone);
        }

        const topMoss = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), mossMat);
        topMoss.scale.set(1.8, 0.45, 1.2);
        topMoss.position.set(-0.15, 2.45, 0.05);
        group.add(topMoss);

        return group;
      }

      function createStoneFountain() {
        const group = new THREE.Group();
        const stoneMat = new THREE.MeshStandardMaterial({ color: 0xa8a29e, roughness: 0.78, flatShading: true });
        const waterMat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          roughness: 0.15,
          metalness: 0.2,
          transparent: true,
          opacity: 0.85
        });

        const basinWall = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.18, 0.42, 12), stoneMat);
        basinWall.position.y = 0.21;
        basinWall.castShadow = true;
        basinWall.receiveShadow = true;
        group.add(basinWall);

        const lowerWater = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.96, 0.36, 12), waterMat);
        lowerWater.position.y = 0.2;
        group.add(lowerWater);

        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 0.95, 10), stoneMat);
        pillar.position.y = 0.65;
        pillar.castShadow = true;
        group.add(pillar);

        const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.32, 0.24, 12), stoneMat);
        upperBowl.position.y = 1.12;
        upperBowl.castShadow = true;
        group.add(upperBowl);

        const upperWater = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.22, 12), waterMat);
        upperWater.position.y = 1.14;
        group.add(upperWater);

        const spout = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.45, 8), waterMat);
        spout.position.y = 1.42;
        group.add(spout);

        const rippleRing = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.33, 20), waterMat);
        rippleRing.rotation.x = -Math.PI / 2;
        rippleRing.position.y = 0.4;
        group.add(rippleRing);

        group.userData.fountain = { spout, rippleRing };

        return group;
      }

      function createRockCluster() {
        const group = new THREE.Group();
        const rockMat1 = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9, flatShading: true });
        const rockMat2 = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.92, flatShading: true });
        const shrubMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.8, flatShading: true });

        const rocks = [
          { x: -0.15, y: 0.48, z: 0, r: 0.68, sx: 1.15, sy: 0.95, sz: 0.95, mat: rockMat1 },
          { x: 0.55, y: 0.28, z: 0.25, r: 0.44, sx: 1.1, sy: 0.85, sz: 1.0, mat: rockMat2 },
          { x: -0.58, y: 0.22, z: 0.38, r: 0.34, sx: 1.2, sy: 0.8, sz: 0.9, mat: rockMat2 },
          { x: 0.15, y: 0.24, z: -0.52, r: 0.38, sx: 1.0, sy: 0.9, sz: 1.1, mat: rockMat1 }
        ];

        rocks.forEach((rk, i) => {
          const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(rk.r, 0), rk.mat);
          mesh.position.set(rk.x, rk.y, rk.z);
          mesh.scale.set(rk.sx, rk.sy, rk.sz);
          mesh.rotation.set(i * 0.4, i * 0.9, i * 0.2);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
        });

        const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 1), shrubMat);
        bush.position.set(0.32, 0.42, 0.48);
        bush.castShadow = true;
        group.add(bush);

        return group;
      }

      function createWoodenBridge() {
        const group = new THREE.Group();
        const plankMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.82, flatShading: true });
        const railMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85, flatShading: true });

        const plankCount = 11;
        const span = 2.1;
        for (let i = 0; i < plankCount; i++) {
          const t = i / (plankCount - 1);
          const x = (t - 0.5) * span;
          const y = 0.12 + Math.sin(t * Math.PI) * 0.34;
          const slope = Math.cos(t * Math.PI) * 0.45;

          const plank = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.95), plankMat);
          plank.position.set(x, y, 0);
          plank.rotation.z = slope;
          plank.castShadow = true;
          plank.receiveShadow = true;
          group.add(plank);
        }

        [-0.44, 0.44].forEach((rz) => {
          const postPositions = [-0.95, 0, 0.95];
          postPositions.forEach((px, idx) => {
            const py = idx === 1 ? 0.45 : 0.14;
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.58, 0.08), railMat);
            post.position.set(px, py + 0.26, rz);
            post.castShadow = true;
            group.add(post);
          });

          [-0.48, 0.48].forEach((hx, sideIdx) => {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.06, 0.06), railMat);
            rail.position.set(hx, 0.82, rz);
            rail.rotation.z = sideIdx === 0 ? 0.31 : -0.31;
            rail.castShadow = true;
            group.add(rail);
          });
        });

        return group;
      }

      // ── 校園建築造型 ──
      function toonMat(color, opts = {}) {
        return new THREE.MeshStandardMaterial({
          color,
          roughness: opts.roughness ?? 0.78,
          metalness: opts.metalness ?? 0.05,
          flatShading: true,
          ...opts
        });
      }

      function makeWindow(w, h, frameColor = 0xffffff) {
        const g = new THREE.Group();
        const frame = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), toonMat(frameColor));
        g.add(frame);

        const glassMat = new THREE.MeshStandardMaterial({
          color: 0xe0f2fe,
          emissive: 0xfde047,
          emissiveIntensity: 0.15,
          roughness: 0.2
        });

        const glass = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, h * 0.82, 0.14), glassMat);
        g.add(glass);

        const barV = new THREE.Mesh(new THREE.BoxGeometry(0.05, h * 0.85, 0.16), toonMat(frameColor));
        const barH = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, 0.05, 0.16), toonMat(frameColor));
        g.add(barV, barH);
        return g;
      }

      function buildClassicSchool() {
        const group = new THREE.Group();
        const animated = [];
        const brickMat = toonMat(0xb91c1c);
        const trimMat = toonMat(0xfef3c7);
        const roofMat = toonMat(0x1e3a8a);

        const plinth = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.3, 3.4), toonMat(0x94a3b8));
        plinth.position.y = 0.15;
        plinth.receiveShadow = true;
        group.add(plinth);

        const mainWing = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.8, 3.0), brickMat);
        mainWing.position.y = 1.7;
        mainWing.castShadow = true;
        mainWing.receiveShadow = true;
        group.add(mainWing);

        [1.7, 3.1].forEach((ly) => {
          const band = new THREE.Mesh(new THREE.BoxGeometry(6.36, 0.14, 3.16), trimMat);
          band.position.y = ly;
          group.add(band);
        });

        const roof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 1.35, 4), roofMat);
        roof.position.y = 3.78;
        roof.rotation.y = Math.PI / 4;
        roof.scale.set(1.05, 1, 0.56);
        roof.castShadow = true;
        group.add(roof);

        const tower = new THREE.Mesh(new THREE.BoxGeometry(1.7, 4.4, 3.3), trimMat);
        tower.position.y = 2.5;
        tower.castShadow = true;
        group.add(tower);

        const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(1.4, 1.45, 4), roofMat);
        towerRoof.position.y = 5.4;
        towerRoof.rotation.y = Math.PI / 4;
        towerRoof.castShadow = true;
        group.add(towerRoof);

        const clockRim = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.12, 20), toonMat(0xf59e0b, { metalness: 0.6 }));
        clockRim.rotation.x = Math.PI / 2;
        clockRim.position.set(0, 3.85, 1.66);
        group.add(clockRim);

        const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.14, 20), toonMat(0xffffff));
        clockFace.rotation.x = Math.PI / 2;
        clockFace.position.set(0, 3.85, 1.67);
        group.add(clockFace);

        const handPivot = new THREE.Group();
        handPivot.position.set(0, 3.85, 1.76);
        const minuteHand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.04), toonMat(0x1e293b));
        minuteHand.position.y = 0.14;
        handPivot.add(minuteHand);
        group.add(handPivot);
        animated.push({ type: 'clock', mesh: handPivot });

        const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.35, 0.15), toonMat(0x78350f));
        door.position.set(0, 0.98, 1.66);
        group.add(door);

        [-2.1, -1.25, 1.25, 2.1].forEach((wx) => {
          [1.05, 2.4].forEach((wy) => {
            const win = makeWindow(0.62, 0.78);
            win.position.set(wx, wy, 1.51);
            group.add(win);
          });
        });

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 3.2, 8), toonMat(0xe2e8f0, { metalness: 0.7 }));
        pole.position.set(2.8, 1.6, 2.8);
        pole.castShadow = true;
        group.add(pole);

        const flag = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.45, 0.04), toonMat(0xef4444));
        flag.position.set(3.18, 2.9, 2.8);
        group.add(flag);
        animated.push({ type: 'flag', mesh: flag });

        group.userData.animated = animated;
        return group;
      }

      function buildJapaneseSchool() {
        const group = new THREE.Group();
        const woodWallMat = toonMat(0xb45309);
        const plasterMat = toonMat(0xfefce8);
        const darkTileMat = toonMat(0x334155);
        const deckMat = toonMat(0xd97706);

        const deck = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.35, 3.8), deckMat);
        deck.position.y = 0.175;
        deck.castShadow = true;
        deck.receiveShadow = true;
        group.add(deck);

        const upperWall = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.1, 2.8), plasterMat);
        upperWall.position.set(0, 1.4, -0.2);
        upperWall.castShadow = true;
        group.add(upperWall);

        const lowerWood = new THREE.Mesh(new THREE.BoxGeometry(6.26, 0.9, 2.86), woodWallMat);
        lowerWood.position.set(0, 0.8, -0.2);
        group.add(lowerWood);

        [-3.1, -1.55, 0, 1.55, 3.1].forEach((px) => {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.15, 0.14), woodWallMat);
          post.position.set(px, 1.42, 1.65);
          post.castShadow = true;
          group.add(post);
        });

        const roof = new THREE.Mesh(new THREE.ConeGeometry(5.1, 1.45, 4), darkTileMat);
        roof.position.set(0, 3.15, 0.15);
        roof.rotation.y = Math.PI / 4;
        roof.scale.set(1.04, 1, 0.65);
        roof.castShadow = true;
        group.add(roof);

        const ridge = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.18, 0.24), toonMat(0x1e293b));
        ridge.position.set(0, 3.88, 0.15);
        group.add(ridge);

        [-2.2, -0.8, 0.8, 2.2].forEach((wx) => {
          const win = makeWindow(0.95, 1.15, 0x78350f);
          win.position.set(wx, 1.45, 1.21);
          group.add(win);
        });

        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 1.5, 7), toonMat(0x5c3a21));
        trunk.position.set(-3.9, 0.75, 1.6);
        trunk.castShadow = true;
        group.add(trunk);

        const sakuraMat = toonMat(0xf9a8d4);
        [[0, 0.5, 0, 0.85], [-0.5, 0.2, 0.2, 0.6], [0.5, 0.25, -0.2, 0.65]].forEach(([dx, dy, dz, r]) => {
          const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), sakuraMat);
          puff.position.set(-3.9 + dx, 1.6 + dy, 1.6 + dz);
          puff.castShadow = true;
          group.add(puff);
        });

        return group;
      }

      function buildBookLibraryHouse() {
        const group = new THREE.Group();
        const coverBlue = toonMat(0x1d4ed8);
        const coverGreen = toonMat(0x15803d);
        const coverRed = toonMat(0xb91c1c);
        const pageMat = toonMat(0xfef9c3);

        function makeGiantBook(w, h, d, coverMat) {
          const b = new THREE.Group();
          const pages = new THREE.Mesh(new THREE.BoxGeometry(w - 0.15, h - 0.16, d - 0.18), pageMat);
          pages.position.x = 0.05;
          pages.castShadow = true;
          pages.receiveShadow = true;
          b.add(pages);

          const topC = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), coverMat);
          topC.position.y = h / 2 - 0.04;
          const botC = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), coverMat);
          botC.position.y = -h / 2 + 0.04;
          const spine = new THREE.Mesh(new THREE.BoxGeometry(0.14, h, d), coverMat);
          spine.position.x = -w / 2 + 0.05;
          b.add(topC, botC, spine);
          return b;
        }

        const book1 = makeGiantBook(4.4, 1.35, 3.2, coverBlue);
        book1.position.y = 0.675;
        group.add(book1);

        const book2 = makeGiantBook(3.9, 1.25, 2.9, coverGreen);
        book2.position.set(-0.1, 1.975, -0.05);
        book2.rotation.y = 0.12;
        group.add(book2);

        const roofGroup = new THREE.Group();
        roofGroup.position.set(-0.1, 3.1, -0.05);
        roofGroup.rotation.y = 0.12;

        const leftSlope = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.16, 3.3), coverRed);
        leftSlope.position.set(-0.98, 0.25, 0);
        leftSlope.rotation.z = 0.45;
        leftSlope.castShadow = true;

        const rightSlope = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.16, 3.3), coverRed);
        rightSlope.position.set(0.98, 0.25, 0);
        rightSlope.rotation.z = -0.45;
        rightSlope.castShadow = true;

        roofGroup.add(leftSlope, rightSlope);
        group.add(roofGroup);

        const pencilBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.5, 6), toonMat(0xfacc15));
        pencilBody.position.set(1.2, 3.5, -0.6);
        pencilBody.castShadow = true;
        group.add(pencilBody);

        const pencilTip = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 6), toonMat(0xfde68a));
        pencilTip.position.set(1.2, 4.52, -0.6);
        group.add(pencilTip);

        const archDoor = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.15, 0.2), toonMat(0x78350f));
        archDoor.position.set(0, 0.58, 1.56);
        group.add(archDoor);

        [-1.35, 1.35].forEach((wx) => {
          const w1 = makeWindow(0.65, 0.65, 0xf59e0b);
          w1.position.set(wx, 0.72, 1.56);
          group.add(w1);
        });

        const w2 = makeWindow(0.85, 0.65, 0xf59e0b);
        w2.position.set(-0.1, 2.0, 1.42);
        w2.rotation.y = 0.12;
        group.add(w2);

        return group;
      }

      function buildTreehouseClassroom() {
        const group = new THREE.Group();
        const barkMat = toonMat(0x5c3a21);
        const cabinWood = toonMat(0xd97706);
        const roofLeaves = toonMat(0x15803d);
        const brightLeaves = toonMat(0x22c55e);

        const mainTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.35, 5.2, 10), barkMat);
        mainTrunk.position.set(-0.6, 2.6, -0.3);
        mainTrunk.castShadow = true;
        mainTrunk.receiveShadow = true;
        group.add(mainTrunk);

        const platform = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.5, 0.24, 12), toonMat(0x92400e));
        platform.position.set(0.2, 2.25, 0.2);
        platform.castShadow = true;
        platform.receiveShadow = true;
        group.add(platform);

        const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.75, 2.4), cabinWood);
        cabin.position.set(0.45, 3.2, 0.25);
        cabin.castShadow = true;
        group.add(cabin);

        const cabinRoof = new THREE.Mesh(new THREE.ConeGeometry(2.25, 1.15, 4), toonMat(0x991b1b));
        cabinRoof.position.set(0.45, 4.62, 0.25);
        cabinRoof.rotation.y = Math.PI / 4;
        cabinRoof.castShadow = true;
        group.add(cabinRoof);

        const cabinDoor = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.1, 0.14), toonMat(0x451a03));
        cabinDoor.position.set(0.0, 2.92, 1.46);
        group.add(cabinDoor);

        const cabinWin = makeWindow(0.65, 0.65, 0xfef3c7);
        cabinWin.position.set(1.0, 3.25, 1.46);
        group.add(cabinWin);

        const ladder = new THREE.Group();
        ladder.position.set(-0.6, 1.12, 2.35);
        ladder.rotation.x = -0.45;
        [-0.28, 0.28].forEach((rx) => {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.6, 0.08), toonMat(0x78350f));
          rail.position.x = rx;
          rail.castShadow = true;
          ladder.add(rail);
        });
        for (let s = -1.0; s <= 1.0; s += 0.35) {
          const step = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.06, 0.08), toonMat(0xb45309));
          step.position.y = s;
          ladder.add(step);
        }
        group.add(ladder);

        const crownData = [
          [-0.8, 5.6, -0.4, 1.65, roofLeaves],
          [0.9, 5.4, -0.6, 1.35, brightLeaves],
          [-1.8, 4.8, 0.5, 1.25, brightLeaves],
          [1.6, 4.9, 0.8, 1.15, roofLeaves],
          [-0.2, 6.3, 0.3, 1.3, brightLeaves]
        ];
        crownData.forEach(([cx, cy, cz, cr, mat]) => {
          const leafPuff = new THREE.Mesh(new THREE.DodecahedronGeometry(cr, 1), mat);
          leafPuff.position.set(cx, cy, cz);
          leafPuff.castShadow = true;
          group.add(leafPuff);
        });

        return group;
      }

      function createSunflowerPatch() {
        const group = new THREE.Group();
        const dynamic = [];
        const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.14, 12), toonMat(0x451a03));
        soil.position.y = 0.07;
        soil.receiveShadow = true;
        group.add(soil);

        const stemMat = toonMat(0x15803d);
        const petalMat = toonMat(0xfacc15, { roughness: 0.5 });
        const centerMat = toonMat(0x451a03, { roughness: 0.9 });

        const specs = [
          { x: 0, z: -0.1, h: 1.45, scale: 1.0, phase: 0 },
          { x: -0.38, z: 0.22, h: 1.1, scale: 0.8, phase: 1.2 },
          { x: 0.36, z: 0.18, h: 1.22, scale: 0.88, phase: 2.4 }
        ];

        specs.forEach((s) => {
          const flowerPivot = new THREE.Group();
          flowerPivot.position.set(s.x, 0.12, s.z);

          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, s.h, 7), stemMat);
          stem.position.y = s.h / 2;
          stem.castShadow = true;
          flowerPivot.add(stem);

          [-1, 1].forEach((dir, idx) => {
            const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.32, 4), stemMat);
            leaf.position.set(dir * 0.14, s.h * (0.4 + idx * 0.2), 0);
            leaf.rotation.z = -dir * 1.1;
            leaf.scale.set(1, 1, 0.25);
            flowerPivot.add(leaf);
          });

          const head = new THREE.Group();
          head.position.set(0, s.h, 0.05);
          head.scale.setScalar(s.scale);

          const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 12), centerMat);
          disc.rotation.x = Math.PI / 2;
          head.add(disc);

          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            const petal = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.24, 4), petalMat);
            petal.position.set(Math.cos(a) * 0.28, Math.sin(a) * 0.28, -0.01);
            petal.rotation.z = a - Math.PI / 2;
            petal.scale.set(1, 1, 0.25);
            head.add(petal);
          }

          flowerPivot.add(head);
          group.add(flowerPivot);
          dynamic.push({ type: 'sway', mesh: flowerPivot, phase: s.phase });
        });

        group.userData.dynamic = dynamic;
        return group;
      }

      function createBambooGrove() {
        const group = new THREE.Group();
        const dynamic = [];
        const bambooMat = toonMat(0x22c55e);
        const nodeMat = toonMat(0x15803d);
        const leafMat = toonMat(0x4ade80);

        const stalks = [
          { x: -0.25, z: -0.15, h: 2.1, r: 0.085, tilt: 0.05 },
          { x: 0.25, z: -0.2, h: 2.4, r: 0.095, tilt: -0.06 },
          { x: -0.05, z: 0.25, h: 1.75, r: 0.075, tilt: 0.08 },
          { x: 0.35, z: 0.22, h: 1.5, r: 0.065, tilt: -0.09 }
        ];

        stalks.forEach((st, idx) => {
          const stalkGroup = new THREE.Group();
          stalkGroup.position.set(st.x, 0, st.z);
          stalkGroup.rotation.z = st.tilt;

          const segments = 5;
          const segH = st.h / segments;
          for (let i = 0; i < segments; i++) {
            const seg = new THREE.Mesh(new THREE.CylinderGeometry(st.r, st.r, segH - 0.02, 8), bambooMat);
            seg.position.y = i * segH + segH / 2;
            seg.castShadow = true;
            stalkGroup.add(seg);

            const ring = new THREE.Mesh(new THREE.TorusGeometry(st.r * 1.05, 0.015, 6, 10), nodeMat);
            ring.rotation.x = Math.PI / 2;
            ring.position.y = (i + 1) * segH;
            stalkGroup.add(ring);

            if (i >= 2) {
              const branch = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.42, 4), leafMat);
              const dir = (i + idx) % 2 === 0 ? 1 : -1;
              branch.position.set(dir * 0.2, (i + 0.8) * segH, 0.05);
              branch.rotation.z = -dir * 1.05;
              branch.scale.set(1, 1, 0.2);
              stalkGroup.add(branch);
            }
          }

          group.add(stalkGroup);
          dynamic.push({ type: 'sway', mesh: stalkGroup, phase: idx * 0.9 });
        });

        group.userData.dynamic = dynamic;
        return group;
      }

      function createSnowyPineTree() {
        const group = new THREE.Group();
        const trunkMat = toonMat(0x5c3a21);
        const pineMat = toonMat(0x065f46);
        const snowMat = toonMat(0xf8fafc, { roughness: 0.4 });

        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.9, 8), trunkMat);
        trunk.position.y = 0.45;
        trunk.castShadow = true;
        group.add(trunk);

        for (let layer = 0; layer < 4; layer++) {
          const r = 0.95 - layer * 0.18;
          const h = 0.85 - layer * 0.08;
          const y = 1.05 + layer * 0.48;

          const tier = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), pineMat);
          tier.position.y = y;
          tier.castShadow = true;
          group.add(tier);

          const snowCap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.72, h * 0.48, 8), snowMat);
          snowCap.position.y = y + h * 0.27;
          group.add(snowCap);
        }

        return group;
      }

      function createVenusFlytrap() {
        const group = new THREE.Group();
        const dynamic = [];
        const potMat = toonMat(0xb45309);
        const stemMat = toonMat(0x16a34a);
        const headMat = toonMat(0xdc2626);
        const toothMat = toonMat(0xfef9c3);

        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.34, 0.48, 12), potMat);
        pot.position.y = 0.24;
        pot.castShadow = true;
        group.add(pot);

        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.85, 8), stemMat);
        stem.position.y = 0.75;
        stem.castShadow = true;
        group.add(stem);

        const headPivot = new THREE.Group();
        headPivot.position.set(0, 1.2, 0.05);

        const upperJaw = new THREE.Mesh(
          new THREE.SphereGeometry(0.36, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
          headMat
        );
        upperJaw.castShadow = true;

        const lowerJaw = new THREE.Mesh(
          new THREE.SphereGeometry(0.35, 12, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
          headMat
        );

        for (let i = -2; i <= 2; i++) {
          const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 4), toothMat);
          tooth.position.set(i * 0.1, -0.02, 0.3);
          tooth.rotation.x = Math.PI;
          upperJaw.add(tooth);
        }

        headPivot.add(upperJaw, lowerJaw);
        group.add(headPivot);

        dynamic.push({ type: 'chomp', upper: upperJaw, lower: lowerJaw, head: headPivot });
        group.userData.dynamic = dynamic;
        return group;
      }

      function createMiniVolcano() {
        const group = new THREE.Group();
        const dynamic = [];
        const rockMat = toonMat(0x292524);
        const lavaMat = toonMat(0xf97316, { emissive: 0xea580c, emissiveIntensity: 1.3 });

        const mountain = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 1.35, 1.55, 11), rockMat);
        mountain.position.y = 0.775;
        mountain.castShadow = true;
        mountain.receiveShadow = true;
        group.add(mountain);

        const crater = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.35, 0.12, 11), lavaMat);
        crater.position.y = 1.52;
        group.add(crater);

        const lavaStream = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.25, 0.14), lavaMat);
        lavaStream.position.set(0, 0.92, 0.78);
        lavaStream.rotation.x = -0.46;
        group.add(lavaStream);

        const smokeBalls = [];
        const smokeMat = toonMat(0x78716c, { transparent: true, opacity: 0.75 });
        for (let i = 0; i < 5; i++) {
          const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), smokeMat.clone());
          puff.userData.ignoreBounds = true;
          puff.position.y = 1.65;
          group.add(puff);
          smokeBalls.push({ mesh: puff, offset: i / 5 });
        }

        dynamic.push({ type: 'volcano', smokeBalls });
        group.userData.dynamic = dynamic;
        return group;
      }

      function createCliffWaterfall() {
        const group = new THREE.Group();
        const dynamic = [];
        const cliffMat = toonMat(0x57534e);
        const grassCapMat = toonMat(0x4d7c0f);
        const waterMat = toonMat(0x38bdf8, { roughness: 0.15, transparent: true, opacity: 0.88 });

        const cliff = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.85, 0.85), cliffMat);
        cliff.position.set(0, 0.925, -0.45);
        cliff.castShadow = true;
        cliff.receiveShadow = true;
        group.add(cliff);

        const cliffTop = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.18, 0.9), grassCapMat);
        cliffTop.position.set(0, 1.9, -0.45);
        group.add(cliffTop);

        const fall = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.82, 0.14), waterMat);
        fall.position.set(0, 0.95, 0.02);
        group.add(fall);

        const pool = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.12, 18), waterMat);
        pool.position.set(0, 0.06, 0.35);
        group.add(pool);

        const foam = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.16, 0.25), toonMat(0xf0f9ff));
        foam.position.set(0, 0.12, 0.08);
        group.add(foam);

        dynamic.push({ type: 'waterfall', fall, foam });
        group.userData.dynamic = dynamic;
        return group;
      }

      function createSteppingStones() {
        const group = new THREE.Group();
        const waterMat = toonMat(0x0284c7, { roughness: 0.2, transparent: true, opacity: 0.85 });
        const stoneMat = toonMat(0x94a3b8);

        const stream = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.06, 1.15), waterMat);
        stream.position.y = 0.03;
        stream.receiveShadow = true;
        group.add(stream);

        const stones = [
          { x: -0.75, z: -0.18, r: 0.28 },
          { x: -0.25, z: 0.2, r: 0.32 },
          { x: 0.28, z: -0.15, r: 0.29 },
          { x: 0.78, z: 0.16, r: 0.31 }
        ];

        stones.forEach((st, idx) => {
          const pad = new THREE.Mesh(new THREE.CylinderGeometry(st.r, st.r * 1.12, 0.14, 7), stoneMat);
          pad.position.set(st.x, 0.08, st.z);
          pad.rotation.y = idx * 0.8;
          pad.castShadow = true;
          pad.receiveShadow = true;
          group.add(pad);
        });

        return group;
      }

      function createCrystalCave() {
        const group = new THREE.Group();
        const rockMat = toonMat(0x334155);
        const crystalMat = toonMat(0xc084fc, { emissive: 0x9333ea, emissiveIntensity: 0.85, roughness: 0.2 });

        for (let i = 0; i < 9; i++) {
          const a = (i / 8) * Math.PI;
          const block = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), rockMat);
          block.position.set(Math.cos(a) * 0.95, 0.25 + Math.sin(a) * 1.15, (i % 2 === 0 ? -0.1 : 0.1));
          block.castShadow = true;
          group.add(block);
        }

        const gems = [
          { x: -0.35, y: 0.35, z: 0.1, s: 0.24, rz: 0.25 },
          { x: 0.32, y: 0.4, z: 0.05, s: 0.28, rz: -0.22 },
          { x: 0.0, y: 0.3, z: -0.15, s: 0.22, rz: 0.05 }
        ];
        gems.forEach((gm) => {
          const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(gm.s, 0), crystalMat);
          crystal.scale.set(0.75, 1.8, 0.75);
          crystal.position.set(gm.x, gm.y, gm.z);
          crystal.rotation.z = gm.rz;
          group.add(crystal);
        });

        return group;
      }

      function createAncientTotem() {
        const group = new THREE.Group();
        const stoneMat = toonMat(0x78716c);
        const goldEyeMat = toonMat(0xfacc15, { emissive: 0xeab308, emissiveIntensity: 0.6 });

        const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.24, 0.95), stoneMat);
        base.position.y = 0.12;
        base.castShadow = true;
        group.add(base);

        for (let i = 0; i < 3; i++) {
          const y = 0.56 + i * 0.62;
          const block = new THREE.Mesh(new THREE.BoxGeometry(0.66 - i * 0.04, 0.58, 0.66 - i * 0.04), stoneMat);
          block.position.y = y;
          block.castShadow = true;
          group.add(block);

          [-0.14, 0.14].forEach((ex) => {
            const eye = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.08), goldEyeMat);
            eye.position.set(ex, y + 0.08, 0.32 - i * 0.02);
            group.add(eye);
          });
        }

        [-0.58, 0.58].forEach((wx) => {
          const wing = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.22, 0.14), stoneMat);
          wing.position.set(wx, 1.75, 0);
          wing.rotation.z = wx > 0 ? -0.25 : 0.25;
          wing.castShadow = true;
          group.add(wing);
        });

        return group;
      }

      function createStoneWell() {
        const group = new THREE.Group();
        const stoneMat = toonMat(0x94a3b8);
        const woodMat = toonMat(0x78350f);
        const roofMat = toonMat(0xb91c1c);
        const waterMat = toonMat(0x0ea5e9);

        const wall = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.65, 14), stoneMat);
        wall.position.y = 0.325;
        wall.castShadow = true;
        wall.receiveShadow = true;
        group.add(wall);

        const water = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.6, 14), waterMat);
        water.position.y = 0.32;
        group.add(water);

        [-0.64, 0.64].forEach((px) => {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.25, 0.1), woodMat);
          post.position.set(px, 1.15, 0);
          post.castShadow = true;
          group.add(post);
        });

        const roof = new THREE.Mesh(new THREE.ConeGeometry(1.12, 0.68, 4), roofMat);
        roof.position.y = 2.02;
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        group.add(roof);

        const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 8), woodMat);
        axle.rotation.z = Math.PI / 2;
        axle.position.y = 1.45;
        group.add(axle);

        const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.22, 8), woodMat);
        bucket.position.y = 1.05;
        group.add(bucket);

        return group;
      }

      const DECOR_PROPS = [
        { key: 'mushroom', label: '🍄 蘑菇', name: '斑點螢光蘑菇叢', category: 'nature', units: 1, create: createMushroomCluster },
        { key: 'sakura', label: '🌸 櫻花', name: '粉櫻繁花樹', category: 'nature', units: 1, create: createSakuraTree },
        { key: 'fallentree', label: '🪵 枯木', name: '空心苔蘚枯木', category: 'nature', units: 1, create: createMossyFallenLog },
        { key: 'lotus', label: '🪷 睡蓮', name: '睡蓮花叢盆景', category: 'nature', units: 1, create: createLotusPondPatch },
        { key: 'sunflower', label: '🌻 向日葵', name: '向日葵花圃', category: 'nature', units: 1, create: createSunflowerPatch },
        { key: 'bamboo', label: '🎍 竹林', name: '翠綠竹林叢', category: 'nature', units: 1, create: createBambooGrove },
        { key: 'pineSnow', label: '🌲 雪松', name: '積雪冷杉松', category: 'nature', units: 1, create: createSnowyPineTree },
        { key: 'venusTrap', label: '🪴 食人花', name: '奇幻食人花', category: 'nature', units: 1, create: createVenusFlytrap },
        { key: 'stoneArch', label: '🗿 拱門', name: '苔蘚古代石拱門', category: 'terrain', units: 1, create: createMossyStoneArch },
        { key: 'fountain', label: '⛲ 噴泉', name: '石砌多層噴泉', category: 'terrain', units: 1, create: createStoneFountain },
        { key: 'rockCluster', label: '🪨 岩石', name: '層疊花崗岩群', category: 'terrain', units: 1, create: createRockCluster },
        { key: 'woodBridge', label: '🌉 木橋', name: '弧形溪流木橋', category: 'terrain', units: 1, create: createWoodenBridge },
        { key: 'volcano', label: '🌋 火山', name: '冒煙迷你火山', category: 'terrain', units: 1, create: createMiniVolcano },
        { key: 'waterfall', label: '🏞️ 瀑布', name: '懸崖小瀑布池', category: 'terrain', units: 1, create: createCliffWaterfall },
        { key: 'steppingStones', label: '🪨 踏腳石', name: '溪流踏腳石陣', category: 'terrain', units: 1, create: createSteppingStones },
        { key: 'crystalCave', label: '🔮 水晶洞', name: '水晶鐘乳岩洞', category: 'terrain', units: 1, create: createCrystalCave },
        { key: 'totem', label: '🗿 圖騰', name: '古代圖騰石柱', category: 'village', units: 1, create: createAncientTotem },
        { key: 'well', label: '🪣 水井', name: '石砌鄉村水井', category: 'village', units: 1, create: createStoneWell },
        { key: 'houseClassic', label: '🕰️ 鐘樓校舍', name: '紅磚鐘樓經典校舍', category: 'school', units: 2, create: buildClassicSchool },
        { key: 'houseJapanese', label: '🎋 日式學堂', name: '日式木造平房學堂', category: 'school', units: 2, create: buildJapaneseSchool },
        { key: 'houseLibrary', label: '📚 書本英語屋', name: '巨型書本魔法英語屋', category: 'school', units: 2, create: buildBookLibraryHouse },
        { key: 'houseTreehouse', label: '🌳 樹屋教室', name: '森林大樹樹屋教室', category: 'school', units: 2, create: buildTreehouseClassroom },
      ];
      const DECOR_PROP_BY_KEY = new Map(DECOR_PROPS.map((p) => [p.key, p]));
      decorPropsReady = true;
      const PROP_FIT_RADIUS = 0.8; // 六角格內切圓半徑約 0.866，留邊界避免碰到海面

      function propMeasure(obj) {
        obj.updateMatrixWorld(true);
        const v = new THREE.Vector3();
        let maxR = 0;
        const pts = [];
        obj.traverse((o) => {
          if (!o.isMesh || o.userData.ignoreBounds || !o.geometry || !o.geometry.attributes.position) return;
          const pos = o.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            const d = Math.hypot(v.x, v.z);
            if (d > maxR) maxR = d;
            pts.push(v.x, v.z);
          }
        });
        return { maxR, pts };
      }

      function disposeObject3D(obj) {
        const geos = new Set();
        const mats = new Set();
        obj.traverse((o) => {
          if (!o.isMesh) return;
          if (o.geometry) geos.add(o.geometry);
          if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m));
        });
        geos.forEach((g) => g.dispose());
        mats.forEach((m) => m.dispose());
      }

      function propFitsOnLand(q, r, fit) {
        if (!fit.footprint) return true;
        const { x: wx, z: wz } = hexToWorld(q, r);
        const fp = fit.footprint;
        for (let i = 0; i < fp.length; i += 2) {
          const h = worldToHex(wx + fp[i] * 0.98, wz + fp[i + 1] * 0.98);
          if (!tileMap.has(`${h.q},${h.r}`)) return false;
        }
        return true;
      }

      function placeProp(q, r, type = selectedPropKey, syncDB = true, ownerId = ownPlayerId) {
        const key = `${q},${r}`;
        if (!tileMap.has(key)) return false;
        const def = DECOR_PROP_BY_KEY.get(type);
        if (!def) return false;
        const existing = props.get(key);
        if (existing && existing.type === type) return true;
        const group = def.create();
        let fit = propFitCache.get(type);
        if (!fit) {
          const { maxR, pts } = propMeasure(group);
          const fitRadius = PROP_FIT_RADIUS * Math.sqrt(def.units || 1);
          const scale = maxR > 0 ? fitRadius / maxR : 1;
          fit = { scale, minY: 0 };
          if ((def.units || 1) > 1) {
            const fp = new Float32Array(pts.length);
            for (let i = 0; i < pts.length; i++) fp[i] = pts[i] * scale;
            fit.footprint = fp;
          }
          group.scale.setScalar(scale);
          group.updateMatrixWorld(true);
          fit.minY = new THREE.Box3().setFromObject(group).min.y;
          propFitCache.set(type, fit);
        }
        if (!propFitsOnLand(q, r, fit)) { disposeObject3D(group); return false; }
        if (existing) removeProp(q, r, syncDB);
        group.scale.setScalar(fit.scale);
        const { x: wx, z: wz } = hexToWorld(q, r);
        group.position.set(wx, HEX_HEIGHT / 2 - fit.minY, wz);
        scene.add(group);
        const record = { q, r, type, group, body: null, ownerId };
        addPropCollider(record, fit);
        props.set(key, record);
        if (syncDB) syncPropAdd(record);
        return true;
      }

      function addPropCollider(prop, fit) {
        const { group } = prop;
        group.updateMatrixWorld(true);
        let hullPoints = fit.hullPoints;
        if (!hullPoints) {
          const pts = [];
          const v = new THREE.Vector3();
          group.traverse((o) => {
            if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
            const pos = o.geometry.attributes.position;
            for (let i = 0; i < pos.count; i++) {
              v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
              pts.push(v.x - group.position.x, v.y - group.position.y, v.z - group.position.z);
            }
          });
          hullPoints = new Float32Array(pts);
          fit.hullPoints = hullPoints;
        }
        const body = world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed().setTranslation(group.position.x, group.position.y, group.position.z)
        );
        const desc = RAPIER.ColliderDesc.convexHull(hullPoints);
        if (desc) world.createCollider(desc, body);
        prop.body = body;
      }

      function removeProp(q, r, syncDB = true) {
        const key = `${q},${r}`;
        const p = props.get(key);
        if (!p) return false;
        if (p.body) world.removeRigidBody(p.body);
        scene.remove(p.group);
        disposeObject3D(p.group);
        props.delete(key);
        if (syncDB) syncPropRemove(q, r);
        return true;
      }

      function updateProps(t) {
        for (const p of props.values()) {
          const sway = p.group.userData.sway;
          if (sway) {
            const ph = p.q * 1.7 + p.r * 2.3;
            sway.rotation.z = Math.sin(t * 1.6 + ph) * 0.04;
            sway.rotation.x = Math.cos(t * 1.3 + ph) * 0.03;
          }
          const fountain = p.group.userData.fountain;
          if (fountain) {
            fountain.spout.scale.set(
              1 + Math.sin(t * 10) * 0.1,
              1 + Math.cos(t * 12) * 0.18,
              1 + Math.sin(t * 10) * 0.1
            );
            const wave = (t * 0.8) % 1;
            fountain.rippleRing.scale.setScalar(1 + wave * 1.8);
            fountain.rippleRing.material.opacity = (1 - wave) * 0.75;
          }
          const animated = p.group.userData.animated;
          if (animated) {
            for (const item of animated) {
              if (item.type === 'clock') item.mesh.rotation.z = -t * 0.5;
              else if (item.type === 'flag') item.mesh.rotation.y = Math.sin(t * 4) * 0.18;
            }
          }
          const dynamic = p.group.userData.dynamic;
          if (dynamic) {
            const ph = p.q * 1.7 + p.r * 2.3;
            for (const item of dynamic) {
              if (item.type === 'sway') {
                const phase = ph + (item.phase || 0);
                item.mesh.rotation.z = Math.sin(t * 1.8 + phase) * 0.05;
                item.mesh.rotation.x = Math.cos(t * 1.4 + phase) * 0.035;
              } else if (item.type === 'chomp') {
                const bite = Math.abs(Math.sin(t * 3.2 + ph)) * 0.48;
                item.upper.rotation.x = -bite;
                item.lower.rotation.x = bite;
                item.head.rotation.y = Math.sin(t * 1.5 + ph) * 0.25;
              } else if (item.type === 'volcano') {
                item.smokeBalls.forEach((sb) => {
                  const prog = (t * 0.45 + sb.offset + ph * 0.05) % 1;
                  sb.mesh.position.set(
                    Math.sin(prog * 6 + sb.offset * 10) * 0.18,
                    1.65 + prog * 1.45,
                    Math.cos(prog * 5) * 0.15
                  );
                  const s = 0.5 + Math.sin(prog * Math.PI) * 1.15;
                  sb.mesh.scale.setScalar(s);
                  sb.mesh.material.opacity = (1 - prog) * 0.72;
                });
              } else if (item.type === 'waterfall') {
                item.fall.scale.x = 1 + Math.sin(t * 12 + ph) * 0.05;
                item.foam.scale.set(
                  1 + Math.cos(t * 14 + ph) * 0.08,
                  1 + Math.sin(t * 16 + ph) * 0.15,
                  1
                );
              }
            }
          }
        }
      }

      function makeFishMesh(colorHex) {
        const group = new THREE.Group();
        const bodyG = new THREE.Group();
        group.add(bodyG);
        const col = new THREE.MeshStandardMaterial({ color: colorHex, emissive: colorHex, emissiveIntensity: 0.32, roughness: 0.5 });
        const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 12), col);
        body.scale.set(1.55, 0.72, 0.5);
        bodyG.add(body);
        const belly = new THREE.Mesh(
          new THREE.SphereGeometry(0.34, 14, 10),
          new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: colorHex, emissiveIntensity: 0.12, roughness: 0.6 })
        );
        belly.scale.set(1.3, 0.5, 0.42);
        belly.position.set(0.12, -0.1, 0);
        bodyG.add(belly);
        const tail = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.72, 4), col);
        tail.position.set(-0.92, 0, 0);
        tail.rotation.z = Math.PI / 2;
        tail.scale.set(1, 1, 0.28);
        bodyG.add(tail);
        const fin = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.4, 4), col);
        fin.position.set(-0.05, 0.38, 0);
        fin.scale.set(1, 1, 0.3);
        bodyG.add(fin);
        const eyeMat = new THREE.MeshBasicMaterial({ color: 0x181828 });
        [-1, 1].forEach((side) => {
          const e = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), eyeMat);
          e.position.set(0.58, 0.08, side * 0.2);
          bodyG.add(e);
        });
        return { group, bodyG, tail };
      }

      function spawnFishes(count) {
        const base = hexToWorld(ownSpawnTile.q, ownSpawnTile.r);
        for (let i = 0; i < count; i++) {
          const f = makeFishMesh(FISH_COLORS[i % FISH_COLORS.length]);
          let x = base.x;
          let z = base.z;
          for (let attempt = 0; attempt < 24; attempt++) {
            const a = Math.random() * Math.PI * 2;
            const d = 6 + Math.random() * 18;
            x = base.x + Math.cos(a) * d;
            z = base.z + Math.sin(a) * d;
            const h = worldToHex(x, z);
            if (!tileMap.has(`${h.q},${h.r}`)) break;
          }
          f.group.position.set(x, 0.02, z);
          f.group.scale.setScalar(0.55 + Math.random() * 0.25);
          scene.add(f.group);
          fishes.push({
            ...f,
            heading: Math.random() * Math.PI * 2,
            targetHeading: Math.random() * Math.PI * 2,
            turnTimer: Math.random() * 3,
            speed: 1.2 + Math.random() * 0.9,
            phase: Math.random() * Math.PI * 2,
          });
        }
      }

      function updateFishes(dt, t) {
        const pp = playerBody.translation();
        for (const f of fishes) {
          const pos = f.group.position;
          f.turnTimer -= dt;
          if (f.turnTimer <= 0) {
            f.turnTimer = 2 + Math.random() * 4;
            f.targetHeading = f.heading + (Math.random() - 0.5) * Math.PI * 1.6;
          }
          const diff = Math.atan2(Math.sin(f.targetHeading - f.heading), Math.cos(f.targetHeading - f.heading));
          f.heading += diff * Math.min(1, dt * 2.2);
          const dx = Math.sin(f.heading);
          const dz = Math.cos(f.heading);
          const nx = pos.x + dx * f.speed * dt;
          const nz = pos.z + dz * f.speed * dt;
          const here = worldToHex(nx, nz);
          const ahead = worldToHex(nx + dx * 0.7, nz + dz * 0.7);
          const blocked = tileMap.has(`${here.q},${here.r}`) || tileMap.has(`${ahead.q},${ahead.r}`);
          if (blocked) {
            f.heading += Math.PI + (Math.random() - 0.5) * 0.9;
            f.targetHeading = f.heading;
            f.turnTimer = 1.5 + Math.random() * 2;
          } else {
            pos.x = nx;
            pos.z = nz;
          }
          if (Math.hypot(pos.x - pp.x, pos.z - pp.z) > 45) {
            f.targetHeading = Math.atan2(pp.x - pos.x, pp.z - pos.z);
            f.turnTimer = Math.min(f.turnTimer, 1);
          }
          pos.y = 0.02 + Math.sin(t * 2 + f.phase) * 0.07;
          f.group.rotation.y = Math.atan2(-dz, dx);
          f.group.rotation.z = Math.sin(t * 1.7 + f.phase) * 0.05;
          f.tail.rotation.y = Math.sin(t * 9 + f.phase) * 0.5;
        }
      }

      function boatLightMat(color) {
        return new THREE.MeshStandardMaterial({
          color: color || 0xfef08a,
          emissive: 0xfacc15,
          emissiveIntensity: 0.2,
          roughness: 0.2
        });
      }

      function createRowboat() {
        const g = new THREE.Group();
        const wood = toonMat(0x92400e);
        const lightWood = toonMat(0xd97706);

        const hull = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.32, 1.85), wood);
        hull.position.y = 0.12;
        g.add(hull);

        const bow = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.65, 4), wood);
        bow.rotation.x = Math.PI / 2;
        bow.rotation.y = Math.PI / 4;
        bow.scale.set(1.3, 1, 0.5);
        bow.position.set(0, 0.12, 1.24);
        g.add(bow);

        [-0.35, 0.35].forEach((sz) => {
          const bench = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.06, 0.24), lightWood);
          bench.position.set(0, 0.26, sz);
          g.add(bench);
        });

        [-1, 1].forEach((side) => {
          const oar = new THREE.Group();
          oar.position.set(side * 0.44, 0.28, 0);
          oar.rotation.z = side * 0.35;
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.15, 6), lightWood);
          shaft.rotation.z = Math.PI / 2;
          shaft.position.x = side * 0.4;
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.02, 0.12), wood);
          blade.position.x = side * 0.85;
          oar.add(shaft, blade);
          g.add(oar);
        });

        return g;
      }

      function createSailboat() {
        const g = new THREE.Group();
        const hullMat = toonMat(0xf8fafc);
        const stripeMat = toonMat(0x0284c7);
        const deckMat = toonMat(0xd97706);
        const sailMat = toonMat(0xffffff, { side: THREE.DoubleSide });

        const hull = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.4, 2.1), hullMat);
        hull.position.y = 0.15;
        g.add(hull);

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.08, 2.12), stripeMat);
        stripe.position.y = 0.26;
        g.add(stripe);

        const bow = new THREE.Mesh(new THREE.ConeGeometry(0.56, 0.8, 4), hullMat);
        bow.rotation.x = Math.PI / 2;
        bow.rotation.y = Math.PI / 4;
        bow.scale.set(1.3, 1, 0.5);
        bow.position.set(0, 0.15, 1.44);
        g.add(bow);

        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 2.55, 8), deckMat);
        mast.position.set(0, 1.55, 0.2);
        g.add(mast);

        const mainSail = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.0, 3), sailMat);
        mainSail.position.set(0, 1.55, -0.35);
        mainSail.rotation.y = Math.PI / 2;
        mainSail.scale.set(1.2, 1, 0.08);
        g.add(mainSail);

        const jibSail = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.65, 3), toonMat(0xbae6fd));
        jibSail.position.set(0, 1.35, 0.72);
        jibSail.rotation.y = -Math.PI / 2;
        jibSail.scale.set(1.0, 1, 0.08);
        g.add(jibSail);

        return g;
      }

      function createPirateShip() {
        const g = new THREE.Group();
        const darkWood = toonMat(0x451a03);
        const trimWood = toonMat(0x92400e);
        const goldMat = toonMat(0xfbbf24, { metalness: 0.7 });
        const blackSail = toonMat(0x1e293b);

        const hull = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.58, 2.6), darkWood);
        hull.position.y = 0.25;
        g.add(hull);

        const sternCastle = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.55, 0.85), trimWood);
        sternCastle.position.set(0, 0.72, -0.88);
        g.add(sternCastle);

        const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 1.2, 6), trimWood);
        bowsprit.position.set(0, 0.65, 1.65);
        bowsprit.rotation.x = Math.PI / 3;
        g.add(bowsprit);

        [
          { z: 0.45, h: 2.35, w: 1.35 },
          { z: -0.45, h: 2.75, w: 1.55 }
        ].forEach((m) => {
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, m.h, 8), trimWood);
          mast.position.set(0, 0.5 + m.h / 2, m.z);
          g.add(mast);

          const sail = new THREE.Mesh(new THREE.BoxGeometry(m.w, m.h * 0.55, 0.08), blackSail);
          sail.position.set(0, 0.6 + m.h * 0.55, m.z + 0.06);
          g.add(sail);

          const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), goldMat);
          emblem.position.set(0, 0.6 + m.h * 0.55, m.z + 0.12);
          g.add(emblem);
        });

        [-0.7, 0.7].forEach((cx) => {
          [-0.3, 0.35].forEach((cz) => {
            const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.25, 6), toonMat(0x0f172a));
            cannon.rotation.z = Math.PI / 2;
            cannon.position.set(cx, 0.42, cz);
            g.add(cannon);
          });
        });

        return g;
      }

      function createVikingLongship() {
        const g = new THREE.Group();
        const wood = toonMat(0x78350f);
        const gold = toonMat(0xf59e0b);
        const sailRed = toonMat(0xdc2626);
        const sailWhite = toonMat(0xfefce8);

        const hull = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.36, 2.65), wood);
        hull.position.y = 0.16;
        g.add(hull);

        const neck = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.95, 0.25), wood);
        neck.position.set(0, 0.62, 1.38);
        neck.rotation.x = 0.28;
        g.add(neck);

        const dragonHead = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.45, 5), gold);
        dragonHead.rotation.x = Math.PI / 2;
        dragonHead.position.set(0, 1.05, 1.58);
        g.add(dragonHead);

        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.85, 0.22), wood);
        tail.position.set(0, 0.56, -1.35);
        tail.rotation.x = -0.3;
        g.add(tail);

        const shieldColors = [0xdc2626, 0x2563eb, 0xfacc15, 0x16a34a];
        [-0.5, 0.5].forEach((sx) => {
          for (let i = 0; i < 4; i++) {
            const shield = new THREE.Mesh(
              new THREE.CylinderGeometry(0.18, 0.18, 0.05, 12),
              toonMat(shieldColors[i])
            );
            shield.rotation.z = Math.PI / 2;
            shield.position.set(sx, 0.32, -0.75 + i * 0.5);
            g.add(shield);
          }
        });

        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 2.2, 8), wood);
        mast.position.set(0, 1.25, 0.1);
        g.add(mast);

        for (let s = 0; s < 5; s++) {
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(0.26, 1.15, 0.07),
            s % 2 === 0 ? sailRed : sailWhite
          );
          strip.position.set(-0.52 + s * 0.26, 1.45, 0.16);
          g.add(strip);
        }

        return g;
      }

      function createFishingTrawler() {
        const g = new THREE.Group();
        const blueHull = toonMat(0x1d4ed8);
        const whiteCabin = toonMat(0xf8fafc);
        const orangeTrim = toonMat(0xf97316);

        const hull = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.48, 2.3), blueHull);
        hull.position.y = 0.2;
        g.add(hull);

        const deck = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 2.2), toonMat(0xd97706));
        deck.position.y = 0.45;
        g.add(deck);

        const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.72, 0.85), whiteCabin);
        cabin.position.set(0, 0.84, 0.42);
        g.add(cabin);

        const roof = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.1, 0.96), orangeTrim);
        roof.position.set(0, 1.24, 0.42);
        g.add(roof);

        const glass = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.28, 0.88), boatLightMat(0xbae6fd));
        glass.position.set(0, 0.95, 0.42);
        g.add(glass);

        const crane = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.35, 6), orangeTrim);
        crane.position.set(0, 1.05, -0.55);
        crane.rotation.x = -0.55;
        g.add(crane);

        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.25, 0.45), toonMat(0x0284c7));
        crate.position.set(0, 0.6, -0.72);
        g.add(crate);

        return g;
      }

      function createSpeedboat() {
        const g = new THREE.Group();
        const redBody = toonMat(0xef4444, { roughness: 0.3, metalness: 0.35 });
        const whiteTrim = toonMat(0xffffff);
        const glassMat = toonMat(0x0f172a, { roughness: 0.15, metalness: 0.8 });

        const body = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.34, 2.2), redBody);
        body.position.y = 0.16;
        g.add(body);

        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.56, 1.05, 4), redBody);
        nose.rotation.x = Math.PI / 2;
        nose.rotation.y = Math.PI / 4;
        nose.scale.set(1.32, 1, 0.42);
        nose.position.set(0, 0.16, 1.62);
        g.add(nose);

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 2.15), whiteTrim);
        stripe.position.y = 0.17;
        g.add(stripe);

        const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.24, 0.65), glassMat);
        windshield.position.set(0, 0.42, 0.25);
        windshield.rotation.x = -0.35;
        g.add(windshield);

        [-0.26, 0.26].forEach((mx) => {
          const motor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 0.28), toonMat(0x1e293b));
          motor.position.set(mx, 0.25, -1.18);
          g.add(motor);
        });

        return g;
      }

      function createLuxuryYacht() {
        const g = new THREE.Group();
        const whiteHull = toonMat(0xffffff, { roughness: 0.35 });
        const navyStripe = toonMat(0x1e3a8a);
        const teakWood = toonMat(0xb45309);
        const windowMat = boatLightMat(0x38bdf8);

        const hull = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.52, 2.9), whiteHull);
        hull.position.y = 0.24;
        g.add(hull);

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.1, 2.94), navyStripe);
        stripe.position.y = 0.36;
        g.add(stripe);

        const bow = new THREE.Mesh(new THREE.ConeGeometry(0.76, 0.95, 4), whiteHull);
        bow.rotation.x = Math.PI / 2;
        bow.rotation.y = Math.PI / 4;
        bow.scale.set(1.34, 1, 0.48);
        bow.position.set(0, 0.24, 1.92);
        g.add(bow);

        const lowerDeck = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.52, 1.75), whiteHull);
        lowerDeck.position.set(0, 0.74, -0.15);
        g.add(lowerDeck);

        const lowerGlass = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.24, 1.65), windowMat);
        lowerGlass.position.set(0, 0.78, -0.12);
        g.add(lowerGlass);

        const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 1.05), whiteHull);
        upperDeck.position.set(0, 1.2, -0.25);
        g.add(upperDeck);

        const sunRoof = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.08, 1.25), whiteHull);
        sunRoof.position.set(0, 1.55, -0.25);
        g.add(sunRoof);

        const aftDeck = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.06, 0.65), teakWood);
        aftDeck.position.set(0, 0.51, -1.15);
        g.add(aftDeck);

        return g;
      }

      function createSubmarine() {
        const g = new THREE.Group();
        const yellowMat = toonMat(0xfacc15, { roughness: 0.4 });
        const darkMetal = toonMat(0x334155, { metalness: 0.6 });
        const glassMat = boatLightMat(0x7dd3fc);

        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 2.15, 16), yellowMat);
        body.rotation.x = Math.PI / 2;
        body.position.y = 0.48;
        g.add(body);

        const frontDome = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 12), glassMat);
        frontDome.position.set(0, 0.48, 1.08);
        g.add(frontDome);

        const backDome = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 12), yellowMat);
        backDome.position.set(0, 0.48, -1.08);
        g.add(backDome);

        const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.55, 12), yellowMat);
        tower.position.set(0, 1.15, 0.15);
        g.add(tower);

        const periscope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 8), darkMetal);
        periscope.position.set(0, 1.58, 0.2);
        g.add(periscope);

        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.18), darkMetal);
        lens.position.set(0, 1.78, 0.26);
        g.add(lens);

        const finV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, 0.35), darkMetal);
        finV.position.set(0, 0.48, -1.55);
        const finH = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.35), darkMetal);
        finH.position.set(0, 0.48, -1.55);
        g.add(finV, finH);

        return g;
      }

      function createCargoShip() {
        const g = new THREE.Group();
        const hullRed = toonMat(0x991b1b);
        const deckDark = toonMat(0x1e293b);
        const bridgeWhite = toonMat(0xf8fafc);

        const hull = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.56, 3.1), hullRed);
        hull.position.y = 0.26;
        g.add(hull);

        const deck = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.1, 3.12), deckDark);
        deck.position.y = 0.56;
        g.add(deck);

        const bridge = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.95, 0.55), bridgeWhite);
        bridge.position.set(0, 1.05, -1.15);
        g.add(bridge);

        const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.48, 8), toonMat(0xf97316));
        funnel.position.set(0, 1.68, -1.2);
        g.add(funnel);

        const boxColors = [0x2563eb, 0x16a34a, 0xeab308, 0xea580c, 0x0891b2, 0x9333ea];
        let cIdx = 0;
        for (let row = 0; row < 2; row++) {
          for (let col = -1; col <= 1; col += 2) {
            for (let layer = 0; layer < 2; layer++) {
              const container = new THREE.Mesh(
                new THREE.BoxGeometry(0.55, 0.34, 0.88),
                toonMat(boxColors[cIdx % boxColors.length])
              );
              container.position.set(col * 0.32, 0.78 + layer * 0.36, 0.72 - row * 0.98);
              g.add(container);
              cIdx++;
            }
          }
        }

        return g;
      }

      function createHovercraft() {
        const g = new THREE.Group();
        const skirtMat = toonMat(0x1e293b, { roughness: 0.85 });
        const hullMat = toonMat(0x10b981);
        const propMat = toonMat(0xe2e8f0, { metalness: 0.6 });

        const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.32, 2.35), skirtMat);
        skirt.position.y = 0.16;
        g.add(skirt);

        const deck = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.22, 2.15), hullMat);
        deck.position.y = 0.42;
        g.add(deck);

        const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.48, 1.05), hullMat);
        cabin.position.set(0, 0.74, 0.28);
        g.add(cabin);

        const glass = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.24, 0.98), boatLightMat(0xbae6fd));
        glass.position.set(0, 0.8, 0.32);
        g.add(glass);

        [-0.36, 0.36].forEach((fx) => {
          const duct = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 10, 20), propMat);
          duct.position.set(fx, 0.82, -0.78);
          g.add(duct);

          const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.14, 8), toonMat(0xef4444));
          hub.rotation.x = Math.PI / 2;
          hub.position.set(fx, 0.82, -0.78);
          g.add(hub);
        });

        return g;
      }

      const BOAT_DEFS = [
        { key: 'rowboat', create: createRowboat },
        { key: 'sailboat', create: createSailboat },
        { key: 'pirate', create: createPirateShip },
        { key: 'viking', create: createVikingLongship },
        { key: 'fishing', create: createFishingTrawler },
        { key: 'speedboat', create: createSpeedboat },
        { key: 'yacht', create: createLuxuryYacht },
        { key: 'submarine', create: createSubmarine },
        { key: 'cargo', create: createCargoShip },
        { key: 'hovercraft', create: createHovercraft },
      ];

      function spawnBoats() {
        const base = hexToWorld(ownSpawnTile.q, ownSpawnTile.r);
        BOAT_DEFS.forEach((def) => {
          const group = def.create();
          group.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(group);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.z) || 1;
          group.scale.setScalar(2 / maxDim);
          let x = base.x;
          let z = base.z;
          for (let attempt = 0; attempt < 24; attempt++) {
            const a = Math.random() * Math.PI * 2;
            const d = 9 + Math.random() * 22;
            x = base.x + Math.cos(a) * d;
            z = base.z + Math.sin(a) * d;
            const h = worldToHex(x, z);
            if (!tileMap.has(`${h.q},${h.r}`)) break;
          }
          group.position.set(x, -0.12, z);
          scene.add(group);
          boats.push({
            group,
            heading: Math.random() * Math.PI * 2,
            targetHeading: Math.random() * Math.PI * 2,
            turnTimer: Math.random() * 4,
            speed: 0.8 + Math.random() * 0.8,
            phase: Math.random() * Math.PI * 2,
          });
        });
      }

      function updateBoats(dt, t) {
        const pp = playerBody.translation();
        for (const b of boats) {
          const pos = b.group.position;
          b.turnTimer -= dt;
          if (b.turnTimer <= 0) {
            b.turnTimer = 3 + Math.random() * 5;
            b.targetHeading = b.heading + (Math.random() - 0.5) * Math.PI * 1.2;
          }
          const diff = Math.atan2(Math.sin(b.targetHeading - b.heading), Math.cos(b.targetHeading - b.heading));
          b.heading += diff * Math.min(1, dt * 1.2);
          const dx = Math.sin(b.heading);
          const dz = Math.cos(b.heading);
          const nx = pos.x + dx * b.speed * dt;
          const nz = pos.z + dz * b.speed * dt;
          const here = worldToHex(nx, nz);
          const ahead = worldToHex(nx + dx * 1.1, nz + dz * 1.1);
          const blocked = tileMap.has(`${here.q},${here.r}`) || tileMap.has(`${ahead.q},${ahead.r}`);
          if (blocked) {
            b.heading += Math.PI + (Math.random() - 0.5) * 0.8;
            b.targetHeading = b.heading;
            b.turnTimer = 2 + Math.random() * 3;
          } else {
            pos.x = nx;
            pos.z = nz;
          }
          if (Math.hypot(pos.x - pp.x, pos.z - pp.z) > 55) {
            b.targetHeading = Math.atan2(pp.x - pos.x, pp.z - pos.z);
          }
          pos.y = -0.12 + Math.sin(t * 1.5 + b.phase) * 0.055;
          b.group.rotation.y = b.heading;
          b.group.rotation.z = Math.sin(t * 1.7 + b.phase) * 0.045;
          b.group.rotation.x = Math.cos(t * 1.5 + b.phase) * 0.03;
        }
      }

      const DECOR_CATEGORIES = [
        ['nature', '🌿 自然植物'],
        ['terrain', '⛰️ 地貌水景'],
        ['village', '🗿 遺跡村莊'],
        ['school', '🏫 校園建築'],
      ];
      DECOR_CATEGORIES.forEach(([cat, catLabel]) => {
        const row = document.createElement('div');
        row.className = 'prop-section';
        const header = document.createElement('button');
        header.type = 'button';
        header.className = 'prop-cat';
        header.textContent = catLabel;
        header.addEventListener('click', () => {
          const willOpen = !row.classList.contains('open');
          propBarEl?.querySelectorAll('.prop-section').forEach((s) => s.classList.remove('open'));
          if (willOpen) row.classList.add('open');
        });
        row.appendChild(header);
        const items = document.createElement('div');
        items.className = 'prop-items';
        DECOR_PROPS.filter((p) => p.category === cat).forEach((def) => {
          const btn = document.createElement('button');
          btn.className = 'prop-btn' + (def.key === selectedPropKey ? ' active' : '');
          btn.dataset.prop = def.key;
          btn.textContent = def.label;
          btn.title = `放置${def.name}（${def.units} 格規模）`;
          btn.addEventListener('click', () => {
            selectedPropKey = def.key;
            propBarEl?.querySelectorAll('.prop-btn').forEach((b) => b.classList.toggle('active', b === btn));
          });
          items.appendChild(btn);
        });
        row.appendChild(items);
        propBarEl?.appendChild(row);
      });

      const { group: playerMesh, model: playerModel, legL, legR, armL, armR, headGroup } = buildBlockPerson(pickAvatarColors(ownPlayerId));
      scene.add(playerMesh);
      const localNameSprite = makeNameSprite(getDisplayNickname());
      localNameSprite.position.y = 1.2;
      playerMesh.add(localNameSprite);
      window.addEventListener('hexNicknameChanged', () => {
        localNameSprite.userData.setText(getDisplayNickname());
      });

      const spawnWorld = hexToWorld(ownSpawnTile.q, ownSpawnTile.r);
      camera.position.set(spawnWorld.x, 7.7, spawnWorld.z + 11);
      const playerBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawnWorld.x, 2, spawnWorld.z)
      );
      const playerCollider = world.createCollider(
        RAPIER.ColliderDesc.capsule(playerHalfH, playerRadius),
        playerBody
      );

      const controller = world.createCharacterController(0.02);
      controller.enableSnapToGround(0.25);

      const keys = {};
      window.addEventListener('keydown', (e) => {
        if (quizOverlayEl?.classList.contains('on')) {
          if (e.code === 'Escape') cancelQuiz();
          else if (e.code === 'Enter') submitQuiz();
          return;
        }
        keys[e.code] = true;
        if (e.code === 'KeyC') panOffset.set(0, 0, 0);
      });
      window.addEventListener('keyup', (e) => (keys[e.code] = false));

      window.addEventListener('wheel', (e) => {
        camDist = Math.max(5, Math.min(28, camDist + e.deltaY * 0.01));
      });

      window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      });

      let verticalVel = 0;
      let walkPhase = 0;
      let walkBlend = 0;
      let heading = Math.PI;
      let prevPlayerPos = null;
      let lastSupportedPos = null;
      let lastPlayerSync = 0;
      const clock = new THREE.Clock();

      function animate() {
        requestAnimationFrame(animate);
        const dt = Math.min(clock.getDelta(), 0.05);
        oceanUniforms.uTime.value = clock.elapsedTime;
        skyUniforms.uTime.value = clock.elapsedTime;

        if (keys['KeyQ']) camAngle += 1.8 * dt;
        if (keys['KeyE']) camAngle -= 1.8 * dt;

        let forward = 0, right = 0;
        if (keys['KeyW'] || keys['ArrowUp']) forward += 1;
        if (keys['KeyS'] || keys['ArrowDown']) forward -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) right += 1;
        if (keys['KeyA'] || keys['ArrowLeft']) right -= 1;

        const speed = 5.5;
        const sin = Math.sin(camAngle);
        const cos = Math.cos(camAngle);
        const moveX = (right * cos - forward * sin) * speed;
        const moveZ = (-right * sin - forward * cos) * speed;

        const grounded = controller.computedGrounded();
        if (grounded && verticalVel <= 0) {
          verticalVel = -0.1;
          if (keys['Space']) verticalVel = 7.8;
        } else {
          verticalVel += -22.0 * dt;
        }

        controller.computeColliderMovement(playerCollider, {
          x: moveX * dt,
          y: verticalVel * dt,
          z: moveZ * dt,
        });
        const corr = controller.computedMovement();
        const pos = playerBody.translation();
        let nextPos = { x: pos.x + corr.x, y: pos.y + corr.y, z: pos.z + corr.z };

        if (prevPlayerPos) {
          const prevHex = worldToHex(prevPlayerPos.x, prevPlayerPos.z);
          const nextHex = worldToHex(nextPos.x, nextPos.z);
          const nextOnTile = tileMap.has(`${nextHex.q},${nextHex.r}`);
          if (!nextOnTile && lastSupportedPos) {
            const prevNearLand = tileMap.has(`${prevHex.q},${prevHex.r}`)
              || HEX_DIRS.some(([dq, dr]) => tileMap.has(`${prevHex.q + dq},${prevHex.r + dr}`));
            if (prevNearLand) {
              nextPos.x = lastSupportedPos.x;
              nextPos.z = lastSupportedPos.z;
            }
          }
        }
        {
          const finalHex = worldToHex(nextPos.x, nextPos.z);
          if (tileMap.has(`${finalHex.q},${finalHex.r}`)) {
            lastSupportedPos = { x: nextPos.x, z: nextPos.z };
          }
        }

        if (nextPos.y < -3.5) {
          const firstTile = tileMap.get(`${ownSpawnTile.q},${ownSpawnTile.r}`) || tileMap.values().next().value;
          nextPos = { x: firstTile ? firstTile.wx : 0, y: 2.5, z: firstTile ? firstTile.wz : 0 };
          verticalVel = 0;
        }

        playerBody.setNextKinematicTranslation(nextPos);
        world.step();

        playerMesh.position.set(nextPos.x, nextPos.y, nextPos.z);

        const dtEff = dt > 0 ? dt : 0.016;
        let actualSpeed = 0;
        if (prevPlayerPos && dt > 0) {
          const dx = nextPos.x - prevPlayerPos.x;
          const dz = nextPos.z - prevPlayerPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 2) {
            actualSpeed = dist / dt;
            if (actualSpeed > 0.4) {
              const targetHeading = Math.atan2(dx, dz);
              const diff = Math.atan2(Math.sin(targetHeading - heading), Math.cos(targetHeading - heading));
              heading += diff * (1 - Math.exp(-12 * dt));
            }
          }
        }
        prevPlayerPos = { x: nextPos.x, z: nextPos.z };
        playerMesh.rotation.y = heading;

        const moving = grounded && actualSpeed > 0.4;
        walkBlend = THREE.MathUtils.damp(walkBlend, moving ? 1 : 0, 10, dtEff);
        if (moving) walkPhase += actualSpeed * dt * 4.6;
        const swing = Math.sin(walkPhase);
        const tNow = clock.elapsedTime;
        let targetLegL, targetLegR, targetArmL, targetArmR;
        if (!grounded) {
          targetLegL = -0.5;
          targetLegR = 0.3;
          targetArmL = -2.4;
          targetArmR = -2.4;
        } else {
          targetLegL = swing * 0.7 * walkBlend;
          targetLegR = -swing * 0.7 * walkBlend;
          targetArmL = -swing * 0.65 * walkBlend;
          targetArmR = swing * 0.65 * walkBlend;
        }
        legL.rotation.x = THREE.MathUtils.damp(legL.rotation.x, targetLegL, 18, dtEff);
        legR.rotation.x = THREE.MathUtils.damp(legR.rotation.x, targetLegR, 18, dtEff);
        armL.rotation.x = THREE.MathUtils.damp(armL.rotation.x, targetArmL, 18, dtEff);
        armR.rotation.x = THREE.MathUtils.damp(armR.rotation.x, targetArmR, 18, dtEff);
        playerModel.position.y = Math.abs(Math.sin(walkPhase)) * 0.06 * walkBlend
          + Math.max(0, Math.sin(tNow * 2)) * 0.015 * (1 - walkBlend);
        headGroup.rotation.z = Math.sin(walkPhase) * 0.04 * walkBlend;
        headGroup.rotation.x = moving ? 0.05 : Math.sin(tNow * 1.6) * 0.04;

        if (net && clock.elapsedTime - lastPlayerSync > 0.1) {
          lastPlayerSync = clock.elapsedTime;
          net.set(net.playerRef, {
            nick: getDisplayNickname(),
            x: nextPos.x, y: nextPos.y, z: nextPos.z,
            heading, walkPhase, grounded,
            updatedAt: Date.now(),
          }).catch(() => {});
        }
        oceanMesh.position.x = Math.floor(nextPos.x / OCEAN_SEG_SIZE) * OCEAN_SEG_SIZE;
        oceanMesh.position.z = Math.floor(nextPos.z / OCEAN_SEG_SIZE) * OCEAN_SEG_SIZE;

        const camHoriz = camDist * Math.cos(camPitch);
        const focusX = nextPos.x + panOffset.x;
        const focusZ = nextPos.z + panOffset.z;
        const targetCamPos = new THREE.Vector3(
          focusX + Math.sin(camAngle) * camHoriz,
          nextPos.y + camDist * Math.sin(camPitch),
          focusZ + Math.cos(camAngle) * camHoriz
        );
        camera.position.lerp(targetCamPos, 0.12);
        camera.lookAt(focusX, nextPos.y + 0.3, focusZ);
        skyMesh.position.copy(camera.position);
        updateProps(clock.elapsedTime);
        updateFishes(dt, clock.elapsedTime);
        updateBoats(dt, clock.elapsedTime);
        missionTick(dt);
        updateRemotePlayers(dt);

        renderer.render(scene, camera);
      }

      spawnBoats();
      animate();
    }

    init();
  