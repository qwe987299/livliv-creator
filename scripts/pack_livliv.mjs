#!/usr/bin/env node
/**
 * pack_livliv.mjs
 * 零依賴標準 PKWARE ZIP 打包器，完全遵循 @livliv-dev/player FORMAT.md §1：
 *   - model.json 置於第一個條目
 *   - model.json 與所有貼圖採 Store（method 0 不壓縮）
 *   - keyforms.json 採 Deflate（method 8）
 *   - 自動排除 .DS_Store、Thumbs.db、debug_*.png
 *
 * 用法：
 *   node scripts/pack_livliv.mjs dist/<charId> [outFile.livliv]
 */
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

const dirArg = process.argv[2];
if (!dirArg) {
  console.error('用法：node scripts/pack_livliv.mjs <modelDir> [outFile.livliv]');
  process.exit(1);
}

const modelDir = path.resolve(dirArg);
const modelJsonPath = path.join(modelDir, 'model.json');
if (!fs.existsSync(modelJsonPath)) {
  console.error(`錯誤：找不到 ${modelJsonPath}`);
  process.exit(1);
}

const outPath = process.argv[3]
  ? path.resolve(process.argv[3])
  : path.join(path.dirname(modelDir), `${path.basename(modelDir)}.livliv`);

const IGNORE_NAMES = new Set(['.DS_Store', 'Thumbs.db']);

function listFiles(root, rel = '') {
  const entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
  const result = [];
  for (const e of entries) {
    if (IGNORE_NAMES.has(e.name) || e.name.startsWith('._') || e.name.startsWith('debug_')) {
      continue;
    }
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      result.push(...listFiles(root, p));
    } else {
      result.push(p);
    }
  }
  return result.sort();
}

function packZip(dir) {
  const all = listFiles(dir);
  const names = ['model.json', ...all.filter((f) => f !== 'model.json')];
  const local = [];
  const central = [];
  let offset = 0;

  for (const name of names) {
    const raw = fs.readFileSync(path.join(dir, name));
    const useDeflate = name === 'keyforms.json';
    const data = useDeflate ? deflateRawSync(raw, { level: 9 }) : raw;
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(raw);
    const method = useDeflate ? 8 : 0;

    // Local File Header (30 bytes)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0x21, 12);  // fixed DOS date for deterministic output
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(data.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    // Central Directory Header (46 bytes)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0x21, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(data.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);

    local.push(lfh, nameBuf, data);
    central.push(cdh, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }

  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return {
    buffer: Buffer.concat([...local, cd, eocd]),
    count: names.length,
  };
}

const { buffer, count } = packZip(modelDir);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, buffer);

console.log(`✅ 打包完成：${outPath}`);
console.log(`   條目數：${count} 個檔案｜檔案大小：${(buffer.length / 1024).toFixed(1)} KB`);
