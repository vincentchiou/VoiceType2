# VoiceType2 — AI 語音輸入工具（取代 Windows H）

> 按住 **F9** 說話 → 鬆開 → 自動轉錄＋AI 校正 → 文字自動貼到游標位置。
> 在任何 Windows 程式都能用（記事本、Word、瀏覽器、LINE…）。

---

## 1. 快速開始（邱老師專用）

### 新電腦安裝（二選一）

| 方式 | 檔案 | 說明 |
|------|------|------|
| **A. 一鍵安裝版（推薦）** | `一鍵安裝.bat` / `VoiceType_1.0.5_x64-setup.exe` | 雙擊安裝；若缺 WebView2 會自動下載安裝，全新 Win10／Win11 都可用 |
| B. 免安裝版 | `voice-type.exe` | 直接執行；需該電腦已有 WebView2（Win10 1803＋／Win11 內建通常有） |

兩種方式**都需要**：麥克風＋網路＋Groq API Key（免費申請：https://console.groq.com）。

| 步驟 | 動作 |
|------|------|
| 1 | 執行安裝版或免安裝版 |
| 2 | 首次執行輸入 **Groq API Key** → 按「儲存」 |
| 3 | 開啟任何程式，把游標放到要輸入的位置 |
| 4 | **按住 F9** 開始錄音 |
| 5 | 說話 |
| 6 | **鬆開 F9**，等 2–3 秒 |
| 7 | 校正後的文字自動出現在游標位置 ✅ |

也可以直接點視窗上的 **🎤 按鈕** 開始／停止錄音（功能相同）。

### 設定檔

`%APPDATA%\VoiceType\voicetype-config.json`（程式自動建立，免安裝版與安裝版共用）：

```json
{
  "groq_api_key": "gsk_...",
  "auto_correct": true
}
```

> ⚠️ 此檔含 API Key，**不要外流、不要上傳 GitHub**。

---

## 2. 功能特色

- 🎤 **全域語音輸入**：F9（可自訂 F7~F12）按住錄音、鬆開停止，系統層級 keyboard hook（`SetWindowsHookExW`），搭配即時 **9 段語音聲頻波形動畫**
- 🗣️ **多引擎語音轉文字 (STT)**：支援 **Groq Whisper**（`whisper-large-v3-turbo` / `whisper-large-v3`）與 **OpenAI Whisper**（`whisper-1` / `gpt-4o-transcribe` 等）
- 🧠 **多引擎 AI 文字校正 (LLM) 與模型自選**：支援 **Groq**、**OpenAI**、本地 **LM Studio** 與本地 **Ollama**，可一鍵偵測並選取模型；針對**科技、AI、創客（Arduino / S4A / ESP32 / 3D列印 / 雷切）、教育領域**與常見人名（科技教育聊聊天、稻香國小邱文盛老師、佛光大學許惠美教授、S4A協會會長江昭漢、楊心國小鄭之婷）進行上下文深度校正，並**一律輸出台灣正體繁體中文**
- 📑 **長文智慧分段與條列整理**：若說話內容較長或包含多項工作、重點、步驟，AI 自動進行**邏輯分段**並**以清單條列（1. 2. 3. / • ）分類整理**，短句則維持自然單行流暢輸出
- 🔗 **上下文記憶校正**：自動記住最近 **5 句**已校正內容，一起送給 LLM 參考 → 同音字判斷更準（再／在、的／得、他／她）、語意連貫（關程式即清空，換主題重開即可）
- 📋 **自動貼上**：校正後自動寫入剪貼簿並模擬 `Ctrl+V` 貼到游標位置；每句結尾自動加一個空格，連續說多句不會黏在一起
- 🔄 **開機自動啟動**：設定頁可勾選，透過登錄檔 `HKCU\...\Run\VoiceType2` 實現，Windows 重開機後自動執行
- 🪟 **極簡視窗**：400px 設定＋狀態視窗，不占畫面

---

## 3. 技術架構

- **前端**：React 19 + TypeScript + Vite + Tailwind（僅做設定頁＋狀態顯示＋按鈕錄音）
- **後端**：Rust + Tauri 2.x
- **錄音**：`cpal`（預設麥克風）+ `hound`（寫 WAV 到 `%TEMP%\voicetype\`）
- **快捷鍵**：Windows 原生 `WH_KEYBOARD_LL` hook（經 `winapi`），不依賴第三方 hotkey crate
- **轉錄／校正**：`reqwest` blocking client → Groq OpenAI 相容 API
- **執行緒模型**：
  ```
  F9 按下 → hook 線程 → crossbeam-channel → 管線線程 → 錄音／轉錄／校正／剪貼簿／Ctrl+V
  ```
  全程在 Rust 後端完成，**不經過 Tauri 事件 relay**（事件 relay 曾經完全收不到，詳見 §6）。

### 參考專案

架構靈感來自 [cablate/GPT-Typeless](https://github.com/cablate/GPT-Typeless)
（按住錄音→鬆開轉錄→複製到剪貼簿）。差異：本專案改用 **Groq 免費 API**（免 ChatGPT Token），並加上 **LLM 校正＋上下文記憶＋自動貼上**。

### 檔案結構（建置原始碼）

```
C:\temp\VoiceType2\            ← 建置用（全英文路徑，避開中文路徑坑）
├── src\App.tsx                ← 設定頁＋狀態＋按鈕錄音
├── src-tauri\src\
│   ├── lib.rs                 ← 命令＋F9 管線線程＋上下文歷史（HISTORY）
│   ├── audio.rs               ← cpal 錄音＋hound 寫 WAV
│   ├── api.rs                 ← Groq Whisper 轉錄＋LLM 校正（含上下文版）
│   └── hotkey.rs              ← F9 hook＋Ctrl+V 模擬貼上
└── dist\                      ← npm run build 產物（tauri build 會內嵌）

