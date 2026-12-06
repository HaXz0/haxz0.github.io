'use strict';
const menu = document.querySelector('.menu'), nav = document.querySelector('.navlinks');
if(menu && nav){const close=()=>{nav.classList.remove('open');menu.setAttribute('aria-expanded','false');};menu.addEventListener('click',()=>{const open=nav.classList.toggle('open');menu.setAttribute('aria-expanded',String(open));});nav.querySelectorAll('a').forEach(a=>a.addEventListener('click',close));document.addEventListener('keydown',e=>{if(e.key==='Escape'){close();menu.focus();}});}
const filters=[...document.querySelectorAll('.filter')], cards=[...document.querySelectorAll('[data-category]')];
filters.forEach(button=>button.addEventListener('click',()=>{filters.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));const category=button.dataset.filter;cards.forEach(card=>card.hidden=category!=='all'&&!card.dataset.category.split(' ').includes(category));const status=document.querySelector('#filter-status');if(status)status.textContent=`${cards.filter(c=>!c.hidden).length} projects shown`;}));
const printButton=document.querySelector('#print-cv');if(printButton)printButton.addEventListener('click',()=>window.print());
