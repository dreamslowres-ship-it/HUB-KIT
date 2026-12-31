import { bus } from './bus.js';
import {
  getProject,
  selectCell,
  addEmptyFrame,
  duplicateFrame,
  moveFrame,
  deleteFrame,
  addLayer,
  duplicateLayer,
  moveLayer,
  deleteLayer,
  toggleLayerVisible,
  toggleLayerLock,
  renameLayer,
  togglePlayback,
  pausePlayback
} from './store.js';
import { showContextMenu, openPrompt, openFrameDurationModal } from './modals.js';

const EYE_OPEN = '<svg viewBox="0 0 24 24"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_CLOSED = '<svg viewBox="0 0 24 24"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>';
const LOCK_CLOSED = '<svg viewBox="0 0 24 24"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const LOCK_OPEN = '<svg viewBox="0 0 24 24"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
const DOTS_ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>';
const PLAY_ICON = '<svg viewBox="0 0 24 24"><polygon points="5 3 19 12 5 21 5 3"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24"><rect width="4" height="16" x="6" y="4"/><rect width="4" height="16" x="14" y="4"/></svg>';

function openFrameMenu(anchor, fIdx) {
  const p = getProject();
  if (!p) return;
  const frame = p.frames[fIdx];
  showContextMenu(anchor, [
    { label: `Duración (${frame.duration} ms)`, action: () => openFrameDurationModal(fIdx) },
    { label: 'Duplicar frame', action: () => duplicateFrame(fIdx) },
    { label: 'Mover izquierda', disabled: fIdx === 0, action: () => moveFrame(fIdx, -1) },
    { label: 'Mover derecha', disabled: fIdx === p.frames.length - 1, action: () => moveFrame(fIdx, 1) },
    { separator: true },
    { label: 'Eliminar frame', danger: true, disabled: p.frames.length <= 1, action: () => deleteFrame(fIdx) }
  ]);
}

function openLayerMenu(anchor, lIdx) {
  const p = getProject();
  if (!p) return;
  const layer = p.layers[lIdx];
  showContextMenu(anchor, [
    {
      label: 'Renombrar capa',
      action: () => openPrompt('Renombrar capa', layer.name, (val) => renameLayer(lIdx, val))
    },
    { label: 'Duplicar capa', action: () => duplicateLayer(lIdx) },
    { label: 'Mover arriba', disabled: lIdx === 0, action: () => moveLayer(lIdx, -1) },
    { label: 'Mover abajo', disabled: lIdx === p.layers.length - 1, action: () => moveLayer(lIdx, 1) },
    { separator: true },
    { label: 'Eliminar capa', danger: true, disabled: p.layers.length <= 1, action: () => deleteLayer(lIdx) }
  ]);
}

function frameHasAnyTile(p, frame) {
  for (const l of p.layers) {
    const arr = frame.data[l.id];
    if (arr && arr.some(t => t !== null)) return true;
  }
  return false;
}

function renderMobileLayers(p) {
  const list = document.getElementById('mobileLayersList');
  if (!list) return;
  list.innerHTML = '';

  p.layers.forEach((layer, lIdx) => {
    const row = document.createElement('div');
    row.className = 'mob-layer-row' + (lIdx === p.activeLayer ? ' active' : '');
    row.dataset.mobLayer = String(lIdx);

    const visBtn = document.createElement('button');
    visBtn.className = 'icon-btn-sm';
    visBtn.innerHTML = layer.visible ? EYE_OPEN : EYE_CLOSED;
    visBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleLayerVisible(lIdx);
    });

    const lockBtn = document.createElement('button');
    lockBtn.className = 'icon-btn-sm';
    lockBtn.innerHTML = layer.locked ? LOCK_CLOSED : LOCK_OPEN;
    lockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleLayerLock(lIdx);
    });

    const name = document.createElement('span');
    name.className = 'mob-layer-name' + (layer.visible ? '' : ' hidden-layer');
    name.textContent = layer.name;

    const menuBtn = document.createElement('button');
    menuBtn.className = 'icon-btn-sm ctx-trigger';
    menuBtn.style.display = 'inline-flex';
    menuBtn.innerHTML = DOTS_ICON;
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openLayerMenu(menuBtn, lIdx);
    });

    row.append(visBtn, lockBtn, name, menuBtn);
    row.addEventListener('click', () => selectCell(p.activeFrame, lIdx));
    list.appendChild(row);
  });
}

