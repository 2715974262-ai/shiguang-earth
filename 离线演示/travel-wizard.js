const wizardFields = ['name', 'notes', 'trip', 'endDate', 'companions', 'cost', 'weather', 'tags', 'tips'];
const wizardHotCities = ['京都', '东京', '上海', '北京', '成都', '香港', '巴黎', '伦敦', '纽约', '雷克雅未克', '苏黎世', '悉尼'];
const wizardQuickTags = ['美食', '摄影', '徒步', '海岛', '文化古迹', '城市漫步', '自然风光', '自驾', '极光', '滑雪'];
let wizardDraft = null;
let wizardMapPicking = false;

function travelLocalDay() {
  const today = new Date();
  return [today.getFullYear(), String(today.getMonth()+1).padStart(2,'0'), String(today.getDate()).padStart(2,'0')].join('-');
}

function wizardDates(form) {
  const mode = form.elements.dateMode.value;
  if (mode === 'today') return travelLocalDay();
  if (mode === 'unknown') return '';
  if (mode === 'day' && isExactTravelDay(form.elements.date.value)) return form.elements.date.value;
  if (mode === 'month' && /^\d{4}-(0[1-9]|1[0-2])$/.test(form.elements.month.value)) return form.elements.month.value;
  return null;
}

function wizardError(message = '') {
  const error = $('#wizardError');
  error.textContent = message;
  error.classList.toggle('hidden', !message);
}

function wizardStepList() {
  return Array.from(document.querySelectorAll('.wizard-step')).filter(step => wizardDraft.record ? step.dataset.step !== 'photos' : true);
}

function renderWizardStepPills() {
  const hostEl = $('#wizardStepPills');
  if (!hostEl || !wizardDraft) return;
  const steps = wizardStepList();
  hostEl.replaceChildren();
  steps.forEach((step, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wizard-pill' + (idx === wizardDraft.step ? ' active' : idx < wizardDraft.step ? ' done' : '');
    btn.textContent = step.dataset.label;
    btn.setAttribute('aria-selected', String(idx === wizardDraft.step));
    const canJump = Boolean(wizardDraft.record) || idx <= wizardDraft.step || (!wizardPlaceProblem() && (idx === 1 || wizardDates($('#form')) !== null));
    btn.disabled = !canJump || wizardDraft.saving;
    btn.onclick = () => {
      if (idx > 0 && !checkWizardPlace()) return;
      if (idx > 1 && wizardDates($('#form')) === null) {
        renderWizardStep(1);
        wizardError('请先选择到访时间，或选择「日期不详 / 计划中」。');
        return;
      }
      renderWizardStep(idx);
    };
    hostEl.append(btn);
  });
}

function refreshWizardActions() {
  const form = $('#form');
  const last = wizardDraft.step === wizardStepList().length - 1;
  const date = wizardDates(form);
  const isWish = form.elements.status.value === 'wishlist';
  const saveLabel = wizardDraft.record ? '保存记录' : isWish ? '加入心愿' : '点亮';
  $('#wizardBack').disabled = wizardDraft.step === 0 || wizardDraft.saving;
  const next = $('#wizardNext');
  next.disabled = wizardDraft.saving;
  next.firstElementChild.textContent = wizardDraft.saving ? '正在保存' : last ? saveLabel : '下一步';
  const quick = $('#wizardQuick');
  quick.textContent = wizardDraft.record ? '直接保存' : isWish ? '直接加入心愿' : '直接点亮';
  quick.classList.toggle('hidden', wizardDraft.step === 0 || Boolean(wizardPlaceProblem()) || date === null || last);
  quick.disabled = wizardDraft.saving;
  const summary = $('#wizardSummary');
  const label = wizardDraft.place?.label;
  summary.classList.toggle('hidden', !label || wizardDraft.step === 0);
  const dateLabel = isWish && !date ? '心愿清单' : (date !== null ? displayTravelDate(date) : '');
  summary.textContent = label ? (isWish ? '✧ ' : '✦ ') + label + (dateLabel ? ' · ' + dateLabel : '') : '';
  const timeHead = $('#wizardTimeHeading');
  if (timeHead) timeHead.textContent = isWish ? '计划什么时候去？' : '什么时候去的？';
  renderWizardStepPills();
}

