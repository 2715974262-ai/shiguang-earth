/* Account storage sits alongside the browser's independent guest archive. */
const travelAccountBase = location.protocol === 'file:' ? 'http://127.0.0.1:32187' : location.origin;
const accountTokenKey = 'travel-account-session';
const accountPendingPrefix = 'travel-account-pending:';
let travelAccount = null;
let accountSyncInFlight = null;
let accountSyncTimer = 0;
let accountDialogMode = 'login';
let accountDialogRevision = 0;
let accountDialogTrigger = null;
let accountFormBusy = false;

function accountStorage(storage, key, value) {
  try {
    if (value === undefined) return storage.getItem(key);
    if (value === null) storage.removeItem(key);
    else storage.setItem(key,value);
  } catch {}
  return null;
}

function accountGuestArchive() {
  try {
    const records = JSON.parse(localStorage.getItem(key));
    if (!Array.isArray(records)) return null;
    const language = localStorage.getItem('travel-globe-course-demo-language') === 'en' ? 'en' : 'zh';
    return { records, language };
  } catch {
    return null;
  }
}

async function accountRequest(path, {token=travelAccount?.token, method='GET', json, headers={}, body}={}) {
  const requestHeaders = new Headers(headers);
  if (token) requestHeaders.set('Authorization','Bearer '+token);
  if (json) {
    requestHeaders.set('Content-Type','application/json');
    body = JSON.stringify(json);
  }
  let response;
  try {
    response = await fetch(travelAccountBase + '/api/' + path, {
      method,headers:requestHeaders,body,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(90_000)
    });
  } catch {
    throw Error('暂时无法连接账号服务，请检查网络后重试。');
  }
  if (!response.ok) {
    const data = await response.json().catch(()=>({}));
    const error = Error(data.error || '账号请求失败，请重试。');
    error.status = response.status;
    error.code = data.code;
    throw error;
  }
  return response;
}

function readAccountArchive(token) {
  return accountRequest('archive',{token}).then(response=>response.json());
}

function travelAccountPhoto(ref) {
  const account = travelAccount;
  if (!account?.photos.has(ref)) return null;
  return accountRequest('photos/'+ref,{token:account.token}).then(async response => ({
    blob: new Blob([await response.blob()],{type:response.headers.get('X-Photo-Type') || 'application/octet-stream'}),
    name: decodeURIComponent(response.headers.get('X-Photo-Name') || '旅行照片')
  }));
}

function archivePhotoRefs(archive) {
  return new Set((archive?.records || []).flatMap(record=>(record.images || []).filter(isTravelPhotoRef)));
}

async function uploadAccountPhotos(token, archive, alreadyUploaded) {
  for (const ref of archivePhotoRefs(archive)) {
    if (alreadyUploaded.has(ref)) continue;
    const photo = await photoTransaction('readonly',store=>store.get(ref));
    if (!photo?.blob) throw Error('本地有照片无法读取。旅行存档未提交，请在原来能浏览照片的页面重试。');
    await accountRequest('photos/'+ref,{
      method:'PUT',token,body:photo.blob,headers:{
        'Content-Type':'application/octet-stream',
        'X-Photo-Type':photo.blob.type,
        'X-Photo-Name':encodeURIComponent(photo.name || '旅行照片')
      }
    });
    alreadyUploaded.add(ref);
  }
}

function accountNotice(text, error=false) {
  const status = $('#accountSync');
  status.textContent = text;
  status.classList.toggle('account-error',error);
  $('#accountProfile').dataset.state = error ? 'error' : text.includes('同步中') ? 'busy' : 'ready';
  if ($('#accountDialog').open && accountDialogMode==='profile') {
    $('#accountDialogStatus').textContent = text;
    $('#accountDialogStatus').classList.toggle('account-error',error);
  }
}

function renderTravelAccount() {
  const account = travelAccount;
  $('#accountLogin').classList.toggle('hidden',Boolean(account));
  $('#accountRegister').classList.toggle('hidden',Boolean(account));
  $('#accountProfile').classList.toggle('hidden',!account);
  $('#accountProfile').textContent = account?.id || '';
  $('#accountProfile').setAttribute('aria-label',account ? '管理账号 '+account.id : '管理账号');
  if (!account) accountNotice('本地旅行档案');
}

