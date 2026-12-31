import { bus } from './bus.js';
import { AppState, getProject, getPlaybackFrame } from './store.js';

let canvas = null;
let wrap = null;
let ctx = null;
let dpr = window.devicePixelRatio || 1;
let dirty = true;
let lastUiFrame = -1;

let checkerPattern = null;
let checkerSize = 0;

export function getMainCanvas() {
  return canvas;
}

export function resizeCanvasViewport() {
  if (!canvas || !wrap) return;
  dpr = window.devicePixelRatio || 1;
  const rect = wrap.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    dirty = true;
  }
}

function getCheckerPattern(targetCtx, tileSize) {
  const size = Math.max(8, tileSize);
  if (checkerPattern && checkerSize === size) return checkerPattern;
  const pat = document.createElement('canvas');
  pat.width = size;
  pat.height = size;
  const pctx = pat.getContext('2d');
  const half = size / 2;
  pctx.fillStyle = '#141720';
  pctx.fillRect(0, 0, size, size);
  pctx.fillStyle = '#1c202c';
  pctx.fillRect(0, 0, half, half);
  pctx.fillRect(half, half, half, half);
  checkerPattern = targetCtx.createPattern(pat, 'repeat');
  checkerSize = size;
  return checkerPattern;
}

export function drawTile(targetCtx, tsMap, tile, cx, cy, tileSize) {
  if (!tile) return;
  const ts = tsMap.get(tile.tsId);
  if (!ts || !ts.img || !ts.img.complete || ts.img.naturalWidth === 0) return;
  targetCtx.drawImage(
    ts.img,
    tile.sx,
    tile.sy,
    tile.sw,
    tile.sh,
    cx * tileSize,
    cy * tileSize,
    tileSize,
    tileSize
  );
}

export function renderFrameToContext(targetCtx, proj, frameIdx, options = {}) {
  const frame = proj.frames[frameIdx];
  if (!frame) return;
  const {
    minCX = 0,
    maxCX = proj.mapW,
    minCY = 0,
    maxCY = proj.mapH
  } = options;

  const tsMap = new Map(proj.tilesets.map(t => [t.id, t]));
  const tSize = proj.tileSize;

  for (let i = proj.layers.length - 1; i >= 0; i--) {
    const layer = proj.layers[i];
    if (!layer.visible) continue;
    const data = frame.data[layer.id];
    if (!data) continue;
    for (let y = minCY; y < maxCY; y++) {
      const rowOffset = y * proj.mapW;
      for (let x = minCX; x < maxCX; x++) {
        const tile = data[rowOffset + x];
        if (tile) drawTile(targetCtx, tsMap, tile, x, y, tSize);
      }
    }
  }
}

function drawPreviewAndCursor(proj, tsMap) {
  const tSize = proj.tileSize;
  const rect = AppState.previewRect;

  if (rect) {
    const x0 = Math.max(0, Math.min(rect.x0, rect.x1));
    const x1 = Math.min(proj.mapW - 1, Math.max(rect.x0, rect.x1));
    const y0 = Math.max(0, Math.min(rect.y0, rect.y1));
    const y1 = Math.min(proj.mapH - 1, Math.max(rect.y0, rect.y1));

    if (rect.tile) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          drawTile(ctx, tsMap, rect.tile, x, y, tSize);
        }
      }
      ctx.restore();
    }

    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 2 / proj.zoom;
    ctx.strokeRect(x0 * tSize, y0 * tSize, (x1 - x0 + 1) * tSize, (y1 - y0 + 1) * tSize);
    return;
  }

  const hover = AppState.hoverCell;
  if (!hover || proj.isPlaying || proj.tool === 'hand') return;
  if (hover.x < 0 || hover.y < 0 || hover.x >= proj.mapW || hover.y >= proj.mapH) return;

  if (proj.tool === 'brush' && AppState.hoverTile) {
    ctx.save();
    ctx.globalAlpha = 0.45;
    drawTile(ctx, tsMap, AppState.hoverTile, hover.x, hover.y, tSize);
    ctx.restore();
  }

  ctx.strokeStyle = proj.tool === 'eraser' ? '#f87171' : '#60a5fa';
  ctx.lineWidth = 1.5 / proj.zoom;
  ctx.strokeRect(hover.x * tSize, hover.y * tSize, tSize, tSize);
}

