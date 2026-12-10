#!/usr/bin/env node
/**
 * build_livliv.mjs
 * 從 workspace/<char>/raw/*.png 與 config.json 自動建構符合 @livliv-dev/player Format 4.3 的模型資料夾。
 *
 * 用法：
 *   node scripts/build_livliv.mjs workspace/<charId> [outDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const STANDARD_EXPRESSION_IDS = new Set([
  'smile', 'shy', 'angry', 'sad', 'surprised',
  'puffed', 'tongue_out', 'laugh', 'smirk', 'starry_eyes', 'raised_brow',
]);

const VISEME_ORDER = ['closed', 'half', 'open', 'round', 'wide', 'shut'];

function usageAndExit(msg) {
  if (msg) console.error(`錯誤：${msg}`);
  console.error('用法：node scripts/build_livliv.mjs workspace/<charId> [outDir]');
  process.exit(1);
}

const inputArg = process.argv[2];
if (!inputArg) usageAndExit('請指定角色工作目錄路徑。');

const charDir = path.resolve(inputArg);
const configPath = path.join(charDir, 'config.json');
const rawDir = path.join(charDir, 'raw');

if (!fs.existsSync(configPath)) usageAndExit(`找不到設定檔：${configPath}`);
if (!fs.existsSync(rawDir)) usageAndExit(`找不到素材目錄：${rawDir}`);

const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const charId = config.id || path.basename(charDir);
const outDir = process.argv[3]
  ? path.resolve(process.argv[3])
  : path.resolve(path.dirname(charDir), '..', 'dist', charId);
const texDir = path.join(outDir, 'textures');

fs.mkdirSync(texDir, { recursive: true });

const [CANVAS_W, CANVAS_H] = config.canvas || [1024, 1536];
const PAD = config.preprocess?.padding ?? 4;
const REMOVE_MATTE = Boolean(config.preprocess?.removeMatte);
const MATTE_COLOR = config.preprocess?.matteColor || 'auto';
const MATTE_TOL = config.preprocess?.matteTolerance ?? 28;

// ---------- PNG 工具函式 ----------

function createEmpty(w, h) {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  return png;
}

function readPngIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const png = PNG.sync.read(fs.readFileSync(filePath));
  if (png.width !== CANVAS_W || png.height !== CANVAS_H) {
    throw new Error(
      `圖片尺寸不符合畫布規格：${path.basename(filePath)} 為 ${png.width}×${png.height}，預期 ${CANVAS_W}×${CANVAS_H}`
    );
  }
  return REMOVE_MATTE ? stripBorderMatte(png, MATTE_COLOR, MATTE_TOL) : png;
}

function colorDist(r1, g1, b1, r2, g2, b2) {
  return Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2));
}

/**
 * 邊界 Flood-Fill 去背 + 輕微綠幕/白底去色邊（Straight Alpha）
 */