H:\我的雲端硬碟\Agent\project\VoiceType2\   ← 交付目錄
├── VoiceType_1.0.2_x64-setup.exe  ← 安裝版（缺 WebView2 自動下載）
├── voice-type.exe             ← 免安裝版（約 11MB，前端已內嵌）
├── voicetype-config.json      ← 設定（含 API Key，勿外流）
└── README.md                  ← 本檔
```

---

## 4. 重新建置（開發者）

```powershell
$env:PATH = "C:\Users\user\.cargo\bin;$env:PATH"
cd "C:\temp\VoiceType2"
npx tauri build        # ← 一定要用這個，不要只用 cargo build
```

> ⚠️ **一定要用 `npx tauri build`**：只跑 `cargo build --release` 不會打包前端，
> exe 會顯示 `localhost 拒絕連線`（ERR_CONNECTION_REFUSED）。
> 建好後把 `src-tauri\target\release\voice-type.exe` 複製到交付目錄。
>
> 附帶問題：`tauri build` 最後的 NSIS 步驟會因 `Couldn't find a .ico icon`
> 失敗，但 exe 本體已正確產出，無需理會。

依賴：Node.js 18+、Rust（`C:\Users\user\.cargo\bin`）、Tauri CLI。

---

## 5. 版本紀錄

| 日期 | 版本內容 |
|------|----------|
| 2026-09-12 | v1：基於 GPT-Typeless 架構＋Groq API，`Ctrl+Win` 快捷鍵（被 Windows 攔截，不可用） |
| 2026-09-12 | v2：改 `Ctrl+Shift+R`，修視窗缺失（`tauri.conf.json` windows 曾為空）、修前端重複函式 |
| 2026-09-12 | v3：改 `global-hotkey` crate → 無反應；改 `WH_KEYBOARD_LL` hook＋Tauri 事件 relay → 仍無反應 |
| 2026-09-12 | v4：hook→channel→管線線程**全後端直連**，F9 可用；加入**上下文記憶校正（前 5 句）**；v1.0.0 發布 |
| 2026-09-12 | v1.0.1：校正提示詞改為**科技／AI 術語優先＋一律繁體中文** |
| 2026-09-12 | v1.0.2：新增**開機自動啟動**設定（登錄檔 Run 機碼）；貼上文字**每句結尾加空格** |
| 2026-09-21 | v1.0.3：修正輸出簡轉繁與 UI 樣式微調 |
| 2026-11-27 | v1.0.4：<br>1. **雙層繁體保障**：Whisper 注入繁中提示詞 + LLM 強制台灣正體繁體，徹底杜絕簡體字。<br>2. **長文智慧分段與整理分類**：長篇語音自動分段並條列整理，短句保持流暢。<br>3. **發布工程強化**：新增 `package-release.ps1` 自動防護打包工具、產出完整 Word/HTML 圖文說明手冊與安全防呆機制。 |
| 2026-12-28 | v1.0.5（最新）：<br>1. **多引擎與模型選擇**：新增 OpenAI、本地 LM Studio 與 Ollama 支援，提供「偵測模型」與手動輸入。<br>2. **科技／AI／創客／教育領域校正與人名鎖定**：強化上下文連貫修正與常見成員姓名鎖定。<br>3. **即時聲頻波形動畫**：錄音時顯示即時音量反應波形。 |

---

## 6. 已知限制／踩坑紀錄

1. **快捷鍵固定為 F9**：`Ctrl+Win` 會被 Windows 系統攔截；`global-hotkey` crate 在此專案完全收不到事件；`WH_KEYBOARD_LL` hook＋Tauri `emit/listen` relay 也收不到。最終解法是 hook→`crossbeam-channel`→管線線程全在後端直連。
2. **貼上依賴 `Ctrl+V` 模擬**：目標程式必須有文字焦點；剪貼簿會被覆寫。
3. **中文路徑坑**：`H:\我的雲端硬碟\...` 下 `npm install` 會失敗，建置必須在 `C:\temp\VoiceType2`。
4. **NSIS 打包**：`bundle.icon` 需指向 `icons/icon.ico`（`icon.png` 會報 `Couldn't find a .ico icon`）；`webviewInstallMode` 在 Tauri 2.11 的 serde 格式是 `{"type": "downloadBootstrapper"}` 物件形式，但**預設值已是 DownloadBootstrapper**，直接省略該欄即可。
5. **舊版 VoiceType（`project\VoiceType\`）**：Whisper 為佔位符（假字串）、無全域快捷鍵，已被本專案取代，勿混用。

---

## 7. 功能進度與代辦事項

- [x] **自訂快捷鍵**：支援 F7、F8、F9（預設）、F10、F11、F12、ScrollLock、Pause 自由切換
- [x] **開機自動啟動**：登錄檔 Run 機碼無縫實現，開機即入隨呼隨用語音打字
- [x] **上下文句數可調＋歷程檢視**：支援 1~10 句記憶彈性自選，新增「📝 歷史紀錄」面板與一鍵清空
- [x] **雙層繁體保障＋長文智慧排版**：全面保證台灣正體繁中，長用語句自動分段並條列分類
- [x] **正式版 NSIS 安裝程式與綠色免安裝雙版本**：全新 v1.0.4 整合發布
- [ ] **系統列背景最小化常駐圖示**（規劃於下階段）

---

**最後更新**：2026-12-28（v1.0.5）
**狀態**：✅ 原始碼與文件已更新（多供應商 STT/LLM、領域校正、即時聲頻波形）
**GitHub**：https://github.com/vincentchiou/VoiceType2
