(function(){
  "use strict";

  var editor     = document.getElementById('editor');
  var preview    = document.getElementById('preview');
  var stageWrap  = document.getElementById('stageWrap');
  var stage      = document.getElementById('stage');
  var statusEl   = document.getElementById('status');
  var divider    = document.getElementById('divider');
  var editorWrap = document.getElementById('editorWrap');
  var manual     = document.getElementById('manual');
  var manualBody = document.getElementById('manualBody');
  var toastEl    = document.getElementById('toast');
  var fileInput  = document.getElementById('fileInput');
  var app        = document.querySelector('.app');

  var settingsModal = document.getElementById('settingsModal');
  var settingsBtn   = document.getElementById('btnSettings');
  var inW = document.getElementById('inW');
  var inH = document.getElementById('inH');

  var manualLoaded = false;

  var EJEMPLO = [
    '<svg viewBox="0 0 300 140" xmlns="http://www.w3.org/2000/svg">',
    '  <defs>',
    '    <marker id="f" viewBox="0 0 10 10" refX="9" refY="5"',
    '            markerWidth="6" markerHeight="6" orient="auto-start-reverse">',
    '      <path d="M0 0 L10 5 L0 10 z" fill="#4f46e5"/>',
    '    </marker>',
    '  </defs>',
    '',
    '  <rect x="15" y="35" width="100" height="50" rx="6"',
    '        fill="#eef2ff" stroke="#4f46e5" stroke-width="2"/>',
    '  <text x="65" y="65" text-anchor="middle" font-family="sans-serif"',
    '        font-size="15" fill="#312e81">Inicio</text>',
    '',
    '  <line x1="115" y1="60" x2="175" y2="60" stroke="#4f46e5"',
    '        stroke-width="2" marker-end="url(#f)"/>',
    '',
    '  <rect x="185" y="35" width="100" height="50" rx="6"',
    '        fill="#ecfdf5" stroke="#059669" stroke-width="2"/>',
    '  <text x="235" y="65" text-anchor="middle" font-family="sans-serif"',
    '        font-size="15" fill="#065f46">Fin</text>',
    '</svg>'
  ].join('\n');

  var view = { width: null, height: null };
  var displayMode = 'fit';
  var lastScale = 1;

  function loadState(){
    try {
      var s = localStorage.getItem('svg-editor-view');
      if (s){
        var o = JSON.parse(s);
        if (o && typeof o === 'object'){
          var w = Number(o.width), h = Number(o.height);
          if (Number.isFinite(w) && w >= 1 && w <= 20000) view.width = Math.round(w);
          if (Number.isFinite(h) && h >= 1 && h <= 20000) view.height = Math.round(h);
          if (o.displayMode === 'fit' || o.displayMode === 'actual') displayMode = o.displayMode;
        }
      }
    } catch(_){}
  }

  function saveState(){
    try {
      localStorage.setItem('svg-editor-view', JSON.stringify({
        width: view.width, height: view.height, displayMode: displayMode
      }));
    } catch(_){}
  }

  var toastTimer;
  function toast(msg){
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toastEl.classList.remove('show'); }, 1900);
  }

  function applyView(){
    var rect = preview.getBoundingClientRect();
    var pad = 16;
    var availW = Math.max(8, rect.width - pad);
    var availH = Math.max(8, rect.height - pad);
    var ew, eh, scale;
    if (view.width && view.height){
      ew = view.width; eh = view.height;
      settingsBtn.setAttribute('data-active', 'true');
      if (displayMode === 'fit'){
        scale = Math.min(availW / ew, availH / eh);
        if (!isFinite(scale) || scale <= 0) scale = 1;
      } else {
        scale = 1;
      }
    } else {
      ew = Math.floor(availW); eh = Math.floor(availH); scale = 1;
      settingsBtn.removeAttribute('data-active');
    }
    lastScale = scale;
    stage.style.width  = ew + 'px';
    stage.style.height = eh + 'px';
    stage.style.transform = 'scale(' + scale + ')';
    stageWrap.style.width  = (ew * scale) + 'px';
    stageWrap.style.height = (eh * scale) + 'px';
    var needsScroll = (displayMode === 'actual' && view.width && view.height
                      && (ew * scale > availW + 0.5 || eh * scale > availH + 0.5));
    preview.classList.toggle('scroll-mode', needsScroll);
    updateStatus();
  }

  var lastLines = null;
  var lastRenderedCode = null;
  function setStatus(isErr, msg){
    statusEl.textContent = msg;
    statusEl.classList.toggle('err', !!isErr);
  }
  function updateStatus(){
    if (lastLines === null) return;
    var info = 'OK · ' + lastLines + (lastLines === 1 ? ' línea' : ' líneas');
    if (view.width && view.height){
      info += ' · ' + view.width + '×' + view.height + 'px';
      if (displayMode === 'actual') info += ' · 1:1';
      else info += ' · ' + Math.round(lastScale * 100) + '%';
    } else {
      info += ' · ajustar';
    }
    setStatus(false, info);
  }

  function limpiar(txt){
    var t = (txt || '').replace(/\s+/g, ' ').trim();
    t = t.replace(/^This page contains the following errors:?\s*/i, '');
    t = t.replace(/^error on line \d+ at column \d+:?\s*/i, '');
    t = t.replace(/Below is a rendering of the page up to the first error\.?/i, '');
    t = t.trim();
    return t.length > 100 ? t.slice(0, 100) + '…' : (t || 'SVG inválido');
  }

  function render(){
    var code = editor.value.trim();
    if (!code){
      stage.innerHTML = ''; lastLines = null; lastRenderedCode = '';
      setStatus(false, 'vacío'); return;
    }
    if (code === lastRenderedCode && stage.querySelector('svg')){
      lastLines = code.split('\n').length;
      updateStatus();
      return;
    }
    var doc;
    try { doc = new DOMParser().parseFromString(code, 'image/svg+xml'); }
    catch(e){ setStatus(true, 'Error: ' + e.message); return; }
    var perr = doc.querySelector('parsererror');
    if (perr){ setStatus(true, limpiar(perr.textContent)); return; }
    var root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg'){
      setStatus(true, 'La etiqueta raíz debe ser <svg>'); return;
    }
    stage.innerHTML = '';
    stage.appendChild(document.importNode(root, true));
    lastRenderedCode = code;
    lastLines = code.split('\n').length;
    updateStatus();
  }

  var timer = null;
  function scheduleRender(){
    clearTimeout(timer);
    timer = setTimeout(render, 180);
  }

  var dragStartY = 0, startH = 0, dragging = false, dragRaf = 0;
  function fixedH(){
    var headerH = document.querySelector('.app > header').getBoundingClientRect().height;
    var divH = divider.getBoundingClientRect().height;
    var statusH = statusEl.getBoundingClientRect().height;
    return headerH + divH + statusH;
  }
  function clampEditor(){
    var appH = app.getBoundingClientRect().height;
    var avail = appH - fixedH();
    var minPreview = 60, minEditor = 40;
    var maxH = Math.max(minEditor, avail - minPreview);
    var currentH = editorWrap.getBoundingClientRect().height;
    if (currentH > maxH) editorWrap.style.flex = '0 1 ' + maxH + 'px';
    else if (currentH < minEditor) editorWrap.style.flex = '0 1 ' + minEditor + 'px';
  }
  divider.addEventListener('pointerdown', function(e){
    dragging = true; dragStartY = e.clientY;
    startH = editorWrap.getBoundingClientRect().height;
    try { divider.setPointerCapture(e.pointerId); } catch(_){}
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });
  divider.addEventListener('pointermove', function(e){
    if (!dragging || dragRaf) return;
    var clientY = e.clientY;
    dragRaf = requestAnimationFrame(function(){
      dragRaf = 0;
      if (!dragging) return;
      var dy = clientY - dragStartY;
      var h = startH - dy;
      var appH = app.getBoundingClientRect().height;
      var maxH = Math.max(40, appH - fixedH() - 60);
      h = Math.max(40, Math.min(maxH, h));
      editorWrap.style.flex = '0 1 ' + h + 'px';
      if (view.width && view.height) applyView();
    });
  });
  function finDrag(e){
    if (!dragging) return;
    dragging = false;
    document.body.style.userSelect = '';
    try { divider.releasePointerCapture(e.pointerId); } catch(_){}
    applyView();
  }
  divider.addEventListener('pointerup', finDrag);
  divider.addEventListener('pointercancel', finDrag);

  function syncViewport(){
    var vv = window.visualViewport;
    var root = document.documentElement;
    if (vv){
      root.style.setProperty('--app-h', vv.height + 'px');
      root.style.setProperty('--app-y', Math.max(0, vv.offsetTop) + 'px');
    } else {
      root.style.setProperty('--app-h', window.innerHeight + 'px');
      root.style.setProperty('--app-y', '0px');
    }
    requestAnimationFrame(function(){
      clampEditor();
      applyView();
    });
  }
  if (window.visualViewport){
    window.visualViewport.addEventListener('resize', syncViewport);
    window.visualViewport.addEventListener('scroll', syncViewport);
  }
  window.addEventListener('resize', syncViewport);
  window.addEventListener('orientationchange', function(){ setTimeout(syncViewport, 120); });
  if (typeof ResizeObserver !== 'undefined'){
    try {
      var ro = new ResizeObserver(function(){ applyView(); });
      ro.observe(preview);
    } catch(_){}
  }

  function setTheme(t){
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('svg-editor-theme', t); } catch(_){}
    if (window.SVGEditor && window.SVGEditor.refreshTheme) window.SVGEditor.refreshTheme();
  }
  document.getElementById('btnTheme').addEventListener('click', function(){
    var cur = document.documentElement.getAttribute('data-theme') || 'light';
    setTheme(cur === 'dark' ? 'light' : 'dark');
  });

  document.getElementById('btnSave').addEventListener('click', function(){
    editor.blur();
    try {
      localStorage.setItem('svg-editor-content', editor.value);
      saveState();
      toast('Proyecto guardado');
    } catch(e){ toast('No se pudo guardar'); }
  });

  document.getElementById('btnImport').addEventListener('click', function(){
    editor.blur(); fileInput.click();
  });
  fileInput.addEventListener('change', function(e){
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024){
      if (!confirm('El archivo supera 2 MB. ¿Cargar igual?')){ fileInput.value = ''; return; }
    }
    var reader = new FileReader();
    reader.onload = function(){
      editor.value = String(reader.result || '');
      lastRenderedCode = null;
      if (window.SVGEditor) window.SVGEditor.resetDismiss();
      render(); toast('SVG importado');
    };
    reader.onerror = function(){ toast('Error al leer el archivo'); };
    reader.readAsText(file);
    fileInput.value = '';
  });

  function loadManualIfNeeded(){
    if (manualLoaded) return Promise.resolve();
    return fetch('manual.html')
      .then(function(r){
        if (!r.ok) throw new Error('No se pudo cargar manual.html');
        return r.text();
      })
      .then(function(html){
        manualBody.innerHTML = html;
        manualLoaded = true;
      })
      .catch(function(){
        manualBody.innerHTML = '<p>No se pudo cargar el manual externo (requiere servidor HTTP local).</p>';
      });
  }

  document.getElementById('btnManual').addEventListener('click', function(){
    editor.blur();
    manual.classList.add('open');
    manualBody.scrollTop = 0;
    loadManualIfNeeded();
  });
  document.getElementById('btnClose').addEventListener('click', function(){
    manual.classList.remove('open');
  });

  function copyText(text){
    if (navigator.clipboard && window.isSecureContext){
      return navigator.clipboard.writeText(text).then(function(){ return true; }, function(){ return false; });
    }
    return Promise.resolve(false);
  }
  function fallbackCopy(text){
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch(_){}
      document.body.removeChild(ta);
      return ok;
    } catch(e){ return false; }
  }
  function handleCopy(pre){
    var code = pre.querySelector('code') || pre;
    var text = (code.textContent || '').replace(/^\s+|\s+$/g, '');
    if (!text) return;
    copyText(text).then(function(ok){
      if (!ok) ok = fallbackCopy(text);
      if (ok){
        pre.classList.add('copied');
        setTimeout(function(){ pre.classList.remove('copied'); }, 900);
        toast('Copiado al portapapeles');
      } else { toast('No se pudo copiar'); }
    });
  }
  manualBody.addEventListener('click', function(e){
    var pre = e.target.closest('pre');
    if (pre) handleCopy(pre);
  });

  var lastTouch = 0;
  editor.addEventListener('touchend', function(e){
    var now = Date.now();
    if (now - lastTouch < 320) e.preventDefault();
    lastTouch = now;
  }, {passive:false});

  function openSettings(){
    editor.blur();
    inW.value = view.width != null ? view.width : '';
    inH.value = view.height != null ? view.height : '';
    if (window.SVGEditor && window.SVGEditor.refreshTheme) window.SVGEditor.refreshTheme();
    settingsModal.classList.add('open');
  }
  function closeSettings(){ settingsModal.classList.remove('open'); }
  settingsBtn.addEventListener('click', openSettings);
  document.getElementById('btnSettingsClose').addEventListener('click', closeSettings);
  settingsModal.addEventListener('click', function(e){
    if (e.target === settingsModal) closeSettings();
  });

  function readInputsAndApply(){
    var wRaw = inW.value.trim(), hRaw = inH.value.trim();
    var w = wRaw === '' ? null : parseInt(wRaw, 10);
    var h = hRaw === '' ? null : parseInt(hRaw, 10);
    var wOk = w !== null && !isNaN(w) && w >= 1 && w <= 20000;
    var hOk = h !== null && !isNaN(h) && h >= 1 && h <= 20000;
    if (wOk && hOk){ view.width = w; view.height = h; }
    else { view.width = null; view.height = null; }
    saveState(); applyView();
  }
  var inputTimer;
  function scheduleInputs(){ clearTimeout(inputTimer); inputTimer = setTimeout(readInputsAndApply, 350); }
  inW.addEventListener('input', scheduleInputs);
  inH.addEventListener('input', scheduleInputs);
  inW.addEventListener('blur', function(){ clearTimeout(inputTimer); readInputsAndApply(); });
  inH.addEventListener('blur', function(){ clearTimeout(inputTimer); readInputsAndApply(); });
  [inW, inH].forEach(function(inp){
    inp.addEventListener('keydown', function(e){
      if (e.key === 'Enter'){ e.preventDefault(); clearTimeout(inputTimer); readInputsAndApply(); }
    });
  });
  function setPresetActive(){
    document.querySelectorAll('#settingsModal .preset[data-w], #settingsModal .preset[data-fill]').forEach(function(p){
      if (p.dataset.fill === '1'){
        p.classList.toggle('active', !view.width && !view.height);
      } else {
        p.classList.toggle('active',
          Number(view.width) === Number(p.dataset.w) &&
          Number(view.height) === Number(p.dataset.h));
      }
    });
  }
  document.querySelectorAll('#settingsModal .preset[data-w], #settingsModal .preset[data-fill]').forEach(function(btn){
    btn.addEventListener('click', function(){
      if (btn.dataset.fill === '1'){ inW.value = ''; inH.value = ''; }
      else { inW.value = btn.dataset.w; inH.value = btn.dataset.h; }
      clearTimeout(inputTimer); readInputsAndApply(); setPresetActive();
    });
  });
  document.querySelectorAll('.mode-btn[data-mode]').forEach(function(btn){
    btn.addEventListener('click', function(){
      displayMode = btn.dataset.mode === 'actual' ? 'actual' : 'fit';
      document.querySelectorAll('.mode-btn[data-mode]').forEach(function(b){
        b.classList.toggle('active', b === btn);
      });
      saveState(); applyView();
    });
  });
  function syncModeButtons(){
    document.querySelectorAll('.mode-btn[data-mode]').forEach(function(b){
      b.classList.toggle('active', b.dataset.mode === displayMode);
    });
  }

  function getExportDefaultSize(){
    if (view.width && view.height) return { w: view.width, h: view.height };
    var svg = stage.querySelector('svg');
    if (svg){
      if (svg.viewBox && svg.viewBox.baseVal &&
          svg.viewBox.baseVal.width > 0 && svg.viewBox.baseVal.height > 0){
        return { w: Math.round(svg.viewBox.baseVal.width),
                 h: Math.round(svg.viewBox.baseVal.height) };
      }
      var w = parseFloat(svg.getAttribute('width'));
      var h = parseFloat(svg.getAttribute('height'));
      if (w > 0 && h > 0) return { w: Math.round(w), h: Math.round(h) };
    }
    return { w: 300, h: 150 };
  }

  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape'){
      if (settingsModal.classList.contains('open')) closeSettings();
      if (manual.classList.contains('open')) manual.classList.remove('open');
    }
  });

  /* ---------- Init ---------- */
  loadState();
  var saved = null;
  try { saved = localStorage.getItem('svg-editor-content'); } catch(_){}
  editor.value = saved != null ? saved : EJEMPLO;
  inW.value = view.width != null ? view.width : '';
  inH.value = view.height != null ? view.height : '';
  setPresetActive();
  syncModeButtons();

  syncViewport();
  render();
  applyView();
  setTimeout(function(){ syncViewport(); }, 60);
  setTimeout(function(){ syncViewport(); }, 300);

  window.SVGRenderer = {
    scheduleRender: scheduleRender,
    toast: toast,
    getExportDefaultSize: getExportDefaultSize
  };
})();