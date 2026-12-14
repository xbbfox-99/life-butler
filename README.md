# 生活管家 LifeButler（手機優先 PWA）

你的個人生活管家，整合 **行事曆、日常記錄（機車保養／居家維修／醫療等）、健身記錄** 與 **AI 問答搜尋引擎**。支援 **Supabase 雲端同步**，並可透過 PWA 直接加入 iOS / Android 手機主畫面使用。

## 核心功能

1. **AI 管家搜尋引擎（免 Key 也能用 + 可升級 Gemini / OpenAI）**
   - 內建繁體中文智慧檢索與同義詞引擎（例如「輪胎 ↔ 輪子 / 後輪 / 前輪」「機油 ↔ 保養」「臥推 ↔ 胸肌」），免 API Key 即可直接詢問：「我什麼時候換輪胎的？」「機車保養花了多少錢？」「臥推最重推多少？」「接下來有什麼行程？」
   - 在設定頁填入 **Gemini API Key** 或 **OpenAI API Key** 後，會自動以你的紀錄為上下文進行深度自然語言問答（失敗時自動回退內建引擎）。
2. **行事曆（Calendar）**
   - 互動式月曆以三色圓點標記行程、日常記錄與健身訓練，點選日期即可檢視該日完整時間軸與近期保養提醒。
3. **日常記錄（Daily Logs）**
   - 支援**一句話智慧速記**（例如輸入：`今天換機車後輪 1650元 里程24800`，自動解析日期、分類、花費、里程與標籤），也支援詳細表單與下次保養提醒。
4. **健身記錄（Fitness）**
   - 記錄訓練部位、時長、體重與各動作「重量 × 次數 × 組數」，自動統計本月訓練次數、總訓練量與各動作個人最佳重量（PR）。
5. **雲端同步（Supabase）+ 離線可用**
   - 採離線優先設計：所有操作立即存入瀏覽器，登入 Supabase 帳號後自動與雲端 PostgreSQL 雙向合併同步。

## 快速啟動（本機開發）

```bash
npm install
npm run dev
```

## 設定 Supabase 雲端同步（免費額度即足夠個人使用）

1. 前往 [Supabase](https://supabase.com) 建立新專案。
2. 打開 **SQL Editor**，貼上並執行 [`supabase/schema.sql`](./supabase/schema.sql)。
3. 在 Supabase 左側 **Project Settings → API** 複製 `Project URL` 與 `anon public` Key。
4. 複製 `.env.example` 為 `.env` 填入上述兩個值（或直接部署後在 App 右上角「設定」頁面填入）。
5. 到 Supabase **Authentication → Providers → Email** 確認 Email 登入已開啟，即可在手機與電腦用同一個 Email 登入同步！

## 部署到手機上使用（Vercel + 加入主畫面）

1. 將此專案推上 GitHub，匯入 [Vercel](https://vercel.com)（Framework 選 `Vite`），在 Environment Variables 填入 `VITE_SUPABASE_URL` 與 `VITE_SUPABASE_ANON_KEY` 並部署。
2. 用手機瀏覽器打開你的網址：
   - **iPhone (Safari)**：點選底部「分享」圖示 →「加入主畫面」→ 完成！
   - **Android (Chrome)**：點選右上角選單 →「安裝應用程式」或「加到主畫面」→ 完成！