function renderWizardStep(index, focus = true) {
  const steps = wizardStepList();
  const old = wizardDraft.step;
  wizardDraft.step = index;
  document.querySelectorAll('.wizard-step').forEach(step => {
    step.classList.toggle('hidden', step !== steps[index]);
    step.classList.remove('previous','next');
  });
  const step = steps[index];
  if (index !== old) step.classList.add(index > old ? 'next' : 'previous');
  $('#wizardProgressLabel').textContent = step.dataset.label + ' · ' + (index+1) + ' / ' + steps.length;
  $('#wizardProgress').style.width = ((index+1)/steps.length*100)+'%';
  wizardError();
  refreshWizardActions();
  $('#form').scrollTop = 0;
  if (focus) (index === 0 ? wizardLocationInputField() : step.querySelector('h3')).focus({ preventScroll:true });
}

function refreshWizardDate() {
  if (!wizardDraft) return;
  const form = $('#form');
  const mode = form.elements.dateMode.value;
  $('#wizardDay').classList.toggle('hidden', mode !== 'day');
  $('#wizardMonth').classList.toggle('hidden', mode !== 'month');
  refreshWizardActions();
}

function isNamedMapPin(place = wizardDraft?.place) {
  return place?.locationSource === 'map';
}

function wizardLocationInputField() {
  return $(isNamedMapPin() ? '#wizardPinName' : '#wizardSearch');
}

function renderWizardLocationMode() {
  const manual = isNamedMapPin();
  for (const id of ['#wizardSearchLabel','#wizardSearch','#wizardPlaces']) $(id).classList.toggle('hidden',manual);
  $('#wizardQuickCities')?.classList.toggle('hidden', manual || Boolean($('#wizardSearch').value.trim()));
  $('#wizardPinNameField').classList.toggle('hidden',!manual);
  $('#wizardSearchAgain').classList.toggle('hidden',!manual);
  $('#wizardPick').textContent = manual ? '⌖ 重新选点' : '⌖ 在地球上选点';
  $('#wizardPinName').removeAttribute('aria-invalid');
}

function wizardPlaceProblem() {
  if (!wizardDraft.place) return '请先从搜索结果中选择地点，或在地球上选点。';
  if (isNamedMapPin() && !wizardDraft.place.placeName.trim()) return '请填写选点的地点名称。';
  return '';
}

function checkWizardPlace() {
  const problem = wizardPlaceProblem();
  if (!problem) return true;
  renderWizardStep(0);
  wizardError(problem);
  if (isNamedMapPin()) $('#wizardPinName').setAttribute('aria-invalid','true');
  return false;
}

function wizardSelectPlace(place) {
  wizardDraft.request?.abort();
  wizardDraft.request = null;
  wizardDraft.place = place;
  const manual = isNamedMapPin(place);
  renderWizardLocationMode();
  $('#wizardPinName').value = manual ? place.placeName : '';
  if (manual) {
    $('#wizardLocationStatus').textContent = '已在地图上选定位置。' + (place.city ? ' 附近城市：'+place.city+'。' : '');
  } else {
    $('#wizardSearch').value = place.label;
    $('#wizardLocationStatus').textContent = '已选择 · ' + place.label;
  }
  $('#wizardQuickCities')?.classList.add('hidden');
  $('#wizardPlaces').replaceChildren();
  $('#wizardOnline').classList.add('hidden');
  $('#wizardNetworkNote').classList.add('hidden');
  wizardError();
  refreshWizardActions();
}

function wizardSearchCities(raw) {
  const [text, country] = raw.split(/[,，]/u,2).map(part=>part.trim());
  const query = cityKey(text);
  if (!query) return [];
  const region = country && regionByName.get(placeKey(country));
  if (country && !region) return [];
  const exact = [], prefix = [], contained = [];
  for (const city of region ? citiesByRegion.get(region) || [] : mapCities) {
    const aliases = citySearchNames.get(city[5]);
    if (aliases.has(query)) {
      if (exact.length < 6) exact.push(city);
      continue;
    }
    let begins = false, includes = false;
    for (const name of aliases) {
      if (name.startsWith(query)) { begins = true; break; }
      if (query.length >= 2 && name.includes(query)) includes = true;
    }
    if (begins && prefix.length < 6) prefix.push(city);
    else if (includes && contained.length < 6) contained.push(city);
  }
  return [...exact, ...prefix, ...contained].slice(0,6);
}

