'use strict';
// Скачивает улицы, дома и районы города из OpenStreetMap в addresses.json. Запускать раз в пару месяцев: node update-addresses.js
const fs = require('node:fs'), path = require('node:path');
const { center: [x, y] } = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const b = [y - .2, x - .25, y + .2, x + .25].map(n => n.toFixed(4)).join();
const query = `[out:json][timeout:50][bbox:${b}];(way[highway][name];nwr["addr:housenumber"];nwr[place][name];nwr[landuse=residential][name];);out center tags;`;
(async () => {
  let data;
  for (const host of ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try { const r = await fetch(host, { method: 'POST', headers: { 'User-Agent': 'address-index/1.0' }, body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(55000) }); if (!r.ok) throw new Error('HTTP ' + r.status); data = await r.json(); if (data.elements.length < 100) throw new Error('мало данных'); break; } catch (e) { console.error(host, e.message); data = null; }
  }
  if (!data) { console.error('Не удалось скачать адреса, прежний файл не тронут'); process.exit(1); }
  const names = t => [...new Set(['name:ru', 'name', 'name:ky', 'alt_name', 'alt_name:ru', 'old_name', 'old_name:ru', 'official_name'].flatMap(k => (t[k] || '').split(';')).map(s => s.trim()).filter(Boolean))];
  const out = { streets: [], houses: [], areas: [] }, r5 = n => +n.toFixed(5);
  for (const e of data.elements) {
    const t = e.tags || {}, p = e.center || e; if (p.lat == null) continue; const at = [r5(p.lng ?? p.lon), r5(p.lat)];
    if (t['addr:housenumber']) out.houses.push([(t['addr:street'] || t['addr:place'] || '').trim(), t['addr:housenumber'].trim(), ...at]);
    if (t.highway && t.name) out.streets.push([names(t), ...at]);
    else if ((t.place || t.landuse === 'residential') && t.name) out.areas.push([names(t), ...at]);
  }
  out.houses = out.houses.filter(h => h[0]);
  fs.writeFileSync(path.join(__dirname, 'addresses.json'), JSON.stringify(out));
  console.log(`Сохранено: домов ${out.houses.length}, отрезков улиц ${out.streets.length}, районов и сёл ${out.areas.length}`);
})();