function stripBorderMatte(src, matteSpec, tol) {
  const W = src.width;
  const H = src.height;
  const out = new PNG({ width: W, height: H });
  src.data.copy(out.data);

  // 若四角已經透明，視為已完成去背
  const corners = [
    0,
    (W - 1) * 4,
    ((H - 1) * W) * 4,
    ((H - 1) * W + (W - 1)) * 4,
  ];
  const transparentCorners = corners.filter((i) => out.data[i + 3] < 16).length;
  if (transparentCorners >= 3) return out;

  let mr = out.data[0];
  let mg = out.data[1];
  let mb = out.data[2];
  if (matteSpec === 'green') { mr = 0; mg = 255; mb = 0; }
  else if (matteSpec === 'white') { mr = 255; mg = 255; mb = 255; }

  const visited = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  let head = 0;
  let tail = 0;

  const tryPush = (x, y) => {
    const p = y * W + x;
    if (visited[p]) return;
    const idx = p * 4;
    if (out.data[idx + 3] === 0 || colorDist(out.data[idx], out.data[idx + 1], out.data[idx + 2], mr, mg, mb) <= tol) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < W; x++) { tryPush(x, 0); tryPush(x, H - 1); }
  for (let y = 0; y < H; y++) { tryPush(0, y); tryPush(W - 1, y); }

  while (head < tail) {
    const p = queue[head++];
    const idx = p * 4;
    out.data[idx] = 0;
    out.data[idx + 1] = 0;
    out.data[idx + 2] = 0;
    out.data[idx + 3] = 0;

    const x = p % W;
    const y = (p - x) / W;
    if (x > 0) tryPush(x - 1, y);
    if (x + 1 < W) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y + 1 < H) tryPush(x, y + 1);
  }

  // 若是綠幕，針對殘留邊緣做簡單去溢色（chroma despill）
  const isGreenMatte = mg > 180 && mg - Math.max(mr, mb) > 80;
  if (isGreenMatte) {
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] === 0) continue;
      const r = out.data[i];
      const g = out.data[i + 1];
      const b = out.data[i + 2];
      const maxRB = Math.max(r, b);
      if (g > maxRB + 24) {
        out.data[i + 1] = Math.round(maxRB + (g - maxRB) * 0.35);
      }
    }
  }

  // 若是洋紅幕 (#FF00FF)，一併清除封閉內部洋紅空洞（如手臂與裙子之間）並去除邊緣洋紅溢色
  const isMagentaMatte = mr > 200 && mb > 200 && mg < 80;
  if (isMagentaMatte) {
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] === 0) continue;
      const r = out.data[i];
      const g = out.data[i + 1];
      const b = out.data[i + 2];
      const minRB = Math.min(r, b);
      const magStrength = minRB - g;

      // 封閉區域內的純洋紅或強烈洋紅像素直接去背
      if (colorDist(r, g, b, mr, mg, mb) <= tol + 28 || (magStrength > 105 && Math.abs(r - b) < 75)) {
        out.data[i] = 0;
        out.data[i + 1] = 0;
        out.data[i + 2] = 0;
        out.data[i + 3] = 0;
        continue;
      }

      // 邊緣抗鋸齒造成的淡洋紅溢色（despill + 柔和透明）
      if (magStrength > 22 && Math.abs(r - b) < 70) {
        const spill = Math.min(1, (magStrength - 22) / 85);
        out.data[i] = Math.round(r - (r - g) * spill * 0.85);
        out.data[i + 2] = Math.round(b - (b - g) * spill * 0.85);
        if (magStrength > 55) {
          out.data[i + 3] = Math.round(out.data[i + 3] * (1 - spill * 0.75));
        }
      }
    }
  }

  return out;
}

function splitHalf(src, side) {
  const mid = Math.floor(src.width / 2);
  const out = createEmpty(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    const xStart = side === 'L' ? 0 : mid;
    const xEnd = side === 'L' ? mid : src.width;
    for (let x = xStart; x < xEnd; x++) {
      const i = (y * src.width + x) * 4;
      if (src.data[i + 3] === 0) continue;
      out.data[i] = src.data[i];
      out.data[i + 1] = src.data[i + 1];
      out.data[i + 2] = src.data[i + 2];
      out.data[i + 3] = src.data[i + 3];
    }
  }
  return out;
}

