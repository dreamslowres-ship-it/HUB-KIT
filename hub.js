const $ = (id) => document.getElementById(id);
const PREF_KEY = 'apphub_prefs_v1';
const CACHE_META_KEY = 'box20_cache_meta_v1';
const RATE_KEY = 'box20_refresh_log_v1';
const RATE_MAX = 2;
const RATE_WINDOW = 60000;
const HIBERNATE_MS = 90000;
const SEC_ALL = '__ALL__';
const SUB_ALL = '__ALL__';

let rawConfig = {};
let hubVersion = null;
let appsData = [];
let activeSection = '';
let activeSubsection = SUB_ALL;
let deferredPrompt = null;
let isOfflineMode = !navigator.onLine;
let cachedFolderSet = new Set();

let openTabs = [];
let activeTabId = null;
let handleFadeTimer = null;
let quotaInterval = null;

function esc(s){
  return String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

function cleanBadge(b){
  if (!b) return '';
  const t = String(b).trim();
  return (!t || t.toLowerCase() === 'null' || t.toLowerCase() === 'undefined') ? '' : t;
}

function setBrandTitle(rawTitle){
  const title = (rawTitle && rawTitle.trim() && rawTitle.trim() !== 'Mi App Hub') ? rawTitle.trim() : 'Box20';
  document.title = title;
  const h1 = $('hubTitle');
  if (/20$/.test(title)) {
    h1.innerHTML = `${esc(title.slice(0, -2))}<span class="accent-20">${esc(title.slice(-2))}</span>`;
  } else {
    h1.textContent = title;
  }
}

function showToast(msg){
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

function getPrefs(){
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return {
      launchMode: p.launchMode || 'internal',
      defaultSection: p.defaultSection || '__AUTO__',
      tabLimit: Number(p.tabLimit) === 1 ? 1 : 4
    };
  } catch {
    return { launchMode: 'internal', defaultSection: '__AUTO__', tabLimit: 4 };
  }
}
function savePrefs(patch){
  const next = { ...getPrefs(), ...patch };
  try { localStorage.setItem(PREF_KEY, JSON.stringify(next)); } catch {}
}

function loadCacheMeta(){
  try {
    const m = JSON.parse(localStorage.getItem(CACHE_META_KEY) || '{}');
    return {
      version: m.version || '',
      build: m.build ?? '',
      catalogBuild: m.catalogBuild ?? '',
      appVersions: (m.appVersions && typeof m.appVersions === 'object') ? m.appVersions : {},
      lastCatalog: m.lastCatalog || null,
      lastVersionObj: m.lastVersionObj || null
    };
  } catch {
    return { version:'', build:'', catalogBuild:'', appVersions:{}, lastCatalog:null, lastVersionObj:null };
  }
}
function saveCacheMeta(meta){
  try { localStorage.setItem(CACHE_META_KEY, JSON.stringify(meta)); } catch {}
}

/* ---------- Limitador de Refrescos (2 cada 60s) ---------- */
function getRefreshStatus(){
  const now = Date.now();
  let log = [];
  try { log = JSON.parse(localStorage.getItem(RATE_KEY) || '[]'); } catch {}
  const recent = Array.isArray(log) ? log.filter(ts => typeof ts === 'number' && (now - ts) < RATE_WINDOW) : [];
  if (recent.length !== log.length) {
    try { localStorage.setItem(RATE_KEY, JSON.stringify(recent)); } catch {}
  }
  const remaining = Math.max(0, RATE_MAX - recent.length);
  const waitSec = remaining === 0 && recent.length
    ? Math.max(1, Math.ceil((RATE_WINDOW - (now - recent[0])) / 1000))
    : 0;
  return { remaining, used: recent.length, waitSec, recent };
}

function recordRefresh(){
  const st = getRefreshStatus();
  st.recent.push(Date.now());
  try { localStorage.setItem(RATE_KEY, JSON.stringify(st.recent)); } catch {}
  updateRefreshQuotaUI();
}

function updateRefreshQuotaUI(){
  const st = getRefreshStatus();
  const btnUpd = $('checkUpdatesBtn');
  const btnHub = $('clearHubBtn');
  const netLabel = isOfflineMode ? 'Sin conexión (Offline)' : 'En línea';
  if (st.remaining === 0) {
    btnUpd.disabled = true;
    btnHub.disabled = true;
    btnUpd.textContent = `Espera ${st.waitSec}s`;
    btnHub.textContent = `Espera ${st.waitSec}s`;
    $('refreshQuotaText').textContent = `Límite de refresco (${RATE_MAX}/60s) · ${netLabel}`;
  } else {
    btnUpd.disabled = false;
    btnHub.disabled = false;
    btnUpd.textContent = 'Buscar actualizaciones';
    btnHub.textContent = 'Reparar Hub';
    $('refreshQuotaText').textContent = `Refrescos: ${st.remaining}/${RATE_MAX} disponibles · ${netLabel}`;
  }
}

/* ---------- Service Worker Bridge ---------- */
function askSW(msg, timeoutMs = 1800){
  return new Promise((resolve) => {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) {
      return resolve(null);
    }
    const ch = new MessageChannel();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    ch.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
    try {
      navigator.serviceWorker.controller.postMessage(msg, [ch.port2]);
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

async function syncOfflineCachedState(){
  const res = await askSW({ type: 'GET_CACHED_APPS' }, 700);
  if (res && Array.isArray(res.folders)) {
    cachedFolderSet = new Set(res.folders);
    return;
  }
  if ('caches' in window) {
    try {
      const keys = await caches.keys();
      const set = new Set();
      appsData.forEach(a => {
        const folder = (a.folder || '').replace(/^\/+|\/+$/g, '');
        if (!folder) return;
        const idL = (a.id || '').toLowerCase();
        if (keys.some(k => k.toLowerCase().includes(idL))) set.add(folder);
      });
      cachedFolderSet = set;
    } catch {}
  }
}

async function registerPWA(){
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          nw.postMessage({ type: 'SKIP_WAITING' });
          showToast('Nueva versión de Box20 lista.');
        }
      });
    });
  } catch (err) { console.warn('SW no registrado:', err); }
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $('installPwaBtn').style.display = 'inline-flex';
});
$('installPwaBtn').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('installPwaBtn').style.display = 'none';
});

