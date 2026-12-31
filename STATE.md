# VoiceType2 專案狀態與記憶檔案 (STATE.md)

> 本檔案為 OneStack 一人公司多 Agent 協同系統之單一真實狀態來源（Single Source of Truth），記錄專案架構決策、歷史教訓、執行狀態與交付驗收紀錄。

---

## 📌 基本資訊 (Meta)

- **專案名稱**：VoiceType2（AI 全域語音打字工具）
- **目前版本**：v1.0.5（多引擎與領域智慧校正升級版）
- **最後更新時間**：2026-12-31
- **專案模式 (mode)**：`maintenance_and_distribution`
- **當前階段 (phase)**：`ship_and_handoff_complete`
- **鎖定範圍 (scope_lock)**：`core_pipeline_stable` (F7~F12 全域鉤子、多供應商 STT/LLM 校準、即時聲頻波形、自訂記憶歷程)

---

## 🏛️ 架構決策紀錄 (Decisions)

1. **[ADR-001] 全域鍵盤監聽採用 Windows 原生 WH_KEYBOARD_LL**：
   - *決策理由*：第三方 hotkey crate 或 Tauri 前端事件 relay 會被 Windows 系統攔截或丟失。採用 Win32 底層鉤子直通後端 `crossbeam-channel`，焦點在任何程式均能 100% 穩定捕獲。
2. **[ADR-002] 雙層正體繁體中文保障機制**：
   - *決策理由*：單純仰賴後續轉繁容易產生簡繁語意偏誤。Whisper 端注入繁中提示詞引導音訊辨識，LLM 端強制鎖定台灣慣用語法並濾除簡體字，實現零簡體字外洩。
3. **[ADR-003] 長文智慧分段與條列分類排版**：
   - *決策理由*：使用者講述長篇工作報告或要點時，若輸出成無標點一長串文字閱讀不易。提示詞加入動態邏輯分段與 `1. 2. 3. / •` 條列規則；短句則維持單行精煉輸出。
4. **[ADR-004] 敏感金鑰防呆與實體發布包分離**：
   - *決策理由*：`voicetype-config.json` 包含使用者真實 Groq API Key，必須嚴格列入 `.gitignore`，且發布包腳本 `package-release.ps1` 實作主動攔截阻擋，防止任何個人金鑰打包外洩。
5. **[ADR-005] 動態虛擬按鍵映射 (F7~F12)**：
   - *決策理由*：筆電使用者常因 F9 綁定螢幕亮度或靜音而衝突，改用 `AtomicU32` 動態更新虛擬鍵碼，設定後免重啟即刻切換生效。
6. **[ADR-006] 多供應商 AI 路由與本地 LLM 相容層**：
   - *決策理由*：除 Groq 免費雲端外，使用者需連接 OpenAI 及本地 LM Studio / Ollama（隱私與離線校正）。統一採用 OpenAI 相容 `/chat/completions` 與 `/models` 介面（Ollama 額外支援 `/api/tags` 偵測），並將 STT（Groq / OpenAI Whisper）與 LLM 解耦，讓本地 LLM 也能搭配雲端 Whisper 使用。
7. **[ADR-007] Lock-Free 即時音量計算與聲頻波形**：
   - *決策理由*：於 `cpal` 音訊回呼直接計算 RMS 並透過 `AtomicU32` 暴露給 `get_audio_level` 指令，避免鎖競爭影響錄音穩定度，同時支援按鈕與全域快捷鍵同步觸發波形動畫。

---

## 🧠 經驗與踩坑教訓 (Lessons & Gotchas)

1. **中文路徑編譯坑**：
   - Node/Cargo 於含中文雲端硬碟路徑（如 `H:\我的雲端硬碟\...`）執行建置時易發生神秘失敗，原始碼建置必須放在純英文路徑 `C:\temp\VoiceType2\`。
2. **WebView2 依賴與安裝包策略**：
   - Windows 11 內建 WebView2，直接使用綠色免安裝版最快；Windows 10 早期或精簡版若缺 WebView2 會閃退，必須指引使用者使用 NSIS 安裝版（自動下載 Bootstrapper）。
3. **剪貼簿焦點延遲**：
   - 模擬 `Ctrl+V` 貼上時需短暫暫停 200~300ms，以防剪貼簿寫入尚未完成即觸發貼上。

---

## 👥 OneStack 團隊執行追蹤 (team_execution)

```yaml
team_execution:
  goal: "VoiceType2 發布包全面體檢、清除金鑰洩漏風險、實作繁中長文排版、自訂快捷鍵與歷史紀錄，完成發布"
  tasks:
    - id: "T1-Security"
      role: "onestack-guard"
      status: "done_verified"
      files: ["voicetype-config.json", "package-release.ps1"]
      validation: "成功自發布包移除真實 Key，打包腳本驗證主動攔截生效"
    - id: "T2-CoreEnhancement"
      role: "onestack-build"
      status: "done_verified"
      files: ["src-tauri/src/api.rs", "src-tauri/src/hotkey.rs", "src-tauri/src/lib.rs", "src/App.tsx"]
      validation: "前後端編譯通過，實測 F7~F12 動態切換、繁中提示詞與歷史歷程面板"
    - id: "T3-Documentation"
      role: "onestack-ship"
      status: "done_verified"
      files: ["VoiceType2-圖文使用手冊.docx", "VoiceType2-圖文使用手冊.html", "使用說明.md", "README.md", "SOP-操作手冊.md"]
      validation: "Word 與 HTML 圖文手冊產出完備，排版美觀"
    - id: "T4-Release"
      role: "onestack-ship"
      status: "done_verified"
      files: ["package-release.ps1", "SHA256.txt", "VoiceType2-v1.0.4-發布給親友.zip"]
      validation: "GitHub Release v1.0.4 成功發布並上傳乾淨資產"
  decisions:
    - "ADR-001 ~ ADR-005 已全面落實"
  blockers: []
  next: "持續收集使用者回饋；下一階段規劃系統列背景最小化常駐圖示 (System Tray)"