function findBBox(png, alphaThreshold = 8) {
  let minX = png.width;
  let minY = png.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      if (png.data[(y * png.width + x) * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function unionBBoxes(boxes, pad = PAD) {
  const valid = boxes.filter(Boolean);
  if (valid.length === 0) return null;
  let x0 = CANVAS_W;
  let y0 = CANVAS_H;
  let x1 = 0;
  let y1 = 0;
  for (const b of valid) {
    if (b.x < x0) x0 = b.x;
    if (b.y < y0) y0 = b.y;
    if (b.x + b.w - 1 > x1) x1 = b.x + b.w - 1;
    if (b.y + b.h - 1 > y1) y1 = b.y + b.h - 1;
  }
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(CANVAS_W - 1, x1 + pad);
  y1 = Math.min(CANVAS_H - 1, y1 + pad);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function cropToBox(png, box) {
  const cropped = createEmpty(box.w, box.h);
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      const si = ((box.y + y) * png.width + (box.x + x)) * 4;
      const di = (y * box.w + x) * 4;
      cropped.data[di] = png.data[si];
      cropped.data[di + 1] = png.data[si + 1];
      cropped.data[di + 2] = png.data[si + 2];
      cropped.data[di + 3] = png.data[si + 3];
    }
  }
  return cropped;
}

function saveTexture(png, box, relName) {
  const cropped = cropToBox(png, box);
  const fullPath = path.join(texDir, relName);
  fs.writeFileSync(fullPath, PNG.sync.write(cropped));
  return `textures/${relName}`;
}

/**
 * 若未手動提供 eye_*_mask.png，嘗試從開眼圖中的高亮度眼白自動生成無損遮罩
 */
function inferScleraMask(eyePng) {
  const mask = createEmpty(eyePng.width, eyePng.height);
  for (let i = 0; i < eyePng.data.length; i += 4) {
    const r = eyePng.data[i];
    const g = eyePng.data[i + 1];
    const b = eyePng.data[i + 2];
    const a = eyePng.data[i + 3];
    if (a < 24) continue;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (luma > 168 && sat < 65) {
      mask.data[i] = 255;
      mask.data[i + 1] = 255;
      mask.data[i + 2] = 255;
      mask.data[i + 3] = a;
    }
  }
  return mask;
}

function alphaComposite(dst, src, dx = 0, dy = 0) {
  const W = dst.width;
  const H = dst.height;
  for (let y = 0; y < src.height; y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= H) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = x + dx;
      if (tx < 0 || tx >= W) continue;
      const si = (y * src.width + x) * 4;
      const sa = src.data[si + 3] / 255;
      if (sa <= 0.001) continue;
      const di = (ty * W + tx) * 4;
      const da = dst.data[di + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA > 0) {
        dst.data[di] = Math.round((src.data[si] * sa + dst.data[di] * da * (1 - sa)) / outA);
        dst.data[di + 1] = Math.round((src.data[si + 1] * sa + dst.data[di + 1] * da * (1 - sa)) / outA);
        dst.data[di + 2] = Math.round((src.data[si + 2] * sa + dst.data[di + 2] * da * (1 - sa)) / outA);
        dst.data[di + 3] = Math.round(outA * 255);
      }
    }
  }
}

function resizeNearestOrBox(src, dstW, dstH) {
  const out = createEmpty(dstW, dstH);
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y / dstH) * src.height));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x / dstW) * src.width));
      const si = (sy * src.width + sx) * 4;
      const di = (y * dstW + x) * 4;
      out.data[di] = src.data[si];
      out.data[di + 1] = src.data[si + 1];
      out.data[di + 2] = src.data[si + 2];
      out.data[di + 3] = src.data[si + 3];
    }
  }
  return out;
}

// ---------- 1. 讀取原始部件圖 ----------

console.log(`正在建構 .livliv 模型：${config.name || charId} (${CANVAS_W}×${CANVAS_H})`);

const raw = {
  back_hair: readPngIfExists(path.join(rawDir, 'back_hair.png')),
  body: readPngIfExists(path.join(rawDir, 'body.png')),
  inner_hair: readPngIfExists(path.join(rawDir, 'inner_hair.png')),
  face: readPngIfExists(path.join(rawDir, 'face.png')),
  side_hair: readPngIfExists(path.join(rawDir, 'side_hair.png')),
  front_hair: readPngIfExists(path.join(rawDir, 'front_hair.png')),
  brows: readPngIfExists(path.join(rawDir, 'brows.png')),
};

// 若左右眼未分開，支援自動由 eyes.png / iris.png / eyes_closed.png 沿中線拆成畫面左 L、畫面右 R
const eyesCombined = readPngIfExists(path.join(rawDir, 'eyes.png'));
const irisCombined = readPngIfExists(path.join(rawDir, 'iris.png'));
const eyesClosedCombined = readPngIfExists(path.join(rawDir, 'eyes_closed.png'));
const eyesMaskCombined = readPngIfExists(path.join(rawDir, 'eyes_mask.png'));
const shineCombined = readPngIfExists(path.join(rawDir, 'shine.png'));

