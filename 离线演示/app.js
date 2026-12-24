const $=s=>document.querySelector(s), key='travel-globe-course-demo-v1';
function defaultTravelRecords() {
  return [
    {
      id:'sample1', name:'京都，日本', date:'2024-04-08', lat:35.0116, lng:135.7681, rating:5,
      country:'日本', city:'京都', trip:'东亚春日巡礼', weather:'晴朗微风', tags:'赏樱、古迹、摄影',
      status:'visited',
      notes:'示例旅程 · 沿着鸭川散步，在伏见稻荷与岚山竹林间把春天留在记忆里。',
      images:['demo-photos/kyoto-inari.webp','demo-photos/kyoto-arashiyama.webp'],
      demoPhotosAdded:true
    },
    {
      id:'sample3', name:'上海，中国', date:'2024-04-03', lat:31.2304, lng:121.4737, rating:5,
      country:'中国', city:'上海', trip:'东亚春日巡礼', weather:'多云转晴', tags:'城市漫步、夜景、咖啡',
      status:'visited',
      notes:'示例旅程 · 从黄浦江畔启程，沿着东亚春日航线飞往关西。',
      images:['demo-photos/shanghai-bund.jpg'],
      demoPhotosAdded:true
    },
    {
      id:'sample2', name:'巴黎，法国', date:'2023-09-16', lat:48.8566, lng:2.3522, rating:4,
      country:'法国', city:'巴黎', trip:'欧陆秋日漫步', weather:'秋高气爽', tags:'艺术、日落、城市漫步',
      status:'visited',
      notes:'示例旅程 · 在塞纳河边等待金色日落，铁塔亮灯的一刻浪漫无比。',
      images:['demo-photos/paris-eiffel.webp','demo-photos/paris-seine.webp'],
      demoPhotosAdded:true
    },
    {
      id:'sample4', name:'雷克雅未克，冰岛', date:'', lat:64.1466, lng:-21.9426, rating:null,
      country:'冰岛', city:'雷克雅未克', tags:'极光、冰川、自驾',
      status:'wishlist',
      notes:'心愿示例 · 期待在冬夜里驱车前往黑沙滩，追逐一场绿色极光。',
      images:[]
    }
  ];
}

function guestTravelRecords() {
  const demo = defaultTravelRecords();
  const archive = accountGuestArchive();
  if (!archive) return demo;
  return archive.records.map(record=>{
    const sample = demo.find(item=>item.id===record.id);
    const unedited = sample && ['name','date','lat','lng','rating','notes'].every(field=>record[field]===sample[field]);
    if (!unedited || record.demoPhotosAdded || record.images?.length) return record;
    return {...record,images:sample.images,demoPhotosAdded:true};
  });
}

let records = guestTravelRecords();
let selected=null, zoom=1, visibleRecords=[], collapsedYears=new Set(), replayTimer=null, replayIndex=0, replayItems=[], replayPaused=false, animation=0;
let statusFilter='', tagFilter='';
let earthLighting = accountStorage(localStorage,'travel-earth-lighting') || 'realtime';
let earthRoutes = accountStorage(localStorage,'travel-earth-routes') || 'trip';
if ($('#earthLighting')) $('#earthLighting').value = earthLighting;
if ($('#earthRoutes')) $('#earthRoutes').value = earthRoutes;

const save=()=>{ if (!accountScheduleSync()) localStorage.setItem(key,JSON.stringify(records)); };
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const host=$('#globe'), canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');canvas.className = 'earth-overlay';
host.appendChild(canvas);
const atlas = $('.atlas');
const earthBackdrop = createEarthBackdrop(atlas);
const earthSurface = typeof createEarthSurface === 'function' && typeof earthTextureData === 'string'
  ? createEarthSurface(host, canvas, () => draw()) : null;
let lon = 112, lat = 26, hitPoints = [], lastEarthView = null;
let footprintMode='city',footprintYears=[],footprintCutoff='',litOwners=new Set();

function pointInRing(lng,lat,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){let xi=ring[i][0],xj=ring[j][0],yi=ring[i][1],yj=ring[j][1];if(Math.abs(xi-xj)>180){if(xi<0)xi+=360;if(xj<0)xj+=360}let x=lng;if(Math.max(xi,xj)>180&&x<0)x+=360;if((yi>lat)!=(yj>lat)&&x<(xj-xi)*(lat-yi)/(yj-yi)+xi)inside=!inside}return inside}
function recordOwner(record){let lng=Number(record.lng),lat=Number(record.lat);if(!Number.isFinite(lng)||!Number.isFinite(lat))return -1;for(let i=0;i<countryPolygons.length;i++){let rings=countryPolygons[i];if(pointInRing(lng,lat,rings[0])&&!rings.slice(1).some(r=>pointInRing(lng,lat,r)))return countryOwners[i]}return -1}

function updateFootprint(){
  let base=filtered();
  let years=[...new Set(base.map(x=>travelYear(x.date)).filter(Boolean))].sort();
  footprintYears=years;
  let slider=$('#footprintYear');
  slider.max=years.length;
  let value=footprintCutoff?years.filter(y=>y<=footprintCutoff).length:years.length;
  slider.value=value;
  visibleRecords=base.filter(x=>!footprintCutoff||(travelYear(x.date)&&travelYear(x.date)<=footprintCutoff));
  litOwners=new Set(visibleRecords.filter(x=>!isWishlistRecord(x)).map(recordOwner).filter(x=>x>=0));
  $('#footprintLabel').textContent=footprintCutoff?(value?footprintCutoff+' 年及以前':'尚无足迹'):'全部时间';
  const visitedCount = visibleRecords.filter(x=>!isWishlistRecord(x)).length;
  const wishCount = visibleRecords.length - visitedCount;
  $('#footprintSummary').textContent=footprintMode==='city'
    ? visitedCount+' 处已点亮'+(wishCount?' · '+wishCount+' 处心愿':'')
    : litOwners.size+' 个国家或地区 · 基于坐标匹配着色';
}

function toVector(la,lo){let a=la*Math.PI/180,b=lo*Math.PI/180;return [Math.cos(a)*Math.cos(b),Math.sin(a),Math.cos(a)*Math.sin(b)]}
function project(la,lo){let p=la*Math.PI/180, d=(lo-lon)*Math.PI/180, q=lat*Math.PI/180;let x=Math.cos(p)*Math.sin(d),y=Math.sin(p)*Math.cos(q)-Math.cos(p)*Math.cos(d)*Math.sin(q),z=Math.sin(p)*Math.sin(q)+Math.cos(p)*Math.cos(d)*Math.cos(q);return {x,y,z}}
function projectVec(v, axes, cx, cy, r, alt = 1) {
  const [ex, , ez, nx, ny, nz, fx, fy, fz] = axes;
  const a = v[0] * alt, b = v[1] * alt, c = v[2] * alt;
  const x = cx + (ex * a + ez * c) * r;
  const y = cy - (nx * a + ny * b + nz * c) * r;
  const depth = fx * a + fy * b + fz * c;
  return { x, y, depth };
}

