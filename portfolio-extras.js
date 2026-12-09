'use strict';
(() => {
  const links=[
    {name:'Home',group:'Portfolio',url:'/',keywords:'leo developer'},
    {name:'Selected work',group:'Portfolio',url:'/#projects',keywords:'games projects'},
    {name:'Technical skills',group:'Portfolio',url:'/#skills',keywords:'unity c# physics'},
    {name:'Physics laboratory',group:'Interactive demo',url:'/#lab',keywords:'spring simulation sandbox'},
    {name:'About Leo',group:'Portfolio',url:'/#about',keywords:'education deltion'},
    {name:'Curriculum vitae',group:'Portfolio',url:'/cv.html',keywords:'cv resume print'},
    {name:'Hollowkin',group:'Case study',url:'/projects/hollowkin.html',keywords:'spider weaver survival ai creature'},
    {name:'House of Ghosts',group:'Case study',url:'/projects/house-of-ghosts.html',keywords:'vr xr horror'},
    {name:'PewPewArena',group:'Case study',url:'/projects/pewpewarena.html',keywords:'fps sniper school'},
    {name:'GitHub profile',group:'External',url:'https://github.com/HaXz0',keywords:'source code repositories'}
  ];
  const nav=document.querySelector('.nav-links');
  if(nav && typeof HTMLDialogElement!=='undefined'){
    const trigger=document.createElement('button');trigger.type='button';trigger.className='quick-open';trigger.innerHTML='Search <kbd>Ctrl K</kbd>';trigger.setAttribute('aria-haspopup','dialog');nav.append(trigger);
    const dialog=document.createElement('dialog');dialog.className='site-dialog';dialog.setAttribute('aria-labelledby','command-title');
    dialog.innerHTML='<div class="dialog-top"><h2 id="command-title">Quick navigation</h2><button class="dialog-close" type="button" aria-label="Close search">Esc</button></div><input class="command-input" type="search" aria-label="Search pages" placeholder="Find a project, skill or page…" autocomplete="off"><div class="command-results" aria-label="Matching pages"></div><div class="dialog-foot"><span>↑ ↓ Navigate</span><span>Enter Open</span><span>Esc Close</span></div>';
    document.body.append(dialog);const input=dialog.querySelector('input'), results=dialog.querySelector('.command-results');let matches=[],index=0,previous=null;
    function select(i){index=Math.max(0,Math.min(matches.length-1,i));[...results.querySelectorAll('a')].forEach((a,j)=>a.setAttribute('aria-current',String(j===index)));}
    function render(){const q=input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);matches=links.filter(l=>q.every(t=>(l.name+' '+l.group+' '+l.keywords).toLowerCase().includes(t)));results.replaceChildren();if(!matches.length){const p=document.createElement('p');p.className='command-empty';p.textContent='No matching pages.';results.append(p);}matches.forEach((l,j)=>{const a=document.createElement('a');a.className='command-option';a.href=l.url;const label=document.createElement('span');label.textContent=l.name;const meta=document.createElement('small');meta.textContent=l.group+' ↗';a.append(label,meta);a.addEventListener('pointerenter',()=>select(j));a.addEventListener('click',()=>dialog.close());results.append(a);});select(0);}
    function open(){if(dialog.open)return;previous=document.activeElement;input.value='';render();dialog.showModal();input.focus();}
    trigger.addEventListener('click',open);dialog.querySelector('.dialog-close').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
    dialog.addEventListener('close',()=>previous?.focus());input.addEventListener('input',render);
    input.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();select(index+(e.key==='ArrowDown'?1:-1));results.querySelectorAll('a')[index]?.scrollIntoView({block:'nearest'});}else if(e.key==='Enter'&&matches[index]){e.preventDefault();dialog.close();location.href=matches[index].url;}});
    document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]:not(.site-dialog)')){e.preventDefault();if(dialog.open)dialog.close();else if(!document.querySelector('dialog[open]'))open();}});
  }
  const main=document.querySelector('.case-page');
  const caseImage=main?.querySelector('.case-image');
  if(caseImage){
    const head=main.querySelector('.case-head'), sections=[...main.querySelectorAll('.prose section h2')];
    let facts=main.querySelector('.case-facts');
    if(facts?.tagName==='DL'){const aside=document.createElement('aside');aside.className='case-facts';facts.before(aside);facts.classList.remove('case-facts');aside.append(facts);facts=aside;}
    main.classList.add('has-case-toc');
    if(facts&&sections.length){const toc=document.createElement('nav');toc.className='case-contents';toc.setAttribute('aria-label','In this case study');const title=document.createElement('p');title.className='eyebrow';title.textContent='In this case study';const list=document.createElement('ol');const pairs=sections.map((h,i)=>{if(!h.id)h.id='section-'+(i+1);const li=document.createElement('li'),a=document.createElement('a');a.href='#'+h.id;a.textContent=h.textContent;li.append(a);list.append(li);return{h,a};});toc.append(title,list);facts.append(toc);const sync=()=>{let active=pairs[0];for(const p of pairs)if(p.h.getBoundingClientRect().top<180)active=p;pairs.forEach(p=>{if(p===active)p.a.setAttribute('aria-current','location');else p.a.removeAttribute('aria-current');});};let pending=false;window.addEventListener('scroll',()=>{if(!pending){pending=true;requestAnimationFrame(()=>{pending=false;sync();});}},{passive:true});sync();}
    if(head){const tools=document.createElement('div');tools.className='case-tools';const copy=document.createElement('button');copy.type='button';copy.textContent='Copy project link ↗';const feedback=document.createElement('span');feedback.className='copy-feedback';feedback.setAttribute('role','status');tools.append(copy,feedback);head.append(tools);copy.addEventListener('click',async()=>{const url=location.origin+location.pathname;try{await navigator.clipboard.writeText(url);feedback.textContent='Link copied';}catch{feedback.textContent='Copy this URL: '+url;}});}
    const img=caseImage.querySelector('img');if(img&&typeof HTMLDialogElement!=='undefined'){const zoom=document.createElement('button');zoom.type='button';zoom.className='image-zoom';zoom.setAttribute('aria-label','Enlarge project illustration');img.before(zoom);zoom.append(img);const label=document.createElement('span');label.className='image-zoom-label';label.textContent='Enlarge ↗';zoom.append(label);const modal=document.createElement('dialog');modal.className='site-dialog image-dialog';modal.setAttribute('aria-label','Enlarged project illustration');const top=document.createElement('div');top.className='dialog-top';const h=document.createElement('h2');h.textContent=caseImage.querySelector('figcaption')?.textContent||'Project illustration';const close=document.createElement('button');close.type='button';close.className='dialog-close';close.textContent='Close ×';top.append(h,close);const large=document.createElement('img');large.alt=img.alt;modal.append(top,large);document.body.append(modal);zoom.addEventListener('click',()=>{large.src=img.currentSrc||img.src;modal.showModal();close.focus();});close.addEventListener('click',()=>modal.close());modal.addEventListener('close',()=>zoom.focus());modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();}});}
  }
  const lab=document.querySelector('#lab');
  if(!lab)return;
  const canvas=lab.querySelector('canvas'),ctx=canvas?.getContext('2d');if(!ctx)return;
  const W=800,H=500, cols=15, rows=9, spacing=39, originX=127, originY=73, gravity=75;
  let points=[],springs=[],stiffness=90,run=false,visible=false,raf=0,last=0,acc=0,drag=null;
  const pref=matchMedia('(prefers-reduced-motion: reduce)');
  const toggle=lab.querySelector('[data-lab-play]'),status=lab.querySelector('[data-lab-status]'),count=lab.querySelector('[data-lab-count]'),slider=lab.querySelector('input'),output=lab.querySelector('output');
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  function reset(){
    points=[];springs=[];drag=null;acc=0;last=0;
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){const px=originX+x*spacing,py=originY+y*spacing;points.push({x:px,y:py,ox:px,oy:py,vx:0,vy:0,fx:0,fy:0,pin:y===0||((x===0||x===cols-1)&&y%3===0)});}
    function connect(a,b){springs.push({a,b,length:Math.hypot(points[a].x-points[b].x,points[a].y-points[b].y)});}
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){const i=y*cols+x;if(x+1<cols)connect(i,i+1);if(y+1<rows)connect(i,i+cols);if(x+1<cols&&y+1<rows)connect(i,i+cols+1);if(x>0&&y+1<rows)connect(i,i+cols-1);}
    count.textContent=points.length+' nodes / '+springs.length+' springs';draw();
  }
  function draw(){
    ctx.fillStyle='#0b100d';ctx.fillRect(0,0,W,H);ctx.strokeStyle='#1b281d';ctx.lineWidth=1;
    for(let x=0;x<W;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}for(let y=0;y<H;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
    for(const s of springs){const a=points[s.a],b=points[s.b],strain=Math.abs(Math.hypot(a.x-b.x,a.y-b.y)/s.length-1),t=clamp(strain*3,0,1);ctx.strokeStyle='rgba('+Math.round(104+t*140)+','+Math.round(151-t*42)+','+Math.round(91-t*32)+','+(.48+t*.35)+')';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
    for(const p of points){ctx.fillStyle=p.pin?'#e7ebd8':p===drag?.p?'#fff':'#c6ec83';ctx.beginPath();ctx.arc(p.x,p.y,p.pin?3.4:2.5,0,Math.PI*2);ctx.fill();}
    if(drag){ctx.strokeStyle='#c6ec83';ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(drag.p.x,drag.p.y);ctx.lineTo(drag.x,drag.y);ctx.stroke();ctx.setLineDash([]);}
  }
  function step(dt){
    for(const p of points){p.fx=0;p.fy=gravity;}
    for(const s of springs){const a=points[s.a],b=points[s.b],dx=b.x-a.x,dy=b.y-a.y,d=Math.max(.001,Math.hypot(dx,dy)),nx=dx/d,ny=dy/d;const force=stiffness*(d-s.length)+4*((b.vx-a.vx)*nx+(b.vy-a.vy)*ny);a.fx+=nx*force;a.fy+=ny*force;b.fx-=nx*force;b.fy-=ny*force;}
    if(drag&&!drag.p.pin){drag.p.fx+=(drag.x-drag.p.x)*350-drag.p.vx*16;drag.p.fy+=(drag.y-drag.p.y)*350-drag.p.vy*16;}
    for(const p of points){if(p.pin){p.x=p.ox;p.y=p.oy;p.vx=p.vy=0;continue;}p.vx=clamp((p.vx+p.fx*dt)*.994,-900,900);p.vy=clamp((p.vy+p.fy*dt)*.994,-900,900);p.x+=p.vx*dt;p.y+=p.vy*dt;if(p.x<12||p.x>W-12){p.x=clamp(p.x,12,W-12);p.vx*=-.2;}if(p.y<12||p.y>H-12){p.y=clamp(p.y,12,H-12);p.vy*=-.2;}}
  }
  function loop(t){raf=0;if(!run||!visible||document.hidden)return;acc+=last?Math.min(.045,(t-last)/1000):0;last=t;const dt=1/120;let n=0;while(acc>=dt&&n++<6){step(dt);acc-=dt;}draw();raf=requestAnimationFrame(loop);}
  function sync(){if(raf)cancelAnimationFrame(raf);raf=0;last=0;acc=0;if(run&&visible&&!document.hidden)raf=requestAnimationFrame(loop);}
  function setRun(value){run=value;toggle.textContent=run?'Pause':'Start simulation';toggle.setAttribute('aria-pressed',String(run));status.textContent=run?'Simulation active':'Simulation paused';if(!run)drag=null;sync();draw();}
  function pulse(){if(!run)setRun(true);for(const p of points)if(!p.pin){const dx=p.x-W/2,dy=p.y-H/2,d=Math.max(40,Math.hypot(dx,dy)),power=Math.max(0,1-d/310)*520;p.vx+=dx/d*power;p.vy+=dy/d*power;}draw();}
  function pos(e){const r=canvas.getBoundingClientRect();return{x:clamp((e.clientX-r.left)*W/r.width,0,W),y:clamp((e.clientY-r.top)*H/r.height,0,H)};}
  canvas.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'||!run)return;const q=pos(e);let closest=null,d=55;for(const p of points)if(!p.pin){const dist=Math.hypot(p.x-q.x,p.y-q.y);if(dist<d){d=dist;closest=p;}}if(closest){drag={p:closest,...q};canvas.setPointerCapture(e.pointerId);e.preventDefault();}});
  canvas.addEventListener('pointermove',e=>{if(drag)Object.assign(drag,pos(e));});['pointerup','pointercancel','lostpointercapture'].forEach(type=>canvas.addEventListener(type,()=>{drag=null;}));
  canvas.addEventListener('keydown',e=>{if(e.key===' '){e.preventDefault();pulse();}});
  toggle.addEventListener('click',()=>setRun(!run));lab.querySelector('[data-lab-pulse]').addEventListener('click',pulse);lab.querySelector('[data-lab-reset]').addEventListener('click',()=>{reset();sync();});
  slider.addEventListener('input',()=>{stiffness=Number(slider.value);output.value=String(stiffness);});
  if('IntersectionObserver' in window)new IntersectionObserver(e=>{visible=e[0].isIntersecting;sync();},{threshold:.05}).observe(lab);else visible=true;
  document.addEventListener('visibilitychange',sync);pref.addEventListener?.('change',()=>{if(pref.matches)setRun(false);});
  reset();setRun(false);
})();
