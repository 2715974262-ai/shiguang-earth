/* Viewfinder layout and the aperture / develop motions of the Overture theme. */
(function initAtlasInterface() {
  const aside=document.querySelector('#sidebar');
  const mapSettings=document.querySelector('#mapSettings');
  const handle = document.querySelector('#sidebarHandle');
  const compact = matchMedia('(max-width: 760px)');
  let desktopRailClosed = aside.classList.contains('closed');
  let press = null;
  let handledPointer = false;

  function setSidebar(closed) {
    aside.classList.toggle('closed', closed);
    handle.setAttribute('aria-expanded', String(!closed));
    handle.setAttribute('aria-label', closed ? '展开旅行轨迹' : '收起旅行轨迹');
    if (closed && aside.contains(document.activeElement)) handle.focus({preventScroll:true});
    aside.inert = closed || document.body.classList.contains('earth-focus');
    if (!compact.matches) desktopRailClosed = closed;
  }

  function updateLayout() {
    setSidebar(compact.matches || desktopRailClosed);
    mapSettings.open = !compact.matches;
  }

  handle.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    press = {id:event.pointerId, x:event.clientX, y:event.clientY};
    handledPointer = false;
    handle.setPointerCapture(event.pointerId);
  });
  window.addEventListener('pointerup', event => {
    if (press?.id !== event.pointerId) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    press = null;
    handledPointer = true;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) {
      setSidebar(!aside.classList.contains('closed'));
    } else if (Math.abs(dx) > Math.abs(dy)) {
      setSidebar(dx < 0);
    }
  });
  window.addEventListener('pointercancel', event => {
    if (press?.id === event.pointerId) press = null;
  });
  handle.addEventListener('click', event => {
    if (!event.detail || !handledPointer) setSidebar(!aside.classList.contains('closed'));
    handledPointer = false;
  });
  compact.addEventListener('change',updateLayout);
  updateLayout();

  const launchers='#add,#edit,#openAlbum,#statsButton,#posterHeaderBtn,#statsPosterBtn,#earthHelp,.postcard-btn,.gallery-stage';
  let trigger=null;
  function rememberTrigger(event) {
    const source=event.target.closest(launchers);
    if (!source) return;
    const rect=source.getBoundingClientRect();
    trigger={x:event.clientX||rect.left+rect.width/2,y:event.clientY||rect.top+rect.height/2};
  }
  document.addEventListener('click',rememberTrigger,true);
  document.addEventListener('pointerdown',rememberTrigger,true);
  const overlays=[...document.querySelectorAll('.overlay')];
  const originObserver=new MutationObserver(changes=>{
    for (const {target} of changes) {
      if (target.classList.contains('hidden')) continue;
      const modal=target.querySelector('.modal');
      if (!modal) continue;
      const rect=modal.getBoundingClientRect();
      const bound=(n)=>Math.max(4,Math.min(96,n));
      const x=rect.width && trigger ? bound((trigger.x-rect.left)/rect.width*100) : 50;
      const y=rect.height && trigger ? bound((trigger.y-rect.top)/rect.height*100) : 50;
      modal.style.setProperty('--iris-x',x+'%');
      modal.style.setProperty('--iris-y',y+'%');
    }
    trigger=null;
  });
  for (const overlay of overlays) originObserver.observe(overlay,{attributeFilter:['class']});

  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  document.addEventListener('load',event=>{
    const image=event.target;
    if (!(image instanceof HTMLImageElement) || reduced.matches ||
        !image.matches('#albumOriginal,.album-photo img,.gallery-card img,#replayImage')) return;
    for (const animation of image.getAnimations()) {
      if (animation.id==='atlas-develop') animation.cancel();
    }
    const ease=getComputedStyle(document.documentElement).getPropertyValue('--ov-ease').trim();
    const effect=image.animate(
      [{opacity:.58,filter:'brightness(1.28) saturate(.2)'},{opacity:1,filter:'brightness(1) saturate(1)'}],
      {duration:340,easing:ease}
    );
    effect.id='atlas-develop';
  },true);

  const stats=document.querySelector('#statsOverlay');
  const closeStats=document.querySelector('#statsClose');
  const statsButton=document.querySelector('#statsButton');
  function dismissStats() { stats.classList.add('hidden');statsButton.focus({preventScroll:true}); }
  closeStats.onclick=dismissStats;
  statsButton.addEventListener('click',()=>{ if (!stats.classList.contains('hidden')) closeStats.focus({preventScroll:true}); });
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !event.defaultPrevented && !stats.classList.contains('hidden')) {
      event.preventDefault();
      dismissStats();
    }
  });
})();
