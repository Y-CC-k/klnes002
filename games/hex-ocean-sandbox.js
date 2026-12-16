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
    let ownPlayerId = (() => {
      try {
        const savedNick = localStorage.getItem('hexNickname');
        if (savedNick) return 'nick:' + savedNick.slice(0, 12);
        let id = sessionStorage.getItem('hexOceanPlayerId');
        if (!id) {
          id = (crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now() + Math.random().toString(16).slice(2));
          sessionStorage.setItem('hexOceanPlayerId', id);
        }
        return id;
      } catch (e) {
        return 'p' + Date.now() + Math.random().toString(16).slice(2);
      }
    })();
    let net = null;
    let netConnected = false;
    let netSetupFailed = false;
    let onlineCount = 0;
    let loggedOutFlag = false;
    let buildMode = 'land';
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
      });
    });
    const nickInputEl = document.getElementById('nickInput');
    const roomInputEl = document.getElementById('roomInput');
    try {
      const savedNick = localStorage.getItem('hexNickname');
      if (nickInputEl && savedNick) nickInputEl.value = savedNick;
    } catch (e) { /* ignore */ }
    if (roomInputEl) roomInputEl.value = ROOM_ID;
    document.getElementById('settingsApplyBtn')?.addEventListener('click', () => {
      const nick = (nickInputEl?.value || '').trim().slice(0, 12);
      try {
        if (nick) localStorage.setItem('hexNickname', nick);
        else localStorage.removeItem('hexNickname');
      } catch (e) { /* ignore */ }
      if (nick) ownPlayerId = 'nick:' + nick;
      window.dispatchEvent(new CustomEvent('hexNicknameChanged', { detail: nick }));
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

      function addWallTile(tile, dirIdx) {
        const [dq, dr] = HEX_DIRS[dirIdx];
        const n = hexToWorld(tile.q + dq, tile.r + dr);
        const dx = n.x - tile.wx;
        const dz = n.z - tile.wz;
        const len = Math.hypot(dx, dz);
        const edgeX = -dz / len;
        const edgeZ = dx / len;
        const angle = Math.atan2(-edgeZ, edgeX);
        const collider = world.createCollider(
          RAPIER.ColliderDesc.cuboid(HEX_RADIUS * 0.75, 2.5, 0.15)
            .setTranslation(dx / 2, 1.0, dz / 2)
            .setRotation({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) }),
          tile.body
        );
        tile.walls.set(dirIdx, collider);
      }

      function addHexTile(q, r, hexColor = selectedColor, allowIsolated = false, syncDB = true) {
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
          body, collider,
          walls: new Map(),
        });
        const tile = tileMap.get(key);
        HEX_DIRS.forEach(([dq, dr], dirIdx) => {
          const neighbor = tileMap.get(`${q + dq},${r + dr}`);
          if (neighbor) {
            const opp = (dirIdx + 3) % 6;
            const wall = neighbor.walls.get(opp);
            if (wall) {
              world.removeCollider(wall, true);
              neighbor.walls.delete(opp);
            }
          } else {
            addWallTile(tile, dirIdx);
          }
        });
        refreshWallSegmentsAround(q, r);
        HEX_DIRS.forEach(([dq, dr]) => {
          if (tileMap.has(`${q + dq},${r + dr}`)) refreshWallSegmentsAround(q + dq, r + dr);
        });
        rebuildInstances();
        if (syncDB) syncTileAdd(tile);
      }

      function removeHexTile(q, r, syncDB = true) {
        const key = `${q},${r}`;
        const tile = tileMap.get(key);
        if (!tile || tileMap.size <= 1) return;
        world.removeRigidBody(tile.body);
        tileMap.delete(key);
        const towerKey = `${q},${r}`;
        const tw = towers.get(towerKey);
        if (tw) {
          scene.remove(tw.group);
          towers.delete(towerKey);
        }
        HEX_DIRS.forEach(([dq, dr], dirIdx) => {
          const neighbor = tileMap.get(`${tile.q + dq},${tile.r + dr}`);
          const opp = (dirIdx + 3) % 6;
          if (neighbor && !neighbor.walls.has(opp)) addWallTile(neighbor, opp);
        });
        for (let di = 0; di < 6; di++) removeWallSegment(wallSegKey(tile.q, tile.r, di));
        HEX_DIRS.forEach(([dq, dr]) => {
          if (tileMap.has(`${tile.q + dq},${tile.r + dr}`)) refreshWallSegmentsAround(tile.q + dq, tile.r + dr);
        });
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
              let nickNow = '';
              try { nickNow = localStorage.getItem('hexNickname') || ''; } catch (e) { /* ignore */ }
              set(playerRef, { nick: nickNow, x: spawnWorld.x, y: 2, z: spawnWorld.z, heading: Math.PI, walkPhase: 0, grounded: false, updatedAt: Date.now() }).catch(() => {});
            }
            updateNetStatus();
          });
          window.addEventListener('beforeunload', () => { remove(playerRef).catch(() => {}); });
          return { db, ref, set, remove, onValue, get, tilesRef, playersRef, playerRef };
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
            addHexTile(q, r, val.color || '#4caf50', true, false);
          } else if (val.color && ('#' + existing.color.getHexString()).toLowerCase() !== String(val.color).toLowerCase()) {
            existing.color.set(val.color);
            rebuildInstances();
          }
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

      const enemies = new Map();
      let enemyIdSeq = 0;
      let waveIndex = 0;
      let enemiesToSpawn = 0;
      let spawnTimer = 0;
      let waveActive = false;
      function updateWaveText() {
        const el = document.getElementById('waveText');
        if (el) el.textContent = waveActive ? `第${waveIndex + 1}波 · 敵人剩 ${enemies.size + enemiesToSpawn}` : '等待史萊姆進攻…';
      }
      function damagePlayer(amount) {
        playerHp = Math.max(0, playerHp - amount);
        savePlayerHp();
        if (playerHp <= 0) {
          playerHp = 30;
          savePlayerHp();
          playerEnergy = Math.max(playerEnergy, 3);
          savePlayerEnergy();
          try {
            playerBody.setTranslation({ x: 0, y: 2.5, z: 0 }, true);
            playerBody.setNextKinematicTranslation({ x: 0, y: 2.5, z: 0 });
          } catch (e) { /* ignore */ }
          prevPlayerPos = null;
          lastSupportedPos = null;
          verticalVel = 0;
        }
        updateHpText();
      }
      function spawnEnemy() {
        let sx = 0;
        let sz = 0;
        try {
          const pp = playerBody.translation();
          sx = pp.x;
          sz = pp.z;
        } catch (e) { /* ignore */ }
        let placed = false;
        for (let attempt = 0; attempt < 12 && !placed; attempt++) {
          const angle = Math.random() * Math.PI * 2;
          const dist = (15 + Math.random() * 5) * SQRT3;
          const tx = sx + Math.cos(angle) * dist;
          const tz = sz + Math.sin(angle) * dist;
          const hx = worldToHex(tx, tz);
          if (!tileMap.has(`${hx.q},${hx.r}`)) {
            sx = tx;
            sz = tz;
            placed = true;
          }
        }
        if (!placed) sx += 15 * SQRT3;
        const enemyColors = [0x9b5de5, 0xe53935, 0xfb8c00, 0x43a047, 0x1e88e5, 0xec407a, 0x00acc1, 0xfdd835];
        const built = buildSlimePerson({ torso: enemyColors[Math.floor(Math.random() * enemyColors.length)] });
        const id = 'enemy' + (++enemyIdSeq);
        built.group.position.set(sx, 0.51, sz);
        const hitProxy = new THREE.Mesh(
          new THREE.SphereGeometry(0.62, 12, 8),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
        );
        hitProxy.scale.set(1.15, 0.95, 1.0);
        hitProxy.position.y = 0.32;
        built.bodyGroup.add(hitProxy);
        built.group.userData.enemyId = id;
        scene.add(built.group);
        enemies.set(id, {
          ...built, id,
          heading: 0, headingTarget: 0,
          walkPhase: Math.random() * 6, walkBlend: 0, speed: 1.3, hp: 3, spawnAge: 0,
        });
        updateWaveText();
      }
      function startWave() {
        if (waveActive) return;
        waveActive = true;
        enemiesToSpawn = Math.min(3 + waveIndex, 8);
        spawnTimer = 0;
        updateWaveText();
      }
      function checkWaveCleared() {
        if (!waveActive || enemiesToSpawn > 0 || enemies.size > 0) return;
        waveActive = false;
        playerEnergy = Math.min(99, playerEnergy + 3);
        savePlayerEnergy();
        updateHpText();
        if (weekSelectEl && weekSelectEl.selectedIndex >= 0 && weekSelectEl.selectedIndex < weekSelectEl.options.length - 1) {
          weekSelectEl.selectedIndex++;
        }
        waveIndex++;
        updateWaveText();
        setTimeout(() => { if (!waveActive) startWave(); }, 2500);
      }
      function damageEnemyById(id, amount) {
        const en = enemies.get(id);
        if (!en) return;
        en.hp -= amount;
        if (en.hp <= 0) killEnemy(id);
      }
      function killEnemy(id) {
        const e = enemies.get(id);
        if (!e) return;
        scene.remove(e.group);
        enemies.delete(id);
        updateWaveText();
        checkWaveCleared();
      }
      function updateEnemies(dt) {
        const dtEff = dt > 0 ? dt : 0.016;
        const tNow = performance.now() / 1000;
        if (waveActive && enemiesToSpawn > 0) {
          spawnTimer -= dtEff;
          if (spawnTimer <= 0) {
            spawnEnemy();
            enemiesToSpawn--;
            spawnTimer = Math.max(0.6, 2 - waveIndex * 0.25);
            updateWaveText();
          }
        }
        const pp = playerBody.translation();
        for (const [id, e] of Array.from(enemies.entries())) {
          const dx = pp.x - e.group.position.x;
          const dz = pp.z - e.group.position.z;
          const distXZ = Math.hypot(dx, dz);
          const hexAt = worldToHex(e.group.position.x, e.group.position.z);
          const onLand = tileMap.has(`${hexAt.q},${hexAt.r}`);
          const targetY = onLand ? 0.935 : 0.51 + Math.sin(tNow * 2 + e.walkPhase) * 0.05;
          e.group.position.y = THREE.MathUtils.damp(e.group.position.y, targetY, 8, dtEff);
          let blockedSeg = null;
          if (distXZ > 0.05) {
            const step = Math.min(distXZ, 1.3 * dtEff);
            const nx = e.group.position.x + (dx / distXZ) * step;
            const nz = e.group.position.z + (dz / distXZ) * step;
            const curHex = worldToHex(e.group.position.x, e.group.position.z);
            const nextHex = worldToHex(nx, nz);
            if (curHex.q !== nextHex.q || curHex.r !== nextHex.r) {
              const dirIntoLand = wallSegDirBetween(nextHex.q, nextHex.r, curHex.q, curHex.r);
              const seg = dirIntoLand >= 0 ? wallSegments.get(wallSegKey(nextHex.q, nextHex.r, dirIntoLand)) : null;
              if (seg && seg.hp > 0) blockedSeg = seg;
            }
            if (!blockedSeg) {
              e.group.position.x = nx;
              e.group.position.z = nz;
            }
            e.headingTarget = Math.atan2(dx, dz);
            e.walkPhase += dtEff * 7;
            e.speed = blockedSeg ? 0 : 1.3;
          } else {
            e.speed = 0;
          }
          if (blockedSeg) {
            e.wallHitTimer = (e.wallHitTimer || 0) + dtEff;
            if (e.wallHitTimer >= 1) {
              e.wallHitTimer = 0;
              blockedSeg.hp -= 1;
              blockedSeg.mat.color.setHex(blockedSeg.hp >= 4 ? 0xffffff : blockedSeg.hp >= 2 ? 0xbcaaa4 : 0xef9a9a);
              if (blockedSeg.hp <= 0) {
                removeWallSegment(wallSegKey(blockedSeg.q, blockedSeg.r, blockedSeg.dir));
              }
            }
          } else {
            e.wallHitTimer = 0;
          }
          const diff = Math.atan2(Math.sin(e.headingTarget - e.heading), Math.cos(e.headingTarget - e.heading));
          e.heading += diff * (1 - Math.exp(-12 * dtEff));
          e.group.rotation.y = e.heading;
          const moving = e.speed > 0.4;
          e.walkBlend = THREE.MathUtils.damp(e.walkBlend, moving ? 1 : 0, 10, dtEff);
          e.spawnAge = (e.spawnAge || 0) + dtEff;
          const growT = Math.min(1, e.spawnAge / 1.2);
          const grow = Math.max(0.05, growT * growT * (3 - 2 * growT));
          const sy = onLand ? 1 + Math.sin(e.walkPhase * 2) * 0.10 * e.walkBlend : 1.05 + Math.sin(tNow * 2.2 + e.walkPhase) * 0.05;
          e.bodyGroup.scale.set((1 - (sy - 1) * 0.5) * grow, sy * grow, (1 - (sy - 1) * 0.5) * grow);
          e.model.position.y = moving && onLand ? Math.abs(Math.sin(e.walkPhase)) * 0.07 * e.walkBlend : 0;
          let towerTarget = null;
          for (const t of towers.values()) {
            const td = Math.hypot(e.group.position.x - t.group.position.x, e.group.position.z - t.group.position.z);
            if (td < 1.2) { towerTarget = t; break; }
          }
          if (towerTarget && distXZ >= 1.1) {
            e.towerHitTimer = (e.towerHitTimer || 0) + dtEff;
            if (e.towerHitTimer >= 1) {
              e.towerHitTimer = 0;
              towerTarget.hp -= 1;
              towerTarget.baseMat.color.setHex(towerTarget.hp >= 4 ? 0x78909c : towerTarget.hp >= 2 ? 0x8d6e63 : 0xef9a9a);
              if (towerTarget.hp <= 0) {
                scene.remove(towerTarget.group);
                towers.delete(`${towerTarget.q},${towerTarget.r}`);
              }
            }
          } else {
            e.towerHitTimer = 0;
            if (distXZ < 1.1) {
              damagePlayer(3);
              killEnemy(id);
            }
          }
        }
      }
      setTimeout(() => { if (!waveActive) startWave(); }, 3000);

      const towers = new Map();
      const projectiles = [];
      const wallSegments = new Map();
      function wallSegKey(q, r, dir) { return `${q},${r},${dir}`; }
      function wallSegDirBetween(q1, r1, q2, r2) {
        for (let i = 0; i < 6; i++) {
          if (q1 + HEX_DIRS[i][0] === q2 && r1 + HEX_DIRS[i][1] === r2) return i;
        }
        return -1;
      }
      function makeBrickTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 128;
        const x = c.getContext('2d');
        x.fillStyle = '#b8a89a';
        x.fillRect(0, 0, 256, 128);
        const palette = ['#9c6b4f', '#a5714f', '#8d5a43', '#b07a56', '#965f47'];
        const bh = 32;
        const bw = 64;
        for (let row = 0; row < 128 / bh; row++) {
          const offset = (row % 2) * bw / 2;
          for (let col = -1; col < 256 / bw + 1; col++) {
            x.fillStyle = palette[Math.floor(Math.random() * palette.length)];
            x.fillRect(col * bw + offset + 3, row * bh + 3, bw - 6, bh - 6);
            x.fillStyle = 'rgba(255,255,255,.08)';
            x.fillRect(col * bw + offset + 3, row * bh + 3, bw - 6, 4);
            x.fillStyle = 'rgba(0,0,0,.12)';
            x.fillRect(col * bw + offset + 3, row * bh + bh - 8, bw - 6, 5);
          }
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
      }
      const wallBrickTexture = makeBrickTexture();

      function createWallSegment(tile, dir) {
        const key = wallSegKey(tile.q, tile.r, dir);
        if (wallSegments.has(key)) return;
        const [dq, dr] = HEX_DIRS[dir];
        const n = hexToWorld(tile.q + dq, tile.r + dr);
        const mx = (tile.wx + n.x) / 2;
        const mz = (tile.wz + n.z) / 2;
        const dx = n.x - tile.wx;
        const dz = n.z - tile.wz;
        const len = Math.hypot(dx, dz);
        const angle = Math.atan2(-(dx / len), (-dz / len));
        const mat = new THREE.MeshStandardMaterial({ map: wallBrickTexture, roughness: 0.85 });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.55, 0.18), mat);
        mesh.position.set(mx, HEX_HEIGHT / 2 + 0.27, mz);
        mesh.rotation.y = angle;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);
        wallSegments.set(key, { mesh, mat, hp: 6, maxHp: 6, q: tile.q, r: tile.r, dir });
      }
      function removeWallSegment(segKey) {
        const s = wallSegments.get(segKey);
        if (!s) return;
        scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mat.dispose();
        wallSegments.delete(segKey);
        const tile = tileMap.get(`${s.q},${s.r}`);
        if (tile && tile.walls.has(s.dir)) {
          const col = tile.walls.get(s.dir);
          world.removeCollider(col, true);
          tile.walls.delete(s.dir);
        }
      }
      function refreshWallSegmentsAround(q, r) {
        const tile = tileMap.get(`${q},${r}`);
        if (!tile) return;
        HEX_DIRS.forEach(([dq, dr], dir) => {
          const nk = `${q + dq},${r + dr}`;
          const segKey = wallSegKey(q, r, dir);
          if (tileMap.has(nk)) removeWallSegment(segKey);
          else if (!wallSegments.has(segKey)) createWallSegment(tile, dir);
        });
      }
      function repairWallSegment(segKey) {
        const seg = wallSegments.get(segKey);
        if (seg) {
          seg.hp = seg.maxHp;
          seg.mat.color.setHex(0xffffff);
          return;
        }
        const parts = segKey.split(',');
        const q = +parts[0];
        const r = +parts[1];
        const dir = +parts[2];
        const tile = tileMap.get(`${q},${r}`);
        if (!tile) return;
        createWallSegment(tile, dir);
        if (!tile.walls.has(dir)) addWallTile(tile, dir);
      }
      function buildTower(q, r) {
        const key = `${q},${r}`;
        if (towers.has(key) || !tileMap.has(key)) return;
        const { x, z } = hexToWorld(q, r);
        const g = new THREE.Group();
        g.position.set(x, HEX_HEIGHT / 2, z);
        const base = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.38, 0.5, 8),
          new THREE.MeshStandardMaterial({ color: 0x78909c, roughness: 0.6 })
        );
        base.position.y = 0.25;
        g.add(base);
        const top = new THREE.Mesh(
          new THREE.BoxGeometry(0.55, 0.35, 0.55),
          new THREE.MeshStandardMaterial({ color: 0x90a4ae, roughness: 0.6 })
        );
        top.position.y = 0.65;
        g.add(top);
        const roof = new THREE.Mesh(
          new THREE.CylinderGeometry(0.02, 0.48, 0.4, 6),
          new THREE.MeshStandardMaterial({ color: 0xef5350, roughness: 0.55 })
        );
        roof.position.y = 1.0;
        g.add(roof);
        const crystal = new THREE.Mesh(
          new THREE.SphereGeometry(0.12, 12, 10),
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.9, roughness: 0.3 })
        );
        crystal.position.y = 1.28;
        g.add(crystal);
        g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        scene.add(g);
        towers.set(key, { group: g, q, r, cooldown: 0, hp: 6, maxHp: 6, baseMat: base.material });
      }
      function updateTowers(dt) {
        const dtEff = dt > 0 ? dt : 0.016;
        for (const t of towers.values()) {
          t.cooldown -= dtEff;
          if (t.cooldown > 0) continue;
          let best = null;
          let bestD = 8;
          for (const e of enemies.values()) {
            const d = Math.hypot(e.group.position.x - t.group.position.x, e.group.position.z - t.group.position.z);
            if (d < bestD) { bestD = d; best = e; }
          }
          if (best) {
            t.cooldown = 1.5;
            const mesh = new THREE.Mesh(
              new THREE.SphereGeometry(0.09, 10, 8),
              new THREE.MeshBasicMaterial({ color: 0xffd93d })
            );
            mesh.position.set(t.group.position.x, t.group.position.y + 1.28, t.group.position.z);
            scene.add(mesh);
            projectiles.push({ mesh, target: best, t: 0, dur: 0.25, from: mesh.position.clone() });
          }
        }
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const p = projectiles[i];
          p.t += dtEff / p.dur;
          if (!enemies.has(p.target.id) || p.t >= 1) {
            if (enemies.has(p.target.id)) {
              damageEnemyById(p.target.id, 1);
            }
            scene.remove(p.mesh);
            p.mesh.geometry.dispose();
            p.mesh.material.dispose();
            projectiles.splice(i, 1);
            continue;
          }
          const tp = p.target.group.position;
          p.mesh.position.lerpVectors(p.from, new THREE.Vector3(tp.x, tp.y + 0.3, tp.z), Math.min(p.t, 1));
        }
      }
      function requestBuildTower(q, r) {
        if (!tileMap.has(`${q},${r}`)) return;
        if (!withinBuildRange(q, r)) return;
        const tw = hexToWorld(q, r);
        const pp = playerBody.translation();
        if (Math.hypot(tw.x - pp.x, tw.z - pp.z) > CLICK_RANGE) return;
        if (towers.has(`${q},${r}`)) return;
        pendingAction = { type: 'tower', q, r };
        openQuiz();
      }
      function requestRepairWall(e) {
        mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouse, camera);
        const hits = raycaster.intersectObject(hexInstanced, false);
        if (!hits.length) return;
        const pt = hits[0].point;
        const { q, r } = worldToHex(pt.x, pt.z);
        const tile = tileMap.get(`${q},${r}`);
        if (!tile) return;
        {
          const pp = playerBody.translation();
          if (Math.hypot(pt.x - pp.x, pt.z - pp.z) > CLICK_RANGE) return;
        }
        if (!withinBuildRange(q, r)) return;
        const c = hexToWorld(q, r);
        let bestDir = 0;
        let bestDot = -Infinity;
        HEX_DIRS.forEach(([dq, dr], dir) => {
          const n = hexToWorld(q + dq, r + dr);
          let vx = n.x - c.x;
          let vz = n.z - c.z;
          const len = Math.hypot(vx, vz);
          vx /= len;
          vz /= len;
          const dot = (pt.x - c.x) * vx + (pt.z - c.z) * vz;
          if (dot > bestDot) { bestDot = dot; bestDir = dir; }
        });
        const [bdq, bdr] = HEX_DIRS[bestDir];
        if (tileMap.has(`${q + bdq},${r + bdr}`)) return;
        const segKey = wallSegKey(q, r, bestDir);
        const seg = wallSegments.get(segKey);
        if (seg && seg.hp >= seg.maxHp) return;
        pendingAction = { type: 'repair', segKey };
        openQuiz();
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

      const compEmptySince = new Map();
      let landCleanupAcc = 0;
      function updateUnoccupiedLand(dt) {
        landCleanupAcc += dt;
        if (landCleanupAcc < 1) return;
        landCleanupAcc = 0;
        const playerHexList = [];
        try {
          const pp = playerBody.translation();
          playerHexList.push(worldToHex(pp.x, pp.z));
        } catch (e) { /* ignore */ }
        for (const rp of remotePlayers.values()) {
          playerHexList.push(worldToHex(rp.group.position.x, rp.group.position.z));
        }
        const visited = new Set();
        for (const startKey of Array.from(tileMap.keys())) {
          if (visited.has(startKey)) continue;
          const comp = [];
          const stack = [startKey];
          visited.add(startKey);
          while (stack.length) {
            const cur = stack.pop();
            comp.push(cur);
            const [cq, cr] = cur.split(',').map(Number);
            for (const [dq, dr] of HEX_DIRS) {
              const nk = `${cq + dq},${cr + dr}`;
              if (tileMap.has(nk) && !visited.has(nk)) {
                visited.add(nk);
                stack.push(nk);
              }
            }
          }
          const occupied = playerHexList.some((h) => comp.includes(`${h.q},${h.r}`));
          const rep = [...comp].sort()[0];
          if (occupied) {
            compEmptySince.delete(rep);
            continue;
          }
          const now = performance.now();
          if (!compEmptySince.has(rep)) {
            compEmptySince.set(rep, now);
            continue;
          }
          if (now - compEmptySince.get(rep) > 10000) {
            compEmptySince.delete(rep);
            for (const ck of [...comp]) {
              const [cq, cr] = ck.split(',').map(Number);
              if (tileMap.has(ck)) removeHexTile(cq, cr);
            }
          }
        }
        for (const rep of Array.from(compEmptySince.keys())) {
          if (!tileMap.has(rep)) compEmptySince.delete(rep);
        }
      }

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
          if (!tilesReady) {
            tilesReady = true;
            if (!snap.exists()) { seedRandomCluster(ownSpawnTile.q, ownSpawnTile.r); return; }
            reconcileTiles(snap.val());
            seedRandomCluster(ownSpawnTile.q, ownSpawnTile.r);
            return;
          }
          reconcileTiles(snap.val());
        }, (err) => {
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
      window.addEventListener('mousemove', (e) => {
        if (dragLastX !== null) {
          camAngle += (e.clientX - dragLastX) * 0.005;
          dragLastX = e.clientX;
        }
        mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouse, camera);

        if (raycaster.ray.intersectPlane(buildPlane, intersectPoint)) {
          hoveredHex = worldToHex(intersectPoint.x, intersectPoint.z);
        } else {
          hoveredHex = null;
        }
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
        quizTitleEl.textContent = pendingAction?.type === 'tower' ? '🏰 回答正確才能蓋塔' : pendingAction?.type === 'demolishTower' ? '🧹 回答正確才能打掉塔' : pendingAction?.type === 'repair' ? '🛡️ 回答正確才能修牆' : pendingAction?.type === 'remove' ? '🧹 回答正確才能打掉土地' : '🧱 回答正確才能新增土地';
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
        } else if (action.type === 'tower') {
          if (playerEnergy >= 2) {
            playerEnergy -= 2;
            savePlayerEnergy();
            updateHpText();
            buildTower(action.q, action.r);
          }
        } else if (action.type === 'repair') {
          if (playerEnergy >= 1) {
            playerEnergy--;
            savePlayerEnergy();
            updateHpText();
            repairWallSegment(action.segKey);
          }
        } else if (action.type === 'demolishTower') {
          if (playerEnergy >= 1) {
            playerEnergy--;
            savePlayerEnergy();
            updateHpText();
            const tw = towers.get(`${action.q},${action.r}`);
            if (tw) {
              scene.remove(tw.group);
              towers.delete(`${action.q},${action.r}`);
            }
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
        return dist <= 2;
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
          if (towers.has(`${q},${r}`)) {
            pendingAction = { type: 'demolishTower', q, r };
            openQuiz();
            return;
          }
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
      window.addEventListener('mousedown', (e) => {
        if (e.target !== renderer.domElement) return;
        if (e.button === 0) dragLastX = e.clientX;
        if (e.button === 0 && enemies.size) {
          mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
          mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
          raycaster.setFromCamera(mouse, camera);
          const hits = raycaster.intersectObjects([...enemies.values()].map((en) => en.group), true);
          if (hits.length) {
            let o = hits[0].object;
            while (o && o.userData.enemyId === undefined) o = o.parent;
            if (o) {
              const enHit = enemies.get(o.userData.enemyId);
              if (enHit) {
                const pp2 = playerBody.translation();
                if (Math.hypot(enHit.group.position.x - pp2.x, enHit.group.position.z - pp2.z) <= CLICK_RANGE) {
                  damageEnemyById(enHit.id, 1);
                  return;
                }
              }
            }
          }
        }
        if (e.button === 0 && enemies.size) {
          let bestDist = 70;
          let bestEnemy = null;
          const projV = new THREE.Vector3();
          for (const en of enemies.values()) {
            projV.copy(en.group.position);
            projV.y += 0.3;
            projV.project(camera);
            if (projV.z > 1) continue;
            const sx = (projV.x * 0.5 + 0.5) * window.innerWidth;
            const sy = (-projV.y * 0.5 + 0.5) * window.innerHeight;
            const d = Math.hypot(e.clientX - sx, e.clientY - sy);
            const wp = playerBody.translation();
            if (d < bestDist && Math.hypot(en.group.position.x - wp.x, en.group.position.z - wp.z) <= CLICK_RANGE) { bestDist = d; bestEnemy = en; }
          }
          if (bestEnemy) {
            damageEnemyById(bestEnemy.id, 1);
            return;
          }
        }
        if (!hoveredHex) return;
        if (e.button === 0) {
          if (buildMode === 'tower') requestBuildTower(hoveredHex.q, hoveredHex.r);
          else if (buildMode === 'repair') requestRepairWall(e);
          else if (buildMode === 'remove') requestTileAction('remove', hoveredHex.q, hoveredHex.r);
          else requestTileAction('add', hoveredHex.q, hoveredHex.r);
        } else if (e.button === 2) {
          requestTileAction('remove', hoveredHex.q, hoveredHex.r);
        }
      });
      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) dragLastX = null;
      });
      window.addEventListener('blur', () => {
        dragLastX = null;
      });

      const playerRadius = 0.28;
      const playerHalfH = 0.38;

      function buildSlimePerson(colors = {}) {
        const color = colors.torso ?? 0x43a047;
        const group = new THREE.Group();
        const model = new THREE.Group();
        group.add(model);
        const bodyGroup = new THREE.Group();
        bodyGroup.position.y = -0.66;
        model.add(bodyGroup);

        const body = new THREE.Mesh(
          new THREE.SphereGeometry(0.36, 24, 18),
          new THREE.MeshStandardMaterial({
            color, roughness: 0.3, transparent: true, opacity: 0.88,
            emissive: color, emissiveIntensity: 0.12,
          })
        );
        body.scale.set(1.15, 0.88, 1.0);
        body.position.y = 0.32;
        bodyGroup.add(body);

        function slimePart(colorHex, radius, sx, sy, sz, x, y, z, opacity = 1) {
          const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(radius, 16, 12),
            new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45, transparent: opacity < 1, opacity })
          );
          mesh.scale.set(sx, sy, sz);
          mesh.position.set(x, y, z);
          bodyGroup.add(mesh);
          return mesh;
        }
        slimePart(0xffffff, 0.07, 1, 0.6, 0.3, -0.15, 0.54, 0.20, 0.85);
        slimePart(0xf8bbd0, 0.055, 1, 0.7, 0.4, -0.24, 0.27, 0.25);
        slimePart(0xf8bbd0, 0.055, 1, 0.7, 0.4, 0.24, 0.27, 0.25);
        slimePart(0xffffff, 0.095, 1, 1, 0.55, -0.14, 0.38, 0.27);
        slimePart(0xffffff, 0.095, 1, 1, 0.55, 0.14, 0.38, 0.27);
        slimePart(0x212121, 0.048, 1, 1, 1, -0.14, 0.39, 0.325);
        slimePart(0x212121, 0.048, 1, 1, 1, 0.14, 0.39, 0.325);
        const mouth = new THREE.Mesh(
          new THREE.BoxGeometry(0.11, 0.035, 0.02),
          new THREE.MeshStandardMaterial({ color: 0x212121, roughness: 0.5 })
        );
        mouth.position.set(0, 0.24, 0.335);
        bodyGroup.add(mouth);

        return { group, model, bodyGroup, body };
      }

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

      const { group: playerMesh, model: playerModel, legL, legR, armL, armR, headGroup } = buildBlockPerson(pickAvatarColors(ownPlayerId));
      scene.add(playerMesh);
      const localNameSprite = makeNameSprite((() => {
        try { return localStorage.getItem('hexNickname') || '小槺榔'; } catch (e) { return '小槺榔'; }
      })());
      localNameSprite.position.y = 1.2;
      playerMesh.add(localNameSprite);
      window.addEventListener('hexNicknameChanged', (e) => {
        localNameSprite.userData.setText(e.detail || '小槺榔');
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
      });
      window.addEventListener('keyup', (e) => (keys[e.code] = false));

      let camAngle = 0;
      let camDist = 11;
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
          let nickNow = '';
          try { nickNow = localStorage.getItem('hexNickname') || ''; } catch (e) { /* ignore */ }
          net.set(net.playerRef, {
            nick: nickNow,
            x: nextPos.x, y: nextPos.y, z: nextPos.z,
            heading, walkPhase, grounded,
            updatedAt: Date.now(),
          }).catch(() => {});
        }
        oceanMesh.position.x = Math.floor(nextPos.x / OCEAN_SEG_SIZE) * OCEAN_SEG_SIZE;
        oceanMesh.position.z = Math.floor(nextPos.z / OCEAN_SEG_SIZE) * OCEAN_SEG_SIZE;

        const targetCamPos = new THREE.Vector3(
          nextPos.x + Math.sin(camAngle) * camDist,
          nextPos.y + camDist * 0.85,
          nextPos.z + Math.cos(camAngle) * camDist
        );
        camera.position.lerp(targetCamPos, 0.12);
        camera.lookAt(nextPos.x, nextPos.y + 0.3, nextPos.z);
        skyMesh.position.copy(camera.position);
        updateEnemies(dt);
        updateUnoccupiedLand(dt);
        missionTick(dt);
        updateTowers(dt);
        updateRemotePlayers(dt);

        renderer.render(scene, camera);
      }

      animate();
    }

    init();
  