for (const side of ['L', 'R']) {
  raw[`eye_${side}`] =
    readPngIfExists(path.join(rawDir, `eye_${side}.png`)) ||
    (eyesCombined ? splitHalf(eyesCombined, side) : null);
  raw[`eye_${side}_mask`] =
    readPngIfExists(path.join(rawDir, `eye_${side}_mask.png`)) ||
    (eyesMaskCombined ? splitHalf(eyesMaskCombined, side) : null);
  raw[`eye_${side}_closed`] =
    readPngIfExists(path.join(rawDir, `eye_${side}_closed.png`)) ||
    (eyesClosedCombined ? splitHalf(eyesClosedCombined, side) : null);
  raw[`iris_${side}`] =
    readPngIfExists(path.join(rawDir, `iris_${side}.png`)) ||
    (irisCombined ? splitHalf(irisCombined, side) : null);
  raw[`shine_${side}`] =
    readPngIfExists(path.join(rawDir, `shine_${side}.png`)) ||
    (shineCombined ? splitHalf(shineCombined, side) : null);
}

if (!raw.face && !raw.body) {
  usageAndExit('raw/ 目錄中至少需要 face.png 或 body.png。');
}

// 清空舊的 textures/
for (const f of fs.readdirSync(texDir)) {
  fs.unlinkSync(path.join(texDir, f));
}

// ---------- 2. 依繪製順序組裝 layers ----------

const layers = [];
const layerBoxes = {};
const neutralComposite = createEmpty(CANVAS_W, CANVAS_H);

function pushSingleLayer(id, png, opts) {
  if (!png) return null;
  const rawBox = findBBox(png);
  if (!rawBox) {
    console.warn(`略過空白圖層：${id}`);
    return null;
  }
  const box = unionBBoxes([rawBox], opts.pad ?? PAD);
  const texture = saveTexture(png, box, `${id}.png`);
  const layer = {
    id,
    texture,
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    group: opts.group,
    depth: opts.depth ?? 0,
  };
  if (opts.role) layer.role = opts.role;
  if (opts.pivot) layer.pivot = opts.pivot;
  if (opts.clip) layer.clip = opts.clip;
  if (opts.range) layer.range = opts.range;
  if (opts.fall !== undefined) layer.fall = opts.fall;
  if (opts.bones) layer.bones = opts.bones;
  if (opts.rigid) layer.rigid = opts.rigid;

  layers.push(layer);
  layerBoxes[id] = { raw: rawBox, box };
  if (opts.includeInNeutral !== false) {
    alphaComposite(neutralComposite, cropToBox(png, box), box.x, box.y);
  }
  return layer;
}

// 1) 後髮、身體、內層髮、臉底
pushSingleLayer('back_hair', raw.back_hair, { group: 'hair_back', depth: -0.35 });
pushSingleLayer('body', raw.body, { group: 'body', depth: 0 });
pushSingleLayer('inner_hair', raw.inner_hair, { group: 'hair_inner', depth: 0 });
pushSingleLayer('face', raw.face, { group: 'head', depth: 0 });

// 2) 眼睛組（畫面左 L、畫面右 R）
const eyeAnchors = [];
for (const side of ['L', 'R']) {
  const closedPng = raw[`eye_${side}_closed`];
  const openPng = raw[`eye_${side}`];
  let maskPng = raw[`eye_${side}_mask`];
  const irisPng = raw[`iris_${side}`];
  const shinePng = raw[`shine_${side}`];

  pushSingleLayer(`eye_${side}_closed`, closedPng, {
    group: 'head',
    depth: 0,
    role: `lid_${side}`,
    includeInNeutral: false,
  });

  if (openPng) {
    if (!maskPng) {
      console.warn(`未找到 eye_${side}_mask.png，已自動由 eye_${side}.png 推算眼白遮罩（建議手動微調以達最佳裁切）。`);
      maskPng = inferScleraMask(openPng);
    }
    const openRaw = findBBox(openPng);
    const maskRaw = findBBox(maskPng);
    const box = unionBBoxes([openRaw, maskRaw], PAD);
    if (box && openRaw) {
      const texture = saveTexture(openPng, box, `eye_${side}.png`);
      const maskTex = saveTexture(maskPng, box, `eye_${side}_mask.png`);
      const pivot = [
        Number((openRaw.x + openRaw.w / 2).toFixed(2)),
        Number((openRaw.y + openRaw.h * 0.58).toFixed(2)),
      ];
      layers.push({
        id: `eye_${side}`,
        texture,
        mask: maskTex,
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        group: 'head',
        depth: 0,
        role: `eye_${side}`,
        pivot,
      });
      layerBoxes[`eye_${side}`] = { raw: openRaw, box };
      eyeAnchors.push([openRaw.x, openRaw.y, openRaw.x + openRaw.w, openRaw.y + openRaw.h]);
      alphaComposite(neutralComposite, cropToBox(openPng, box), box.x, box.y);

      if (irisPng) {
        const irisRaw = findBBox(irisPng);
        const irisBox = unionBBoxes([irisRaw], PAD);
        if (irisBox && irisRaw) {
          const rangeX = Number(Math.max(4, (openRaw.w - irisRaw.w) * 0.45 + 4).toFixed(2));
          const rangeY = Number(Math.max(3, (openRaw.h - irisRaw.h) * 0.4 + 3).toFixed(2));
          pushSingleLayer(`iris_${side}`, irisPng, {
            group: 'head',
            depth: 0,
            role: `iris_${side}`,
            pivot,
            clip: `eye_${side}`,
            range: [rangeX, rangeY],
          });

          if (shinePng) {
            pushSingleLayer(`shine_${side}`, shinePng, {
              group: 'head',
              depth: 0,
              role: `shine_${side}`,
              range: [Number((rangeX * 1.15).toFixed(2)), Number((rangeY * 1.15).toFixed(2))],
            });
          }
        }
      }
    }
  }
}

