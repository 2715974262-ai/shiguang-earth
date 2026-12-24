/* Image bytes live in IndexedDB. The travel record keeps lightweight image references. */
const travelPhotoPrefix = 'travel-photo:';
const travelPhotoUrls = new Map();
let travelPhotoDb;

function isTravelPhotoRef(ref) {
  return typeof ref==='string' && ref.startsWith(travelPhotoPrefix);
}
function openTravelPhotoDb() {
  if (travelPhotoDb) return travelPhotoDb;
  travelPhotoDb = new Promise((resolve,reject)=>{
    const request = indexedDB.open('travel-globe-course-demo-photos',1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos',{keyPath:'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || Error('Photo storage is unavailable'));
  }).catch(error=>{travelPhotoDb=null;throw error;});
  return travelPhotoDb;
}

async function photoTransaction(mode, operation) {
  const db = await openTravelPhotoDb();
  return new Promise((resolve,reject)=>{
    const tx = db.transaction('photos',mode);
    const request = operation(tx.objectStore('photos'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error || request.error || Error('Could not store image'));
  });
}

async function makeTravelPhotoThumbnail(blob) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
    const ratio = Math.min(1,560/Math.max(bitmap.width,bitmap.height));
    if (ratio===1 && blob.size<180000) return blob;
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*ratio));
    canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    return await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.8));
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

async function stashTravelPhoto(file) {
  if (!file.size || file.size > 30*1024*1024) throw Error('单张照片须小于 30 MB。');
  const name = file.name || '旅行照片';
  if (!(file.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|gif|webp|avif|bmp|tiff?)$/i.test(name)) ||
      /svg/i.test(file.type) || /\.svgz?$/i.test(name)) throw Error('请选择照片文件。');
  const id = travelPhotoPrefix + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2));
  const thumb = await makeTravelPhotoThumbnail(file);
  await photoTransaction('readwrite',store=>store.put({id, blob:file, thumb, name}));
  return id;
}

function isBundledTravelPhoto(ref) {
  return typeof ref==='string' && /^demo-photos\/(?:(?:kyoto-(?:inari|arashiyama)|paris-(?:eiffel|seine))\.webp|shanghai-bund\.jpg)$/.test(ref);
}

async function travelPhotoUrl(ref, original = false) {
  if (!ref) throw Error('没有照片');
  if (isBundledTravelPhoto(ref)) return { url:ref, name:ref.split('/').pop() };
  if (!isTravelPhotoRef(ref)) return { url:ref, name:'旅行照片' };
  let entry = travelPhotoUrls.get(ref);
  if (!entry) {
    const source = travelAccountPhoto(ref) || photoTransaction('readonly',store=>store.get(ref));
    entry = source.then(photo=>{
      if (!photo) throw Error('照片文件无法读取');
      return { name:photo.name, preview:URL.createObjectURL(photo.thumb || photo.blob), blob:photo.blob };
    }).catch(error=>{travelPhotoUrls.delete(ref);throw error;});
    travelPhotoUrls.set(ref,entry);
  }
  const image = await entry;
  if (original && !image.original) image.original=URL.createObjectURL(image.blob);
  return { url:original ? image.original : image.preview, name:image.name };
}

function setTravelPhoto(img,ref) {
  img.dataset.photoRef = ref || '';
  img.removeAttribute('src');
  if (!ref) return;
  if (!isTravelPhotoRef(ref)) { img.src=ref;return; }
  travelPhotoUrl(ref).then(({url})=>{
    if (img.dataset.photoRef===ref) img.src=url;
  }).catch(()=>{
    if (img.dataset.photoRef===ref) img.removeAttribute('src');
  });
}

async function deleteTravelPhotoBlob(ref) {
  if (!isTravelPhotoRef(ref)) return;
  await photoTransaction('readwrite',store=>store.delete(ref));
  const cached=travelPhotoUrls.get(ref);
  travelPhotoUrls.delete(ref);
  if (!cached) return;
  try {
    const image=await cached;
    URL.revokeObjectURL(image.preview);
    if (image.original) URL.revokeObjectURL(image.original);
  } catch {}
}

function resetTravelPhotoUrls() {
  for (const pending of travelPhotoUrls.values()) {
    pending.then(image=>{
      URL.revokeObjectURL(image.preview);
      if (image.original) URL.revokeObjectURL(image.original);
    }).catch(()=>{});
  }
  travelPhotoUrls.clear();
}

function discardUnlinkedTravelPhoto(ref) {
  if (!isTravelPhotoRef(ref) || records.some(record=>record.images?.includes(ref))) return;
  if (travelAccount && accountGuestArchive()?.records.some(record=>record.images?.includes(ref))) return;
  deleteTravelPhotoBlob(ref).catch(()=>{});
}