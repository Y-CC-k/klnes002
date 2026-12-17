# Three.js 英文遊戲學習網

七款英文學習遊戲＋魔方遊戲教室（`index.html` 為遊戲大廳）；英文遊戲共用同一份題庫與 Firebase 專案（釣魚王不需連線、圖鑑存本機），魔方為純推理練習。

## 快速開始

```bash
node server.js          # http://localhost:8765（題庫、排行榜 API 都需要它）
```

> 直接用 `file://` 開或推到 GitHub Pages 也可以，但 `document/grade*.json` 的
> `fetch` 在 `file://` 會被瀏覽器阻擋，遊戲會自動退回內建備案題庫。

## 遊戲一覽

| 遊戲 | 檔案 | 說明 | 連線方式 |
|---|---|---|---|
| 海洋積木 | `hex-ocean-sandbox.html` | 六角磚沙盒建造 | Firebase `SProoms` |
| 英文單字跑酷賽 | `threejs-space-runner.html` | 太空賽道跑酷 + PeerJS 雙人 | Supabase / 本機 `server.js` 排行榜 |
| 拼字生存戰 | `spell-survival-3d.html` | 1–30 人搶字母磚 | Firebase `spellRooms` |
| 單字防禦塔 | `word-defense-tower.html` | 打字打怪守塔 | Firebase `tdRooms` |
| 天空浮島冒險 | `desert-3d-roguelike.html` | 浮島 Roguelike | 純單機 |
| 神殿迷宮 | `desert-3d-maze.html` | 3D 迷宮探險（原 Downloads 檔案移植，寶石改學習答題） | 純單機 |
| 魔方遊戲教室 | `magic-cube.html` | 二種尺寸魔方（2×2×2、3×3×3）跟做教學＋計時練習 | 純單機 |
| 海洋單字釣魚王 | `word-fishing.html` | 聽力辨識釣魚＋3D 水族箱圖鑑收集 | 純單機（圖鑑存 localStorage） |

## 目錄結構

```
index.html                  遊戲大廳（八款遊戲入口）
*.html                      八款遊戲的頁面骨架（HTML/CSS/UI，維持根目錄 = GitHub Pages 網址不變）
games/
  <game>.js                 八款遊戲的玩法邏輯（由各頁面 inline module 抽出，邏輯未改；迷宮為移植自 Downloads 原檔，魔方/釣魚王為新作）
  spell/                    拼字生存戰拆出的無狀態章節：audio.js（音效/BGM）、helpers.js（常數/工具）、worddata.js（備案單字）
shared/
  firebase-config.js        唯一 Firebase 設定來源（apiKey 為公開識別碼，非機密）
  wordbank.js               document/grade3-7.json 載入與正規化（原本三款遊戲各抄一份）
  utils.js                  英文發音 speakEnglish()、clamp、shuffleArr
document/                   題庫資料（唯一一份，去重後）
  grade3-7.json             年級題庫（遊戲實際讀取）
  eng01/ eng02/             聽力音檔與圖片（grade JSON 內的 audio / image 引用）
characters/                   人物集中處（跑酷 A–D＋聖誕人物 GLB：老人/雪人/企鵝/薑餅人/熊/男孩；bean.js 為共用糖豆人建構＋模型正規化模組）
christmas/ trees/ suburban/ obstacles/   道具/場景/樹木/建築 GLB 素材
server.js                   零依賴靜態伺服器 + SQLite 排行榜 API
firebase.json / firebase.rules.json   Firebase RTDB 規則（單一檔案）
archive/                    歷史備份（如 hex-ocean 多人版舊檔，不部署，已 gitignore）
_source/ENG_01|ENG_02/      本機原始題目來源（docx、database、Audio1 高音質原版等唯一原版；已 gitignore）
```

## 技術版本（已統一）

- Three.js `0.187.0`（jsDelivr）— 八款遊戲相同版本、相同 CDN
- Firebase `10.12.5`（gstatic）— 三款多人遊戲相同版本
- Rapier `0.14.0`（僅海洋積木）、PeerJS `1.5.4`（僅跑酷賽）

## 後端說明

- **本機排行榜**：`server.js` + `leaderboard.db`（`node:sqlite`，零依賴）。
  API：`GET/POST /api/leaderboard`。伺服器會擋下 `.git/`、`leaderboard.db*`、`server.js` 的外部存取。
- **線上排行榜**：跑酷賽另接 Supabase（見遊戲內設定，anon key 讀寫，RLS 已開放）。
- **Firebase RTDB**：三款多人遊戲共用同一資料庫，房間路徑為 `SProoms` / `spellRooms` / `tdRooms`（規則見 `firebase.rules.json`，目前為課程用全開放，**正式對外使用前應收緊規則或加登入驗證**）。
- **快取**：`server.js` 對靜態資源送 `ETag`/`Cache-Control`（HTML 不快取、JSON/JS 1 小時、GLB/音檔 1 天）並支援 Range（音檔拖拉進度）。GitHub Pages 則由其 CDN 快取。

## 維護須知

- 改 Firebase 設定只改 `shared/firebase-config.js`；改題庫載入邏輯只改 `shared/wordbank.js`；改各遊戲玩法改 `games/<遊戲>.js`。
- 素材已去重（刪約 36MB）：`document/eng01|eng02` 是唯一執行時副本；`_source/` 只保留原版唯一檔（docx、考卷 database/questions、高音質 Audio1 原版、full 合輯、Type 音檔等）。考卷圖片引用已正規化到 `document/eng02/images/` 的 canonical 檔。
- 六款遊戲頁面皆為骨架＋模組拆分：HTML 只剩骨架，邏輯在 `games/*.js`。JS 內資源路徑相對頁面根目錄，與檔案位置無關；`games/` 內的共用 import 用 `../shared/`。拼字生存戰已進一步抽出 `games/spell/` 的無狀態章節（audio/helpers/worddata）；其餘章節（scene/tiles/beans/round/input/hud/room/loop）共用全域 `G` 與 scene 單例，待狀態模組化後再逐章移出。
- `archive/` 內的備份檔不會被 `server.js` 或 GitHub Pages 部署（gitignore），需要時手動搬回根目錄即可。
