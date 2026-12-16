// spell/helpers.js — 常數與純函式工具（自 spell-survival-3d.js 頂部抽出）
const PALETTE = ['#ff5da2','#38bdf8','#ffd93d','#6bcb77','#9b5de5','#ff8c42','#ef476f','#00c9c8','#f72585','#4cc9f0'];
const MAX_PLAYERS = 30;
const BOT_NAMES = ['阿瓜','米粒','豆豆','企鵝哥','巧克力','布丁','小丸子','泡泡','星星','雷雷','棉花糖','啾啾','波波','牛奶','起司','薯條','檸檬','西瓜','草莓','藍莓','葡萄','芒果','櫻桃','蘋果','香蕉','橘子','小熊','兔兔','貓咪'];
const $ = (id)=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
function hashStr(s){let h=0;for(let i=0;i<s.length;i++){h=(h*31+s.charCodeAt(i))|0;}return Math.abs(h);}
function sanitizeRoom(id){const c=(id||'SPELL01').trim().replace(/[.#$\[\]\/]/g,'_').slice(0,32)||'SPELL01';return c==='_index'?'_index_room':c;}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
export { PALETTE, MAX_PLAYERS, BOT_NAMES, $, clamp, lerp, hashStr, sanitizeRoom, escapeHtml };