/* ---------- Secciones desde JSON ---------- */
function getAppSection(app){ return (app.section || app.category || 'General').trim(); }
function getAppSubsection(app){ return (app.subsection || '').trim(); }
function getSectionsList(){ return [...new Set(appsData.map(getAppSection))]; }
function getSubsectionsFor(sec){
  if (!sec || sec === SEC_ALL) return [];
  return [...new Set(appsData.filter(a => getAppSection(a) === sec).map(getAppSubsection).filter(Boolean))];
}

function resolveDefaultSection(){
  const sections = getSectionsList();
  if (!sections.length) return SEC_ALL;
  const pref = getPrefs().defaultSection;
  if (pref === SEC_ALL) return SEC_ALL;
  if (pref !== '__AUTO__' && sections.includes(pref)) return pref;
  if (rawConfig.defaultSection && sections.includes(rawConfig.defaultSection)) return rawConfig.defaultSection;
  return sections[0];
}

function applyCatalog(cfg, verObj, isStartup){
  rawConfig = cfg || {};
  hubVersion = verObj || hubVersion;
  setBrandTitle(rawConfig.hubTitle);
  $('hubSubtitle').textContent = rawConfig.hubSubtitle || 'Aplicaciones HTML';
  appsData = Array.isArray(rawConfig.apps) ? rawConfig.apps : [];

  if (isStartup || !activeSection) {
    activeSection = resolveDefaultSection();
    activeSubsection = SUB_ALL;
  } else if (activeSection !== SEC_ALL && !getSectionsList().includes(activeSection)) {
    activeSection = resolveDefaultSection();
    activeSubsection = SUB_ALL;
  }
  updateMetaUI();
  renderSectionChips();
  renderSubChips();
  renderApps();
}