function renderMobileFrames(p) {
  const strip = document.getElementById('mobileFramesStrip');
  if (!strip) return;
  strip.innerHTML = '';

  p.frames.forEach((frame, fIdx) => {
    const card = document.createElement('div');
    card.className = 'mob-frame-card' + (fIdx === p.activeFrame ? ' active' : '');
    card.dataset.mobFrame = String(fIdx);

    const top = document.createElement('div');
    top.className = 'mob-frame-top';

    const title = document.createElement('span');
    title.textContent = `F${fIdx + 1}`;

    const menuBtn = document.createElement('button');
    menuBtn.className = 'icon-btn-sm ctx-trigger';
    menuBtn.style.display = 'inline-flex';
    menuBtn.innerHTML = DOTS_ICON;
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openFrameMenu(menuBtn, fIdx);
    });
    top.append(title, menuBtn);

    const dot = document.createElement('div');
    dot.className = 'mob-frame-dot' + (frameHasAnyTile(p, frame) ? ' filled' : '');

    const ms = document.createElement('span');
    ms.className = 'mob-frame-ms';
    ms.textContent = `${frame.duration} ms`;

    card.append(top, dot, ms);
    card.addEventListener('click', () => selectCell(fIdx, p.activeLayer));
    strip.appendChild(card);
  });
}

function renderDesktopGrid(p) {
  const grid = document.getElementById('timelineGrid');
  if (!grid) return;

  grid.innerHTML = '';
  grid.style.setProperty('--frames', p.frames.length);
  grid.style.setProperty('--layers', p.layers.length);

  const corner = document.createElement('div');
  corner.className = 'cell corner';
  corner.textContent = 'Capas / Fr';
  grid.appendChild(corner);

  p.frames.forEach((frame, fIdx) => {
    const header = document.createElement('div');
    header.className = 'cell header-x' + (fIdx === p.activeFrame ? ' active-frame-h' : '');
    header.dataset.frameHeader = String(fIdx);
    header.title = `Frame ${fIdx + 1} (${frame.duration} ms)`;

    const num = document.createElement('span');
    num.textContent = String(fIdx + 1);
    header.appendChild(num);

    const ctxBtn = document.createElement('button');
    ctxBtn.className = 'icon-btn-sm ctx-trigger';
    ctxBtn.innerHTML = DOTS_ICON;
    ctxBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openFrameMenu(ctxBtn, fIdx);
    });
    header.appendChild(ctxBtn);

    header.addEventListener('click', () => selectCell(fIdx, p.activeLayer));
    grid.appendChild(header);
  });

  p.layers.forEach((layer, lIdx) => {
    const header = document.createElement('div');
    header.className = 'cell header-y' + (lIdx === p.activeLayer ? ' active-layer-h' : '');
    header.dataset.layerHeader = String(lIdx);

    const visBtn = document.createElement('button');
    visBtn.className = 'icon-btn-sm';
    visBtn.innerHTML = layer.visible ? EYE_OPEN : EYE_CLOSED;
    visBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleLayerVisible(lIdx);
    });

    const lockBtn = document.createElement('button');
    lockBtn.className = 'icon-btn-sm';
    lockBtn.innerHTML = layer.locked ? LOCK_CLOSED : LOCK_OPEN;
    lockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleLayerLock(lIdx);
    });

    const nameSpan = document.createElement('span');
    nameSpan.className = 'layer-name' + (layer.visible ? '' : ' hidden-layer');
    nameSpan.textContent = layer.name;
    nameSpan.title = layer.name;

    const ctxBtn = document.createElement('button');
    ctxBtn.className = 'icon-btn-sm ctx-trigger';
    ctxBtn.innerHTML = DOTS_ICON;
    ctxBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openLayerMenu(ctxBtn, lIdx);
    });

    header.append(visBtn, lockBtn, nameSpan, ctxBtn);
    header.addEventListener('click', () => selectCell(p.activeFrame, lIdx));
    grid.appendChild(header);

    p.frames.forEach((frame, fIdx) => {
      const cell = document.createElement('div');
      cell.className = 'cell data' + (fIdx === p.activeFrame && lIdx === p.activeLayer ? ' active' : '');
      cell.dataset.f = String(fIdx);
      cell.dataset.l = String(lIdx);

      const data = frame.data[layer.id];
      if (data && data.some(t => t !== null)) {
        const dot = document.createElement('div');
        dot.className = 'dot';
        cell.appendChild(dot);
      }

      cell.addEventListener('click', () => selectCell(fIdx, lIdx));
      grid.appendChild(cell);
    });
  });
}

export function renderTimeline() {
  const p = getProject();
  if (!p) return;
  renderDesktopGrid(p);
  renderMobileLayers(p);
  renderMobileFrames(p);
  updateDurationChip();
}

