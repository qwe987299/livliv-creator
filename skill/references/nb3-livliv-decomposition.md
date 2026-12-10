# Nano Banana 3 → `.livliv`（Format 4.3）拆層規範與 Prompt 手冊

本文件定義如何用 Nano Banana 3 直接產出符合 `@livliv-dev/player` Format 4.3 規範的部件貼圖，交由 `scripts/build_livliv.mjs` 自動組裝為 `.livliv` 模型。

---

## 1. 畫布與主圖規格

- **半身模型（建議預設）**：`1024 × 1536`（`2:3`）
- **全身模型（Format 4.1 `full_body`）**：`1536 × 3072`（`1:2`）
- **姿勢與構圖**：
  - 正面對稱自然站姿（`profile.facing = "front"`），頭部置於畫面中上方，頭頂預留約 8%～12% 空間（供抬頭與頭髮擺動）。
  - 雙眼完全張開平視鏡頭，自然微笑閉口。
  - 光影均勻（Flat Anime Cel Shading），線稿乾淨無雜點。
  - 單一純色高對比背景（角色衣服偏深色用 `#FFFFFF`，角色穿白色衣服則用 `#00FF00` 綠幕並於 `config.json` 開啟 `preprocess.removeMatte: true`）。

---

## 2. 標準 `.livliv` 圖層階層表（由底至頂）

> **重要鐵律**：`.livliv` 中所有圖層的 `L` 與 `R` 一律代表**畫面（觀眾視角）的左與右**（`eye_L` 在畫面左側、`eye_R` 在畫面右側）。

| 順序 | 檔名 (`raw/*.png`) | `model.json` ID | `group` | `role` | 預設 `depth` | 拆層與補全重點 |
|---:|---|---|---|---|---:|---|
| 1 | `back_hair.png` | `back_hair` | `hair_back` | — | `-0.35` | 背後長髮／馬尾，**須補齊被脖子與肩膀遮住的髮絲** |
| 2 | `body.png` | `body` | `body` | — | `0` | 軀幹、服裝與脖子，**脖子須往上延伸至下巴後方至少 +30px**，避免抬頭漏縫 |
| 3 | `inner_hair.png`（選） | `inner_hair` | `hair_inner` | — | `0` | 頸部與臉側之間的内層暗部髮絲 |
| 4 | `face.png` | `face` | `head` | — | `0` | **乾淨無五官臉底**（移除眉毛、眼睛、嘴巴、瀏海，補齊完整額頭與皮膚底色，保留鼻子與耳朵） |
| 5 | `eye_L_closed.png` | `eye_L_closed` | `head` | `lid_L` | `0` | 畫面左眼閉眼睫毛線（略帶自然弧度） |
| 6 | `eye_L.png` + `eye_L_mask.png` | `eye_L` | `head` | `eye_L` | `0` | 畫面左眼開眼框（上下睫毛＋**純空白眼白，不含虹膜**）＋同框無損眼白遮罩 |
| 7 | `iris_L.png` | `iris_L` | `head` | `iris_L` | `0` | 畫面左眼虹膜（含瞳孔與眼內高光，受 `clip: "eye_L"` 裁切） |
| 8 | `shine_L.png`（選） | `shine_L` | `head` | `shine_L` | `0` | 獨立果凍高光（若想讓高光與虹膜分開微動） |
| 9 | `eye_R_closed.png` | `eye_R_closed` | `head` | `lid_R` | `0` | 畫面右眼閉眼睫毛線 |
| 10 | `eye_R.png` + `eye_R_mask.png` | `eye_R` | `head` | `eye_R` | `0` | 畫面右眼開眼框（上下睫毛＋純空白眼白，不含虹膜）＋同框無損眼白遮罩 |
| 11 | `iris_R.png` | `iris_R` | `head` | `iris_R` | `0` | 畫面右眼虹膜（受 `clip: "eye_R"` 裁切） |
| 12 | `shine_R.png`（選） | `shine_R` | `head` | `shine_R` | `0` | 畫面右眼獨立高光 |
| 13 | `mouth_closed.png` 等 3～6 檔 | `mouth` | `head` | `mouth` | `0` | 換幀嘴型：`closed`、`half`、`open`（必填），建議加 `round`、`wide`、`shut` |
| 14 | `expr_<id>.png` + `expr_<id>_talk.png`（選） | `expr_<id>` | `head` | `expr` | `0` | 整塊臉部表情疊圖（含眼/臉紅/情緒特效）＋說話時用的無嘴版 `talk` |
| 15 | `side_hair.png` | `side_hair` | `hair_side` | — | `+0.10` | 兩側鬢髮（若過長需垂墜於肩前） |
| 16 | `front_hair.png` | `front_hair` | `hair_front` | — | `+0.15` | 前瀏海與頭頂髮冠（建議設 `fall: 0.4`） |
| 17 | `brows.png` | `brows` | `head` | — | `0` | 中性雙眉（繪製於瀏海之上，自動實現動漫透眉效果） |
| 18 | `expr_<id>_brows.png`（選） | `expr_<id>_brows` | `head` | `expr_brows` | `0` | 該表情專屬眉毛（繪製於瀏海之上，與 `brows: "redrawn"` 搭配） |

> 註：額外獨立配件（如呆毛 `ahoge.png`、飄帶 `ribbon.png`、貓耳等）可於 `config.json` 的 `extraLayers` 宣告並掛載 `rig.chains`。

