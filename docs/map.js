'use strict';
// Карта: бесплатные данные OpenStreetMap, раскраска приближена к светлой карте города.
const RMap = (() => {
  let cur = '$', map, markers = [], items = [], onPick = () => { }, onMove = () => { }, point, onPoint;
  function paint(s) {
    const set = (l, k, v) => { (l.paint ||= {})[k] = v; };
    for (const l of s.layers) {
      const src = l['source-layer'], id = l.id;
      if (l.type === 'background') set(l, 'background-color', '#eaf1ec');
      if (l.type === 'fill') {
        if (src === 'water') set(l, 'fill-color', '#7cc8f5');
        if (src === 'park' || id === 'landcover_grass' || id === 'landcover_wood') { set(l, 'fill-color', '#a9e09a'); set(l, 'fill-opacity', .8); }
        if (id === 'landuse_residential') set(l, 'fill-color', '#eaf1ec');
        if (src === 'building') { set(l, 'fill-color', '#dbe3dd'); set(l, 'fill-outline-color', '#b3c0b8'); }
      }
      if (l.type === 'fill-extrusion') { set(l, 'fill-extrusion-color', '#d9e2dc'); set(l, 'fill-extrusion-opacity', .85); }
      if (l.type === 'line' && src === 'waterway') set(l, 'line-color', '#7cc8f5');
      if (l.type === 'line' && src === 'transportation' && !/rail|path/.test(id)) set(l, 'line-color', /casing/.test(id) ? '#c9d6ce' : /motorway|trunk/.test(id) ? '#ffbf2b' : /secondary/.test(id) ? '#ffd978' : '#ffffff');
      if (l.type === 'symbol' && l.layout && JSON.stringify(l.layout['text-field'] || '').includes('name')) l.layout['text-field'] = ['coalesce', ['get', 'name:ru'], ['get', 'name']];
    }
    s.layers.push({ id: 'house-numbers', type: 'symbol', source: 'openmaptiles', 'source-layer': 'housenumber', minzoom: 16, layout: { 'text-field': ['get', 'housenumber'], 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: { 'text-color': '#55645b', 'text-halo-color': '#fff', 'text-halo-width': 1 } });
    return s;
  }
  async function init(cfg, h) {
    cur = cfg.currency; onPick = h.pick; onMove = h.move;
    try {
      const r = await fetch('https://tiles.openfreemap.org/styles/liberty'); if (!r.ok) throw 0;
      map = new maplibregl.Map({ container: 'map', style: paint(await r.json()), center: cfg.center, zoom: cfg.zoom - (innerWidth > 800 ? 0 : .7), maxPitch: 65, attributionControl: { compact: true } });
    } catch { document.getElementById('maperr').hidden = false; return; }
    if (home()) map.panBy([0, innerWidth > 800 ? 80 : 20], { duration: 0 });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    map.on('moveend', () => { draw(); onMove(); });
    map.on('click', e => { if (onPoint) setPoint(e.lngLat.lng, e.lngLat.lat, true); });
    document.getElementById('tilt').onclick = e => { const on = map.getPitch() < 20; map.easeTo({ pitch: on ? 58 : 0, zoom: on ? Math.max(map.getZoom(), 15.5) : map.getZoom() }); e.currentTarget.textContent = on ? '2D' : '3D'; };
    new ResizeObserver(() => map.resize()).observe(document.getElementById('map'));
    draw(); if (point) { const p = point; point = null; setPoint(p.lng, p.lat, false, true); }
  }
  const wide = () => innerWidth > 800, home = () => document.body.classList.contains('home'), off = () => wide() && !home() ? [228, 0] : [0, 0];
  const pad = () => { const h = map.getContainer().clientHeight; return h < 620 ? 40 : { top: 140, bottom: home() ? 300 : 70, left: wide() && !home() ? 500 : 60, right: 60 }; };
  const short = n => n >= 1e6 ? +(n / 1e6).toFixed(2) + ' млн' : n >= 1000 ? +(n / 1000).toFixed(1) + ' тыс.' : String(n);
  function draw() {
    if (!map) return;
    markers.forEach(m => m.remove()); markers = [];
    if (onPoint) return;
    const { width: w, height: hh } = map.getContainer().getBoundingClientRect(), groups = [];
    for (const o of items) {
      const p = map.project([o.lng, o.lat]); if (p.x < -60 || p.y < -60 || p.x > w + 60 || p.y > hh + 60) continue;
      const g = groups.find(g => Math.abs(g.x - p.x) < 58 && Math.abs(g.y - p.y) < 32);
      g ? g.list.push(o) : groups.push({ x: p.x, y: p.y, list: [o] });
    }
    for (const g of groups) {
      const o = g.list[0], many = g.list.length > 1, wrap = document.createElement('div'), b = document.createElement('button');
      b.type = 'button'; b.className = 'pin ' + (many ? 'group' : o.type + (o.status === 'active' ? '' : ' dim')); b.textContent = many ? g.list.length : short(o.price) + ' ' + cur; b.dataset.ids = g.list.map(x => x.id).join();
      b.setAttribute('aria-label', many ? `Объектов рядом: ${g.list.length}` : `${o.address}, ${o.price} ${cur}`);
      b.onclick = e => {
        e.stopPropagation(); if (!many) return onPick([o.id]);
        const spread = g.list.some(x => Math.abs(x.lng - o.lng) > 5e-5 || Math.abs(x.lat - o.lat) > 5e-5);
        if (!spread || map.getZoom() > 17.5) return onPick(g.list.map(x => x.id));
        const bb = new maplibregl.LngLatBounds(); g.list.forEach(x => bb.extend([x.lng, x.lat])); map.fitBounds(bb, { padding: pad(), maxZoom: 18 });
      };
      wrap.append(b); const c = many ? [g.list.reduce((s, x) => s + x.lng, 0) / g.list.length, g.list.reduce((s, x) => s + x.lat, 0) / g.list.length] : [o.lng, o.lat];
      markers.push(new maplibregl.Marker({ element: wrap }).setLngLat(c).addTo(map));
    }
  }
  function setPoint(lng, lat, notify, fly) {
    if (!map) { point = { lng, lat }; if (notify && onPoint) onPoint(lng, lat); return; }
    if (!point || !point.setLngLat) { point = new maplibregl.Marker({ color: '#d14a00', draggable: true }).setLngLat([lng, lat]).addTo(map); point.on('dragend', () => { const p = point.getLngLat(); onPoint && onPoint(p.lng, p.lat); }); }
    else point.setLngLat([lng, lat]);
    if (fly) map.easeTo({ center: [lng, lat], offset: off(), zoom: fly === true ? Math.max(map.getZoom(), 17) : fly });
    if (notify && onPoint) onPoint(lng, lat);
  }
  return {
    init, setPoint, show(list) { items = list; draw(); },
    pointMode(fn) { onPoint = fn; if (point && point.remove) point.remove(); point = null; if (map) map.getCanvas().style.cursor = fn ? 'crosshair' : ''; draw(); },
    fly(o) { if (map) map.easeTo({ center: [o.lng, o.lat], offset: off(), zoom: Math.max(map.getZoom(), 15.5) }); },
    inside(o) { return !map || map.getBounds().contains([o.lng, o.lat]); },
    hot(id) { document.querySelectorAll('.pin').forEach(p => p.classList.toggle('hot', !!id && p.dataset.ids.split(',').includes(String(id)))); }
  };
})();