/* ---------- Actualización Quirúrgica por App ---------- */
async function checkUpdatesSmart(manual = false){
  if (manual) {
    const st = getRefreshStatus();
    if (st.remaining <= 0) {
      showToast(`Límite alcanzado. Espera ${st.waitSec}s.`);
      updateRefreshQuotaUI();
      return;
    }
    recordRefresh();
  }

  const meta = loadCacheMeta();

  if (!navigator.onLine) {
    isOfflineMode = true;
    await syncOfflineCachedState();
    updateMetaUI();
    renderApps();
    if (manual) showToast('Sin conexión. Usando versión guardada.');
    return;
  }

  try {
    const verRes = await fetch('./hub_version.json', { cache: 'no-cache' });
    if (!verRes.ok) throw new Error('No se pudo leer hub_version.json');
    const ver = await verRes.json();
    isOfflineMode = false;

    const newBuild = String(ver.build ?? '');
    const newCatBuild = String(ver.catalogBuild ?? ver.build ?? ver.version ?? '');
    const hubChanged = meta.build !== '' && meta.build !== newBuild;

    hubVersion = ver;
    meta.lastVersionObj = ver;

    if (hubChanged) {
      await askSW({ type: 'REFRESH_HUB_SHELL', build: newBuild }, 4000);
      if ('serviceWorker' in navigator) {
        (await navigator.serviceWorker.getRegistration())?.update();
      }
    }

    const dataRes = await fetch('./hub_apps_data.json', { cache: 'no-cache' });
    if (!dataRes.ok) throw new Error('No se pudo leer hub_apps_data.json');
    const cfg = await dataRes.json();

    const prevSig = meta.lastCatalog ? JSON.stringify(meta.lastCatalog) : '';
    const nextSig = JSON.stringify(cfg);
    const catalogChanged = prevSig !== nextSig;

    const nextAppVersions = {};
    const updatedApps = [];
    const newList = Array.isArray(cfg.apps) ? cfg.apps : [];
    const activeFolders = [];

    for (const app of newList) {
      const folder = (app.folder || '').replace(/^\/+|\/+$/g, '');
      if (folder) activeFolders.push(folder);

      const appVer = String(app.version ?? '1.0');
      const oldVer = meta.appVersions[app.id];

      if (oldVer && oldVer !== appVer) {
        const resPurge = await askSW({ type: 'PURGE_APP_CACHE', appId: app.id, folder, version: appVer }, 2500);
        if (navigator.serviceWorker?.controller && (!resPurge || !resPurge.ok)) {
          nextAppVersions[app.id] = oldVer;
          continue;
        }
        nextAppVersions[app.id] = appVer;
        updatedApps.push(app);
        cachedFolderSet.delete(folder);

        const tab = openTabs.find(t => t.id === app.id);
        if (tab) {
          tab.app = app;
          tab.url = buildAppUrl(app);
          if (tab.frameEl) tab.frameEl.src = tab.url;
        }
      } else {
        nextAppVersions[app.id] = appVer;
      }
    }

    if (catalogChanged && activeFolders.length) {
      await askSW({ type: 'PURGE_ORPHAN_APPS', activeFolders }, 1500);
    }

    meta.version = ver.version || '';
    meta.build = newBuild;
    meta.catalogBuild = newCatBuild;
    meta.appVersions = nextAppVersions;
    meta.lastCatalog = cfg;
    saveCacheMeta(meta);

    if (catalogChanged || !appsData.length) {
      applyCatalog(cfg, ver, !appsData.length);
    } else {
      updateMetaUI();
    }
    await syncOfflineCachedState();
    if (catalogChanged) renderApps();

    if (hubChanged) {
      if (openTabs.length === 0) {
        showToast(`Box20 actualizado a v${ver.version}. Recargando…`);
        setTimeout(() => location.reload(), 650);
        return;
      }
      showToast(`Box20 v${ver.version} listo. Cierra pestañas y recarga para aplicar.`);
    } else if (updatedApps.length) {
      showToast(`Actualizadas (${updatedApps.length}): ${updatedApps.map(a => a.name).join(', ')}`);
    } else if (manual && !catalogChanged) {
      showToast('Todas las apps están al día.');
    } else if (manual && catalogChanged) {
      showToast(`Catálogo sincronizado (${newList.length} apps).`);
    }
  } catch {
    isOfflineMode = true;
    await syncOfflineCachedState();
    updateMetaUI();
    renderApps();
    if (manual) showToast('Sin conexión o error de red. Modo offline activo.');
  }
}

async function initHub(){
  const meta = loadCacheMeta();
  if (meta.lastCatalog) {
    applyCatalog(meta.lastCatalog, meta.lastVersionObj, true);
    await syncOfflineCachedState();
    renderApps();
    return;
  }
  await checkUpdatesSmart(false);
}

/* ---------- Custom Dropdown & Segmented Controls ---------- */
function renderSectionDropdown(){
  const prefs = getPrefs();
  const sections = getSectionsList();
  const defaultName = rawConfig.defaultSection || sections[0] || 'Primera';

  const options = [
    { value: '__AUTO__', label: `Automática (${defaultName})` },
    ...sections.map(s => ({ value: s, label: s })),
    { value: SEC_ALL, label: 'Todas las secciones' }
  ];

  const valid = options.some(o => o.value === prefs.defaultSection) ? prefs.defaultSection : '__AUTO__';
  const currentOpt = options.find(o => o.value === valid) || options[0];
  $('secDropdownText').textContent = currentOpt.label;

  const menu = $('secDropdownMenu');
  menu.innerHTML = '';
  options.forEach(opt => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isSel = opt.value === valid;
    btn.className = 'cselect-opt' + (isSel ? ' active' : '');
    btn.innerHTML = `<span>${esc(opt.label)}</span><span class="cselect-check">${isSel ? '✓' : ''}</span>`;
    btn.onclick = () => {
      savePrefs({ defaultSection: opt.value });
      $('secDropdown').classList.remove('open');
      renderSectionDropdown();
      showToast('Sección predeterminada guardada.');
    };
    menu.appendChild(btn);
  });
}

function renderSegmentedControls(){
  const prefs = getPrefs();
  [...$('launchSeg').querySelectorAll('.seg-opt')].forEach(b => {
    b.classList.toggle('active', b.dataset.mode === prefs.launchMode);
  });
  [...$('tabLimitSeg').querySelectorAll('.seg-opt')].forEach(b => {
    b.classList.toggle('active', Number(b.dataset.limit) === prefs.tabLimit);
  });
}

