---
name: nb3-livliv-creator
description: >-
  從單張角色參考圖出發，使用 Nano Banana 3 原生拆解為符合 @livliv-dev/player
  Format 4.3 規範的 .livliv 單檔模型（含自動裁切、錨點推算、換幀嘴型、表情貼圖、
  軟部位物理與 Format 4.3 嚴格驗證打包）。當使用者想製作、改造、驗證或打包 .livliv
  角色模型時使用。
---

# Nano Banana 3 → `.livliv`（Format 4.3）原生模型製作工作流

將單張角色立繪或設定圖，直接轉化為符合 `@livliv-dev/player`（Format 4.3）標準的 **`.livliv` 單檔模型**。  
相較傳統 47 層 Live2D 拆法，`.livliv` 僅需 **16～22 層核心部件**，並充分發揮 Nano Banana 3 擅長繪製「多格嘴型（`visemes`）」與「整塊臉部表情貼圖（`expr`）」的優勢。

> 開始拆圖前，務必先閱讀完整拆層規格與 Prompt 範本：[references/nb3-livliv-decomposition.md](./references/nb3-livliv-decomposition.md)。

---

## 五階段標準製作流程

### 階段 1：鎖定標準正面主圖（Master Front Sheet）
1. 在 `livliv-creator/workspace/<charId>/` 建立角色目錄，並從 `templates/character.config.example.json` 複製建立 `config.json`。
2. 使用 Nano Banana 3（優先使用內建 `image-generator` 子代理；若額度受限則可使用使用者提供的 Google AI Studio `gemini-3-pro-image-preview` API，切勿將 API Key 提交到版本控制）生成標準主圖：
   - **半身模型（預設）**：`1024×1536`（`2:3` 畫布），正面對稱站姿、雙眼睜開平視、自然閉口微笑、均勻平光動漫賽璐璐上色、高對比純色背景（角色若穿白衣請改用純綠 `#00FF00` 或中性灰底）。
   - **全身模型（選用）**：`1536×3072`（`1:2` 畫布），雙腳站立於地面，並於 `config.json` 設定 `requires: ["full_body"]` 與 `anchorsOverride.body` / `anchorsOverride.frame`。
3. 將鎖定的主圖存為 `workspace/<charId>/raw/master.png`。

### 階段 2：Nano Banana 3 分組像素對齊拆層
一律以 `master.png` 作為視覺參考圖，在**完全相同的畫布尺寸與像素位置**下，分批生成以下部件至 `workspace/<charId>/raw/`（完整清單與 Prompt 見 [references/nb3-livliv-decomposition.md](./references/nb3-livliv-decomposition.md)）：
1. **結構底層（6 層）**：`back_hair.png`、`body.png`（脖子須往上延伸進下巴內側）、`inner_hair.png`（選填）、`face.png`（去瀏海、去五官的乾淨臉底）、`side_hair.png`、`front_hair.png`、`brows.png`。
2. **眼睛組（畫面左 `L` / 畫面右 `R`，共 8 層）**：
   - `eye_L.png` / `eye_R.png`（開眼睫毛與空白眼白，**不含虹膜**）
   - `eye_L_mask.png` / `eye_R_mask.png`（純白無損眼白遮罩，對應 `eye_L`/`eye_R` 內部區域）
   - `iris_L.png` / `iris_R.png`（獨立虹膜與瞳孔；可選填 `shine_L.png` / `shine_R.png` 高光）
   - `eye_L_closed.png` / `eye_R_closed.png`（閉眼睫毛線）
3. **換幀嘴型組（至少 3 格，建議 5～6 格）**：
   - `mouth_closed.png`、`mouth_half.png`、`mouth_open.png`、`mouth_round.png`、`mouth_wide.png`（選填 `mouth_shut.png`）
4. **整塊臉部表情組（選填，極度推薦）**：
   - 每個標準表情（`smile`, `shy`, `angry`, `sad`, `surprised`, `starry_eyes` 等）產出：
     - `expr_<id>.png`（完整表情貼圖）
     - `expr_<id>_talk.png`（同一表情但**去掉嘴巴**，供角色邊做表情邊說話時切換）
     - 若表情重畫眉毛，另附 `expr_<id>_brows.png`（畫在瀏海上方）與 `expr_<id>_newbrows.png`（選填）
5. **獨立擺動配件與軟部位（選填）**：
   - 呆毛、飄帶、雙馬尾可另存部件圖，並在 `config.json` 設定 `rig.chains`。
   - 動物耳（`ear`）、可捏拉臉頰（`cheek`）、軟質量（`mass`）直接於 `config.json` 的 `rig.parts` 宣告座標，無須額外改圖。

### 階段 3：自動化裁切、錨點推算與生成 `model.json`
請使用者執行建構腳本（會自動完成去背、同層多圖共框裁切、計算 `anchors`、產生 `avatar.png` / `cover.png` / 合成檢查圖）：
```powershell
cd livliv-creator
npm run build-model -- workspace/<charId>
```
接著用 `read_file` 檢視 `dist/<charId>/debug_composite.png`，確認：
- 所有圖層位置對齊無位移、無白邊／綠邊殘留。
- 畫面左 `eye_L` 與畫面右 `eye_R` 沒有顛倒。
- 眼白遮罩與虹膜對齊、嘴型各影格位置一致。

### 階段 4：Format 4.3 嚴格驗證與打包 `.livliv`
請使用者執行驗證與打包：
```powershell
npm run validate -- dist/<charId>
npm run pack -- dist/<charId>
```
確認驗證器回報 **0 個錯誤**（所有貼圖尺寸嚴格等於 `w × h`、所有參考 ID 存在、座標未超出畫布），並於 `dist/<charId>.livliv` 產出成品。

### 階段 5：本機互動預覽驗收
請使用者啟動預覽伺服器並在瀏覽器開啟 `http://localhost:4173`：
```powershell
npm run preview
```
於瀏覽器測試：轉頭立體感、眨眼與眼珠跟隨、說話嘴型切換、表情切換、頭髮物理擺動與軟部位互動（如捏臉頰／動物耳抖動）。

---

## 不可妥協的 Format 4.3 品質鐵律

| 檢查項目 | 規範要求 |
|---|---|
| **左右方向（L / R）** | 圖層 `id` 與 `role` 中的 `L` / `R` 一律指**畫面（觀眾視角）的左與右**（`eye_L.x < eye_R.x`） |
| **同層嚴格等尺寸** | 單一圖層的所有附屬圖片（`texture`、`mask`、`frames[]`、`talk`、`brow_tex`）像素寬高必須**完全等於 `w × h`** |
| **Straight Alpha** | 所有 PNG 貼圖須為直通透明（非 premultiplied），眼白 `mask` 必須無損 |
| **嘴型最低門檻** | `role: "mouth"` 至少須有 `closed`、`half`、`open` 3 格 `visemes` |
| **表情命名規則** | 優先使用 Format 4 標準 ID（`smile`, `shy`, `angry`, `sad`, `surprised`, `puffed`, `tongue_out`, `laugh`, `smirk`, `starry_eyes`, `raised_brow`）；自訂表情 ID 必須以 `x_` 開頭 |
| **ZIP 打包規則** | `model.json` 置於第一個條目；`model.json` 與所有貼圖採 Store（method 0 不壓縮）；僅 `keyforms.json` 使用 Deflate |
