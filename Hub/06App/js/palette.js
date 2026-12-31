import { bus } from './bus.js';
import {
  LIMITS,
  uid,
  getProject,
  getActiveTileset,
  addTileset,
  removeTileset,
  setActiveTileset,
  setActiveTile,
  setTilesetSlice,
  setTool
} from './store.js';
import { loadImage } from './storage.js';
import { openModal, closeModal, closeDropdowns, openConfirm } from './modals.js';

function positionDropdown(btn, content) {
  const rect = btn.getBoundingClientRect();
  const openUpward = rect.top > window.innerHeight * 0.55;
  content.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 165))}px`;
  if (openUpward) {
    content.style.top = 'auto';
    content.style.bottom = `${window.innerHeight - rect.top + 4}px`;
  } else {
    content.style.bottom = 'auto';
    content.style.top = `${rect.bottom + 4}px`;
  }
}

function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function importImageFile(file, sliceSize) {
  if (file.size > LIMITS.MAX_FILE_SIZE) {
    bus.emit('toast', `"${file.name}" supera el límite de 8 MB`);
    return;
  }
  const dataURL = await fileToDataURL(file);
  const img = await loadImage(dataURL);
  const size = Math.max(1, Math.min(256, Number(sliceSize) || 16));
  const cols = Math.floor(img.width / size);
  const rows = Math.floor(img.height / size);
  if (cols < 1 || rows < 1) {
    bus.emit('toast', `"${file.name}" es menor que el corte de ${size}px`);
    return;
  }

  addTileset({
    id: uid('TS'),
    name: file.name.replace(/\.[^.]+$/, ''),
    img,
    dataURL,
    tw: size,
    th: size,
    cols,
    rows,
    srcW: img.width,
    srcH: img.height,
    broken: false
  });
  bus.emit('toast', `Tileset "${file.name}" cargado`);
}

function refreshTilesetDropdown() {
  const p = getProject();
  const btn = document.getElementById('tsDropdownBtn');
  const content = document.getElementById('tsDropdownContent');
  const removeBtn = document.getElementById('btnRemoveTs');
  const sliceBtn = document.getElementById('sliceDropdownBtn');
  if (!p || !btn || !content) return;

  content.innerHTML = '';
  const active = getActiveTileset(p);
  removeBtn.disabled = !active;
  sliceBtn.disabled = !active;
  sliceBtn.style.opacity = active ? '1' : '0.45';

  if (p.tilesets.length === 0) {
    btn.querySelector('span').textContent = 'Sin tileset';
    const empty = document.createElement('div');
    empty.className = 'dropdown-item';
    empty.style.color = 'var(--text-dim)';
    empty.textContent = 'Importa una imagen';
    content.appendChild(empty);
    return;
  }

  btn.querySelector('span').textContent = active ? active.name : 'Tileset';
  for (const ts of p.tilesets) {
    const item = document.createElement('div');
    item.className = 'dropdown-item' + (active && ts.id === active.id ? ' selected' : '');
    item.textContent = ts.name;
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      closeDropdowns();
      setActiveTileset(ts.id);
    });
    content.appendChild(item);
  }
}

function refreshSliceLabel() {
  const ts = getActiveTileset();
  const btn = document.getElementById('sliceDropdownBtn');
  if (!btn) return;
  btn.querySelector('span').textContent = ts ? `${ts.tw}px` : 'Corte';
}

function renderPaletteGrid() {
  const p = getProject();
  const ts = getActiveTileset(p);
  const palCanvas = document.getElementById('paletteCanvas');
  const scroll = document.getElementById('paletteScroll');
  const emptyBox = document.getElementById('paletteEmpty');
  const info = document.getElementById('tileInfo');
  if (!p || !palCanvas || !scroll) return;

  if (!ts || !ts.img || ts.img.naturalWidth === 0) {
    palCanvas.style.display = 'none';
    emptyBox.style.display = 'flex';
    info.textContent = ts && ts.broken ? 'Imagen dañada' : '—';
    return;
  }

  emptyBox.style.display = 'none';
  palCanvas.style.display = 'block';

  const tileDisplay = 42;
  const clientW = scroll.clientWidth;
  const availW = Math.max(168, (clientW > 0 ? clientW : 280) - 14);
  const cols = Math.max(1, Math.floor(availW / tileDisplay));
  const total = ts.cols * ts.rows;
  const rows = Math.ceil(total / cols);

  palCanvas.width = cols * tileDisplay;
  palCanvas.height = rows * tileDisplay;
  palCanvas.style.width = `${palCanvas.width}px`;
  palCanvas.style.height = `${palCanvas.height}px`;

  const pctx = palCanvas.getContext('2d');
  pctx.imageSmoothingEnabled = false;
  pctx.fillStyle = '#0e1015';
  pctx.fillRect(0, 0, palCanvas.width, palCanvas.height);

  for (let i = 0; i < total; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const x = c * tileDisplay;
    const y = r * tileDisplay;

    pctx.fillStyle = (c + r) % 2 === 0 ? '#161a24' : '#1b202c';
    pctx.fillRect(x + 2, y + 2, tileDisplay - 4, tileDisplay - 4);

    const sx = (i % ts.cols) * ts.tw;
    const sy = Math.floor(i / ts.cols) * ts.th;
    pctx.drawImage(ts.img, sx, sy, ts.tw, ts.th, x + 2, y + 2, tileDisplay - 4, tileDisplay - 4);

    if (i === p.activeTile) {
      pctx.strokeStyle = '#60a5fa';
      pctx.lineWidth = 2.5;
      pctx.strokeRect(x + 1.5, y + 1.5, tileDisplay - 3, tileDisplay - 3);
    }
  }

  info.textContent = `#${p.activeTile} (${ts.cols}x${ts.rows})`;
}