function updateMetaUI(){
  const vb = $('verBadge');
  vb.classList.toggle('offline', isOfflineMode);
  $('verText').textContent = isOfflineMode
    ? 'Offline'
    : (hubVersion ? `v${hubVersion.version} · b${hubVersion.build}` : 'v1.0');

  $('infoVersion').textContent = hubVersion ? `${hubVersion.version} (${hubVersion.notes || ''})` : '—';
  const catB = hubVersion?.catalogBuild ?? hubVersion?.build ?? '—';
  $('infoCache').textContent = hubVersion ? `b${hubVersion.build} · cat ${catB}` : '—';
  $('infoCount').textContent = String(appsData.length);
  renderSegmentedControls();
  renderSectionDropdown();
  updateRefreshQuotaUI();
}

function renderSectionChips(){
  const sections = getSectionsList();
  const wrap = $('sectionChips');
  wrap.innerHTML = '';

  const addChip = (id, label) => {
    const btn = document.createElement('button');
    btn.className = 'chip' + (id === activeSection ? ' active' : '');
    btn.type = 'button';
    btn.textContent = label;
    btn.onclick = () => {
      activeSection = id;
      activeSubsection = SUB_ALL;
      renderSectionChips();
      renderSubChips();
      renderApps();
    };
    wrap.appendChild(btn);
  };

  sections.forEach(s => addChip(s, s));
  addChip(SEC_ALL, 'Todas');
}

function renderSubChips(){
  const subs = getSubsectionsFor(activeSection);
  const bar = $('subChips');
  if (!subs.length) {
    bar.classList.remove('visible');
    bar.innerHTML = '';
    return;
  }
  if (activeSubsection !== SUB_ALL && !subs.includes(activeSubsection)) {
    activeSubsection = SUB_ALL;
  }
  bar.classList.add('visible');
  bar.innerHTML = '';

  const addSub = (id, label) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sub-chip' + (id === activeSubsection ? ' active' : '');
    btn.textContent = label;
    btn.onclick = () => {
      activeSubsection = id;
      renderSubChips();
      renderApps();
    };
    bar.appendChild(btn);
  };
  addSub(SUB_ALL, 'Todo');
  subs.forEach(s => addSub(s, s));
}

function buildAppUrl(app){
  const folder = (app.folder || '').replace(/\/+$/, '');
  const entry = (app.entry || 'index.html').replace(/^\/+/, '');
  return `./${folder}/${entry}`;
}

function renderApps(){
  const q = $('searchInput').value.trim().toLowerCase();
  const grid = $('appsGrid');
  const filtered = appsData.filter(app => {
    const sec = getAppSection(app);
    const sub = getAppSubsection(app);
    const matchSec = activeSection === SEC_ALL || sec === activeSection;
    const matchSub = activeSubsection === SUB_ALL || sub === activeSubsection;
    const matchQ = !q || (app.name || '').toLowerCase().includes(q) || (app.description || '').toLowerCase().includes(q);
    return matchSec && matchSub && matchQ;
  });

  if (!filtered.length){
    grid.innerHTML = '<div class="empty">No hay aplicaciones aquí con ese filtro.</div>';
    return;
  }

  grid.innerHTML = '';
  filtered.forEach((app, idx) => {
    const url = buildAppUrl(app);
    const badge = cleanBadge(app.badge);
    const sub = getAppSubsection(app);
    const folder = (app.folder || '').replace(/^\/+|\/+$/g, '');
    const openTab = openTabs.find(t => t.id === app.id);
    const isOpen = !!openTab;
    const isUncachedOffline = isOfflineMode && cachedFolderSet.size > 0 && !cachedFolderSet.has(folder) && !isOpen;

    const card = document.createElement('article');
    card.className = 'app-card' + (isOpen ? ' is-open' : '') + (isUncachedOffline ? ' offline-uncached' : '');
    card.dataset.appId = app.id;
    card.style.setProperty('--i', idx);
    card.innerHTML = `
      <div class="app-head">
        <img class="app-icon" src="./${esc(app.icon || 'assets/icono1.webp')}" alt="" loading="lazy" decoding="async">
        <div class="app-meta">
          <h2 class="app-title">${esc(app.name || app.id)}</h2>
          <div class="app-sub">
            <span>${esc(sub || getAppSection(app))}</span>
            ${badge ? `<span class="tag-mini">${esc(badge)}</span>` : ''}
            ${isOpen ? `<span class="tag-live">${openTab.hibernated ? 'PAUSA' : 'ABIERTA'}</span>` : ''}
          </div>
        </div>
      </div>
      <p class="app-desc">${esc(app.description || 'Sin descripción.')}</p>
      <div class="app-foot">
        <span class="app-path">${isUncachedOffline ? 'Sin caché offline' : esc(app.folder || '')}</span>
        <span class="app-go">${isOpen ? 'Volver →' : 'Abrir →'}</span>
      </div>
    `;
    card.onclick = () => launchApp(app, url);
    grid.appendChild(card);
  });
}

