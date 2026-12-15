// 太空障礙跑酷 · 靜態網站 + 排行榜 API（零依賴，使用 Node 內建 node:sqlite）
// 執行：node server.js  →  http://localhost:8765
// 資料存於同目錄 leaderboard.db（首次執行自動依 leaderboard.sql 建表）
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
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
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}
function sendJson(res, status, obj) {
  cors(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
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
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 10000) req.destroy();
      });
      req.on('end', () => {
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

  // 靜態檔案（遊戲本體與模型/單字資料）
  const rel = url.pathname === '/' ? '/index.html' : url.pathname; // 根路徑顯示遊戲大廳（分項選用），不再直接跳轉單一遊戲
  const filePath = path.join(ROOT, decodeURIComponent(rel));
  if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not Found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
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
