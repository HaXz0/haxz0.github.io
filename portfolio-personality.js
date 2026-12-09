'use strict';
(() => {
  const NS='http://www.w3.org/2000/svg', sprite='/assets/portfolio-icons.svg?v=20261209-4';
  const get=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('lv-'+key))??fallback;}catch{return fallback;}};
  const save=(key,value)=>{try{localStorage.setItem('lv-'+key,JSON.stringify(value));}catch{}};
  function icon(name,extra=''){const svg=document.createElementNS(NS,'svg');svg.setAttribute('class','ui-icon '+extra);svg.setAttribute('viewBox',name==='brand'?'0 0 48 48':'0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');const use=document.createElementNS(NS,'use');use.setAttribute('href',sprite+'#'+name);svg.append(use);return svg;}
  function el(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;}
  function svgEl(tag,attrs={}){const node=document.createElementNS(NS,tag);Object.entries(attrs).forEach(([k,v])=>node.setAttribute(k,String(v)));return node;}
  document.querySelectorAll('.mark').forEach(mark=>{mark.replaceChildren(icon('brand','brand-icon'));});
  const skills=['code','physics','vr','workflow'];document.querySelectorAll('.skill-symbol').forEach((item,i)=>{if(skills[i])item.append(icon(skills[i]));});
  const search=document.querySelector('.quick-open');if(search)search.prepend(icon('search'));
  const motion=document.querySelector('.motion-toggle');if(motion){motion.querySelector('.motion-icon')?.replaceWith(icon('motion'));}
  const footer=document.querySelector('.site-footer');if(!footer)return;
  const settings=el('div','footer-settings');footer.append(settings);if(motion)settings.append(motion);
  // Sound is opt-in. The audio context is created/resumed only during a trusted interaction.
  const Audio=window.AudioContext||window.webkitAudioContext;
  let sound=Boolean(Audio&&get('sound',false)),audio=null,lastTone=-Infinity;
  const soundButton=el('button');soundButton.type='button';soundButton.disabled=!Audio;soundButton.setAttribute('aria-label','Interface sound');
  function renderSound(){soundButton.replaceChildren(icon(sound?'sound':'mute'),document.createTextNode('Sound '+(sound?'ON':'OFF')));soundButton.setAttribute('aria-pressed',String(sound));soundButton.title=Audio?'Toggle quiet interface sounds':'Audio is not supported by this browser';}
  function tone(kind='click'){
    if(!sound||!Audio||document.hidden)return;
    const now=performance.now();if(kind==='click'&&now-lastTone<100)return;lastTone=now;
    try{
      if(!audio)audio=new Audio();
      const play=()=>{
        if(!sound||audio.state!=='running')return;
        const t=audio.currentTime;
        const notes=kind==='achievement'?[[440,0,.07],[554,.065,.09],[660,.13,.14]]:kind==='confirm'?[[410,0,.065],[540,.05,.09]]:[[300,0,.035]];
        for(const [hz,delay,dur] of notes){const osc=audio.createOscillator(),gain=audio.createGain();osc.type='sine';osc.frequency.setValueAtTime(hz,t+delay);if(kind==='click')osc.frequency.exponentialRampToValueAtTime(hz*.75,t+delay+dur);gain.gain.setValueAtTime(.0001,t+delay);gain.gain.exponentialRampToValueAtTime(kind==='achievement'?.024:.018,t+delay+.007);gain.gain.exponentialRampToValueAtTime(.0001,t+delay+dur);osc.connect(gain);gain.connect(audio.destination);osc.start(t+delay);osc.stop(t+delay+dur+.015);osc.onended=()=>{osc.disconnect();gain.disconnect();};}
      };
      if(audio.state==='suspended')audio.resume().then(play).catch(()=>{});else play();
    }catch{}
  }
  soundButton.addEventListener('click',()=>{sound=!sound;save('sound',sound);renderSound();if(sound)tone('confirm');});settings.append(soundButton);renderSound();
  document.addEventListener('click',e=>{const target=e.target.closest?.('button,a[href]');if(!e.isTrusted||!target||target===soundButton||target.disabled||target.matches('[data-lab-pulse],.weaver-mascot,.footer-discovery,.quick-open'))return;tone(target.matches('[aria-pressed],.dialog-close')?'confirm':'click');});
  // Field notes: achievement flags live only in this browser.
  const definitions=[
    ['navigator','Pathfinder','Use the quick-navigation palette.'],
    ['scientist','Ripple Effect','Send a pulse through the physics laboratory.'],
    ['weaver','A Small Encounter','Find the wandering Weaver.'],
    ['archivist','Systems Explorer','Visit all three project case studies.'],
    ['classic','Old School','Discover the classic game-code secret.'],
    ['complete','Curiosity Rewarded','Discover every other field note.']
  ];
  const validIds=new Set(definitions.map(d=>d[0]));const stored=get('discoveries',[]);const found=new Set(Array.isArray(stored)?stored.filter(x=>validIds.has(x)):[]);
  const visitedData=get('visited-projects',[]);const visited=new Set(Array.isArray(visitedData)?visitedData.filter(p=>['/projects/hollowkin.html','/projects/house-of-ghosts.html','/projects/pewpewarena.html'].includes(p)):[]);
  const journal=el('button','footer-discovery');journal.type='button';journal.setAttribute('aria-label','Open hidden discoveries');journal.setAttribute('aria-haspopup','dialog');settings.append(journal);
  function refreshJournal(){journal.replaceChildren(icon('discovery'),document.createTextNode('Field notes '+found.size+'/'+definitions.length));}
  const toast=el('div','discovery-toast');toast.hidden=true;toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');document.body.append(toast);
  let timeout=0,dialog=null,list=null,summary=null,prevFocus=null;
  function refreshList(){if(!list||!summary)return;summary.textContent=found.size+' / '+definitions.length;list.replaceChildren();for(const [id,title,description] of definitions){const has=found.has(id),li=el('li','discovery-item'+(has?' found':'')),copy=el('div');li.append(icon(has?'discovery':'search'));copy.append(el('strong','',has?title:'Undiscovered'),el('p','',has?description:'A secret is still waiting.'));li.append(copy);list.append(li);}}
  function unlock(id,notify=true){
    if(!validIds.has(id)||found.has(id))return;found.add(id);if(definitions.filter(d=>d[0]!=='complete').every(d=>found.has(d[0])))found.add('complete');save('discoveries',[...found]);refreshJournal();refreshList();
    if(!notify)return;const def=definitions.find(d=>d[0]===id);const copy=el('div');copy.append(el('small','','Discovery unlocked'),el('strong','',def[1]),el('p','',found.has('complete')&&found.size===definitions.length?'Field notes complete.':def[2]));toast.replaceChildren(icon('discovery'),copy);toast.hidden=false;clearTimeout(timeout);timeout=setTimeout(()=>{toast.hidden=true;},3600);tone('achievement');
  }
  refreshJournal();
  if(typeof HTMLDialogElement!=='undefined'){
    dialog=el('dialog','site-dialog');dialog.setAttribute('aria-labelledby','field-notes-title');const top=el('div','dialog-top');const h=el('h2','','Field notes');h.id='field-notes-title';const close=el('button','dialog-close','Close ×');close.type='button';top.append(h,close);const info=el('div','discovery-summary');const copy=el('p','','Small secrets hidden throughout this portfolio. Progress stays on this device.');summary=el('strong');info.append(copy,summary);list=el('ol','discovery-list');dialog.append(top,info,list);document.body.append(dialog);refreshList();
    journal.addEventListener('click',()=>{if(document.querySelector('dialog[open]'))return;prevFocus=document.activeElement;refreshList();dialog.showModal();close.focus();tone('confirm');});
    close.addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>prevFocus?.focus());dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  }else{journal.disabled=true;journal.title='The discovery journal requires dialog support.';}
  if(['/projects/hollowkin.html','/projects/house-of-ghosts.html','/projects/pewpewarena.html'].includes(location.pathname)){visited.add(location.pathname);save('visited-projects',[...visited]);if(visited.size===3)unlock('archivist',false);}
  document.addEventListener('click',e=>{if(!e.isTrusted)return;if(e.target.closest?.('.quick-open'))unlock('navigator');if(e.target.closest?.('[data-lab-pulse]'))unlock('scientist');});
  const sequence=['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];let keyIndex=0;
  document.addEventListener('keydown',e=>{if(!e.isTrusted||e.repeat)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&search){unlock('navigator');return;}if(e.ctrlKey||e.metaKey||e.altKey||e.target.closest?.('input,textarea,select,[contenteditable=true],dialog')){keyIndex=0;return;}const k=e.key.length===1?e.key.toLowerCase():e.key;if(k===sequence[keyIndex]){keyIndex++;if(keyIndex===sequence.length){keyIndex=0;unlock('classic');}}else keyIndex=k===sequence[0]?1:0;});
  // Procedural eight-legged mascot. Each foot stays in world space during stance.
  const trail=el('div','wrap weaver-trail');const label=el('span','trail-label','Field observation / 01');trail.append(label);
  const mascot=el('button','weaver-mascot');mascot.type='button';mascot.setAttribute('aria-label','Inspect wandering Weaver');mascot.title='A tiny curious creature';
  const view=svgEl('svg',{viewBox:'0 0 104 58','aria-hidden':'true',focusable:'false'}),body=svgEl('g');
  const legs=Array.from({length:8},(_,i)=>{const path=svgEl('path',{class:'leg'+(i<4?' rear-leg':'')});view.append(path);return {path,foot:0,start:0,end:0,previous:0,phase:0,local:i%4,side:i<4?-1:1};});
  const shadow=svgEl('ellipse',{cx:52,cy:53,rx:23,ry:3,fill:'#050805',opacity:'.5'});view.insertBefore(shadow,view.firstChild);
  body.append(svgEl('ellipse',{class:'shell',cx:43,cy:27,rx:15,ry:12}),svgEl('path',{class:'shell-seam',d:'M31 25Q43 17 55 25M32 30Q43 36 54 30'}),svgEl('ellipse',{class:'shell',cx:61,cy:30,rx:10,ry:9}),svgEl('path',{class:'shell-seam',d:'M69 32l5 4-5 2'}),svgEl('circle',{class:'eye',cx:66,cy:27,r:1.75}),svgEl('circle',{class:'eye',cx:69,cy:30,r:1.15}));
  view.append(body);mascot.append(view);trail.append(mascot);footer.before(trail);
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let x=12,dir=1,simTime=0,last=0,frame=0,visible=false,pointer=null,restUntil=0,focus=false,initialized=false;
  const width=()=>mascot.getBoundingClientRect().width||104;
  const maxX=()=>Math.max(12,trail.clientWidth-width()-12);
  const moving=()=>document.documentElement.classList.contains('motion-on')&&!reduce.matches;
  const lerp=(a,b,t)=>a+(b-a)*t;
  function resetLegs(){for(const l of legs){l.phase=((l.local+(l.side===1?1:0))%2)*.5;l.foot=x+width()/2+dir*(l.local-1.5)*15;l.start=l.end=l.foot;l.previous=l.phase;}initialized=true;}
  function pose(dt,speed){
    const scale=104/width(),bodyBob=speed?Math.sin(simTime*8)*1.3:0;
    body.setAttribute('transform',dir===1?'translate(0 '+bodyBob+')':'translate(104 '+bodyBob+') scale(-1 1)');
    for(const l of legs){
      const offset=(l.local-1.5)*15,phase=(l.phase+simTime*1.35)%1,stance=phase<.58;
      if(speed&&l.previous<.58&&!stance){l.start=l.foot;l.end=x+width()/2+dir*offset+dir*speed*.22;}
      if(speed&&l.previous>=.58&&stance)l.foot=l.end;
      let fx=l.foot,lift=0;
      if(speed&&!stance){const t=(phase-.58)/.42;fx=lerp(l.start,l.end,t);lift=Math.sin(t*Math.PI)*(l.side===1?10:7);}
      if(!speed&&!initialized)fx=x+width()/2+dir*offset;
      l.previous=phase;
      const hipX=52+dir*(l.local-1.5)*7,hipY=30+bodyBob+(l.side===1?3:-2),footX=(fx-x)*scale,footY=(l.side===1?53:46)-lift;
      const kneeX=lerp(hipX,footX,.65)+dir*(l.local-1.5)*4,kneeY=Math.min(hipY-9,footY-17)+(l.side===1?4:-2);
      l.path.setAttribute('d','M'+hipX.toFixed(2)+' '+hipY.toFixed(2)+' L'+kneeX.toFixed(2)+' '+kneeY.toFixed(2)+' L'+footX.toFixed(2)+' '+footY.toFixed(2));
    }
    mascot.style.setProperty('--weaver-x',x.toFixed(2)+'px');
  }
  function tick(t){
    frame=0;if(!moving()||!visible||document.hidden)return;
    const dt=last?Math.min(.045,(t-last)/1000):0;last=t;
    let speed=focus||t<restUntil?0:24;
    if(pointer!==null&&!focus&&t>=restUntil){const distance=pointer-(x+width()/2);if(Math.abs(distance)<80){const away=distance>0?-1:1;if((away<0&&x>13)||(away>0&&x<maxX()-1)){if(dir!==away){dir=away;simTime=0;resetLegs();}speed=45;}else speed=0;}}
    if(speed){if(x<=12&&dir<0||x>=maxX()&&dir>0){dir*=-1;simTime=0;resetLegs();restUntil=t+450;speed=0;}else{x=Math.max(12,Math.min(maxX(),x+dir*speed*dt));simTime+=dt;}}
    pose(dt,speed);frame=requestAnimationFrame(tick);
  }
  function sync(){
    if(frame)cancelAnimationFrame(frame);frame=0;last=0;
    x=Math.max(12,Math.min(maxX(),x));resetLegs();pose(0,0);
    if(moving()&&visible&&!document.hidden)frame=requestAnimationFrame(tick);
  }
  mascot.addEventListener('click',()=>{restUntil=performance.now()+1400;if(!found.has('weaver'))unlock('weaver');else tone('confirm');label.textContent='Field observation / Weaver encountered';});
  mascot.addEventListener('focus',()=>{focus=true;});mascot.addEventListener('blur',()=>{focus=false;});
  trail.addEventListener('pointermove',e=>{if(e.pointerType!=='touch'){pointer=e.clientX-trail.getBoundingClientRect().left;}});trail.addEventListener('pointerleave',()=>{pointer=null;});
  if('IntersectionObserver' in window)new IntersectionObserver(e=>{visible=e[0].isIntersecting;sync();},{threshold:.01}).observe(trail);else visible=true;
  if('ResizeObserver' in window)new ResizeObserver(sync).observe(trail);else window.addEventListener('resize',sync,{passive:true});
  if('MutationObserver' in window)new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  reduce.addEventListener?.('change',sync);document.addEventListener('visibilitychange',sync);sync();
  // A harmless developer-console Easter egg.
  if(window.console)console.info('%cLV. / Field notes: curiosity is a feature.','color:#94b66b;font-weight:bold');
})();