/* ---------- Viewport del Visor & Hibernación ---------- */
function syncViewerViewport(){
  const v = $('appViewer');
  if (!v || !v.classList.contains('open')) return;
  const vv = window.visualViewport;
  if (vv && vv.height > 100) {
    v.style.top = Math.max(0, vv.offsetTop) + 'px';
    v.style.height = vv.height + 'px';
    v.style.bottom = 'auto';
  } else {
    v.style.top = '0px';
    v.style.height = '100dvh';
    v.style.bottom = '';
  }
}

if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncViewerViewport);
  window.visualViewport.addEventListener('scroll', syncViewerViewport);
}
window.addEventListener('resize', syncViewerViewport);

function destroyFrame(tab){
  if (!tab || !tab.frameEl) return;
  try { tab.frameEl.src = 'about:blank'; } catch {}
  tab.frameEl.remove();
  tab.frameEl = null;
}

function createFrameForTab(tab){
  clearTimeout(tab.hibernateTimer);
  if (tab.frameEl) return;
  const frameEl = document.createElement('iframe');
  frameEl.className = 'viewer-frame';
  frameEl.title = tab.app.name || tab.app.id;
  frameEl.src = tab.url;
  $('viewerFrames').appendChild(frameEl);
  tab.frameEl = frameEl;
  tab.hibernated = false;
  syncSingleCardState(tab.id);
}

function scheduleTabHibernation(tab){
  clearTimeout(tab.hibernateTimer);
  if (!tab) return;
  if (tab.id === activeTabId && $('appViewer').classList.contains('open')) return;
  tab.hibernateTimer = setTimeout(() => {
    if (tab.id === activeTabId && $('appViewer').classList.contains('open')) return;
    destroyFrame(tab);
    tab.hibernated = true;
    renderViewerTabs();
    syncSingleCardState(tab.id);
  }, HIBERNATE_MS);
}

/* ---------- Tirador con Desvanecimiento a los 2s ---------- */
function scheduleHandleFade(){
  clearTimeout(handleFadeTimer);
  const h = $('viewerHandle');
  h.classList.remove('faded');
  if (!$('viewerDock').classList.contains('expanded') && $('appViewer').classList.contains('open')) {
    handleFadeTimer = setTimeout(() => h.classList.add('faded'), 2000);
  }
}

function enterViewer(){
  document.body.classList.add('in-viewer');
  $('viewerDock').classList.remove('expanded');
  $('appViewer').classList.add('open');
  syncViewerViewport();
  scheduleHandleFade();
}

function exitViewer(){
  if (document.fullscreenElement) document.exitFullscreen().catch(()=>{});
  clearTimeout(handleFadeTimer);
  const v = $('appViewer');
  v.classList.remove('open');
  v.style.top = '';
  v.style.height = '';
  v.style.bottom = '';
  $('viewerDock').classList.remove('expanded');
  document.body.classList.remove('in-viewer');
  openTabs.forEach(t => scheduleTabHibernation(t));
}

/* ---------- Multi-Tab App Viewer ---------- */
function launchApp(app, url){
  if (getPrefs().launchMode === 'tab') {
    window.open(url, '_blank', 'noopener');
    return;
  }

  let tab = openTabs.find(t => t.id === app.id);
  if (!tab) {
    const limit = getPrefs().tabLimit;
    while (openTabs.length >= limit) {
      const oldest = openTabs.shift();
      clearTimeout(oldest.hibernateTimer);
      destroyFrame(oldest);
      syncSingleCardState(oldest.id);
      if (limit > 1) showToast(`Pestaña "${oldest.app.name}" cerrada (máx. ${limit}).`);
    }
    tab = { id: app.id, app, url, frameEl: null, hibernated: false, hibernateTimer: null };
    openTabs.push(tab);

    const folder = (app.folder || '').replace(/^\/+|\/+$/g, '');
    if (folder) cachedFolderSet.add(folder);
  }

  activateTab(tab.id);
  enterViewer();
  updateRunningUI(app.id);
}

function activateTab(tabId){
  activeTabId = tabId;
  let current = null;
  openTabs.forEach(t => {
    const isAct = t.id === tabId;
    if (isAct) {
      createFrameForTab(t);
      current = t;
    } else {
      scheduleTabHibernation(t);
    }
    if (t.frameEl) t.frameEl.classList.toggle('active', isAct);
  });
  if (current) $('viewerExternalBtn').href = current.url;
  renderViewerTabs();
}