function wizardCityPlace(city) {
  const country = regionLabel(city[6]);
  const name = city[4] || city[0];
  return { label:name+'，'+country, city:name, country, lat:city[2], lng:city[1], mapCityId:city[5] };
}

function addWizardPlaceChoice(label, region, place) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'wizard-place';
  button.textContent = label;
  if (region) {
    const detail = document.createElement('small');
    detail.textContent = region;
    button.append(detail);
  }
  button.addEventListener('click', () => {
    wizardSelectPlace(place);
    $('#wizardNext').focus({preventScroll:true});
  });
  $('#wizardPlaces').append(button);
}

function renderWizardQuickChips() {
  const cityBox = $('#wizardQuickCities');
  if (cityBox && !cityBox.children.length) {
    for (const name of wizardHotCities) {
      const match = wizardSearchCities(name)[0];
      if (!match) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'quick-chip';
      chip.textContent = name;
      chip.onclick = () => {
        wizardSelectPlace(wizardCityPlace(match));
        $('#wizardNext').focus({preventScroll:true});
      };
      cityBox.append(chip);
    }
  }
  const tagBox = $('#wizardTagChips');
  if (tagBox && !tagBox.children.length) {
    for (const tag of wizardQuickTags) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'quick-chip';
      chip.textContent = '+ ' + tag;
      chip.onclick = () => {
        const input = $('#form').elements.tags;
        const current = splitRecordTags(input.value);
        if (!current.includes(tag)) {
          current.push(tag);
          input.value = current.join('、');
        }
      };
      tagBox.append(chip);
    }
  }
}

function wizardLocationInput() {
  if (!wizardDraft) return;
  wizardDraft.request?.abort();
  wizardDraft.request = null;
  wizardDraft.place = null;
  renderWizardLocationMode();
  wizardError();
  refreshWizardActions();
  const query = $('#wizardSearch').value.trim();
  const results = query ? wizardSearchCities(query) : [];
  $('#wizardPlaces').replaceChildren();
  $('#wizardLocationStatus').textContent = !query ? '选择热门城市或输入搜索，也可直接在地球上选点。' :
    results.length ? '从下面选择你去过的地点。' : '底图里没有匹配。你可以在地球上选点，或尝试联网搜索。';
  $('#wizardOnline').classList.toggle('hidden', !query);
  $('#wizardNetworkNote').classList.toggle('hidden', !query);
  for (const city of results) {
    const place = wizardCityPlace(city);
    const details = [place.country, city[7], city[0] === place.city ? '' : city[0]].filter(Boolean).join(' · ');
    addWizardPlaceChoice(place.city, details, place);
  }
}

async function wizardOnlineSearch() {
  const draft = wizardDraft;
  const query = $('#wizardSearch').value.trim();
  if (!query || draft.place || draft.request) return;
  const controller = new AbortController();
  draft.request = controller;
  const status = $('#wizardLocationStatus');
  status.textContent = '正在联网搜索…';
  try {
    const params = new URLSearchParams({format:'jsonv2',limit:'5',addressdetails:'1',q:query});
    const response = await fetch('https://nominatim.openstreetmap.org/search?' + params, {signal:controller.signal});
    if (!response.ok) throw Error('Online search unavailable');
    const choices = (await response.json()).filter(place => place.display_name &&
      Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon)));
    if (wizardDraft !== draft || draft.request !== controller) return;
    $('#wizardPlaces').replaceChildren();
    status.textContent = choices.length ? '从搜索结果中选择一个地点。' : '没有找到地点。你也可以直接在地球上选点。';
    for (const match of choices) {
      const address = match.address || {};
      addWizardPlaceChoice(match.name || match.display_name, match.name ? match.display_name : '', {
        label: match.name || match.display_name, country:address.country || '',
        city: address.city || address.town || address.village || match.name || '',
        lat:+match.lat, lng:+match.lon, mapCityId:null
      });
    }
  } catch {
    if (wizardDraft === draft && draft.request === controller) status.textContent = '联网搜索暂时不可用，可以直接在地球上选点。';
  } finally {
    if (draft.request === controller) draft.request = null;
  }
}