---

## 3. Nano Banana 3 分組生成 Prompt 範本

每次呼叫 Nano Banana 3 時，**務必附上 `master.png` 作為參考圖**，並維持完全相同的構圖、比例、線條粗細與上色風格：

### A. 乾淨臉底 (`face.png`)
> Keep exact pixel alignment, pose, lineart style, and proportions of the reference image. Isolate ONLY the head skin, ears, and nose on a flat solid `#00FF00` background. Completely remove all hair (bangs, side hair, back hair), eyebrows, eyes, eyelashes, and mouth, and cleanly inpaint the forehead and facial skin behind them with smooth matching anime cel shading. Remove the neck and body below the jawline.

### B. 身體與加長脖子 (`body.png`)
> Keep exact pixel alignment and proportions of the reference image. Isolate ONLY the neck, shoulders, torso, arms, and outfit on a flat solid `#00FF00` background. Completely remove the head and all hair. Extend the neck skin upward generously by about 30 pixels past the original chin line so tilting the head never shows a gap, and cleanly inpaint the shoulders and collar behind any hair strands.

### C. 後髮 / 側髮 / 前瀏海 (`back_hair.png`, `side_hair.png`, `front_hair.png`)
> Keep exact pixel alignment with the reference image. Isolate ONLY the [back hair behind the neck and shoulders / framing side hair locks / front bangs and crown hair] on a flat solid `#00FF00` background. Cleanly inpaint any regions that were covered by [the neck and body / bangs / face], keeping exact anime lineart and shading.

### D. 眼眶空白眼白 (`eye_L.png`, `eye_R.png`) 與虹膜 (`iris_L.png`, `iris_R.png`)
- **眼眶與空白眼白**：
  > Keep exact pixel alignment with the reference image. Isolate ONLY both open eyes' upper lashes, lower lashes, double-eyelid crease, and clean blank white sclera on a flat solid `#00FF00` background. Completely remove the irises and pupils inside the eyes, filling the sclera cleanly with soft anime eye-white shading.
  （產生後若左右眼在同一張圖，可沿畫布中線切分或直接分別產出 `eye_L.png` / `eye_R.png`；`eye_L_mask.png` 與 `eye_R_mask.png` 為對應眼白區域的純白剪影。）
- **虹膜**：
  > Keep exact pixel alignment with the reference image. Isolate ONLY the two colored irises with pupils and glossy highlights on a flat solid `#00FF00` background. Remove all lashes, sclera, skin, and hair.

### E. 換幀嘴型 (`mouth_closed.png`, `mouth_half.png`, `mouth_open.png`, `mouth_round.png`, `mouth_wide.png`)
> Keep exact pixel alignment with the reference image. Isolate ONLY the character's mouth on a flat solid `#00FF00` background, at the exact same mouth position as the reference image. Draw the mouth in the **[closed gentle smile / half-open speaking / wide-open "A" showing upper teeth and tongue / small rounded "O/U" pout / wide smiling "I/E" showing teeth]** shape, matching the exact anime lineart and colors.

### F. 表情疊圖 (`expr_<id>.png` 與 `expr_<id>_talk.png`)
> Keep exact pixel alignment with the reference image. Draw ONLY the facial region (eyes, brows, blush, mouth, and emotion marks) for a **[happy smile / shy blushing / angry / sad teary]** expression on a flat solid `#00FF00` background, with feathered matching skin around the eyes and cheeks so it blends seamlessly over the clean face base.
- 生成 `expr_<id>_talk.png` 時，加上：`Same exact expression patch, but completely remove the mouth and fill the mouth area with clean matching cheek/chin skin so the separate animated mouth layer can render on top.`

---

## 4. Format 4.3 進階互動設定（`rig.chains` 與 `rig.parts`）

在 `config.json` 中可直接啟用 `@livliv-dev/player` 的進階物理，不需改動任何程式碼：

### 獨立擺動繩鏈（`rig.chains`：呆毛、飄帶、雙馬尾）
```json
"chains": [
  {
    "id": "ahoge_chain",
    "attach": "head",
    "points": [[512, 180], [520, 130], [545, 95]],
    "k": [95, 55],
    "damp": 5.5,
    "drive": 1.2,
    "hang": 0.15,
    "wind": 1.0
  }
]
```
並在 `extraLayers` 對應圖層加上 `"bones": ["ahoge_chain"]`。

### v4.3 軟部位（`rig.parts`：動物耳與可捏拉臉頰）
```json
"parts": [
  {
    "kind": "ear",
    "id": "ear_L",
    "spine": [[410, 220], [365, 135]],
    "width": [58, 28],
    "hz": 5.5,
    "damp": 0.45,
    "twitch": 8
  },
  {
    "kind": "cheek",
    "id": "cheek_L",
    "center": [420, 485],
    "radius": [48, 36],
    "reach": 10
  },
  {
    "kind": "cheek",
    "id": "cheek_R",
    "center": [604, 485],
    "radius": [48, 36],
    "reach": 10
  }
]
```
- `ear`：角色轉頭時耳朵會自然跟隨晃動，並每隔數秒自動隨機抖動。
- `cheek`：在預覽器中直接用滑鼠按壓或拖拉臉頰即可產生真實 Q 彈捏臉與回彈效果。