function updateSelectionHighlight(frameOverride) {
  const p = getProject();
  if (!p) return;

  const fIdx = typeof frameOverride === 'number' ? frameOverride : p.activeFrame;
  const lIdx = p.activeLayer;

  // Desktop 2D grid
  const grid = document.getElementById('timelineGrid');
  if (grid) {
    grid.querySelectorAll('.active-frame-h').forEach(el => el.classList.remove('active-frame-h'));
    grid.querySelectorAll('.active-layer-h').forEach(el => el.classList.remove('active-layer-h'));
    grid.querySelectorAll('.cell.data.active').forEach(el => el.classList.remove('active'));

    const fh = grid.querySelector(`[data-frame-header="${fIdx}"]`);
    if (fh) fh.classList.add('active-frame-h');
    const lh = grid.querySelector(`[data-layer-header="${lIdx}"]`);
    if (lh) lh.classList.add('active-layer-h');
    const dc = grid.querySelector(`.cell.data[data-f="${fIdx}"][data-l="${lIdx}"]`);
    if (dc) dc.classList.add('active');

    if (p.isPlaying && fh) {
      const container = document.getElementById('timelineContainer');
      const cLeft = fh.offsetLeft;
      const cW = fh.offsetWidth;
      if (cLeft < container.scrollLeft || cLeft + cW > container.scrollLeft + container.clientWidth) {
        container.scrollTo({ left: Math.max(0, cLeft - container.clientWidth / 2 + cW / 2), behavior: 'smooth' });
      }
    }
  }

  // Móvil Capas y Frames
  const mobLayers = document.getElementById('mobileLayersList');
  if (mobLayers) {
    mobLayers.querySelectorAll('.mob-layer-row.active').forEach(el => el.classList.remove('active'));
    const row = mobLayers.querySelector(`[data-mob-layer="${lIdx}"]`);
    if (row) row.classList.add('active');
  }

  const mobFrames = document.getElementById('mobileFramesStrip');
  if (mobFrames) {
    mobFrames.querySelectorAll('.mob-frame-card.active').forEach(el => el.classList.remove('active'));
    const card = mobFrames.querySelector(`[data-mob-frame="${fIdx}"]`);
    if (card) {
      card.classList.add('active');
      if (p.isPlaying) {
        const cLeft = card.offsetLeft;
        const cW = card.offsetWidth;
        if (cLeft < mobFrames.scrollLeft || cLeft + cW > mobFrames.scrollLeft + mobFrames.clientWidth) {
          mobFrames.scrollTo({ left: Math.max(0, cLeft - mobFrames.clientWidth / 2 + cW / 2), behavior: 'smooth' });
        }
      }
    }
  }

  updateDurationChip(fIdx);
}

function updateDurationChip(frameIdx) {
  const p = getProject();
  const btn = document.getElementById('btnFrameDuration');
  if (!p || !btn) return;
  const idx = typeof frameIdx === 'number' ? frameIdx : p.activeFrame;
  const frame = p.frames[idx];
  btn.textContent = frame ? `${frame.duration}ms` : '100ms';
}

function updateCellDot({ frameIdx, layerIdx, hasContent }) {
  const cell = document.querySelector(`.cell.data[data-f="${frameIdx}"][data-l="${layerIdx}"]`);
  if (cell) {
    const existing = cell.querySelector('.dot');
    if (hasContent && !existing) {
      const dot = document.createElement('div');
      dot.className = 'dot';
      cell.appendChild(dot);
    } else if (!hasContent && existing) {
      existing.remove();
    }
  }

  const p = getProject();
  const card = document.querySelector(`[data-mob-frame="${frameIdx}"] .mob-frame-dot`);
  if (p && card && p.frames[frameIdx]) {
    card.classList.toggle('filled', frameHasAnyTile(p, p.frames[frameIdx]));
  }
}

export function initTimeline() {
  bus.on('timeline:dirty', renderTimeline);
  bus.on('timeline:selection', () => updateSelectionHighlight());
  bus.on('playback:frame', (fIdx) => updateSelectionHighlight(fIdx));
  bus.on('timeline:cell-dot', updateCellDot);
  bus.on('playback:changed', (playing) => {
    document.getElementById('btnPlay').innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
  });

  document.getElementById('btnFirstFrame').addEventListener('click', () => {
    const p = getProject();
    if (!p) return;
    pausePlayback(p);
    selectCell(0, p.activeLayer);
  });
  document.getElementById('btnPrevFrame').addEventListener('click', () => {
    const p = getProject();
    if (!p) return;
    pausePlayback(p);
    selectCell(Math.max(0, p.activeFrame - 1), p.activeLayer);
  });
  document.getElementById('btnPlay').addEventListener('click', togglePlayback);
  document.getElementById('btnNextFrame').addEventListener('click', () => {
    const p = getProject();
    if (!p) return;
    pausePlayback(p);
    selectCell(Math.min(p.frames.length - 1, p.activeFrame + 1), p.activeLayer);
  });
  document.getElementById('btnLastFrame').addEventListener('click', () => {
    const p = getProject();
    if (!p) return;
    pausePlayback(p);
    selectCell(p.frames.length - 1, p.activeLayer);
  });

  document.getElementById('btnAddEmptyFrame').addEventListener('click', addEmptyFrame);
  document.getElementById('btnDupFrame').addEventListener('click', () => duplicateFrame());
  document.getElementById('btnAddLayer').addEventListener('click', addLayer);
  document.getElementById('btnMobAddLayer').addEventListener('click', addLayer);
  document.getElementById('btnFrameDuration').addEventListener('click', () => openFrameDurationModal());
}