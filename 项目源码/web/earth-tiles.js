/* Geographic Blue Marble relief tiles from NASA GIBS, WMTS 500m matrix (levels 0–7). */
const earthTileSource = 'https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_ShadedRelief_Bathymetry/default/500m/';
const earthTileLimit = 42;

function earthTileGrid(level) {
  const span = 288 / 2 ** level;
  return { span, columns: Math.ceil(360 / span), rows: Math.ceil(180 / span) };
}

function earthVisibleTiles(view, axes) {
  const { w, h, cx, cy, radius, dpr } = view;
  const sampleStep = 42;
  const samples = [];
  for (let y = Math.min(sampleStep / 2, h / 2); y <= h; y += sampleStep) {
    for (let x = Math.min(sampleStep / 2, w / 2); x <= w; x += sampleStep) {
      samples.push([x, y]);
    }
  }
  samples.push([cx, cy]);
  const spots = [];
  for (const [screenX, screenY] of samples) {
    const x = (screenX - cx) / radius;
    const y = (cy - screenY) / radius;
    if (x * x + y * y > 0.997) continue;
    const z = Math.sqrt(1 - x * x - y * y);
    const a = x * axes[0] + y * axes[3] + z * axes[6];
    const b = y * axes[4] + z * axes[7];
    const c = x * axes[2] + y * axes[5] + z * axes[8];
    spots.push([Math.atan2(c, a) * 180 / Math.PI, Math.asin(Math.max(-1, Math.min(1, b))) * 180 / Math.PI,
      Math.hypot(screenX - cx, screenY - cy)]);
  }
  const idealLevel = Math.ceil(Math.log2(1.18 * radius * dpr * Math.PI / 320));
  for (let level = Math.max(4, Math.min(7, idealLevel)); level >= 4; level--) {
    const { span, columns, rows } = earthTileGrid(level);
    const tiles = new Map();
    for (const [longitude, latitude, distance] of spots) {
      const row = Math.min(rows - 1, Math.floor((90 - latitude) / span));
      const col = Math.min(columns - 1, Math.floor((longitude + 180) / span));
      const id = [level, row, col].join('/');
      if (!tiles.has(id) || distance < tiles.get(id).distance) {
        tiles.set(id, { id, level, row, col, span, distance });
      }
    }
    if (tiles.size <= earthTileLimit || level === 4) {
      return [...tiles.values()].sort((a, b) => a.distance - b.distance).slice(0, earthTileLimit);
    }
  }
  return [];
}

function earthTerrainTileBounds(tile) {
  const west = -180 + tile.col * tile.span;
  const north = 90 - tile.row * tile.span;
  return [west, north, west + tile.span, north - tile.span];
}

function createEarthTileLoader(onChange) {
  const cache = new Map();
  const concurrency = 6;
  let desired = [];
  let pending = 0;
  let generation = 0;
  let timeout = 0;
  let fingerprint = '';
  let failureUntil = 0;

  function pump() {
    if (pending >= concurrency || Date.now() < failureUntil) return;
    for (const tile of desired) {
      if (pending >= concurrency) break;
      if (cache.has(tile.id)) continue;
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.referrerPolicy = 'no-referrer';
      const entry = { ...tile, image: null, lastUsed: Date.now() };
      cache.set(tile.id, entry);
      pending++;
      const serial = generation;
      const finish = (success) => {
        if (serial !== generation) return;
        pending--;
        if (success) {
          entry.image = image;
          onChange();
        } else {
          entry.failed = true;
          // Stop repeatedly attempting a failing service, but leave the base texture visible.
          if ([...cache.values()].filter(item => item.failed).length >= 6) failureUntil = Date.now() + 45000;
        }
        pump();
      };
      image.onload = () => finish(true);
      image.onerror = () => finish(false);
      image.src = earthTileSource + tile.id + '.jpeg';
    }
  }

  return {
    schedule(view, axes) {
      const key = view.zoom >= 2.25
        ? [view.w, view.h, view.radius.toFixed(2), view.latitude.toFixed(2), view.longitude.toFixed(2)].join('/')
        : '';
      if (key === fingerprint) return;
      fingerprint = key;
      clearTimeout(timeout);
      if (!key || navigator.onLine === false) {
        desired = [];
        return;
      }
      timeout = setTimeout(() => {
        desired = earthVisibleTiles(view, axes);
        for (const tile of desired) {
          const entry = cache.get(tile.id);
          if (entry && !entry.failed) entry.lastUsed = Date.now();
          if (entry?.failed && Date.now() >= failureUntil) cache.delete(tile.id);
        }
        const inView = new Set(desired.map(tile => tile.id));
        const outdated = [...cache.values()].filter(tile => !inView.has(tile.id) && (tile.image || tile.failed));
        outdated.sort((a, b) => a.lastUsed - b.lastUsed);
        while (cache.size > 85 && outdated.length) cache.delete(outdated.shift().id);
        onChange();
        pump();
      }, 190);
    },
    images() {
      return desired.map(tile => cache.get(tile.id)).filter(tile => tile?.image);
    },
    reset() {
      clearTimeout(timeout);
      cache.clear();
      desired = [];
      pending = 0;
      generation++;
      fingerprint = '';
      failureUntil = 0;
    }
  };
}