import { bus } from './bus.js';
import {
  AppState,
  getProject,
  getActiveTileSpec,
  getTilesetById,
  setActiveTileset,
  setActiveTile,
  setTilesetSlice,
  setTool,
  pausePlayback
} from './store.js';
import { pushCommand, makeTilePatchCommand } from './history.js';

let strokePrev = new Map();
let rectAnchor = null;
let warnedNoTileset = false;

function tileEquals(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.tsId === b.tsId &&
    a.sx === b.sx &&
    a.sy === b.sy &&
    a.sw === b.sw &&
    a.sh === b.sh
  );
}

function getEditableContext() {
  const proj = getProject();
  if (!proj) return null;
  if (proj.isPlaying) pausePlayback(proj);
  const layer = proj.layers[proj.activeLayer];
  const frame = proj.frames[proj.activeFrame];
  if (!layer || !frame) return null;
  if (layer.locked) {
    bus.emit('toast', `La capa "${layer.name}" está bloqueada`);
    return null;
  }
  const data = frame.data[layer.id];
  if (!data) return null;
  return { proj, layer, frame, data };
}

function paintSingleCell(ctxData, cx, cy, tileSpec) {
  const { proj, data } = ctxData;
  if (cx < 0 || cy < 0 || cx >= proj.mapW || cy >= proj.mapH) return;
  const idx = cy * proj.mapW + cx;
  const prev = data[idx];
  if (!strokePrev.has(idx)) strokePrev.set(idx, prev);
  if (tileEquals(prev, tileSpec)) return;
  data[idx] = tileSpec ? { ...tileSpec } : null;
  bus.emit('canvas:dirty');
}

export function beginStroke(cell) {
  const proj = getProject();
  if (!proj) return;

  strokePrev = new Map();
  rectAnchor = null;
  warnedNoTileset = false;

  if (proj.tool === 'brush') {
    const spec = getActiveTileSpec(proj);
    if (!spec) {
      warnedNoTileset = true;
      bus.emit('toast', 'Importa y selecciona un tileset primero');
      return;
    }
    const ctxData = getEditableContext();
    if (!ctxData) return;
    paintSingleCell(ctxData, cell.x, cell.y, spec);
  } else if (proj.tool === 'eraser') {
    const ctxData = getEditableContext();
    if (!ctxData) return;
    paintSingleCell(ctxData, cell.x, cell.y, null);
  } else if (proj.tool === 'rect') {
    const spec = getActiveTileSpec(proj);
    if (!spec) {
      warnedNoTileset = true;
      bus.emit('toast', 'Importa y selecciona un tileset primero');
      return;
    }
    const ctxData = getEditableContext();
    if (!ctxData) return;
    rectAnchor = { x: cell.x, y: cell.y };
    AppState.previewRect = { x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y, tile: spec };
    bus.emit('canvas:dirty');
  }
}

export function moveStroke(fromCell, toCell) {
  const proj = getProject();
  if (!proj || warnedNoTileset) return;

  if (proj.tool === 'rect' && rectAnchor) {
    AppState.previewRect = {
      x0: rectAnchor.x,
      y0: rectAnchor.y,
      x1: toCell.x,
      y1: toCell.y,
      tile: getActiveTileSpec(proj)
    };
    bus.emit('canvas:dirty');
    return;
  }

  if (proj.tool !== 'brush' && proj.tool !== 'eraser') return;
  const ctxData = getEditableContext();
  if (!ctxData) return;
  const spec = proj.tool === 'brush' ? getActiveTileSpec(proj) : null;
  if (proj.tool === 'brush' && !spec) return;

  const x0 = fromCell ? fromCell.x : toCell.x;
  const y0 = fromCell ? fromCell.y : toCell.y;
  const x1 = toCell.x;
  const y1 = toCell.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  const maxSteps = proj.mapW + proj.mapH + 4;

  for (let i = 0; i < maxSteps; i++) {
    paintSingleCell(ctxData, x, y, spec);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
}

export function endStroke() {
  const proj = getProject();
  warnedNoTileset = false;
  if (!proj) return;

  if (proj.tool === 'rect' && AppState.previewRect) {
    const rect = AppState.previewRect;
    AppState.previewRect = null;
    rectAnchor = null;
    const ctxData = getEditableContext();
    if (ctxData && rect.tile) {
      const x0 = Math.max(0, Math.min(rect.x0, rect.x1));
      const x1 = Math.min(proj.mapW - 1, Math.max(rect.x0, rect.x1));
      const y0 = Math.max(0, Math.min(rect.y0, rect.y1));
      const y1 = Math.min(proj.mapH - 1, Math.max(rect.y0, rect.y1));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          paintSingleCell(ctxData, x, y, rect.tile);
        }
      }
    }
  }

  commitStrokeChanges();
}