const earthBoundaryRings = countryPolygons.map(rings => rings.map(ring => {
  const points = [];
  for (let i = 0; i < ring.length; i++) {
    const [lng, lat] = ring[i];
    const [prevLng, prevLat] = ring[(i + ring.length - 1) % ring.length];
    const delta = ((lng - prevLng + 540) % 360) - 180;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(delta), Math.abs(lat - prevLat)) / 2));
    for (let step = 1; step <= steps; step++) {
      const fraction = step / steps;
      points.push(toVector(prevLat + (lat - prevLat) * fraction, prevLng + delta * fraction));
    }
  }
  return points;
}));

function drawGraticule(cx, cy, radius) {
  ctx.strokeStyle = '#cfe2ff36';
  ctx.lineWidth = 0.65;
  function trace(coordinates) {
    ctx.beginPath();
    let visible = false;
    for (const [la, lo] of coordinates) {
      const point = project(la, lo);
      if (point.z >= 0) {
        const x = cx + point.x * radius;
        const y = cy - point.y * radius;
        if (visible) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      visible = point.z >= 0;
    }
    ctx.stroke();
  }
  const step = zoom >= 5 ? 5 : zoom >= 2 ? 10 : 30;
  for (let la = -90 + step; la < 90; la += step) {
    trace(Array.from({ length: 181 }, (_, i) => [la, -180 + i * 2]));
  }
  for (let lo = -180; lo < 180; lo += step) {
    trace(Array.from({ length: 91 }, (_, i) => [-90 + i * 2, lo]));
  }
}

function drawCountryBoundaries(cx, cy, radius, textured) {
  const [ex, , ez, nx, ny, nz, fx, fy, fz] = earthCamera(lat, lon);
  for (let i = 0; i < earthBoundaryRings.length; i++) {
    ctx.beginPath();
    for (const ring of earthBoundaryRings[i]) {
      let active = false;
      let previous;
      for (let j = 0; ring.length && j <= ring.length; j++) {
        const [a, b, c] = ring[j % ring.length];
        const x = cx + (ex * a + ez * c) * radius;
        const y = cy - (nx * a + ny * b + nz * c) * radius;
        const depth = fx * a + fy * b + fz * c;
        if (previous && (depth >= 0) !== (previous.depth >= 0)) {
          const t = previous.depth / (previous.depth - depth);
          const limbX = previous.x + (x - previous.x) * t;
          const limbY = previous.y + (y - previous.y) * t;
          if (active) ctx.lineTo(limbX, limbY);
          else ctx.moveTo(limbX, limbY);
        } else if (!previous && depth >= 0) {
          ctx.moveTo(x, y);
        }
        if (previous && depth >= 0) ctx.lineTo(x, y);
        active = depth >= 0;
        previous = { x, y, depth };
      }
    }
    const visited = footprintMode === 'country' && litOwners.has(countryOwners[i]);
    if (!textured || visited) {
      ctx.fillStyle = visited ? (textured ? '#f0c46768' : '#b69855') : '#4d6558';
      ctx.fill('evenodd');
    }
    ctx.strokeStyle = visited ? '#f8dc949e' : (textured ? '#d4e2ec66' : '#b0c0a477');
    ctx.lineWidth = visited ? 1.15 : (zoom >= 3 ? 0.85 : 0.62);
    ctx.stroke();
  }
}

function drawFlightArcs(cx, cy, r) {
  if (earthRoutes === 'off') return;
  const axes = earthCamera(lat, lon);
  const routeGroups = [];
  if (earthRoutes === 'all') {
    const stops = visibleRecords.filter(x => !isWishlistRecord(x)).sort((a, b) => compareTravelRecords(a, b, false));
    if (stops.length >= 2) routeGroups.push({ stops, color: '#9dbcff' });
  } else {
    const groups = new Map();
    for (const x of visibleRecords) {
      if (isWishlistRecord(x) || !x.trip?.trim() || !isExactTravelDay(x.date)) continue;
      const k = x.trip.trim();
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    }
    for (const stops of groups.values()) {
      stops.sort((a, b) => a.date.localeCompare(b.date));
      if (stops.length >= 2) routeGroups.push({ stops, color: '#f3cf7a' });
    }
  }
  if (!routeGroups.length) return;

  const pulsePhase = ((performance.now() / 3400) % 1);
  for (const group of routeGroups) {
    for (let i = 1; i < group.stops.length; i++) {
      const a = group.stops[i - 1], b = group.stops[i];
      const va = toVector(+a.lat, +a.lng), vb = toVector(+b.lat, +b.lng);
      const dot = Math.max(-1, Math.min(1, va[0]*vb[0] + va[1]*vb[1] + va[2]*vb[2]));
      const ang = Math.acos(dot);
      if (ang < 0.002) continue;
      const den = Math.sin(ang);
      const lift = Math.min(0.16, ang * 0.095);
      const steps = 64;
      const pts = [];
      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        const u = den < 1e-5 ? 1 - t : Math.sin((1 - t) * ang) / den;
        const v = den < 1e-5 ? t : Math.sin(t * ang) / den;
        const V = [va[0]*u + vb[0]*v, va[1]*u + vb[1]*v, va[2]*u + vb[2]*v];
        const alt = 1 + Math.sin(Math.PI * t) * lift;
        const p = projectVec(V, axes, cx, cy, r, alt);
        const distSq = (p.x - cx) ** 2 + (p.y - cy) ** 2;
        p.visible = p.depth >= 0 || distSq > r * r * 0.992;
        pts.push(p);
      }

      // Outer luminous glow stroke
      ctx.save();
      ctx.beginPath();
      let active = false;
      for (const p of pts) {
        if (p.visible) {
          if (!active) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
          active = true;
        } else active = false;
      }
      ctx.strokeStyle = group.color + '44';
      ctx.lineWidth = 4.2;
      ctx.stroke();

      ctx.setLineDash([5, 5]);
      ctx.lineDashOffset = -(performance.now() / 65);
      ctx.strokeStyle = group.color + 'cc';
      ctx.lineWidth = 1.65;
      ctx.stroke();
      ctx.setLineDash([]);

      // Moving light particle along the elevated arc
      const pIdx = Math.min(steps, Math.floor(pulsePhase * steps));
      const spark = pts[pIdx];
      if (spark && spark.visible) {
        ctx.shadowColor = group.color;
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(spark.x, spark.y, 2.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

function draw() {
  const focusProgress = updateEarthFocus();
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(w * dpr), pixelHeight = Math.round(h * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!earthFocused && focusProgress === 0) earthOverviewCompact = w < 700;
  const compact = earthOverviewCompact ?? (w < 700);
  const overviewRadius = compact ? Math.min(w * 0.42, h * 0.29) : Math.min(w * 0.32, h * 0.39, 380);
  const focusRadius = Math.min(w * 0.44, h * 0.38, 380);
  const r = blendView(overviewRadius, focusRadius, focusProgress) * zoom;
  const cx = w * blendView(compact ? 0.5 : 0.58, 0.5, focusProgress);
  const cy = h * blendView(compact ? 0.54 : 0.53, 0.5, focusProgress);
  lastEarthView = { cx, cy, radius:r, latitude:lat, longitude:lon };

  const telemetry = $('#earthTelemetry');
  if (telemetry) telemetry.textContent = `${formatCoord(lat, lon)} · ${zoom.toFixed(1)}×`;

  const lightModeNum = earthLighting === 'day' ? 1 : earthLighting === 'night' ? 2 : 0;
  earthBackdrop?.paint({ w:atlas.clientWidth, h, dpr, latitude:lat, longitude:lon });
  const textured = earthSurface?.paint({ w, h, dpr, cx, cy, radius: r, latitude: lat, longitude: lon, zoom, lightMode: lightModeNum }) ?? false;
  $('#earthCredit').classList.toggle('hidden', !textured);

  // Subtle outer atmospheric corona
  const corona = ctx.createRadialGradient(cx, cy, r * 0.94, cx, cy, r * 1.15);
  corona.addColorStop(0, lightModeNum === 2 ? 'rgba(94,142,226,0.22)' : 'rgba(116,174,255,0.26)');
  corona.addColorStop(0.45, 'rgba(84,140,240,0.08)');
  corona.addColorStop(1, 'rgba(84,140,240,0)');
  ctx.fillStyle = corona;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (!textured) {
    ctx.fillStyle = '#1b2c3b';
    ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  }
  drawCountryBoundaries(cx, cy, r, textured);
  if (zoom >= 2.3 && typeof drawEarthProvinces === 'function') drawEarthProvinces(ctx, { cx, cy, r, w, h, lat, lon });
  if ($('#earthGrid').checked) drawGraticule(cx, cy, r);
  ctx.restore();

  // Draw elevated flight arcs (allowed to arch above limb)
  drawFlightArcs(cx, cy, r);

  // Draw footprints & labels clipped gently
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 16, 0, Math.PI * 2);
  ctx.clip();
  hitPoints = [];
  const clusters = [];
  for (const x of visibleRecords) {
    const p = project(+x.lat, +x.lng);
    if (p.z <= 0) continue;
    const px = cx + p.x * r, py = cy - p.y * r;
    const cluster = clusters.find(c => Math.hypot(c.x - px, c.y - py) < (zoom > 1.6 ? 10 : 24));
    if (cluster) cluster.items.push(x);
    else clusters.push({ x: px, y: py, items: [x] });
  }
  const activeId = replayActive ? replayItems[replayIndex]?.record?.id : selected;
  const breath = earthReducedMotion.matches ? 0.5 : (0.5 + 0.5 * Math.sin(performance.now() / 680));

  for (const c of clusters) {
    const px = c.x, py = c.y;
    hitPoints.push(c);
    const allWishlist = c.items.every(isWishlistRecord);
    const hasActive = activeId && c.items.some(item => item.id === activeId);
    const coreColor = allWishlist ? '#89d7ff' : '#f5d48a';
    const glowColor = allWishlist ? '#6ec4ff' : '#f8c96d';

    if (hasActive) {
      ctx.strokeStyle = allWishlist ? 'rgba(137,215,255,0.85)' : 'rgba(255,134,119,0.92)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(px, py, (c.items.length > 1 ? 18 : 13) + breath * 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.shadowColor = glowColor;
    ctx.shadowBlur = hasActive ? 24 : 18;
    ctx.fillStyle = coreColor;
    if (allWishlist && c.items.length === 1) {
      // Diamond pin for wishlist destinations
      const s = 5.4;
      ctx.beginPath();
      ctx.moveTo(px, py - s);
      ctx.lineTo(px + s, py);
      ctx.lineTo(px, py + s);
      ctx.lineTo(px - s, py);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(px, py, c.items.length > 1 ? 10.5 : 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowBlur = 0;

    ctx.strokeStyle = allWishlist ? 'rgba(137,215,255,0.45)' : 'rgba(244,214,140,0.48)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(px, py, (c.items.length > 1 ? 14.5 : 9) + breath * 2.2, 0, Math.PI * 2);
    ctx.stroke();

    if (c.items.length > 1) {
      ctx.fillStyle = '#111926';
      ctx.font = 'bold 10px Manrope, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.items.length, px, py);
    }
  }
  drawCityLabels(cx, cy, r, w, h);
  ctx.restore();
}

function guestMapLanguage() {
  return accountStorage(localStorage,'travel-globe-course-demo-language') === 'en' ? 'en' : 'zh';
}
let mapLanguage = guestMapLanguage();
$('#mapLanguage').value = mapLanguage;
$('#mapLanguage').addEventListener('change', event => {
  mapLanguage = event.target.value;
  if (!accountScheduleSync()) accountStorage(localStorage,'travel-globe-course-demo-language',mapLanguage);
  draw();
});
$('#earthLighting')?.addEventListener('change', event => {
  earthLighting = event.target.value;
  accountStorage(localStorage,'travel-earth-lighting',earthLighting);
  draw();
});
$('#earthRoutes')?.addEventListener('change', event => {
  earthRoutes = event.target.value;
  accountStorage(localStorage,'travel-earth-routes',earthRoutes);
  draw();
});

let matchedMapCities = new Map();
function refreshMapCityMatches() {
  matchedMapCities = new Map(visibleRecords.map(record => [record.id, findRecordedMapCity(record)]));
}
function mapCityLabel(city) {
  return mapLanguage === 'zh' ? city[4] || city[0] : city[0];
}
function mapRecordLabel(record) {
  if (record.placeName) return record.placeName;
  const city = matchedMapCities.get(record.id);
  return city ? mapCityLabel(city) : record.city || record.name;
}
function drawCityLabels(cx, cy, r, w, h) {
  if (zoom < 1.65) return;
  const occupied = [];
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '11px Manrope, "Microsoft YaHei UI", sans-serif';

  function drawLabel(name, la, lo, state) {
    const point = project(la, lo);
    const x = cx + point.x * r;
    const y = cy - point.y * r;
    if (point.z <= .04 || x < 8 || x > w - 15 || y < 12 || y > h - 12) return false;
    const right = x + 8 + ctx.measureText(name).width + 4;
    if (state === 'city' && occupied.some(box => x < box.right && right > box.x && Math.abs(y - box.y) < 16)) return false;
    occupied.push({ x, y, right });
    ctx.fillStyle = state === 'visited' ? '#f5d48a' : state === 'wishlist' ? '#89d7ff' : '#a7bdd4';
    if (state === 'city') {
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#09111f';
    ctx.strokeText(name, x + 10, y);
    ctx.fillText(name, x + 10, y);
    return true;
  }
  const labeled = new Set();
  for (const cluster of hitPoints) {
    const record = cluster.items[0];
    const city = matchedMapCities.get(record.id);
    if (city && labeled.has(city[5])) continue;
    const state = isWishlistRecord(record) ? 'wishlist' : 'visited';
    if (drawLabel(mapRecordLabel(record), +record.lat, +record.lng, state) && city) labeled.add(city[5]);
  }
  const threshold = zoom < 2.5 ? 1500000 : zoom < 4 ? 400000 : zoom < 6 ? 100000 : 0;
  for (const city of mapCities) {
    if (city[3] < threshold) break;
    if (!labeled.has(city[5])) drawLabel(mapCityLabel(city), city[2], city[1], 'city');
  }
}

const earthPointers = new Map();
let gestureMoved = false;
let dragTravel = 0;
let replayCameraAdjusted = false;
let dragVelLat = 0, dragVelLon = 0, lastDragTime = 0, inertiaFrame = 0;

function stopInertia() {
  cancelAnimationFrame(inertiaFrame);
  inertiaFrame = 0;
  dragVelLat = 0;
  dragVelLon = 0;
}

function startInertia() {
  if (earthReducedMotion.matches || Math.hypot(dragVelLat, dragVelLon) < 0.08) return;
  cancelAnimationFrame(inertiaFrame);
  let prev = performance.now();
  function step(now) {
    const dt = Math.min(32, now - prev) / 16.67;
    prev = now;
    rotateEarth(dragVelLat * dt, dragVelLon * dt);
    const decay = Math.pow(0.91, dt);
    dragVelLat *= decay;
    dragVelLon *= decay;
    draw();
    if (Math.hypot(dragVelLat, dragVelLon) > 0.025) inertiaFrame = requestAnimationFrame(step);
    else inertiaFrame = 0;
  }
  inertiaFrame = requestAnimationFrame(step);
}

function pauseReplayCamera() {
  if (!replayActive || replayPaused) return;
  replayPaused = true;
  cancelAnimationFrame(replayFrame);
  replayFrame = 0;
  $('#replayPause').textContent = '继续';
}

function startManualCamera() {
  stopEarthOrbit();
  stopInertia();
  cancelAnimationFrame(animation);
  if (replayActive) {
    pauseReplayCamera();
    replayCameraAdjusted = true;
  }
}

function setEarthZoom(value) {
  zoom = Math.max(0.7, Math.min(12, value));
}

function changeEarthZoom(factor) {
  startManualCamera();
  setEarthZoom(zoom * factor);
  draw();
}

function rotateEarth(deltaLat, deltaLon) {
  lon = ((lon + deltaLon + 540) % 360) - 180;
  lat = Math.max(-89, Math.min(89, lat + deltaLat));
}

function resetEarthView() {
  startManualCamera();
  zoom = 1;
  lat = 22;
  lon = 108;
  draw();
  if (!replayActive) startEarthOrbit();
}

function globeHit(event) {
  const rect = host.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  return hitPoints.find(point => Math.hypot(point.x - x, point.y - y) < 18);
}

function renderHoverTooltip(hit, clientX, clientY) {
  const tip = $('#tooltip');
  if (!hit) { tip.classList.add('hidden'); return; }
  const first = hit.items[0];
  const more = hit.items.length > 1 ? ` 等 ${hit.items.length} 条记录` : '';
  const cover = first.images?.[first.coverIndex] || first.images?.[0];
  const badge = isWishlistRecord(first) ? '<span class="tip-badge wish">✧ 心愿</span>' : '<span class="tip-badge">✦ 足迹</span>';
  const stars = first.rating ? `<span class="tip-stars">${'★'.repeat(+first.rating)}</span>` : '';
  const dateText = isWishlistRecord(first) && !first.date ? '心愿清单' : displayTravelDate(first.date);
  tip.innerHTML = `${cover ? '<img class="tip-thumb" alt="">' : ''}<div class="tip-body"><div class="tip-top">${badge}${stars}</div><strong>${esc(first.name)}${more}</strong><small>${esc(dateText)}</small></div>`;
  if (cover) {
    const img = tip.querySelector('.tip-thumb');
    if (img) setTravelPhoto(img, cover);
  }
  tip.classList.remove('hidden');
  const tw = tip.offsetWidth || 220, th = tip.offsetHeight || 70;
  const left = Math.min(window.innerWidth - tw - 12, Math.max(12, clientX + 16));
  const top = Math.min(window.innerHeight - th - 12, Math.max(12, clientY + 16));
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
}

host.addEventListener('pointerdown', event => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  stopEarthOrbit();
  stopInertia();
  if (!earthPointers.size) {
    gestureMoved = false;
    dragTravel = 0;
    dragVelLat = 0;
    dragVelLon = 0;
    lastDragTime = performance.now();
  }
  earthPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (earthPointers.size > 1) gestureMoved = true;
  try { host.setPointerCapture(event.pointerId); } catch {}
  host.classList.add('is-dragging');
  $('#tooltip').classList.add('hidden');
});

host.addEventListener('pointermove', event => {
  const previous = earthPointers.get(event.pointerId);
  if (!previous) {
    if (earthPointers.size || event.pointerType === 'touch') return;
    const hit = globeHit(event);
    host.style.cursor = hit ? 'pointer' : '';
    renderHoverTooltip(hit, event.clientX, event.clientY);
    return;
  }
  const next = { x: event.clientX, y: event.clientY };
  const other = [...earthPointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
  earthPointers.set(event.pointerId, next);
  if (other) {
    const start = Math.hypot(previous.x - other.x, previous.y - other.y);
    const end = Math.hypot(next.x - other.x, next.y - other.y);
    if (start > 5) changeEarthZoom(end / start);
    return;
  }
  const dx = next.x - previous.x, dy = next.y - previous.y;
  dragTravel += Math.hypot(dx, dy);
  if (dragTravel < 4 && !gestureMoved) return;
  gestureMoved = true;
  startManualCamera();
  const speed = 0.4 / Math.max(1, zoom);
  const dLat = dy * speed, dLon = -dx * speed;
  const now = performance.now();
  const dt = Math.max(8, now - lastDragTime);
  lastDragTime = now;
  dragVelLat = dragVelLat * 0.45 + (dLat / dt * 16.67) * 0.55;
  dragVelLon = dragVelLon * 0.45 + (dLon / dt * 16.67) * 0.55;
  rotateEarth(dLat, dLon);
  draw();
});

function clearEarthPointer(event) {
  const wasActive = earthPointers.delete(event.pointerId);
  if (!earthPointers.size) host.classList.remove('is-dragging');
  return wasActive;
}

host.addEventListener('pointerup', event => {
  const hadPointer = clearEarthPointer(event);
  if (!hadPointer) return;
  if (gestureMoved) {
    if (performance.now() - lastDragTime < 85 && !earthPointers.size) startInertia();
    return;
  }
  if (handleWizardMapPick(event)) return;
  const hit = globeHit(event);
  if (!hit) return;
  if (hit.items.length === 1) {
    show(hit.items[0].id);
  } else {
    if (replayActive) stopReplay();
    if (zoom < 2.4) {
      flyTo(+hit.items[0].lat, +hit.items[0].lng, Math.min(3.2, zoom + 0.85));
    } else showCluster(hit.items);
  }
});

host.addEventListener('dblclick', event => {
  if (wizardMapPicking || globeHit(event) || !lastEarthView) return;
  const rect = host.getBoundingClientRect();
  const x = (event.clientX - rect.left - lastEarthView.cx) / lastEarthView.radius;
  const y = (lastEarthView.cy - event.clientY + rect.top) / lastEarthView.radius;
  if (x * x + y * y > 1) return;
  const z = Math.sqrt(1 - x * x - y * y);
  const axes = earthCamera(lastEarthView.latitude, lastEarthView.longitude);
  const [a, b, c] = [0, 1, 2].map(i => x * axes[i] + y * axes[3 + i] + z * axes[6 + i]);
  const targetLat = Math.asin(Math.max(-1, Math.min(1, b))) * 180 / Math.PI;
  const targetLon = Math.atan2(c, a) * 180 / Math.PI;
  flyTo(targetLat, targetLon, Math.min(6, zoom * 1.55));
});

for (const name of ['pointercancel', 'lostpointercapture']) {
  host.addEventListener(name, clearEarthPointer);
}
host.addEventListener('pointerleave', () => $('#tooltip').classList.add('hidden'));
host.addEventListener('wheel', event => {
  if (!event.deltaY) return;
  event.preventDefault();
  changeEarthZoom(event.deltaY < 0 ? 1.15 : 1 / 1.15);
}, { passive: false });
host.addEventListener('keydown', event => {
  const angles = { ArrowLeft:[0, 8], ArrowRight:[0, -8], ArrowUp:[-8, 0], ArrowDown:[8, 0] };
  const angle = angles[event.key];
  if (Array.isArray(angle)) {
    event.preventDefault();
    startManualCamera();
    rotateEarth(...angle);
    draw();
  } else if (['+', '=', '-', 'Home'].includes(event.key)) {
    event.preventDefault();
    if (event.key === 'Home') resetEarthView();
    else changeEarthZoom(event.key === '-' ? 1 / 1.35 : 1.35);
  }
});
for (const [id, factor] of [['#earthZoomIn', 1.35], ['#earthZoomOut', 1 / 1.35]]) {
  $(id).addEventListener('click', () => changeEarthZoom(factor));
}
$('#earthReset').addEventListener('click', resetEarthView);
$('#earthGrid').addEventListener('change', draw);
$('#earthWander')?.addEventListener('click', () => {
  const pool = visibleRecords.length ? visibleRecords : records;
  if (!pool.length) { showToast('还没有旅行记录，先点亮第一站吧！', 'info'); return; }
  const choices = pool.length > 1 ? pool.filter(r => r.id !== selected) : pool;
  const pick = choices[Math.floor(Math.random() * choices.length)];
  show(pick.id, { focus: true, targetZoom: Math.max(zoom, 1.55) });
  showToast(`✦ 随机漫游至「${pick.name}」`, 'info');
});
new ResizeObserver(() => { if (!earthFocusFrame) draw(); }).observe(host);

function flyTo(targetLat, targetLon, targetZoom = null) {
  stopEarthOrbit();
  stopInertia();
  cancelAnimationFrame(animation);
  const startLat = lat, startLon = lon, startZoom = zoom;
  const endZoom = targetZoom === null ? zoom : Math.max(0.7, Math.min(12, targetZoom));
  const delta = ((targetLon - startLon + 540) % 360) - 180;
  const start = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - start) / 680);
    const e = 1 - Math.pow(1 - t, 3);
    lat = startLat + (targetLat - startLat) * e;
    lon = (((startLon + delta * e + 180) % 360) + 360) % 360 - 180;
    zoom = startZoom + (endZoom - startZoom) * e;
    draw();
    if (t < 1) animation = requestAnimationFrame(tick);
  }
  animation = requestAnimationFrame(tick);
}

function showCluster(items){
  $('#detail').innerHTML='<div class="top"><span class="eyebrow">地图足迹</span><button class="icon" id="detailclose" aria-label="关闭地点详情">×</button></div><h2>附近的旅行记录</h2>'+items.map(x=>`<button class="cluster-item" data-id="${esc(x.id)}"><span>${isWishlistRecord(x)?'✧ ':'✦ '}${esc(x.name)}</span><small>${esc(isWishlistRecord(x)&&!x.date?'心愿清单':displayTravelDate(x.date))}</small></button>`).join('');
  $('#detail').classList.remove('hidden');
  $('#detailclose').onclick=()=>$('#detail').classList.add('hidden');
  document.querySelectorAll('.cluster-item').forEach(b=>b.onclick=()=>show(b.dataset.id));
}

function filtered(){
  let q=$('#search').value.trim().toLowerCase(),
      year=$('#yearFilter').value,
      rating=+$('#ratingFilter').value,
      trip=$('#tripFilter').value;
  return records.filter(x=>{
    const st = isWishlistRecord(x) ? 'wishlist' : 'visited';
    if (statusFilter && st !== statusFilter) return false;
    if (tagFilter && !splitRecordTags(x.tags).includes(tagFilter)) return false;
    if (year && !x.date.startsWith(year)) return false;
    if (rating && +x.rating < rating) return false;
    if (trip && x.trip !== trip) return false;
    if (q && ![x.name,x.placeName,x.country,x.city,x.trip,x.tags,x.notes,x.tips].some(v=>String(v||'').toLowerCase().includes(q))) return false;
    return true;
  });
}

function refreshOptions(){
  for(const [selector,values,label] of [
    ['#yearFilter',[...new Set(records.map(x=>travelYear(x.date)).filter(Boolean))].sort().reverse(),'所有年份'],
    ['#tripFilter',[...new Set(records.map(x=>x.trip?.trim()).filter(Boolean))].sort(),'所有旅程']
  ]){
    let el=$(selector),old=el.value;
    el.innerHTML=`<option value="">${label}</option>`+values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
    el.value=values.includes(old)?old:'';
  }
  // Dynamic tag chips
  const tagCounts = new Map();
  for (const r of records) {
    for (const t of splitRecordTags(r.tags)) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
  }
  const topTags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
  if (tagFilter && !tagCounts.has(tagFilter)) tagFilter = '';
  const chipHost = $('#tagChips');
  if (chipHost) {
    chipHost.replaceChildren();
    chipHost.classList.toggle('hidden', !topTags.length);
    for (const tag of topTags) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-chip';
      btn.textContent = '#' + tag;
      btn.setAttribute('aria-pressed', String(tagFilter === tag));
      btn.onclick = () => { tagFilter = tagFilter === tag ? '' : tag; redraw(); };
      chipHost.append(btn);
    }
  }
  const hasFilter = Boolean($('#search').value.trim() || $('#yearFilter').value || $('#ratingFilter').value || $('#tripFilter').value || statusFilter || tagFilter);
  $('#clearFilters')?.classList.toggle('hidden', !hasFilter);
}

function redraw() {
  refreshOptions();
  updateFootprint();
  refreshMapCityMatches();
  draw();

  const analytics = computeAtlasAnalytics(visibleRecords);
  $('#count').textContent = String(visibleRecords.length).padStart(2,'0');
  $('#places').textContent = analytics.visited.length;
  if ($('#countriesCount')) $('#countriesCount').textContent = analytics.countryCount;
  if ($('#distanceStat')) $('#distanceStat').textContent = analytics.totalKm >= 10000 ? (analytics.totalKm / 1000).toFixed(1) + 'k' : Math.round(analytics.totalKm);
  $('#photos').textContent = analytics.totalPhotos;

  const introSum = $('#introSummary');
  if (introSum) {
    introSum.textContent = analytics.visited.length
      ? `已点亮 ${analytics.visited.length} 处足迹 · ${analytics.countryCount} 个国家/地区 · 累计 ${formatDistance(analytics.totalKm)}`
      : '点击地球上的光点，或按 N 点亮你的第一段旅程。';
  }

  const buckets = new Map();
  for (const record of [...visibleRecords].sort((a,b)=>compareTravelRecords(a,b,true))) {
    const year = isWishlistRecord(record) && !record.date ? '心愿清单' : travelYear(record.date);
    if (!buckets.has(year)) buckets.set(year,[]);
    buckets.get(year).push(record);
  }
  const timeline = $('#timeline');
  timeline.replaceChildren();
  if (!buckets.size) {
    timeline.innerHTML = '<div class="empty">没有符合条件的旅行记录。<br>试试调整筛选或点击右上角点亮新地点。</div>';
    return;
  }
  for (const [year,items] of buckets) {
    const group = document.createElement('div');
    group.className = 'year-group';
    const collapsed = collapsedYears.has(year);
    const toggle = document.createElement('button');
    toggle.className = 'year-toggle';
    toggle.setAttribute('aria-expanded',String(!collapsed));
    toggle.textContent = (collapsed?'▸':'▾') + ' ' + (year || '日期不详');
    const count = document.createElement('small');
    count.textContent = items.length + ' 站';
    toggle.append(count);
    toggle.onclick = () => {
      if (collapsed) collapsedYears.delete(year);
      else collapsedYears.add(year);
      redraw();
    };
    group.append(toggle);
    if (!collapsed) {
      for (const record of items) {
        const entry = document.createElement('div');
        entry.className = 'entry' + (isWishlistRecord(record) ? ' is-wishlist' : '') + (record.id === selected ? ' active' : '');
        entry.dataset.id = record.id;
        entry.onclick = () => show(record.id);

        const metaRow = document.createElement('div');
        metaRow.className = 'entry-top';
        const date = document.createElement('small');
        date.textContent = isWishlistRecord(record) && !record.date ? '✧ 心愿目的地' : displayTravelDate(record.date);
        metaRow.append(date);
        if (record.rating) {
          const badge = document.createElement('span');
          badge.className = 'entry-star';
          badge.textContent = '★ ' + record.rating;
          metaRow.append(badge);
        } else if (isWishlistRecord(record)) {
          const badge = document.createElement('span');
          badge.className = 'entry-wish-pill';
          badge.textContent = '想去';
          metaRow.append(badge);
        }

        const title = document.createElement('b');
        title.textContent = record.name;
        const note = document.createElement('p');
        note.textContent = record.notes || (isWishlistRecord(record) ? '等待出发的心愿之地' : '一段难忘的旅程');
        entry.append(metaRow, title, note);

        if (record.trip) {
          const tripPill = document.createElement('span');
          tripPill.className = 'entry-trip';
          tripPill.textContent = '↝ ' + record.trip;
          entry.append(tripPill);
        }

        const url = record.images?.[record.coverIndex] || record.images?.[0];
        if (url) {
          const img = document.createElement('img');
          img.className = 'timeline-photo';
          setTravelPhoto(img,url);
          img.alt = record.name+'的时间线照片';
          entry.append(img);
        }
        group.append(entry);
      }
    }
    timeline.append(group);
  }
}

function renderGallery(x){let images=x.images||[];if(!images.length)return '';return `<section class="gallery" aria-label="${esc(x.name)}的旅行相册"><div class="gallery-stage" tabindex="0" aria-label="照片，可用左右键切换，回车查看原图"></div><div class="gallery-nav"><button type="button" class="gallery-prev" aria-label="上一张照片">‹</button><span class="gallery-count" aria-live="polite"></span><button type="button" class="gallery-next" aria-label="下一张照片">›</button></div></section>`}
function initGallery(x){let gallery=$('#detail .gallery');if(!gallery)return;let photos=x.images,current=Number.isInteger(x.coverIndex)&&photos[x.coverIndex]?x.coverIndex:0,stage=gallery.querySelector('.gallery-stage'),count=gallery.querySelector('.gallery-count'),prev=gallery.querySelector('.gallery-prev'),next=gallery.querySelector('.gallery-next'),busy=false;stage.innerHTML=['left','center','right'].map(position=>`<div class="gallery-card ${position}"><img alt=""></div>`).join('');let cards=[...stage.querySelectorAll('.gallery-card')];function setup(){let n=photos.length;cards.forEach((card,i)=>{let idx=(current+i-1+n)%n;card.className='gallery-card '+['left','center','right'][i]+(n===1&&i!==1?' single-side':'');let img=card.querySelector('img');setTravelPhoto(img,photos[idx]);img.alt=x.name+'的旅行照片 '+(idx+1);card.setAttribute('aria-hidden',String(i!==1))});count.textContent=(current+1)+' / '+n;prev.disabled=next.disabled=n<2}function move(delta){if(photos.length<2||busy)return;busy=true;prev.disabled=next.disabled=true;cards.forEach(card=>card.classList.add('moving'));if(delta>0){cards[0].className='gallery-card moving exit-left';cards[1].className='gallery-card moving left';cards[2].className='gallery-card moving center'}else{cards[0].className='gallery-card moving center';cards[1].className='gallery-card moving right';cards[2].className='gallery-card moving exit-right'}current=(current+delta+photos.length)%photos.length;count.textContent=(current+1)+' / '+photos.length;setTimeout(()=>{cards.forEach(card=>card.classList.remove('moving'));setup();busy=false},460)}prev.onclick=()=>move(-1);next.onclick=()=>move(1);stage.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();openAlbum(x.id,current)}else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1)}});let start=null;stage.addEventListener('pointerdown',e=>{start=[e.clientX,e.clientY]});stage.addEventListener('pointercancel',()=>{start=null});stage.addEventListener('pointerup',e=>{if(!start)return;const dx=e.clientX-start[0],dy=e.clientY-start[1];start=null;if(Math.abs(dx)>35&&Math.abs(dx)>Math.abs(dy))move(dx<0?1:-1);else if(Math.hypot(dx,dy)<6&&e.target.closest('.gallery-stage')===stage)openAlbum(x.id,current)});setup()}

