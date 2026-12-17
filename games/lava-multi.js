// lava-multi.js — 單字階梯塔 Firebase 多人同步（參考 hex-ocean-sandbox）
import { FIREBASE_CONFIG } from '../shared/firebase-config.js';

export let multi = null;      // { db, ref, set, remove, onValue, onChildAdded, onChildChanged, onChildRemoved, playersRef, playerRef }
export const multiPlayers = new Map(); // uid -> {group, nameSprite, nick, layer, color, updatedAt}
export let multiEnabled = false;
export let multiOwnId = '', multiNick = '', multiRoom = '';
let multiScene = null;
const multiAvatars = [0xff7043, 0x38bdf8, 0x2ec4b6, 0xffd93d, 0xff7b00, 0xe63946, 0x9b5de5, 0x4cc9f0];
function pickAvatarColor(id) { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return multiAvatars[Math.abs(h) % multiAvatars.length]; }

// 簡單方塊人（遠端玩家）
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
function upsertMultiPlayer(id, val) {
  if (!id || id === multiOwnId || !val) return;
  let p = multiPlayers.get(id);
  if (!p) {
    const color = val.color != null ? val.color : pickAvatarColor(id);
    p = buildRemoteAvatar(id, color);
    p.setName(val.nick || ('玩家・' + id.slice(0, 4)));
    multiScene.add(p.group);
    multiPlayers.set(id, p);
  }
  p.group.position.set(val.x || 0, val.y || 0.7, val.z || 0);
  if (val.yaw != null) p.group.rotation.y = val.yaw;
  p.layer = val.layer || 0;
  p.updatedAt = val.updatedAt || Date.now();
}
export function removeMultiPlayer(id) {
  const p = multiPlayers.get(id);
  if (p) { multiScene.remove(p.group); multiPlayers.delete(id); }
}
export function broadcastCatch(word, ok) {
  if (!multi || !multiEnabled) return;
  const path = `SProoms/${multiRoom}/catches`;
  multi.set(multi.ref(multi.db, path).push(), { uid: multiOwnId, nick: multiNick, word, ok, t: Date.now() }).catch(() => {});
}

// 匯入 three（供 buildRemoteAvatar 使用）
import * as THREE from 'three';

export function setOwnPlayerPos(x, y, z, yaw, layer) {
  if (!multi || !multiEnabled || !multiOwnId) return;
  multi.set(multi.ref(multi.db, `SProoms/${multiRoom}/players/${multiOwnId}`), {
    nick: multiNick, id: multiOwnId, color: pickAvatarColor(multiOwnId),
    x, y, z, yaw, layer, updatedAt: Date.now()
  }).catch(() => {});
}

export function initMulti({ scene, playerRefSetter, onCatch }) {
  multiScene = scene;
  window.addEventListener('beforeunload', () => {
    if (multi && multi.playerRef) multi.remove(multi.playerRef).catch(() => {});
  });
  const nickEl = document.getElementById('nick-input');
  const roomEl = document.getElementById('room-input');
  const multiBtn = document.getElementById('btn-multi');
  const multiPanel = document.getElementById('multi-panel');
  const multiStatus = document.getElementById('multi-status');
  const multiPlayersEl = document.getElementById('multi-players');
  const multiLeaveBtn = document.getElementById('btn-multi-leave');
  if (!nickEl || !roomEl || !multiBtn || !multiPanel) return;

  function updateStatus(txt, color = '#7dd3fc') { if (multiStatus) { multiStatus.textContent = txt; multiStatus.style.color = color; } }
  function renderList() {
    if (!multiPlayersEl) return;
    let html = '';
    for (const [id, p] of multiPlayers) {
      const me = id === multiOwnId ? ' (我)' : '';
      html += `<div style="margin:4px 0;display:flex;align-items:center;gap:6px;"><span style="width:10px;height:10px;border-radius:50%;background:#${p.color.toString(16).padStart(6,'0')}"></span><span style="flex:1;font-size:12px;">${p.nick || ('玩家・'+id.slice(0,4))}${me} · L${p.layer}</span></div>`;
    }
    multiPlayersEl.innerHTML = html || '<div style="font-size:11px;color:#8fb0c8;">尚無其他玩家</div>';
  }

  multiBtn.addEventListener('click', async () => {
    const nick = (nickEl.value || '').trim() || '玩家';
    const room = (roomEl.value || 'lava1').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'lava1';
    multiNick = nick; multiRoom = room; multiOwnId = 'lava:' + nick + ':' + Date.now();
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
      multi = { db, ref, set, remove, onValue, onChildAdded, onChildChanged, onChildRemoved, playersRef, playerRef };

      onValue(ref(db, '.info/connected'), (snap) => {
        if (snap.val() === true && multi) {
          remove(playerRef).catch(() => {});
          // 起始位置由 uid hash 決定，避免所有人重疊
          let h = 0; for (let i = 0; i < multiOwnId.length; i++) h = (h * 31 + multiOwnId.charCodeAt(i)) | 0;
          const sx = (Math.abs(h) % 7) - 3;
          set(playerRef, { nick: multiNick, id: multiOwnId, color: pickAvatarColor(multiOwnId), x: sx, y: 1.3, z: 0, yaw: 0, layer: 0, updatedAt: Date.now() }).catch(() => {});
        }
        updateStatus(multi ? '🌐 已連線多人房間：' + multiRoom : '本機單人模式', multi ? '#2ec4b6' : '#7dd3fc');
      });

      onChildAdded(playersRef, (snap) => upsertMultiPlayer(snap.key, snap.val()));
      onChildChanged(playersRef, (snap) => upsertMultiPlayer(snap.key, snap.val()));
      onChildRemoved(playersRef, (snap) => removeMultiPlayer(snap.key));

      // 本機位置定期上傳（由主檔每幀呼叫 setOwnPlayerPos）
      multiPanel.classList.add('show');
      multiBtn.textContent = '🔌 已進入房間';
      multiLeaveBtn.style.display = '';
      multiEnabled = true;
      renderList();
      if (playerRefSetter) playerRefSetter(playerRef);

      // 聽見他人踩中廣播
      const catchPath = `SProoms/${multiRoom}/catches`;
      multi.onChildAdded(multi.ref(multi.db, catchPath), (snap) => {
        const v = snap.val();
        if (!v || v.uid === multiOwnId) return;
        const toastEl = document.getElementById('toast');
        if (toastEl) { toastEl.textContent = '🎣 ' + (v.nick || '某人') + ' 踩中 ' + v.word + '！'; toastEl.classList.add('show'); setTimeout(() => toastEl.classList.remove('show'), 2000); }
        if (onCatch) onCatch(v.uid, v.word, v.ok);
      });
    } catch (err) {
      console.warn('多人模式初始化失敗', err);
      updateStatus('⚠️ 多人連線失敗（單人模式）', '#fca5a5');
      multiBtn.textContent = '🔌 進入多人房間'; multiBtn.disabled = false;
    }
  });

  multiLeaveBtn.addEventListener('click', () => {
    if (multi && multi.playerRef) { multi.remove(multi.playerRef).catch(() => {}); multi = null; }
    multiEnabled = false;
    multiPlayers.forEach(p => multiScene.remove(p.group));
    multiPlayers.clear();
    multiPanel.classList.remove('show');
    multiBtn.textContent = '🔌 進入多人房間'; multiBtn.disabled = false;
    multiLeaveBtn.style.display = 'none';
    updateStatus('本機單人模式', '#7dd3fc'); renderList();
  });

  // 聽見他人踩中廣播（在連線成功後於下方註冊）
}