function closeTab(tabId){
  const idx = openTabs.findIndex(t => t.id === tabId);
  if (idx === -1) return;
  const [removed] = openTabs.splice(idx, 1);
  clearTimeout(removed.hibernateTimer);
  destroyFrame(removed);

  if (!openTabs.length) {
    activeTabId = null;
    exitViewer();
  } else if (activeTabId === tabId) {
    const next = openTabs[Math.min(idx, openTabs.length - 1)];
    activateTab(next.id);
  } else {
    renderViewerTabs();
  }
  updateRunningUI(tabId);
}

function renderViewerTabs(){
  const strip = $('viewerTabsStrip');
  strip.innerHTML = '';
  openTabs.forEach(t => {
    const item = document.createElement('div');
    item.className = 'v-tab' + (t.id === activeTabId ? ' active' : '') + (t.hibernated ? ' hibernated' : '');
    item.innerHTML = `
      <span class="v-tab-name">${esc(t.app.name || t.id)}</span>
      <button class="v-tab-close" type="button" title="Cerrar pestaña">×</button>
    `;
    item.addEventListener('click', (e) => {
      if (e.target.closest('.v-tab-close')) {
        e.stopPropagation();
        closeTab(t.id);
      } else {
        activateTab(t.id);
      }
    });
    strip.appendChild(item);
  });
}

function syncSingleCardState(appId){
  if (!appId) return;
  const card = $('appsGrid').querySelector(`.app-card[data-app-id="${CSS.escape(appId)}"]`);
  if (!card) return;
  const openTab = openTabs.find(t => t.id === appId);
  const isOpen = !!openTab;
  card.classList.toggle('is-open', isOpen);
  const sub = card.querySelector('.app-sub');
  const existingLive = sub?.querySelector('.tag-live');
  if (isOpen && sub) {
    const label = openTab.hibernated ? 'PAUSA' : 'ABIERTA';
    if (existingLive) existingLive.textContent = label;
    else {
      const span = document.createElement('span');
      span.className = 'tag-live';
      span.textContent = label;
      sub.appendChild(span);
    }
  } else if (!isOpen && existingLive) {
    existingLive.remove();
  }
  const go = card.querySelector('.app-go');
  if (go) go.textContent = isOpen ? 'Volver →' : 'Abrir →';
}

function updateRunningUI(changedId){
  const btn = $('runningTabsBtn');
  if (openTabs.length) {
    btn.textContent = `Abiertas (${openTabs.length})`;
    btn.classList.add('visible');
  } else {
    btn.classList.remove('visible');
  }
  syncSingleCardState(changedId);
}

/* ---------- Per-App Data & Worker Control (Avanzado) ---------- */
function getMatchingLocalKeys(app){
  const keys = [];
  const prefix = (app.storagePrefix || '').toLowerCase();
  const explicit = Array.isArray(app.storageKeys) ? app.storageKeys : [];
  const idLower = (app.id || '').toLowerCase();
  for (let i = 0; i < localStorage.length; i++){
    const k = localStorage.key(i);
    if (!k || k === PREF_KEY || k === CACHE_META_KEY || k === RATE_KEY || k === 'apphub_last_ver') continue;
    const kl = k.toLowerCase();
    if (explicit.includes(k) || (prefix && kl.startsWith(prefix)) || (idLower && kl.includes(idLower))) keys.push(k);
  }
  return keys;
}

