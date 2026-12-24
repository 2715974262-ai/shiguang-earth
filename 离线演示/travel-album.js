let albumState = null;
let albumImportQueue = Promise.resolve();

function currentAlbumRecord() {
  return albumState && records.find(record=>record.id===albumState.recordId);
}
function albumNotice(text='') { $('#albumStatus').textContent = text; }

function updateAlbumRecord(id, items, coverIndex) {
  const previous = records;
  if (!records.some(record=>record.id===id)) throw Error('找不到这条旅行记录。');
  records = records.map(record=>record.id===id ? {...record,images:items,coverIndex} : record);
  try { save(); }
  catch { records=previous;throw Error('保存失败。请检查浏览器存储空间。'); }
  redraw();
  if (id===selected && !$('#detail').classList.contains('hidden')) show(id,{focus:false});
  if (albumState?.recordId===id) renderAlbum();
}

function importAlbumFiles(id, files, stillActive = ()=>true) {
  const task = albumImportQueue.then(async ()=>{
    const refs=[];
    try {
      for (const file of files) {
        if (!stillActive()) throw Error('上传已结束。');
        refs.push(await stashTravelPhoto(file));
      }
      if (!stillActive()) throw Error('上传已结束。');
      const record = records.find(x=>x.id===id);
      if (!record) throw Error('找不到这条旅行记录。');
      const images=record.images||[];
      updateAlbumRecord(id,[...images,...refs],images[record.coverIndex] ? record.coverIndex : 0);
      return refs.length;
    } catch (err) {
      refs.forEach(discardUnlinkedTravelPhoto);
      throw err;
    }
  });
  albumImportQueue=task.catch(()=>{});
  return task;
}

function albumThumbnail(ref, index, activeCover) {
  const card=document.createElement('div');
  card.className='album-card';
  const photo=document.createElement('button');
  photo.type='button';
  photo.className='album-photo';
  photo.setAttribute('aria-label','查看第 '+(index+1)+' 张原图');
  const img=document.createElement('img');
  img.alt='旅行照片 '+(index+1);
  img.loading='lazy';
  setTravelPhoto(img,ref);
  const hint=document.createElement('span');
  hint.className='album-photo-hint';
  hint.textContent='查看原图';
  photo.append(img,hint);
  photo.onclick=()=>openAlbumOriginal(index);
  const actions=document.createElement('div');
  actions.className='album-card-actions';
  const cover=document.createElement('button');
  cover.type='button';
  cover.textContent=activeCover?'✓ 封面':'设为封面';
  cover.setAttribute('aria-pressed',String(activeCover));
  cover.onclick=()=>{
    const record=currentAlbumRecord();
    if (!record || record.images[index]!==ref || activeCover) return;
    try { updateAlbumRecord(record.id,record.images,index);albumNotice('已更新封面。'); }
    catch(err) { albumNotice(err.message); }
  };
  const remove=document.createElement('button');
  remove.type='button';
  remove.textContent='删除';
  remove.dataset.delete='';
  remove.setAttribute('aria-label','删除第 '+(index+1)+' 张照片');
  remove.onclick=()=>{
    const record=currentAlbumRecord();
    if (!record || record.images[index]!==ref || !confirm('删除这张照片？')) return;
    const images=record.images.filter((_,i)=>i!==index);
    const old=record.images[record.coverIndex] ? record.coverIndex : 0;
    const coverIndex=index===old ? 0 : index<old ? old-1 : old;
    try {
      updateAlbumRecord(record.id,images,coverIndex);
      discardUnlinkedTravelPhoto(ref);
      albumNotice('照片已删除。');
    } catch(err) { albumNotice(err.message); }
  };
  actions.append(cover,remove);
  card.append(photo,actions);
  return card;
}

function renderAlbum() {
  const record=currentAlbumRecord();
  if (!record) return;
  const images=record.images||[];
  $('#albumTitle').textContent=record.name+' · 相册';
  $('#albumCount').textContent=images.length+' 张照片';
  const grid=$('#albumGrid');
  grid.replaceChildren();
  if (!images.length) {
    grid.innerHTML='<div class="album-empty">这里还没有照片，添加一张旅途中的回忆。</div>';
    return;
  }
  const coverIndex=images[record.coverIndex] ? record.coverIndex : 0;
  images.forEach((ref,i)=>grid.append(albumThumbnail(ref,i,i===coverIndex)));
}

function openAlbum(id, index=null) {
  if (albumState) closeAlbum();
  albumState={recordId:id,index:null,scan:null,trigger:document.activeElement};
  if (!currentAlbumRecord()) { albumState=null;return; }
  $('#albumOverlay').classList.remove('hidden');
  $('#albumCollection').classList.remove('hidden');
  $('#albumViewer').classList.add('hidden');
  $('#albumScanPanel').classList.add('hidden');
  albumNotice();
  renderAlbum();
  if (index!==null) openAlbumOriginal(index);
  else $('#albumClose').focus({preventScroll:true});
}

function closeAlbum() {
  if (!albumState) return;
  const trigger=albumState.trigger;
  stopAlbumScan();
  albumState=null;
  $('#albumOverlay').classList.add('hidden');
  $('#albumOriginal').removeAttribute('src');
  if (trigger?.isConnected) trigger.focus({preventScroll:true});
  else $('#openAlbum')?.focus({preventScroll:true});
}

function albumOriginalSize(actual) {
  const viewport=$('#albumViewport');
  viewport.classList.toggle('actual',actual);
  viewport.scrollTop=viewport.scrollLeft=0;
  $('#albumOriginalSize').textContent=actual?'适应窗口':'原图大小';
  $('#albumOriginalSize').setAttribute('aria-pressed',String(actual));
}

