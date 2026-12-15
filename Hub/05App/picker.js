(function(){
  "use strict";

  function hsvToRgb(h, s, v){
    h = ((h % 360) + 360) % 360;
    s = Math.max(0, Math.min(100, s)) / 100;
    v = Math.max(0, Math.min(100, v)) / 100;
    var c = v * s;
    var x = c * (1 - Math.abs((h / 60) % 2 - 1));
    var m = v - c;
    var r = 0, g = 0, b = 0;
    if (h < 60){ r = c; g = x; }
    else if (h < 120){ r = x; g = c; }
    else if (h < 180){ g = c; b = x; }
    else if (h < 240){ g = x; b = c; }
    else if (h < 300){ r = x; b = c; }
    else { r = c; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  }

  function hex2(n){
    var s = Math.max(0, Math.min(255, Math.round(n))).toString(16);
    return s.length === 1 ? '0' + s : s;
  }

  function hsvaToHex(h, s, v, a){
    var rgb = hsvToRgb(h, s, v);
    var base = '#' + hex2(rgb.r) + hex2(rgb.g) + hex2(rgb.b);
    return a < 100 ? base + hex2((a / 100) * 255) : base;
  }

  function parseHexToHsva(str){
    str = (str || '').trim().replace(/^#/, '');
    if (str.length === 3){
      str = str[0]+str[0]+str[1]+str[1]+str[2]+str[2];
    } else if (str.length === 4){
      str = str[0]+str[0]+str[1]+str[1]+str[2]+str[2]+str[3]+str[3];
    }
    if ((str.length !== 6 && str.length !== 8) || !/^[0-9a-fA-F]+$/.test(str)) return null;
    var r = parseInt(str.slice(0,2), 16) / 255;
    var g = parseInt(str.slice(2,4), 16) / 255;
    var b = parseInt(str.slice(4,6), 16) / 255;
    var a = str.length === 8 ? Math.round((parseInt(str.slice(6,8), 16) / 255) * 100) : 100;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    var h = 0, s = max === 0 ? 0 : (d / max) * 100, v = max * 100;
    if (d !== 0){
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    return { h: Math.round(h) % 360, s: Math.round(s), v: Math.round(v), a: a };
  }

  function createAsepritePicker(mountEl, onChange){
    mountEl.innerHTML =
      '<div class="ase-picker">' +
        '<div class="ase-top">' +
          '<div class="ase-sv-wrap">' +
            '<canvas class="ase-sv-canvas" width="140" height="88"></canvas>' +
            '<div class="ase-cursor"></div>' +
          '</div>' +
          '<div class="ase-bars">' +
            '<div class="ase-bar-row">' +
              '<span class="ase-bar-lbl">H</span>' +
              '<div class="ase-track hue-track"><canvas width="160" height="14"></canvas><div class="ase-thumb"></div></div>' +
            '</div>' +
            '<div class="ase-bar-row">' +
              '<span class="ase-bar-lbl">A</span>' +
              '<div class="ase-track checker-bg alpha-track"><div class="ase-alpha-grad"></div><div class="ase-thumb"></div></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ase-bottom">' +
          '<div class="ase-preview-box checker-bg"><div class="ase-preview-fill"></div></div>' +
          '<span class="ase-hex">#ff0000</span>' +
          '<button type="button" class="ase-bn" data-bn="w" title="Blanco">B</button>' +
          '<button type="button" class="ase-bn" data-bn="b" title="Negro">N</button>' +
        '</div>' +
      '</div>';

    var state = { h: 0, s: 100, v: 100, a: 100 };
    var drawnHue = -1;

    var svWrap = mountEl.querySelector('.ase-sv-wrap');
    var svCanvas = mountEl.querySelector('.ase-sv-canvas');
    var svCtx = svCanvas.getContext('2d');
    var svCursor = mountEl.querySelector('.ase-cursor');

    var hueTrack = mountEl.querySelector('.hue-track');
    var hueCanvas = hueTrack.querySelector('canvas');
    var hueCtx = hueCanvas.getContext('2d');
    var hueThumb = hueTrack.querySelector('.ase-thumb');

    var alphaTrack = mountEl.querySelector('.alpha-track');
    var alphaGradEl = alphaTrack.querySelector('.ase-alpha-grad');
    var alphaThumb = alphaTrack.querySelector('.ase-thumb');

    var previewFill = mountEl.querySelector('.ase-preview-fill');
    var hexEl = mountEl.querySelector('.ase-hex');

    // Barra Hue dibujada una única vez
    (function drawHueOnce(){
      var w = hueCanvas.width, h = hueCanvas.height;
      var grad = hueCtx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#ff0000');
      grad.addColorStop(1/6, '#ffff00');
      grad.addColorStop(2/6, '#00ff00');
      grad.addColorStop(3/6, '#00ffff');
      grad.addColorStop(4/6, '#0000ff');
      grad.addColorStop(5/6, '#ff00ff');
      grad.addColorStop(1, '#ff0000');
      hueCtx.fillStyle = grad;
      hueCtx.fillRect(0, 0, w, h);
    })();

    function drawSVIfNeeded(){
      if (drawnHue === state.h) return;
      drawnHue = state.h;
      var w = svCanvas.width, h = svCanvas.height;
      var hueRgb = hsvToRgb(state.h, 100, 100);
      svCtx.fillStyle = 'rgb(' + hueRgb.r + ',' + hueRgb.g + ',' + hueRgb.b + ')';
      svCtx.fillRect(0, 0, w, h);

      var wGrad = svCtx.createLinearGradient(0, 0, w, 0);
      wGrad.addColorStop(0, 'rgba(255,255,255,1)');
      wGrad.addColorStop(1, 'rgba(255,255,255,0)');
      svCtx.fillStyle = wGrad;
      svCtx.fillRect(0, 0, w, h);

      var bGrad = svCtx.createLinearGradient(0, 0, 0, h);
      bGrad.addColorStop(0, 'rgba(0,0,0,0)');
      bGrad.addColorStop(1, 'rgba(0,0,0,1)');
      svCtx.fillStyle = bGrad;
      svCtx.fillRect(0, 0, w, h);
    }

    function syncVisuals(emit){
      drawSVIfNeeded();
      svCursor.style.left = state.s + '%';
      svCursor.style.top = (100 - state.v) + '%';
      hueThumb.style.left = ((state.h / 360) * 100) + '%';
      alphaThumb.style.left = state.a + '%';

      var rgb = hsvToRgb(state.h, state.s, state.v);
      alphaGradEl.style.background =
        'linear-gradient(to right, rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',0), rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',1))';
      previewFill.style.background =
        'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + (state.a / 100) + ')';

      var hex = hsvaToHex(state.h, state.s, state.v, state.a);
      hexEl.textContent = hex;
      if (emit && onChange) onChange(hex);
    }

    function bindDrag(el, onMove){
      var active = false;
      function update(e){
        var r = el.getBoundingClientRect();
        var x = Math.max(0, Math.min(r.width, e.clientX - r.left));
        var y = Math.max(0, Math.min(r.height, e.clientY - r.top));
        onMove(x / Math.max(1, r.width), y / Math.max(1, r.height));
      }
      el.addEventListener('pointerdown', function(e){
        e.preventDefault();
        active = true;
        try { el.setPointerCapture(e.pointerId); } catch(_){}
        update(e);
      });
      el.addEventListener('pointermove', function(e){
        if (active) update(e);
      });
      function end(e){
        if (!active) return;
        active = false;
        try { el.releasePointerCapture(e.pointerId); } catch(_){}
      }
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    }

    bindDrag(svWrap, function(nx, ny){
      state.s = Math.round(nx * 100);
      state.v = Math.round((1 - ny) * 100);
      syncVisuals(true);
    });
    bindDrag(hueTrack, function(nx){
      state.h = Math.min(359, Math.round(nx * 360));
      syncVisuals(true);
    });
    bindDrag(alphaTrack, function(nx){
      state.a = Math.round(nx * 100);
      syncVisuals(true);
    });

    mountEl.querySelectorAll('.ase-bn').forEach(function(btn){
      btn.addEventListener('pointerdown', function(e){
        e.preventDefault();
        state.s = 0;
        state.v = btn.dataset.bn === 'w' ? 100 : 0;
        if (state.a === 0) state.a = 100;
        syncVisuals(true);
      });
    });

    syncVisuals(false);

    return {
      setHex: function(hex){
        var parsed = parseHexToHsva(hex);
        if (parsed){
          state = parsed;
          syncVisuals(false);
        }
      },
      getHex: function(){
        return hsvaToHex(state.h, state.s, state.v, state.a);
      }
    };
  }

  window.SVGPicker = {
    create: createAsepritePicker,
    hsvToRgb: hsvToRgb,
    hsvaToHex: hsvaToHex,
    parseHexToHsva: parseHexToHsva
  };
})();