export function cancelStroke() {
  const proj = getProject();
  AppState.previewRect = null;
  rectAnchor = null;
  warnedNoTileset = false;
  if (!proj || strokePrev.size === 0) {
    bus.emit('canvas:dirty');
    return;
  }

  const layer = proj.layers[proj.activeLayer];
  const frame = proj.frames[proj.activeFrame];
  const data = layer && frame ? frame.data[layer.id] : null;
  if (data) {
    for (const [idx, prev] of strokePrev) {
      data[idx] = prev;
    }
  }
  strokePrev.clear();
  bus.emit('canvas:dirty');
}

function commitStrokeChanges() {
  const proj = getProject();
  if (!proj || strokePrev.size === 0) return;

  const layer = proj.layers[proj.activeLayer];
  const frame = proj.frames[proj.activeFrame];
  const data = layer && frame ? frame.data[layer.id] : null;
  if (!data) {
    strokePrev.clear();
    return;
  }

  const changes = [];
  for (const [idx, before] of strokePrev) {
    const after = data[idx];
    if (!tileEquals(before, after)) {
      changes.push({ idx, before, after });
    }
  }
  strokePrev.clear();

  if (changes.length > 0) {
    pushCommand(proj, makeTilePatchCommand(frame.id, layer.id, changes));
    bus.emit('timeline:cell-dot', {
      frameIdx: proj.activeFrame,
      layerIdx: proj.activeLayer,
      hasContent: data.some(t => t !== null)
    });
  }
  bus.emit('canvas:dirty');
}

export function applyTapTool(cell) {
  const proj = getProject();
  if (!proj) return;
  if (cell.x < 0 || cell.y < 0 || cell.x >= proj.mapW || cell.y >= proj.mapH) return;

  if (proj.tool === 'eyedropper') {
    pickTileAt(proj, cell.x, cell.y);
    return;
  }

  if (proj.tool === 'fill') {
    const spec = getActiveTileSpec(proj);
    if (!spec) {
      bus.emit('toast', 'Importa y selecciona un tileset primero');
      return;
    }
    const ctxData = getEditableContext();
    if (!ctxData) return;
    floodFill(ctxData, cell.x, cell.y, spec);
  }
}

function pickTileAt(proj, cx, cy) {
  const frame = proj.frames[proj.activeFrame];
  if (!frame) return;
  const idx = cy * proj.mapW + cx;

  let picked = null;
  const activeLayer = proj.layers[proj.activeLayer];
  if (activeLayer && activeLayer.visible && frame.data[activeLayer.id]) {
    picked = frame.data[activeLayer.id][idx];
  }
  if (!picked) {
    for (const layer of proj.layers) {
      if (!layer.visible || !frame.data[layer.id]) continue;
      if (frame.data[layer.id][idx]) {
        picked = frame.data[layer.id][idx];
        break;
      }
    }
  }

  if (!picked) {
    bus.emit('toast', 'Celda vacía');
    return;
  }

  const ts = getTilesetById(proj, picked.tsId);
  if (!ts) {
    bus.emit('toast', 'El tileset de ese tile fue eliminado');
    return;
  }

  setActiveTileset(ts.id);
  if (ts.tw !== picked.sw || ts.th !== picked.sh) {
    setTilesetSlice(ts.id, picked.sw);
  }
  const col = Math.floor(picked.sx / ts.tw);
  const row = Math.floor(picked.sy / ts.th);
  setActiveTile(row * ts.cols + col);
  setTool('brush');
  bus.emit('toast', 'Tile copiado al pincel');
}

function floodFill(ctxData, startX, startY, replacement) {
  const { proj, data } = ctxData;
  const startIdx = startY * proj.mapW + startX;
  const target = data[startIdx];
  if (tileEquals(target, replacement)) return;

  strokePrev = new Map();
  const visited = new Uint8Array(proj.mapW * proj.mapH);
  const queue = [startX, startY];
  let head = 0;

  while (head < queue.length) {
    const x = queue[head++];
    const y = queue[head++];
    const idx = y * proj.mapW + x;
    if (visited[idx]) continue;
    visited[idx] = 1;
    if (!tileEquals(data[idx], target)) continue;

    strokePrev.set(idx, data[idx]);
    data[idx] = { ...replacement };

    if (x + 1 < proj.mapW) queue.push(x + 1, y);
    if (x - 1 >= 0) queue.push(x - 1, y);
    if (y + 1 < proj.mapH) queue.push(x, y + 1);
    if (y - 1 >= 0) queue.push(x, y - 1);
  }

  commitStrokeChanges();
}