function applyAccountArchive(archive, {reset=false}={}) {
  if (reset) {
    closeAlbum();
    if (wizardDraft) closeWizard();
    if (replayActive) stopReplay();
    $('#detail').classList.add('hidden');
    selected = null;
    resetTravelPhotoUrls();
  }
  records = archive.records;
  mapLanguage = archive.language;
  $('#mapLanguage').value = mapLanguage;
  redraw();
  if (!reset && selected && !$('#detail').classList.contains('hidden')) {
    if (records.some(record=>record.id===selected)) show(selected,{focus:false});
    else $('#detail').classList.add('hidden');
  }
}

function saveAccountDraft(account) {
  accountStorage(localStorage,accountPendingPrefix+account.id,account.pending ? JSON.stringify({
    base:account.base, version:account.version, archive:account.pending
  }) : null);
}

function readAccountDraft(id) {
  try {
    const draft = JSON.parse(accountStorage(localStorage,accountPendingPrefix+id));
    return draft && Number.isInteger(draft.version) && Array.isArray(draft.archive?.records) ? draft : null;
  } catch {
    return null;
  }
}

function accountScheduleSync() {
  const account = travelAccount;
  if (!account) return false;
  account.pending = {records,language:mapLanguage};
  saveAccountDraft(account);
  accountNotice('同步中…');
  window.clearTimeout(accountSyncTimer);
  accountSyncTimer = window.setTimeout(syncTravelAccount,180);
  return true;
}

function mergeAccountArchives(base, own, latest) {
  const byId = archive => new Map((archive?.records || []).map(record=>[record.id,record]));
  const baseline = byId(base), local = byId(own), remote = byId(latest);
  const equal = (a,b) => JSON.stringify(a)===JSON.stringify(b);
  for (const id of new Set([...baseline.keys(),...local.keys()])) {
    const initial = baseline.get(id), edited = local.get(id), current = remote.get(id);
    if (equal(edited,initial)) continue;
    if (!equal(current,initial) && !equal(current,edited)) {
      throw Error('同一条记录在另一窗口被修改。本窗口的修改已保留，暂未覆盖账号存档。');
    }
    if (edited) remote.set(id,edited);
    else remote.delete(id);
  }
  return {records:[...remote.values()],language:own.language===base?.language ? latest?.language || 'zh' : own.language};
}

async function pushTravelAccount(account) {
  try {
    while (account.pending && travelAccount===account) {
      const initial = account.pending;
      let archive = initial;
      let version = account.version;
      let base = account.base;
      for (let retry=0; ; retry++) {
        await uploadAccountPhotos(account.token,archive,account.photos);
        try {
          const saved = await accountRequest('archive',{method:'PUT',token:account.token,json:{archive,version}})
            .then(response=>response.json());
          account.version = saved.version;
          account.base = saved.archive;
          account.photos = archivePhotoRefs(saved.archive);
          if (account.pending===initial) {
            account.pending = null;
            if (archive!==initial) applyAccountArchive(saved.archive);
          } else if (archive!==initial) {
            account.pending = mergeAccountArchives(initial,account.pending,saved.archive);
          }
          saveAccountDraft(account);
          break;
        } catch (error) {
          if (error.status!==409 || retry>=2) throw error;
          const latest = await readAccountArchive(account.token);
          archive = mergeAccountArchives(base,archive,latest.archive);
          version = latest.version;
          base = latest.archive;
          account.photos = archivePhotoRefs(latest.archive);
        }
      }
    }
    if (travelAccount===account) accountNotice('已同步');
    return true;
  } catch (error) {
    if (travelAccount===account) {
      if (error.status===401) returnToGuestArchive(error);
      else accountNotice(error.message,true);
    }
    return false;
  }
}

function syncTravelAccount() {
  if (!travelAccount?.pending) return Promise.resolve(true);
  if (accountSyncInFlight) return accountSyncInFlight;
  accountNotice('同步中…');
  accountSyncInFlight = pushTravelAccount(travelAccount).finally(()=>{ accountSyncInFlight = null; });
  return accountSyncInFlight;
}

async function refreshTravelAccount() {
  const account = travelAccount;
  if (!account || document.hidden || accountFormBusy) return;
  if (account.pending) return syncTravelAccount();
  if (wizardDraft || albumState || replayActive) return;
  try {
    const latest = await readAccountArchive(account.token);
    if (travelAccount!==account || account.pending || latest.version<=account.version) return;
    account.version = latest.version;
    account.base = latest.archive;
    account.photos = archivePhotoRefs(latest.archive);
    if (latest.archive) applyAccountArchive(latest.archive);
    accountNotice('已同步');
  } catch (error) {
    if (travelAccount===account) {
      if (error.status===401) returnToGuestArchive(error);
      else accountNotice(error.message,true);
    }
  }
}