```

## 2026-12-07 hotfix & UI 改版
- 根因：原本使用 `current_dir` 讀取設定且無靜態 CRT；已改用 `%APPDATA%\VoiceType\voicetype-config.json`（含舊版自動搬移）與 `+crt-static` 靜態連結，並新增 `一鍵安裝.bat` 與 `currentUser` NSIS 設定。
- 美工 UI：移除 `index.css` 紫色漸層背景，改用 `#f1f5f9` 淺灰底＋純白卡片與高對比深色文字，修正紫底灰字不易辨識問題。
- 圖片與手冊修復：重製 `語音轉文字方案比較資訊圖表.png`（1536×1024）與 `assets/` 高清介面截圖（`啟動畫面截圖.png`、`安裝版視窗渲染.png`、`安裝版啟動畫面.png`）；`VoiceType2-圖文使用手冊.html` 改為 Base64 內嵌圖片可獨立開啟。
- 結案 Skill 沉澱：已建立全域 `project-wrapup-shipper` 並同步至本機與雲端技能庫（通過資安掃描）。
- 開機自啟動修復（2026-12-13）：`autostart.rs` 已補上 `StartupApproved\Run` 啟用寫入（`0x02`）與停用檢查，並已於本機重新安裝至 `%LOCALAPPDATA%\VoiceType\voice-type.exe`，實測 `Run` 與 `StartupApproved` 皆已啟用。
## 2026-12-28 v1.0.5 升級與 `/onestack-team` 總檢查
- **領域校正與人名鎖定**：更新 `api.rs` Whisper prompt 與 LLM `system_prompt`，強化上下文連貫修正、科技／AI／創客／教育關鍵字修正，並鎖定「科技教育聊聊天」、「稻香國小邱文盛老師」、「佛光大學許惠美教授」、「S4A協會會長江昭漢」、「楊心國小鄭之婷」。
- **多供應商與模型選擇**：`api.rs`、`lib.rs`、`App.tsx` 支援 STT（Groq / OpenAI）與 LLM（Groq / OpenAI / LM Studio / Ollama）分離設定、模型列表偵測與手動輸入。
- **即時聲頻動畫**：`audio.rs` 透過 `AtomicU32` 計算即時 RMS 音量，`lib.rs` 熱鍵管線同步 emit `recording-state`，`App.tsx` 呈現 9 段動態聲頻波形。
- **一鍵安裝與文件同步**：修正 `一鍵安裝.bat` 支援自動偵測新版與既有安裝檔；同步更新 `CHANGELOG.md`、`STATE.md`、`README.md`、`使用說明.md`、`voicetype-config.example.json`。
- **驗證與環境狀態**：前端 `tsc && vite build` 通過（0 錯誤）；本機已安裝 `Rust 1.101.0` 與 `Visual Studio 2022 Build Tools`，完成 `npm run tauri build`（0 錯誤），產出 `voice-type.exe` 與 `VoiceType_1.0.5_x64-setup.exe`，並已同步更新雲端發布包（含 `SHA256.txt` 與 `VoiceType2-v1.0.5-發布給親友.zip`）及 GitHub Repo。

## 2026-12-31 v1.0.5 使用說明書與資訊圖卡全面升級 (`/onestack-team`)
- **UI 實景截圖更新**：以 Playwright 渲染 `C:\temp\VoiceType2\dist` 最新 v1.0.5 介面，更新 `assets/啟動畫面截圖.png`、`assets/安裝版啟動畫面.png` 與 `assets/安裝版視窗渲染.png`（呈現 STT/LLM 多引擎設定、偵測模型與 v1.0.5 主視窗）。
- **資訊圖卡重製**：透過影像生成管線重繪並轉存 `VoiceType2 語音輸入安裝教學.png`（1344×756）與 `語音轉文字方案比較資訊圖表.png`（1248×832），完整涵蓋 v1.0.5 多引擎（Groq / OpenAI / LM Studio / Ollama）、9 段即時聲頻波形、一鍵安裝.bat 與領域術語／人名鎖定。
- **三格式使用手冊同步**：全面更新 `使用說明.md`、`VoiceType2-圖文使用手冊.html`（4 張高清圖片 Base64 內嵌，Playwright 實測 4/4 載入成功）與 `VoiceType2-圖文使用手冊.docx`，清除所有 v1.0.4 與舊版 F9 寫死／設定檔路徑過時說明。

