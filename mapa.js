'use strict';
function mountTrack(host, points, elevation) {
  const shell=el('div',undefined,'map-shell'), tools=el('div',undefined,'map-tools');
  const reset=el('button','Ver recorrido'); reset.type='button'; tools.append(reset);
  const canvas=el('div',undefined,'track-map'); canvas.setAttribute('aria-label','Mapa del recorrido');
  const status=el('p',undefined,'quiet'); status.hidden=true;
  shell.append(tools,canvas,status); host.append(shell);
  const map=L.map(canvas,{scrollWheelZoom:true,maxZoom:19});
  map.zoomControl.zoomInTitle='Acercar'; map.zoomControl.zoomOutTitle='Alejar';
  const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
    maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  });
  tiles.on('tileerror',()=>{
    status.textContent='Parte del mapa base no está disponible. El trazado sigue visible.'; status.hidden=false;
  });
  tiles.addTo(map);
  const route=L.polyline(points,{color:'#064ecf',weight:4,opacity:.94,interactive:false}).addTo(map);
  const fit=()=>map.fitBounds(route.getBounds(),{padding:[26,26],maxZoom:17});
  reset.onclick=fit; fit();
  L.circleMarker(points[0],{radius:8,color:'white',weight:2,fillColor:'#064ecf',fillOpacity:1,interactive:false}).addTo(map);
  L.circleMarker(points.at(-1),{radius:4,color:'#161f35',fillOpacity:1,interactive:false}).addTo(map);
  let resizeProfile;
  if(elevation?.length===points.length) {
    const cursor=L.circleMarker(points[0],{radius:7,color:'white',weight:2.5,fillColor:'#ae4c15',fillOpacity:1,
      interactive:false,className:'elevation-map-cursor'});
    resizeProfile=mountElevation(host,elevation,index=>{
      if(index===null) {cursor.remove(); return;}
      const p=points[index]; cursor.setLatLng(p).addTo(map).bringToFront();
      if(!map.getBounds().contains(p)) map.panInside(p,{padding:[20,20],animate:false});
    });
  }
  const resize=new ResizeObserver(()=>{map.invalidateSize({pan:false}); resizeProfile?.();});
  resize.observe(canvas);
  const detach=new MutationObserver(()=>{
    if(!shell.isConnected) {detach.disconnect(); resize.disconnect(); map.remove();}
  });
  detach.observe(host.parentElement,{childList:true});
}
