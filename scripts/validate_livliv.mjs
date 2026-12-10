#!/usr/bin/env node
/**
 * validate_livliv.mjs
 * 依據 @livliv-dev/player FORMAT.md §8 與 Format 4.3 規範嚴格驗證模型資料夾。
 *
 * 用法：
 *   node scripts/validate_livliv.mjs dist/<charId>
 */
import fs from 'node:fs';
import path from 'node:path';

const VALID_GROUPS = new Set(['head', 'body', 'hair_back', 'hair_side', 'hair_front', 'hair_inner']);
const STANDARD_EXPR_IDS = new Set([
  'smile', 'shy', 'angry', 'sad', 'surprised',
  'puffed', 'tongue_out', 'laugh', 'smirk', 'starry_eyes', 'raised_brow',
]);

const targetArg = process.argv[2];
if (!targetArg) {
  console.error('用法：node scripts/validate_livliv.mjs <modelDir>');
  process.exit(1);
}

const modelDir = path.resolve(targetArg);
const modelPath = path.join(modelDir, 'model.json');

const errors = [];
const warnings = [];

function err(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }

/**
 * 零依賴讀取 PNG 或 WebP 檔頭解析寬高
 */
function readImageDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG: 8-byte signature + IHDR chunk (width at 16, height at 20, big-endian)
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { type: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // WebP: RIFF....WEBP
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { type: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const b0 = buf[21], b1 = buf[22], b2 = buf[23], b3 = buf[24];
      const w = 1 + (((b1 & 0x3f) << 8) | b0);
      const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return { type: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      const w = buf.readUInt16LE(26) & 0x3fff;
      const h = buf.readUInt16LE(28) & 0x3fff;
      return { type: 'webp', width: w, height: h };
    }
  }
  return null;
}

if (!fs.existsSync(modelPath)) {
  console.error(`找不到 model.json：${modelPath}`);
  process.exit(1);
}

let model;
try {
  model = JSON.parse(fs.readFileSync(modelPath, 'utf8'));
} catch (e) {
  console.error(`model.json JSON 解析失敗：${e.message}`);
  process.exit(1);
}

// 1. 頂層欄位檢查
if (model.format !== 'livliv-model') err(`format 必須為 "livliv-model"，目前為 ${JSON.stringify(model.format)}`);
if (model.version !== 4) err(`version 必須為 4，目前為 ${JSON.stringify(model.version)}`);
if (!model.name || typeof model.name !== 'string' || model.name.length > 64) {
  err('name 必須為 1–64 字元的字串');
}
if (!model.meta?.generator?.name) err('meta.generator.name 為必填欄位');

if (!Array.isArray(model.canvas) || model.canvas.length !== 2) {
  err('canvas 必須為 [width, height] 整數陣列');
}
const [CW, CH] = Array.isArray(model.canvas) ? model.canvas : [0, 0];
if (!Number.isInteger(CW) || !Number.isInteger(CH) || CW < 16 || CW > 8192 || CH < 16 || CH > 8192) {
  err(`canvas 數值須為 16–8192 的整數，目前為 [${CW}, ${CH}]`);
}

// 2. anchors 檢查
const anc = model.anchors;
if (!anc || typeof anc !== 'object') {
  err('缺少必填欄位 anchors');
} else {
  for (const k of ['head', 'face', 'neck_y', 'top_y', 'bottom_y', 'hair_root_y']) {
    if (anc[k] === undefined) err(`anchors 缺少必填欄位：${k}`);
  }
  if (anc.body) {
    if (!anc.frame) err('全身模型（具 anchors.body）必須同時提供 anchors.frame');
    if (!Array.isArray(model.requires) || !model.requires.includes('full_body')) {
      err('全身模型（具 anchors.body）必須在 requires 中宣告 "full_body"');
    }
  }
}

// 3. files 檢查
if (model.files && typeof model.files === 'object') {
  for (const [key, relPath] of Object.entries(model.files)) {
    if (typeof relPath !== 'string') continue;
    const full = path.join(modelDir, relPath);
    if (!fs.existsSync(full)) err(`files.${key} 指向的檔案不存在：${relPath}`);
  }
}

// 4. expressions 檢查
const exprIds = new Set();
const hotkeys = new Set();
for (const ex of model.expressions || []) {
  if (!ex.id || !/^[a-z][a-z0-9_]{0,31}$/.test(ex.id)) {
    err(`表情 id 格式不合法：${JSON.stringify(ex.id)}`);
  } else {
    if (exprIds.has(ex.id)) err(`表情 id 重複：${ex.id}`);
    exprIds.add(ex.id);
    if (!STANDARD_EXPR_IDS.has(ex.id) && !ex.id.startsWith('x_')) {
      err(`非標準表情 id 必須以 "x_" 開頭：${ex.id}`);
    }
  }
  if (ex.hotkey) {
    if (hotkeys.has(ex.hotkey)) err(`表情快捷鍵重複：${ex.hotkey}`);
    hotkeys.add(ex.hotkey);
  }
}

// 5. chains 收集
const chainIds = new Set((model.rig?.chains || []).map((c) => c.id));