function wizardMapMode(active) {
  wizardMapPicking = active;
  document.body.classList.toggle('wizard-picking',active);
  $('#wizardMapPrompt').classList.toggle('hidden',!active);
  $('#overlay').classList.toggle('hidden',active);
  if (active) {
    wizardDraft.request?.abort();
    wizardDraft.request = null;
    stopEarthOrbit();
    if (replayActive) stopReplay();
    cancelAnimationFrame(animation);
    $('#detail').classList.add('hidden');
    host.focus({preventScroll:true});
  } else wizardLocationInputField().focus({preventScroll:true});
}

function handleWizardMapPick(event) {
  if (!wizardMapPicking) return false;
  const view = lastEarthView;
  if (!view) return true;
  const rect = host.getBoundingClientRect();
  const x = (event.clientX - rect.left - view.cx) / view.radius;
  const y = (view.cy - event.clientY + rect.top) / view.radius;
  if (x*x+y*y > 1) return true;
  const z = Math.sqrt(1-x*x-y*y);
  const axes = earthCamera(view.latitude,view.longitude);
  const [a,b,c] = [0,1,2].map(i=>x*axes[i]+y*axes[3+i]+z*axes[6+i]);
  const lat = Math.asin(Math.max(-1,Math.min(1,b))) * 180/Math.PI;
  const lng = Math.atan2(c,a) * 180/Math.PI;
  let nearest = null, closest = 0.14;
  const scale = Math.cos(lat * Math.PI/180);
  for (const city of mapCities) {
    const d = Math.hypot(city[2]-lat, (((city[1]-lng+540)%360)-180)*scale);
    if (d < closest) { closest = d; nearest = city; }
  }
  const oldPlace = wizardDraft.place;
  const placeName = oldPlace?.placeName || (!oldPlace ? $('#wizardSearch').value.trim().slice(0,100) : '');
  const region = nearest ? wizardCityPlace(nearest) : {city:'',country:'',mapCityId:null};
  wizardSelectPlace({ ...region, lat, lng, label:placeName, placeName, locationSource:'map' });
  wizardMapMode(false);
  return true;
}

function renderWizardPhotos() {
  const grid = $('#existing');
  grid.replaceChildren();
  const draft = wizardDraft;
  const images = draft.images;
  if (!images.length) return;
  const caption = document.createElement('p');
  caption.textContent = '点击缩略图设为封面。删除和封面调整在保存时生效。';
  const container = document.createElement('div');
  container.className = 'cover-grid';
  grid.append(caption, container);
  for (const [i,src] of images.entries()) {
    const item = document.createElement('div');
    item.className = 'photo-item';
    const cover = document.createElement('button');
    cover.type = 'button';
    cover.className = 'cover-choice'+(i===draft.coverIndex?' chosen':'');
    cover.setAttribute('aria-label','设第 '+(i+1)+' 张为封面');
    cover.setAttribute('aria-pressed',String(i===draft.coverIndex));
    const image = document.createElement('img');
    setTravelPhoto(image,src);
    image.alt = '照片 '+(i+1);
    cover.append(image);
    if (i===draft.coverIndex) {
      const label = document.createElement('span');
      label.textContent = '✓ 封面';
      cover.append(label);
    }
    cover.onclick = () => { draft.coverIndex = i; renderWizardPhotos(); };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'photo-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label','删除第 '+(i+1)+' 张照片');
    remove.onclick = () => {
      images.splice(i,1);
      discardUnlinkedTravelPhoto(src);
      if (i<draft.coverIndex) draft.coverIndex--;
      else if (i===draft.coverIndex) draft.coverIndex = 0;
      renderWizardPhotos();
    };
    item.append(cover, remove);
    container.append(item);
  }
}

function ingestWizardPhotoFiles(files) {
  const draft = wizardDraft;
  if (!draft || !files.length) return;
  draft.photosReady = draft.photosReady.then(async () => {
    for (const file of files) {
      const data = await stashTravelPhoto(file);
      if (wizardDraft !== draft) { discardUnlinkedTravelPhoto(data); return; }
      draft.images.push(data);
    }
    if (wizardDraft === draft) renderWizardPhotos();
  }).catch(err => {
    if (wizardDraft === draft) {
      renderWizardPhotos();
      wizardError(err.message || '有照片无法读取，可以重新选择。');
    }
  });
}

