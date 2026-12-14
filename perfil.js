'use strict';
function mountElevation(host, samples, position) {
  const panel = el('div', undefined, 'elevation');
  const title = el('h4', 'Perfil de elevación');
  panel.append(title); host.append(panel);
  let min = Infinity, max = -Infinity;
  for (const [, alt] of samples) {
    if (!Number.isFinite(alt)) continue;
    min = Math.min(min, alt); max = Math.max(max, alt);
  }
  const total = samples.at(-1)?.[0];
  if (!Number.isFinite(min) || !(total > 0)) {
    panel.append(el('p', 'Este recorrido no tiene datos de altitud suficientes.', 'quiet'));
    return;
  }

  const km = new Intl.NumberFormat('es', {maximumFractionDigits:2});
  const meters = new Intl.NumberFormat('es', {maximumFractionDigits:0});
  const fmtKm = n => `${km.format(n)} km`;
  const fmtAlt = n => Number.isFinite(n) ? `${meters.format(n)} m` : 'Sin dato de altitud';
  const hint = 'Mueve el cursor, toca el gráfico o usa las flechas.';
  const reading = el('p', hint, 'elevation-reading quiet');
  const ns = 'http://www.w3.org/2000/svg';
  function svg(tag, attributes = {}, text) {
    const node = document.createElementNS(ns, tag);
    for (const [k,v] of Object.entries(attributes)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const chart = svg('svg', {tabindex:0, role:'slider', 'aria-label':'Posición en el perfil de elevación',
    'aria-valuemin':0, 'aria-valuemax':total, 'aria-valuenow':0, 'aria-valuetext': `${fmtKm(0)} · ${fmtAlt(samples[0][1])}`});
  panel.append(chart, reading);
  const grid = svg('g', {class:'elevation-grid', 'aria-hidden':'true'});
  const fill = svg('path', {class:'elevation-fill', 'aria-hidden':'true'});
  const trace = svg('path', {class:'elevation-line', 'aria-hidden':'true'});
  const guide = svg('line', {class:'elevation-guide', 'aria-hidden':'true'});
  const dot = svg('circle', {r:4.5, class:'elevation-dot', 'aria-hidden':'true'});
  chart.append(grid, fill, trace, guide, dot);

  const step = Math.max(10, Math.ceil((max - min) / 30) * 10);
  const low = Math.floor(min / step) * step;
  const high = Math.max(low + step, Math.ceil(max / step) * step);
  let width = 0, active = null;
  const left = 49, top = 14, bottom = 127, height = 151;
  const x = value => left + value / total * (width - left - 12);
  const y = alt => bottom - (alt - low) / (high - low) * (bottom - top);
  function drawCursor() {
    guide.setAttribute('visibility', active === null ? 'hidden' : 'visible');
    const hasAlt = active !== null && Number.isFinite(samples[active][1]);
    dot.setAttribute('visibility', hasAlt ? 'visible' : 'hidden');
    if (active === null) return;
    const [distance, altitude] = samples[active], at = x(distance);
    guide.setAttribute('x1', at); guide.setAttribute('x2', at);
    dot.setAttribute('cx', at);
    if (hasAlt) dot.setAttribute('cy', y(altitude));
  }
  function render() {
    const available = chart.clientWidth || 440;
    if (available === width) return;
    width = available;
    chart.setAttribute('viewBox', `0 0 ${width} ${height}`);
    guide.setAttribute('y1', top); guide.setAttribute('y2', bottom);
    grid.replaceChildren();
    for (let alt = low; alt <= high; alt += step) {
      grid.append(svg('line', {x1:left, x2:x(total), y1:y(alt), y2:y(alt)}),
        svg('text', {x:left-5, y:y(alt), 'text-anchor':'end', 'dominant-baseline':'middle'}, fmtAlt(alt)));
    }
    const ticks = width < 360 ? 2 : 4;
    for (let i = 0; i <= ticks; i++) {
      const d = total * i / ticks;
      grid.append(svg('text', {x:x(d), y:height-6, 'text-anchor':i === ticks ? 'end' : 'middle'}, fmtKm(d)));
    }
    let line = '', area = '', start = null, last;
    const endArea = () => { if (start !== null) { area += `L${last},${bottom}L${start},${bottom}Z`; start = null; } };
    for (const [distance, alt] of samples) {
      if (!Number.isFinite(alt)) { endArea(); continue; }
      last = x(distance).toFixed(2);
      const segment = `${start === null ? 'M' : 'L'}${last},${y(alt).toFixed(2)}`;
      if (start === null) start = last;
      line += segment; area += segment;
    }
    endArea();
    trace.setAttribute('d', line); fill.setAttribute('d', area);
    drawCursor();
  }
  function pointAt(distance) {
    let lo = 0, hi = samples.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid][0] < distance) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 && distance - samples[lo-1][0] < samples[lo][0] - distance ? lo-1 : lo;
  }
  function move(index) {
    if (active === index) return;
    active = index;
    drawCursor(); position(index);
    if (index === null) { reading.textContent = hint; return; }
    const [distance, alt] = samples[index];
    const label = `${fmtKm(distance)} · ${fmtAlt(alt)}`;
    reading.textContent = label;
    chart.setAttribute('aria-valuenow', distance); chart.setAttribute('aria-valuetext', label);
  }
  function fromPointer(event) {
    const rect = chart.getBoundingClientRect();
    const at = (event.clientX - rect.left) * width / rect.width;
    const distance = Math.min(total, Math.max(0, (at - left) / (x(total) - left) * total));
    move(pointAt(distance));
  }
  chart.onpointermove = chart.onpointerdown = fromPointer;
  chart.onpointerleave = chart.onpointercancel = chart.onblur = () => move(null);
  chart.onfocus = () => { if (active === null) move(pointAt(Number(chart.getAttribute('aria-valuenow')))); };
  chart.onkeydown = event => {
    const distance = active === null ? Number(chart.getAttribute('aria-valuenow')) : samples[active][0];
    const direction = {ArrowLeft:-1, ArrowDown:-1, ArrowRight:1, ArrowUp:1}[event.key];
    if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(samples.length - 1);
    else if (direction) {
      const index = active ?? pointAt(distance);
      const next = pointAt(Math.min(total, Math.max(0, distance + direction * total / 100)));
      move(next !== index ? next : Math.min(samples.length - 1, Math.max(0, index + direction)));
    } else return;
    event.preventDefault();
  };
  render();
  return render;
}
