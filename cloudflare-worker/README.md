# LifeButler Garmin Sync Worker (Cloudflare Worker)

免費中繼程式，用來安全連線 **Garmin Connect Personal API v1**，讓「生活管家」手機 App 能一鍵即時同步你的 Garmin 有氧運動紀錄。

## 設定步驟

1. **取得 Garmin Personal API Key**
   - 登入 Garmin Connect 網頁版：`https://connect.garmin.com/app/settings/personalApiToken`
   - 點「建立金鑰 (Create Key)」→ 同意條款 → 選擇效期（建議選 1 年）→ 複製金鑰（只會顯示一次）。

2. **部署 Cloudflare Worker（免費）**
   - 登入 Cloudflare：`https://dash.cloudflare.com/`
   - 左側選單 → **Compute (Workers)** → **Workers & Pages** → **Create** → **Start with Hello World!**
   - 幫 Worker 取名（例如 `lifebutler-garmin`）→ 點 **Deploy** → 點 **Edit code**
   - 全選刪掉預設程式碼，貼上 `garmin-sync-worker.js` 的完整內容 → 點右上角 **Deploy**。

3. **設定加密密鑰（Secrets）**
   - 回到該 Worker 頁面 → **Settings** → **Variables and Secrets** → **+ Add**
   - 新增第 1 組：Type 選 **Secret**、Variable name 填 `GARMIN_API_KEY`、Value 貼上剛剛複製的 Garmin 金鑰。
   - 新增第 2 組：Type 選 **Secret**、Variable name 填 `SYNC_PIN`、Value 填一組你自己設的同步密碼（例如 6～12 碼英數字）。
   - 點 **Deploy** 儲存。

4. **在生活管家 App 完成連線**
   - 打開生活管家 → 右上角 **⚙️ 設定** → **Garmin 手錶即時同步**
   - 貼上你的 Worker 網址（例如 `https://lifebutler-garmin.你的帳號.workers.dev`）和 `SYNC_PIN`
   - 點 **測試連線**，顯示綠勾後即可回到 **運動 → 有氧運動** 一鍵「同步 Garmin」！
