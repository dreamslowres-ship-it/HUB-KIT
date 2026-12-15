(function(){
  "use strict";

  var editor = document.getElementById('editor');
  var hlLines = document.getElementById('hlLines');
  var colorBar = document.getElementById('colorBar');
  var colorPickerPanel = document.getElementById('colorPickerPanel');
  var colorPickerMount = document.getElementById('colorPickerMount');
  var cbSwatchBtn = document.getElementById('cbSwatchBtn');
  var cbSwatch = document.getElementById('cbSwatch');
  var cbHex = document.getElementById('cbHex');
  var cbInput = document.getElementById('cbInput');
  var cbToggle = document.getElementById('cbToggle');
  var cbClose = document.getElementById('cbClose');

  var chkHashPicker = document.getElementById('chkHashPicker');
  var colorGrid = document.getElementById('colorGrid');
  var btnResetColors = document.getElementById('btnResetColors');
  var miniPickerModal = document.getElementById('miniPickerModal');
  var mpTitle = document.getElementById('mpTitle');
  var mpClose = document.getElementById('mpClose');
  var mpApply = document.getElementById('mpApply');
  var modalPickerMount = document.getElementById('modalPickerMount');

  /* ============================================================
     1. RESALTADO DE SINTAXIS INCREMENTAL (MÁQUINA DE ESTADOS)
     ============================================================ */
  var ST_TEXT = 0, ST_COMMENT = 1, ST_TAG = 2, ST_DQ = 3, ST_SQ = 4;
  var MAX_LINE_HL = 12000;
  var MAX_CACHE_ENTRIES = 4000;

  var lineCache = Object.create(null);
  var lineCacheSize = 0;
  var renderedRows = [];
  var hlTimer = null;
  var hlRaf = 0;

  function esc(s){
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function isNameStart(c){
    return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 58;
  }
  function isNameChar(c){
    return isNameStart(c) || (c >= 48 && c <= 57) || c === 45 || c === 46;
  }
  function isDigit(c){ return c >= 48 && c <= 57; }
  function isSpace(c){ return c === 32 || c === 9 || c === 13; }

  function formatTextChunk(chunk){
    var out = '', len = chunk.length, i = 0, plainStart = 0;
    while (i < len){
      var c = chunk.charCodeAt(i);
      if (isDigit(c) && (i === 0 || !isNameChar(chunk.charCodeAt(i - 1)))){
        var j = i + 1;
        while (j < len && isDigit(chunk.charCodeAt(j))) j++;
        if (j + 1 < len && chunk.charCodeAt(j) === 46 && isDigit(chunk.charCodeAt(j + 1))){
          j++;
          while (j < len && isDigit(chunk.charCodeAt(j))) j++;
        }
        if (j === len || !isNameChar(chunk.charCodeAt(j))){
          if (i > plainStart) out += esc(chunk.slice(plainStart, i));
          out += '<span class="hl-num">' + chunk.slice(i, j) + '</span>';
          i = j;
          plainStart = i;
          continue;
        }
      }
      i++;
    }
    if (plainStart < len) out += esc(chunk.slice(plainStart));
    return out;
  }

  function tokenizeLine(line, startState){
    if (!line) return { html: '<br>', outState: startState };

    var cacheKey = startState + '\0' + line;
    var cached = lineCache[cacheKey];
    if (cached !== undefined) return cached;

    if (line.length > MAX_LINE_HL){
      var fastOut = startState;
      if (startState === ST_COMMENT && line.indexOf('-->') !== -1) fastOut = ST_TEXT;
      return { html: esc(line), outState: fastOut };
    }

    var len = line.length;
    var i = 0;
    var st = startState;
    var out = '';

    while (i < len){
      if (st === ST_COMMENT){
        var cEnd = line.indexOf('-->', i);
        if (cEnd === -1){
          out += '<span class="hl-comment">' + esc(line.slice(i)) + '</span>';
          i = len;
        } else {
          out += '<span class="hl-comment">' + esc(line.slice(i, cEnd + 3)) + '</span>';
          i = cEnd + 3;
          st = ST_TEXT;
        }
      } else if (st === ST_DQ){
        var qEnd = line.indexOf('"', i);
        if (qEnd === -1){
          out += '<span class="hl-val">' + esc(line.slice(i)) + '</span>';
          i = len;
        } else {
          out += '<span class="hl-val">' + esc(line.slice(i, qEnd + 1)) + '</span>';
          i = qEnd + 1;
          st = ST_TAG;
        }
      } else if (st === ST_SQ){
        var sqEnd = line.indexOf("'", i);
        if (sqEnd === -1){
          out += '<span class="hl-val">' + esc(line.slice(i)) + '</span>';
          i = len;
        } else {
          out += '<span class="hl-val">' + esc(line.slice(i, sqEnd + 1)) + '</span>';
          i = sqEnd + 1;
          st = ST_TAG;
        }
      } else if (st === ST_TEXT){
        var lt = line.indexOf('<', i);
        if (lt === -1){
          out += formatTextChunk(line.slice(i));
          i = len;
        } else {
          if (lt > i) out += formatTextChunk(line.slice(i, lt));
          if (line.startsWith('<!--', lt)){
            i = lt;
            st = ST_COMMENT;
          } else {
            var pLen = 1;
            var ch1 = lt + 1 < len ? line.charCodeAt(lt + 1) : 0;
            if (ch1 === 47 || ch1 === 63 || ch1 === 33) pLen = 2;
            var nameStart = lt + pLen;
            if (nameStart < len && isNameStart(line.charCodeAt(nameStart))){
              var nEnd = nameStart + 1;
              while (nEnd < len && isNameChar(line.charCodeAt(nEnd))) nEnd++;
              out += '<span class="hl-punct">' + esc(line.slice(lt, nameStart)) + '</span>' +
                     '<span class="hl-tag">' + esc(line.slice(nameStart, nEnd)) + '</span>';
              i = nEnd;
              st = ST_TAG;
            } else {
              out += '<span class="hl-punct">&lt;</span>';
              i = lt + 1;
            }
          }
        }
      } else {
        var ch = line.charCodeAt(i);
        if (isSpace(ch)){
          var ws = i + 1;
          while (ws < len && isSpace(line.charCodeAt(ws))) ws++;
          out += line.slice(i, ws);
          i = ws;
        } else if (ch === 34){
          var dClose = line.indexOf('"', i + 1);
          if (dClose === -1){
            out += '<span class="hl-val">' + esc(line.slice(i)) + '</span>';
            i = len;
            st = ST_DQ;
          } else {
            out += '<span class="hl-val">' + esc(line.slice(i, dClose + 1)) + '</span>';
            i = dClose + 1;
          }
        } else if (ch === 39){
          var sClose = line.indexOf("'", i + 1);
          if (sClose === -1){
            out += '<span class="hl-val">' + esc(line.slice(i)) + '</span>';
            i = len;
            st = ST_SQ;
          } else {
            out += '<span class="hl-val">' + esc(line.slice(i, sClose + 1)) + '</span>';
            i = sClose + 1;
          }
        } else if ((ch === 47 || ch === 63) && i + 1 < len && line.charCodeAt(i + 1) === 62){
          out += '<span class="hl-punct">' + (ch === 47 ? '/&gt;' : '?&gt;') + '</span>';
          i += 2;
          st = ST_TEXT;
        } else if (ch === 62){
          out += '<span class="hl-punct">&gt;</span>';
          i += 1;
          st = ST_TEXT;
        } else if (ch === 61){
          out += '<span class="hl-punct">=</span>';
          i += 1;
        } else if (isNameStart(ch)){
          var aEnd = i + 1;
          while (aEnd < len && isNameChar(line.charCodeAt(aEnd))) aEnd++;
          var look = aEnd;
          while (look < len && isSpace(line.charCodeAt(look))) look++;
          if (look < len && line.charCodeAt(look) === 61){
            out += '<span class="hl-attr">' + esc(line.slice(i, aEnd)) + '</span>';
            if (look > aEnd) out += line.slice(aEnd, look);
            out += '<span class="hl-punct">=</span>';
            i = look + 1;
          } else {
            out += '<span class="hl-attr">' + esc(line.slice(i, aEnd)) + '</span>';
            i = aEnd;
          }
        } else {
          out += esc(line.charAt(i));
          i += 1;
        }
      }
    }

    var res = { html: out || '<br>', outState: st };
    if (lineCacheSize >= MAX_CACHE_ENTRIES){
      lineCache = Object.create(null);
      lineCacheSize = 0;
    }
    lineCache[cacheKey] = res;
    lineCacheSize++;
    return res;
  }

  function updateHighlight(){
    hlRaf = 0;
    var lines = editor.value.split('\n');
    var count = lines.length;
    var nodes = hlLines.children;
    var st = ST_TEXT;
    var frag = null;

    if (nodes.length > count){
      while (hlLines.children.length > count){
        hlLines.removeChild(hlLines.lastChild);
      }
      renderedRows.length = count;
    }

    for (var i = 0; i < count; i++){
      var text = lines[i];
      var prev = renderedRows[i];
      if (prev && prev.text === text && prev.inState === st && nodes[i]){
        st = prev.outState;
        continue;
      }

      var tok = tokenizeLine(text, st);
      renderedRows[i] = { text: text, inState: st, outState: tok.outState, html: tok.html };

      if (nodes[i]){
        nodes[i].innerHTML = tok.html;
      } else {
        var div = document.createElement('div');
        div.className = 'hl-line';
        div.innerHTML = tok.html;
        if (!frag) frag = document.createDocumentFragment();
        frag.appendChild(div);
      }
      st = tok.outState;
    }

    if (frag) hlLines.appendChild(frag);
    syncHighlightWidth();
  }

  function scheduleHighlight(immediate){
    if (immediate){
      clearTimeout(hlTimer);
      if (!hlRaf) hlRaf = requestAnimationFrame(updateHighlight);
      return;
    }
    clearTimeout(hlTimer);
    if (editor.value.length < 6000){
      if (!hlRaf) hlRaf = requestAnimationFrame(updateHighlight);
    } else {
      hlTimer = setTimeout(function(){
        if (!hlRaf) hlRaf = requestAnimationFrame(updateHighlight);
      }, 45);
    }
  }

  function syncScroll(){
    hlLines.style.transform = 'translate3d(' + (-editor.scrollLeft) + 'px,' + (-editor.scrollTop) + 'px,0)';
  }

  function syncHighlightWidth(){
    var w = editor.clientWidth;
    if (w > 0) hlLines.style.width = w + 'px';
  }

  editor.addEventListener('scroll', syncScroll, { passive: true });
  if (typeof ResizeObserver !== 'undefined'){
    try {
      new ResizeObserver(function(){
        syncHighlightWidth();
        syncScroll();
      }).observe(editor);
    } catch(_){}
  }

  /* ============================================================
     2. COLOR BAR INTELIGENTE + PANEL ASEPRITE
     ============================================================ */
  var activeHex = null;
  var dismissedKey = null;
  var hashPickerEnabled = true;
  var pickerExpanded = false;
  var interactingWithPicker = false;

  try {
    if (localStorage.getItem('svg-editor-hash-picker') === '0') hashPickerEnabled = false;
  } catch(_){}
  if (chkHashPicker){
    chkHashPicker.checked = hashPickerEnabled;
    chkHashPicker.addEventListener('change', function(){
      hashPickerEnabled = chkHashPicker.checked;
      try { localStorage.setItem('svg-editor-hash-picker', hashPickerEnabled ? '1' : '0'); } catch(_){}
    });
  }

  var barPicker = window.SVGPicker.create(colorPickerMount, function(hex){
    commitHex(hex, true);
  });

  function isHexStopChar(ch){
    if (!ch) return true;
    return /["'`<>;:=,()\[\]{}\s\\\/|&?!@$%^&*+~]/.test(ch);
  }
  function isHexChar(ch){ return /^[0-9a-fA-F]$/.test(ch); }

  function toHex6(raw){
    var m = raw.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
    if (!m) return null;
    var h = m[1];
    if (h.length === 3 || h.length === 4){
      return '#' + h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    }
    return '#' + h.slice(0, 6);
  }

  function isInsideUrlRef(text, hashIdx){
    var before = text.slice(Math.max(0, hashIdx - 12), hashIdx).toLowerCase();
    return /url\s*\(\s*['"]?$/.test(before);
  }

  function findHexToken(text, caret, allowHashStub){
    if (typeof caret !== 'number' || caret < 0 || !text) return null;
    var probes = caret > 0 ? [caret, caret - 1] : [caret];

    for (var p = 0; p < probes.length; p++){
      var idx = probes[p];
      if (idx < 0 || idx >= text.length) continue;

      var left = idx;
      var foundHash = false;
      while (left >= 0){
        var ch = text[left];
        if (ch === '#'){ foundHash = true; break; }
        if (isHexStopChar(ch) || !isHexChar(ch)) break;
        left--;
      }

      if (!foundHash || left < 0) continue;
      if (isInsideUrlRef(text, left)) continue;
      if (left > 0 && !isHexStopChar(text[left - 1])) continue;

      var right = left + 1;
      while (right < text.length && isHexChar(text[right])) right++;

      var raw = text.slice(left, right);
      var hex6 = toHex6(raw);

      if (!hex6 && allowHashStub && hashPickerEnabled && (right - left) <= 3){
        var prevCh = left > 0 ? text[left - 1] : '';
        if ((prevCh === '"' || prevCh === "'" || prevCh === ':' || prevCh === ',' || /\s/.test(prevCh)) && caret >= left && caret <= right){
          return { start: left, end: right, raw: raw, hex6: '#ffffff', isStub: true };
        }
      }

      if (hex6 && caret >= left && caret <= right){
        return { start: left, end: right, raw: raw, hex6: hex6, isStub: false };
      }
    }
    return null;
  }

  function tokenKey(tok){
    return tok.start + ':' + tok.end + ':' + tok.raw.toLowerCase();
  }

  function setPickerExpanded(open){
    pickerExpanded = !!open;
    colorPickerPanel.hidden = !pickerExpanded;
    cbToggle.setAttribute('aria-expanded', pickerExpanded ? 'true' : 'false');
    if (pickerExpanded && activeHex && !activeHex.isStub){
      barPicker.setHex(activeHex.raw);
    }
  }

  function closeColorBar(rememberDismiss){
    if (rememberDismiss && activeHex){
      dismissedKey = tokenKey(activeHex);
    }
    activeHex = null;
    setPickerExpanded(false);
    colorBar.hidden = true;
  }

  function updateColorBar(fromInput){
    if (!interactingWithPicker && document.activeElement !== editor && !colorBar.contains(document.activeElement)){
      closeColorBar(false);
      return;
    }

    var tok = findHexToken(editor.value, editor.selectionStart, !!fromInput);
    if (!tok){
      dismissedKey = null;
      closeColorBar(false);
      return;
    }

    var key = tokenKey(tok);
    if (dismissedKey === key) return;

    activeHex = tok;
    cbSwatch.style.background = tok.isStub ? barPicker.getHex() : tok.raw;
    cbHex.textContent = tok.isStub ? '#' : tok.raw;
    if (document.activeElement !== cbInput){
      cbInput.value = tok.isStub ? '#' : tok.raw;
    }
    if (!tok.isStub) barPicker.setHex(tok.raw);
    colorBar.hidden = false;

    if (fromInput && tok.isStub && tok.raw === '#' && hashPickerEnabled){
      setPickerExpanded(true);
    }
  }

  function commitHex(nextHex, fromPicker){
    if (!activeHex) return;
    var val = nextHex.trim();
    if (!val.startsWith('#')) val = '#' + val;
    if (!/^#[0-9a-fA-F]{3,8}$/.test(val)) return;

    var before = editor.value.slice(0, activeHex.start);
    var after = editor.value.slice(activeHex.end);
    editor.value = before + val + after;

    activeHex.end = activeHex.start + val.length;
    activeHex.raw = val;
    activeHex.isStub = false;
    var h6 = toHex6(val);
    if (h6) activeHex.hex6 = h6;

    if (document.activeElement === editor || fromPicker){
      editor.selectionStart = editor.selectionEnd = activeHex.end;
    }

    cbSwatch.style.background = val;
    cbHex.textContent = val;
    if (document.activeElement !== cbInput) cbInput.value = val;
    if (!fromPicker && pickerExpanded) barPicker.setHex(val);

    dismissedKey = null;
    scheduleHighlight(true);
    if (window.SVGRenderer && typeof window.SVGRenderer.scheduleRender === 'function'){
      window.SVGRenderer.scheduleRender();
    }
  }

  colorPickerPanel.addEventListener('pointerdown', function(e){
    interactingWithPicker = true;
    e.preventDefault();
  });
  window.addEventListener('pointerup', function(){ interactingWithPicker = false; });
  window.addEventListener('pointercancel', function(){ interactingWithPicker = false; });

  function togglePanelHandler(e){
    e.preventDefault();
    if (!activeHex) return;
    setPickerExpanded(!pickerExpanded);
  }
  cbSwatchBtn.addEventListener('pointerdown', togglePanelHandler);
  cbToggle.addEventListener('pointerdown', togglePanelHandler);

  cbClose.addEventListener('pointerdown', function(e){
    e.preventDefault();
    closeColorBar(true);
    editor.focus();
  });

  cbInput.addEventListener('input', function(){
    var v = cbInput.value.trim();
    if (/^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)){
      commitHex(v, false);
    } else if (/^#[0-9a-fA-F]{0,8}$/.test(v)){
      cbHex.textContent = v;
    }
  });

  /* ============================================================
     3. COLORES DE SINTAXIS PERSONALIZABLES (AJUSTES)
     ============================================================ */
  var SYNTAX_TOKENS = [
    { label: 'Etiqueta',   varName: '--hl-tag' },
    { label: 'Atributo',   varName: '--hl-attr-name' },
    { label: 'Valor',      varName: '--hl-attr-value' },
    { label: 'Puntuación', varName: '--hl-punctuation' },
    { label: 'Comentario', varName: '--hl-comment' },
    { label: 'Número',     varName: '--hl-number' }
  ];

  var mpCallback = null;
  var modalPicker = window.SVGPicker.create(modalPickerMount, null);

  function getCurrentCssColor(varName){
    return getComputedStyle(document.documentElement).getPropertyValue(varName).trim() || '#000000';
  }
  function applyColorOverrides(){
    try {
      var saved = JSON.parse(localStorage.getItem('svg-editor-colors') || '{}');
      Object.keys(saved).forEach(function(k){
        if (saved[k]) document.documentElement.style.setProperty(k, saved[k]);
      });
    } catch(_){}
  }
  function saveColorOverride(varName, color){
    try {
      var saved = JSON.parse(localStorage.getItem('svg-editor-colors') || '{}');
      saved[varName] = color;
      localStorage.setItem('svg-editor-colors', JSON.stringify(saved));
    } catch(_){}
  }

  function openMiniColorPicker(label, initialHex, onSelect){
    mpTitle.textContent = label;
    mpCallback = onSelect;
    modalPicker.setHex(initialHex);
    miniPickerModal.classList.add('open');
  }

  function buildColorGrid(){
    if (!colorGrid) return;
    colorGrid.innerHTML = '';
    SYNTAX_TOKENS.forEach(function(t){
      var item = document.createElement('div');
      item.className = 'color-item';
      var label = document.createElement('span');
      label.textContent = t.label;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-chip-btn';
      btn.style.background = getCurrentCssColor(t.varName);
      btn.addEventListener('click', function(){
        openMiniColorPicker(t.label, getCurrentCssColor(t.varName), function(newHex){
          document.documentElement.style.setProperty(t.varName, newHex);
          saveColorOverride(t.varName, newHex);
          btn.style.background = newHex;
        });
      });
      item.appendChild(label);
      item.appendChild(btn);
      colorGrid.appendChild(item);
    });
  }

  if (mpApply){
    mpApply.addEventListener('click', function(){
      if (mpCallback) mpCallback(modalPicker.getHex());
      miniPickerModal.classList.remove('open');
    });
  }
  if (mpClose){
    mpClose.addEventListener('click', function(){ miniPickerModal.classList.remove('open'); });
  }
  if (miniPickerModal){
    miniPickerModal.addEventListener('click', function(e){
      if (e.target === miniPickerModal) miniPickerModal.classList.remove('open');
    });
  }
  if (btnResetColors){
    btnResetColors.addEventListener('click', function(){
      try { localStorage.removeItem('svg-editor-colors'); } catch(_){}
      SYNTAX_TOKENS.forEach(function(t){ document.documentElement.style.removeProperty(t.varName); });
      buildColorGrid();
      if (window.SVGRenderer && window.SVGRenderer.toast) window.SVGRenderer.toast('Colores restablecidos');
    });
  }

  /* ============================================================
     4. EVENTOS DEL EDITOR
     ============================================================ */
  editor.addEventListener('input', function(){
    dismissedKey = null;
    scheduleHighlight(false);
    if (window.SVGRenderer && typeof window.SVGRenderer.scheduleRender === 'function'){
      window.SVGRenderer.scheduleRender();
    }
    updateColorBar(true);
  });

  editor.addEventListener('click', function(){ updateColorBar(false); });
  editor.addEventListener('keyup', function(e){
    if (e.key && (e.key.indexOf('Arrow') === 0 || e.key === 'Home' || e.key === 'End')){
      updateColorBar(false);
    }
  });

  editor.addEventListener('keydown', function(e){
    if (e.key === 'Tab'){
      e.preventDefault();
      var s = editor.selectionStart, en = editor.selectionEnd;
      editor.value = editor.value.slice(0, s) + '  ' + editor.value.slice(en);
      editor.selectionStart = editor.selectionEnd = s + 2;
      dismissedKey = null;
      scheduleHighlight(true);
      if (window.SVGRenderer && typeof window.SVGRenderer.scheduleRender === 'function'){
        window.SVGRenderer.scheduleRender();
      }
      updateColorBar(false);
    }
  });

  editor.addEventListener('blur', function(){
    setTimeout(function(){
      if (!interactingWithPicker && !colorBar.contains(document.activeElement)){
        closeColorBar(false);
      }
    }, 80);
  });

  applyColorOverrides();
  buildColorGrid();
  updateHighlight();
  syncScroll();

  window.SVGEditor = {
    refreshHighlight: function(){
      scheduleHighlight(true);
      syncScroll();
    },
    refreshTheme: function(){
      buildColorGrid();
    },
    resetDismiss: function(){
      dismissedKey = null;
      closeColorBar(false);
      scheduleHighlight(true);
    }
  };
})();