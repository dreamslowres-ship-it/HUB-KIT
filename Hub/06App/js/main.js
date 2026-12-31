import { bus } from './bus.js';
import {
  AppState,
  getProject,
  createProject,
  setProjects,
  setTool,
  toggleGrid,
  toggleOnion,
  setZoom,
  fitCanvasToView,
  performUndo,
  performRedo,
  togglePlayback
} from './store.js';
import { loadWorkspace, saveWorkspace } from './storage.js';
import { initRenderer, resizeCanvasViewport, getMainCanvas } from './renderer.js';
import { initInput } from './input.js';
import { initModals } from './modals.js';
import { initTimeline } from './timeline.js';
import { initPalette } from './palette.js';

const TOOL_HINTS = {
  hand: 'Mano activa · Arrastra para mover · 2 dedos o rueda: Zoom',
  brush: 'Pincel · Toca o arrastra para pintar · 2 dedos: Mover y Zoom',
  eraser: 'Borrador · Arrastra para borrar celdas',
  fill: 'Relleno · Toca una región para rellenar',
  rect: 'Rectángulo · Arrastra de esquina a esquina',
  eyedropper: 'Cuentagotas · Toca un tile del lienzo para copiarlo'
};

let needsSave = false;
let savingNow = false;

async function persistNow(notify = false) {
  if (savingNow || AppState.projects.length === 0) return;
  savingNow = true;
  try {
    await saveWorkspace(AppState);
    needsSave = false;
    if (notify) bus.emit('toast', 'Proyectos guardados');
  } catch (err) {
    console.error(err);
    if (notify) bus.emit('toast', 'No se pudo guardar en IndexedDB');
  } finally {
    savingNow = false;
  }
}

function updateTopbarState() {
  const p = getProject();
  if (!p) return;

  document.querySelectorAll('[data-tool]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tool === p.tool);
  });
  document.getElementById('btnGrid').classList.toggle('active', p.showGrid);
  document.getElementById('btnOnion').classList.toggle('active', p.onionSkin);
  document.getElementById('hintText').textContent = TOOL_HINTS[p.tool] || '';
}

function updateHistoryButtons() {
  const p = getProject();
  document.getElementById('btnUndo').disabled = !p || p.undoStack.length === 0;
  document.getElementById('btnRedo').disabled = !p || p.redoStack.length === 0;
}

function updateHudMeta(frameOverride) {
  const p = getProject();
  if (!p) return;
  document.getElementById('hudZoomText').textContent = `${Math.round(p.zoom * 100)}%`;
  const fIdx = typeof frameOverride === 'number' ? frameOverride : p.activeFrame;
  const fBtn = document.getElementById('hudFrameBtn');
  if (fBtn) fBtn.textContent = `F${fIdx + 1}/${p.frames.length}`;
}

function openDockPane(paneName) {
  const dock = document.getElementById('bottomDock');
  dock.classList.remove('collapsed');
  document.querySelectorAll('.dock-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.pane === paneName);
  });
  document.querySelectorAll('.dock-pane').forEach(el => {
    el.classList.toggle('active-pane', el.dataset.paneEl === paneName);
  });
  bus.emit('dock:pane-changed', paneName);
  resizeCanvasViewport();
}

function bindTopbarAndHud() {
  document.querySelectorAll('[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  });

  document.getElementById('btnGrid').addEventListener('click', toggleGrid);
  document.getElementById('btnOnion').addEventListener('click', toggleOnion);
  document.getElementById('btnFitView').addEventListener('click', () => {
    const wrap = document.getElementById('canvasWrap');
    fitCanvasToView(wrap.clientWidth, wrap.clientHeight);
  });

  document.getElementById('btnUndo').addEventListener('click', performUndo);
  document.getElementById('btnRedo').addEventListener('click', performRedo);
  document.getElementById('btnSave').addEventListener('click', () => persistNow(true));

  document.getElementById('btnZoomIn').addEventListener('click', () => {
    const p = getProject();
    const wrap = document.getElementById('canvasWrap');
    if (p) setZoom(p.zoom * 1.25, wrap.clientWidth / 2, wrap.clientHeight / 2);
  });
  document.getElementById('btnZoomOut').addEventListener('click', () => {
    const p = getProject();
    const wrap = document.getElementById('canvasWrap');
    if (p) setZoom(p.zoom * 0.8, wrap.clientWidth / 2, wrap.clientHeight / 2);
  });
  document.getElementById('hudTileBtn').addEventListener('click', () => openDockPane('palette'));
  document.getElementById('hudFrameBtn').addEventListener('click', () => openDockPane('timeline'));

  document.querySelectorAll('.dock-tab').forEach(tab => {
    tab.addEventListener('click', () => openDockPane(tab.dataset.pane));
  });
  document.getElementById('btnToggleDock').addEventListener('click', () => {
    document.getElementById('bottomDock').classList.toggle('collapsed');
    resizeCanvasViewport();
  });

  bus.on('tool:changed', updateTopbarState);
  bus.on('history:changed', updateHistoryButtons);
  bus.on('hud:dirty', () => updateHudMeta());
  bus.on('timeline:dirty', () => updateHudMeta());
  bus.on('timeline:selection', () => updateHudMeta());
  bus.on('playback:frame', (fIdx) => updateHudMeta(fIdx));
  bus.on('hud:coords', (cell) => {
    const p = getProject();
    const el = document.getElementById('hudCoords');
    if (!p || !cell || cell.x < 0 || cell.y < 0 || cell.x >= p.mapW || cell.y >= p.mapH) {
      el.textContent = '—';
    } else {
      el.textContent = `${cell.x},${cell.y}`;
    }
  });
}

function bindKeyboardShortcuts() {
  window.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;

    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) performRedo();
      else performUndo();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      performRedo();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 's') {
      e.preventDefault();
      persistNow(true);
      return;
    }

    if (ctrl || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'h') setTool('hand');
    else if (key === 'b') setTool('brush');
    else if (key === 'e') setTool('eraser');
    else if (key === 'g') setTool('fill');
    else if (key === 'r') setTool('rect');
    else if (key === 'i') setTool('eyedropper');
    else if (key === 'p') togglePlayback();
  });
}

async function boot() {
  initModals();
  initTimeline();
  initPalette();
  initRenderer();
  initInput(getMainCanvas());
  bindTopbarAndHud();
  bindKeyboardShortcuts();

  const canvasWrap = document.getElementById('canvasWrap');
  const ro = new ResizeObserver(() => resizeCanvasViewport());
  ro.observe(canvasWrap);

  ['canvas:dirty', 'timeline:dirty', 'palette:dirty', 'projects:list', 'history:changed'].forEach(ev => {
    bus.on(ev, () => { needsSave = true; });
  });

  try {
    const saved = await loadWorkspace();
    if (saved && saved.projects.length > 0) {
      setProjects(saved.projects, saved.activeIndex);
    } else {
      const def = createProject({ name: 'Proyecto 1', mapW: 24, mapH: 16, tileSize: 16 });
      setProjects([def], 0);
      fitCanvasToView(canvasWrap.clientWidth, canvasWrap.clientHeight);
    }
  } catch (err) {
    console.error('Error iniciando workspace:', err);
    const def = createProject({ name: 'Proyecto 1', mapW: 24, mapH: 16, tileSize: 16 });
    setProjects([def], 0);
    fitCanvasToView(canvasWrap.clientWidth, canvasWrap.clientHeight);
  }

  needsSave = false;
  setInterval(() => {
    if (needsSave) persistNow(false);
  }, 15000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && needsSave) {
      persistNow(false);
    }
  });
}

window.addEventListener('DOMContentLoaded', boot);