function updateTileHud() {
  const p = getProject();
  const ts = getActiveTileset(p);
  const hudCanvas = document.getElementById('hudTileCanvas');
  const tileLabel = document.getElementById('hudTileLabel');
  const layerLabel = document.getElementById('hudLayerLabel');
  if (!p || !hudCanvas) return;

  const hctx = hudCanvas.getContext('2d');
  hctx.imageSmoothingEnabled = false;
  hctx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);

  if (ts && ts.img && ts.img.naturalWidth > 0) {
    const sx = (p.activeTile % ts.cols) * ts.tw;
    const sy = Math.floor(p.activeTile / ts.cols) * ts.th;
    hctx.drawImage(ts.img, sx, sy, ts.tw, ts.th, 0, 0, hudCanvas.width, hudCanvas.height);
    tileLabel.textContent = `Tile #${p.activeTile}`;
  } else {
    tileLabel.textContent = 'Sin tile';
  }

  const layer = p.layers[p.activeLayer];
  layerLabel.textContent = layer ? layer.name : '—';
}

function refreshAllPaletteUI() {
  refreshTilesetDropdown();
  refreshSliceLabel();
  renderPaletteGrid();
  updateTileHud();
}

export function initPalette() {
  bus.on('palette:dirty', refreshAllPaletteUI);
  bus.on('hud:dirty', updateTileHud);
  bus.on('dock:pane-changed', (pane) => {
    if (pane === 'palette') renderPaletteGrid();
  });

  const palScroll = document.getElementById('paletteScroll');
  const ro = new ResizeObserver(() => renderPaletteGrid());
  ro.observe(palScroll);

  const palCanvas = document.getElementById('paletteCanvas');
  palCanvas.addEventListener('click', (e) => {
    const p = getProject();
    const ts = getActiveTileset(p);
    if (!p || !ts) return;

    const rect = palCanvas.getBoundingClientRect();
    const tileDisplay = 42;
    const cols = Math.max(1, Math.floor(palCanvas.width / tileDisplay));
    const col = Math.floor((e.clientX - rect.left) / tileDisplay);
    const row = Math.floor((e.clientY - rect.top) / tileDisplay);
    const idx = row * cols + col;
    if (idx >= 0 && idx < ts.cols * ts.rows) {
      setActiveTile(idx);
      if (p.tool === 'hand' || p.tool === 'eraser') setTool('brush');
    }
  });

  const tsBtn = document.getElementById('tsDropdownBtn');
  const tsContent = document.getElementById('tsDropdownContent');
  tsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = tsContent.classList.contains('show');
    closeDropdowns();
    if (!isOpen) {
      positionDropdown(tsBtn, tsContent);
      tsContent.classList.add('show');
    }
  });

  const sliceBtn = document.getElementById('sliceDropdownBtn');
  const sliceContent = document.getElementById('sliceDropdownContent');
  sliceBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!getActiveTileset()) return;
    const isOpen = sliceContent.classList.contains('show');
    closeDropdowns();
    if (!isOpen) {
      positionDropdown(sliceBtn, sliceContent);
      sliceContent.classList.add('show');
    }
  });

  document.querySelectorAll('#sliceDropdownContent [data-slice]').forEach(item => {
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      const ts = getActiveTileset();
      closeDropdowns();
      if (!ts) return;
      setTilesetSlice(ts.id, parseInt(item.dataset.slice, 10));
    });
  });

  document.getElementById('btnOpenCustomSlice').addEventListener('click', (e) => {
    e.stopPropagation();
    const ts = getActiveTileset();
    if (!ts) return;
    document.getElementById('inpSliceCustom').value = ts.tw;
    openModal('modalSliceCustom');
  });

  document.getElementById('btnRemoveTs').addEventListener('click', () => {
    const ts = getActiveTileset();
    if (!ts) return;
    openConfirm('Quitar tileset', `¿Quitar "${ts.name}" del proyecto?`, () => removeTileset(ts.id));
  });

  const fileInput = document.getElementById('fileInput');
  document.getElementById('btnImportTs').addEventListener('click', () => openModal('modalImport'));
  document.getElementById('btnEmptyImport').addEventListener('click', () => openModal('modalImport'));
  document.getElementById('btnPickFile').addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    fileInput.value = '';
    if (files.length === 0) return;
    const slice = parseInt(document.getElementById('inpImportSlice').value, 10) || 16;
    for (const f of files) {
      try {
        await importImageFile(f, slice);
      } catch {
        bus.emit('toast', `Error cargando "${f.name}"`);
      }
    }
    closeModal('modalImport');
  });
}