function show(id, { focus = true, targetZoom = null } = {}) {
  if (replayActive) stopReplay();
  const x = records.find(r => r.id === id);
  if (!x) return;
  selected = id;
  document.querySelectorAll('#timeline .entry').forEach(el => el.classList.toggle('active', el.dataset.id === id));
  if (focus) flyTo(+x.lat, +x.lng, targetZoom);
  else draw();

  const wish = isWishlistRecord(x);
  const tags = splitRecordTags(x.tags);
  const metaRows = [
    ['地点名称', x.placeName],
    ['国家 / 地区', x.country],
    ['城市', x.city],
    ['所属旅程', x.trip],
    ['结束日期', x.endDate],
    ['同行人', x.companions],
    ['花费', x.cost],
    ['天气', x.weather]
  ].filter(row => row[1]);

  $('#detail').innerHTML = `
    <div class="top">
      <span class="detail-status-pill ${wish ? 'wish' : 'visited'}">${wish ? '✧ 心愿清单' : '✦ 已点亮足迹'}</span>
      <button class="icon" id="detailclose" aria-label="关闭地点详情">×</button>
    </div>
    <h2>${esc(x.name)}</h2>
    <div class="date">${wish && !x.date ? '计划出发中' : '到访 · ' + esc(displayTravelDate(x.date))} <span class="coord-dot">·</span> <span class="detail-coord">${esc(formatCoord(x.lat, x.lng))} · ${continentOf(x)}</span></div>
    ${x.rating ? '<p class="stars">' + '★'.repeat(x.rating) + '☆'.repeat(5 - x.rating) + '</p>' : ''}
    ${wish ? '<button type="button" id="markVisited" class="primary mark-visited-btn">✦ 标记为已到访</button>' : ''}
    ${renderGallery(x)}
    <button type="button" id="openAlbum" class="secondary album-open">▣ 旅行相册 · ${x.images?.length || 0} 张</button>
    ${tags.length ? `<div class="detail-tags">${tags.map(t => `<button type="button" class="detail-tag" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
    <div class="detail-meta">${metaRows.map(row => `<div><small>${row[0]}</small>${esc(row[1])}</div>`).join('')}</div>
    ${x.tips ? `<span class="eyebrow">推荐与避坑</span><p class="note">${esc(x.tips)}</p>` : ''}
    <span class="eyebrow">TRAVEL NOTES</span>
    <p class="note">${esc(x.notes || '还没有写下旅行感想。')}</p>
    <div class="actions">
      <button class="secondary" id="edit">编辑</button>
      <button class="secondary postcard-btn" id="makePostcard">✦ 明信片</button>
      <button class="secondary" id="focusPin">⌖ 聚焦</button>
      <button class="secondary" id="delete">删除</button>
    </div>
  `;
  $('#detail').classList.remove('hidden');
  $('#detailclose').onclick = () => { selected = null; $('#detail').classList.add('hidden'); redraw(); };
  initGallery(x);
  $('#openAlbum').onclick = () => openAlbum(x.id);
  $('#edit').onclick = () => openForm(x);
  $('#makePostcard').onclick = () => openPosterModal('postcard', x);
  $('#focusPin').onclick = () => flyTo(+x.lat, +x.lng, Math.max(zoom, 2.2));
  $('#markVisited')?.addEventListener('click', () => {
    records = records.map(r => r.id === id ? { ...r, status: 'visited', date: r.date || travelLocalDay() } : r);
    save();
    redraw();
    show(id, { focus: false });
    showToast(`✦ 恭喜！已点亮「${x.name}」`, 'success');
  });
  $('#detail').querySelectorAll('.detail-tag').forEach(btn => {
    btn.onclick = () => {
      tagFilter = tagFilter === btn.dataset.tag ? '' : btn.dataset.tag;
      redraw();
      showToast(tagFilter ? `已按标签 #${tagFilter} 筛选` : '已取消标签筛选', 'info');
    };
  });
  $('#delete').onclick = () => {
    if (confirm('确定删除这条旅行记录吗？')) {
      records = records.filter(r => r.id !== id);
      selected = null;
      save();
      x.images?.forEach(discardUnlinkedTravelPhoto);
      redraw();
      $('#detail').classList.add('hidden');
      showToast(`已删除「${x.name}」`, 'info');
    }
  };
}

bindTravelWizard();
bindTravelAlbum();
bindTravelExtras();

document.querySelectorAll('[data-status-filter]').forEach(btn => {
  btn.onclick = () => {
    statusFilter = btn.dataset.statusFilter;
    document.querySelectorAll('[data-status-filter]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    redraw();
  };
});
$('#clearFilters')?.addEventListener('click', () => {
  $('#search').value = '';
  $('#yearFilter').value = '';
  $('#ratingFilter').value = '';
  $('#tripFilter').value = '';
  statusFilter = '';
  tagFilter = '';
  document.querySelectorAll('[data-status-filter]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.statusFilter === '')));
  redraw();
});

$('#cityView').onclick=()=>{footprintMode='city';$('#cityView').setAttribute('aria-pressed','true');$('#countryView').setAttribute('aria-pressed','false');redraw()};
$('#countryView').onclick=()=>{footprintMode='country';$('#cityView').setAttribute('aria-pressed','false');$('#countryView').setAttribute('aria-pressed','true');redraw()};
$('#footprintYear').addEventListener('input',e=>{let n=Number(e.target.value);footprintCutoff=n===footprintYears.length?'':n===0?'0000':footprintYears[n-1];redraw()});
for(const id of ['search','yearFilter','ratingFilter','tripFilter'])$('#'+id).addEventListener(id==='search'?'input':'change',redraw);

$('#statsButton').onclick=()=>{
  renderStatsDashboard();
  $('#statsOverlay').classList.remove('hidden');
};
$('#statsClose').onclick=()=>$('#statsOverlay').classList.add('hidden');

let replayActive=false,replayFrame=0,replayStage='idle',replayStageStart=0,replayElapsed=0,replayFrom=null,replaySpeed=1;
const replayBaseDurations={prepare:750,rotate:1350,zoomIn:1150,hold:3800,zoomOut:1100};
function replayDuration(stage) { return replayBaseDurations[stage] / replaySpeed; }
function replayStageTo(stage){replayStage=stage;replayElapsed=0;replayStageStart=0;let x=replayItems[replayIndex].record;replayFrom={lat,lon,zoom,targetLat:+x.lat,targetLon:+x.lng};}
function stopReplay(){replayCameraAdjusted=false;replayActive=false;replayPaused=false;cancelAnimationFrame(replayFrame);replayFrame=0;replayStage='idle';$('#replay').classList.add('hidden');draw()}
function renderReplay(){
  if(!replayItems.length) return;
  const item = replayItems[replayIndex], x = item.record;
  $('#replayTitle').textContent = x.name + ' · ' + displayTravelDate(x.date);
  $('#replayProgress').textContent = `第 ${replayIndex+1} / ${replayItems.length} 站` + (x.trip ? ' · ' + x.trip : '');
  const distEl = $('#replayDistance');
  if (distEl) {
    distEl.textContent = replayIndex > 0
      ? `本段航程 ${formatDistance(item.legKm)} · 累计 ${formatDistance(item.totalKm)}`
      : '旅程起点 · 准备启航';
  }
  const noteEl = $('#replayNote');
  if (noteEl) noteEl.textContent = x.notes || '';
  const bar = $('#replayBar');
  if (bar) bar.style.width = ((replayIndex + 1) / replayItems.length * 100) + '%';
  const img = $('#replayImage');
  if (item.image) {
    setTravelPhoto(img, item.image);
    img.classList.remove('hidden');
    $('#replayEmpty').classList.add('hidden');
  } else {
    setTravelPhoto(img, null);
    img.classList.add('hidden');
    $('#replayEmpty').classList.remove('hidden');
  }
}
function replayTick(now){
  if(!replayActive||replayPaused) return;
  if(!replayStageStart) replayStageStart = now - replayElapsed;
  replayElapsed = now - replayStageStart;
  const t = Math.min(1, replayElapsed / replayDuration(replayStage));
  const ease = t * t * (3 - 2 * t), f = replayFrom;
  if (replayStage === 'prepare' || replayStage === 'zoomOut') zoom = f.zoom + (1 - f.zoom) * ease;
  else if (replayStage === 'rotate') {
    const delta = ((f.targetLon - f.lon + 540) % 360) - 180;
    lat = f.lat + (f.targetLat - f.lat) * ease;
    lon = (((f.lon + delta * ease + 180) % 360) + 360) % 360 - 180;
  } else if (replayStage === 'zoomIn') zoom = f.zoom + (2.05 - f.zoom) * ease;
  draw();
  if (t >= 1) {
    if (replayStage === 'prepare') replayStageTo('rotate');
    else if (replayStage === 'rotate') replayStageTo('zoomIn');
    else if (replayStage === 'zoomIn') replayStageTo('hold');
    else if (replayStage === 'hold') replayStageTo('zoomOut');
    else {
      replayIndex = (replayIndex + 1) % replayItems.length;
      renderReplay();
      replayStageTo('rotate');
    }
  }
  replayFrame = requestAnimationFrame(replayTick);
}
function playReplay(){if(replayActive&&!replayPaused){cancelAnimationFrame(replayFrame);replayStageStart=0;replayFrame=requestAnimationFrame(replayTick)}}
$('#replayButton').onclick=()=>{
  const list = [...visibleRecords].filter(r => !isWishlistRecord(r)).sort(compareTravelRecords);
  const targetList = list.length ? list : [...visibleRecords].sort(compareTravelRecords);
  if (!targetList.length) { showToast('当前筛选下没有可播放的旅行记录。', 'info'); return; }
  stopEarthOrbit(); stopInertia(); cancelAnimationFrame(animation); cancelAnimationFrame(replayFrame);
  $('#detail').classList.add('hidden');
  let cumulative = 0;
  replayItems = targetList.map((record, idx) => {
    const legKm = idx > 0 ? haversineKm(+targetList[idx-1].lat, +targetList[idx-1].lng, +record.lat, +record.lng) : 0;
    cumulative += legKm;
    return {
      record, legKm, totalKm: cumulative,
      image: record.images?.[Number.isInteger(record.coverIndex) && record.images[record.coverIndex] ? record.coverIndex : 0] || null
    };
  });
  replayIndex = 0; replayPaused = false; replayCameraAdjusted = false; replayActive = true;
  $('#replayPause').textContent = '暂停';
  $('#replay').classList.remove('hidden');
  renderReplay();
  replayStageTo('prepare');
  playReplay();
};
$('#replayPause').onclick=()=>{if(replayPaused){replayPaused=false;$('#replayPause').textContent='暂停';if(replayCameraAdjusted)replayStageTo('prepare');replayCameraAdjusted=false;playReplay()}else pauseReplayCamera()};
$('#replayNext').onclick=()=>{cancelAnimationFrame(replayFrame);replayIndex=(replayIndex+1)%replayItems.length;renderReplay();replayStageTo('prepare');playReplay()};
$('#replayPrev')?.addEventListener('click',()=>{cancelAnimationFrame(replayFrame);replayIndex=(replayIndex-1+replayItems.length)%replayItems.length;renderReplay();replayStageTo('prepare');playReplay()});
$('#replaySpeed')?.addEventListener('click',()=>{
  replaySpeed = replaySpeed === 1 ? 1.5 : replaySpeed === 1.5 ? 0.75 : 1;
  $('#replaySpeed').textContent = replaySpeed + '×';
  showToast(`回忆播放速度已切换为 ${replaySpeed}×`, 'info');
});
$('#replayClose').onclick=stopReplay;

const earthFocusEnterZoom = 2.3;
const earthFocusExitZoom = 2.05;
let earthFocused = false;
let earthOrbitFrame = 0;
let orbitTime = 0;
let lastOrbitPaint = 0;
const earthReducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let earthFocusFrame = 0;
let earthOverviewCompact;
let focusTransition = { from:0, to:0, start:0, duration:1 };

function blendView(from, to, progress) { return from + (to - from) * progress; }

function readEarthFocusProgress(now) {
  const { from, to, start, duration } = focusTransition;
  if (from === to || now >= start + duration) return to;
  const fraction = Math.max(0, (now - start) / duration);
  return blendView(from, to, 1 - (1 - fraction) ** 3);
}

function updateEarthFocus() {
  const now = performance.now();
  const progress = readEarthFocusProgress(now);
  const next = !replayActive && (earthFocused ? zoom > earthFocusExitZoom : zoom >= earthFocusEnterZoom);
  if (next !== earthFocused) {
    earthFocused = next;
    const duration = earthReducedMotion.matches ? 190 : 460;
    focusTransition = { from:progress, to:next ? 1 : 0, start:now, duration };
    if (next) {
      $('#detail').classList.add('hidden');
      $('#tooltip').classList.add('hidden');
      if (document.activeElement?.closest('#sidebar, header, .footprint-controls, #sidebarHandle')) {
        host.focus({ preventScroll:true });
      }
    }
    document.body.classList.toggle('earth-focus', next);
    for (const panel of document.querySelectorAll('body > header, #sidebar, .footprint-controls, #sidebarHandle')) {
      panel.inert = next || (panel.id === 'sidebar' && panel.classList.contains('closed'));
    }
  }
  if (progress !== focusTransition.to && !earthFocusFrame) {
    earthFocusFrame = requestAnimationFrame(() => { earthFocusFrame = 0; draw(); });
  }
  return progress;
}

function stopEarthOrbit() {
  cancelAnimationFrame(earthOrbitFrame);
  earthOrbitFrame = 0;
  updateEarthOrbitControl();
}

function updateEarthOrbitControl() {
  const button = $('#earthOrbit');
  const rotating = Boolean(earthOrbitFrame);
  button.textContent = rotating ? 'Ⅱ' : '↻';
  button.title = rotating ? '暂停地球自转（Space）' : '开启地球自转（Space）';
  button.setAttribute('aria-label', button.title);
}

function orbitEarth(now) {
  if (orbitTime) lon = ((lon + Math.min(now - orbitTime, 80) * (earthReducedMotion.matches ? 0.0023 : 0.0038) + 540) % 360) - 180;
  orbitTime = now;
  if (now - lastOrbitPaint > 31) {
    lastOrbitPaint = now;
    draw();
  }
  earthOrbitFrame = requestAnimationFrame(orbitEarth);
}

function startEarthOrbit() {
  if (earthOrbitFrame) return;
  orbitTime = 0;
  lastOrbitPaint = 0;
  earthOrbitFrame = requestAnimationFrame(orbitEarth);
  updateEarthOrbitControl();
}

function startEarthPresentation() {
  startEarthOrbit();
  setInterval(() => { if (!document.hidden && !earthOrbitFrame) draw(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  $('#earthOrbit').addEventListener('click', () => {
    if (earthOrbitFrame) stopEarthOrbit();
    else if (!earthFocused && !replayActive) startEarthOrbit();
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.key !== 'Escape' || !earthFocused) return;
    event.preventDefault();
    if (!$('#detail').classList.contains('hidden')) {
      $('#detail').classList.add('hidden');
      return;
    }
    resetEarthView();
  });
}

redraw();
startEarthPresentation();

