// desert-3d-roguelike.js — 原 desert-3d-roguelike.html 的 inline module 抽出至此（邏輯未改，僅 ./shared/ 改為 ../shared/）。
// 資源路徑（document/、characters/ 等）皆相對頁面根目錄，與本檔位置無關。
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'; // christmas GLB 使用 Meshopt 壓縮
    import { foldCards } from '../shared/cardfold.js';

    // 說明／資訊卡片：各卡獨立的收合鈕（狀態會記住）
    foldCards('#hud .panel', '#minimap-wrap');

    // 1. 場景與渲染器初始化
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1026); // 空域底色：深空藍（浮島外為太空）
    scene.fog = new THREE.FogExp2(0x141b3d, 0.012); // 90×90 地圖視野較遠，降低濃霧

    const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 500); // 拉遠至星海/行星距離
    camera.position.set(0, 18, 18);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);

    // 光源
    const ambientLight = new THREE.AmbientLight(0xfff1d0, 0.7);
    scene.add(ambientLight);

    const sunLight = new THREE.DirectionalLight(0xffe5b4, 1.35);
    sunLight.position.set(12, 24, 14);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    const d = 40; // 陰影範圍配合放大後的主島（半徑上限34）
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    scene.add(sunLight);

    // 太空空域：全天星海 + 遠方行星（浮島外的純背景，不可達；固定在場景層不隨關卡重建）
    {
      const N = 900;
      const pos = new Float32Array(N * 3);
      const col = new Float32Array(N * 3);
      const tints = [[1, 1, 1], [0.75, 0.85, 1], [1, 0.9, 0.7]];
      for (let i = 0; i < N; i++) {
        const u = Math.random() * 2 - 1;
        const th = Math.random() * Math.PI * 2;
        const s = Math.sqrt(Math.max(0, 1 - u * u));
        const rad = 120 + Math.random() * 120;
        pos[i * 3] = s * Math.cos(th) * rad;
        pos[i * 3 + 1] = u * rad;
        pos[i * 3 + 2] = s * Math.sin(th) * rad;
        const tint = tints[Math.floor(Math.random() * tints.length)];
        const b = 0.55 + Math.random() * 0.45;
        col[i * 3] = tint[0] * b; col[i * 3 + 1] = tint[1] * b; col[i * 3 + 2] = tint[2] * b;
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 1.7, vertexColors: true, fog: false, transparent: true, opacity: 0.95, depthWrite: false }));
      scene.add(stars);

      function addPlanet(x, y, z, r, color, emissive, ring = false) {
        const p = new THREE.Mesh(
          new THREE.SphereGeometry(r, 24, 18),
          new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.35, roughness: 0.85, fog: false })
        );
        p.position.set(x, y, z);
        if (ring) {
          const ringMesh = new THREE.Mesh(
            new THREE.TorusGeometry(r * 1.7, r * 0.16, 10, 40),
            new THREE.MeshStandardMaterial({ color: 0xe9c46a, emissive: 0x664d03, emissiveIntensity: 0.4, roughness: 0.6, fog: false })
          );
          ringMesh.rotation.x = 1.15;
          ringMesh.rotation.y = 0.4;
          p.add(ringMesh);
        }
        scene.add(p);
      }
      addPlanet(-80, -42, -130, 10, 0x9b5de5, 0x3a1080);
      addPlanet(95, -35, -115, 7, 0x00b4d8, 0x004e6e, true);
      addPlanet(15, -58, -150, 12, 0xf4845f, 0x5f2100);
      addPlanet(55, -30, -125, 4.5, 0xdee2e6, 0x333333); // 月球
    }

    function toonMat(color, emissive = 0x000000) {
      return new THREE.MeshStandardMaterial({
        color,
        emissive,
        roughness: 0.75,
        flatShading: true
      });
    }

    // 2. 玩家角色建構 (積木方塊探險家，可走路擺手擺腳)
    const playerGroup = new THREE.Group();
    const playerBody = new THREE.Group(); // 內層群組：負責走路上下彈跳與前傾，外層只管位置/朝向
    playerGroup.add(playerBody);

    function addBlock(parent, w, h, d, color, x, y, z, emissive = 0x000000) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMat(color, emissive));
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    }

    // 躯幹：青綠背心 + 金色圍巾領口 + 腰帶
    addBlock(playerBody, 0.78, 0.62, 0.42, 0x2a9d8f, 0, 1.16, 0);            // 背心
    addBlock(playerBody, 0.82, 0.16, 0.46, 0x8c5a32, 0, 0.9, 0);             // 腰帶
    addBlock(playerBody, 0.2, 0.12, 0.05, 0xe9c46a, 0, 0.9, 0.24);           // 帶扣
    addBlock(playerBody, 0.52, 0.16, 0.52, 0xe9c46a, 0, 1.5, 0);             // 圍巾
    // 背包 (背面)
    addBlock(playerBody, 0.55, 0.62, 0.26, 0x9c6644, 0, 1.18, -0.35);
    addBlock(playerBody, 0.6, 0.18, 0.2, 0x264653, 0, 1.57, -0.35);          // 睡袋捲

    // 頭部：方塊頭 + 眼睛/嘴巴在正面 (+Z)，探險帽
    addBlock(playerBody, 0.62, 0.62, 0.62, 0xffddb3, 0, 1.86, 0);            // 頭
    addBlock(playerBody, 0.1, 0.1, 0.04, 0x241409, -0.15, 1.9, 0.32);        // 左眼
    addBlock(playerBody, 0.1, 0.1, 0.04, 0x241409, 0.15, 1.9, 0.32);         // 右眼
    addBlock(playerBody, 0.2, 0.06, 0.04, 0x8c5a32, 0, 1.7, 0.32);           // 嘴巴
    addBlock(playerBody, 0.98, 0.1, 0.98, 0xe9c46a, 0, 2.18, 0);             // 帽簷
    addBlock(playerBody, 0.66, 0.12, 0.66, 0xb23a2e, 0, 2.26, 0);            // 帽帶
    addBlock(playerBody, 0.6, 0.3, 0.6, 0xf4d58d, 0, 2.44, 0);               // 帽頂

    // 手臂：樞軸在肩膀，子方塊往下垂，旋轉樞軸即可擺手
    function makeArm(side) {
      const pivot = new THREE.Group();
      pivot.position.set(0.53 * side, 1.42, 0);
      addBlock(pivot, 0.28, 0.3, 0.3, 0x2a9d8f, 0, -0.12, 0);   // 袖子
      addBlock(pivot, 0.24, 0.34, 0.26, 0xffddb3, 0, -0.42, 0); // 前臂
      addBlock(pivot, 0.26, 0.2, 0.28, 0xe8b07d, 0, -0.68, 0);  // 手掌
      playerBody.add(pivot);
      return pivot;
    }
    const armL = makeArm(-1);
    const armR = makeArm(1);

    // 腿部：樞軸在髖部，子方塊往下垂 + 靴子
    function makeLeg(side) {
      const pivot = new THREE.Group();
      pivot.position.set(0.19 * side, 0.88, 0);
      addBlock(pivot, 0.3, 0.55, 0.32, 0xc9a86a, 0, -0.28, 0);  // 褲管
      addBlock(pivot, 0.32, 0.28, 0.44, 0x4a2c17, 0, -0.72, 0.05); // 靴子
      playerBody.add(pivot);
      return pivot;
    }
    const legL = makeLeg(-1);
    const legR = makeLeg(1);

    // 黃金刃固定在右手掌尖，朝前 (+Z)
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 1.0), toonMat(0xfff3b0, 0x443300));
    blade.position.set(0, -0.68, 0.5);
    blade.castShadow = true;
    armR.add(blade);
    addBlock(armR, 0.14, 0.14, 0.2, 0x4a2c17, 0, -0.68, 0.02); // 刀柄

    scene.add(playerGroup);

    // 走路動畫狀態 (每幀推進，配合原本逐幀的遊戲迴圈)
    let walkPhase = 0;
    let walkBlend = 0; // 0=站立 1=行走中，平滑起停

    // 3. 遊戲核心狀態與遺物池
    const state = {
      floor: 1,
      kills: 0,
      hp: 100,
      maxHp: 100,
      atk: 25,
      moveSpeed: 0.16,
      projectileCount: 1,
      projectileScale: 1.0,
      lifesteal: 0,
      dashDuration: 14,
      dashCooldown: 0,
      dashTimer: 0,
      invulnTimer: 0,
      islandRadius: 13,
      paused: false,
      gameOver: false,
      relics: []
    };

    const relicPool = [
      { id: 'multi', icon: '🌙', title: '雙重月牙斬', desc: '每次攻擊額外發射 +1 道新月光波', apply: () => { state.projectileCount += 1; } },
      { id: 'giant', icon: '🔥', title: '巨浪沙暴波', desc: '光波體積擴大 45%，攻擊力 +8', apply: () => { state.projectileScale *= 1.45; state.atk += 8; } },
      { id: 'vamp', icon: '🩸', title: '綠洲汲魂印', desc: '每擊敗 1 名敵人回復 8 點生命值', apply: () => { state.lifesteal += 8; } },
      { id: 'atk', icon: '⚔️', title: '法老黃金刃', desc: '基礎攻擊力大幅提升 +15 點', apply: () => { state.atk += 15; } },
      { id: 'hp', icon: '❤️', title: '聖甲蟲護符', desc: '最大生命值 +35 並立即回復 50 點生命', apply: () => { state.maxHp += 35; state.hp = Math.min(state.maxHp, state.hp + 50); } },
      { id: 'dash', icon: '💨', title: '疾風飛毯靴', desc: '移動速度提升 20%，無敵衝刺時間延長', apply: () => { state.moveSpeed *= 1.2; state.dashDuration += 6; } }
    ];

    // 4. 關卡容器與實體陣列
    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    let obstacles = [];
    let enemies = [];
    let projectiles = [];
    let enemyBullets = [];
    let portal = null; // 過關路口：每座小浮島一個，清怪後開啟，走進光環進下一層
    let islandRadiusAt = () => 13; // 不規則浮島邊界：給定角度的島半徑，每層重設（另存 state.islandMaxRadius 給小地圖）
    let falling = false; // 玩家掉界墜落中（觸發結束後播墜落動畫）
    let levelRoutes = []; // 本關三條入口路線（參考 word-defense-tower 的 ROUTES：角度+顏色，怪物從入口生成）
    let propTemplates = []; // christmas 資料夾 GLB 造型物件範本（正規化後的 holder 群組）
    let currentSatellites = []; // 本關外圍小浮島位置（供 GLB 道具擺放）
    const propGroup = new THREE.Group(); // GLB 道具層（純視覺，每關重擺）
    scene.add(propGroup);

    const biomes = [
      { name: '神殿遺蹟', sand: 0xe9c46a, rock: 0x9c6644, sky: 0xf4a261 },
      { name: '翡翠綠洲', sand: 0xf2cc8f, rock: 0x6b705c, sky: 0x81b29a },
      { name: '赤紅峽谷', sand: 0xe07a5f, rock: 0x7f4f24, sky: 0xd66853 }
    ];

    function showBanner(text) {
      const el = document.getElementById('banner-msg');
      el.textContent = text;
      el.style.opacity = '1';
      setTimeout(() => { el.style.opacity = '0'; }, 1800);
    }

    function updateHUD() {
      document.getElementById('ui-floor').textContent = state.floor;
      document.getElementById('ui-hp').textContent = Math.max(0, Math.ceil(state.hp));
      document.getElementById('ui-maxhp').textContent = state.maxHp;
      document.getElementById('ui-atk').textContent = state.atk;
      document.getElementById('ui-enemies').textContent = enemies.length;
      const boss = enemies.find(e => e.type === 'boss');
      const bossWrap = document.getElementById('boss-bar-wrap');
      if (boss && bossWrap) {
        bossWrap.style.display = 'block';
        document.getElementById('ui-bosshp').textContent = `${Math.max(0, Math.ceil(boss.hp))}/${boss.maxHp}`;
        document.getElementById('boss-bar').style.width = `${Math.max(0, boss.hp / boss.maxHp) * 100}%`;
      } else if (bossWrap) {
        bossWrap.style.display = 'none';
      }
      document.getElementById('hp-bar').style.width = `${Math.max(0, (state.hp / state.maxHp) * 100)}%`;

      const list = document.getElementById('relic-list');
      list.innerHTML = '';
      state.relics.forEach(r => {
        const badge = document.createElement('span');
        badge.className = 'relic-badge';
        badge.textContent = `${r.icon} ${r.title}`;
        list.appendChild(badge);
      });
    }

    // 5. 隨機生成沙漠浮空島嶼關卡
    // 學習水晶（參考 threejs-space-runner）：八面體拉伸水晶 + 金環底座，程序生成無外部模型
    const crystalGeo = new THREE.OctahedronGeometry(0.72);
    crystalGeo.scale(1, 1.6, 1);
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9, emissive: 0x0e7490, emissiveIntensity: 1.3,
      roughness: 0.25, metalness: 0.1, flatShading: true
    });
    const crystalBaseGeo = new THREE.TorusGeometry(0.95, 0.09, 12, 32);
    crystalBaseGeo.rotateX(Math.PI / 2);
    const crystalBaseMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24, emissive: 0xb45309, emissiveIntensity: 0.9,
      roughness: 0.35, metalness: 0.6
    });
    let crystals = [];

    function spawnCrystalOnIsland() {
      for (let attempt = 0; attempt < 30; attempt++) {
        const ang = Math.random() * Math.PI * 2;
        const edgeR = islandRadiusAt(ang);
        const dist = 5 + Math.random() * Math.max(2, edgeR - 8.5);
        const cx = Math.cos(ang) * dist;
        const cz = Math.sin(ang) * dist;
        if (obstacles.some(ob => Math.hypot(ob.x - cx, ob.z - cz) < 2.4)) continue;
        if (portal && Math.hypot(portal.x - cx, portal.z - cz) < 3.5) continue;
        if (crystals.some(c => Math.hypot(c.group.position.x - cx, c.group.position.z - cz) < 4)) continue;
        const group = new THREE.Group();
        const crystal = new THREE.Mesh(crystalGeo, crystalMat);
        crystal.position.y = 1.35;
        crystal.castShadow = true;
        const base = new THREE.Mesh(crystalBaseGeo, crystalBaseMat);
        base.position.y = 0.09;
        group.add(crystal, base);
        group.position.set(cx, 0, cz);
        worldGroup.add(group);
        crystals.push({ group, crystal, phase: Math.random() * Math.PI * 2 });
        return true;
      }
      return false;
    }

    function generateLevel() {
      // 釋放上一層的 GPU 資源（幾何/材質/貼圖），避免每層累積；水晶資源跨層共用不釋放
      const keepRes = new Set([crystalGeo, crystalMat, crystalBaseGeo, crystalBaseMat]);
      worldGroup.traverse((o) => {
        if (o.geometry && !keepRes.has(o.geometry)) o.geometry.dispose();
        if (o.material) {
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
            if (keepRes.has(m)) return;
            if (m.map) m.map.dispose();
            m.dispose();
          });
        }
      });
      worldGroup.clear();
      const disposeShot = (mesh) => {
        if (!mesh) return;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) { if (mesh.material.map) mesh.material.map.dispose(); mesh.material.dispose(); }
      };
      projectiles.forEach(p => { scene.remove(p.mesh); disposeShot(p.mesh); });
      enemyBullets.forEach(b => { scene.remove(b.mesh); disposeShot(b.mesh); });
      obstacles = [];
      enemies = [];
      projectiles = [];
      enemyBullets = [];
      crystals = [];

      const biome = biomes[Math.floor(Math.random() * biomes.length)];
      document.getElementById('ui-biome').textContent = biome.name;
      scene.background.setHex(0x0b1026); // 浮島外為太空空域（不隨群落變色）
      scene.fog.color.setHex(0x141b3d);

      const radius = 22 + Math.floor(Math.random() * 7); // 主島主半徑隨機 22~28（放大後）；外圍不通小浮島散布至半徑44.3，整體在 90×90 內
      state.islandRadius = radius;

      // 不規則邊界：三組諧波擾動，半徑隨角度凹凸（限制在主半徑的 72%~122%）
      const harm = [
        { f: 2, a: 0.10 + Math.random() * 0.08, p: Math.random() * Math.PI * 2 },
        { f: 3, a: 0.06 + Math.random() * 0.07, p: Math.random() * Math.PI * 2 },
        { f: 5, a: 0.03 + Math.random() * 0.05, p: Math.random() * Math.PI * 2 }
      ];
      islandRadiusAt = (ang) => {
        let k = 1;
        for (const h of harm) k += h.a * Math.sin(h.f * ang + h.p);
        return Math.min(34, radius * Math.min(1.22, Math.max(0.72, k))); // 主島半徑上限 34（寬約68），周圍留給不通小浮島，整體設計落在 90×90 內
      };
      let islandMax = 0;
      for (let i = 0; i < 72; i++) islandMax = Math.max(islandMax, islandRadiusAt(i / 72 * Math.PI * 2));
      state.islandMaxRadius = islandMax;

      // 三條入口路線（參考 word-defense-tower.html 的 ROUTES：三方向彩色路徑通往中央）
      const ROUTE_COLORS = [0x4ade80, 0x38bdf8, 0xf472b6];
      const routeOffset = Math.random() * Math.PI * 2;
      const routeAngles = [-Math.PI / 2, Math.PI / 6, Math.PI * 5 / 6].map(a => a + routeOffset);
      levelRoutes = routeAngles.map((a, i) => ({ angle: a, color: ROUTE_COLORS[i] }));

      // 地面紋理（參考來源）：放射漸層 + 三條彩色路線＋白虛線 + 同心環 + 中央廣場 + 沙地彩色碎片
      const makeIslandTexture = () => {
        const c = document.createElement('canvas');
        c.width = c.height = 1024;
        const x = c.getContext('2d');
        const px = v => 512 + v * (512 / 45); // 世界 -45~45（90×90）對應畫布 0~1024
        x.fillStyle = '#a67c52';
        x.fillRect(0, 0, 1024, 1024);
        const sandHex = '#' + new THREE.Color(biome.sand).getHexString();
        const g = x.createRadialGradient(512, 512, 40, 512, 512, 512);
        g.addColorStop(0, '#f7e3b0');
        g.addColorStop(0.75, sandHex);
        g.addColorStop(1, '#c99b62');
        x.fillStyle = g;
        x.beginPath();
        x.arc(512, 512, 512, 0, 7);
        x.fill();
        // 不畫走道線路（routeAngles 僅供入口門位置與怪物生成座標使用）
        x.fillStyle = 'rgba(255,244,214,0.5)'; // 中央廣場
        x.beginPath(); x.arc(512, 512, 2.7 * (512 / 45), 0, 7); x.fill();
        x.strokeStyle = 'rgba(255,255,255,0.5)';
        x.lineWidth = 7;
        [0.35, 0.65].forEach(k => { x.beginPath(); x.arc(512, 512, islandMax * k * (512 / 45), 0, 7); x.stroke(); });
        const cols = ['#ff5da2', '#ffd93d', '#38bdf8', '#4ade80', '#ffffff', '#e9c46a'];
        for (let i = 0; i < 220; i++) {
          x.fillStyle = cols[i % cols.length];
          const a = Math.random() * 7, r = Math.sqrt(Math.random()) * islandMax * 0.95;
          x.save();
          x.translate(512 + Math.cos(a) * r * (512 / 45), 512 + Math.sin(a) * r * (512 / 45));
          x.rotate(Math.random() * 3);
          x.fillRect(-6, -3, 12, 6);
          x.restore();
        }
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        t.flipY = false; // 對齊 Extrude 頂面 UV（形狀 Y = 世界 Z）與畫布座標
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        t.repeat.set(1 / 90, 1 / 90);
        t.offset.set(0.5, 0.5);
        return t;
      };

      // 不規則浮空島地面：依邊界點圍成多邊形後擠出厚度 1.2（形狀的 Y 轉成世界 Z）
      const SEG = 56;
      const islandShape = new THREE.Shape();
      for (let i = 0; i < SEG; i++) {
        const a = i / SEG * Math.PI * 2;
        const rr = islandRadiusAt(a);
        const shapeX = Math.cos(a) * rr;
        const shapeY = Math.sin(a) * rr;
        if (i === 0) islandShape.moveTo(shapeX, shapeY);
        else islandShape.lineTo(shapeX, shapeY);
      }
      islandShape.closePath();
      const slabGeo = new THREE.ExtrudeGeometry(islandShape, { depth: 1.2, bevelEnabled: false });
      slabGeo.rotateX(Math.PI / 2); // 形狀面朝上、擠出厚度往下
      const groundMat = new THREE.MeshStandardMaterial({ map: makeIslandTexture(), roughness: 0.85 });
      const topMesh = new THREE.Mesh(slabGeo, groundMat);
      topMesh.receiveShadow = true;
      worldGroup.add(topMesh);

      // 底部岩錐同樣不規則：把圓錐底環頂點沿徑向拉到邊界的 0.94 倍
      const coneGeo = new THREE.ConeGeometry(radius * 0.94, 6.5, SEG, 1);
      coneGeo.rotateX(Math.PI); // 尖端朝下（烘焙進幾何，不再用 mesh.rotation）
      const cp = coneGeo.attributes.position;
      for (let i = 0; i < cp.count; i++) {
        const cx = cp.getX(i), cz = cp.getZ(i);
        const cr = Math.hypot(cx, cz);
        if (cr > 0.01) {
          const s = (islandRadiusAt(Math.atan2(cz, cx)) * 0.94) / (radius * 0.94);
          cp.setX(i, cx * s);
          cp.setZ(i, cz * s);
        }
      }
      coneGeo.computeVertexNormals();
      const bottomCone = new THREE.Mesh(coneGeo, toonMat(biome.rock));
      bottomCone.position.y = -4.4;
      worldGroup.add(bottomCone);

      // 島緣環：沿不規則邊界的管線（參考來源的紫色邊環，改沙岩金色）
      {
        const rimPts = [];
        for (let i = 0; i < SEG; i++) {
          const a = i / SEG * Math.PI * 2;
          const rr = islandRadiusAt(a) + 0.05;
          rimPts.push(new THREE.Vector3(Math.cos(a) * rr, 0.07, Math.sin(a) * rr));
        }
        const rimCurve = new THREE.CatmullRomCurve3(rimPts, true);
        const rim = new THREE.Mesh(
          new THREE.TubeGeometry(rimCurve, 128, 0.16, 8, true),
          new THREE.MeshStandardMaterial({ color: 0xc9a86a, roughness: 0.5, emissive: 0x2e1f05 })
        );
        rim.receiveShadow = true;
        worldGroup.add(rim);
      }

      // 浮島下方為太空空域（星海與行星在全域場景層，不另鋪地面）

      // 空中沙塵微粒（參考來源星空點的沙漠版）
      {
        const N = 220;
        const pos = new Float32Array(N * 3);
        for (let i = 0; i < N; i++) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * islandMax * 1.15;
          pos[i * 3] = Math.cos(a) * r;
          pos[i * 3 + 1] = 0.3 + Math.random() * 5;
          pos[i * 3 + 2] = Math.sin(a) * r;
        }
        const dustGeo = new THREE.BufferGeometry();
        dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xffe5b4, size: 0.18, transparent: true, opacity: 0.7, depthWrite: false }));
        worldGroup.add(dust);
      }

      // 浮島外不通區域：主島周圍與主島斷開的小浮島群（空隙分隔、只能看不能到，每關隨機數量/大小/形狀/裝飾）
      {
        const satList = [];
        currentSatellites = satList; // 同步給 GLB 道具擺放（push 會一起更新）
        const satCount = 3 + Math.floor(Math.random() * 4); // 3~6 座
        const satColors = [biome.sand, biome.rock, 0x95d5b2, 0xe07a5f, 0xf2cc8f];
        let placed = 0;
        for (let attempt = 0; attempt < 80 && placed < satCount; attempt++) {
          const sa = Math.random() * Math.PI * 2;
          const satR = 1.6 + Math.random() * 3.9; // 半徑 1.6~5.5（遠處的小島稍大才看得清）
          const gap = 2.5 + Math.random() * 15.5; // 與主島的空隙 2.5~18，散布在外圍空域（掉界死亡代表到不了）
          const centreDist = islandRadiusAt(sa) + gap + satR;
          if (centreDist + satR * 1.2 > 44.3) continue; // 最外緣（形狀抖動1.2倍）不超出 90×90（半徑44.3）
          const cx = Math.cos(sa) * centreDist;
          const cz = Math.sin(sa) * centreDist;
          if (satList.some(s => Math.hypot(s.x - cx, s.z - cz) < s.r + satR + 1.8)) continue;
          const yOff = -0.6 + Math.random() * 0.9;
          const rot = Math.random() * Math.PI * 2;
          const segN = 10 + Math.floor(Math.random() * 5);
          const satShape = new THREE.Shape();
          for (let i = 0; i < segN; i++) {
            const a = i / segN * Math.PI * 2 + rot;
            const rr = satR * (0.78 + Math.random() * 0.42);
            const vx = cx + Math.cos(a) * rr;
            const vy = cz + Math.sin(a) * rr;
            if (i === 0) satShape.moveTo(vx, vy);
            else satShape.lineTo(vx, vy);
          }
          satShape.closePath();
          const satGeo = new THREE.ExtrudeGeometry(satShape, { depth: 0.8, bevelEnabled: false });
          satGeo.rotateX(Math.PI / 2);
          const satMesh = new THREE.Mesh(satGeo, toonMat(satColors[Math.floor(Math.random() * satColors.length)]));
          satMesh.position.y = yOff;
          satMesh.receiveShadow = true;
          worldGroup.add(satMesh);
          const coneH = satR * 1.7;
          const satCone = new THREE.Mesh(new THREE.ConeGeometry(satR * 0.9, coneH, segN), toonMat(biome.rock));
          satCone.rotation.x = Math.PI;
          satCone.position.set(cx, yOff - 0.8 + coneH / 2, cz);
          worldGroup.add(satCone);
          // 每座小島隨機一個地標：金字塔 / 仙人掌 / 小水池 / 殘破石拱
          const deco = Math.random();
          if (deco < 0.35) {
            const size = satR * 0.38;
            const pyr = new THREE.Mesh(new THREE.ConeGeometry(size, size * 1.4, 4), toonMat(0xd4a373));
            pyr.position.set(cx, yOff + size * 0.7, cz);
            pyr.rotation.y = Math.PI / 4;
            pyr.castShadow = true;
            worldGroup.add(pyr);
          } else if (deco < 0.6) {
            const pond = new THREE.Mesh(new THREE.CylinderGeometry(satR * 0.45, satR * 0.45, 0.08, 14), toonMat(0x4cc9f0));
            pond.position.set(cx, yOff + 0.04, cz);
            worldGroup.add(pond);
          } else if (deco < 0.85) {
            const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 1.1, 7), toonMat(0x52b788));
            stem.position.set(cx, yOff + 0.55, cz);
            stem.castShadow = true;
            worldGroup.add(stem);
          } else {
            const arch = new THREE.Mesh(new THREE.TorusGeometry(satR * 0.55, 0.13, 8, 18, Math.PI), toonMat(0x9c6644));
            arch.position.set(cx, yOff, cz);
            arch.rotation.y = Math.random() * Math.PI;
            arch.castShadow = true;
            worldGroup.add(arch);
          }
          satList.push({ x: cx, z: cz, r: satR });
          placed++;
        }
      }

      // 綠洲水池裝飾 (有機率生成)
      if (Math.random() > 0.4) {
        const water = new THREE.Mesh(
          new THREE.CylinderGeometry(2.6, 2.6, 0.08, 16),
          toonMat(0x4cc9f0)
        );
        water.position.set((Math.random() - 0.5) * 6, 0.02, (Math.random() - 0.5) * 6);
        water.receiveShadow = true;
        worldGroup.add(water);
      }

      // 隨機生成金字塔與仙人掌障礙物
      const propCount = 5 + Math.floor(Math.random() * 5);
      for (let i = 0; i < propCount; i++) {
        const angle = (i / propCount) * Math.PI * 2 + Math.random() * 0.4;
        const dist = 3.2 + Math.sqrt(Math.random()) * Math.max(1, islandRadiusAt(angle) - 5.4); // 貼合不規則邊界，離緣至少 2.2
        const px = Math.cos(angle) * dist;
        const pz = Math.sin(angle) * dist;

        if (Math.random() > 0.45) {
          // 卡通金字塔障礙
          const size = 1.2 + Math.random() * 0.8;
          const pyr = new THREE.Mesh(
            new THREE.ConeGeometry(size, size * 1.4, 4),
            toonMat(0xd4a373)
          );
          pyr.position.set(px, size * 0.7, pz);
          pyr.rotation.y = Math.PI / 4;
          pyr.castShadow = true;
          pyr.receiveShadow = true;
          worldGroup.add(pyr);
          obstacles.push({ x: px, z: pz, r: size * 0.72 });
        } else {
          // 卡通仙人掌
          const cactus = new THREE.Group();
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 1.8, 8), toonMat(0x52b788));
          stem.position.y = 0.9;
          stem.castShadow = true;
          cactus.add(stem);

          const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.8, 7), toonMat(0x40916c));
          arm.position.set(0.35, 1.1, 0);
          arm.rotation.z = -Math.PI / 4;
          cactus.add(arm);

          cactus.position.set(px, 0, pz);
          worldGroup.add(cactus);
          obstacles.push({ x: px, z: pz, r: 0.55 });
        }
      }

      // 三個入口門（參考來源）：彩色半圓拱 + 發光球，立在三條路線的島緣端點，怪從這裡生成進場
      for (const route of levelRoutes) {
        const gateDist = islandRadiusAt(route.angle) - 2.4;
        const gx = Math.cos(route.angle) * gateDist;
        const gz = Math.sin(route.angle) * gateDist;
        const gate = new THREE.Group();
        const tor = new THREE.Mesh(
          new THREE.TorusGeometry(2.2, 0.35, 10, 24, Math.PI),
          new THREE.MeshStandardMaterial({ color: route.color, roughness: 0.35, emissive: route.color, emissiveIntensity: 0.25 })
        );
        tor.castShadow = true;
        gate.add(tor);
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.5, 14, 12),
          new THREE.MeshStandardMaterial({ color: route.color, emissive: route.color, emissiveIntensity: 0.9, roughness: 0.2 })
        );
        orb.position.y = 2.55;
        gate.add(orb);
        for (const side of [-2.2, 2.2]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.55), toonMat(0x9c6644));
          post.position.set(side, 0.25, 0);
          post.castShadow = true;
          post.receiveShadow = true;
          gate.add(post);
        }
        gate.position.set(gx, 0, gz);
        gate.rotation.y = -route.angle + Math.PI / 2;
        worldGroup.add(gate);
        const tanX = -Math.sin(route.angle), tanZ = Math.cos(route.angle);
        for (const side of [-2.2, 2.2]) {
          obstacles.push({ x: gx + tanX * side, z: gz + tanZ * side, r: 0.55 });
        }
      }

      // 過關路口：建在浮島邊緣的石環傳送門，未清怪時灰色熄滅，清怪後亮起青綠光束
      const portalAngle = Math.random() * Math.PI * 2;
      let portalDist = islandRadiusAt(portalAngle) - 2.8;
      let portalX = Math.cos(portalAngle) * portalDist;
      let portalZ = Math.sin(portalAngle) * portalDist;
      for (let t = 0; t < 8; t++) {
        if (!obstacles.some(ob => Math.hypot(ob.x - portalX, ob.z - portalZ) < 3)) break;
        const a2 = portalAngle + (t + 1) * 0.7;
        portalDist = islandRadiusAt(a2) - 2.8;
        portalX = Math.cos(a2) * portalDist;
        portalZ = Math.sin(a2) * portalDist;
      }
      const portalGroup = new THREE.Group();
      portalGroup.position.set(portalX, 0, portalZ);
      portalGroup.rotation.y = Math.atan2(-portalX, -portalZ); // 正面朝島中心，玩家從中心走來正對光環

      const portalBase = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.55, 0.22, 20), toonMat(0x8d99ae));
      portalBase.position.y = 0.11;
      portalBase.receiveShadow = true;
      portalBase.castShadow = true;
      portalGroup.add(portalBase);

      const ringGroup = new THREE.Group();
      ringGroup.position.y = 1.65;
      const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.16, 10, 28), toonMat(0x8d99ae));
      ringMesh.castShadow = true;
      ringGroup.add(ringMesh);
      for (let i = 0; i < 4; i++) { // 環上金色符文方塊，旋轉時看得到在轉
        const rune = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), toonMat(0xe9c46a, 0x443300));
        const ra = i * Math.PI / 2 + Math.PI / 4;
        rune.position.set(Math.cos(ra) * 1.15, Math.sin(ra) * 1.15, 0);
        rune.rotation.z = ra;
        ringGroup.add(rune);
      }
      portalGroup.add(ringGroup);

      const discMat = toonMat(0x57707a, 0x0b2027);
      discMat.transparent = true;
      discMat.opacity = 0.35;
      discMat.side = THREE.DoubleSide;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.98, 28), discMat);
      disc.position.y = 1.65;
      portalGroup.add(disc);

      const beamMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 6.5, 16, 1, true), beamMat);
      beam.position.y = 3.2;
      portalGroup.add(beam);

      for (const side of [-1.55, 1.55]) { // 兩側石柱 + 金頂
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.7, 0.45), toonMat(0x9c6644));
        pillar.position.set(side, 0.85, 0);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        portalGroup.add(pillar);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.22, 0.6), toonMat(0xe9c46a, 0x332200));
        cap.position.set(side, 1.8, 0);
        cap.castShadow = true;
        portalGroup.add(cap);
      }

      const shardGroup = new THREE.Group(); // 繞著光環漂浮的碎晶，啟動後轉更快
      for (let i = 0; i < 3; i++) {
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), toonMat(0x00f5d4, 0x00594f));
        const sa = i * (Math.PI * 2 / 3);
        shard.position.set(Math.cos(sa) * 1.9, 1.4 + i * 0.35, Math.sin(sa) * 1.9);
        shard.castShadow = true;
        shardGroup.add(shard);
      }
      portalGroup.add(shardGroup);

      worldGroup.add(portalGroup);
      portal = {
        group: portalGroup, ringGroup, shards: shardGroup,
        discMat, ringMat: ringMesh.material, beamMat,
        x: portalX, z: portalZ, active: false
      };

      // 重置玩家至安全中心點（同時清除墜落狀態）
      playerGroup.position.set(0, 0, 0);
      playerGroup.rotation.x = 0;
      falling = false;

      // 依層數生成怪物：數量隨關卡增加（上限 20），每第 10 層改為 BOSS 一隻 + 少量小怪
      const isBossFloor = state.floor % 10 === 0;
      const enemyTotal = isBossFloor
        ? Math.min(8, 2 + Math.floor(state.floor / 10))
        : Math.min(20, 3 + state.floor + Math.floor(Math.random() * 3));
      if (isBossFloor) {
        const bossAng = Math.random() * Math.PI * 2;
        const bossDist = Math.max(4, islandRadiusAt(bossAng) - 3.5);
        spawnEnemy('boss', Math.cos(bossAng) * bossDist, Math.sin(bossAng) * bossDist);
      }
      for (let i = 0; i < enemyTotal; i++) {
        const route = levelRoutes.length ? levelRoutes[Math.floor(Math.random() * levelRoutes.length)] : { angle: Math.random() * Math.PI * 2 };
        const ang = route.angle + (Math.random() - 0.5) * 0.7; // 從三個入口門附近生成
        const edgeR = islandRadiusAt(ang);
        const dSpawn = Math.max(4, edgeR - 3 - Math.random() * 2.5);
        const ex = Math.cos(ang) * dSpawn;
        const ez = Math.sin(ang) * dSpawn;

        const roll = Math.random();
        const guardRoll = Math.max(0.6, 0.85 - state.floor * 0.015); // 層數越高，遠程守衛比例越高
        let type;
        if (roll > guardRoll && state.floor >= 2) {
          type = 'guard';
        } else {
          // 近戰/特殊怪池隨關卡解鎖新造型：沙蠍+木乃伊(2F) → 眼鏡蛇(3F) → 飛鷹(4F)
          const pool = ['slime', 'cactus'];
          if (state.floor >= 2) pool.push('scorpion', 'mummy');
          if (state.floor >= 3) pool.push('cobra');
          if (state.floor >= 4) pool.push('falcon');
          type = pool[Math.floor(Math.random() * pool.length)];
        }

        spawnEnemy(type, ex, ez);
      }

      for (let i = 0; i < 3; i++) spawnCrystalOnIsland(); // 每層 3 顆學習水晶

      updateHUD();
      showBanner(isBossFloor ? `⚠️ 第 ${state.floor} 層：BOSS 降臨！` : `第 ${state.floor} 層：${biome.name}`);
      placePropDecor(); // 本關小浮島/路口旁擺放 GLB 造型物件（範本未載完時為空，載完會自動補擺）
    }

    // 清空浮島怪物後開啟過關路口：光環亮起、光束升起
    function activatePortal() {
      if (!portal || portal.active) return;
      portal.active = true;
      portal.discMat.color.setHex(0x00f5d4);
      portal.discMat.emissive.setHex(0x00a896);
      portal.ringMat.emissive.setHex(0x664d03);
      portal.beamMat.opacity = 0.22;
      showBanner('✨ 過關路口已開啟！走進光環前往下一層 ✨');
    }

    function spawnEnemy(type, x, z) {
      const group = new THREE.Group();
      let hp = 45 + state.floor * 12;
      let speed = 0.055;
      let radius = 0.65;
      let wingL = null, wingR = null, animPart = null; // 特殊怪動畫零件（飛鷹翅膀/眼鏡蛇頭/蠍尾/木乃伊本體）
      let beanBody = null, beanArmL = null, beanArmR = null; // 糖豆人豆身（搖晃走路動畫用）

      // 方塊零件快捷建立（新怪物造型共用）
      function box(parent, w, h, d, color, x, y, z, emissive = 0x000000) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMat(color, emissive));
        m.position.set(x, y, z);
        m.castShadow = true;
        parent.add(m);
        return m;
      }

      // 糖豆人豆身產生器（參考 word-defense-tower.html 果凍怪 + Fall Guys）：膠囊豆身、黑橢圓眼、短手短腳、亮面材質
      function makeBean(color, emissive = 0x000000, size = 1, arms = true, eyeColor = 0x141428, eyeEmissive = 0x000000) {
        const outer = new THREE.Group();
        outer.scale.setScalar(size);
        const bodyG = new THREE.Group();
        outer.add(bodyG);
        const mat = new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.35, metalness: 0.05 });
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.52, 0.75, 6, 16), mat);
        body.position.y = 0.98;
        body.castShadow = true;
        bodyG.add(body);
        const belly = new THREE.Mesh(
          new THREE.SphereGeometry(0.34, 14, 12),
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, transparent: true, opacity: 0.85 })
        );
        belly.scale.set(1, 0.85, 0.55);
        belly.position.set(0, 0.82, 0.36);
        bodyG.add(belly);
        const eyeMat = new THREE.MeshStandardMaterial({ color: eyeColor, emissive: eyeEmissive, roughness: 0.25 });
        const hiMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        for (const side of [-1, 1]) { // 黑橢圓眼 + 白高光點
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), eyeMat);
          eye.scale.set(1, 1.6, 0.55);
          eye.position.set(0.19 * side, 1.3, 0.5);
          bodyG.add(eye);
          const hi = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), hiMat);
          hi.position.set(0.16 * side, 1.38, 0.56);
          bodyG.add(hi);
        }
        function makeArm(side) {
          const pivot = new THREE.Group();
          pivot.position.set(0.5 * side, 1.08, 0);
          pivot.rotation.z = 0.35 * side;
          const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.3, 4, 10), mat);
          arm.position.y = -0.28;
          arm.castShadow = true;
          pivot.add(arm);
          bodyG.add(pivot);
          return pivot;
        }
        const armL = arms ? makeArm(-1) : null;
        const armR = arms ? makeArm(1) : null;
        for (const side of [-1, 1]) { // 短腳（前後朝向的膠囊）
          const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.22, 4, 10), mat);
          foot.rotation.x = Math.PI / 2;
          foot.position.set(0.22 * side, 0.13, 0.1);
          foot.castShadow = true;
          bodyG.add(foot);
        }
        return { group: outer, bodyG, armL, armR };
      }

      // 史萊姆造型產生器：果凍圓身（半透明外層+內核）+ 眼睛/嘴巴/腮紅，取代原本的圓球與柱體
      function makeSlime(color, coreColor, emissive = 0x000000) {
        const g = new THREE.Group();
        const bodyMat = toonMat(color, emissive);
        bodyMat.transparent = true;
        bodyMat.opacity = 0.82;
        const body = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 14), bodyMat);
        body.scale.set(1.12, 0.85, 1.12);
        body.position.y = 0.54;
        body.castShadow = true;
        g.add(body);
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), toonMat(coreColor, emissive));
        core.scale.set(1, 0.8, 1);
        core.position.set(0, 0.44, 0.16);
        g.add(core);
        const skirt = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.13, 8, 20), toonMat(color, emissive));
        skirt.rotation.x = Math.PI / 2;
        skirt.position.y = 0.14;
        skirt.scale.set(1.12, 1.12, 1);
        skirt.castShadow = true;
        g.add(skirt);
        for (const side of [-1, 1]) { // 眼睛白+瞳孔、粉腮紅
          box(g, 0.16, 0.2, 0.08, 0xffffff, 0.22 * side, 0.66, 0.62);
          box(g, 0.08, 0.11, 0.04, 0x241409, 0.22 * side, 0.66, 0.68);
          box(g, 0.16, 0.09, 0.05, 0xff8fab, 0.4 * side, 0.5, 0.54);
        }
        box(g, 0.2, 0.06, 0.05, 0x5c374c, 0, 0.45, 0.67); // 嘴巴
        const shine = box(g, 0.18, 0.07, 0.04, 0xffffff, -0.3, 0.88, 0.46);
        shine.rotation.z = 0.5;
        return g;
      }

      if (type === 'slime') {
        // 史萊姆：橘色糖豆豆 + 頭頂果凍帽（史萊姆身分），擠壓搖晃
        const bean = makeBean(0xf77f00, 0x442200);
        group.add(bean.group);
        beanBody = bean.bodyG; beanArmL = bean.armL; beanArmR = bean.armR;
        animPart = bean.group;
        const capMat = toonMat(0xffb703, 0x442200);
        capMat.transparent = true;
        capMat.opacity = 0.55;
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 12), capMat);
        cap.scale.set(1, 0.55, 1);
        cap.position.y = 1.66;
        cap.castShadow = true;
        bean.bodyG.add(cap);
        const drop = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), capMat);
        drop.scale.set(1, 1.3, 1);
        drop.position.set(0.18, 1.98, 0.05);
        bean.bodyG.add(drop);
        speed = 0.06;
      } else if (type === 'cactus') {
        // 仙人掌怪：綠色糖豆豆 + 頭頂小花與小芽球
        const bean = makeBean(0x40916c, 0x0b3d2e);
        group.add(bean.group);
        beanBody = bean.bodyG; beanArmL = bean.armL; beanArmR = bean.armR;
        animPart = bean.group;
        box(bean.bodyG, 0.26, 0.2, 0.26, 0xff8fab, 0.2, 1.9, 0.06, 0x66002b); // 小花
        box(bean.bodyG, 0.13, 0.12, 0.13, 0xffd60a, 0.2, 2.03, 0.06);
        for (const side of [-1, 1]) {
          const bud = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), toonMat(0x52b788));
          bud.scale.set(0.85, 1.3, 0.85);
          bud.position.set(0.46 * side, 1.72, 0);
          bud.castShadow = true;
          bean.bodyG.add(bud);
        }
        hp = 60 + state.floor * 15;
        speed = 0.072;
      } else if (type === 'boss') {
        // BOSS 法老魔像：巨型方塊身體 + 金冠 + 紅眼，每 10 層一隻（非糖豆造型）
        const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 3.2, 2.0), toonMat(0x5a189a));
        body.position.y = 1.85;
        body.castShadow = true;
        group.add(body);
        const base = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.55, 2.5), toonMat(0x9c6644));
        base.position.y = 0.28;
        base.castShadow = true;
        group.add(base);
        const chest = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.1, 0.25), toonMat(0xffbe0b, 0x664d03));
        chest.position.set(0, 2.3, 1.05);
        group.add(chest);
        const headB = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.05, 1.35), toonMat(0xf77f00));
        headB.position.y = 3.95;
        headB.castShadow = true;
        group.add(headB);
        for (const ex of [-0.32, 0.32]) { // 紅眼睛在正面 (+Z)
          const eye = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.08), toonMat(0xff2e4d, 0x8f0f2a));
          eye.position.set(ex, 4.05, 0.7);
          group.add(eye);
        }
        const crown = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.1, 4), toonMat(0xffbe0b, 0x664d03));
        crown.position.y = 4.95;
        crown.rotation.y = Math.PI / 4;
        crown.castShadow = true;
        group.add(crown);
        for (const side of [-1, 1]) { // 巨臂 + 金拳
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.3, 0.62), toonMat(0x3c096c));
          arm.position.set(1.38 * side, 1.85, 0);
          arm.castShadow = true;
          group.add(arm);
          const fist = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.8), toonMat(0xffbe0b, 0x443300));
          fist.position.set(1.38 * side, 0.75, 0);
          fist.castShadow = true;
          group.add(fist);
        }
        hp = 500 + state.floor * 70; // 第10層 1200、第20層 1900
        speed = 0.045;
        radius = 1.45;
      } else if (type === 'scorpion') {
        // 沙蠍：扁身 + 雙鉗 + 六足 + 高舉的毒尾（非糖豆造型，尾巴會左右搖擺）
        const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62, 0), toonMat(0xd4a373));
        body.scale.set(1.05, 0.55, 1.5);
        body.position.y = 0.45;
        body.castShadow = true;
        group.add(body);
        box(group, 0.7, 0.45, 0.5, 0xb08968, 0, 0.5, 0.78); // 頭
        box(group, 0.12, 0.12, 0.06, 0xff2e4d, -0.18, 0.6, 1.05, 0x8f0f2a);
        box(group, 0.12, 0.12, 0.06, 0xff2e4d, 0.18, 0.6, 1.05, 0x8f0f2a);
        for (const side of [-1, 1]) {
          const claw = box(group, 0.55, 0.28, 0.3, 0xe76f51, 0.58 * side, 0.45, 1.08);
          claw.rotation.y = -0.5 * side;
          const pincer = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 6), toonMat(0xffe5b4));
          pincer.position.set(0.82 * side, 0.45, 1.38);
          pincer.rotation.x = Math.PI / 2;
          pincer.castShadow = true;
          group.add(pincer);
          for (let j = 0; j < 3; j++) {
            const leg = box(group, 0.52, 0.12, 0.16, 0x8c5a32, 0.68 * side, 0.28, 0.45 - j * 0.4);
            leg.rotation.y = 0.55 * side;
          }
        }
        animPart = new THREE.Group(); // 尾巴樞軸
        animPart.position.set(0, 0.55, -0.72);
        group.add(animPart);
        const t1 = box(animPart, 0.3, 0.3, 0.55, 0xb08968, 0, 0.18, -0.28);
        t1.rotation.x = -0.5;
        box(animPart, 0.26, 0.5, 0.28, 0xd4a373, 0, 0.58, -0.52);
        const sting = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 6), toonMat(0x343a40, 0x000000));
        sting.position.set(0, 0.95, -0.42);
        sting.rotation.x = 2.4; // 毒刺朝前下方
        sting.castShadow = true;
        animPart.add(sting);
        hp = 40 + state.floor * 10;
        speed = 0.085; // 快速近戰
        radius = 0.62;
      } else if (type === 'mummy') {
        // 木乃伊：繃帶方塊人，雙臂直直向前（非糖豆造型），緩慢走路上下浮動
        animPart = new THREE.Group();
        group.add(animPart);
        box(animPart, 0.3, 0.75, 0.34, 0xe9e5da, -0.18, 0.38, 0);
        box(animPart, 0.3, 0.75, 0.34, 0xe9e5da, 0.18, 0.38, 0);
        box(animPart, 0.32, 0.16, 0.44, 0x6c757d, -0.18, 0.08, 0.05);
        box(animPart, 0.32, 0.16, 0.44, 0x6c757d, 0.18, 0.08, 0.05);
        box(animPart, 0.8, 0.85, 0.45, 0xf1faee, 0, 1.18, 0); // 躯幹
        for (let i = 0; i < 3; i++) { // 繃帶橫紋
          const band = box(animPart, 0.84, 0.16, 0.49, 0xadb5bd, 0, 0.95 + i * 0.28, 0);
          band.rotation.z = (i % 2 === 0 ? 0.06 : -0.06);
        }
        box(animPart, 0.62, 0.62, 0.62, 0xf8f9fa, 0, 1.92, 0); // 頭
        box(animPart, 0.66, 0.14, 0.66, 0xadb5bd, 0, 2.08, 0); // 頭繃帶
        box(animPart, 0.11, 0.11, 0.05, 0x00f5d4, -0.15, 1.95, 0.32, 0x00796b);
        box(animPart, 0.11, 0.11, 0.05, 0x00f5d4, 0.15, 1.95, 0.32, 0x00796b);
        box(animPart, 0.22, 0.07, 0.05, 0x343a40, 0, 1.78, 0.32);
        for (const side of [-1, 1]) { // 雙臂向前直伸
          box(animPart, 0.24, 0.24, 0.85, 0xe9e5da, 0.52 * side, 1.42, 0.38);
          box(animPart, 0.27, 0.27, 0.3, 0xdee2e6, 0.52 * side, 1.42, 0.85);
        }
        hp = 75 + state.floor * 18; // 坦型
        speed = 0.052;
        radius = 0.65;
      } else if (type === 'cobra') {
        // 眼鏡蛇：盤起的蛇身 + 橙紅頭罩 + 金眼（非糖豆造型），遠程毒液法球，頭部會左右搖晃
        const coil1 = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.27, 8, 18), toonMat(0x2a9d8f));
        coil1.rotation.x = Math.PI / 2;
        coil1.position.y = 0.27;
        coil1.castShadow = true;
        group.add(coil1);
        const coil2 = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.22, 8, 16), toonMat(0x40916c));
        coil2.rotation.x = Math.PI / 2;
        coil2.position.y = 0.62;
        coil2.castShadow = true;
        group.add(coil2);
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 1.15, 10), toonMat(0x52b788));
        neck.position.y = 1.25;
        neck.castShadow = true;
        group.add(neck);
        animPart = new THREE.Group(); // 頭部樞軸（搖晃動畫）
        animPart.position.set(0, 1.75, 0);
        group.add(animPart);
        box(animPart, 1.15, 1.1, 0.18, 0xe76f51, 0, 0.38, -0.22); // 頭罩
        box(animPart, 0.55, 0.65, 0.06, 0xffd60a, 0, 0.4, -0.1);  // 頭罩金紋
        box(animPart, 0.58, 0.5, 0.62, 0x52b788, 0, 0.42, 0.08);  // 頭
        box(animPart, 0.4, 0.25, 0.3, 0x40916c, 0, 0.3, 0.42);    // 口鼻
        box(animPart, 0.11, 0.11, 0.05, 0xffd60a, -0.16, 0.52, 0.4, 0x664d03);
        box(animPart, 0.11, 0.11, 0.05, 0xffd60a, 0.16, 0.52, 0.4, 0x664d03);
        box(animPart, 0.09, 0.05, 0.42, 0xef476f, 0, 0.26, 0.66); // 紅信子
        hp = 55 + state.floor * 13;
        speed = 0.042; // 遠程慢速
        radius = 0.6;
      } else if (type === 'falcon') {
        // 飛鷹：水平鳥身 + 綠翼撲動（非糖豆造型），俯衝近戰，可飛越障礙物
        box(group, 0.65, 0.5, 1.35, 0xffbe0b, 0, 1.55, 0);       // 身體
        box(group, 0.5, 0.2, 1.1, 0xfff3b0, 0, 1.34, 0.05);     // 腹部
        box(group, 0.5, 0.5, 0.55, 0xf77f00, 0, 1.72, 0.78);    // 頭
        const beak = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 6), toonMat(0xe76f51));
        beak.position.set(0, 1.68, 1.28);
        beak.rotation.x = Math.PI / 2;
        beak.castShadow = true;
        group.add(beak);
        box(group, 0.11, 0.11, 0.05, 0x241409, -0.13, 1.8, 1.06);
        box(group, 0.11, 0.11, 0.05, 0x241409, 0.13, 1.8, 1.06);
        const tail = box(group, 0.7, 0.1, 0.55, 0xe76f51, 0, 1.5, -0.92);
        tail.rotation.x = -0.25;
        wingL = new THREE.Group();
        wingL.position.set(-0.28, 1.72, 0);
        box(wingL, 1.5, 0.1, 0.6, 0x2a9d8f, -0.78, 0, 0);
        box(wingL, 0.7, 0.09, 0.45, 0x264653, -1.6, 0, -0.05);
        group.add(wingL);
        wingR = new THREE.Group();
        wingR.position.set(0.28, 1.72, 0);
        box(wingR, 1.5, 0.1, 0.6, 0x2a9d8f, 0.78, 0, 0);
        box(wingR, 0.7, 0.09, 0.45, 0x264653, 1.6, 0, -0.05);
        group.add(wingR);
        hp = 35 + state.floor * 9;
        speed = 0.095; // 最快近戰（會飛）
        radius = 0.55;
      } else {
        // 法老守衛：紫色方塊身體 + 金冠 (遠程法球，非糖豆造型)
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.7, 0.9), toonMat(0x7209b7));
        body.position.y = 0.85;
        body.castShadow = true;
        group.add(body);
        const crown = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.6, 4), toonMat(0xffbe0b));
        crown.position.y = 1.95;
        group.add(crown);
        hp = 55 + state.floor * 14;
        speed = 0.035;
      }

      // 速度隨關卡成長：每層 +5%，上限 +60%
      speed *= 1 + Math.min(0.6, (state.floor - 1) * 0.05);

      group.position.set(x, 0, z);
      worldGroup.add(group);
      enemies.push({
        type,
        mesh: group,
        hp,
        maxHp: hp,
        speed,
        radius,
        shootTimer: 60 + Math.floor(Math.random() * 60),
        burstTimer: 180 + Math.floor(Math.random() * 120), // BOSS 放射彈幕冷卻（其他怪不用）
        wingL, wingR, animPart, // 特殊怪動畫零件，無此造型的怪為 null
        beanBody, beanArmL, beanArmR, // 糖豆人身／手臂（搖晃走路動畫）
        hitFlash: 0
      });
    }

    // 造型物件：christmas 資料夾 GLB（參考 threejs-space-runner 的載入/正規化方式），擺到小浮島與過關路口旁（純視覺無碰撞）
    const CHRISTMAS_PROPS = [
      { f: 'christmas/tiny_planet_friends_3d-pine-tree-3146.glb', h: 2.0 },
      { f: 'characters/u_tt01jp30jo-snowman-4528.glb', h: 1.4 },
      { f: 'christmas/junikastudio-gift-157.glb', h: 1.0 },
      { f: 'christmas/gino_48-christmas-ball-3176.glb', h: 1.1 },
      { f: 'christmas/tiny_planet_friends_3d-star-3034.glb', h: 1.2 },
      { f: 'christmas/tiny_planet_friends_3d-bell-3049.glb', h: 1.2 },
      { f: 'christmas/arkiweez-candycane-5975.glb', h: 1.4 },
      { f: 'characters/eiacreations-gingerbread-man-6985.glb', h: 1.3 },
      { f: 'characters/pixellabs-cute-penguin-5764.glb', h: 1.2 },
      { f: 'characters/lazarosv-santa-3183.glb', h: 1.9 },
      { f: 'christmas/tiny_planet_friends_3d-sleigh-3076.glb', h: 1.4 },
      { f: 'christmas/tiny_planet_friends_3d-sock-3078.glb', h: 1.2 }
    ];

    function placePropDecor() {
      while (propGroup.children.length) propGroup.remove(propGroup.children[0]);
      if (!propTemplates.length) return;
      const pick = () => propTemplates[Math.floor(Math.random() * propTemplates.length)];
      for (const s of currentSatellites) {
        if (Math.random() < 0.25) continue; // 少數小島留空
        const holder = pick().clone(true);
        const sc = THREE.MathUtils.clamp(s.r / 2.2, 0.55, 1.7);
        holder.scale.setScalar(sc);
        holder.position.set(s.x, s.y, s.z);
        holder.rotation.y = Math.random() * Math.PI * 2;
        propGroup.add(holder);
      }
      if (portal) { // 禮物造型放在過關路口旁（朝島中心偏移）
        const gift = pick().clone(true);
        gift.scale.setScalar(0.9);
        const pd = Math.hypot(portal.x, portal.z) || 1;
        gift.position.set(portal.x - portal.x / pd * 2.4, 0, portal.z - portal.z / pd * 2.4);
        gift.rotation.y = Math.random() * Math.PI * 2;
        propGroup.add(gift);
      }
    }

    {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      let pending = CHRISTMAS_PROPS.length;
      const done = () => { if (--pending <= 0) placePropDecor(); };
      for (const def of CHRISTMAS_PROPS) {
        loader.load(def.f, (gltf) => {
          const model = gltf.scene;
          const bb = new THREE.Box3().setFromObject(model);
          const size = bb.getSize(new THREE.Vector3());
          model.scale.setScalar(def.h / (size.y || 1)); // 正規化到目標高度
          const sb = new THREE.Box3().setFromObject(model);
          const ctr = sb.getCenter(new THREE.Vector3());
          model.position.set(-ctr.x, -sb.min.y, -ctr.z); // 置中貼地
          const holder = new THREE.Group();
          holder.add(model);
          propTemplates.push(holder);
          done();
        }, undefined, () => done()); // 載入失敗就用原本程式化裝飾（不報錯）
      }
    }

    // 6b. 學習水晶答題（單字來自 document/grade3~7.json，依樓層輪替年級；載入失敗用內建備用字表）
    const FALLBACK_WORDS = [
      { word: 'apple', chinese: '蘋果', phonetic: '/ˈæp.əl/', pos: 'n.', sentence: 'I eat an apple every day.', grade: 3 },
      { word: 'pencil', chinese: '鉛筆', phonetic: '/ˈpen.səl/', pos: 'n.', sentence: 'The pencil is long.', grade: 3 },
      { word: 'sky', chinese: '天空', phonetic: '/skaɪ/', pos: 'n.', sentence: 'The color of the sky is blue.', grade: 3 },
      { word: 'dog', chinese: '狗', phonetic: '/dɒɡ/', pos: 'n.', sentence: 'I have a dog and a cat.', grade: 3 },
      { word: 'book', chinese: '書', phonetic: '/bʊk/', pos: 'n.', sentence: 'This book is interesting.', grade: 4 },
      { word: 'water', chinese: '水', phonetic: '/ˈwɔː.tər/', pos: 'n.', sentence: 'I drink water every day.', grade: 4 },
      { word: 'friend', chinese: '朋友', phonetic: '/frend/', pos: 'n.', sentence: 'He is my best friend.', grade: 5 },
      { word: 'mountain', chinese: '山', phonetic: '/ˈmaʊn.tɪn/', pos: 'n.', sentence: 'The mountain is very high.', grade: 5 },
      { word: 'island', chinese: '島', phonetic: '/ˈaɪ.lənd/', pos: 'n.', sentence: 'We live on an island.', grade: 6 },
      { word: 'crystal', chinese: '水晶', phonetic: '/ˈkrɪs.təl/', pos: 'n.', sentence: 'The crystal is blue.', grade: 6 },
      { word: 'adventure', chinese: '冒險', phonetic: '/ədˈven.tʃər/', pos: 'n.', sentence: 'This adventure is exciting.', grade: 7 },
      { word: 'beautiful', chinese: '美麗的', phonetic: '/ˈbjuː.tɪ.fəl/', pos: 'adj.', sentence: 'The island is beautiful.', grade: 7 }
    ];
    let wordPool = FALLBACK_WORDS;
    let learnData = {}; // grade -> parsed json（document/gradeN.json）
    let quizGrade = 3, quizWeek = 1; // 開始畫面選定的範圍（預設三年級第 1 週）

    function populateWeekSelect() {
      const sel = document.getElementById('sel-week');
      const g = learnData[quizGrade];
      let weeks = [];
      if (g && Array.isArray(g.weeks) && g.weeks.length) {
        weeks = [...g.weeks].sort((a, b) => a.week - b.week).map(w => ({
          value: w.week,
          label: w.weekLabel || `第 ${w.week} 週`
        }));
      } else {
        const ws = [...new Set(wordPool.filter(w => w.grade === quizGrade).map(w => w.week || 1))].sort((a, b) => a - b);
        weeks = (ws.length ? ws : [1]).map(w => ({ value: w, label: `第 ${w} 週` }));
      }
      sel.innerHTML = '';
      weeks.forEach(wk => {
        const opt = document.createElement('option');
        opt.value = String(wk.value);
        opt.textContent = wk.label;
        sel.appendChild(opt);
      });
      if (!weeks.some(w => w.value === quizWeek)) quizWeek = weeks.length ? weeks[0].value : 1;
      sel.value = String(quizWeek);
    }

    Promise.all([3, 4, 5, 6, 7].map(g =>
      fetch(`document/grade${g}.json`).then(r => r.ok ? r.json() : null).catch(() => null)
    )).then(datas => {
      const all = [];
      datas.forEach((d, i) => {
        const grade = i + 3;
        if (!d || !Array.isArray(d.weeks)) return;
        learnData[grade] = d;
        d.weeks.forEach(w => (w.content || []).forEach(c => {
          if (c && c.word && c.chinese) all.push({ ...c, grade, week: w.week });
        }));
      });
      if (all.length) wordPool = all;
      populateWeekSelect();
    });

    // 開始畫面：選年級/週次後開始（開始前遊戲暫停）
    state.paused = true;
    const selGradeEl = document.getElementById('sel-grade');
    const selWeekEl = document.getElementById('sel-week');
    selGradeEl.addEventListener('change', () => {
      quizGrade = parseInt(selGradeEl.value, 10) || 3;
      populateWeekSelect();
    });
    selWeekEl.addEventListener('change', () => {
      quizWeek = parseInt(selWeekEl.value, 10) || 1;
    });
    document.getElementById('btn-start').addEventListener('click', () => {
      quizGrade = parseInt(selGradeEl.value, 10) || 3;
      quizWeek = parseInt(selWeekEl.value, 10) || 1;
      document.getElementById('start-overlay').classList.remove('active');
      state.paused = false;
    });
    populateWeekSelect();

    let quizWord = null;
    let quizCrystal = null;

    function openQuiz(entry) {
      state.paused = true;
      quizCrystal = entry;
      const grade = quizGrade;
      const gradePool = wordPool.filter(w => w.grade === grade);
      const weekPool = gradePool.filter(w => w.week === quizWeek);
      const pool = weekPool.length ? weekPool : (gradePool.length ? gradePool : wordPool);
      quizWord = pool[Math.floor(Math.random() * pool.length)];
      document.getElementById('quiz-chinese').textContent = quizWord.chinese;
      document.getElementById('quiz-meta').textContent =
        `${quizWord.phonetic || ''} ${quizWord.pos || ''} · ${grade} 年級 · 第 ${quizWeek} 週`.trim();
      const safeWord = quizWord.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      document.getElementById('quiz-sentence').textContent = quizWord.sentence
        ? quizWord.sentence.replace(new RegExp(safeWord, 'i'), '_____')
        : '—';
      const input = document.getElementById('quiz-input');
      input.value = '';
      document.getElementById('quiz-feedback').textContent = '';
      document.getElementById('quiz-overlay').classList.add('active');
      input.focus();
    }

    function closeQuiz() {
      document.getElementById('quiz-overlay').classList.remove('active');
      state.paused = false;
      if (quizCrystal) {
        const idx = crystals.indexOf(quizCrystal);
        if (idx >= 0) crystals.splice(idx, 1);
        worldGroup.remove(quizCrystal.group);
        quizCrystal = null;
      }
      quizWord = null;
      updateHUD();
    }

    function submitQuiz() {
      if (!quizWord) return;
      const ans = document.getElementById('quiz-input').value.trim().toLowerCase();
      if (ans === quizWord.word.trim().toLowerCase()) {
        state.crystalsCollected += 1;
        state.atk += 3;
        state.hp = Math.min(state.maxHp, state.hp + 20);
        closeQuiz();
        showBanner('💎 答對了！回復 20 生命、攻擊力 +3');
        updateHUD();
      } else {
        document.getElementById('quiz-feedback').textContent =
          `再想想！提示：第一個字母是 ${quizWord.word[0].toUpperCase()}${quizWord.phonetic ? ' · ' + quizWord.phonetic : ''}`;
        document.getElementById('quiz-input').select();
      }
    }

    document.getElementById('quiz-submit').addEventListener('click', submitQuiz);
    document.getElementById('quiz-skip').addEventListener('click', () => {
      if (!quizWord) return;
      const w = quizWord;
      closeQuiz();
      showBanner(`正確答案：${w.word}（${w.chinese}）`);
    });
    document.getElementById('quiz-input').addEventListener('keydown', (e) => {
      if (e.code === 'Enter') submitQuiz();
      e.stopPropagation();
    });

    // 6. 輸入控制 (鍵盤 + 滑鼠瞄準射擊)
    const keys = {};
    let shootCooldown = 0; // 空白鍵連續射擊間隔（幀）
    window.addEventListener('keydown', e => {
      keys[e.code] = true;
      if (e.code === 'Space') e.preventDefault(); // 避免空白鍵捲動頁面/觸發按鈕
      // 強化三選一用鍵盤選：數字鍵 1/2/3 直接選，左右方向鍵移動選取，Enter 確認
      if (state.paused && upgradeOptions.length) {
        if (e.code === 'Digit1' || e.code === 'Numpad1') applyUpgrade(0);
        else if (e.code === 'Digit2' || e.code === 'Numpad2') applyUpgrade(1);
        else if (e.code === 'Digit3' || e.code === 'Numpad3') applyUpgrade(2);
        else if (e.code === 'ArrowLeft') selectUpgrade(upgradeSel - 1);
        else if (e.code === 'ArrowRight') selectUpgrade(upgradeSel + 1);
        else if (e.code === 'Enter' || e.code === 'NumpadEnter') applyUpgrade(upgradeSel);
        return;
      }
      if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat && !state.paused && !state.gameOver && state.dashCooldown <= 0) {
        state.dashTimer = state.dashDuration;
        state.invulnTimer = state.dashDuration + 6;
        state.dashCooldown = 55;
      }
    });
    window.addEventListener('keyup', e => { keys[e.code] = false; });

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    // 3D 視角控制：右鍵/中鍵拖曳環繞旋轉、滾輪縮放、R 重置（球座標圍繞玩家）
    let camYaw = 0;
    let camPitch = 0.82;
    let camDist = 24;
    let orbiting = false;
    let orbitLastX = 0, orbitLastY = 0;
    const CAM_DEFAULT = { yaw: 0, pitch: 0.82, dist: 24 };

    window.addEventListener('pointermove', e => {
      mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
      if (orbiting) {
        camYaw -= (e.clientX - orbitLastX) * 0.005;
        camPitch = THREE.MathUtils.clamp(camPitch + (e.clientY - orbitLastY) * 0.005, 0.18, 1.35);
        orbitLastX = e.clientX;
        orbitLastY = e.clientY;
      }
    });

    window.addEventListener('pointerdown', e => {
      if (e.button === 2 || e.button === 1) {
        orbiting = true;
        orbitLastX = e.clientX;
        orbitLastY = e.clientY;
        e.preventDefault();
        return;
      }
      if (e.button !== 0 || state.paused || state.gameOver) return;
      fireCrescentWave();
    });

    window.addEventListener('pointerup', e => {
      if (e.button === 2 || e.button === 1) orbiting = false;
    });
    window.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('wheel', e => {
      camDist = THREE.MathUtils.clamp(camDist + e.deltaY * 0.03, 9, 60);
    }, { passive: true });
    window.addEventListener('keydown', e => {
      if (e.code === 'KeyR') {
        camYaw = CAM_DEFAULT.yaw;
        camPitch = CAM_DEFAULT.pitch;
        camDist = CAM_DEFAULT.dist;
      }
    });

    function getAimDirection() {
      raycaster.setFromCamera(mouse, camera);
      const target = new THREE.Vector3();
      raycaster.ray.intersectPlane(groundPlane, target);
      if (!target) return new THREE.Vector3(0, 0, 1);
      const dir = target.sub(playerGroup.position);
      dir.y = 0;
      if (dir.lengthSq() < 0.001) return new THREE.Vector3(0, 0, 1);
      return dir.normalize();
    }

    function fireCrescentWave() {
      // 由人物正前方發射：基準方向 = 角色朝向（rotation.y，跟著移動方向），不再用滑鼠瞄準
      const baseAngle = playerGroup.rotation.y;
      const count = state.projectileCount;
      const spread = 0.22;

      for (let i = 0; i < count; i++) {
        const offset = (i - (count - 1) / 2) * spread;
        const ang = baseAngle + offset;
        const dir = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));

        const wave = new THREE.Mesh(
          new THREE.TorusGeometry(0.55 * state.projectileScale, 0.12 * state.projectileScale, 6, 12, Math.PI),
          toonMat(0xfff3b0, 0xffb703)
        );
        wave.rotation.x = Math.PI / 2;
        wave.rotation.z = -ang + Math.PI / 2;
        // 出生點在人物身前 1 單位處，看起來從刀刃方向發出
        wave.position.set(
          playerGroup.position.x + dir.x * 1.0,
          0.9,
          playerGroup.position.z + dir.z * 1.0
        );
        scene.add(wave);

        projectiles.push({
          mesh: wave,
          dir,
          speed: 0.36,
          life: 45,
          radius: 0.65 * state.projectileScale,
          hitSet: new Set()
        });
      }
    }

    // 7. 三選一能力強化視窗邏輯（滑鼠點擊或鍵盤 1/2/3、方向鍵+Enter 都可選）
    let upgradeOptions = [];
    let upgradeSel = 1;

    function selectUpgrade(idx) {
      if (!upgradeOptions.length) return;
      const n = upgradeOptions.length;
      upgradeSel = ((idx % n) + n) % n;
      document.querySelectorAll('#cards-container .card').forEach((el, i) => {
        el.classList.toggle('selected', i === upgradeSel);
      });
    }

    function applyUpgrade(idx) {
      const relic = upgradeOptions[idx];
      if (!relic) return;
      upgradeOptions = []; // 先清空避免按鍵連打重複套用
      relic.apply();
      state.relics.push(relic);
      state.floor += 1;
      state.paused = false;
      document.getElementById('upgrade-overlay').classList.remove('active');
      generateLevel();
    }

    function openUpgradeModal() {
      state.paused = true;
      const container = document.getElementById('cards-container');
      container.innerHTML = '';

      const shuffled = [...relicPool].sort(() => Math.random() - 0.5).slice(0, 3);
      upgradeOptions = shuffled;
      shuffled.forEach((relic, idx) => {
        const card = document.createElement('div');
        card.className = 'card';
        card.innerHTML = `
          <div class="card-icon">${relic.icon}</div>
          <div class="card-title">${relic.title}</div>
          <div class="card-desc">${relic.desc}</div>
          <div><span class="card-key">⌨ ${idx + 1}</span></div>
        `;
        card.addEventListener('click', () => applyUpgrade(idx));
        card.addEventListener('mouseenter', () => selectUpgrade(idx));
        container.appendChild(card);
      });

      document.getElementById('upgrade-overlay').classList.add('active');
      selectUpgrade(1); // 預設選中間卡
    }

    function triggerGameOver(reason = '') {
      state.gameOver = true;
      document.getElementById('gameover-stats').textContent =
        `${reason ? reason + '，' : ''}你在第 ${state.floor} 層倒下了，共擊敗 ${state.kills} 名沙漠怪物，收集 ${state.relics.length} 件遺物，答對 ${state.crystalsCollected} 顆學習水晶。`;
      document.getElementById('gameover-overlay').classList.add('active');
    }

    document.getElementById('btn-restart').addEventListener('click', () => {
      state.floor = 1;
      state.kills = 0;
      state.hp = 100;
      state.maxHp = 100;
      state.atk = 25;
      state.moveSpeed = 0.16;
      state.projectileCount = 1;
      state.projectileScale = 1.0;
      state.lifesteal = 0;
      state.dashDuration = 14;
      state.relics = [];
      state.crystalsCollected = 0;
      state.paused = false;
      state.gameOver = false;
      document.getElementById('gameover-overlay').classList.remove('active');
      generateLevel();
    });

    // 8. 碰撞修正輔助
    function resolveCircleObstacles(pos, entityRadius, clampEdge = true, ignoreObstacles = false) {
      // 限制在不規則浮島邊界內：上限隨該角度的島半徑變化（主島單一連通，外圍小島在 90×90 內）
      // 玩家傳 clampEdge=false：不夾住，超出島緣由主迴圈判定掉界死亡
      const ang2 = Math.atan2(pos.z, pos.x);
      const maxR = islandRadiusAt(ang2) - entityRadius - 0.3;
      const dist = Math.hypot(pos.x, pos.z);
      if (clampEdge && dist > maxR && dist > 0.001) {
        pos.x = (pos.x / dist) * maxR;
        pos.z = (pos.z / dist) * maxR;
      }
      // 推離金字塔與仙人掌障礙物（飛鷹會飛，略過推擠）
      for (const ob of ignoreObstacles ? [] : obstacles) {
        const dx = pos.x - ob.x;
        const dz = pos.z - ob.z;
        const minD = entityRadius + ob.r;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          pos.x = ob.x + (dx / d) * minD;
          pos.z = ob.z + (dz / d) * minD;
        }
      }
    }

    // 小地圖：整座浮島俯視圖（障礙物、紅點怪物、青色光環路口、金色箭頭玩家）
    function drawMinimap() {
      const cv = document.getElementById('minimap');
      if (!cv) return;
      const ctx = cv.getContext('2d');
      const S = cv.width, c = S / 2;
      const scale = (c - 4) / (state.islandMaxRadius || state.islandRadius);
      ctx.clearRect(0, 0, S, S);
      // 畫不規則島嶼輪廓（與場景同一組邊界半徑），不再是正圓
      ctx.beginPath();
      for (let i = 0; i < 48; i++) {
        const a = i / 48 * Math.PI * 2;
        const rr = islandRadiusAt(a) * scale;
        const mx = c + Math.cos(a) * rr;
        const my = c + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(233, 196, 106, 0.9)';
      ctx.fill();
      ctx.strokeStyle = '#8c5a32';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(120, 72, 20, 0.75)';
      for (const ob of obstacles) ctx.fillRect(c + ob.x * scale - 1.5, c + ob.z * scale - 1.5, 3, 3);
      if (portal) {
        ctx.beginPath();
        ctx.arc(c + portal.x * scale, c + portal.z * scale, portal.active ? 5 : 4, 0, Math.PI * 2);
        ctx.fillStyle = portal.active ? '#00c9a7' : '#adb5bd';
        ctx.fill();
        ctx.strokeStyle = '#241409';
        ctx.stroke();
      }
      ctx.fillStyle = '#e63946';
      for (const en of enemies) {
        ctx.beginPath();
        ctx.arc(c + en.mesh.position.x * scale, c + en.mesh.position.z * scale, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#22d3ee'; // 學習水晶（青色點）
      for (const cr of crystals) {
        ctx.beginPath();
        ctx.arc(c + cr.group.position.x * scale, c + cr.group.position.z * scale, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      const px2 = c + playerGroup.position.x * scale;
      const py2 = c + playerGroup.position.z * scale;
      const dx2 = Math.sin(playerGroup.rotation.y), dz2 = Math.cos(playerGroup.rotation.y);
      ctx.beginPath();
      ctx.moveTo(px2 + dx2 * 8, py2 + dz2 * 8);
      ctx.lineTo(px2 - dx2 * 5 - dz2 * 4, py2 - dz2 * 5 + dx2 * 4);
      ctx.lineTo(px2 - dx2 * 5 + dz2 * 4, py2 - dz2 * 5 - dx2 * 4);
      ctx.closePath();
      ctx.fillStyle = '#ffd60a';
      ctx.fill();
      ctx.strokeStyle = '#241409';
      ctx.stroke();
      const coord = document.getElementById('minimap-coord');
      if (coord) coord.textContent = `浮島地圖 (${Math.round(playerGroup.position.x)}, ${Math.round(playerGroup.position.z)})`;
    }

    // 9. 遊戲主迴圈
    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    function animate() {
      requestAnimationFrame(animate);

      if (!state.paused && !state.gameOver) {
        // 玩家移動與朝向
        let moveX = 0, moveZ = 0;
        if (keys['KeyW'] || keys['ArrowUp']) moveZ -= 1;
        if (keys['KeyS'] || keys['ArrowDown']) moveZ += 1;
        if (keys['KeyA'] || keys['ArrowLeft']) moveX -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) moveX += 1;

        const moveVec = new THREE.Vector3(moveX, 0, moveZ);
        if (moveVec.lengthSq() > 0) moveVec.normalize();

        const curSpeed = state.dashTimer > 0 ? state.moveSpeed * 2.5 : state.moveSpeed;
        playerGroup.position.addScaledVector(moveVec, curSpeed);
        resolveCircleObstacles(playerGroup.position, 0.55, false);

        // 掉界死亡：玩家中心超出該角度的島緣半徑 -> 墜落並結束遊戲
        {
          const pAng = Math.atan2(playerGroup.position.z, playerGroup.position.x);
          if (Math.hypot(playerGroup.position.x, playerGroup.position.z) > islandRadiusAt(pAng)) {
            falling = true;
            triggerGameOver('你不慎掉落浮島邊緣');
          }
        }

        // 學習水晶：旋轉浮動，碰到就暫停並彈出答題卡
        for (const c of crystals) {
          c.crystal.rotation.y += 0.04;
          c.crystal.position.y = 1.35 + Math.sin(performance.now() * 0.003 + c.phase) * 0.18;
        }
        const touchedCrystal = crystals.find(c =>
          Math.hypot(playerGroup.position.x - c.group.position.x, playerGroup.position.z - c.group.position.z) < 1.5);
        if (touchedCrystal) openQuiz(touchedCrystal);

        // 人物朝移動方向：按方向鍵/WASD 往哪走就面對哪個方向，停下時保持最後朝向（射擊彈道仍由滑鼠瞄準決定）
        if (moveVec.lengthSq() > 0) {
          playerGroup.rotation.y = Math.atan2(moveVec.x, moveVec.z);
        }

        // 空白鍵射擊：按住 Space 連續發射（衝刺已改到 Shift）
        if (shootCooldown > 0) shootCooldown--;
        if (keys['Space'] && shootCooldown <= 0) {
          fireCrescentWave();
          shootCooldown = 12;
        }

        // 積木人物走路動畫：移動時手腳交替擺動，衝刺時步頻加快+前傾
        const isMoving = moveVec.lengthSq() > 0;
        if (isMoving) walkPhase += state.dashTimer > 0 ? 0.45 : 0.27;
        walkBlend = isMoving ? Math.min(1, walkBlend + 0.12) : Math.max(0, walkBlend - 0.07);
        const swing = Math.sin(walkPhase) * walkBlend;
        const idleSway = Math.sin(performance.now() * 0.005) * 0.06 * (1 - walkBlend);
        legL.rotation.x = swing * 0.95;
        legR.rotation.x = -swing * 0.95;
        armL.rotation.x = -swing * 0.8 + idleSway;
        armR.rotation.x = -0.35 - swing * 0.18 + idleSway; // 右手持刃微前舉
        playerBody.position.y = Math.abs(Math.cos(walkPhase)) * 0.09 * walkBlend
          + Math.sin(performance.now() * 0.003) * 0.02 * (1 - walkBlend);
        const targetLean = state.dashTimer > 0 ? 0.32 : (isMoving ? 0.1 : 0.02);
        playerBody.rotation.x += (targetLean - playerBody.rotation.x) * 0.15;

        // 衝刺與無敵閃爍冷卻
        if (state.dashTimer > 0) state.dashTimer--;
        if (state.dashCooldown > 0) state.dashCooldown--;
        if (state.invulnTimer > 0) {
          state.invulnTimer--;
          playerGroup.visible = Math.floor(state.invulnTimer / 2) % 2 === 0;
        } else {
          playerGroup.visible = true;
        }

        // 更新玩家光波投射物
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const p = projectiles[i];
          p.mesh.position.addScaledVector(p.dir, p.speed);
          p.life--;

          for (let j = enemies.length - 1; j >= 0; j--) {
            const en = enemies[j];
            if (p.hitSet.has(en)) continue;
            const dx = p.mesh.position.x - en.mesh.position.x;
            const dz = p.mesh.position.z - en.mesh.position.z;
            const hitR = p.radius + en.radius;
            if (dx * dx + dz * dz < hitR * hitR) {
              p.hitSet.add(en);
              en.hp -= state.atk;
              en.hitFlash = 6;
              if (en.type === 'boss') updateHUD(); // BOSS 血條即時更新
              if (en.hp <= 0) {
                worldGroup.remove(en.mesh);
                enemies.splice(j, 1);
                state.kills += 1;
                if (state.lifesteal > 0) {
                  state.hp = Math.min(state.maxHp, state.hp + state.lifesteal);
                }
                updateHUD();
              }
            }
          }

          if (p.life <= 0) {
            scene.remove(p.mesh);
            projectiles.splice(i, 1);
          }
        }

        // 更新怪物 AI 與近戰/遠程攻擊
        for (const en of enemies) {
          const toPlayer = new THREE.Vector3().subVectors(playerGroup.position, en.mesh.position);
          toPlayer.y = 0;
          const dist = toPlayer.length();
          if (dist > 0.01) {
            toPlayer.normalize();
            en.mesh.position.addScaledVector(toPlayer, en.speed);
            en.mesh.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
            resolveCircleObstacles(en.mesh.position, en.radius, true, en.type === 'falcon');
          }

          // 受擊縮放回饋
          if (en.hitFlash > 0) {
            en.hitFlash--;
            en.mesh.scale.setScalar(1.18);
          } else {
            en.mesh.scale.setScalar(1.0);
          }

          // 糖豆人走路動畫：身體左右搖晃 + 上下彈跳 + 手臂前後擺（所有豆身怪通用）
          if (en.beanBody) {
            const bt = performance.now() * 0.011 + en.mesh.id * 1.7;
            en.beanBody.rotation.z = Math.sin(bt) * 0.1;
            en.beanBody.position.y = Math.abs(Math.sin(bt)) * 0.05;
            if (en.beanArmL && en.beanArmR) {
              const armSwing = Math.sin(bt) * 0.65;
              en.beanArmL.rotation.x = armSwing;
              en.beanArmR.rotation.x = -armSwing;
            }
          }

          // 特殊怪物造型動畫：史萊姆擠壓搖晃、飛鷹撲翅、眼鏡蛇搖頭、沙蠍搖尾、木乃伊浮動
          if ((en.type === 'slime' || en.type === 'cactus') && en.animPart) {
            const w = Math.sin(performance.now() * 0.01 + en.mesh.id);
            en.animPart.scale.set(1 + w * 0.07, 1 - w * 0.09, 1 + w * 0.07);
            en.animPart.position.y = Math.abs(w) * 0.05;
          }
          if (en.type === 'falcon' && en.wingL && en.wingR) {
            const flap = Math.sin(performance.now() * 0.022) * 0.75;
            en.wingL.rotation.z = flap;
            en.wingR.rotation.z = -flap;
          }
          if (en.type === 'cobra' && en.animPart) {
            en.animPart.rotation.z = Math.sin(performance.now() * 0.004) * 0.16;
            en.animPart.rotation.y = Math.sin(performance.now() * 0.0027) * 0.2;
          }
          if (en.type === 'scorpion' && en.animPart) {
            en.animPart.rotation.y = Math.sin(performance.now() * 0.006) * 0.35;
          }
          if (en.type === 'mummy' && en.animPart) {
            en.animPart.position.y = Math.abs(Math.sin(performance.now() * 0.008)) * 0.07;
          }

          // 法老守衛、BOSS 與眼鏡蛇發射法球（BOSS 射速較快，眼鏡蛇為綠色毒液球）
          if (en.type === 'guard' || en.type === 'boss' || en.type === 'cobra') {
            en.shootTimer--;
            if (en.shootTimer <= 0) {
              en.shootTimer = en.type === 'boss' ? 85 : (en.type === 'cobra' ? 130 : 110);
              const orb = new THREE.Mesh(
                new THREE.SphereGeometry(0.28, 8, 8),
                en.type === 'cobra' ? toonMat(0x80ed99, 0x2d6a4f) : toonMat(0xe0aaff, 0x7209b7)
              );
              orb.position.copy(en.mesh.position).add(new THREE.Vector3(0, en.type === 'cobra' ? 1.9 : 1.0, 0));
              scene.add(orb);
              enemyBullets.push({
                mesh: orb,
                dir: toPlayer.clone(),
                speed: 0.16,
                life: 120
              });
            }
          }

          // BOSS 特殊攻擊：週期性放射狀彈幕（10 顆法球朝四面八方）
          if (en.type === 'boss') {
            en.burstTimer--;
            if (en.burstTimer <= 0) {
              en.burstTimer = 320;
              for (let i = 0; i < 10; i++) {
                const ba = (i / 10) * Math.PI * 2;
                const orb = new THREE.Mesh(
                  new THREE.SphereGeometry(0.32, 8, 8),
                  toonMat(0xff8fab, 0xc9184a)
                );
                orb.position.copy(en.mesh.position).add(new THREE.Vector3(0, 1.6, 0));
                scene.add(orb);
                enemyBullets.push({
                  mesh: orb,
                  dir: new THREE.Vector3(Math.sin(ba), 0, Math.cos(ba)),
                  speed: 0.14,
                  life: 150
                });
              }
            }
          }

          // 近身碰撞傷害
          if (dist < en.radius + 0.55 && state.invulnTimer <= 0) {
            state.hp -= en.type === 'boss' ? 25 : 14; // BOSS 撞擊傷害較高
            state.invulnTimer = 35;
            updateHUD();
            if (state.hp <= 0) triggerGameOver();
          }
        }

        // 更新敵方遠程法球
        for (let i = enemyBullets.length - 1; i >= 0; i--) {
          const b = enemyBullets[i];
          b.mesh.position.addScaledVector(b.dir, b.speed);
          b.life--;

          const dx = b.mesh.position.x - playerGroup.position.x;
          const dz = b.mesh.position.z - playerGroup.position.z;
          if (dx * dx + dz * dz < 0.75 * 0.75 && state.invulnTimer <= 0) {
            state.hp -= 16;
            state.invulnTimer = 35;
            updateHUD();
            scene.remove(b.mesh);
            enemyBullets.splice(i, 1);
            if (state.hp <= 0) triggerGameOver();
            continue;
          }

          if (b.life <= 0) {
            scene.remove(b.mesh);
            enemyBullets.splice(i, 1);
          }
        }

        // 過關路口：光環緩慢旋轉，清怪後亮起，玩家走進光環才進入三選一強化
        if (portal) {
          portal.ringGroup.rotation.z += portal.active ? 0.02 : 0.004;
          portal.shards.rotation.y += portal.active ? 0.03 : 0.008;
          if (portal.active) {
            portal.discMat.opacity = 0.78 + Math.sin(performance.now() * 0.006) * 0.14;
          }
        }
        if (enemies.length === 0 && !state.gameOver) activatePortal();
        if (portal && portal.active && !state.gameOver) {
          const pdx = playerGroup.position.x - portal.x;
          const pdz = playerGroup.position.z - portal.z;
          if (pdx * pdx + pdz * pdz < 1.4 * 1.4) {
            portal.active = false;
            openUpgradeModal();
          }
        }
      }

      // 掉界墜落動畫（結束畫面期間持續下墜翻轉）
      if (falling) {
        playerGroup.position.y -= 0.3;
        playerGroup.rotation.x += 0.06;
      }

      // 3D 視角攝影機：以玩家為中心球座標環繞（右鍵拖曳旋轉、滾輪縮放），平滑追隨
      const camTarget = new THREE.Vector3(playerGroup.position.x, 0.5, playerGroup.position.z);
      const targetCamPos = new THREE.Vector3(
        camTarget.x + camDist * Math.cos(camPitch) * Math.sin(camYaw),
        camTarget.y + camDist * Math.sin(camPitch),
        camTarget.z + camDist * Math.cos(camPitch) * Math.cos(camYaw)
      );
      camera.position.lerp(targetCamPos, 0.18);
      camera.lookAt(camTarget);

      drawMinimap();
      renderer.render(scene, camera);
    }

    generateLevel();
    animate();
  