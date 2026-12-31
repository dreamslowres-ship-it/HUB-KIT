import { bus } from './bus.js';
import {
  LIMITS,
  AppState,
  getProject,
  switchProject,
  addNewProject,
  addLoadedProject,
  closeProject,
  renameProject,
  resizeProjectCanvas,
  setTilesetSlice,
  setFrameDuration,
  setAnimationSettings
} from './store.js';
import { exportProjectFile, importProjectFile } from './storage.js';
import { exportImage, exportGif } from './exporter.js';

let toastTimer = null;

export function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el || !msg) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

export function openModal(id) {
  closeDropdowns();
  const ctxMenu = document.getElementById('ctxMenu');
  if (ctxMenu) ctxMenu.classList.remove('show');
  const el = document.getElementById(id);
  if (el) el.classList.add('show');
}

export function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('show');
}

export function closeDropdowns() {
  document.querySelectorAll('.dropdown-content.show').forEach(d => d.classList.remove('show'));
}

export function openPrompt(title, defaultVal, callback) {
  const titleEl = document.getElementById('promptTitle');
  const inp = document.getElementById('promptInput');
  const okBtn = document.getElementById('promptOkBtn');
  titleEl.textContent = title;
  inp.value = defaultVal || '';
  openModal('modalPrompt');
  setTimeout(() => inp.focus(), 40);

  const submit = () => {
    closeModal('modalPrompt');
    callback(inp.value);
  };
  okBtn.onclick = submit;
  inp.onkeydown = (e) => {
    if (e.key === 'Enter') submit();
  };
}

export function openConfirm(title, message, callback) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMsg').textContent = message || '';
  openModal('modalConfirm');
  document.getElementById('confirmOkBtn').onclick = () => {
    closeModal('modalConfirm');
    callback();
  };
}

export function showContextMenu(anchorEl, items) {
  const menu = document.getElementById('ctxMenu');
  menu.innerHTML = '';

  for (const item of items) {
    if (item.separator) {
      const sep = document.createElement('div');
      sep.className = 'ctx-sep';
      menu.appendChild(sep);
      continue;
    }
    const div = document.createElement('div');
    div.className = 'ctx-item' + (item.danger ? ' danger' : '') + (item.disabled ? ' disabled' : '');
    div.textContent = item.label;
    div.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.remove('show');
      if (!item.disabled) item.action();
    });
    menu.appendChild(div);
  }

  menu.classList.add('show');
  const anchor = anchorEl.getBoundingClientRect();
  const mRect = menu.getBoundingClientRect();

  let left = anchor.left;
  let top = anchor.bottom + 4;
  if (left + mRect.width > window.innerWidth - 8) left = window.innerWidth - mRect.width - 8;
  if (top + mRect.height > window.innerHeight - 8) top = anchor.top - mRect.height - 4;
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;
}

export function renderProjectTabs() {
  const container = document.getElementById('projectTabs');
  if (!container) return;
  container.innerHTML = '';

  AppState.projects.forEach((proj, idx) => {
    const tab = document.createElement('div');
    tab.className = 'proj-tab' + (idx === AppState.activeIndex ? ' active' : '');

    const titleSpan = document.createElement('span');
    titleSpan.textContent = proj.name;
    tab.appendChild(titleSpan);

    if (idx === AppState.activeIndex) {
      const editBtn = document.createElement('span');
      editBtn.className = 'close-btn';
      editBtn.title = 'Renombrar proyecto';
      editBtn.innerHTML = '<svg viewBox="0 0 24 24" style="width:12px;height:12px;"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openPrompt('Nombre del proyecto', proj.name, (val) => renameProject(idx, val));
      });
      tab.appendChild(editBtn);
    }

    if (AppState.projects.length > 1) {
      const closeBtn = document.createElement('span');
      closeBtn.className = 'close-btn';
      closeBtn.title = 'Cerrar proyecto';
      closeBtn.innerHTML = '<svg viewBox="0 0 24 24" style="width:12px;height:12px;"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openConfirm('Cerrar proyecto', `¿Deseas cerrar "${proj.name}"?`, () => closeProject(idx));
      });
      tab.appendChild(closeBtn);
    }

    tab.addEventListener('click', () => switchProject(idx));
    container.appendChild(tab);
  });

  const addBtn = document.createElement('div');
  addBtn.className = 'proj-tab add-btn';
  addBtn.title = 'Nuevo proyecto';
  addBtn.textContent = '+';
  addBtn.addEventListener('click', () => {
    document.getElementById('inpNewName').value = `Proyecto ${AppState.projects.length + 1}`;
    openModal('modalNewProj');
  });
  container.appendChild(addBtn);
}

export function openFrameDurationModal(fIdx) {
  const proj = getProject();
  if (!proj) return;
  const idx = typeof fIdx === 'number' ? fIdx : proj.activeFrame;
  const frame = proj.frames[idx];
  if (!frame) return;

  const inp = document.getElementById('inpFrameDuration');
  inp.value = frame.duration;
  openModal('modalFrameDuration');

  document.getElementById('btnApplyFrameDuration').onclick = () => {
    setFrameDuration(idx, inp.value);
    closeModal('modalFrameDuration');
    showToast(`Frame ${idx + 1}: ${proj.frames[idx].duration} ms`);
  };
}