function formatBytes(bytes){ return bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB'; }

async function getAppResources(app){
  const lsKeys = getMatchingLocalKeys(app);
  let lsBytes = 0;
  lsKeys.forEach(k => { lsBytes += (localStorage.getItem(k) || '').length * 2; });

  const idLower = (app.id || '').toLowerCase();
  const folderNorm = (app.folder || '').replace(/^\/+|\/+$/g, '').toLowerCase();
  const cachePrefix = (app.cachePrefix || '').toLowerCase();
  const explicitDbs = Array.isArray(app.indexedDBs) ? app.indexedDBs : [];

  let swRegs = [];
  if ('serviceWorker' in navigator){
    const regs = await navigator.serviceWorker.getRegistrations();
    swRegs = regs.filter(r => folderNorm && r.scope.toLowerCase().includes('/' + folderNorm));
  }

  let cacheNames = [];
  if ('caches' in window){
    const allCaches = await caches.keys();
    cacheNames = allCaches.filter(c => {
      const cl = c.toLowerCase();
      return (cachePrefix && cl.startsWith(cachePrefix)) || (idLower && cl.includes(idLower));
    });
  }

  let dbNames = [];
  if ('indexedDB' in window && indexedDB.databases){
    try{
      const dbs = await indexedDB.databases();
      dbNames = dbs.map(d => d.name).filter(n => n && (explicitDbs.includes(n) || (idLower && n.toLowerCase().includes(idLower))));
    }catch{}
  }

  return { lsKeys, lsBytes, swRegs, cacheNames, dbNames };
}

async function clearAppData(app){
  const res = await getAppResources(app);
  res.lsKeys.forEach(k => localStorage.removeItem(k));
  for (const reg of res.swRegs) await reg.unregister();
  for (const c of res.cacheNames) await caches.delete(c);
  for (const db of res.dbNames){
    await new Promise(resolve => {
      const req = indexedDB.deleteDatabase(db);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  }
  const folder = (app.folder || '').replace(/^\/+|\/+$/g, '');
  await askSW({ type: 'PURGE_APP_CACHE', appId: app.id, folder });
  cachedFolderSet.delete(folder);
  showToast(`Datos y caché de "${app.name || app.id}" eliminados.`);
  await renderDataControl();
}

async function renderDataControl(){
  const perAppEl = $('perAppDataList');
  const rawEl = $('rawStorageList');
  perAppEl.innerHTML = '<div class="data-row"><div class="data-row-sub">Analizando…</div></div>';
  rawEl.innerHTML = '';

  const rows = [];
  for (const app of appsData){
    const res = await getAppResources(app);
    const totalItems = res.lsKeys.length + res.swRegs.length + res.cacheNames.length + res.dbNames.length;
    const summary = `${res.lsKeys.length} claves (${formatBytes(res.lsBytes)}) · ${res.dbNames.length} DB · ${res.cacheNames.length} caché · ${res.swRegs.length} SW`;
    const row = document.createElement('div');
    row.className = 'data-row';
    row.innerHTML = `
      <div class="data-row-info">
        <div class="data-row-title">${esc(app.name || app.id)}</div>
        <div class="data-row-sub">${esc(summary)}</div>
      </div>
      <button class="btn danger sm" type="button" ${totalItems === 0 ? 'disabled' : ''}>Borrar</button>
    `;
    row.querySelector('button').onclick = () => {
      if (confirm(`¿Eliminar todos los datos y workers de "${app.name || app.id}"?`)) clearAppData(app);
    };
    rows.push(row);
  }
  perAppEl.innerHTML = '';
  if (!rows.length) perAppEl.innerHTML = '<div class="data-row"><div class="data-row-sub">Sin apps registradas.</div></div>';
  else rows.forEach(r => perAppEl.appendChild(r));

  const addRawRow = (title, sub, onDel, disabled = false) => {
    const r = document.createElement('div');
    r.className = 'data-row';
    r.innerHTML = `
      <div class="data-row-info">
        <div class="data-row-title">${esc(title)}</div>
        <div class="data-row-sub">${esc(sub)}</div>
      </div>
      <button class="btn danger sm" type="button" ${disabled ? 'disabled' : ''}>Eliminar</button>
    `;
    r.querySelector('button').onclick = onDel;
    rawEl.appendChild(r);
  };

  if ('serviceWorker' in navigator){
    const hubScope = new URL('./', location.href).href;
    const regs = await navigator.serviceWorker.getRegistrations();
    regs.forEach(reg => {
      const isHub = reg.scope === hubScope;
      addRawRow(
        `Worker: ${new URL(reg.scope).pathname}`,
        isHub ? 'Service Worker principal de Box20' : (reg.active ? reg.active.scriptURL : 'Registrado'),
        async () => { await reg.unregister(); showToast('Worker desregistrado.'); renderDataControl(); },
        isHub
      );
    });
  }

  if ('indexedDB' in window && indexedDB.databases){
    try{
      const dbs = await indexedDB.databases();
      dbs.forEach(d => {
        if (!d.name) return;
        addRawRow(`IndexedDB: ${d.name}`, `Versión ${d.version || 1}`, async () => {
          await new Promise(res => { const req = indexedDB.deleteDatabase(d.name); req.onsuccess = req.onerror = req.onblocked = res; });
          showToast(`IndexedDB "${d.name}" eliminada.`);
          renderDataControl();
        });
      });
    }catch{}
  }

  if ('caches' in window){
    const allC = await caches.keys();
    allC.forEach(c => {
      addRawRow(`Caché: ${c}`, 'CacheStorage', async () => {
        await caches.delete(c);
        showToast(`Caché "${c}" eliminada.`);
        renderDataControl();
      });
    });
  }

  for (let i = 0; i < localStorage.length; i++){
    const k = localStorage.key(i);
    if (!k || k === PREF_KEY || k === CACHE_META_KEY || k === RATE_KEY || k === 'apphub_last_ver') continue;
    const size = formatBytes((localStorage.getItem(k) || '').length * 2);
    addRawRow(`Storage: ${k}`, `localStorage · ${size}`, () => {
      localStorage.removeItem(k);
      showToast(`Clave "${k}" eliminada.`);
      renderDataControl();
    });
  }

  if (!rawEl.children.length){
    rawEl.innerHTML = '<div class="data-row"><div class="data-row-sub">No hay datos ni workers externos almacenados.</div></div>';
  }
}

/* ---------- Events ---------- */
$('searchInput').addEventListener('input', renderApps);

$('runningTabsBtn').addEventListener('click', () => {
  if (!openTabs.length) return;
  if (!activeTabId) activateTab(openTabs[0].id);
  else activateTab(activeTabId);
  enterViewer();
  $('viewerDock').classList.add('expanded');
});

function closeSettingsModal(){
  $('secDropdown').classList.remove('open');
  $('settingsModal').classList.remove('open');
  clearInterval(quotaInterval);
}

$('openSettingsBtn').addEventListener('click', () => {
  updateMetaUI();
  $('secDropdown').classList.remove('open');
  $('settingsModal').classList.add('open');
  clearInterval(quotaInterval);
  quotaInterval = setInterval(updateRefreshQuotaUI, 1000);
});
$('closeSettingsBtn').addEventListener('click', closeSettingsModal);
$('settingsModal').addEventListener('click', (e) => {
  if (e.target === $('settingsModal')) closeSettingsModal();
  else if (!e.target.closest('#secDropdown')) $('secDropdown').classList.remove('open');
});

$('secDropdownBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  $('secDropdown').classList.toggle('open');
});

$('launchSeg').addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-opt');
  if (!btn) return;
  savePrefs({ launchMode: btn.dataset.mode });
  renderSegmentedControls();
  showToast('Modo de apertura guardado.');
});

