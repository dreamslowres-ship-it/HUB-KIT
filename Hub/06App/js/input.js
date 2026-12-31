import { bus } from './bus.js';
import { AppState, getProject, getActiveTileSpec, setZoom } from './store.js';
import { beginStroke, moveStroke, endStroke, cancelStroke, applyTapTool } from './tools.js';

const pointers = new Map();
let gesture = null;
let spacePressed = false;

export function screenToCell(canvas, proj, clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  const sx = clientX - r.left;
  const sy = clientY - r.top;
  return {
    x: Math.floor((sx - proj.panX) / proj.zoom / proj.tileSize),
    y: Math.floor((sy - proj.panY) / proj.zoom / proj.tileSize)
  };
}

function updateHover(canvas, proj, clientX, clientY) {
  if (!proj) return;
  const cell = screenToCell(canvas, proj, clientX, clientY);
  const prev = AppState.hoverCell;
  const changed = !prev || prev.x !== cell.x || prev.y !== cell.y;
  AppState.hoverCell = cell;
  AppState.hoverTile = proj.tool === 'brush' ? getActiveTileSpec(proj) : null;
  if (changed) {
    bus.emit('hud:coords', cell);
    bus.emit('canvas:dirty');
  }
}

function clearTouchHover() {
  if (AppState.hoverCell !== null || AppState.hoverTile !== null) {
    AppState.hoverCell = null;
    AppState.hoverTile = null;
    bus.emit('hud:coords', null);
    bus.emit('canvas:dirty');
  }
}

export function initInput(canvas) {
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.target.matches('input, select, textarea')) {
      spacePressed = true;
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') spacePressed = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const proj = getProject();
    if (!proj) return;

    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 1) {
      const isPanAction =
        proj.tool === 'hand' ||
        e.button === 1 ||
        e.button === 2 ||
        spacePressed;

      if (isPanAction) {
        gesture = {
          type: 'pan',
          startX: e.clientX,
          startY: e.clientY,
          startPanX: proj.panX,
          startPanY: proj.panY
        };
        return;
      }

      const cell = screenToCell(canvas, proj, e.clientX, e.clientY);
      updateHover(canvas, proj, e.clientX, e.clientY);

      if (proj.tool === 'fill' || proj.tool === 'eyedropper') {
        gesture = {
          type: 'tap',
          startX: e.clientX,
          startY: e.clientY,
          startCell: cell,
          canceled: false
        };
      } else {
        gesture = { type: 'draw', lastCell: cell };
        beginStroke(cell);
      }
    } else if (pointers.size === 2) {
      if (gesture && gesture.type === 'draw') cancelStroke();
      if (gesture && gesture.type === 'tap') gesture.canceled = true;
      clearTouchHover();

      const pts = Array.from(pointers.values());
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));

      gesture = {
        type: 'pinch',
        startDist: dist,
        startMid: mid,
        startZoom: proj.zoom,
        startPanX: proj.panX,
        startPanY: proj.panY
      };
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const proj = getProject();
    if (!proj) return;

    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        updateHover(canvas, proj, e.clientX, e.clientY);
      }
      return;
    }

    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (gesture && gesture.type === 'pan') {
      proj.panX = gesture.startPanX + (e.clientX - gesture.startX);
      proj.panY = gesture.startPanY + (e.clientY - gesture.startY);
      bus.emit('canvas:dirty');
    } else if (gesture && gesture.type === 'tap') {
      const moved = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY);
      if (moved > 14) gesture.canceled = true;
    } else if (gesture && gesture.type === 'draw' && pointers.size === 1) {
      const cell = screenToCell(canvas, proj, e.clientX, e.clientY);
      updateHover(canvas, proj, e.clientX, e.clientY);
      if (!gesture.lastCell || gesture.lastCell.x !== cell.x || gesture.lastCell.y !== cell.y || proj.tool === 'rect') {
        moveStroke(gesture.lastCell, cell);
        gesture.lastCell = cell;
      }
    } else if (gesture && gesture.type === 'pinch' && pointers.size === 2) {
      const pts = Array.from(pointers.values());
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const dist = Math.max(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      const newZoom = Math.max(0.2, Math.min(12, gesture.startZoom * (dist / gesture.startDist)));

      const r = canvas.getBoundingClientRect();
      const smx = gesture.startMid.x - r.left;
      const smy = gesture.startMid.y - r.top;
      const mx = mid.x - r.left;
      const my = mid.y - r.top;

      const mapX = (smx - gesture.startPanX) / gesture.startZoom;
      const mapY = (smy - gesture.startPanY) / gesture.startZoom;
      proj.zoom = newZoom;
      proj.panX = mx - mapX * newZoom;
      proj.panY = my - mapY * newZoom;
      bus.emit('canvas:dirty');
      bus.emit('hud:dirty');
    }
  });

  function finishPointer(e) {
    pointers.delete(e.pointerId);
    if (e.pointerType === 'touch' && pointers.size === 0) {
      clearTouchHover();
    }
    if (!gesture) return;

    if (gesture.type === 'draw' && pointers.size === 0) {
      endStroke();
      gesture = null;
    } else if (gesture.type === 'tap' && pointers.size === 0) {
      if (!gesture.canceled) applyTapTool(gesture.startCell);
      gesture = null;
    } else if (gesture.type === 'pan' && pointers.size === 0) {
      gesture = null;
    } else if (gesture.type === 'pinch' && pointers.size < 2) {
      gesture = null;
    }
  }

  canvas.addEventListener('pointerup', finishPointer);
  canvas.addEventListener('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    if (gesture && gesture.type === 'draw') cancelStroke();
    gesture = null;
    if (e.pointerType === 'touch') clearTouchHover();
  });

  canvas.addEventListener('pointerleave', () => {
    clearTouchHover();
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const proj = getProject();
    if (!proj) return;
    const r = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.14 : 0.88;
    setZoom(proj.zoom * factor, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
}