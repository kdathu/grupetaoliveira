const START = 'A Picaraña';
export const MAX_JOIN = 18;
const KEY = '\u0000';
const RAD = Math.PI / 180;
export const meters = (a,b) => 111195 * Math.hypot(a[0]-b[0], (a[1]-b[1])*Math.cos(a[0]*RAD));
const round = km => Math.round(km*10)/10;
const margin = km => Math.max(5, km*.10);
const pick = (obj, key, fn) => { if (!obj.has(key)) obj.set(key,fn()); return obj.get(key); };
const ascending = (a,b) => a[0]-b[0];
const fold = text => text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const pair = (a,b) => a+KEY+b;
export function samples(points) {
  const dist = [0];
  for (let i=1;i<points.length;i++) dist.push(dist.at(-1)+meters(points[i-1],points[i]));
  return dist;
}
function bisect(list,x,lo=0,hi=list.length) {
  while (lo<hi) { const mid=(lo+hi)>>1; if (list[mid]<x) lo=mid+1; else hi=mid; }
  return lo;
}
export function preview(track) {
  const index = new Set([0,track.length-1]), dist = samples(track);
  const stride = Math.max(1,Math.floor((track.length-1)/1600));
  for(let i=0;i<track.length;i+=stride) index.add(i);
  for(let i=1;i<track.length;i++) if ((track[i][2] === null) !== (track[i-1][2] === null)) { index.add(i-1); index.add(i); }
  const ids = [...index].sort((a,b)=>a-b);
  return {track:ids.map(i=>track[i].slice(0,2)), elevation:ids.map(i=>[dist[i]/1000,track[i][2]])};
}
function legPoints(leg) {
  const pts=leg.source.points.slice(Math.min(leg.start,leg.end),Math.max(leg.start,leg.end)+1);
  return leg.reverse ? pts.reverse() : pts;
}
export function joinTracks(parts) {
  const points=[];
  for (const part of parts) {
    const gap = points.length ? meters(points.at(-1),part[0]) : 0;
    if (gap > MAX_JOIN) throw new Error(`Los extremos están separados ${Math.round(gap)} m. El máximo para unirlos es ${MAX_JOIN} m.`);
    for (let i=points.length && gap < .2 ? 1 : 0;i<part.length;i++) points.push(part[i]);
  }
  return points;
}
const joined = path => joinTracks(path.map(legPoints));
const start = leg => leg.source.points[leg.start];
const end = leg => leg.source.points[leg.end];
const similarity = (a,b) => Math.abs(a.km-b.km)<Math.max(.18,.04*a.km) && a.sig.every((x,i)=>meters(x,b.sig[i])<=95);
const cost = leg => .06*leg.km + .12*leg.reverse - .17*Math.log1p(leg.support);
const unwrap = path => path.map(x=>x.variant).join(',');

// Match sustained GPS overlap (18 m, 30°, 60 m), in the *same* direction only.
export function repeatsDirection(points, meeting) {
  const STEP=15, R=18, cosine=Math.cos(meeting[0]*RAD), grid=new Map(), line=[];
  const xy=p=>[(p[1]-meeting[1])*111195*cosine,(p[0]-meeting[0])*111195];
  const cell=(x,y)=>Math.floor(x/R)+','+Math.floor(y/R);
  let [x,y]=xy(points[0]), px=x, py=y, remaining=STEP;
  for(let i=1;i<points.length;i++) {
    const [nx,ny]=xy(points[i]), dx=nx-x,dy=ny-y,len=Math.hypot(dx,dy);
    if (!len) continue;
    let d=remaining;
    for(;d<=len;d+=STEP) {
      const sx=x+d/len*dx,sy=y+d/len*dy,len2=Math.hypot(sx-px,sy-py)||1;
      const p=[(px+sx)/2,(py+sy)/2,(sx-px)/len2,(sy-py)/len2];
      pick(grid,cell(...p),()=>[]).push(line.length);
      line.push(p); px=sx; py=sy;
    }
    remaining=d-len; x=nx; y=ny;
  }
  let prior=new Map();
  for(let i=0;i<line.length;i++) {
    const [x,y,ux,uy]=line[i], cx=Math.floor(x/R),cy=Math.floor(y/R), row=new Map();
    for(let gx=cx-1;gx<=cx+1;gx++) for(let gy=cy-1;gy<=cy+1;gy++) for(const j of grid.get(gx+','+gy)||[]) {
      if(j>=i-2) continue;
      const [xx,yy,vx,vy]=line[j];
      if(ux*vx+uy*vy<.87 || (x-xx)**2+(y-yy)**2>R**2) continue;
      let first=[i,j];
      for(let d=0;d<=2;d++) {
        const candidate=prior.get(j-d);
        if(candidate && (candidate[0]<first[0] || candidate[0]===first[0] && candidate[1]<first[1])) first=candidate;
      }
      if (Math.min(i-first[0], j-first[1])*STEP>=60) return true;
      row.set(j,first);
    }
    prior=row;
  }
  return false;
}