function closeWizard() {
  const trigger = wizardDraft?.trigger;
  wizardDraft?.request?.abort();
  wizardDraft?.images.forEach(discardUnlinkedTravelPhoto);
  wizardDraft = null;
  wizardMapPicking = false;
  document.body.classList.remove('wizard-picking');
  $('#wizardMapPrompt').classList.add('hidden');
  $('#overlay').classList.add('hidden');
  trigger?.focus({preventScroll:true});
}

function openForm(record) {
  if (wizardDraft) return;
  renderWizardQuickChips();
  const form = $('#form');
  const legacyPin = record?.name === '地图选点' && !record.city;
  const manual = record?.locationSource === 'map' || legacyPin;
  const placeName = manual ? record.placeName || '' : '';
  const place = record && record.lat !== '' && record.lng !== '' &&
    Number.isFinite(Number(record.lat)) && Number.isFinite(Number(record.lng))
    ? {label:manual ? placeName : [record.city,record.country].filter(Boolean).join('，') || record.name,
      city:record.city||'', country:record.country||'', lat:+record.lat, lng:+record.lng, mapCityId:record.mapCityId??null,
      placeName, locationSource:manual ? 'map' : ''}
    : null;
  form.reset();
  const images = record?.images ? [...record.images] : [];
  wizardDraft = {record, place, images, coverIndex:images[record?.coverIndex] ? record.coverIndex : 0,
    step:0, saving:false, request:null, photosReady:Promise.resolve(), trigger:document.activeElement};
  $('#formtitle').textContent = record ? '编辑旅行记录' : '点亮新地点';
  $('#wizardSearch').value = '';
  $('#wizardPlaces').replaceChildren();
  $('#wizardOnline').classList.add('hidden');
  $('#wizardNetworkNote').classList.add('hidden');
  $('#wizardLocationStatus').textContent = '选择热门城市或输入搜索，也可直接在地球上选点。';
  form.elements.status.value = record?.status === 'wishlist' ? 'wishlist' : 'visited';
  renderWizardLocationMode();
  if (place) wizardSelectPlace(place);
  if (record) {
    for (const key of wizardFields) form.elements[key].value = record[key] ?? '';
    if (manual && (legacyPin || record.name === placeName)) form.elements.name.value = '';
    form.elements.rating.value = record.rating ? String(record.rating) : '';
    form.elements.dateMode.value = isExactTravelDay(record.date) ? 'day' : record.date ? 'month' : 'unknown';
    if (form.elements.dateMode.value === 'day') form.elements.date.value = record.date;
    if (form.elements.dateMode.value === 'month') form.elements.month.value = record.date;
  }
  refreshWizardDate();
  renderWizardPhotos();
  $('#overlay').classList.remove('hidden');
  renderWizardStep(0);
}

function validateWizard() {
  if (!checkWizardPlace()) return false;
  if (wizardDates($('#form')) === null) {
    renderWizardStep(1);
    wizardError('请选择到访时间。记不清或计划中可选「日期不详 / 计划中」。');
    return false;
  }
  return true;
}

async function saveWizard() {
  const draft = wizardDraft;
  if (!draft || draft.saving || !validateWizard()) return;
  const form = $('#form');
  const date = wizardDates(form);
  const status = form.elements.status.value === 'wishlist' ? 'wishlist' : 'visited';
  const fields = Object.fromEntries(wizardFields.map(key => [key,form.elements[key].value.trim()]));
  if (fields.endDate && date && fields.endDate < date) {
    renderWizardStep(wizardStepList().length-1);
    wizardError('结束日期不能早于到访日期。');
    return;
  }
  const rating = Number(form.elements.rating.value) || null;
  const { label, ...position } = draft.place;
  draft.saving = true;
  refreshWizardActions();
  await draft.photosReady;
  if (wizardDraft !== draft) return;
  const record = {
    ...draft.record, ...fields, status, placeName:'', locationSource:'', ...position,
    id: draft.record?.id || (globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2)),
    name: fields.name || label, date, rating, images:[...draft.images], coverIndex:draft.coverIndex
  };
  const previous = records;
  const wasEdit = Boolean(draft.record);
  records = wasEdit ? records.map(old=>old.id===record.id?record:old) : [...records,record];
  try {
    save();
  } catch {
    records = previous;
    draft.saving = false;
    refreshWizardActions();
    wizardError('浏览器存储空间不足。可以删除部分照片后重试。');
    return;
  }
  closeWizard();
  redraw();
  show(record.id);
  if (typeof showToast === 'function') {
    showToast(wasEdit ? `已更新「${record.name}」` : (status === 'wishlist' ? `✧ 已加入心愿清单「${record.name}」` : `✦ 已点亮「${record.name}」`), 'success');
  }
}

