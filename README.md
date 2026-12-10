# LivLiv Creator（Nano Banana 3 → `.livliv` Format 4.3）

專為 **`@livliv-dev/player`（Format 4.3）** 打造的原生 `.livliv` 角色模型製作套件。  
透過 **Nano Banana 3 參考圖拆層** ＋ **自動化裁切與錨點推算腳本** ＋ **Format 4.3 嚴格驗證器** ＋ **PKWARE ZIP 打包器** ＋ **本機即時預覽器**，讓你可以直接從一張角色立繪產出標準 `.livliv` 單檔模型。

---

## 目錄結構

```text
livliv-creator/
├── package.json                                  # 依賴 pngjs 與 @livliv-dev/player，零繁重前端建置工具
├── README.md                                     # 本說明文件
├── skill/
│   ├── SKILL.md                                  # AI Agent 專用 5 階段 .livliv 製作工作流
│   └── references/
│       └── nb3-livliv-decomposition.md           # 16～22 層規格、Nano Banana 3 Prompt 與物理設定指南
├── templates/
│   └── character.config.example.json             # 角色設定檔範本（表情、物理、軟部位）
├── scripts/
│   ├── build_livliv.mjs                          # 自動去背、統一裁切、計算 anchors、生成 model.json
│   ├── validate_livliv.mjs                       # Format 4.3 規範與圖片尺寸嚴格驗證器
│   ├── pack_livliv.mjs                           # 零依賴標準 .livliv ZIP 打包器
│   └── preview_server.mjs                        # 零依賴本機預覽伺服器（自動掛載本機 @livliv-dev/player）
├── preview/
│   └── index.html                                # 互動式 .livliv 測試器（拖曳載入、表情、參數、捏臉）
├── workspace/                                    # 放置各角色的 raw/ 部件圖與 config.json
└── dist/                                         # 產出的模型資料夾與 .livliv 成品
```

---

## 快速開始

### 1. 安裝依賴

需求環境：**Node.js ≥ 22.2.0**。在 `livliv-creator/` 目錄下執行：

```powershell
cd livliv-creator
npm install
```

### 2. 準備角色素材（推薦交給 AI Agent 執行）

- **使用 AI Agent（推薦）**：直接將角色設定圖貼給 Agent，並指示依照 `livliv-creator/skill/SKILL.md` 的流程，使用 Nano Banana 3 生成 `workspace/<角色ID>/raw/*.png` 與 `workspace/<角色ID>/config.json`。
  > 若想讓 Antigravity 在整個工作區自動偵測此 Skill，可將 `livliv-creator/skill/` 複製為 `.agents/skills/nb3-livliv-creator/`。
- **手動準備**：複製 `templates/character.config.example.json` 到 `workspace/<角色ID>/config.json`，並依 `skill/references/nb3-livliv-decomposition.md` 放入對齊同畫布尺寸的 PNG 部件圖至 `workspace/<角色ID>/raw/`。

### 3. 建構、驗證與打包 `.livliv`

```powershell
# 步驟 1：從 raw/ 部件圖自動裁切、計算 anchors 並產出 dist/<角色ID>/model.json + textures/*.png
npm run build-model -- workspace/<角色ID>

# 步驟 2：依 Format 4.3 規範嚴格檢查模型與每張貼圖尺寸
npm run validate -- dist/<角色ID>

# 步驟 3：打包成單檔 dist/<角色ID>.livliv
npm run pack -- dist/<角色ID>
```

### 4. 本機即時預覽測試

```powershell
npm run preview
```

啟動後在瀏覽器開啟 `http://localhost:4173`，即可：
- 從下拉選單載入 `dist/` 裡剛打包的 `.livliv`（或直接載入 `../player/characters/` 的官方範例角色對照）
- 直接**拖曳任意 `.livliv` / `.zip` 檔案**進視窗測試
- 即時測試滑鼠跟隨、戳頭髮（Poke）、捏拉臉頰（v4.3 Soft Parts）、表情快捷鍵、與 15 個標準參數拉桿

---

## 授權與致謝

本專案延伸自 [livliv-dev/player](https://github.com/livliv-dev/player)（Format 4.3 規範與播放器引擎），採用與上游相同的 **Apache License 2.0** 授權（詳見 [LICENSE](./LICENSE) 與 [NOTICE](./NOTICE)）。