async function enterTravelAccount(token, importGuest) {
  const remote = await readAccountArchive(token);
  const guest = importGuest ? accountGuestArchive() : null;
  if (!remote.archive && guest) {
    await uploadAccountPhotos(token,guest,new Set());
    const transferred = await accountRequest('archive',{
      method:'PUT',token,json:{version:remote.version,archive:guest}
    }).then(response=>response.json());
    Object.assign(remote,transferred);
  }
  const pending = readAccountDraft(remote.id);
  const account = {id:remote.id,token,version:remote.version,base:remote.archive,photos:archivePhotoRefs(remote.archive),pending:null};
  if (pending) {
    try {
      account.pending = pending.version===remote.version ? pending.archive : mergeAccountArchives(pending.base,pending.archive,remote.archive);
    } catch (error) {
      account.pending = pending.archive;
      account.base = pending.base;
      account.version = pending.version;
    }
  }
  travelAccount = account;
  accountStorage(sessionStorage,accountTokenKey,token);
  applyAccountArchive(account.pending || remote.archive || {records:[],language:'zh'},{reset:true});
  renderTravelAccount();
  accountNotice('已同步');
  if (account.pending) void syncTravelAccount();
  openLinkedAlbum();
}

function returnToGuestArchive(error) {
  travelAccount = null;
  accountStorage(sessionStorage,accountTokenKey,null);
  applyAccountArchive({records:guestTravelRecords(),language:guestMapLanguage()},{reset:true});
  renderTravelAccount();
  if (error) {
    accountNotice(error.message,true);
    if ($('#accountDialog').open && ['profile','password'].includes(accountDialogMode)) {
      showAccountDialog('login',$('#accountLogin'));
      accountDialogError(error);
    }
  }
}

async function leaveTravelAccount() {
  if (!await syncTravelAccount()) return;
  try {
    await accountRequest('logout',{method:'POST'});
  } catch (error) {
    if (error.status!==401) throw error;
  }
  returnToGuestArchive();
  $('#accountDialog').close();
  $('#accountLogin').focus({preventScroll:true});
}


function clearAccountPasswordFields() {
  for (const input of $('#accountDialog').querySelectorAll('input[type=password]')) input.value = '';
}


function showAccountDialog(mode, trigger, message='') {
  const dialog = $('#accountDialog');
  accountDialogMode = mode;
  accountDialogRevision++;
  accountDialogTrigger = trigger;
  const profile = mode==='profile';
  const passwordChange = mode==='password';
  const registration = mode==='register';
  const authForm = !profile && !passwordChange;

  const titles = {profile:'旅行账号',password:'修改密码',register:'注册账号',login:'登录账号'};
  $('#accountDialogTitle').textContent = titles[mode];
  $('#accountForm').classList.toggle('hidden',!authForm);
  $('#accountActions').classList.toggle('hidden',!profile);
  $('#accountPasswordForm').classList.toggle('hidden',!passwordChange);
  $('#accountUsernameDisplay').textContent = profile ? travelAccount.id : '';
  $('#accountPasswordUsername').value = passwordChange ? travelAccount.id : '';
  $('#accountSubmit').textContent = registration ? '注册并登录' : '登录';
  $('#accountPassword').autocomplete = registration ? 'new-password' : 'current-password';
  clearAccountPasswordFields();
  if (authForm) {
    const hasGuest = Boolean(accountGuestArchive());
    $('#accountImportRow').classList.toggle('hidden',!hasGuest);
    $('#accountImport').checked = hasGuest;
  }
  $('#accountDialogStatus').classList.remove('account-error');
  $('#accountDialogStatus').textContent = message || (profile ? $('#accountSync').textContent : '');
  if (!dialog.open) dialog.showModal();
  const focusTarget = authForm ? $('#accountUsername') : passwordChange ? $('#accountCurrentPassword') : $('#accountClose');
  focusTarget.focus({preventScroll:true});
}

function accountDialogError(error) {
  const status = $('#accountDialogStatus');
  status.textContent = error.message;
  status.classList.add('account-error');
}

async function performAccountAction(action) {
  if (accountFormBusy) return;
  accountFormBusy = true;
  const dialog = $('#accountDialog');
  for (const button of dialog.querySelectorAll('button')) button.disabled = true;
  try { await action(); }
  catch (error) {
    if (error.status===401 && travelAccount) returnToGuestArchive(error);
    else accountDialogError(error);
  }
  finally {
    accountFormBusy = false;
    $('#accountPassword').value = '';
    for (const button of dialog.querySelectorAll('button')) button.disabled = false;
  }
}

