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
const report=$('report'), reportLink=$('report-link');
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
  worker=new Worker(new URL('./ruta-worker.mjs',import.meta.url),{type:'module'});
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
  report.hidden=true; reportLink.removeAttribute('href');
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
function missingReport(points, links) {
  const sections=[];
  for(const [label, items] of [['Puntos no reconocidos', points], ['Enlaces no encontrados', links]]) {
    const unique=[...new Set(items)];
    if(!unique.length) continue;
    // Un bloque de texto no interpreta menciones ni enlaces del aviso pegado.
    const rows=unique.slice(0,12).map(item=>`- ${item.replace(/[\r\n`]/g,' ').slice(0,100)}`);
    if(unique.length>rows.length) rows.push('- Hay más elementos. Añádelos aquí si es necesario.');
    sections.push(`**${label}**\n\n\`\`\`text\n${rows.join('\n')}\n\`\`\``);
  }
  if(!sections.length) return;
  reportLink.textContent=points.length && links.length?'Avisar de puntos o enlaces faltantes':points.length?'Avisar de puntos faltantes':'Avisar de enlaces faltantes';
  const query=new URLSearchParams({title:reportLink.textContent, body:sections.join('\n\n')});
  reportLink.href=`https://github.com/kdathu/grupetaoliveira/issues/new?${query}`;
  report.hidden=false;
}
form.onsubmit=async event=>{
  event.preventDefault(); if(busy || !ready) return;
  busy=true; updateButton(); clear(); status.textContent='Comprobando el itinerario…';
  try {
    const {routes,missing,unknown}=await ask('places',$('message').value);
    status.textContent=unknown.length?`Puntos no reconocidos: ${unknown.join(', ')}.`:missing.length?`Sin enlace: ${missing.join('; ')}.`:routes.length===1?'1 variante disponible.':routes.length?`${routes.length} variantes disponibles.`:'Indica al menos dos nombres de la biblioteca.';
    if(!routes.length) missingReport(unknown,missing);
    routes.forEach(addRoute);
  } catch(e) {status.textContent=e.message;}
  finally {busy=false; updateButton();}
};
async function init() {
  clear();
  try {
    const response=await fetch('./biblioteca.json');
    if(!response.ok) throw new Error('No se ha podido abrir la biblioteca publicada.');
    const library=await response.json();
    startWorker(); await ask('load',library); ready=Boolean(library.sources.length);
    status.textContent=ready?'':'Todavía no hay rutas publicadas.';
  } catch(e) {status.textContent=e.message;}
  finally {updateButton();}
}
init();
