'use strict';
(() => {
  const root = document.documentElement;
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  let saved = null;
  try { saved = localStorage.getItem('portfolio-motion'); } catch {}
  let enabled = saved === null ? !preference.matches : saved === 'on' && !preference.matches;
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'motion-toggle'; button.setAttribute('aria-label','Decorative motion');
  button.innerHTML = '<span class="motion-icon" aria-hidden="true">◉</span><span>Motion</span><span class="motion-state"></span>';
  document.querySelector('.site-footer')?.append(button);
  const progress = document.createElement('div');
  progress.className = 'reading-progress'; progress.setAttribute('aria-hidden','true');
  document.body.append(progress);
  const hero = document.querySelector('.hero');
  let canvas, ctx, points = [], width = 0, height = 0, dpr = 1, frame = 0, last = 0, visible = true;
  let pointer = {x: 0, y: 0, active: false};
  if (hero) {
    canvas = document.createElement('canvas'); canvas.className = 'hero-field'; canvas.setAttribute('aria-hidden','true');
    hero.prepend(canvas); ctx = canvas.getContext('2d');
  }
  const compact = () => window.matchMedia('(max-width: 650px)').matches;
  function resizeField() {
    if (!ctx || !hero) return;
    const rect = hero.getBoundingClientRect();
    width = Math.max(1,rect.width); height = Math.max(1,rect.height); dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.ceil(width*dpr); canvas.height = Math.ceil(height*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    const count = compact() ? 22 : Math.min(64, Math.max(34,Math.round(width*height/14500)));
    points = Array.from({length:count}, () => ({x:Math.random()*width,y:Math.random()*height,vx:(Math.random()-.5)*12,vy:(Math.random()-.5)*12,r:.7+Math.random()*1.25,phase:Math.random()*Math.PI*2}));
    draw(0,0);
  }
  function draw(dt,time) {
    if (!ctx) return;
    ctx.clearRect(0,0,width,height);
    const reach=compact()?100:155;
    for (const p of points) {
      p.x += p.vx*dt; p.y += p.vy*dt;
      if(p.x<0||p.x>width){p.vx*=-1;p.x=Math.max(0,Math.min(width,p.x));}
      if(p.y<0||p.y>height){p.vy*=-1;p.y=Math.max(0,Math.min(height,p.y));}
      if(pointer.active && dt){const dx=p.x-pointer.x,dy=p.y-pointer.y,d=Math.hypot(dx,dy);if(d>1&&d<125){const push=(1-d/125)*14*dt;p.x=Math.max(0,Math.min(width,p.x+dx/d*push));p.y=Math.max(0,Math.min(height,p.y+dy/d*push));}}
    }
    for(let i=0;i<points.length;i++){
      const a=points[i];
      for(let j=i+1;j<points.length;j++){const b=points[j],dist=Math.hypot(a.x-b.x,a.y-b.y);if(dist<reach){ctx.strokeStyle='rgba(166,209,111,'+(.14*(1-dist/reach))+')';ctx.lineWidth=.75;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}}
      const pulse=.47+.2*Math.sin(time*.0012+a.phase);ctx.fillStyle='rgba(198,236,131,'+pulse+')';ctx.beginPath();ctx.arc(a.x,a.y,a.r,0,Math.PI*2);ctx.fill();
    }
  }
  function tick(time) {
    frame=0;
    if(!enabled || !visible || document.hidden || !ctx) return;
    if(!last||time-last>=32){const dt=last?Math.min((time-last)/1000,.065):0;last=time;draw(dt,time);}
    frame=requestAnimationFrame(tick);
  }
  function syncField(){
    if(frame){cancelAnimationFrame(frame);frame=0;}last=0;
    if(enabled&&visible&&!document.hidden&&ctx)frame=requestAnimationFrame(tick);
  }
  const reveals=[...document.querySelectorAll('.section-line,.feature,.project-card,.skill-grid article,.about>div,.contact-panel,.case-image,.case-facts,.prose section,.case-next')];
  let observer;
  if('IntersectionObserver' in window){
    observer=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{if(entry.isIntersecting){if(enabled)entry.target.classList.add('arrived');observer.unobserve(entry.target);}});
    },{threshold:.12});
    reveals.forEach(el=>observer.observe(el));
    if(hero){new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;syncField();},{threshold:0}).observe(hero);}
  }
  function applyMotion(){
    root.classList.toggle('motion-on',enabled);
    button.setAttribute('aria-pressed',String(enabled));
    button.disabled=preference.matches;
    button.title=preference.matches?'Reduced motion is enabled in your system settings.':'Toggle decorative animations';
    button.querySelector('.motion-state').textContent=enabled?'ON':'OFF';
    if(canvas){canvas.hidden=!enabled;if(enabled)resizeField();}
    syncField();
  }
  button.addEventListener('click',()=>{
    if(preference.matches){button.querySelector('.motion-state').textContent='OFF';return;}
    enabled=!enabled;try{localStorage.setItem('portfolio-motion',enabled?'on':'off');}catch{}applyMotion();
  });
  const preferenceChange=()=>{let value=null;try{value=localStorage.getItem('portfolio-motion');}catch{}enabled=!preference.matches&&value!=='off';applyMotion();};
  preference.addEventListener?.('change',preferenceChange);
  if(hero && ctx){
    if('ResizeObserver' in window)new ResizeObserver(()=>{if(enabled)resizeField();}).observe(hero);
    else window.addEventListener('resize',()=>{if(enabled)resizeField();},{passive:true});
    hero.addEventListener('pointermove',e=>{if(!enabled||e.pointerType==='touch')return;const r=hero.getBoundingClientRect();pointer={x:e.clientX-r.left,y:e.clientY-r.top,active:true};});
    hero.addEventListener('pointerleave',()=>{pointer.active=false;});
  }
  document.addEventListener('visibilitychange',syncField);
  document.querySelectorAll('.project-card,.feature,.hero-aside,.skill-grid article').forEach(el=>{
    el.addEventListener('pointermove',e=>{if(!enabled||e.pointerType==='touch')return;const r=el.getBoundingClientRect();el.style.setProperty('--spot-x',(e.clientX-r.left)+'px');el.style.setProperty('--spot-y',(e.clientY-r.top)+'px');});
  });
  const sectionLinks=[...document.querySelectorAll('.nav-links a[href^="#"]')].map(a=>({a,section:document.getElementById(a.hash.slice(1))})).filter(x=>x.section);
  let scrollPending=false;
  function updateScroll(){
    scrollPending=false;const max=root.scrollHeight-window.innerHeight;
    progress.style.transform='scaleX('+Math.max(0,Math.min(1,max>0?window.scrollY/max:0))+')';
    let active=null;
    for(const entry of sectionLinks){if(entry.section.getBoundingClientRect().top<=Math.min(190,window.innerHeight*.32))active=entry;}
    if(max>0&&window.scrollY>=max-4&&sectionLinks.length)active=sectionLinks[sectionLinks.length-1];
    sectionLinks.forEach(({a})=>{if(active?.a===a)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');});
  }
  function queueScroll(){if(!scrollPending){scrollPending=true;requestAnimationFrame(updateScroll);}}
  window.addEventListener('scroll',queueScroll,{passive:true});window.addEventListener('resize',queueScroll,{passive:true});
  applyMotion();updateScroll();
})();
