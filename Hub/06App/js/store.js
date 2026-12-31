import { bus } from './bus.js';
import { runStructuralCommand, undoCommand, redoCommand } from './history.js';

export const LIMITS = {
  MAX_MAP: 200,
  MAX_FRAMES: 120,
  MAX_LAYERS: 30,
  MAX_FILE_SIZE: 8 * 1024 * 1024,
  MAX_FPS: 30
};

let seq = 1;
export function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${(seq++).toString(36)}`;
}

export const AppState = {
  projects: [],
  activeIndex: 0,
  hoverCell: null
};

export function getProject() {
  return AppState.projects[AppState.activeIndex] || null;
}

export function createProject({ name, mapW = 24, mapH = 16, tileSize = 16 } = {}) {
  const w = Math.max(1, Math.min(LIMITS.MAX_MAP, Number(mapW) || 24));
  const h = Math.max(1, Math.min(LIMITS.MAX_MAP, Number(mapH) || 16));
  const tSize = Math.max(4, Math.min(256, Number(tileSize) || 16));

  const layer = { id: uid('L'), name: 'Capa 1', visible: true, locked: false };
  const frame = {
    id: uid('F'),
    duration: 100,
    data: { [layer.id]: new Array(w * h).fill(null) }
  };

  // Convención: layers[0] = capa superior (frente), layers[last] = fondo
  return {
    id: uid('P'),
    name: (name || '').trim() || `Proyecto ${AppState.projects.length + 1}`,
    mapW: w,
    mapH: h,
    tileSize: tSize,
    layers: [layer],
    frames: [frame],
    activeFrame: 0,
    activeLayer: 0,
    prePlayFrame: 0,
    activeTsId: null,
    activeTile: 0,
    tool: 'hand',
    zoom: 1,
    panX: 32,
    panY: 32,
    showGrid: true,
    onionSkin: false,
    onionPrev: 1,
    onionNext: 0,
    isPlaying: false,
    playStartTime: 0,
    undoStack: [],
    redoStack: [],
    tilesets: []
  };
}

export function setProjects(projects, activeIndex = 0) {
  AppState.projects = projects;
  AppState.activeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, projects.length - 1));
  emitAllChanged();
}

export function switchProject(index) {
  if (index < 0 || index >= AppState.projects.length) return;
  const cur = getProject();
  if (cur && cur.isPlaying) pausePlayback(cur);
  AppState.activeIndex = index;
  AppState.hoverCell = null;
  emitAllChanged();
}

export function addNewProject(opts) {
  const cur = getProject();
  if (cur && cur.isPlaying) pausePlayback(cur);
  const proj = createProject(opts);
  AppState.projects.push(proj);
  AppState.activeIndex = AppState.projects.length - 1;
  AppState.hoverCell = null;
  emitAllChanged();
  return proj;
}

export function addLoadedProject(proj) {
  const cur = getProject();
  if (cur && cur.isPlaying) pausePlayback(cur);
  AppState.projects.push(proj);
  AppState.activeIndex = AppState.projects.length - 1;
  AppState.hoverCell = null;
  emitAllChanged();
}

export function closeProject(index) {
  if (AppState.projects.length <= 1) return false;
  if (index < 0 || index >= AppState.projects.length) return false;
  AppState.projects.splice(index, 1);
  if (AppState.activeIndex >= AppState.projects.length) {
    AppState.activeIndex = AppState.projects.length - 1;
  }
  AppState.hoverCell = null;
  emitAllChanged();
  return true;
}

export function renameProject(index, newName) {
  const proj = AppState.projects[index];
  const clean = (newName || '').trim();
  if (!proj || !clean) return;
  proj.name = clean;
  bus.emit('projects:list');
}

function emitAllChanged() {
  bus.emit('project:changed');
  bus.emit('projects:list');
  bus.emit('tool:changed');
  bus.emit('palette:dirty');
  bus.emit('timeline:dirty');
  bus.emit('history:changed');
  bus.emit('hud:dirty');
  bus.emit('canvas:dirty');
}

// ========== LIENZO Y CÁMARA ==========
export function resizeProjectCanvas(newW, newH, newTileSize) {
  const p = getProject();
  if (!p) return false;
  const w = Math.max(1, Math.min(LIMITS.MAX_MAP, Number(newW) || p.mapW));
  const h = Math.max(1, Math.min(LIMITS.MAX_MAP, Number(newH) || p.mapH));
  const tSize = Math.max(4, Math.min(256, Number(newTileSize) || p.tileSize));
  if (w === p.mapW && h === p.mapH && tSize === p.tileSize) return false;

  pausePlayback(p);
  const ok = runStructuralCommand(p, (proj) => {
    const oldW = proj.mapW;
    const oldH = proj.mapH;
    const copyW = Math.min(oldW, w);
    const copyH = Math.min(oldH, h);

    for (const f of proj.frames) {
      for (const l of proj.layers) {
        const oldArr = f.data[l.id] || [];
        const newArr = new Array(w * h).fill(null);
        for (let y = 0; y < copyH; y++) {
          for (let x = 0; x < copyW; x++) {
            newArr[y * w + x] = oldArr[y * oldW + x] || null;
          }
        }
        f.data[l.id] = newArr;
      }
    }

    proj.mapW = w;
    proj.mapH = h;
    proj.tileSize = tSize;
  });

  if (ok) {
    bus.emit('canvas:dirty');
    bus.emit('timeline:dirty');
    bus.emit('hud:dirty');
  }
  return ok;
}

export function setZoom(newZoom, pivotX, pivotY) {
  const p = getProject();
  if (!p) return;
  const clamped = Math.max(0.2, Math.min(12, newZoom));
  if (Number.isFinite(pivotX) && Number.isFinite(pivotY)) {
    const mapX = (pivotX - p.panX) / p.zoom;
    const mapY = (pivotY - p.panY) / p.zoom;
    p.panX = pivotX - mapX * clamped;
    p.panY = pivotY - mapY * clamped;
  }
  p.zoom = clamped;
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function fitCanvasToView(viewW, viewH) {
  const p = getProject();
  if (!p || viewW <= 0 || viewH <= 0) return;
  const mapPxW = p.mapW * p.tileSize;
  const mapPxH = p.mapH * p.tileSize;
  const pad = 40;
  const zoom = Math.max(0.25, Math.min(8, Math.min((viewW - pad) / mapPxW, (viewH - pad) / mapPxH)));
  p.zoom = zoom;
  p.panX = (viewW - mapPxW * zoom) / 2;
  p.panY = (viewH - mapPxH * zoom) / 2;
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

// ========== CAPAS Y FRAMES ==========
export function selectCell(fIdx, lIdx) {
  const p = getProject();
  if (!p) return;
  pausePlayback(p);
  p.activeFrame = Math.max(0, Math.min(p.frames.length - 1, fIdx));
  p.activeLayer = Math.max(0, Math.min(p.layers.length - 1, lIdx));
  bus.emit('timeline:selection');
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function addEmptyFrame() {
  const p = getProject();
  if (!p) return;
  if (p.frames.length >= LIMITS.MAX_FRAMES) {
    bus.emit('toast', `Límite de ${LIMITS.MAX_FRAMES} frames alcanzado`);
    return;
  }
  pausePlayback(p);
  runStructuralCommand(p, (proj) => {
    const nf = { id: uid('F'), duration: 100, data: {} };
    for (const l of proj.layers) {
      nf.data[l.id] = new Array(proj.mapW * proj.mapH).fill(null);
    }
    proj.frames.splice(proj.activeFrame + 1, 0, nf);
    proj.activeFrame += 1;
  });
  bus.emit('timeline:dirty');
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function duplicateFrame(fIdx) {
  const p = getProject();
  if (!p) return;
  if (p.frames.length >= LIMITS.MAX_FRAMES) {
    bus.emit('toast', `Límite de ${LIMITS.MAX_FRAMES} frames alcanzado`);
    return;
  }
  const idx = typeof fIdx === 'number' ? fIdx : p.activeFrame;
  const src = p.frames[idx];
  if (!src) return;
  pausePlayback(p);
  runStructuralCommand(p, (proj) => {
    const nf = { id: uid('F'), duration: src.duration, data: {} };
    for (const l of proj.layers) {
      nf.data[l.id] = (src.data[l.id] || []).slice();
    }
    proj.frames.splice(idx + 1, 0, nf);
    proj.activeFrame = idx + 1;
  });
  bus.emit('timeline:dirty');
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function moveFrame(fIdx, dir) {
  const p = getProject();
  if (!p) return;
  const target = fIdx + dir;
  if (target < 0 || target >= p.frames.length) return;
  pausePlayback(p);
  runStructuralCommand(p, (proj) => {
    const [moved] = proj.frames.splice(fIdx, 1);
    proj.frames.splice(target, 0, moved);
    proj.activeFrame = target;
  });
  bus.emit('timeline:dirty');
  bus.emit('canvas:dirty');
}

export function deleteFrame(fIdx) {
  const p = getProject();
  if (!p) return;
  if (p.frames.length <= 1) {
    bus.emit('toast', 'Debe existir al menos 1 frame');
    return;
  }
  pausePlayback(p);
  runStructuralCommand(p, (proj) => {
    proj.frames.splice(fIdx, 1);
    if (proj.activeFrame >= proj.frames.length) proj.activeFrame = proj.frames.length - 1;
  });
  bus.emit('timeline:dirty');
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function addLayer() {
  const p = getProject();
  if (!p) return;
  if (p.layers.length >= LIMITS.MAX_LAYERS) {
    bus.emit('toast', `Límite de ${LIMITS.MAX_LAYERS} capas alcanzado`);
    return;
  }
  pausePlayback(p);
  runStructuralCommand(p, (proj) => {
    const nl = { id: uid('L'), name: `Capa ${proj.layers.length + 1}`, visible: true, locked: false };
    proj.layers.splice(proj.activeLayer, 0, nl);
    for (const f of proj.frames) {
      f.data[nl.id] = new Array(proj.mapW * proj.mapH).fill(null);
    }
  });
  bus.emit('timeline:dirty');
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function duplicateLayer(lIdx) {
  const p = getProject();
  if (!p) return;
  if (p.layers.length >= LIMITS.MAX_LAYERS) {
    bus.emit('toast', `Límite de ${LIMITS.MAX_LAYERS} capas alcanzado`);
    return;
  }
  const src = p.layers[lIdx];
  if (!src) return;
  pausePlayback(p);
  runStructuralCommand(p, (proj) => {
    const nl = { id: uid('L'), name: `${src.name} copia`, visible: src.visible, locked: src.locked };
    proj.layers.splice(lIdx, 0, nl);
    for (const f of proj.frames) {
      f.data[nl.id] = (f.data[src.id] || []).slice();
    }
    proj.activeLayer = lIdx;
  });
  bus.emit('timeline:dirty');
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function moveLayer(lIdx, dir) {
  const p = getProject();
  if (!p) return;
  const target = lIdx + dir;
  if (target < 0 || target >= p.layers.length) return;
  pausePlayback(p);
  runStructuralCommand(p, (proj) => {
    const [moved] = proj.layers.splice(lIdx, 1);
    proj.layers.splice(target, 0, moved);
    proj.activeLayer = target;
  });
  bus.emit('timeline:dirty');
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function deleteLayer(lIdx) {
  const p = getProject();
  if (!p) return;
  if (p.layers.length <= 1) {
    bus.emit('toast', 'Debe existir al menos 1 capa');
    return;
  }
  pausePlayback(p);
  runStructuralCommand(p, (proj) => {
    const [removed] = proj.layers.splice(lIdx, 1);
    for (const f of proj.frames) delete f.data[removed.id];
    if (proj.activeLayer >= proj.layers.length) proj.activeLayer = proj.layers.length - 1;
  });
  bus.emit('timeline:dirty');
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function toggleLayerVisible(lIdx) {
  const p = getProject();
  const layer = p && p.layers[lIdx];
  if (!layer) return;
  layer.visible = !layer.visible;
  bus.emit('timeline:dirty');
  bus.emit('canvas:dirty');
}

export function toggleLayerLock(lIdx) {
  const p = getProject();
  const layer = p && p.layers[lIdx];
  if (!layer) return;
  layer.locked = !layer.locked;
  bus.emit('timeline:dirty');
}

export function renameLayer(lIdx, name) {
  const p = getProject();
  const layer = p && p.layers[lIdx];
  const clean = (name || '').trim();
  if (!layer || !clean) return;
  layer.name = clean;
  bus.emit('timeline:dirty');
  bus.emit('hud:dirty');
}

// ========== ANIMACIÓN Y TIEMPOS ==========
export function setFrameDuration(fIdx, ms) {
  const p = getProject();
  if (!p || !p.frames[fIdx]) return;
  p.frames[fIdx].duration = Math.max(20, Math.min(5000, Math.round(Number(ms) || 100)));
  bus.emit('timeline:selection');
}

export function setAnimationSettings(fps, onionPrev, onionNext) {
  const p = getProject();
  if (!p) return;
  const clampedFps = Math.max(1, Math.min(LIMITS.MAX_FPS, Number(fps) || 10));
  const ms = Math.round(1000 / clampedFps);
  p.frames.forEach(f => { f.duration = ms; });
  p.onionPrev = Math.max(0, Math.min(3, Number(onionPrev) || 0));
  p.onionNext = Math.max(0, Math.min(3, Number(onionNext) || 0));
  bus.emit('timeline:selection');
  bus.emit('canvas:dirty');
}

export function togglePlayback() {
  const p = getProject();
  if (!p) return;
  if (p.isPlaying) {
    pausePlayback(p);
    return;
  }
  if (p.frames.length < 2) {
    bus.emit('toast', 'Necesitas al menos 2 frames para reproducir');
    return;
  }
  p.prePlayFrame = p.activeFrame;
  p.isPlaying = true;
  p.playStartTime = performance.now();
  bus.emit('playback:changed', true);
  bus.emit('canvas:dirty');
}

export function pausePlayback(proj = getProject()) {
  if (!proj || !proj.isPlaying) return;
  proj.isPlaying = false;
  proj.activeFrame = Math.min(proj.frames.length - 1, proj.prePlayFrame || 0);
  bus.emit('playback:changed', false);
  bus.emit('timeline:selection');
  bus.emit('canvas:dirty');
}

export function getPlaybackFrame(proj, now) {
  if (!proj || !proj.isPlaying || proj.frames.length <= 1) return proj ? proj.activeFrame : 0;
  const total = proj.frames.reduce((acc, f) => acc + f.duration, 0);
  if (total <= 0) return proj.activeFrame;
  let t = (now - proj.playStartTime) % total;
  let acc = 0;
  for (let i = 0; i < proj.frames.length; i++) {
    acc += proj.frames[i].duration;
    if (t < acc) return i;
  }
  return 0;
}

// ========== TILESETS Y HERRAMIENTAS ==========
export function getActiveTileset(p = getProject()) {
  if (!p || !p.tilesets.length) return null;
  return p.tilesets.find(t => t.id === p.activeTsId) || p.tilesets[0];
}

export function getTilesetById(p, tsId) {
  if (!p || !tsId) return null;
  return p.tilesets.find(t => t.id === tsId) || null;
}

export function addTileset(ts) {
  const p = getProject();
  if (!p) return;
  p.tilesets.push(ts);
  p.activeTsId = ts.id;
  p.activeTile = 0;
  bus.emit('palette:dirty');
  bus.emit('hud:dirty');
}

export function removeTileset(tsId) {
  const p = getProject();
  if (!p) return;
  const idx = p.tilesets.findIndex(t => t.id === tsId);
  if (idx === -1) return;
  p.tilesets.splice(idx, 1);
  p.activeTsId = p.tilesets[0] ? p.tilesets[0].id : null;
  p.activeTile = 0;
  bus.emit('palette:dirty');
  bus.emit('canvas:dirty');
  bus.emit('hud:dirty');
}

export function setActiveTileset(tsId) {
  const p = getProject();
  if (!p) return;
  p.activeTsId = tsId;
  p.activeTile = 0;
  bus.emit('palette:dirty');
  bus.emit('hud:dirty');
}

export function setActiveTile(idx) {
  const p = getProject();
  const ts = getActiveTileset(p);
  if (!p || !ts) return;
  const total = ts.cols * ts.rows;
  p.activeTile = Math.max(0, Math.min(total - 1, idx));
  bus.emit('palette:dirty');
  bus.emit('hud:dirty');
}

export function setTilesetSlice(tsId, size) {
  const p = getProject();
  const ts = getTilesetById(p, tsId);
  if (!ts) return;
  const val = Math.max(1, Math.min(256, Number(size) || 16));
  ts.tw = val;
  ts.th = val;
  ts.cols = Math.max(1, Math.floor(ts.srcW / val));
  ts.rows = Math.max(1, Math.floor(ts.srcH / val));
  if (p.activeTsId === ts.id) {
    p.activeTile = Math.min(p.activeTile, ts.cols * ts.rows - 1);
  }
  bus.emit('palette:dirty');
  bus.emit('hud:dirty');
}

export function getActiveTileSpec(p = getProject()) {
  const ts = getActiveTileset(p);
  if (!ts) return null;
  const col = p.activeTile % ts.cols;
  const row = Math.floor(p.activeTile / ts.cols);
  return {
    tsId: ts.id,
    sx: col * ts.tw,
    sy: row * ts.th,
    sw: ts.tw,
    sh: ts.th
  };
}

export function setTool(tool) {
  const p = getProject();
  if (!p) return;
  p.tool = tool;
  bus.emit('tool:changed');
}

export function toggleGrid() {
  const p = getProject();
  if (!p) return;
  p.showGrid = !p.showGrid;
  bus.emit('tool:changed');
  bus.emit('canvas:dirty');
}

export function toggleOnion() {
  const p = getProject();
  if (!p) return;
  p.onionSkin = !p.onionSkin;
  bus.emit('tool:changed');
  bus.emit('canvas:dirty');
}

export function performUndo() {
  const p = getProject();
  if (p && p.isPlaying) pausePlayback(p);
  undoCommand(p);
}

export function performRedo() {
  const p = getProject();
  if (p && p.isPlaying) pausePlayback(p);
  redoCommand(p);
}