function initTravelAccounts() {
  $('#accountLogin').onclick = event => showAccountDialog('login',event.currentTarget);
  $('#accountRegister').onclick = event => showAccountDialog('register',event.currentTarget);
  $('#accountProfile').onclick = event => showAccountDialog('profile',event.currentTarget);
  const dialog = $('#accountDialog');
  $('#accountClose').onclick = () => dialog.close();
  dialog.addEventListener('close',()=>{
    clearAccountPasswordFields();
    if (accountDialogTrigger && !accountDialogTrigger.classList.contains('hidden')) accountDialogTrigger.focus({preventScroll:true});
  });
  dialog.addEventListener('cancel',event=>{ if (accountFormBusy) event.preventDefault(); });
  $('#accountForm').addEventListener('submit',event=>{
    event.preventDefault();
    void performAccountAction(async ()=>{
      $('#accountDialogStatus').textContent = '正在读取账号存档…';
      const id = $('#accountUsername').value;
      const password = $('#accountPassword').value;
      const importGuest = $('#accountImport').checked;
      const session = await accountRequest(accountDialogMode,{method:'POST',token:null,json:{id,password}})
        .then(response=>response.json());
      await enterTravelAccount(session.token,importGuest);
      dialog.close();
      $('#accountProfile').focus({preventScroll:true});
    });
  });

  $('#accountChangePassword').onclick = () => showAccountDialog('password',$('#accountProfile'));
  $('#accountPasswordBack').onclick = () => showAccountDialog('profile',$('#accountProfile'));
  $('#accountPasswordForm').addEventListener('submit',event=>{
    event.preventDefault();
    const currentPassword = $('#accountCurrentPassword').value;
    const newPassword = $('#accountNewPassword').value;
    const confirmation = $('#accountConfirmPassword');
    if (newPassword!==confirmation.value) {
      accountDialogError(Error('两次输入的新密码不一致。'));
      confirmation.focus();
      return;
    }
    void performAccountAction(async ()=>{
      $('#accountDialogStatus').classList.remove('account-error');
      $('#accountDialogStatus').textContent = '正在修改密码…';
      await accountRequest('password',{method:'POST',json:{currentPassword,newPassword}});
      showAccountDialog('profile',$('#accountProfile'),'密码已修改，其他浏览器需要重新登录。');
    });
  });
  $('#accountLogout').onclick = () => void performAccountAction(leaveTravelAccount);
  $('#accountRetry').onclick = () => void refreshTravelAccount();
  window.addEventListener('focus',refreshTravelAccount);
  window.addEventListener('online',refreshTravelAccount);
  window.addEventListener('beforeunload',event=>{
    if (travelAccount?.pending) { event.preventDefault(); event.returnValue = ''; }
  });
  setInterval(refreshTravelAccount,20_000);
  window.addEventListener('hashchange',()=>{ if (location.hash.startsWith('#travel-import=')) void restoreTravelAccount(); });

  const page = new URL(location.href);
  const returnMode = page.searchParams.get('account');
  if (returnMode==='login' || returnMode==='register') {
    page.searchParams.delete('account');
    history.replaceState(null,'',page.pathname+page.search+page.hash);
    void restoreTravelAccount().then(()=>{
      if (!travelAccount && !dialog.open) {
        const trigger = returnMode==='register' ? $('#accountRegister') : $('#accountLogin');
        showAccountDialog(returnMode,trigger);
      }
    });
  } else void restoreTravelAccount();
}

async function restoreTravelAccount() {
  const match = /^#travel-import=([A-Za-z0-9_-]{43})$/.exec(location.hash);
  let token = accountStorage(sessionStorage,accountTokenKey);
  try {
    if (match) {
      history.replaceState(null,'',location.href.split('#')[0]);
      if (!accountGuestArchive()?.records.length) return;
      const session = await accountRequest('import-session',{token:null,method:'POST',json:{ticket:match[1]}})
        .then(response=>response.json());
      token = session.token;
      await enterTravelAccount(token,true);
    } else if (token) {
      await enterTravelAccount(token,false);
    }
  } catch (error) {
    if (error.status===401) accountStorage(sessionStorage,accountTokenKey,null);
    accountNotice(error.message,true);
  }
}


function openLinkedAlbum() {
  const link = /^#album=(.+)$/.exec(location.hash);
  if (!link) return;
  let id;
  try { id = decodeURIComponent(link[1]); } catch { return; }
  if (!records.some(record=>record.id===id)) return;
  history.replaceState(null,'',location.href.split('#')[0]);
  openAlbum(id);
}