function forwardWizard() {
  if (!wizardDraft || wizardDraft.saving) return;
  const {step} = wizardDraft;
  if (step===0 && !checkWizardPlace()) return;
  if (step===1 && wizardDates($('#form')) === null) {
    wizardError('请选择到访时间。记不清或计划中可选「日期不详 / 计划中」。');
    return;
  }
  if (step === wizardStepList().length-1) saveWizard();
  else renderWizardStep(step+1);
}

function bindTravelWizard() {
  const form = $('#form');
  $('#add').onclick = () => openForm();
  $('#close').onclick = closeWizard;
  $('#wizardBack').onclick = () => {
    if (wizardDraft?.step > 0 && !wizardDraft.saving) renderWizardStep(wizardDraft.step-1);
  };
  $('#wizardNext').onclick = forwardWizard;
  $('#wizardQuick').onclick = saveWizard;
  $('#wizardSearch').addEventListener('input', event => { if (!event.isComposing) wizardLocationInput(); });
  $('#wizardSearch').addEventListener('compositionend', wizardLocationInput);
  $('#wizardOnline').onclick = wizardOnlineSearch;
  $('#wizardPick').onclick = () => wizardMapMode(true);
  $('#wizardPickCancel').onclick = () => wizardMapMode(false);
  $('#wizardSearchAgain').onclick = () => {
    $('#wizardSearch').value = '';
    wizardLocationInput();
    $('#wizardSearch').focus({preventScroll:true});
  };
  $('#wizardPinName').addEventListener('input', event => {
    if (!isNamedMapPin()) return;
    const name = event.target.value.trim();
    wizardDraft.place.placeName = wizardDraft.place.label = name;
    event.target.removeAttribute('aria-invalid');
    wizardError();
    refreshWizardActions();
  });
  form.addEventListener('change', event => {
    if (event.target.name === 'status') {
      if (event.target.value === 'wishlist' && !form.elements.dateMode.value) {
        form.elements.dateMode.value = 'unknown';
      }
      refreshWizardDate();
      wizardError();
    } else if (['dateMode','date','month'].includes(event.target.name)) {
      refreshWizardDate();
      wizardError();
    }
  });
  form.onsubmit = event => { event.preventDefault(); forwardWizard(); };
  form.addEventListener('keydown', event => {
    if (event.key === 'Tab') {
      const tabbable = [...form.querySelectorAll('button,input,textarea')].filter(element=>
        !element.disabled && !element.closest('.hidden') && (element.type !== 'radio' || element.checked ||
        !form.querySelector('input[name='+element.name+']:checked')));
      const first = tabbable[0], last = tabbable.at(-1);
      if (event.shiftKey && event.target === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && event.target === last) { event.preventDefault(); first?.focus(); }
      return;
    }
    if (event.key !== 'Enter' || event.isComposing || event.target.matches('textarea,button,input[type=radio],input[type=file]')) return;
    event.preventDefault();
    if (event.target === $('#wizardSearch') && !wizardDraft.place && $('#wizardPlaces').children.length === 1) {
      $('#wizardPlaces').firstElementChild.click();
    } else forwardWizard();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !wizardDraft) return;
    event.preventDefault();
    if (wizardMapPicking) wizardMapMode(false);
    else closeWizard();
  });
  form.elements.images.addEventListener('change', event => {
    const files = Array.from(event.target.files);
    event.target.value = '';
    ingestWizardPhotoFiles(files);
  });
  const dropZone = $('#wizardDropZone');
  if (dropZone) {
    dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
    dropZone.addEventListener('drop', e => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      const files = Array.from(e.dataTransfer?.files || []).filter(f => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|gif|webp|avif)$/i.test(f.name));
      if (files.length) ingestWizardPhotoFiles(files);
    });
  }
}