function render(proj, frameIdx) {
  const viewW = canvas.width / dpr;
  const viewH = canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0e1015';
  ctx.fillRect(0, 0, viewW, viewH);

  const frame = proj.frames[frameIdx];
  if (!frame) return;

  const tSize = proj.tileSize;
  const mapPxW = proj.mapW * tSize;
  const mapPxH = proj.mapH * tSize;

  ctx.save();
  ctx.translate(proj.panX, proj.panY);
  ctx.scale(proj.zoom, proj.zoom);
  ctx.imageSmoothingEnabled = false;

  const vx0 = -proj.panX / proj.zoom;
  const vx1 = (viewW - proj.panX) / proj.zoom;
  const vy0 = -proj.panY / proj.zoom;
  const vy1 = (viewH - proj.panY) / proj.zoom;

  const minCX = Math.max(0, Math.floor(vx0 / tSize));
  const maxCX = Math.min(proj.mapW, Math.ceil(vx1 / tSize));
  const minCY = Math.max(0, Math.floor(vy0 / tSize));
  const maxCY = Math.min(proj.mapH, Math.ceil(vy1 / tSize));

  const pat = getCheckerPattern(ctx, tSize);
  ctx.fillStyle = pat || '#141720';
  ctx.fillRect(0, 0, mapPxW, mapPxH);

  const bounds = { minCX, maxCX, minCY, maxCY };

  if (proj.onionSkin && !proj.isPlaying) {
    for (let k = 1; k <= proj.onionPrev; k++) {
      const idx = proj.activeFrame - k;
      if (idx < 0) break;
      ctx.save();
      ctx.globalAlpha = 0.28 / k;
      renderFrameToContext(ctx, proj, idx, bounds);
      ctx.restore();
    }
    for (let k = 1; k <= proj.onionNext; k++) {
      const idx = proj.activeFrame + k;
      if (idx >= proj.frames.length) break;
      ctx.save();
      ctx.globalAlpha = 0.2 / k;
      renderFrameToContext(ctx, proj, idx, bounds);
      ctx.restore();
    }
  }

  renderFrameToContext(ctx, proj, frameIdx, bounds);

  const tsMap = new Map(proj.tilesets.map(t => [t.id, t]));
  drawPreviewAndCursor(proj, tsMap);

  if (proj.showGrid && proj.zoom >= 0.45) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1 / proj.zoom;
    ctx.beginPath();
    for (let x = minCX; x <= maxCX; x++) {
      ctx.moveTo(x * tSize, minCY * tSize);
      ctx.lineTo(x * tSize, maxCY * tSize);
    }
    for (let y = minCY; y <= maxCY; y++) {
      ctx.moveTo(minCX * tSize, y * tSize);
      ctx.lineTo(maxCX * tSize, y * tSize);
    }
    ctx.stroke();
  }

  ctx.strokeStyle = '#3a4258';
  ctx.lineWidth = 1.5 / proj.zoom;
  ctx.strokeRect(0, 0, mapPxW, mapPxH);
  ctx.restore();
}

function loop(now) {
  const proj = getProject();
  if (proj) {
    if (proj.isPlaying) {
      const fIdx = getPlaybackFrame(proj, now);
      if (fIdx !== lastUiFrame) {
        lastUiFrame = fIdx;
        bus.emit('playback:frame', fIdx);
      }
      render(proj, fIdx);
    } else if (dirty || lastUiFrame !== proj.activeFrame) {
      lastUiFrame = proj.activeFrame;
      render(proj, proj.activeFrame);
      dirty = false;
    }
  }
  requestAnimationFrame(loop);
}

export function initRenderer() {
  canvas = document.getElementById('mainCanvas');
  wrap = document.getElementById('canvasWrap');
  ctx = canvas.getContext('2d');

  resizeCanvasViewport();
  bus.on('canvas:dirty', () => { dirty = true; });
  bus.on('project:changed', () => { lastUiFrame = -1; dirty = true; });
  bus.on('playback:changed', () => { lastUiFrame = -1; dirty = true; });

  requestAnimationFrame(loop);
}