// 6. layers 檢查
if (!Array.isArray(model.layers) || model.layers.length === 0) {
  err('layers 必須為非空陣列');
} else {
  const layerIds = new Set();
  const byRole = new Map();

  for (const l of model.layers) {
    if (!l.id || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(l.id)) {
      err(`圖層 id 格式不合法：${JSON.stringify(l.id)}`);
    } else if (layerIds.has(l.id)) {
      err(`圖層 id 重複：${l.id}`);
    } else {
      layerIds.add(l.id);
    }

    if (!VALID_GROUPS.has(l.group)) {
      err(`圖層 ${l.id} 的 group 不合法：${JSON.stringify(l.group)}`);
    }

    if (l.role) byRole.set(l.role, l);

    // 座標與邊界檢查
    for (const k of ['x', 'y', 'w', 'h']) {
      if (!Number.isInteger(l[k])) err(`圖層 ${l.id} 的 ${k} 必須為整數（目前為 ${l[k]}）`);
    }
    if (l.x < 0 || l.y < 0 || l.w <= 0 || l.h <= 0 || l.x + l.w > CW || l.y + l.h > CH) {
      err(`圖層 ${l.id} 的邊界框 [${l.x}, ${l.y}, ${l.w}, ${l.h}] 超出畫布 [${CW}, ${CH}]`);
    }

    // 圖片存在性與嚴格尺寸檢查
    const imgFields = [];
    if (l.texture) imgFields.push(['texture', l.texture]);
    if (l.mask) imgFields.push(['mask', l.mask]);
    if (l.talk) imgFields.push(['talk', l.talk]);
    if (l.brow_tex) imgFields.push(['brow_tex', l.brow_tex]);
    if (Array.isArray(l.frames)) {
      l.frames.forEach((f, idx) => imgFields.push([`frames[${idx}]`, f]));
    }

    for (const [fieldName, rel] of imgFields) {
      if (!/^textures\/[A-Za-z0-9_][A-Za-z0-9_.-]*\.(?:webp|png)$/.test(rel)) {
        err(`圖層 ${l.id}.${fieldName} 路徑須符合 textures/*.webp|png：${rel}`);
      }
      const full = path.join(modelDir, rel);
      if (!fs.existsSync(full)) {
        err(`圖層 ${l.id}.${fieldName} 檔案不存在：${rel}`);
        continue;
      }
      const dim = readImageDimensions(full);
      if (!dim) {
        err(`圖層 ${l.id}.${fieldName} 無法辨識為合法 PNG/WebP：${rel}`);
      } else {
        const ext = path.extname(rel).slice(1).toLowerCase();
        if (ext !== dim.type) {
          err(`圖層 ${l.id}.${fieldName} 副檔名 (.${ext}) 與實際格式 (${dim.type}) 不符：${rel}`);
        }
        if (dim.width !== l.w || dim.height !== l.h) {
          err(`圖層 ${l.id}.${fieldName} 像素尺寸 (${dim.width}×${dim.height}) 必須嚴格等於 layer w×h (${l.w}×${l.h})`);
        }
      }
    }

    // mouth frames/visemes 檢查
    if (l.role === 'mouth') {
      if (!Array.isArray(l.frames) || !Array.isArray(l.visemes)) {
        err(`嘴型圖層 ${l.id} 必須同時具備 frames 與 visemes`);
      } else {
        if (l.frames.length !== l.visemes.length) {
          err(`嘴型圖層 ${l.id} 的 frames 長度 (${l.frames.length}) 與 visemes (${l.visemes.length}) 不一致`);
        }
        for (const reqV of ['closed', 'half', 'open']) {
          if (!l.visemes.includes(reqV)) {
            err(`嘴型圖層 ${l.id} 缺少必備 viseme：${reqV}`);
          }
        }
      }
    }

    // expression 檢查
    if ((l.role === 'expr' || l.role === 'expr_brows') && !exprIds.has(l.expression)) {
      err(`圖層 ${l.id} 指向未宣告的表情 id：${l.expression}`);
    }

    // bones 檢查
    for (const b of l.bones || []) {
      if (!chainIds.has(b)) err(`圖層 ${l.id} 綁定了不存在的 rig.chains id：${b}`);
    }
  }

  // clip 引用檢查
  for (const l of model.layers) {
    if (l.clip && !layerIds.has(l.clip)) {
      err(`圖層 ${l.id} 的 clip 指向不存在的圖層：${l.clip}`);
    }
  }

  // 畫面左右（L/R）方向防呆提醒
  const eyeL = byRole.get('eye_L');
  const eyeR = byRole.get('eye_R');
  if (eyeL && eyeR && eyeL.x >= eyeR.x) {
    warn(`畫面左右方向警告：eye_L.x (${eyeL.x}) >= eye_R.x (${eyeR.x})！.livliv 的 L/R 是以畫面（觀眾視角）為準，請確認是否對調。`);
  }
  const irisL = byRole.get('iris_L');
  const irisR = byRole.get('iris_R');
  if (irisL && irisR && irisL.x >= irisR.x) {
    warn(`畫面左右方向警告：iris_L.x (${irisL.x}) >= iris_R.x (${irisR.x})！`);
  }
}

// ---------- 輸出結果 ----------

if (warnings.length > 0) {
  console.warn('\n⚠️  警告：');
  for (const w of warnings) console.warn(`  - ${w}`);
}

if (errors.length > 0) {
  console.error(`\n❌ 驗證失敗，共發現 ${errors.length} 個錯誤：`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`\n✅ Format 4.3 驗證通過！(${model.name}，${model.layers.length} 圖層，${(model.expressions || []).length} 表情)`);
