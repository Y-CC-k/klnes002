// 英文學習遊戲 · 靜態網站 + 排行榜 API（零依賴，使用 Node 內建 node:sqlite）
// 執行：node server.js  →  http://localhost:8765
// 資料存於同目錄 leaderboard.db（首次執行自動依 leaderboard.sql 建表）
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname);
const PORT = process.env.PORT || 8765;

// --- SQLite 資料庫 ---
const db = new DatabaseSync(path.join(ROOT, 'leaderboard.db'));
let schema = '';
try {
  schema = fs.readFileSync(path.join(ROOT, 'leaderboard.sql'), 'utf8');
} catch (e) {
  schema = `CREATE TABLE IF NOT EXISTS leaderboard (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nickname TEXT NOT NULL,
    score INTEGER NOT NULL,
    seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`;
}
db.exec(schema);

const insertStmt = db.prepare('INSERT INTO leaderboard (nickname, score, seconds) VALUES (?, ?, ?)');
const selectStmt = db.prepare(
  'SELECT nickname AS name, score, seconds, created_at AS date FROM leaderboard ORDER BY score DESC, seconds DESC, id ASC LIMIT 10'
);

// --- HTTP 伺服器 ---
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
};

// 快取策略：HTML 不快取（隨時看到最新版），文字資源 1 小時，模型/圖片/音檔 1 天；
const CACHE_LONG = new Set(['.glb', '.gltf', '.png', '.jpg', '.jpeg', '.webp', '.mp3', '.wav', '.mp4', '.wasm']);
function cacheControl(ext) {
  if (ext === '.html') return 'no-cache';
  if (CACHE_LONG.has(ext)) return 'public, max-age=86400';
  return 'public, max-age=3600';
}

// 不可對外提供的路徑（資料庫與版本庫本體）
const BLOCKED = [/^\.git(\/|$)/, /^leaderboard\.db($|-)/, /^server\.js$/];

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
}
function sendJson(res, status, obj) {
  cors(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function serveFile(req, res, filePath, stat) {
  const ext = path.extname(filePath).toLowerCase();
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': cacheControl(ext),
    'ETag': etag,
    'Last-Modified': stat.mtime.toUTCString(),
    'Accept-Ranges': 'bytes',
  };

  // 條件請求：未變更回 304（瀏覽器重訪 grade JSON / GLB 模型時免重傳）
  const inm = req.headers['if-none-match'];
  const ims = req.headers['if-modified-since'];
  if ((inm && inm === etag) || (!inm && ims && Date.parse(ims) >= Math.floor(stat.mtimeMs / 1000) * 1000)) {
    cors(res);
    res.writeHead(304, headers);
    res.end();
    return;
  }

  // Range 請求（mp3 拖拉進度條 / 大型 GLB 串流）
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? parseInt(range[1], 10) : 0;
    let end = range[2] ? parseInt(range[2], 10) : stat.size - 1;
    if (!range[1] && range[2]) { // suffix range：最後 N bytes
      const suffix = parseInt(range[2], 10);
      start = Math.max(0, stat.size - suffix);
      end = stat.size - 1;
    }
    if (start > end || start >= stat.size) {
      cors(res);
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    end = Math.min(end, stat.size - 1);
    cors(res);
    res.writeHead(206, { ...headers, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${stat.size}` });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  cors(res);
  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (req.method === 'OPTIONS') {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  // 排行榜 API
  if (url.pathname === '/api/leaderboard') {
    if (req.method === 'GET') {
      sendJson(res, 200, selectStmt.all());
      return;
    }
    if (req.method === 'POST') {
      let body = '';
      let tooBig = false;
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 10000 && !tooBig) {
          tooBig = true;
          sendJson(res, 413, { error: 'body too large' });
          req.destroy();
        }
      });
      req.on('end', () => {
        if (tooBig) return;
        let data;
        try { data = JSON.parse(body || '{}'); } catch (e) { sendJson(res, 400, { error: 'invalid json' }); return; }
        const nickname = String(data.nickname ?? data.name ?? '').trim().slice(0, 12) || '小騎士';
        const score = Number.isFinite(Number(data.score)) ? Math.max(0, Math.floor(Number(data.score))) : 0;
        const seconds = Number.isFinite(Number(data.seconds)) ? Math.max(0, Math.floor(Number(data.seconds))) : 0;
        insertStmt.run(nickname, score, seconds);
        sendJson(res, 201, selectStmt.all());
      });
      return;
    }
    sendJson(res, 405, { error: 'method not allowed' });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'method not allowed' });
    return;
  }

  // 靜態檔案（遊戲本體、共用模組與模型/單字資料）
  const rel = url.pathname === '/' ? '/index.html' : url.pathname; // 根路徑顯示遊戲大廳（分項選用），不再直接跳轉單一遊戲
  let decoded;
  try { decoded = decodeURIComponent(rel); } catch (e) { res.writeHead(400); res.end('Bad Request'); return; }
  const relClean = decoded.replace(/^\/+/, '');
  if (BLOCKED.some((re) => re.test(relClean))) { res.writeHead(403); res.end('Forbidden'); return; }
  const filePath = path.resolve(ROOT, relClean);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not Found'); return; }
    serveFile(req, res, filePath, stat);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`排行榜伺服器已啟動：http://localhost:${PORT}`);
  console.log('同一區網的其他裝置（手機/平板/另一台電腦）請開以下網址，成績會寫入同一個 leaderboard.db：');
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if ((net.family === 'IPv4' || net.family === 4) && !net.internal) {
        console.log(`  http://${net.address}:${PORT}`);
      }
    }
  }
});
