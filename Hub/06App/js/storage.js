const DB_NAME = 'tileforge_pro_db';
const DB_VERSION = 1;
const STORE_NAME = 'workspace';
const WORKSPACE_KEY = 'main';

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen'));
    img.src = src;
  });
}

function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error abriendo IndexedDB'));
  });
}

export function serializeProject(p) {
  return {
    id: p.id,
    name: p.name,
    mapW: p.mapW,
    mapH: p.mapH,
    tileSize: p.tileSize,
    layers: p.layers.map(l => ({ ...l })),
    frames: p.frames.map(f => {
      const data = {};
      for (const lId in f.data) {
        data[lId] = f.data[lId].map(t => (t ? { ...t } : null));
      }
      return { id: f.id, duration: f.duration, data };
    }),
    activeFrame: p.activeFrame,
    activeLayer: p.activeLayer,
    activeTsId: p.activeTsId,
    activeTile: p.activeTile,
    showGrid: p.showGrid,
    onionSkin: p.onionSkin,
    onionPrev: p.onionPrev,
    onionNext: p.onionNext,
    view: { zoom: p.zoom, panX: p.panX, panY: p.panY },
    tilesets: p.tilesets.map(t => ({
      id: t.id,
      name: t.name,
      tw: t.tw,
      th: t.th,
      cols: t.cols,
      rows: t.rows,
      srcW: t.srcW,
      srcH: t.srcH,
      dataURL: t.dataURL
    }))
  };
}

export async function deserializeProject(raw) {
  if (!raw || !Array.isArray(raw.layers) || !Array.isArray(raw.frames)) {
    throw new Error('Formato de proyecto inválido');
  }

  const mapW = Math.max(1, Math.min(200, Number(raw.mapW) || 24));
  const mapH = Math.max(1, Math.min(200, Number(raw.mapH) || 16));
  const tileSize = Math.max(4, Math.min(256, Number(raw.tileSize) || 16));

  const layers = raw.layers.map((l, idx) => ({
    id: l.id || `L_${Date.now()}_${idx}`,
    name: l.name || `Capa ${idx + 1}`,
    visible: l.visible !== false,
    locked: Boolean(l.locked)
  }));

  const frames = raw.frames.map((f, idx) => {
    const data = {};
    for (const l of layers) {
      const src = f.data && Array.isArray(f.data[l.id]) ? f.data[l.id] : [];
      const arr = new Array(mapW * mapH).fill(null);
      const len = Math.min(arr.length, src.length);
      for (let i = 0; i < len; i++) {
        arr[i] = src[i] ? { ...src[i] } : null;
      }
      data[l.id] = arr;
    }
    return {
      id: f.id || `F_${Date.now()}_${idx}`,
      duration: Math.max(20, Math.min(5000, Number(f.duration) || 100)),
      data
    };
  });

  const tilesets = [];
  for (const t of raw.tilesets || []) {
    let img = null;
    let broken = false;
    try {
      if (t.dataURL) img = await loadImage(t.dataURL);
    } catch {
      broken = true;
    }
    tilesets.push({
      id: t.id,
      name: t.name || 'Tileset',
      tw: Number(t.tw) || 16,
      th: Number(t.th) || 16,
      cols: Math.max(1, Number(t.cols) || 1),
      rows: Math.max(1, Number(t.rows) || 1),
      srcW: Number(t.srcW) || (img ? img.width : 16),
      srcH: Number(t.srcH) || (img ? img.height : 16),
      dataURL: t.dataURL,
      img,
      broken
    });
  }

  return {
    id: raw.id || `P_${Date.now()}`,
    name: raw.name || 'Proyecto',
    mapW,
    mapH,
    tileSize,
    layers,
    frames,
    activeFrame: Math.min(frames.length - 1, Math.max(0, Number(raw.activeFrame) || 0)),
    activeLayer: Math.min(layers.length - 1, Math.max(0, Number(raw.activeLayer) || 0)),
    prePlayFrame: 0,
    activeTsId: raw.activeTsId || (tilesets[0] ? tilesets[0].id : null),
    activeTile: Math.max(0, Number(raw.activeTile) || 0),
    tool: 'hand',
    zoom: raw.view && Number(raw.view.zoom) ? raw.view.zoom : 1,
    panX: raw.view && Number.isFinite(raw.view.panX) ? raw.view.panX : 32,
    panY: raw.view && Number.isFinite(raw.view.panY) ? raw.view.panY : 32,
    showGrid: raw.showGrid !== false,
    onionSkin: Boolean(raw.onionSkin),
    onionPrev: Number.isFinite(raw.onionPrev) ? raw.onionPrev : 1,
    onionNext: Number.isFinite(raw.onionNext) ? raw.onionNext : 0,
    isPlaying: false,
    playStartTime: 0,
    undoStack: [],
    redoStack: [],
    tilesets
  };
}

export async function saveWorkspace(state) {
  const payload = {
    version: 2,
    activeIndex: state.activeIndex,
    projects: state.projects.map(serializeProject)
  };
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(payload, WORKSPACE_KEY);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function loadWorkspace() {
  const db = await openDB();
  const raw = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(WORKSPACE_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });

  if (!raw || !Array.isArray(raw.projects) || raw.projects.length === 0) {
    return null;
  }

  const projects = [];
  for (const p of raw.projects) {
    try {
      projects.push(await deserializeProject(p));
    } catch (err) {
      console.error('Error restaurando proyecto:', err);
    }
  }
  if (projects.length === 0) return null;

  return {
    activeIndex: Math.min(projects.length - 1, Math.max(0, Number(raw.activeIndex) || 0)),
    projects
  };
}

export function exportProjectFile(proj) {
  const payload = JSON.stringify({
    app: 'TileForge Pro',
    version: 2,
    project: serializeProject(proj)
  });
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const safeName = (proj.name || 'proyecto').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.tileforge.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 5000);
}

export async function importProjectFile(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const rawProj = parsed && parsed.project ? parsed.project : parsed;
  return deserializeProject(rawProj);
}