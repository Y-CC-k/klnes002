-- 太空障礙跑酷 · 排行榜資料表
-- 初始化方式（任選其一）：
--   1) 執行 node server.js，伺服器啟動時會自動套用本檔案建表
--   2) sqlite3 leaderboard.db < leaderboard.sql
-- 排序規則：總分最高優先，同分時存活秒數較多者優先（見 server.js 的 ORDER BY）

CREATE TABLE IF NOT EXISTS leaderboard (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname   TEXT    NOT NULL,
  score      INTEGER NOT NULL,
  seconds    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_rank
  ON leaderboard (score DESC, seconds DESC, created_at ASC);

-- 新增一筆排行榜紀錄的範例（實際由 server.js 的 POST /api/leaderboard 寫入）：
-- INSERT INTO leaderboard (nickname, score, seconds) VALUES ('小騎士', 100, 30);