// 3) 換幀嘴型組（所有 viseme 影格共用統一 Bounding Box，嚴格滿足 w × h 規範）
const mouthFramesData = [];
for (const viseme of VISEME_ORDER) {
  const png = readPngIfExists(path.join(rawDir, `mouth_${viseme}.png`));
  if (png) {
    const rawBox = findBBox(png);
    if (rawBox) mouthFramesData.push({ viseme, png, rawBox });
  }
}

let mouthRawBox = null;
if (mouthFramesData.length > 0) {
  const unionBox = unionBBoxes(mouthFramesData.map((m) => m.rawBox), PAD);
  const frames = [];
  const visemes = [];
  mouthFramesData.forEach((m, idx) => {
    const rel = saveTexture(m.png, unionBox, `mouth_f${idx}.png`);
    frames.push(rel);
    visemes.push(m.viseme);
  });
  const baseMouth = mouthFramesData.find((m) => m.viseme === 'closed') || mouthFramesData[0];
  const baseTex = saveTexture(baseMouth.png, unionBox, 'mouth.png');
  mouthRawBox = baseMouth.rawBox;
  const mouthPivot = [
    Number((mouthRawBox.x + mouthRawBox.w / 2).toFixed(2)),
    Number((mouthRawBox.y + mouthRawBox.h * 0.35).toFixed(2)),
  ];
  layers.push({
    id: 'mouth',
    texture: baseTex,
    frames,
    visemes,
    x: unionBox.x,
    y: unionBox.y,
    w: unionBox.w,
    h: unionBox.h,
    group: 'head',
    depth: 0,
    role: 'mouth',
    pivot: mouthPivot,
  });
  layerBoxes.mouth = { raw: mouthRawBox, box: unionBox };
  alphaComposite(neutralComposite, cropToBox(baseMouth.png, unionBox), unionBox.x, unionBox.y);
}

// 4) 整塊臉部表情疊圖（expr_<id> + talk 無嘴版 + 可選 newbrows，同層共框）
const activeExpressions = [];
const exprBrowLayersToAppend = [];

