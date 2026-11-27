document.addEventListener('DOMContentLoaded', () => {
  let currentTab = 'text';
  let uploadedFileBase64 = '';

  const tabs = document.querySelectorAll('.qr-tab');
  const panels = {
    text: document.getElementById('panel-text'),
    wifi: document.getElementById('panel-wifi'),
    image: document.getElementById('panel-image')
  };

  const secBtns = document.querySelectorAll('.sec-btn');
  const subsectContent = document.getElementById('subsect-content');
  const subsectStyle = document.getElementById('subsect-style');

  const viewBtns = document.querySelectorAll('.view-btn');
  const editorSection = document.getElementById('editorSection');
  const previewSection = document.getElementById('previewSection');

  const inputText = document.getElementById('inputText');
  const wifiSsid = document.getElementById('wifiSsid');
  const wifiEnc = document.getElementById('wifiEnc');
  const wifiPass = document.getElementById('wifiPass');
  const imageFile = document.getElementById('imageFile');
  const fileNameDisplay = document.getElementById('fileNameDisplay');

  const labelHeaderInput = document.getElementById('labelHeader');
  const labelFooterInput = document.getElementById('labelFooter');
  const previewHeaderLabel = document.getElementById('previewHeaderLabel');
  const previewFooterLabel = document.getElementById('previewFooterLabel');
  const qrCardPreview = document.getElementById('qrCardPreview');

  const pngResolutionSelect = document.getElementById('pngResolutionSelect');
  const pngResLabel = document.getElementById('pngResLabel');

  let qrColorHex = '#11141d';
  let qrBgColorHex = '#ffffff';
  let activeColorProp = 'fg';

  // HSV State para el Studio Color Picker Pro (Hue: 0-360, Sat: 0-100, Val: 0-100)
  let currentHSV = { h: 225, s: 41, v: 11 };

  const propFgBtn = document.getElementById('propFgBtn');
  const propBgBtn = document.getElementById('propBgBtn');
  const indicatorFg = document.getElementById('indicatorFg');
  const indicatorBg = document.getElementById('indicatorBg');
  const pickerCurrentSwatch = document.getElementById('pickerCurrentSwatch');
  const hexInputBox = document.getElementById('hexInputBox');
  const copyHexBtn = document.getElementById('copyHexBtn');
  const pasteHexBtn = document.getElementById('pasteHexBtn');
  const setWhiteBtn = document.getElementById('setWhiteBtn');
  const setBlackBtn = document.getElementById('setBlackBtn');

  const svCanvas = document.getElementById('svCanvas');
  const svCtx = svCanvas.getContext('2d');
  const svCursor = document.getElementById('svCursor');
  const svBoxContainer = document.getElementById('svBoxContainer');

  const hueCanvas = document.getElementById('hueCanvas');
  const hueCtx = hueCanvas.getContext('2d');
  const hueCursor = document.getElementById('hueCursor');
  const hueBarContainer = document.getElementById('hueBarContainer');

  const harmoniesContainer = document.getElementById('harmoniesContainer');

  const rangeR = document.getElementById('rangeR');
  const rangeG = document.getElementById('rangeG');
  const rangeB = document.getElementById('rangeB');
  const valR = document.getElementById('valR');
  const valG = document.getElementById('valG');
  const valB = document.getElementById('valB');

  const generateBtn = document.getElementById('generateBtn');
  const qrPreviewContainer = document.getElementById('qrPreviewContainer');
  const downloadPngBtn = document.getElementById('downloadPngBtn');
  const downloadSvgBtn = document.getElementById('downloadSvgBtn');
  const qrStatusBadge = document.getElementById('qrStatusBadge');

  // === DROPDOWNS 100% PERSONALIZADOS (Sin Chrome nativo) ===
  function setupCustomDropdowns() {
    const dropdowns = document.querySelectorAll('.custom-dropdown');
    dropdowns.forEach(dd => {
      const trigger = dd.querySelector('.dropdown-trigger');
      const menu = dd.querySelector('.dropdown-menu');
      const label = dd.querySelector('.dropdown-label');
      const hiddenInput = dd.querySelector('input[type="hidden"]');
      const items = dd.querySelectorAll('.dropdown-item');
      const icon = trigger.querySelector('svg');

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        // Cerrar otros dropdowns abiertos
        document.querySelectorAll('.custom-dropdown .dropdown-menu').forEach(m => {
          if (m !== menu) m.classList.add('hidden');
        });
        menu.classList.toggle('hidden');
        if (icon) icon.style.transform = menu.classList.contains('hidden') ? 'rotate(0deg)' : 'rotate(180deg)';
      });

      items.forEach(item => {
        item.addEventListener('click', () => {
          const val = item.dataset.val;
          hiddenInput.value = val;

          // Actualizar apariencia activa
          items.forEach(i => {
            i.classList.remove('text-accent', 'bg-elevated3/60', 'font-semibold');
            i.classList.add('text-gray-200');
          });
          item.classList.add('text-accent', 'bg-elevated3/60', 'font-semibold');
          item.classList.remove('text-gray-200');

          // Actualizar etiqueta del botón
          if (dd.id === 'pngResDropdown') {
            let resText = `${val} x ${val} px`;
            let tag = 'Estándar';
            if (val === '1000') tag = 'HD';
            else if (val === '2000') tag = 'Ultra HD 2K';
            else if (val === '4000') tag = 'Master 4K Print';
            label.textContent = `${resText} (${tag})`;
            pngResLabel.textContent = `${resText} (${tag})`;
          } else {
            label.textContent = item.textContent.trim();
            generateQR();
          }

          menu.classList.add('hidden');
          if (icon) icon.style.transform = 'rotate(0deg)';
        });
      });
    });

    document.addEventListener('click', () => {
      document.querySelectorAll('.custom-dropdown .dropdown-menu').forEach(m => m.classList.add('hidden'));
      document.querySelectorAll('.custom-dropdown .dropdown-trigger svg').forEach(ic => ic.style.transform = 'rotate(0deg)');
    });
  }
  setupCustomDropdowns();

  function updateResponsiveViews() {
    if (window.innerWidth < 1024) {
      if (!editorSection.dataset.activeView) {
        editorSection.dataset.activeView = 'editor';
        previewSection.classList.add('hidden');
        editorSection.classList.remove('hidden');
      }
    } else {
      editorSection.classList.remove('hidden');
      previewSection.classList.remove('hidden');
    }
  }
  updateResponsiveViews();

  viewBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      viewBtns.forEach(b => {
        b.classList.remove('bg-accent', 'text-dark', 'shadow');
        b.classList.add('text-gray-400');
      });
      btn.classList.add('bg-accent', 'text-dark', 'shadow');
      btn.classList.remove('text-gray-400');

      const view = btn.dataset.view;
      if (window.innerWidth < 1024) {
        if (view === 'editor') {
          editorSection.classList.remove('hidden');
          previewSection.classList.add('hidden');
        } else {
          editorSection.classList.add('hidden');
          previewSection.classList.remove('hidden');
        }
      }
    });
  });

  secBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      secBtns.forEach(b => {
        b.classList.remove('bg-elevated3', 'text-accent', 'border-accent/20');
        b.classList.add('text-gray-400');
      });
      btn.classList.add('bg-elevated3', 'text-accent', 'border-accent/20');
      btn.classList.remove('text-gray-400');

      const target = btn.dataset.section;
      if (target === 'content') {
        subsectContent.classList.remove('hidden');
        subsectStyle.classList.add('hidden');
      } else {
        subsectContent.classList.add('hidden');
        subsectStyle.classList.remove('hidden');
        initPickerCanvases();
        syncColorToUI(activeColorProp === 'fg' ? qrColorHex : qrBgColorHex);
      }
    });
  });

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => {
        t.classList.remove('bg-accent', 'text-dark', 'shadow');
        t.classList.add('text-gray-400');
      });
      tab.classList.add('bg-accent', 'text-dark', 'shadow');
      tab.classList.remove('text-gray-400');

      const target = tab.dataset.tab;
      currentTab = target;

      Object.keys(panels).forEach(k => {
        if (k === target) {
          panels[k].classList.remove('hidden');
        } else {
          panels[k].classList.add('hidden');
        }
      });
    });
  });

  propFgBtn.addEventListener('click', () => {
    activeColorProp = 'fg';
    propFgBtn.className = 'py-1.5 px-2 rounded-lg text-xs font-semibold transition-all bg-elevated3 text-accent border border-accent/20 flex items-center justify-center space-x-1.5';
    propBgBtn.className = 'py-1.5 px-2 rounded-lg text-xs font-semibold transition-all text-gray-400 hover:text-white flex items-center justify-center space-x-1.5';
    syncColorToUI(qrColorHex);
  });

  propBgBtn.addEventListener('click', () => {
    activeColorProp = 'bg';
    propBgBtn.className = 'py-1.5 px-2 rounded-lg text-xs font-semibold transition-all bg-elevated3 text-accent border border-accent/20 flex items-center justify-center space-x-1.5';
    propFgBtn.className = 'py-1.5 px-2 rounded-lg text-xs font-semibold transition-all text-gray-400 hover:text-white flex items-center justify-center space-x-1.5';
    syncColorToUI(qrBgColorHex);
  });

  setWhiteBtn.addEventListener('click', () => applyColor('#ffffff'));
  setBlackBtn.addEventListener('click', () => applyColor('#11141d'));

  copyHexBtn.addEventListener('click', () => {
    const hex = hexInputBox.value.trim();
    navigator.clipboard.writeText(hex).then(() => {
      showToast(`Copiado: ${hex}`);
    }).catch(() => showToast('Error al copiar'));
  });

  pasteHexBtn.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      const cleaned = text.trim();
      if (/^#?[0-9A-Fa-f]{6}$/.test(cleaned)) {
        const hex = cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
        applyColor(hex);
        showToast(`Pegado y aplicado: ${hex}`);
      } else {
        showToast('Portapapeles sin formato HEX válido (#RRGGBB)');
      }
    } catch (err) {
      showToast('No se pudo leer el portapapeles');
    }
  });

  hexInputBox.addEventListener('input', (e) => {
    let val = e.target.value.trim();
    if (!val.startsWith('#')) val = '#' + val;
    if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
      applyColor(val);
    }
  });

  // === STUDIO COLOR PICKER PRO (SV Box + Hue Vertical Bar) ===
  function initPickerCanvases() {
    const svRect = svBoxContainer.getBoundingClientRect();
    const hueRect = hueBarContainer.getBoundingClientRect();
    if (svRect.width > 0) {
      svCanvas.width = svRect.width;
      svCanvas.height = svRect.height;
    }
    if (hueRect.width > 0) {
      hueCanvas.width = hueRect.width;
      hueCanvas.height = hueRect.height;
    }
    drawHueBar();
    drawSVBox();
  }

  function drawHueBar() {
    const w = hueCanvas.width;
    const h = hueCanvas.height;
    if (!w || !h) return;
    const grad = hueCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#ff0000');
    grad.addColorStop(1/6, '#ffff00');
    grad.addColorStop(2/6, '#00ff00');
    grad.addColorStop(3/6, '#00ffff');
    grad.addColorStop(4/6, '#0000ff');
    grad.addColorStop(5/6, '#ff00ff');
    grad.addColorStop(1, '#ff0000');
    hueCtx.fillStyle = grad;
    hueCtx.fillRect(0, 0, w, h);
  }

  function drawSVBox() {
    const w = svCanvas.width;
    const h = svCanvas.height;
    if (!w || !h) return;

    // Color base del matiz actual
    svCtx.fillStyle = `hsl(${currentHSV.h}, 100%, 50%)`;
    svCtx.fillRect(0, 0, w, h);

    // Gradiente horizontal blanco -> transparente (Saturación)
    const whiteGrad = svCtx.createLinearGradient(0, 0, w, 0);
    whiteGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    whiteGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    svCtx.fillStyle = whiteGrad;
    svCtx.fillRect(0, 0, w, h);

    // Gradiente vertical transparente -> negro (Valor/Brillo)
    const blackGrad = svCtx.createLinearGradient(0, 0, 0, h);
    blackGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    blackGrad.addColorStop(1, 'rgba(0, 0, 0, 1)');
    svCtx.fillStyle = blackGrad;
    svCtx.fillRect(0, 0, w, h);

    updatePickerCursors();
  }

  function updatePickerCursors() {
    const svW = svCanvas.width || 200;
    const svH = svCanvas.height || 144;
    const hueH = hueCanvas.height || 144;

    svCursor.style.left = `${(currentHSV.s / 100) * svW}px`;
    svCursor.style.top = `${((100 - currentHSV.v) / 100) * svH}px`;
    hueCursor.style.top = `${(currentHSV.h / 360) * hueH}px`;
  }

  function handleSVInteraction(e) {
    const rect = svBoxContainer.getBoundingClientRect();
    const clientX = e.clientX !== undefined ? e.clientX : e.touches[0].clientX;
    const clientY = e.clientY !== undefined ? e.clientY : e.touches[0].clientY;

    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));

    currentHSV.s = (x / rect.width) * 100;
    currentHSV.v = 100 - (y / rect.height) * 100;

    updatePickerCursors();
    const rgb = hsvToRgb(currentHSV.h, currentHSV.s, currentHSV.v);
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    commitColorChange(hex, false);
  }

  function handleHueInteraction(e) {
    const rect = hueBarContainer.getBoundingClientRect();
    const clientY = e.clientY !== undefined ? e.clientY : e.touches[0].clientY;
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));

    currentHSV.h = Math.min(359.9, (y / rect.height) * 360);
    drawSVBox();
    const rgb = hsvToRgb(currentHSV.h, currentHSV.s, currentHSV.v);
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    commitColorChange(hex, false);
  }

  let draggingSV = false;
  let draggingHue = false;

  svBoxContainer.addEventListener('mousedown', (e) => { draggingSV = true; handleSVInteraction(e); });
  svBoxContainer.addEventListener('touchstart', (e) => { draggingSV = true; handleSVInteraction(e); e.preventDefault(); });

  hueBarContainer.addEventListener('mousedown', (e) => { draggingHue = true; handleHueInteraction(e); });
  hueBarContainer.addEventListener('touchstart', (e) => { draggingHue = true; handleHueInteraction(e); e.preventDefault(); });

  window.addEventListener('mousemove', (e) => {
    if (draggingSV) handleSVInteraction(e);
    if (draggingHue) handleHueInteraction(e);
  });
  window.addEventListener('touchmove', (e) => {
    if (draggingSV) handleSVInteraction(e);
    if (draggingHue) handleHueInteraction(e);
  });
  window.addEventListener('mouseup', () => { draggingSV = false; draggingHue = false; });
  window.addEventListener('touchend', () => { draggingSV = false; draggingHue = false; });

  // === CONVERSIONES DE COLOR ===
  function hsvToRgb(h, s, v) {
    s /= 100; v /= 100;
    const c = v * s;
    const x = c * (1 - Math.abs((h / 60) % 2 - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (0 <= h && h < 60) { r = c; g = x; b = 0; }
    else if (60 <= h && h < 120) { r = x; g = c; b = 0; }
    else if (120 <= h && h < 180) { r = 0; g = c; b = x; }
    else if (180 <= h && h < 240) { r = 0; g = x; b = c; }
    else if (240 <= h && h < 300) { r = x; g = 0; b = c; }
    else if (300 <= h && h < 360) { r = c; g = 0; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    const s = max === 0 ? 0 : d / max;
    const v = max;
    if (max !== min) {
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return { h: h * 360, s: s * 100, v: v * 100 };
  }

  function hexToRgb(hex) {
    let bigint = parseInt(hex.replace('#', ''), 16);
    return { r: (bigint >> 16) & 255, g: (bigint >> 8) & 255, b: bigint & 255 };
  }

  function rgbToHex(r, g, b) {
    return "#" + [r, g, b].map(x => {
      const hex = x.toString(16);
      return hex.length === 1 ? "0" + hex : hex;
    }).join("");
  }

  function hslToHex(h, s, l) {
    l /= 100;
    const a = s * Math.min(l, 1 - l) / 100;
    const f = n => {
      const k = (n + h / 30) % 12;
      const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    let max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;
    if (max === min) { h = s = 0; }
    else {
      let d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return { h: h * 360, s: s * 100, l: l * 100 };
  }

  function updateRgbSliders(r, g, b) {
    rangeR.value = r; valR.textContent = r;
    rangeG.value = g; valG.textContent = g;
    rangeB.value = b; valB.textContent = b;
  }

  function commitColorChange(hex, updateHSV = true) {
    const rgb = hexToRgb(hex);
    if (updateHSV) {
      currentHSV = rgbToHsv(rgb.r, rgb.g, rgb.b);
      drawSVBox();
    }
    updateRgbSliders(rgb.r, rgb.g, rgb.b);
    hexInputBox.value = hex.toUpperCase();
    pickerCurrentSwatch.style.backgroundColor = hex;

    if (activeColorProp === 'fg') {
      qrColorHex = hex;
      indicatorFg.style.backgroundColor = hex;
    } else {
      qrBgColorHex = hex;
      indicatorBg.style.backgroundColor = hex;
      qrCardPreview.style.backgroundColor = hex;
    }
    updateHarmonies(hex);
    generateQR();
  }

  function syncColorToUI(hex) {
    const rgb = hexToRgb(hex);
    currentHSV = rgbToHsv(rgb.r, rgb.g, rgb.b);
    drawSVBox();
    updateRgbSliders(rgb.r, rgb.g, rgb.b);
    hexInputBox.value = hex.toUpperCase();
    pickerCurrentSwatch.style.backgroundColor = hex;
    updateHarmonies(hex);
  }

  function applyColor(hex) {
    commitColorChange(hex, true);
  }

  function handleRgbSliderChange() {
    const r = parseInt(rangeR.value);
    const g = parseInt(rangeG.value);
    const b = parseInt(rangeB.value);
    const hex = rgbToHex(r, g, b);
    commitColorChange(hex, true);
  }

  rangeR.addEventListener('input', handleRgbSliderChange);
  rangeG.addEventListener('input', handleRgbSliderChange);
  rangeB.addEventListener('input', handleRgbSliderChange);

  function updateHarmonies(hex) {
    const rgb = hexToRgb(hex);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    const h = hsl.h;
    const s = Math.max(hsl.s, 45);
    const l = Math.min(Math.max(hsl.l, 25), 75);

    const harmonies = [
      { hex: hex, name: 'Actual' },
      { hex: hslToHex((h + 180) % 360, s, l), name: 'Complementario' },
      { hex: hslToHex((h + 120) % 360, s, l), name: 'Tríada 1' },
      { hex: hslToHex((h + 240) % 360, s, l), name: 'Tríada 2' }
    ];

    harmoniesContainer.innerHTML = '';
    harmonies.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'h-7 rounded-lg border border-line flex items-center justify-center hover:scale-105 transition-all shadow-sm';
      btn.style.backgroundColor = item.hex;
      btn.title = `${item.name}: ${item.hex.toUpperCase()}`;
      btn.addEventListener('click', () => applyColor(item.hex));
      harmoniesContainer.appendChild(btn);
    });
  }

  imageFile.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      fileNameDisplay.textContent = file.name;
      const reader = new FileReader();
      reader.onload = function(evt) {
        uploadedFileBase64 = evt.target.result;
        showToast('Archivo cargado');
        generateQR();
      };
      reader.readAsDataURL(file);
    }
  });

  // Actualización en vivo de inputs de texto y títulos
  [inputText, wifiSsid, wifiPass, labelHeaderInput, labelFooterInput].forEach(el => {
    el.addEventListener('input', () => generateQR());
  });

  function getQRDataString() {
    if (currentTab === 'text') {
      return inputText.value.trim() || 'https://example.com';
    } else if (currentTab === 'wifi') {
      const ssid = wifiSsid.value.trim() || 'MiRed';
      const enc = wifiEnc.value;
      const pass = wifiPass.value;
      return `WIFI:S:${ssid};T:${enc};P:${pass};;`;
    } else if (currentTab === 'image') {
      return uploadedFileBase64 || 'https://example.com/sin-imagen';
    }
    return 'https://example.com';
  }

  function isColorDark(hex) {
    const rgb = hexToRgb(hex);
    const brightness = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
    return brightness < 128;
  }

  function generateQR() {
    const dataString = getQRDataString();
    qrPreviewContainer.innerHTML = '';

    const headerText = labelHeaderInput.value.trim();
    const footerText = labelFooterInput.value.trim();

    // Aplicar color de fondo a toda la tarjeta
    qrCardPreview.style.backgroundColor = qrBgColorHex;

    const isDarkBg = isColorDark(qrBgColorHex);
    const textColor = isDarkBg ? '#f3f4f6' : '#111827';
    const footerColor = isDarkBg ? '#9ca3af' : '#4b5563';

    if (headerText) {
      previewHeaderLabel.textContent = headerText;
      previewHeaderLabel.style.color = textColor;
      previewHeaderLabel.classList.remove('hidden');
    } else {
      previewHeaderLabel.classList.add('hidden');
    }

    if (footerText) {
      previewFooterLabel.textContent = footerText;
      previewFooterLabel.style.color = footerColor;
      previewFooterLabel.classList.remove('hidden');
    } else {
      previewFooterLabel.classList.add('hidden');
    }

    // Si hay título o descripción distribuimos el espacio, si no hay ninguno centramos estrictamente
    if (!headerText && !footerText) {
      qrCardPreview.classList.remove('justify-between');
      qrCardPreview.classList.add('justify-center');
    } else {
      qrCardPreview.classList.remove('justify-center');
      qrCardPreview.classList.add('justify-between');
    }

    try {
      const canvas = document.createElement('canvas');
      canvas.style.imageRendering = 'pixelated';
      canvas.style.imageRendering = 'crisp-edges';
      qrPreviewContainer.appendChild(canvas);

      new QRious({
        element: canvas,
        value: dataString,
        size: (!headerText && !footerText) ? 175 : 150,
        level: 'H',
        foreground: qrColorHex,
        background: qrBgColorHex
      });

      downloadPngBtn.removeAttribute('disabled');
      downloadSvgBtn.removeAttribute('disabled');
      qrStatusBadge.textContent = '1:1 Actualizado';
      qrStatusBadge.className = 'inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
    } catch(err) {
      console.error(err);
      qrPreviewContainer.innerHTML = '<div class="text-red-400 text-xs font-mono">Error al generar QR.</div>';
    }
  }

  generateBtn.addEventListener('click', () => {
    generateQR();
    if (window.innerWidth < 1024) {
      viewBtns[1].click();
    }
  });

  downloadPngBtn.addEventListener('click', () => {
    const targetSize = parseInt(pngResolutionSelect.value) || 1000;
    
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');

    ctx.imageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    // Fondo completo de toda la tarjeta PNG con el color elegido (Nunca blanco forzado)
    ctx.fillStyle = qrBgColorHex;
    ctx.fillRect(0, 0, targetSize, targetSize);

    const headerText = labelHeaderInput.value.trim();
    const footerText = labelFooterInput.value.trim();
    const isDarkBg = isColorDark(qrBgColorHex);
    const textColor = isDarkBg ? '#f3f4f6' : '#111827';
    const footerColor = isDarkBg ? '#9ca3af' : '#4b5563';

    const scale = targetSize / 1000;
    let qrSize, paddingX, qrY;

    if (!headerText && !footerText) {
      // Sin título ni descripción -> QR más grande y perfectamente centrado en toda la tarjeta
      qrSize = Math.round(700 * scale);
      paddingX = Math.round((targetSize - qrSize) / 2);
      qrY = Math.round((targetSize - qrSize) / 2);
    } else {
      qrSize = Math.round(560 * scale);
      paddingX = Math.round((targetSize - qrSize) / 2);

      if (headerText && footerText) {
        ctx.fillStyle = textColor;
        ctx.font = `900 ${Math.round(36 * scale)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(headerText, targetSize / 2, Math.round(105 * scale));

        qrY = Math.round(210 * scale);

        ctx.fillStyle = footerColor;
        ctx.font = `italic 500 ${Math.round(24 * scale)}px system-ui, -apple-system, sans-serif`;
        ctx.fillText(footerText, targetSize / 2, qrY + qrSize + Math.round(80 * scale));
      } else if (headerText) {
        ctx.fillStyle = textColor;
        ctx.font = `900 ${Math.round(38 * scale)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(headerText, targetSize / 2, Math.round(125 * scale));

        qrY = Math.round(240 * scale);
      } else {
        // Solo footer
        qrY = Math.round(145 * scale);
        ctx.fillStyle = footerColor;
        ctx.font = `italic 500 ${Math.round(26 * scale)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(footerText, targetSize / 2, qrY + qrSize + Math.round(90 * scale));
      }
    }

    const tempCanvas = document.createElement('canvas');
    new QRious({
      element: tempCanvas,
      value: getQRDataString(),
      size: qrSize,
      level: 'H',
      foreground: qrColorHex,
      background: qrBgColorHex
    });

    ctx.drawImage(tempCanvas, paddingX, qrY, qrSize, qrSize);

    const link = document.createElement('a');
    link.download = `tarjeta-qr-${targetSize}x${targetSize}.png`;
    link.href = canvas.toDataURL('image/png', 1.0);
    link.click();
    showToast(`PNG ${targetSize}x${targetSize} descargado`);
  });

  downloadSvgBtn.addEventListener('click', () => {
    const qrCanvas = qrPreviewContainer.querySelector('canvas');
    if (!qrCanvas) return;
    const dataUrl = qrCanvas.toDataURL('image/png');
    const headerText = labelHeaderInput.value.trim();
    const footerText = labelFooterInput.value.trim();
    const isDarkBg = isColorDark(qrBgColorHex);
    const textColor = isDarkBg ? '#f3f4f6' : '#111827';
    const footerColor = isDarkBg ? '#9ca3af' : '#4b5563';

    const size = 1000;
    let qrSize, qrX, qrY;

    if (!headerText && !footerText) {
      qrSize = 700;
      qrX = (size - qrSize) / 2;
      qrY = (size - qrSize) / 2;
    } else {
      qrSize = 560;
      qrX = (size - qrSize) / 2;
      if (headerText && footerText) qrY = 210;
      else if (headerText) qrY = 240;
      else qrY = 145;
    }

    const svgContent = `
      <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <style>
          image {
            image-rendering: optimizeSpeed;
            image-rendering: -moz-crisp-edges;
            image-rendering: -o-crisp-edges;
            image-rendering: -webkit-optimize-contrast;
            image-rendering: optimize-contrast;
            -ms-interpolation-mode: nearest-neighbor;
          }
        </style>
        <rect width="${size}" height="${size}" fill="${qrBgColorHex}"/>
        ${headerText ? `<text x="${size/2}" y="${footerText ? 105 : 125}" font-family="system-ui, -apple-system, sans-serif" font-size="${footerText ? 36 : 38}" font-weight="900" fill="${textColor}" text-anchor="middle" letter-spacing="1">${headerText}</text>` : ''}
        <image href="${dataUrl}" x="${qrX}" y="${qrY}" width="${qrSize}" height="${qrSize}"/>
        ${footerText ? `<text x="${size/2}" y="${qrY + qrSize + (headerText ? 80 : 90)}" font-family="system-ui, -apple-system, sans-serif" font-size="${headerText ? 24 : 26}" font-style="italic" font-weight="500" fill="${footerColor}" text-anchor="middle">${footerText}</text>` : ''}
      </svg>
    `;

    const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = 'tarjeta-qr-vector.svg';
    link.href = url;
    link.click();
    showToast('SVG Vector descargado');
  });

  function showToast(msg) {
    const toast = document.getElementById('toast');
    document.getElementById('toastText').textContent = msg;
    toast.classList.remove('opacity-0', 'pointer-events-none');
    toast.classList.add('opacity-100');
    setTimeout(() => {
      toast.classList.remove('opacity-100');
      toast.classList.add('opacity-0', 'pointer-events-none');
    }, 2000);
  }

  window.addEventListener('resize', () => {
    updateResponsiveViews();
    if (!subsectStyle.classList.contains('hidden')) {
      initPickerCanvases();
    }
  });

  generateQR();
});