export class Planner {
  constructor(data) {
    if(data.version!==1) throw new Error('La biblioteca web no tiene un formato compatible.');
    this.data=data;
    this.sources=data.sources.map(s=>({...s, dist:samples(s.points)}));
    this.aliases=new Map(); this.graph=new Map(); this.cache=new Map(); this.targets=new Map();
    Object.entries(data.places).forEach(([name,spec])=>[name,...spec[3].split('|').filter(Boolean)].forEach(alias=>this.aliases.set(fold(alias),name)));
    data.edges.forEach(([a,b,src,i,j,km,id,conflicts],index)=>{
      const e={source:this.sources[src], start:i, end:j, reverse:i>j, km,id,index, a,b, key:pair(a,b), conflicts:new Set(conflicts)};
      pick(this.graph,a,()=>[]).push(e);
    });
    this.recorded=data.recorded.map(id=>({id, label:this.sources[id].label, km:round(this.sources[id].dist.at(-1)/1000)}));
  }
  parse(message) {
    const places=[], unknown=[];
    let text=message.replace(/^\s*(?:sa[ií]da|salida|domingo)\b[^\n]*?\d{1,2}\s*[:;. ]\s*\d{2}\s*(?:horas?|h\b)?\s*[:\-]?/i,'');
    const note=/\([^()]*\)/;
    while (note.test(text)) text=text.replace(/\([^()]*\)/g,' ');
    text=text.split(/\btotal\b\s*[:.]?\s*(?:de\s+)?(?:kms?\b|\d)/i,1)[0]
      .replace(/\b\d+(?:[,.]\d+)?\s*(?:kms?\b|kil[oó]metros?\b)\.?\s*(?:aprox(?:imad[oa]s?)?\.?)?/gi,'');
    for(const entry of text.split(/[,;\n→]+|\s*->\s*|\s+[-–>]\s+/)) {
      const item=entry.split(/\b(?:parada\s+(?:(?:para|do|de|del)\s+)(?:(?:o|el)\s+)?)?caf[eé](?![\p{L}\p{N}_])/iu,1)[0].replace(/^[\s.:!?-]+|[\s.:!?-]+$/g,'');
      const key=fold(item).replace(/\s+tramo libre$/,'');
      if (this.aliases.has(key)) { const name=this.aliases.get(key); if(places.at(-1)!==name) places.push(name); }
      else if(key && !/^(?:tramo libre|polo puente|pola ponte|09[:.]30\s*(?:h|horas)?)$/.test(key)) unknown.push(item);
    }
    return {places,unknown};
  }
  legs(a,b) {
    return pick(this.cache,pair(a,b),()=>{
      const raw=[], groups=[], direct=meters(this.data.places[a],this.data.places[b]);
      for(const src of this.sources) for(const i of src.visits[a]) {
        const exits=src.visits[b], k=bisect(exits,i), d=src.dist;
        for(const j of exits.slice(Math.max(0,k-1),k+1)) {
          const len=Math.abs(d[j]-d[i]);
          if(len<100 || len>2.4*direct+1900) continue;
          const sig=Array.from({length:17},(_,f)=>src.points[bisect(d,d[i]+(d[j]-d[i])*f/16,Math.min(i,j),Math.max(i,j))]);
          raw.push({source:src,start:i,end:j,reverse:i>j,km:len/1000,sig});
        }
      }
      raw.sort((x,y)=>x.km-y.km || x.reverse-y.reverse);
      raw.forEach(leg=>{const group=groups.find(g=>similarity(g[0],leg)); if(group) group.push(leg); else groups.push([leg]);});
      return groups.flatMap((group,variant)=>{
        const support=new Set(group.map(leg=>leg.source.label)).size;
        return group.map(leg=>({...leg,support,variant}));
      });
    });
  }
  fromRecording(places, missing) {
    const result={places,unknown:[],missing,routes:[]};
    if(new Set(places).size<3) return result;
    let best;
    for(const source of this.sources) {
      const visits=places.map(name=>source.visits[name]);
      if(!visits.every(list=>list.length)) continue;
      const d=source.dist;
      for(const first of visits[0]) {
        const stops=[first];
        for(const list of visits.slice(1)) {
          const last=stops.at(-1), minIndex=bisect(d,d[last]+100,last+1);
          const next=list[bisect(list,minIndex)];
          if(next===undefined) break;
          stops.push(next);
        }
        if(stops.length!==places.length) continue;
        const length=d[stops.at(-1)]-d[first];
        if(!best || length<best.length) best={stops,source,length};
      }
    }
    if(!best) return result;
    const {stops,source}=best;
    const path=stops.slice(1).map((end,i)=>({source, start:stops[i], end, reverse:false}));
    return {...result,missing:[],routes:[this.card(places,path)]};
  }
  byPlaces(message) {
    const {places,unknown}=this.parse(message);
    if(Math.max(places.length,unknown.length)>24) throw new Error('Usa hasta 24 puntos de paso.');
    if(unknown.length || places.length<2) return {places,unknown,routes:[],missing:[]};
    const segments=places.slice(1).map((b,i)=>this.legs(places[i],b));
    const missing=segments.flatMap((variants,i)=>variants.length?[]:[`${places[i]} → ${places[i+1]}`]);
    if(missing.length) return this.fromRecording(places,missing);
    let states=segments[0].map(leg=>[cost(leg),[leg]]);
    for(let i=1;i<segments.length;i++) {
      const candidates=[];
      for(const leg of segments[i]) {
        const matches=[];
        for(const [score,path] of states) {
          const last=path.at(-1), gap=meters(end(last),start(leg));
          if(gap>MAX_JOIN) continue;
          const contiguous=last.source===leg.source && last.end===leg.start && last.reverse===leg.reverse;
          matches.push([score+cost(leg)+.025*gap-(contiguous ? .25 : 0),[...path,leg]]);
        }
        const known=new Set();
        for(const match of matches.sort(ascending)) {
          const key=unwrap(match[1]);
          if(known.has(key)) continue;
          known.add(key); candidates.push(match);
          if(known.size===3) break;
        }
      }
      if(!candidates.length) return this.fromRecording(places,[`${places[i]}: los tramos no enlazan en el mismo sitio.`]);
      states=candidates;
    }
    const routes=[], seen=new Set();
    for(const [,path] of states.sort(ascending)) {
      const key=unwrap(path); if(seen.has(key)) continue;
      seen.add(key); routes.push(this.card(places,path)); if(routes.length===3) break;
    }
    return {places,unknown,missing,routes};
  }
  byDistance(target) {
    if(!Number.isInteger(target) || target<5 || target>400) throw new Error('Indica una distancia entera entre 5 y 400 km.');
    if(this.targets.has(target)) return this.targets.get(target);
    const options=this.findCircuits(target).map(({path,km})=>this.card([START,...path.map(e=>e.b)],path,Math.abs(km-target)<=margin(target)));
    if(this.targets.size>=5) this.targets.delete(this.targets.keys().next().value);
    this.targets.set(target,options); return options;
  }
  findCircuits(target) {
    const transitions=new Map(), near=[], outside=[], limit=margin(target);
    let states=(this.graph.get(START)||[]).map(edge=>({path:[edge], km:edge.km, penalty:edge.reverse ? .12*edge.km : 0, links:new Set([edge.key])}));
    for(let i=0;i<27 && states.length;i++) {
      const bands=new Map();
      for(const state of states) {
        const first=state.path[0], last=state.path.at(-1);
        const next=pick(transitions,last.index,()=> (this.graph.get(last.b)||[]).map(e=>[e,meters(end(last),start(e))]).filter(([,gap])=>gap<=MAX_JOIN));
        for(const [edge,gap] of next) {
          if(state.links.has(edge.key) || state.path.some(e=>edge.conflicts.has(e.index))) continue;
          const km=state.km+edge.km+gap/1000, penalty=state.penalty+.02*gap+(edge.reverse ? .12*edge.km : 0);
          if(edge.b===START) {
            if(meters(end(edge),start(first))>MAX_JOIN) continue;
            const route={path:[...state.path,edge],km}, delta=Math.abs(km-target);
            if(delta<=limit) near.push([delta+penalty,route]); else outside.push([delta,route,penalty]);
            continue;
          }
          const estimate=km+meters(end(edge),start(first))/1000;
          const priority=penalty+Math.max(0,estimate-target)*2+Math.abs(estimate-target)*.06;
          const band=pick(bands,pair(edge.b,Math.floor(km/3)),()=>[]);
          if(band.length===7 && priority>=band.at(-1)[0]) continue;
          band.push([priority,{path:[...state.path,edge],km,penalty,links:new Set([...state.links,edge.key])}]);
          band.sort(ascending); if(band.length>7) band.pop();
        }
      }
      states=[...bands.values()].flat().sort(ascending).slice(0,800).map(([,s])=>s);
    }
    const results=[], checked=new Map(), selected=new Set();
    const itinerary=route=>{
      const names=route.path.map(e=>e.a), forward=names.join(KEY), back=[START,...names.slice(1).reverse()].join(KEY);
      return forward<back?forward:back;
    };
    let budget=100;
    const passes=(route,key)=> {
      const tries=checked.get(key)||0;
      if(tries>=3) return false;
      checked.set(key,tries+1); budget--;
      return !repeatsDirection(joined(route.path),this.data.meeting);
    };
    for(const [,route] of near.sort(ascending)) {
      if(!budget || results.length===12) break;
      const key=itinerary(route); if(selected.has(key)) continue;
      const variants=new Map(route.path.map(e=>[Math.abs(e.id),e.km]));
      if(results.some(([r,other])=>{
        let diff=0;
        for(const [id,km] of variants) if(!other.has(id)) diff+=km;
        for(const [id,km] of other) if(!variants.has(id)) diff+=km;
        return diff<Math.max(3,.075*Math.min(r.km,route.km));
      })) continue;
      if(passes(route,key)) { selected.add(key); results.push([route,variants]); }
    }
    if(results.length) return results.map(([r])=>r);
    outside.sort((a,b)=>a[0]-b[0]||a[2]-b[2]);
    const nearest=[];
    for(const below of [true,false]) {
      checked.clear(); budget=50;
      for(const option of outside) {
        const [,r]=option; if(!budget) break;
        if((r.km<target)===below && passes(r,itinerary(r))) { nearest.push(option); break; }
      }
    }
    return nearest.sort(ascending).map(([,r])=>r);
  }
  card(places,path,near=true) {
    const points=joined(path);
    return {places,points,km:round(samples(points).at(-1)/1000),near,reverse:path.some(e=>e.reverse),...preview(points)};
  }
  original(id) {
    if(!this.data.recorded.includes(id)) throw new Error('No existe esa salida.');
    const s=this.sources[id];
    const visits=Object.entries(s.visits).flatMap(([name, indexes])=>indexes.map(i=>[i,name])).sort(ascending);
    return {places:visits.map(([,name])=>name),points:s.points,km:round(s.dist.at(-1)/1000),reverse:false,near:true,...preview(s.points)};
  }
}