export function initModals() {
  bus.on('toast', showToast);
  bus.on('projects:list', renderProjectTabs);

  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('pointerdown', (e) => {
      if (e.target === overlay) overlay.classList.remove('show');
    });
  });

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#ctxMenu') && !e.target.closest('.ctx-trigger')) {
      document.getElementById('ctxMenu').classList.remove('show');
    }
    if (!e.target.closest('.dropdown')) {
      closeDropdowns();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-overlay.show').forEach(m => m.classList.remove('show'));
      document.getElementById('ctxMenu').classList.remove('show');
      closeDropdowns();
    }
  });

  document.getElementById('btnConfirmNewProj').addEventListener('click', () => {
    const name = document.getElementById('inpNewName').value;
    const w = parseInt(document.getElementById('inpNewW').value, 10) || 24;
    const h = parseInt(document.getElementById('inpNewH').value, 10) || 16;
    const tileSize = parseInt(document.getElementById('inpNewTileSize').value, 10) || 16;
    if (w > LIMITS.MAX_MAP || h > LIMITS.MAX_MAP) {
      showToast(`Máximo ${LIMITS.MAX_MAP}x${LIMITS.MAX_MAP} celdas`);
      return;
    }
    closeModal('modalNewProj');
    addNewProject({ name, mapW: w, mapH: h, tileSize });
    showToast('Proyecto creado');
  });

  document.getElementById('btnCanvasSettings').addEventListener('click', () => {
    const p = getProject();
    if (!p) return;
    document.getElementById('inpCanvasW').value = p.mapW;
    document.getElementById('inpCanvasH').value = p.mapH;
    document.getElementById('inpCanvasTileSize').value = p.tileSize;
    openModal('modalCanvasSettings');
  });

  document.getElementById('btnApplyCanvasSettings').addEventListener('click', () => {
    const w = parseInt(document.getElementById('inpCanvasW').value, 10);
    const h = parseInt(document.getElementById('inpCanvasH').value, 10);
    const tileSize = parseInt(document.getElementById('inpCanvasTileSize').value, 10);
    if (!w || !h || w < 1 || h < 1) return;
    if (w > LIMITS.MAX_MAP || h > LIMITS.MAX_MAP) {
      showToast(`Máximo ${LIMITS.MAX_MAP}x${LIMITS.MAX_MAP} celdas`);
      return;
    }
    closeModal('modalCanvasSettings');
    if (resizeProjectCanvas(w, h, tileSize)) {
      showToast(`Lienzo actualizado (${w}x${h})`);
    }
  });

  document.getElementById('btnProjectIO').addEventListener('click', () => openModal('modalProjectIO'));

  document.getElementById('btnExportJson').addEventListener('click', () => {
    const p = getProject();
    if (!p) return;
    exportProjectFile(p);
    closeModal('modalProjectIO');
    showToast('Respaldo descargado');
  });

  const jsonInput = document.getElementById('jsonFileInput');
  document.getElementById('btnImportJsonTrigger').addEventListener('click', () => jsonInput.click());

  jsonInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    jsonInput.value = '';
    if (!file) return;
    try {
      const proj = await importProjectFile(file);
      addLoadedProject(proj);
      closeModal('modalProjectIO');
      showToast(`Proyecto "${proj.name}" cargado`);
    } catch {
      showToast('Archivo JSON inválido');
    }
  });

  document.getElementById('btnExportImage').addEventListener('click', () => openModal('modalExportImage'));
  document.getElementById('btnGenerateImgExport').addEventListener('click', () => {
    const type = document.getElementById('expImgType').value;
    const format = document.getElementById('expImgFormat').value;
    const scale = parseInt(document.getElementById('expImgScale').value, 10) || 2;
    const bgColor = document.getElementById('expImgBg').value;
    closeModal('modalExportImage');
    exportImage({ type, format, scale, bgColor });
  });

  document.getElementById('btnExportGif').addEventListener('click', () => {
    const p = getProject();
    if (!p || p.frames.length < 2) {
      showToast('Necesitas al menos 2 frames');
      return;
    }
    openModal('modalExportGif');
  });

  document.getElementById('btnGenerateGifExport').addEventListener('click', () => {
    const scale = parseInt(document.getElementById('expGifScale').value, 10) || 2;
    const transparent = document.getElementById('expGifTransparent').checked;
    closeModal('modalExportGif');
    exportGif({ scale, transparent });
  });

  document.getElementById('btnApplyCustomSlice').addEventListener('click', () => {
    const p = getProject();
    const val = parseInt(document.getElementById('inpSliceCustom').value, 10);
    if (!p || !p.activeTsId || !val || val < 1) return;
    closeModal('modalSliceCustom');
    setTilesetSlice(p.activeTsId, val);
  });

  document.getElementById('btnTimelineSettings').addEventListener('click', () => {
    const p = getProject();
    if (!p) return;
    const curFrame = p.frames[p.activeFrame];
    const fps = curFrame ? Math.max(1, Math.min(30, Math.round(1000 / curFrame.duration))) : 10;
    document.getElementById('inpGlobalFPS').value = fps;
    document.getElementById('inpOnionPrev').value = p.onionPrev;
    document.getElementById('inpOnionNext').value = p.onionNext;
    openModal('modalTimelineSettings');
  });

  document.getElementById('btnApplyTimelineSettings').addEventListener('click', () => {
    const fps = parseInt(document.getElementById('inpGlobalFPS').value, 10) || 10;
    const prev = parseInt(document.getElementById('inpOnionPrev').value, 10) || 0;
    const next = parseInt(document.getElementById('inpOnionNext').value, 10) || 0;
    closeModal('modalTimelineSettings');
    setAnimationSettings(fps, prev, next);
    showToast(`Velocidad: ${Math.min(30, Math.max(1, fps))} FPS`);
  });
}