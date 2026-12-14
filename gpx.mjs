const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
export function gpx(points, name, description = '') {
  const track = points.map(([lat, lon, alt]) => `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">${Number.isFinite(alt) ? `<ele>${alt.toFixed(1)}</ele>` : ''}</trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Grupeta Oliveira" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${escape(name)}</name><desc>${escape(description)}</desc><trkseg>\n${track}\n</trkseg></trk></gpx>`;
}
