// shared/cardfold.js
// 共用「卡片收合」：每張卡片各自獨立，收合只影響該卡；狀態存在 localStorage。
// 用法：
//   import { foldCards } from '../shared/cardfold.js';
//   foldCards('#word-card', '#hint-bar'); // 參數可為選擇器字串或元素
//
// 收合時把卡片內容包進 .card-fold-body 並隱藏，只留右上角的 ＋ 鈕；
// 展開時把子節點搬回原位（完全還原原始結構，不動 clone、不影響已快取的元素參照）。

const STYLE_ID = 'cardfold-style';
const CSS = `
.card-fold-bar{display:flex;justify-content:flex-end;margin:0 0 2px}
.card-fold-btn{pointer-events:auto;min-width:24px;height:22px;padding:0 8px;border-radius:999px;border:1px solid rgba(255,255,255,.35);background:rgba(15,23,42,.66);color:#fff;font:900 13px/1 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;backdrop-filter:blur(4px);opacity:.8}
.card-fold-btn:hover{opacity:1;background:rgba(56,189,248,.45)}
.card-foldable.folded{padding-bottom:6px}
.card-foldable.folded > .card-fold-body{display:none !important}
`;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

let autoIndex = 0;

function storageKey(card, explicit) {
  const k = explicit || card.id || 'card' + (autoIndex++);
  return 'cardfold:' + location.pathname + ':' + k;
}

// 讓單一卡片可收合；回傳 { set, btn, card } 控制把（重複呼叫會回傳既有控制把）
export function foldCard(card, { key, persist = true } = {}) {
  if (!card) return null;
  if (card.__cardFold) return card.__cardFold;
  ensureStyles();
  const bar = document.createElement('div');
  bar.className = 'card-fold-bar';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'card-fold-btn';
  btn.setAttribute('aria-label', '收合或展開此卡');
  bar.appendChild(btn);
  card.insertBefore(bar, card.firstChild);
  card.classList.add('card-foldable');
  const lkey = persist ? storageKey(card, key) : null;
  let body = null;
  const set = (folded, save = true) => {
    if (folded && !body) {
      body = document.createElement('div');
      body.className = 'card-fold-body';
      for (const child of [...card.childNodes]) if (child !== bar) body.appendChild(child);
      card.appendChild(body);
    } else if (!folded && body) {
      while (body.firstChild) card.insertBefore(body.firstChild, body);
      body.remove();
      body = null;
    }
    card.classList.toggle('folded', folded);
    btn.textContent = folded ? '＋' : '－';
    btn.title = folded ? '展開此卡' : '收合此卡';
    btn.setAttribute('aria-expanded', String(!folded));
    if (save && lkey) { try { localStorage.setItem(lkey, folded ? '1' : '0'); } catch (e) { /* 私密模式等 */ } }
  };
  let folded = false;
  if (lkey) { try { folded = localStorage.getItem(lkey) === '1'; } catch (e) { /* noop */ } }
  set(folded, false);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    set(!card.classList.contains('folded'));
  });
  card.__cardFold = { set, btn, card };
  return card.__cardFold;
}

// 一次處理多張卡片：字串（選擇器）、元素或元素陣列皆可
export function foldCards(...targets) {
  const out = [];
  for (const t of targets) {
    const els = typeof t === 'string'
      ? document.querySelectorAll(t)
      : (t && t.nodeType === 1 ? [t] : (t || []));
    for (const el of els) {
      const handle = foldCard(el);
      if (handle) out.push(handle);
    }
  }
  return out;
}
