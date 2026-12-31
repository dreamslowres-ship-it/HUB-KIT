import { bus } from './bus.js';
import { getProject } from './store.js';
import { renderFrameToContext } from './renderer.js';

const MAX_CANVAS_SIDE = 16384;
const MAX_TOTAL_PIXELS = 32_000_000;

let gifencModule = null;

async function loadGifenc() {
  if (gifencModule) return gifencModule;
  const urls = [
    'https://cdn.jsdelivr.net/npm/gifenc@1.0.3/dist/gifenc.esm.js',
    'https://unpkg.com/gifenc@1.0.3/dist/gifenc.esm.js'
  ];
  for (const url of urls) {
    try {
      gifencModule = await import(url);
      return gifencModule;
    } catch {
      // probar siguiente CDN
    }
  }
  throw new Error('No se pudo cargar el codificador GIF (requiere conexión)');
}

function validateCanvasSize(w, h) {
  if (w <= 0 || h <= 0) return 'Dimensiones inválidas';
  if (w > MAX_CANVAS_SIDE || h > MAX_CANVAS_SIDE || w * h > MAX_TOTAL_PIXELS) {
    return `Tamaño demasiado grande (${w}x${h}px). Reduce la escala.`;
  }
  return null;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 5000);
}

export function exportImage({ type = 'frame', format = 'image/png', scale = 2, bgColor = '#12141a' }) {
  const proj = getProject();
  if (!proj) return;
  if (proj.tilesets.length === 0) {
    bus.emit('toast', 'Carga un tileset antes de exportar');
    return;
  }

  const s = Math.max(1, Math.min(10, Number(scale) || 1));
  const frameW = proj.mapW * proj.tileSize * s;
  const frameH = proj.mapH * proj.tileSize * s;
  const isSheet = type === 'spritesheet';
  const totalW = isSheet ? frameW * proj.frames.length : frameW;
  const totalH = frameH;

  const sizeErr = validateCanvasSize(totalW, totalH);
  if (sizeErr) {
    bus.emit('toast', sizeErr);
    return;
  }

  const off = document.createElement('canvas');
  off.width = totalW;
  off.height = totalH;
  const octx = off.getContext('2d');
  octx.imageSmoothingEnabled = false;

  if (format === 'image/jpeg') {
    octx.fillStyle = bgColor || '#12141a';
    octx.fillRect(0, 0, totalW, totalH);
  }

  if (isSheet) {
    proj.frames.forEach((_, fIdx) => {
      octx.save();
      octx.translate(fIdx * frameW, 0);
      octx.scale(s, s);
      renderFrameToContext(octx, proj, fIdx);
      octx.restore();
    });
  } else {
    octx.save();
    octx.scale(s, s);
    renderFrameToContext(octx, proj, proj.activeFrame);
    octx.restore();
  }

  const ext = format.split('/')[1] || 'png';
  const baseName = (proj.name || 'mapa').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
  const suffix = isSheet ? 'spritesheet' : `f${proj.activeFrame + 1}`;

  off.toBlob((blob) => {
    if (!blob) {
      bus.emit('toast', 'Error al generar la imagen');
      return;
    }
    downloadBlob(blob, `${baseName}_${suffix}.${ext}`);
    bus.emit('toast', 'Imagen exportada');
  }, format, 0.94);
}

export async function exportGif({ scale = 2, transparent = true }) {
  const proj = getProject();
  if (!proj) return;
  if (proj.frames.length < 2) {
    bus.emit('toast', 'Necesitas al menos 2 frames para exportar GIF');
    return;
  }
  if (proj.tilesets.length === 0) {
    bus.emit('toast', 'Carga un tileset antes de exportar');
    return;
  }

  const s = Math.max(1, Math.min(8, Number(scale) || 2));
  const w = proj.mapW * proj.tileSize * s;
  const h = proj.mapH * proj.tileSize * s;
  const sizeErr = validateCanvasSize(w, h);
  if (sizeErr) {
    bus.emit('toast', sizeErr);
    return;
  }

  const btn = document.getElementById('btnExportGif');
  if (btn) btn.disabled = true;
  bus.emit('toast', 'Generando GIF...');

  try {
    const { GIFEncoder, quantize, applyPalette } = await loadGifenc();
    const gif = GIFEncoder();

    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d', { willReadFrequently: true });
    octx.imageSmoothingEnabled = false;

    const format = transparent ? 'rgba4444' : 'rgb565';

    for (let fIdx = 0; fIdx < proj.frames.length; fIdx++) {
      octx.clearRect(0, 0, w, h);
      if (!transparent) {
        octx.fillStyle = '#0e1015';
        octx.fillRect(0, 0, w, h);
      }

      octx.save();
      octx.scale(s, s);
      renderFrameToContext(octx, proj, fIdx);
      octx.restore();

      const rgba = octx.getImageData(0, 0, w, h).data;
      const palette = quantize(rgba, 256, { format, oneBitAlpha: transparent });
      const index = applyPalette(rgba, palette, format);
      const transparentIndex = transparent
        ? palette.findIndex(c => (c[3] ?? 255) === 0)
        : -1;

      gif.writeFrame(index, w, h, {
        palette,
        delay: proj.frames[fIdx].duration,
        repeat: 0,
        transparent: transparent && transparentIndex >= 0,
        transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
        dispose: transparent ? 2 : 1
      });
    }

    gif.finish();
    const blob = new Blob([gif.bytes()], { type: 'image/gif' });
    const baseName = (proj.name || 'animacion').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
    downloadBlob(blob, `${baseName}.gif`);
    bus.emit('toast', 'GIF exportado');
  } catch (err) {
    console.error(err);
    bus.emit('toast', err.message || 'Error al generar GIF');
  } finally {
    if (btn) btn.disabled = false;
  }
}