for (const expr of config.expressions || []) {
  const exprPng = readPngIfExists(path.join(rawDir, `expr_${expr.id}.png`));
  if (!exprPng) continue;

  const talkPng = readPngIfExists(path.join(rawDir, `expr_${expr.id}_talk.png`));
  const newBrowsPng = readPngIfExists(path.join(rawDir, `expr_${expr.id}_newbrows.png`));
  const overBrowsPng = readPngIfExists(path.join(rawDir, `expr_${expr.id}_brows.png`));

  const exprRaw = findBBox(exprPng);
  const talkRaw = talkPng ? findBBox(talkPng) : null;
  const nbRaw = newBrowsPng ? findBBox(newBrowsPng) : null;
  const box = unionBBoxes([exprRaw, talkRaw, nbRaw], PAD);
  if (!box) continue;

  const entry = {
    id: STANDARD_EXPRESSION_IDS.has(expr.id) || expr.id.startsWith('x_') ? expr.id : `x_${expr.id}`,
    label: expr.label || { en: expr.id },
  };
  if (expr.hotkey) entry.hotkey = String(expr.hotkey);
  activeExpressions.push(entry);

  const layer = {
    id: `expr_${entry.id}`,
    texture: saveTexture(exprPng, box, `expr_${entry.id}.png`),
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    group: 'head',
    depth: 0,
    role: 'expr',
    expression: entry.id,
  };
  if (talkPng) layer.talk = saveTexture(talkPng, box, `expr_${entry.id}_talk.png`);
  if (newBrowsPng) layer.brow_tex = saveTexture(newBrowsPng, box, `expr_${entry.id}_newbrows.png`);
  if (expr.brows === 'redrawn') layer.brows = 'redrawn';
  layers.push(layer);

  if (overBrowsPng) {
    exprBrowLayersToAppend.push({ exprId: entry.id, png: overBrowsPng });
  }
}

// 5) 側髮、前瀏海、額外配件、眉毛（畫在瀏海之上）
pushSingleLayer('side_hair', raw.side_hair, { group: 'hair_side', depth: 0.1 });
pushSingleLayer('front_hair', raw.front_hair, { group: 'hair_front', depth: 0.15, fall: 0.4 });

for (const extra of config.extraLayers || []) {
  const png = readPngIfExists(path.join(rawDir, extra.file || `${extra.id}.png`));
  pushSingleLayer(extra.id, png, {
    group: extra.group || 'head',
    depth: extra.depth ?? 0,
    role: extra.role,
    bones: extra.bones,
    rigid: extra.rigid,
    fall: extra.fall,
  });
}

pushSingleLayer('brows', raw.brows, { group: 'head', depth: 0 });

for (const eb of exprBrowLayersToAppend) {
  const rawBox = findBBox(eb.png);
  const box = unionBBoxes([rawBox], PAD);
  if (!box) continue;
  layers.push({
    id: `expr_${eb.exprId}_brows`,
    texture: saveTexture(eb.png, box, `expr_${eb.exprId}_brows.png`),
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    group: 'head',
    depth: 0,
    role: 'expr_brows',
    expression: eb.exprId,
  });
}

// ---------- 3. 自動推算 anchors ----------

const overallRaw = findBBox(neutralComposite) || { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H };
const faceBox = layerBoxes.face?.raw || {
  x: Math.round(CANVAS_W * 0.35),
  y: Math.round(CANVAS_H * 0.16),
  w: Math.round(CANVAS_W * 0.3),
  h: Math.round(CANVAS_H * 0.24),
};
const frontHairBox = layerBoxes.front_hair?.raw;
const browsBox = layerBoxes.brows?.raw;
const bodyBox = layerBoxes.body?.raw;

const headCx = Number((faceBox.x + faceBox.w / 2).toFixed(1));
const headCy = Number((faceBox.y + faceBox.h * 0.5).toFixed(1));
const headRx = Number((faceBox.w * 0.54).toFixed(1));
const headRy = Number((faceBox.h * 0.52).toFixed(1));
const neckY = Math.round(faceBox.y + faceBox.h - 4);
const hairRootY = frontHairBox ? frontHairBox.y : Math.max(0, Math.round(faceBox.y - faceBox.h * 0.15));

const computedAnchors = {
  head: { cx: headCx, cy: headCy, rx: headRx, ry: headRy },
  face: [faceBox.x, faceBox.y, faceBox.x + faceBox.w, faceBox.y + faceBox.h],
  neck_y: neckY,
  top_y: overallRaw.y,
  bottom_y: overallRaw.y + overallRaw.h - 1,
  hair_root_y: hairRootY,
};

if (eyeAnchors.length > 0) {
  computedAnchors.eyes = eyeAnchors;
}

if (browsBox) {
  const midX = Math.round(browsBox.x + browsBox.w / 2);
  computedAnchors.brows = [
    [browsBox.x, browsBox.y, midX, browsBox.y + browsBox.h],
    [midX, browsBox.y, browsBox.x + browsBox.w, browsBox.y + browsBox.h],
  ];
}