$('tabLimitSeg').addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-opt');
  if (!btn) return;
  savePrefs({ tabLimit: Number(btn.dataset.limit) });
  renderSegmentedControls();
  showToast('Modo de rendimiento guardado.');
});

$('advToggleBtn').addEventListener('click', () => {
  const open = $('advPanel').classList.toggle('open');
  $('advArrow').textContent = open ? '▾' : '▸';
  if (open) renderDataControl();
});
$('refreshDataBtn').addEventListener('click', renderDataControl);

$('checkUpdatesBtn').addEventListener('click', () => checkUpdatesSmart(true));

$('clearHubBtn').addEventListener('click', async () => {
  const st = getRefreshStatus();
  if (st.remaining <= 0) {
    showToast(`Límite alcanzado. Espera ${st.waitSec}s.`);
    updateRefreshQuotaUI();
    return;
  }
  recordRefresh();
  const meta = loadCacheMeta();
  meta.build = '';
  meta.catalogBuild = '';
  saveCacheMeta(meta);

  await askSW({ type: 'CLEAR_HUB_ONLY' }, 2000);
  if ('caches' in window) {
    await caches.delete('box20-shell-v1');
    await caches.delete('box20-catalog-v1');
  }
  showToast('Hub reparado. Recargando…');
  setTimeout(() => location.reload(), 400);
});

$('clearAllCacheBtn').addEventListener('click', async () => {
  if (!confirm('¿Borrar TODA la caché del Hub y todas las apps guardadas offline?')) return;
  localStorage.removeItem(CACHE_META_KEY);
  await askSW({ type: 'CLEAR_CACHES' }, 2500);
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
  }
  showToast('Caché completa limpiada. Recargando…');
  setTimeout(() => location.reload(), 400);
});

$('viewerHandle').addEventListener('pointerenter', () => {
  clearTimeout(handleFadeTimer);
  $('viewerHandle').classList.remove('faded');
});
$('viewerHandle').addEventListener('pointerleave', scheduleHandleFade);
$('viewerHandle').addEventListener('click', () => {
  clearTimeout(handleFadeTimer);
  $('viewerDock').classList.add('expanded');
});
$('viewerCollapseBtn').addEventListener('click', () => {
  $('viewerDock').classList.remove('expanded');
  scheduleHandleFade();
});
$('viewerHomeBtn').addEventListener('click', exitViewer);
$('viewerCloseActiveBtn').addEventListener('click', () => {
  if (activeTabId) closeTab(activeTabId);
});
$('viewerReloadBtn').addEventListener('click', () => {
  const cur = openTabs.find(t => t.id === activeTabId);
  if (!cur) return;
  if (!cur.frameEl) {
    createFrameForTab(cur);
    cur.frameEl.classList.add('active');
    renderViewerTabs();
    return;
  }
  try { cur.frameEl.contentWindow.location.reload(); } catch { cur.frameEl.src = cur.url; }
});
$('viewerFullscreenBtn').addEventListener('click', () => {
  const v = $('appViewer');
  if (!document.fullscreenElement) v.requestFullscreen?.().catch(()=>{});
  else document.exitFullscreen?.().catch(()=>{});
});

window.addEventListener('online', () => {
  isOfflineMode = false;
  updateMetaUI();
  renderApps();
  showToast('Conexión recuperada.');
});
window.addEventListener('offline', async () => {
  isOfflineMode = true;
  await syncOfflineCachedState();
  updateMetaUI();
  renderApps();
  showToast('Modo offline activado.');
});

registerPWA();
initHub();