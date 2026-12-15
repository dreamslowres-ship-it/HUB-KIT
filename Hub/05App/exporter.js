(function(){
  "use strict";

  var editor = document.getElementById('editor');
  var stage = document.getElementById('stage');
  var exportModal = document.getElementById('exportModal');
  var exportBtn = document.getElementById('btnDownload');
  var expW = document.getElementById('expW');
  var expH = document.getElementById('expH');
  var webpQuality = document.getElementById('webpQuality');
  var webpQualityVal = document.getElementById('webpQualityVal');
  var gifColors = document.getElementById('gifColors');
  var gifColorsVal = document.getElementById('gifColorsVal');
  var gifDuration = document.getElementById('gifDuration');
  var gifDurationVal = document.getElementById('gifDurationVal');
  var btnExportDo = document.getElementById('btnExportDo');
  var exportProgress = document.getElementById('exportProgress');
  var exportProgressFill = document.getElementById('exportProgressFill');
  var exportStatus = document.getElementById('exportStatus');

  var currentFormat = 'svg';
  var currentExporting = false;
  var gifFps = 10;

  function notify(msg){
    if (window.SVGRenderer && window.SVGRenderer.toast) window.SVGRenderer.toast(msg);
  }

  function getDefaultSize(){
    if (window.SVGRenderer && window.SVGRenderer.getExportDefaultSize){
      return window.SVGRenderer.getExportDefaultSize();
    }
    return { w: 300, h: 150 };
  }

  function getCurrentSVGString(){
    var svg = stage.querySelector('svg');
    if (!svg) return null;
    if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return new XMLSerializer().serializeToString(svg);
  }

  function detectAnimation(svgString){
    return /<animate|<animateTransform|<animateMotion|<set[\s>]|@keyframes/i.test(svgString);
  }

  function downloadBlob(blob, filename){
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
  }

  function rasterizeSVG(svgString, w, h){
    return new Promise(function(resolve, reject){
      var doc;
      try { doc = new DOMParser().parseFromString(svgString, 'image/svg+xml'); }
      catch(e){ return reject(e); }
      if (doc.querySelector('parsererror')) return reject(new Error('SVG inválido'));
      var svg = doc.documentElement;
      svg.setAttribute('width', w);
      svg.setAttribute('height', h);
      var xml = new XMLSerializer().serializeToString(svg);
      var blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function(){
        try {
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          resolve(canvas);
        } catch(err){ URL.revokeObjectURL(url); reject(err); }
      };
      img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('No se pudo cargar el SVG')); };
      img.src = url;
    });
  }

  async function captureAnimatedFrames(svgString, w, h, fps, totalFrames){
    var doc = new DOMParser().parseFromString(svgString, 'image/svg+xml');
    if (doc.querySelector('parsererror')) throw new Error('SVG inválido');
    var svg = doc.documentElement;
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);
    var blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);

    var container = document.createElement('div');
    container.style.cssText =
      'position:fixed;left:0;top:0;width:' + w + 'px;height:' + h + 'px;' +
      'opacity:0.01;pointer-events:none;z-index:-1;overflow:hidden;';
    var img = new Image();
    container.appendChild(img);
    document.body.appendChild(container);

    try {
      await new Promise(function(resolve, reject){
        img.onload = resolve;
        img.onerror = function(){ reject(new Error('No se pudo cargar el SVG animado')); };
        img.src = url;
      });

      await new Promise(function(r){ setTimeout(r, 200); });

      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      var ctx = canvas.getContext('2d');
      var frames = [];
      var frameInterval = 1000 / fps;
      var startTime = performance.now();

      for (var i = 0; i < totalFrames; i++){
        var wait = (startTime + i * frameInterval) - performance.now();
        if (wait > 0) await new Promise(function(r){ setTimeout(r, wait); });
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        frames.push(ctx.getImageData(0, 0, w, h));
        updateProgress(0.1 + (i + 1) / totalFrames * 0.5);
      }
      return frames;
    } finally {
      document.body.removeChild(container);
      URL.revokeObjectURL(url);
    }
  }

  function medianCutPalette(pixels, maxColors){
    var hist = Object.create(null);
    for (var i = 0; i < pixels.length; i += 4){
      if (pixels[i + 3] < 128) continue;
      var key = ((pixels[i] >> 3) << 10) | ((pixels[i + 1] >> 3) << 5) | (pixels[i + 2] >> 3);
      hist[key] = (hist[key] || 0) + 1;
    }
    var colors = [];
    for (var k in hist){
      var n = parseInt(k, 10);
      colors.push([((n >> 10) & 31) << 3, ((n >> 5) & 31) << 3, (n & 31) << 3, hist[k]]);
    }
    if (colors.length === 0) return [[0, 0, 0]];
    if (colors.length <= maxColors) return colors.map(function(c){ return [c[0], c[1], c[2]]; });

    var boxes = [colors];
    while (boxes.length < maxColors){
      var bigIdx = -1, bigRange = -1;
      for (var bi = 0; bi < boxes.length; bi++){
        if (boxes[bi].length < 2) continue;
        var rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
        for (var j = 0; j < boxes[bi].length; j++){
          var c = boxes[bi][j];
          if (c[0] < rMin) rMin = c[0]; if (c[0] > rMax) rMax = c[0];
          if (c[1] < gMin) gMin = c[1]; if (c[1] > gMax) gMax = c[1];
          if (c[2] < bMin) bMin = c[2]; if (c[2] > bMax) bMax = c[2];
        }
        var range = Math.max(rMax - rMin, gMax - gMin, bMax - bMin);
        if (range > bigRange){ bigRange = range; bigIdx = bi; }
      }
      if (bigIdx < 0 || bigRange <= 0) break;

      var box = boxes[bigIdx];
      var rMin2 = 255, rMax2 = 0, gMin2 = 255, gMax2 = 0, bMin2 = 255, bMax2 = 0;
      for (var j2 = 0; j2 < box.length; j2++){
        var c2 = box[j2];
        if (c2[0] < rMin2) rMin2 = c2[0]; if (c2[0] > rMax2) rMax2 = c2[0];
        if (c2[1] < gMin2) gMin2 = c2[1]; if (c2[1] > gMax2) gMax2 = c2[1];
        if (c2[2] < bMin2) bMin2 = c2[2]; if (c2[2] > bMax2) bMax2 = c2[2];
      }
      var ch = (gMax2 - gMin2) > (rMax2 - rMin2) ? 1 : 0;
      if ((bMax2 - bMin2) > (ch === 0 ? (rMax2 - rMin2) : (gMax2 - gMin2))) ch = 2;

      box.sort(function(a, b){ return a[ch] - b[ch]; });
      var mid = Math.floor(box.length / 2);
      boxes[bigIdx] = box.slice(0, mid);
      boxes.push(box.slice(mid));
    }

    return boxes.map(function(box){
      var r = 0, g = 0, b = 0, total = 0;
      for (var i = 0; i < box.length; i++){
        r += box[i][0] * box[i][3];
        g += box[i][1] * box[i][3];
        b += box[i][2] * box[i][3];
        total += box[i][3];
      }
      return [Math.round(r / total), Math.round(g / total), Math.round(b / total)];
    });
  }

  function mapPixelsToPalette(pixels, palette){
    var cache = Object.create(null);
    var transparentIdx = palette.length < 256 ? palette.length : -1;
    var useTransparent = transparentIdx >= 0;
    var indices = new Uint8Array(pixels.length / 4);

    for (var i = 0, j = 0; i < pixels.length; i += 4, j++){
      if (pixels[i + 3] < 128){
        indices[j] = useTransparent ? transparentIdx : 0;
        continue;
      }
      var r5 = pixels[i] >> 3, g5 = pixels[i + 1] >> 3, b5 = pixels[i + 2] >> 3;
      var key = (r5 << 10) | (g5 << 5) | b5;
      if (cache[key] !== undefined){ indices[j] = cache[key]; continue; }

      var r = (r5 << 3) | 4, g = (g5 << 3) | 4, b = (b5 << 3) | 4;
      var best = 0, bestD = Infinity;
      for (var k = 0; k < palette.length; k++){
        var dr = r - palette[k][0], dg = g - palette[k][1], db = b - palette[k][2];
        var d = dr * dr + dg * dg + db * db;
        if (d < bestD){ bestD = d; best = k; }
      }
      cache[key] = best;
      indices[j] = best;
    }
    return { indices: indices, transparentIndex: useTransparent ? transparentIdx : -1 };
  }

  function lzwEncode(indices, minCodeSize){
    var clearCode = 1 << minCodeSize, endCode = clearCode + 1;
    var codeSize = minCodeSize + 1, maxCode = (1 << codeSize) - 1, nextCode = endCode + 1;
    var dict = Object.create(null), cur = 0, bits = 0, bytesBuf = [], result = [], clearFlag = false;

    function flushBlock(){
      if (bytesBuf.length > 0){
        result.push(bytesBuf.length);
        for (var i = 0; i < bytesBuf.length; i++) result.push(bytesBuf[i]);
        bytesBuf = [];
      }
    }
    function emitByte(b){ bytesBuf.push(b & 0xff); if (bytesBuf.length === 255) flushBlock(); }
    function output(code){
      cur |= (code << bits); bits += codeSize;
      while (bits >= 8){ emitByte(cur & 0xff); cur >>>= 8; bits -= 8; }
      if (clearFlag){ codeSize = minCodeSize + 1; maxCode = (1 << codeSize) - 1; clearFlag = false; }
      else if (nextCode > maxCode && codeSize < 12){ codeSize++; maxCode = (1 << codeSize) - 1; }
    }

    output(clearCode);
    if (indices.length === 0){
      output(endCode);
      if (bits > 0) emitByte(cur & 0xff);
      flushBlock(); result.push(0);
      return result;
    }

    var ent = indices[0];
    for (var i = 1; i < indices.length; i++){
      var c = indices[i], key = (ent << 8) | c;
      if (dict[key] !== undefined){ ent = dict[key]; continue; }
      output(ent); ent = c;
      if (nextCode < 4096) dict[key] = nextCode++;
      else { dict = Object.create(null); nextCode = endCode + 1; clearFlag = true; output(clearCode); }
    }

    output(ent); output(endCode);
    if (bits > 0) emitByte(cur & 0xff);
    flushBlock(); result.push(0);
    return result;
  }

  function encodeGIF(frames, width, height, delayMs, maxColors, isAnimated){
    var out = [];
    function byte(b){ out.push(b & 0xff); }
    function short(s){ byte(s & 0xff); byte((s >> 8) & 0xff); }
    function str(s){ for (var i = 0; i < s.length; i++) byte(s.charCodeAt(i)); }

    str('GIF89a');
    short(width); short(height);
    byte(0x70); byte(0x00); byte(0x00);

    if (isAnimated && frames.length > 1){
      byte(0x21); byte(0xff); byte(0x0b);
      str('NETSCAPE2.0');
      byte(0x03); byte(0x01);
      short(0); byte(0x00);
    }

    for (var f = 0; f < frames.length; f++){
      var pixels = frames[f].data, hasTransparency = false;
      for (var i = 3; i < pixels.length; i += 4){
        if (pixels[i] < 128){ hasTransparency = true; break; }
      }
      var palette = medianCutPalette(pixels, hasTransparency ? Math.min(maxColors, 255) : Math.min(maxColors, 256));
      if (palette.length === 0) palette = [[0, 0, 0]];

      var map = mapPixelsToPalette(pixels, palette);
      var totalColors = palette.length + (hasTransparency ? 1 : 0);
      var sizeBits = Math.min(8, Math.max(1, Math.ceil(Math.log2(totalColors))));
      var tableSize = 1 << sizeBits, minCodeSize = Math.max(2, sizeBits);

      byte(0x21); byte(0xf9); byte(0x04);
      byte(((isAnimated ? 1 : 0) << 2) | (hasTransparency ? 1 : 0));
      short(Math.max(1, Math.round(delayMs / 10)));
      byte(hasTransparency ? map.transparentIndex : 0); byte(0x00);

      byte(0x2c); short(0); short(0); short(width); short(height);
      byte(0x80 | (sizeBits - 1));

      for (var ci = 0; ci < tableSize; ci++){
        if (ci < palette.length){ byte(palette[ci][0]); byte(palette[ci][1]); byte(palette[ci][2]); }
        else { byte(0); byte(0); byte(0); }
      }

      byte(minCodeSize);
      var lzw = lzwEncode(map.indices, minCodeSize);
      for (var li = 0; li < lzw.length; li++) byte(lzw[li]);
    }

    byte(0x3b);
    return new Uint8Array(out);
  }

  function validateGIF(bytes){
    if (!bytes || bytes.length < 20) throw new Error('GIF vacío o demasiado pequeño');
    if (bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) throw new Error('Firma GIF inválida');
    if (bytes[bytes.length - 1] !== 0x3b) throw new Error('GIF sin trailer');
  }

  function showProgress(){ exportProgress.style.display = 'block'; exportProgressFill.style.width = '0%'; }
  function updateProgress(p){ exportProgressFill.style.width = Math.round(p * 100) + '%'; }
  function hideProgress(){
    setTimeout(function(){ exportProgress.style.display = 'none'; exportProgressFill.style.width = '0%'; }, 400);
  }
  function setExportStatus(msg, isErr){
    exportStatus.textContent = msg;
    exportStatus.style.color = isErr ? 'var(--err-text)' : '';
  }

  async function doExport(){
    if (currentExporting) return;
    var svgString = getCurrentSVGString();
    if (!svgString){ notify('Nada que exportar'); return; }

    if (currentFormat === 'svg'){
      downloadBlob(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }), 'dibujo.svg');
      notify('SVG descargado');
      return;
    }

    var def = getDefaultSize();
    var w = Math.min(4000, Math.max(1, parseInt(expW.value, 10) || def.w));
    var h = Math.min(4000, Math.max(1, parseInt(expH.value, 10) || def.h));

    currentExporting = true;
    btnExportDo.disabled = true;
    btnExportDo.textContent = 'Exportando…';
    setExportStatus('');
    showProgress();

    try {
      if (currentFormat === 'png' || currentFormat === 'webp'){
        updateProgress(0.2);
        var canvas = await rasterizeSVG(svgString, w, h);
        updateProgress(0.7);
        var quality = currentFormat === 'webp' ? (parseInt(webpQuality.value, 10) / 100) : undefined;
        var mime = currentFormat === 'png' ? 'image/png' : 'image/webp';
        var blob = await new Promise(function(resolve){ canvas.toBlob(resolve, mime, quality); });

        if (!blob && currentFormat === 'webp'){
          var pblob = await new Promise(function(resolve){ canvas.toBlob(resolve, 'image/png'); });
          if (pblob){
            downloadBlob(pblob, 'dibujo.png');
            setExportStatus('WebP no soportado, se descargó PNG.');
          } else { throw new Error('Formato no soportado'); }
        } else if (blob){
          downloadBlob(blob, 'dibujo.' + currentFormat);
          setExportStatus('Listo · ' + w + '×' + h + 'px · ' + Math.round(blob.size / 1024) + ' KB');
          notify('Exportado');
        } else {
          throw new Error('No se pudo generar el archivo');
        }
        updateProgress(1);
      } else {
        var isAnimated = detectAnimation(svgString);
        var colors = parseInt(gifColors.value, 10);
        var durationSec = parseInt(gifDuration.value, 10);
        var fps = gifFps;
        w = Math.min(2000, w); h = Math.min(2000, h);
        var totalFrames = isAnimated ? Math.max(1, Math.min(100, Math.ceil(durationSec * fps))) : 1;

        var frames;
        if (isAnimated){
          setExportStatus('Capturando ' + totalFrames + ' cuadro(s) a ' + fps + ' fps…');
          await new Promise(function(r){ setTimeout(r, 30); });
          frames = await captureAnimatedFrames(svgString, w, h, fps, totalFrames);
        } else {
          updateProgress(0.3);
          var c = await rasterizeSVG(svgString, w, h);
          frames = [c.getContext('2d').getImageData(0, 0, w, h)];
          updateProgress(0.5);
        }

        setExportStatus('Codificando ' + frames.length + ' cuadro(s)…');
        var delayMs = frames.length > 1 ? Math.max(20, Math.round(1000 / fps)) : 100;
        await new Promise(function(r){ setTimeout(r, 30); });
        updateProgress(0.7);

        var gifBytes = encodeGIF(frames, w, h, delayMs, colors, isAnimated);
        updateProgress(0.9);
        validateGIF(gifBytes);

        var gifBlob = new Blob([gifBytes], { type: 'image/gif' });
        downloadBlob(gifBlob, 'dibujo.gif');
        setExportStatus('Listo · ' + w + '×' + h + 'px · ' + frames.length + ' cuadro(s) · ' +
          Math.round(gifBlob.size / 1024) + ' KB' + (isAnimated ? '' : ' (estático)'));
        notify('GIF exportado');
        updateProgress(1);
      }
    } catch(err){
      console.error(err);
      setExportStatus('Error: ' + (err && err.message ? err.message : 'desconocido'), true);
      notify('No se pudo exportar');
    } finally {
      currentExporting = false;
      btnExportDo.disabled = false;
      btnExportDo.textContent = 'Exportar';
      hideProgress();
    }
  }

  function openExport(){
    editor.blur();
    var def = getDefaultSize();
    expW.value = def.w;
    expH.value = def.h;
    setExportStatus('');
    exportProgress.style.display = 'none';
    exportProgressFill.style.width = '0%';
    exportModal.classList.add('open');
    selectFormat('svg');
  }
  function closeExport(){ exportModal.classList.remove('open'); }

  function selectFormat(fmt){
    currentFormat = fmt;
    document.querySelectorAll('.format-btn').forEach(function(b){ b.classList.toggle('active', b.dataset.format === fmt); });
    document.querySelectorAll('.format-options').forEach(function(o){ o.classList.toggle('visible', o.dataset.format === fmt); });
    document.getElementById('exportSizeSection').style.display = fmt === 'svg' ? 'none' : 'block';
    setExportStatus('');
  }

  document.querySelectorAll('.format-btn').forEach(function(b){
    b.addEventListener('click', function(){ selectFormat(b.dataset.format); });
  });
  webpQuality.addEventListener('input', function(){ webpQualityVal.textContent = webpQuality.value + '%'; });
  gifColors.addEventListener('input', function(){ gifColorsVal.textContent = gifColors.value; });
  gifDuration.addEventListener('input', function(){ gifDurationVal.textContent = gifDuration.value + 's'; });
  document.querySelectorAll('#gifFpsGroup .mode-btn').forEach(function(b){
    b.addEventListener('click', function(){
      gifFps = parseInt(b.dataset.fps, 10);
      document.querySelectorAll('#gifFpsGroup .mode-btn').forEach(function(x){ x.classList.toggle('active', x === b); });
    });
  });
  document.querySelectorAll('.scale-presets button').forEach(function(btn){
    btn.addEventListener('click', function(){
      var scale = parseFloat(btn.dataset.scale);
      var def = getDefaultSize();
      expW.value = Math.max(1, Math.round(def.w * scale));
      expH.value = Math.max(1, Math.round(def.h * scale));
      document.querySelectorAll('.scale-presets button').forEach(function(b){ b.classList.remove('active'); });
      btn.classList.add('active');
    });
  });

  exportBtn.addEventListener('click', openExport);
  document.getElementById('btnExportClose').addEventListener('click', closeExport);
  exportModal.addEventListener('click', function(e){ if (e.target === exportModal) closeExport(); });
  btnExportDo.addEventListener('click', doExport);
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && exportModal.classList.contains('open')) closeExport();
  });

  window.SVGExporter = {
    open: openExport,
    close: closeExport
  };
})();