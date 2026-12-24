/* Rich analytics, explorer badges, canvas poster/postcard generator, backup tools, and toasts. */

let toastTimer = 0;
function showToast(message, tone = 'info') {
  const el = $('#atlasToast');
  if (!el || !message) return;
  el.textContent = message;
  el.dataset.tone = tone;
  el.classList.remove('hidden');
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('visible');
    setTimeout(() => { if (!el.classList.contains('visible')) el.classList.add('hidden'); }, 260);
  }, 2800);
}

function isWishlistRecord(record) {
  return record?.status === 'wishlist';
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(km) {
  const rounded = Math.round(km || 0);
  return rounded.toLocaleString('zh-CN') + ' km';
}

function formatCoord(lat, lng) {
  const la = Number(lat), lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return '';
  const normLon = ((((lo + 180) % 360) + 360) % 360) - 180;
  return `${Math.abs(la).toFixed(2)}°${la >= 0 ? 'N' : 'S'} · ${Math.abs(normLon).toFixed(2)}°${normLon >= 0 ? 'E' : 'W'}`;
}

function continentOf(record) {
  const lat = Number(record.lat), lng = Number(record.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '其他';
  if (lat < -60) return '南极洲';
  if (lng >= -170 && lng <= -30) {
    if (lat >= 13) return '北美洲';
    return '南美洲';
  }
  if (lng >= 110 && lat <= -10) return '大洋洲';
  if (lng >= -25 && lng <= 60 && lat >= 35) return '欧洲';
  if (lng >= -20 && lng <= 52 && lat > -38 && lat < 35) {
    if (lng >= 34 && lat >= 12) return '亚洲';
    return '非洲';
  }
  if (lng > 165 && lat < 0) return '大洋洲';
  return '亚洲';
}

function splitRecordTags(tags) {
  return String(tags || '').split(/[,，、#;；\s]+/u).map(t => t.trim()).filter(Boolean);
}

function computeAtlasAnalytics(list) {
  const visited = list.filter(r => !isWishlistRecord(r));
  const wishlist = list.filter(r => isWishlistRecord(r));
  const countrySet = new Set();
  const ownerSet = new Set();
  const citySet = new Set();
  const days = new Set();
  const byYear = new Map();
  const continents = new Map();
  const ratingCounts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  const tripGroups = new Map();
  let totalPhotos = 0;

  for (const x of visited) {
    const owner = typeof recordOwner === 'function' ? recordOwner(x) : -1;
    if (owner >= 0) ownerSet.add(owner);
    const cityMatch = typeof findRecordedMapCity === 'function' ? findRecordedMapCity(x) : null;
    const countryName = x.country?.trim() || (cityMatch ? regionLabel(cityMatch[6]) : '') || (x.name.includes('，') ? x.name.split('，')[1]?.trim() : '');
    if (countryName) countrySet.add(countryName);
    const cityName = x.city?.trim() || (cityMatch ? (cityMatch[4] || cityMatch[0]) : '') || x.name.split(/[，,]/u)[0]?.trim();
    if (cityName) citySet.add((countryName || '') + '|' + cityName);

    const start = Date.parse(x.date + 'T00:00:00Z');
    const end = Date.parse((x.endDate || x.date) + 'T00:00:00Z');
    if (isExactTravelDay(x.date) && Number.isFinite(start) && Number.isFinite(end)) {
      for (let d = start; d <= end && d - start <= 3660 * 86400000; d += 86400000) days.add(d);
    }
    const y = travelYear(x.date);
    if (y) byYear.set(y, (byYear.get(y) || 0) + 1);
    const cont = continentOf(x);
    continents.set(cont, (continents.get(cont) || 0) + 1);
    const r = Number(x.rating);
    if (r >= 1 && r <= 5) ratingCounts[r]++;
    if (x.trip?.trim()) {
      const tk = x.trip.trim();
      tripGroups.set(tk, (tripGroups.get(tk) || 0) + 1);
    }
    totalPhotos += (x.images || []).length;
  }
  for (const w of wishlist) totalPhotos += (w.images || []).length;

  const chrono = [...visited].sort((a, b) => compareTravelRecords(a, b, false));
  let totalKm = 0;
  for (let i = 1; i < chrono.length; i++) {
    totalKm += haversineKm(+chrono[i - 1].lat, +chrono[i - 1].lng, +chrono[i].lat, +chrono[i].lng);
  }
  const countryCount = Math.max(countrySet.size, ownerSet.size);
  const worldPercent = Math.min(100, Math.round((countryCount / 195) * 1000) / 10);
  const earthLaps = (totalKm / 40075).toFixed(2);
  const namedMultiTrips = [...tripGroups.values()].filter(n => n >= 2).length;
  const topRated = [...visited]
    .filter(x => x.rating)
    .sort((a, b) => (+b.rating - +a.rating) || compareTravelRecords(a, b, true))
    .slice(0, 4);

  const badges = [
    { id: 'first', icon: '✦', title: '初遇世界', desc: '点亮第 1 个足迹', unlocked: visited.length >= 1, progress: `${Math.min(visited.length, 1)}/1` },
    { id: 'continent', icon: '◎', title: '跨洲行者', desc: '足迹跨越 2 个以上大洲', unlocked: continents.size >= 2, progress: `${Math.min(continents.size, 2)}/2 洲` },
    { id: 'tenk', icon: '✈', title: '万里同行', desc: '累计跨越 10,000 km', unlocked: totalKm >= 10000, progress: `${Math.min(100, Math.round(totalKm / 100))}%` },
    { id: 'equator', icon: '◉', title: '环绕赤道', desc: '累计跨越 40,075 km', unlocked: totalKm >= 40075, progress: `${Math.min(100, Math.round(totalKm / 400.75))}%` },
    { id: 'photos', icon: '▣', title: '光影收藏家', desc: '珍藏 4 张以上旅行照片', unlocked: totalPhotos >= 4, progress: `${Math.min(totalPhotos, 4)}/4 张` },
    { id: 'fivestar', icon: '★', title: '五星严选', desc: '标记至少 1 个五星挚爱地', unlocked: ratingCounts[5] >= 1, progress: `${Math.min(ratingCounts[5], 1)}/1` },
    { id: 'wishlist', icon: '✧', title: '星海心愿', desc: '收藏至少 1 个心愿目的地', unlocked: wishlist.length >= 1, progress: `${Math.min(wishlist.length, 1)}/1` },
    { id: 'route', icon: '↝', title: '航线建筑师', desc: '创建 2 站以上的命名旅程', unlocked: namedMultiTrips >= 1, progress: `${Math.min(namedMultiTrips, 1)}/1` }
  ];

  return {
    visited, wishlist, countryCount, worldPercent, cityCount: citySet.size,
    daysCount: days.size, totalPhotos, totalKm, earthLaps,
    continents, byYear: [...byYear.entries()].sort((a, b) => b[0].localeCompare(a[0])),
    ratingCounts, topRated, badges
  };
}

function renderStatsDashboard() {
  const data = computeAtlasAnalytics(visibleRecords);
  const maxYear = Math.max(1, ...data.byYear.map(([, c]) => c));
  const contOrder = ['亚洲', '欧洲', '北美洲', '大洋洲', '南美洲', '非洲', '南极洲'];
  const maxCont = Math.max(1, ...data.continents.values());
  const unlockedCount = data.badges.filter(b => b.unlocked).length;

  $('#statsContent').innerHTML = `
    <div class="stats-hero-note">
      <p>基于当前筛选共 <strong>${visibleRecords.length}</strong> 条记录（已点亮 ${data.visited.length} · 心愿清单 ${data.wishlist.length}）。</p>
      <div class="stats-hero-actions">
        <button type="button" class="primary" id="statsPosterBtn">✦ 生成旅行海报</button>
        <button type="button" class="secondary" id="statsExportBtn">导出备份</button>
        <button type="button" class="secondary" id="statsImportBtn">导入备份</button>
        <input type="file" id="statsImportFile" accept=".json,application/json" class="hidden">
      </div>
    </div>

    <div class="stat-grid stat-grid-rich">
      <div class="stat-card accent-gold">
        <strong>${data.countryCount}</strong>
        <small>国家 / 地区 · 占全球 ${data.worldPercent}%</small>
      </div>
      <div class="stat-card">
        <strong>${data.cityCount}</strong>
        <small>到访城市 / 站点</small>
      </div>
      <div class="stat-card accent-cold">
        <strong>${Math.round(data.totalKm).toLocaleString('zh-CN')} <span class="stat-unit">km</span></strong>
        <small>累计航程 · 约绕地球 ${data.earthLaps} 圈</small>
      </div>
      <div class="stat-card">
        <strong>${data.continents.size} <span class="stat-unit">/ 7</span></strong>
        <small>已踏足大洲</small>
      </div>
      <div class="stat-card">
        <strong>${data.daysCount}</strong>
        <small>精确记录天数</small>
      </div>
      <div class="stat-card">
        <strong>${data.totalPhotos}</strong>
        <small>珍藏照片 · 心愿 ${data.wishlist.length} 处</small>
      </div>
    </div>

    <div class="stats-split">
      <section class="stats-panel">
        <h3>大洲探索分布</h3>
        <div class="bar-chart">
          ${contOrder.filter(c => data.continents.has(c) || ['亚洲', '欧洲', '北美洲', '大洋洲'].includes(c)).map(c => {
            const n = data.continents.get(c) || 0;
            const pct = n ? Math.max(8, Math.round((n / maxCont) * 100)) : 0;
            return `<div class="bar-row"><span>${c}</span><div class="bar-track"><i style="width:${pct}%"></i></div><em>${n}</em></div>`;
          }).join('')}
        </div>
      </section>
      <section class="stats-panel">
        <h3>年度足迹节奏</h3>
        <div class="bar-chart">
          ${data.byYear.length ? data.byYear.map(([y, c]) => {
            const pct = Math.max(10, Math.round((c / maxYear) * 100));
            return `<div class="bar-row"><span>${esc(y)}</span><div class="bar-track warm"><i style="width:${pct}%"></i></div><em>${c} 站</em></div>`;
          }).join('') : '<p class="stats-empty">暂无带年份的足迹记录</p>'}
        </div>
      </section>
    </div>

    <section class="stats-panel">
      <div class="stats-panel-head">
        <h3>旅行者成就徽章</h3>
        <span>已解锁 ${unlockedCount} / ${data.badges.length}</span>
      </div>
      <div class="badge-grid">
        ${data.badges.map(b => `
          <div class="badge-card ${b.unlocked ? 'unlocked' : 'locked'}">
            <span class="badge-icon" aria-hidden="true">${b.icon}</span>
            <div class="badge-body">
              <strong>${b.title}</strong>
              <small>${b.desc}</small>
            </div>
            <em class="badge-progress">${b.unlocked ? '已解锁' : b.progress}</em>
          </div>
        `).join('')}
      </div>
    </section>

    <section class="stats-panel">
      <h3>挚爱目的地</h3>
      ${data.topRated.length ? `<div class="top-places">${data.topRated.map(r => `
        <button type="button" class="top-place-item" data-jump-id="${esc(r.id)}">
          <span><b>${esc(r.name)}</b><small>${esc(displayTravelDate(r.date))}</small></span>
          <em class="top-stars">${'★'.repeat(+r.rating)}</em>
        </button>
      `).join('')}</div>` : '<p class="stats-empty">给你的旅行打上星级评分，这里会展示挚爱榜单。</p>'}
    </section>
  `;

  $('#statsPosterBtn').onclick = () => {
    $('#statsOverlay').classList.add('hidden');
    openPosterModal('atlas');
  };
  $('#statsExportBtn').onclick = exportAtlasBackup;
  $('#statsImportBtn').onclick = () => $('#statsImportFile').click();
  $('#statsImportFile').onchange = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void importAtlasBackup(file);
  };
  $('#statsContent').querySelectorAll('[data-jump-id]').forEach(btn => {
    btn.onclick = () => {
      $('#statsOverlay').classList.add('hidden');
      show(btn.dataset.jumpId);
    };
  });
}

function exportAtlasBackup() {
  const payload = {
    app: 'shiguang-earth',
    version: 2,
    exportedAt: new Date().toISOString(),
    language: mapLanguage,
    records: records.map(r => ({ ...r }))
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `shiguang-earth-backup-${travelLocalDay()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`已导出 ${records.length} 条旅行记录备份`, 'success');
}

async function importAtlasBackup(file) {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const incoming = Array.isArray(parsed) ? parsed : parsed?.records;
    if (!Array.isArray(incoming) || !incoming.length) throw Error('备份文件中没有有效的旅行记录。');
    const sanitized = [];
    for (const item of incoming) {
      if (!item || typeof item.name !== 'string' || !Number.isFinite(Number(item.lat)) || !Number.isFinite(Number(item.lng))) continue;
      sanitized.push({
        ...item,
        id: typeof item.id === 'string' && item.id ? item.id : (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)),
        date: typeof item.date === 'string' ? item.date : '',
        lat: Number(item.lat),
        lng: Number(item.lng),
        status: item.status === 'wishlist' ? 'wishlist' : 'visited',
        images: Array.isArray(item.images) ? item.images.filter(ref => typeof ref === 'string' && (!isTravelPhotoRef(ref) || records.some(r => r.images?.includes(ref)))) : []
      });
    }
    if (!sanitized.length) throw Error('未能识别有效的地点坐标记录。');
    const existingIds = new Set(records.map(r => r.id));
    const fresh = sanitized.filter(r => !existingIds.has(r.id));
    if (!fresh.length) {
      showToast('备份中的记录已全部存在，无需重复导入。', 'info');
      return;
    }
    records = [...records, ...fresh];
    save();
    redraw();
    renderStatsDashboard();
    showToast(`成功导入 ${fresh.length} 条新旅行记录`, 'success');
  } catch (err) {
    showToast(err.message || '导入失败，请检查 JSON 备份文件格式。', 'error');
  }
}

/* Canvas Poster & Postcard Generator */
let posterState = { mode: 'atlas', record: null, theme: 'nocturne', dataUrl: '' };

function roundRectPath(c, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

function wrapCanvasText(c, text, x, y, maxWidth, lineHeight, maxLines) {
  const chars = Array.from(String(text || ''));
  const lines = [];
  let line = '';
  for (const ch of chars) {
    if (ch === '\n') {
      lines.push(line);
      line = '';
      continue;
    }
    const test = line + ch;
    if (c.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines && shown.length) {
    shown[shown.length - 1] = shown[shown.length - 1].slice(0, -1) + '…';
  }
  shown.forEach((l, i) => c.fillText(l, x, y + i * lineHeight));
  return shown.length;
}

function drawQrOnCanvas(c, url, x, y, size) {
  if (typeof qrcode !== 'function') return;
  try {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const count = qr.getModuleCount();
    const pad = 10;
    roundRectPath(c, x, y, size, size, 16);
    c.fillStyle = '#ffffff';
    c.fill();
    const cell = (size - pad * 2) / count;
    c.fillStyle = '#0c1324';
    for (let r = 0; r < count; r++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(r, col)) {
          c.fillRect(x + pad + col * cell, y + pad + r * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
  } catch {}
}

function captureEarthGlobeSquare(size, marginFactor = 1.12) {
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const g = out.getContext('2d');
  const view = lastEarthView;
  const hostW = host.clientWidth, hostH = host.clientHeight;
  if (!view || !hostW || !hostH) return out;
  const margin = view.radius * marginFactor;
  const srcX = view.cx - margin;
  const srcY = view.cy - margin;
  const srcSize = margin * 2;

  const drawLayer = (layerCanvas, layerW, layerH, offsetX = 0, offsetY = 0) => {
    if (!layerCanvas || !layerCanvas.width || !layerCanvas.height) return;
    const scaleX = layerCanvas.width / layerW;
    const scaleY = layerCanvas.height / layerH;
    g.drawImage(
      layerCanvas,
      (srcX + offsetX) * scaleX, (srcY + offsetY) * scaleY, srcSize * scaleX, srcSize * scaleY,
      0, 0, size, size
    );
  };

  const spaceCanvas = atlas.querySelector('.earth-space');
  if (spaceCanvas) {
    const worldRect = host.getBoundingClientRect();
    const atlasRect = atlas.getBoundingClientRect();
    drawLayer(spaceCanvas, atlas.clientWidth, hostH, worldRect.left - atlasRect.left, worldRect.top - atlasRect.top);
  }
  if (earthSurface?.canvas && !earthSurface.canvas.hidden) {
    drawLayer(earthSurface.canvas, hostW, hostH);
  }
  drawLayer(canvas, hostW, hostH);
  return out;
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function renderAtlasPosterCanvas(theme) {
  const W = 1080, H = 1520;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const isGold = theme === 'aurora';

  const bg = g.createLinearGradient(0, 0, W, H);
  if (isGold) {
    bg.addColorStop(0, '#131628');
    bg.addColorStop(0.5, '#1a1a2e');
    bg.addColorStop(1, '#0c0f1c');
  } else {
    bg.addColorStop(0, '#0a1122');
    bg.addColorStop(0.5, '#101b36');
    bg.addColorStop(1, '#060a14');
  }
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  const glow = g.createRadialGradient(W * 0.5, 510, 80, W * 0.5, 510, 520);
  glow.addColorStop(0, isGold ? 'rgba(243,204,126,0.16)' : 'rgba(116,166,255,0.20)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  // Outer card frame
  roundRectPath(g, 38, 38, W - 76, H - 76, 36);
  g.strokeStyle = isGold ? 'rgba(243,204,126,0.28)' : 'rgba(157,188,255,0.24)';
  g.lineWidth = 2;
  g.stroke();

  // Header
  g.fillStyle = isGold ? '#f3cc7e' : '#9dbcff';
  g.font = '600 22px Manrope, "Microsoft YaHei UI", sans-serif';
  g.fillText('SHIGUANG TRAVEL ATLAS · 拾光地球', 84, 118);

  g.fillStyle = '#f2f5fc';
  g.font = '600 62px Manrope, "Microsoft YaHei UI", sans-serif';
  const accountLabel = typeof travelAccount === 'object' && travelAccount?.id ? `${travelAccount.id} 的旅行地图` : '我的 3D 旅行足迹';
  g.fillText(accountLabel, 84, 194);

  // Globe snapshot (tightly framed so the atmospheric corona hugs the subtle ring)
  const globeSize = 626;
  const gx = (W - globeSize) / 2, gy = 228;
  const snapshot = captureEarthGlobeSquare(globeSize, 1.04);
  g.save();
  g.beginPath();
  g.arc(W / 2, gy + globeSize / 2, globeSize / 2 - 2, 0, Math.PI * 2);
  g.clip();
  g.drawImage(snapshot, gx, gy, globeSize, globeSize);
  g.restore();

  g.beginPath();
  g.arc(W / 2, gy + globeSize / 2, globeSize / 2 - 1, 0, Math.PI * 2);
  g.strokeStyle = isGold ? 'rgba(243,204,126,0.26)' : 'rgba(157,188,255,0.22)';
  g.lineWidth = 1.5;
  g.stroke();

  // Metrics row
  const data = computeAtlasAnalytics(visibleRecords);
  const cards = [
    { val: String(data.countryCount), label: '国家 / 地区' },
    { val: String(data.visited.length), label: '已点亮足迹' },
    { val: Math.round(data.totalKm).toLocaleString('zh-CN'), label: '跨越里程 (km)' },
    { val: String(data.totalPhotos), label: '珍藏照片' }
  ];
  const cardW = (W - 168 - 42) / 4;
  cards.forEach((item, idx) => {
    const cx = 84 + idx * (cardW + 14);
    const cy = 895;
    roundRectPath(g, cx, cy, cardW, 134, 22);
    g.fillStyle = 'rgba(255,255,255,0.045)';
    g.fill();
    g.strokeStyle = 'rgba(180,204,244,0.16)';
    g.lineWidth = 1.5;
    g.stroke();

    g.fillStyle = idx === 0 ? '#f3cc7e' : idx === 2 ? '#9dbcff' : '#f4f7ff';
    g.font = '600 40px Manrope, "Microsoft YaHei UI", sans-serif';
    g.fillText(item.val, cx + 24, cy + 68);
    g.fillStyle = '#a4b2ce';
    g.font = '400 20px Manrope, "Microsoft YaHei UI", sans-serif';
    g.fillText(item.label, cx + 24, cy + 106);
  });

  // Destination pills
  g.fillStyle = '#8fa0c2';
  g.font = '600 20px Manrope, "Microsoft YaHei UI", sans-serif';
  g.fillText('足迹一览', 84, 1084);
  let px = 84, py = 1110;
  const maxPlaces = data.visited.slice(0, 12);
  g.font = '500 22px Manrope, "Microsoft YaHei UI", sans-serif';
  for (const r of maxPlaces) {
    const label = '✦ ' + r.name;
    const tw = g.measureText(label).width + 36;
    if (px + tw > W - 84) { px = 84; py += 56; }
    if (py > 1230) break;
    roundRectPath(g, px, py, tw, 44, 22);
    g.fillStyle = isGold ? 'rgba(243,204,126,0.12)' : 'rgba(157,188,255,0.12)';
    g.fill();
    g.fillStyle = '#e7edf9';
    g.fillText(label, px + 18, py + 30);
    px += tw + 12;
  }

  // Footer + QR
  const shareUrl = location.protocol === 'file:' ? 'https://shiguang-earth.litawang271.workers.dev/' : location.origin + '/';
  g.strokeStyle = 'rgba(160,184,225,0.18)';
  g.beginPath(); g.moveTo(84, 1300); g.lineTo(W - 84, 1300); g.stroke();
  drawQrOnCanvas(g, shareUrl, W - 84 - 134, 1324, 134);
  g.fillStyle = '#edf1fa';
  g.font = '600 28px Manrope, "Microsoft YaHei UI", sans-serif';
  g.fillText('把走过的山海与光影，留在同一颗星球上。', 84, 1372);
  g.fillStyle = '#97a7c6';
  g.font = '400 20px Manrope, "Microsoft YaHei UI", sans-serif';
  g.fillText(`生成于 ${travelLocalDay()} · 扫码访问拾光地球`, 84, 1414);
  g.fillText(shareUrl, 84, 1446);
  return c;
}

async function renderPlacePostcardCanvas(record, theme) {
  const W = 1080, H = 1380;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const isWarm = theme === 'aurora';

  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, isWarm ? '#1b1828' : '#0e1629');
  bg.addColorStop(1, isWarm ? '#0f0d18' : '#070b15');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  roundRectPath(g, 42, 42, W - 84, H - 84, 34);
  g.fillStyle = 'rgba(255,255,255,0.03)';
  g.fill();
  g.strokeStyle = isWarm ? 'rgba(243,204,126,0.28)' : 'rgba(157,188,255,0.24)';
  g.lineWidth = 2;
  g.stroke();

  // Photo frame
  const fx = 84, fy = 86, fw = W - 168, fh = 680;
  g.save();
  roundRectPath(g, fx, fy, fw, fh, 26);
  g.clip();
  const coverRef = record.images?.[record.coverIndex] || record.images?.[0];
  let photoDrawn = false;
  if (coverRef) {
    try {
      const { url } = await travelPhotoUrl(coverRef, true);
      const img = await loadImageElement(url);
      const scale = Math.max(fw / img.naturalWidth, fh / img.naturalHeight);
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      g.drawImage(img, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);
      photoDrawn = true;
    } catch {}
  }
  if (!photoDrawn) {
    const snap = captureEarthGlobeSquare(Math.max(fw, fh));
    g.drawImage(snap, fx, fy - (fw - fh) / 2, fw, fw);
  }
  const shade = g.createLinearGradient(0, fy + fh - 220, 0, fy + fh);
  shade.addColorStop(0, 'rgba(8,12,24,0)');
  shade.addColorStop(1, 'rgba(8,12,24,0.82)');
  g.fillStyle = shade;
  g.fillRect(fx, fy, fw, fh);
  g.restore();

  // Coordinate badge on photo
  const coordText = formatCoord(record.lat, record.lng);
  g.font = '600 21px Manrope, monospace';
  const cw = g.measureText(coordText).width + 36;
  roundRectPath(g, fx + 26, fy + 26, cw, 44, 22);
  g.fillStyle = 'rgba(10,16,32,0.72)';
  g.fill();
  g.fillStyle = '#dce6fa';
  g.fillText(coordText, fx + 44, fy + 55);

  // Status badge on photo
  const statusText = isWishlistRecord(record) ? '✧ 心愿目的地' : '✦ 已点亮足迹';
  const sw = g.measureText(statusText).width + 34;
  roundRectPath(g, fx + fw - sw - 26, fy + 26, sw, 44, 22);
  g.fillStyle = isWishlistRecord(record) ? 'rgba(126,200,255,0.24)' : 'rgba(243,204,126,0.24)';
  g.fill();
  g.fillStyle = isWishlistRecord(record) ? '#9dd8ff' : '#f7d894';
  g.fillText(statusText, fx + fw - sw - 9, fy + 55);

  // Title & Date
  g.fillStyle = '#f5f8ff';
  g.font = '600 58px Manrope, "Microsoft YaHei UI", sans-serif';
  g.fillText(record.name.slice(0, 18), 84, 850);

  g.fillStyle = isWarm ? '#f3cc7e' : '#9dbcff';
  g.font = '500 25px Manrope, "Microsoft YaHei UI", sans-serif';
  const subParts = [isWishlistRecord(record) ? '心愿清单' : displayTravelDate(record.date), record.trip, record.weather].filter(Boolean);
  g.fillText(subParts.join('  ·  '), 84, 902);

  if (record.rating) {
    g.fillStyle = '#f3cc7e';
    g.font = '400 28px sans-serif';
    g.fillText('★'.repeat(+record.rating) + '☆'.repeat(5 - +record.rating), 84, 952);
  }

  // Notes
  g.fillStyle = '#d3dcef';
  g.font = '400 28px Manrope, "Microsoft YaHei UI", sans-serif';
  wrapCanvasText(g, record.notes || '把走过的山海与当下的光影，定格在这一刻。', 84, record.rating ? 1020 : 972, W - 168, 44, 4);

  // Footer
  g.strokeStyle = 'rgba(160,184,225,0.18)';
  g.beginPath(); g.moveTo(84, 1210); g.lineTo(W - 84, 1210); g.stroke();
  g.fillStyle = '#edf1fa';
  g.font = '600 26px Manrope, "Microsoft YaHei UI", sans-serif';
  g.fillText('拾光地球 · SHIGUANG TRAVEL ATLAS', 84, 1272);
  g.fillStyle = '#8fa1c2';
  g.font = '400 20px Manrope, "Microsoft YaHei UI", sans-serif';
  g.fillText('3D 互动旅行足迹与回忆手账', 84, 1306);
  const shareUrl = location.protocol === 'file:' ? 'https://shiguang-earth.litawang271.workers.dev/' : location.origin + '/';
  drawQrOnCanvas(g, shareUrl, W - 84 - 96, 1226, 96);
  return c;
}

async function refreshPosterPreview() {
  const preview = $('#posterPreview');
  const status = $('#posterStatus');
  const download = $('#posterDownload');
  status.textContent = '正在高清渲染海报…';
  download.disabled = true;
  try {
    const outCanvas = posterState.mode === 'postcard' && posterState.record
      ? await renderPlacePostcardCanvas(posterState.record, posterState.theme)
      : await renderAtlasPosterCanvas(posterState.theme);
    posterState.dataUrl = outCanvas.toDataURL('image/png');
    preview.src = posterState.dataUrl;
    preview.classList.remove('hidden');
    download.disabled = false;
    status.textContent = posterState.mode === 'postcard'
      ? `明信片已就绪（1080 × 1380 PNG）`
      : `旅行海报已就绪（1080 × 1520 PNG）`;
  } catch (err) {
    status.textContent = '海报渲染失败：' + (err?.message || '请重试');
  }
}

function openPosterModal(mode = 'atlas', record = null) {
  posterState = { mode, record, theme: posterState.theme || 'nocturne', dataUrl: '' };
  $('#posterTitle').textContent = mode === 'postcard' ? `${record?.name || '旅行'} · 明信片` : '生成旅行足迹海报';
  $('#posterOverlay').classList.remove('hidden');
  document.querySelectorAll('[data-poster-theme]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.posterTheme === posterState.theme));
  });
  void refreshPosterPreview();
}

function bindTravelExtras() {
  const posterOverlay = $('#posterOverlay');
  if (posterOverlay) {
    $('#posterClose').onclick = () => posterOverlay.classList.add('hidden');
    document.querySelectorAll('[data-poster-theme]').forEach(btn => {
      btn.onclick = () => {
        posterState.theme = btn.dataset.posterTheme;
        document.querySelectorAll('[data-poster-theme]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        void refreshPosterPreview();
      };
    });
    $('#posterDownload').onclick = () => {
      if (!posterState.dataUrl) return;
      const a = document.createElement('a');
      a.href = posterState.dataUrl;
      const slug = posterState.mode === 'postcard' && posterState.record
        ? posterState.record.name.replace(/[^\p{L}\p{N}_-]+/gu, '-')
        : 'atlas';
      a.download = `shiguang-${slug}-${travelLocalDay()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('高清 PNG 海报已开始下载', 'success');
    };
  }

  const headerPoster = $('#posterHeaderBtn');
  if (headerPoster) headerPoster.onclick = () => openPosterModal('atlas');

  const helpOverlay = $('#shortcutsOverlay');
  const helpBtn = $('#earthHelp');
  if (helpBtn && helpOverlay) {
    helpBtn.onclick = () => helpOverlay.classList.remove('hidden');
    $('#shortcutsClose').onclick = () => helpOverlay.classList.add('hidden');
  }

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (posterOverlay && !posterOverlay.classList.contains('hidden')) {
        event.preventDefault();
        posterOverlay.classList.add('hidden');
        return;
      }
      if (helpOverlay && !helpOverlay.classList.contains('hidden')) {
        event.preventDefault();
        helpOverlay.classList.add('hidden');
        return;
      }
    }
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.matches('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open], .overlay:not(.hidden)')) return;
    if (event.key === '/') {
      event.preventDefault();
      if ($('#sidebar').classList.contains('closed')) $('#sidebarHandle').click();
      $('#search').focus();
    } else if (event.key === 'n' || event.key === 'N') {
      event.preventDefault();
      openForm();
    } else if (event.key === ' ') {
      event.preventDefault();
      if (replayActive) $('#replayPause').click();
      else $('#earthOrbit').click();
    } else if (event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      if (replayActive) stopReplay();
      else $('#replayButton').click();
    } else if (event.key === 'g' || event.key === 'G') {
      event.preventDefault();
      $('#earthWander')?.click();
    } else if (event.key === '?') {
      event.preventDefault();
      helpOverlay?.classList.remove('hidden');
    }
  });
}
