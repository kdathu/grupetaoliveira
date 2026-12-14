import {gpx} from './gpx.mjs';

const $ = id => document.getElementById(id);
function el(tag, text, cls) {
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  if(cls) node.className=cls;
  return node;
}
window.el=el; // El visor de elevación utiliza este constructor de elementos.
const form=$('places-form'), options=$('options'), pane=$('preview'), status=$('status');
const build=form.querySelector('button');
const format=new Intl.NumberFormat('es',{maximumFractionDigits:1});
const km=n=>`${format.format(n)} km`;
let ready=false, busy=false, worker, sequence=0;
const pending=new Map();
function ask(op,value) {
  const id=++sequence;
  return new Promise((resolve,reject)=>{
    pending.set(id,{resolve,reject});
    try { worker.postMessage({id,op,value}); }
    catch (error) { pending.delete(id); reject(error); }
  });
}
function startWorker() {
  worker=new Worker(new URL('./ruta-worker.mjs?v=grabacion-1',import.meta.url),{type:'module'});
  worker.onmessage=({data:{id,result,error}})=>{
    const request=pending.get(id); pending.delete(id);
    if(error) request?.reject(new Error(error)); else request?.resolve(result);
  };
  worker.onerror=()=>{
    const error=new Error('No se pudo iniciar el generador de rutas. Recarga la página o prueba otro navegador.');
    for(const request of pending.values()) request.reject(error);
    pending.clear(); ready=false; updateButton(); status.textContent=error.message;
  };
}
function updateButton() { build.disabled=!ready || busy; }
function clear() {
  options.replaceChildren();
  pane.replaceChildren($('empty-preview').content.cloneNode(true));
}
function download(route) {
  const xml=gpx(route.points,'Grupeta Oliveira',route.places.join(' → '));
  const url=URL.createObjectURL(new Blob([xml],{type:'application/gpx+xml'}));
  const link=el('a'); link.href=url; link.download=`grupetaoliveira-${route.km}km.gpx`;
  document.body.append(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30_000);
}
function showRoute(route,label,button) {
  for(const row of options.children) row.setAttribute('aria-pressed',String(row===button));
  const head=el('div',undefined,'route-head'), trace=el('div',undefined,'trace');
  const save=el('button','Descargar GPX','primary'); save.onclick=()=>download(route);
  head.append(el('h3',`${label} · ${km(route.km)}`),save);
  pane.replaceChildren(head,el('p',route.places.join(' → '),'itinerary'),trace);
  if(route.reverse) pane.append(el('p','Incluye tramos en sentido contrario al GPS original. Comprueba los sentidos de circulación.','warning'));
  mountTrack(trace,route.track,route.elevation);
}
function addRoute(route,index) {
  const label=`Variante ${index+1}`, button=el('button',undefined,'row');
  button.append(el('strong',label),el('span',km(route.km)));
  button.setAttribute('aria-pressed','false');
  button.onclick=()=>showRoute(route,label,button);
  options.append(button);
  if(index===0) button.click();
}
form.onsubmit=async event=>{
  event.preventDefault(); if(busy || !ready) return;
  busy=true; updateButton(); clear(); status.textContent='Comprobando el itinerario…';
  try {
    const {routes,missing,unknown}=await ask('places',$('message').value);
    status.textContent=unknown.length?`Puntos no reconocidos: ${unknown.join(', ')}.`:missing.length?`Sin enlace: ${missing.join('; ')}.`:routes.length===1?'1 variante disponible.':routes.length?`${routes.length} variantes disponibles.`:'Indica al menos dos nombres de la biblioteca.';
    routes.forEach(addRoute);
  } catch(e) {status.textContent=e.message;}
  finally {busy=false; updateButton();}
};
async function init() {
  clear();
  try {
    const response=await fetch('./biblioteca.json',{cache:'no-cache'});
    if(!response.ok) throw new Error('No se ha podido abrir la biblioteca publicada.');
    const library=await response.json();
    startWorker(); await ask('load',library); ready=Boolean(library.sources.length);
    status.textContent=ready?'':'Todavía no hay rutas publicadas.';
  } catch(e) {status.textContent=e.message;}
  finally {updateButton();}
}
init();
