#!/usr/bin/env node
/**
 * preview_server.mjs
 * 零依賴本機 .livliv 即時預覽伺服器：
 *   - /                 → livliv-creator/preview/index.html
 *   - /api/models       → 自動列出 dist/ 與 ../player/characters/ 的可用模型
 *   - /dist/*           → livliv-creator/dist/*
 *   - /player/*         → ../player/* (直接載入 @livliv-dev/player ESM build)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const creatorRoot = path.resolve(__dirname, '..');
const previewDir = path.join(creatorRoot, 'preview');
const distDir = path.join(creatorRoot, 'dist');
const localPlayerDir = path.resolve(creatorRoot, '..', 'player');
const npmPlayerDir = path.join(creatorRoot, 'node_modules', '@livliv-dev', 'player');
const playerDir = fs.existsSync(path.join(localPlayerDir, 'dist', 'index.js'))
  ? localPlayerDir
  : npmPlayerDir;
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.livliv': 'application/vnd.livliv.model+zip',
  '.zip': 'application/zip',
};

function discoverModels() {
  const items = [];

  // 1) livliv-creator/dist/ 中的自建模型（.livliv 與資料夾）
  if (fs.existsSync(distDir)) {
    for (const e of fs.readdirSync(distDir, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith('.livliv')) {
        items.push({
          label: `[自建單檔] ${e.name}`,
          url: `/dist/${encodeURIComponent(e.name)}`,
          source: 'dist',
        });
      } else if (e.isDirectory() && fs.existsSync(path.join(distDir, e.name, 'model.json'))) {
        items.push({
          label: `[自建目錄] ${e.name}/`,
          url: `/dist/${encodeURIComponent(e.name)}/`,
          source: 'dist',
        });
      }
    }
  }

  // 2) ../player/characters/ 中的官方範例角色（作為對照參考）
  const sampleRoot = path.join(playerDir, 'characters');
  if (fs.existsSync(sampleRoot)) {
    for (const e of fs.readdirSync(sampleRoot, { withFileTypes: true })) {
      if (e.isDirectory() && fs.existsSync(path.join(sampleRoot, e.name, 'model.json'))) {
        items.push({
          label: `[官方範例] ${e.name}`,
          url: `/player/characters/${encodeURIComponent(e.name)}/`,
          source: 'sample',
        });
      }
    }
  }

  return items;
}

function sendFile(res, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
}

function safeResolve(baseDir, reqSubPath) {
  const decoded = decodeURIComponent(reqSubPath).replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, decoded);
  if (!resolved.startsWith(baseDir)) return null;
  return resolved;
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = urlObj.pathname;

  if (pathname === '/api/models') {
    const models = discoverModels();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ models }));
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    sendFile(res, path.join(previewDir, 'index.html'));
    return;
  }

  if (pathname.startsWith('/dist/')) {
    const filePath = safeResolve(distDir, pathname.slice('/dist/'.length));
    if (!filePath) { res.writeHead(403); res.end('Forbidden'); return; }
    sendFile(res, filePath);
    return;
  }

  if (pathname.startsWith('/player/')) {
    const filePath = safeResolve(playerDir, pathname.slice('/player/'.length));
    if (!filePath) { res.writeHead(403); res.end('Forbidden'); return; }
    sendFile(res, filePath);
    return;
  }

  const fallback = safeResolve(previewDir, pathname);
  if (!fallback) { res.writeHead(403); res.end('Forbidden'); return; }
  sendFile(res, fallback);
});

server.listen(PORT, () => {
  console.log(`\n🚀 LivLiv Creator 本機預覽器已啟動：http://localhost:${PORT}`);
  console.log('   支援直接拖曳 .livliv / .zip 檔案至視窗測試，或從下拉選單切換模型。\n');
});
