import { bus } from './bus.js';

const MAX_HISTORY = 60;

function cloneFrames(frames) {
  return frames.map(f => {
    const data = {};
    for (const lId in f.data) {
      // Los objetos tile se tratan como inmutables, así que slice() es instantáneo y seguro
      data[lId] = f.data[lId].slice();
    }
    return { id: f.id, duration: f.duration, data };
  });
}

function captureSnapshot(proj) {
  return {
    mapW: proj.mapW,
    mapH: proj.mapH,
    tileSize: proj.tileSize,
    activeFrame: proj.activeFrame,
    activeLayer: proj.activeLayer,
    layers: proj.layers.map(l => ({ ...l })),
    frames: cloneFrames(proj.frames)
  };
}

function restoreSnapshot(proj, snap) {
  proj.mapW = snap.mapW;
  proj.mapH = snap.mapH;
  proj.tileSize = snap.tileSize;
  proj.activeFrame = snap.activeFrame;
  proj.activeLayer = snap.activeLayer;
  proj.layers = snap.layers.map(l => ({ ...l }));
  proj.frames = cloneFrames(snap.frames);
}

export function pushCommand(proj, cmd) {
  if (!proj || !cmd) return;
  proj.undoStack.push(cmd);
  if (proj.undoStack.length > MAX_HISTORY) {
    proj.undoStack.shift();
  }
  proj.redoStack.length = 0;
  bus.emit('history:changed');
}

export function undoCommand(proj) {
  if (!proj || proj.undoStack.length === 0) return false;
  const cmd = proj.undoStack.pop();
  cmd.undo(proj);
  proj.redoStack.push(cmd);
  bus.emit('history:changed');
  return true;
}

export function redoCommand(proj) {
  if (!proj || proj.redoStack.length === 0) return false;
  const cmd = proj.redoStack.pop();
  cmd.redo(proj);
  proj.undoStack.push(cmd);
  bus.emit('history:changed');
  return true;
}

export function makeTilePatchCommand(frameId, layerId, changes) {
  return {
    type: 'tile-patch',
    undo(proj) {
      const fIdx = proj.frames.findIndex(f => f.id === frameId);
      const lIdx = proj.layers.findIndex(l => l.id === layerId);
      if (fIdx === -1 || lIdx === -1) return;
      const data = proj.frames[fIdx].data[layerId];
      if (!data) return;
      for (const ch of changes) data[ch.idx] = ch.before;
      proj.activeFrame = fIdx;
      proj.activeLayer = lIdx;
      bus.emit('canvas:dirty');
      bus.emit('timeline:dirty');
      bus.emit('hud:dirty');
    },
    redo(proj) {
      const fIdx = proj.frames.findIndex(f => f.id === frameId);
      const lIdx = proj.layers.findIndex(l => l.id === layerId);
      if (fIdx === -1 || lIdx === -1) return;
      const data = proj.frames[fIdx].data[layerId];
      if (!data) return;
      for (const ch of changes) data[ch.idx] = ch.after;
      proj.activeFrame = fIdx;
      proj.activeLayer = lIdx;
      bus.emit('canvas:dirty');
      bus.emit('timeline:dirty');
      bus.emit('hud:dirty');
    }
  };
}

export function runStructuralCommand(proj, mutateFn) {
  if (!proj) return false;
  const before = captureSnapshot(proj);
  const result = mutateFn(proj);
  if (result === false) return false;
  const after = captureSnapshot(proj);

  pushCommand(proj, {
    type: 'structural',
    undo(p) {
      restoreSnapshot(p, before);
      bus.emit('canvas:dirty');
      bus.emit('timeline:dirty');
      bus.emit('hud:dirty');
    },
    redo(p) {
      restoreSnapshot(p, after);
      bus.emit('canvas:dirty');
      bus.emit('timeline:dirty');
      bus.emit('hud:dirty');
    }
  });
  return true;
}