if (mouthRawBox) {
  computedAnchors.jaw = {
    top: mouthRawBox.y,
    chin: neckY,
    half: 2,
    open: 6,
    round: 4,
    wide: 2,
  };
}

if (bodyBox) {
  computedAnchors.chest = {
    cx: Number((bodyBox.x + bodyBox.w / 2).toFixed(1)),
    cy: Number((neckY + (bodyBox.y + bodyBox.h - neckY) * 0.35).toFixed(1)),
    rx: Number((bodyBox.w * 0.32).toFixed(1)),
    ry: Number(((bodyBox.y + bodyBox.h - neckY) * 0.14).toFixed(1)),
  };
}

const anchors = { ...computedAnchors, ...(config.anchorsOverride || {}) };

// ---------- 4. 輸出 avatar.png、cover.png 與 debug_composite.png ----------

const files = {};

// cover.png：透明底合成靜態預覽
fs.writeFileSync(path.join(outDir, 'cover.png'), PNG.sync.write(neutralComposite));
files.cover = 'cover.png';

// avatar.png：96×96 頭部方圖
const avSize = Math.round(Math.max(headRx, headRy) * 2.6);
const avX0 = Math.max(0, Math.min(CANVAS_W - avSize, Math.round(headCx - avSize / 2)));
const avY0 = Math.max(0, Math.min(CANVAS_H - avSize, Math.round(headCy - avSize * 0.55)));
const avW = Math.min(avSize, CANVAS_W - avX0);
const avH = Math.min(avSize, CANVAS_H - avY0);
const headCrop = cropToBox(neutralComposite, { x: avX0, y: avY0, w: avW, h: avH });
const avatarPng = resizeNearestOrBox(headCrop, 96, 96);
fs.writeFileSync(path.join(outDir, 'avatar.png'), PNG.sync.write(avatarPng));
files.avatar = 'avatar.png';

// debug_composite.png：深色棋盤底檢查圖（不會被 pack_livliv.mjs 打包）
const debugPng = createEmpty(CANVAS_W, CANVAS_H);
for (let y = 0; y < CANVAS_H; y++) {
  for (let x = 0; x < CANVAS_W; x++) {
    const checker = ((Math.floor(x / 24) + Math.floor(y / 24)) & 1) === 0 ? 28 : 40;
    const i = (y * CANVAS_W + x) * 4;
    debugPng.data[i] = checker;
    debugPng.data[i + 1] = checker + 4;
    debugPng.data[i + 2] = checker + 10;
    debugPng.data[i + 3] = 255;
  }
}
alphaComposite(debugPng, neutralComposite, 0, 0);
fs.writeFileSync(path.join(outDir, 'debug_composite.png'), PNG.sync.write(debugPng));

// ---------- 5. 輸出 model.json (Format 4.3) ----------

const meta = {
  generator: { name: 'livliv-creator-nb3', build: '1.0.0' },
  created: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
};
if (config.author) meta.author = config.author;
if (config.license) meta.license = config.license;
if (config.watermark) meta.watermark = config.watermark;

const modelJson = {
  format: 'livliv-model',
  version: 4,
  name: (config.name || charId).slice(0, 64),
  meta,
  requires: anchors.body ? ['full_body'] : (config.requires || []),
  files,
  canvas: [CANVAS_W, CANVAS_H],
  profile: config.profile || { id: 'anime_half', facing: 'front', glasses: false },
  ...(config.rig ? { rig: config.rig } : {}),
  ...(config.tuning ? { tuning: config.tuning } : {}),
  anchors,
  expressions: activeExpressions,
  layers,
};

fs.writeFileSync(path.join(outDir, 'model.json'), JSON.stringify(modelJson, null, 2));

console.log(`完成！已輸出 ${layers.length} 個圖層與 ${activeExpressions.length} 個表情：`);
console.log(`  - 模型目錄：${outDir}`);
console.log(`  - 檢查圖檔：${path.join(outDir, 'debug_composite.png')}`);
console.log('下一步請執行：');
console.log(`  npm run validate -- ${path.relative(process.cwd(), outDir)}`);
console.log(`  npm run pack -- ${path.relative(process.cwd(), outDir)}`);