function backToAlbum() {
  albumState.index=null;
  $('#albumViewer').classList.add('hidden');
  $('#albumCollection').classList.remove('hidden');
  $('#albumOriginal').removeAttribute('src');
  $('#albumGrid').querySelector('button')?.focus({preventScroll:true});
}

async function openAlbumOriginal(index) {
  const state=albumState, images=currentAlbumRecord()?.images||[];
  if (!images[index]) return;
  state.index=index;
  const img=$('#albumOriginal'), status=$('#albumViewerStatus'), download=$('#albumDownload');
  $('#albumCollection').classList.add('hidden');
  $('#albumViewer').classList.remove('hidden');
  $('#albumViewerNumber').textContent=(index+1)+' / '+images.length;
  $('#albumPrevious').disabled=index===0;
  $('#albumNext').disabled=index===images.length-1;
  $('#albumBack').focus({preventScroll:true});
  img.removeAttribute('src');
  download.removeAttribute('href');
  $('#albumOriginalSize').disabled=true;
  albumOriginalSize(false);
  status.textContent='正在读取原图…';
  try {
    const {url,name}=await travelPhotoUrl(images[index],true);
    if (state!==albumState || state.index!==index) return;
    download.href=url;
    download.download=name;
    img.alt=name;
    img.onload=()=>{
      if (state!==albumState || state.index!==index) return;
      status.textContent=img.naturalWidth+' × '+img.naturalHeight;
      $('#albumOriginalSize').disabled=false;
    };
    img.onerror=()=>{ if (state===albumState && state.index===index) status.textContent='浏览器无法预览此格式，可以下载原图。'; };
    img.src=url;
  } catch {
    if (state===albumState && state.index===index) status.textContent='找不到原图文件。';
  }
}

function stopAlbumScan() {
  $('#albumScanPanel').classList.add('hidden');
}

function displayUploadQr(url) {
  $('#albumPhoneLink').value=url;
  $('#albumAddress').classList.remove('hidden');
  const code=qrcode(0,'M');
  code.addData(url);
  code.make();
  const canvas=$('#albumQR');
  const moduleCount=code.getModuleCount(), cell=7, quiet=4;
  canvas.width=canvas.height=(moduleCount+quiet*2)*cell;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#101512';
  for (let row=0;row<moduleCount;row++) {
    for (let col=0;col<moduleCount;col++) {
      if (code.isDark(row,col)) ctx.fillRect((col+quiet)*cell,(row+quiet)*cell,cell,cell);
    }
  }
  canvas.classList.remove('hidden');
}

function startAlbumScan() {
  if (!albumState) return;
  $('#albumScanPanel').classList.remove('hidden');
  const url = new URL(location.origin);
  url.hash = 'album='+encodeURIComponent(albumState.recordId);
  displayUploadQr(url.href);
  $('#albumScanStatus').textContent = '用手机浏览器扫码，登录同一账号后打开相册，点「从本机添加」。';
}

function bindTravelAlbum() {
  $('#albumClose').onclick=closeAlbum;
  $('#albumBack').onclick=backToAlbum;
  $('#albumPhone').onclick=startAlbumScan;
  $('#albumStopScan').onclick=stopAlbumScan;
  $('#albumPhoneLink').onclick=event=>event.target.select();
  $('#albumUpload').onclick=()=>$('#albumFiles').click();
  $('#albumFiles').onchange=async event=>{
    const state=albumState;
    const files=Array.from(event.target.files);
    event.target.value='';
    if (!state || !files.length) return;
    albumNotice('正在保存原图…');
    try {
      const n=await importAlbumFiles(state.recordId,files);
      if (albumState===state) albumNotice('已添加 '+n+' 张照片。');
    } catch(err) {
      if (albumState===state) albumNotice(err.message || '照片保存失败。');
    }
  };
  const albumCollection = $('#albumCollection');
  if (albumCollection) {
    albumCollection.addEventListener('dragover', e => { e.preventDefault(); albumCollection.classList.add('drag-over'); });
    albumCollection.addEventListener('dragleave', () => albumCollection.classList.remove('drag-over'));
    albumCollection.addEventListener('drop', async e => {
      e.preventDefault();
      albumCollection.classList.remove('drag-over');
      const state = albumState;
      const files = Array.from(e.dataTransfer?.files || []).filter(f => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|gif|webp|avif)$/i.test(f.name));
      if (!state || !files.length) return;
      albumNotice('正在保存拖入的照片…');
      try {
        const n = await importAlbumFiles(state.recordId, files);
        if (albumState === state) albumNotice('已添加 ' + n + ' 张照片。');
        if (typeof showToast === 'function') showToast(`已向相册添加 ${n} 张照片`, 'success');
      } catch (err) {
        if (albumState === state) albumNotice(err.message || '照片保存失败。');
      }
    });
  }
  $('#albumOriginalSize').onclick=()=>albumOriginalSize(!$('#albumViewport').classList.contains('actual'));
  $('#albumPrevious').onclick=()=>openAlbumOriginal(albumState.index-1);
  $('#albumNext').onclick=()=>openAlbumOriginal(albumState.index+1);
  document.addEventListener('keydown',event=>{
    if (!albumState || event.defaultPrevented) return;
    if (event.key==='Escape') {
      event.preventDefault();
      if (albumState.index!==null) backToAlbum();
      else closeAlbum();
    } else if (albumState.index!==null && ['ArrowLeft','ArrowRight'].includes(event.key) &&
        !$('#albumViewport').classList.contains('actual')) {
      event.preventDefault();
      openAlbumOriginal(albumState.index+(event.key==='ArrowLeft'?-1:1));
    }
  });
}