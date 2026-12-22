// tiles.js — tile faces from the owner's own designs (faces/00.jpg … faces/41.jpg, one per tile kind,
// numbered as in game.js: 0-8 dots, 9-17 bams, 18-26 craks, 27-30 winds E S W N,
// 31 red dragon, 32 green dragon (the black dragon design), 33 white dragon, 34-41 flowers).
// To change a design, replace its image file; nothing else needs to change.

export const FACE_W = 512, FACE_H = 640;
const cache = new Map();

// the image for one kind (a promise; loads once)
export function faceImage(kind) {
  if (!cache.has(kind)) {
    cache.set(kind, new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not load tile face ' + kind));
      img.src = `faces/${String(kind).padStart(2, '0')}.jpg`;
    }));
  }
  return cache.get(kind);
}

// start loading every face in the background
export function preloadFaces() { for (let k = 0; k < 42; k++) faceImage(k).catch(() => {}); }

// a canvas showing the face (used for the large discard card); fills in as soon as the image is ready
export function faceCanvas(kind) {
  const c = document.createElement('canvas');
  c.width = FACE_W; c.height = FACE_H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#efe4ca'; ctx.fillRect(0, 0, FACE_W, FACE_H);
  faceImage(kind).then(img => ctx.drawImage(img, 0, 0, FACE_W, FACE_H)).catch(() => {});
  return c;
}
