'use strict';
// Поиск адреса по скачанным данным города (addresses.json): без интернета, ограничений и отправки адресов наружу.
const KIND = /^(улица|ул|проспект|проспекти|пр|пр-т|переулок|пер|проезд|микрорайон|мкрн|мкр|м-н|жилмассив|массив|дом|д|город|г|көчөсү|кочосу|көчө|тар|кичи|району|район|село|айылы|street|avenue)$/;
const AREA = /(^|[\s,.(])(микрорайон|мкрн|мкр|м-н|жилмассив|ж\/м|кичи район)/i;
const low = s => String(s).toLowerCase().replace(/ё/g, 'е');
const words = s => low(s).replace(/ж\/м/g, ' ').replace(/пр-т|м-н/g, ' ').split(/[^a-zа-яөүң0-9]+/).filter(w => w && !KIND.test(w) && (w.length > 1 || /\d/.test(w)));
const num = s => low(s).replace(/[\s"«»]/g, '');
const km = (a, b) => Math.hypot((a[0] - b[0]) * 84.5, (a[1] - b[1]) * 111.2); // широта Оша
function close(a, b) { // не больше одной опечатки
  if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}
function same(q, w) { // «Масалиев» = «Масалиева», «Ленин» = начало «Ленина»
  if (q === w) return 1; if (/\d/.test(q + w)) return 0;
  if (q.length >= 3 && w.startsWith(q)) return .95;
  const n = Math.min(q.length, w.length); if (n < 4) return 0;
  const k = Math.max(4, n - 1); if (Math.abs(q.length - w.length) <= 3 && q.slice(0, k) === w.slice(0, k)) return .9;
  return n >= 5 && (close(q, w) || close(q.slice(0, n - 1), w.slice(0, n - 1))) ? .75 : 0;
}
module.exports = function load(data, center, city) {
  const groups = [], byKey = new Map(), keyOf = n => words(n).map(w => w.slice(0, 5)).sort().join(' ');
  const join = (names, at, kind) => { // куски одной улицы собираются вместе, одноимённые улицы разных сёл остаются отдельно
    const keys = names.map(keyOf).filter(Boolean); if (!keys.length) return null;
    let g = null;
    for (const k of keys) for (const c of byKey.get(k) || []) if (!g && c.kind === kind && c.pts.some(p => km(p, at) < 1.3)) g = c;
    if (!g) { g = { kind, names: new Map(), pts: [], houses: [] }; groups.push(g); }
    for (const n of names) if (words(n).length) g.names.set(n, words(n));
    for (const k of keys) { const l = byKey.get(k) || []; if (!l.includes(g)) l.push(g); byKey.set(k, l); }
    return g;
  };
  for (const [names, ...at] of data.streets) join(names, at, 'street')?.pts.push(at);
  for (const [names, ...at] of data.areas) join(names, at, 'area')?.pts.push(at);
  for (const [street, no, ...at] of data.houses) {
    const kind = AREA.test(street) ? 'area' : 'street', k = keyOf(street), g = (byKey.get(k) || []).find(c => c.pts.some(p => km(p, at) < 1.5)) || join([street], at, kind); if (!g) continue;
    if (!g.pts.length) g.pts.push(at); g.houses.push([no, ...at]);
  }
  for (const g of groups) { const m = [0, 1].map(i => g.pts.reduce((s, p) => s + p[i], 0) / g.pts.length); g.mid = g.pts.reduce((a, b) => km(b, m) < km(a, m) ? b : a); g.far = km(g.mid, center); }
  const cityWord = low(city);
  return function find(text) {
    let t = ' ' + text.replace(/(^|[\s,])(кв|квартира|подъезд|под|этаж|эт|офис|оф)\.?\s*\d+/gi, ' ').trim().replace(/[\s,.]+$/, ''), house = '';
    const m = /^(.*[a-zа-яёөүң].*?)[\s,.]+(?:д(?:ом)?\.?\s*)?(\d+\s?[а-яa-z]?(?:\/\d+)?)$/i.exec(t); if (m) { t = m[1]; house = num(m[2]); }
    const area = AREA.test(t); let q = words(t); const rest = q.filter(w => w !== cityWord); if (rest.length) q = rest; if (!q.length) return [];
    const total = q.reduce((s, w) => s + w.length, 0), out = [];
    for (const g of groups) {
      let best = 0, name = '';
      for (const [n, ws] of g.names) { let s = 0; for (const w of q) s += Math.max(0, ...ws.map(x => same(w, x))) * w.length; s = s / total - Math.max(0, ws.length - q.length) * .02; if (s > best) { best = s; name = n; } }
      if (best < .45) continue;
      let at = g.mid, exact = false, no = '', bonus = 0;
      if (house && g.houses.length) {
        const eq = g.houses.filter(h => num(h[0]) === house).sort((a, b) => km(a.slice(1), center) - km(b.slice(1), center))[0];
        if (eq) { exact = true; no = eq[0]; at = eq.slice(1); bonus = .5; }
        else { const d = h => Math.abs(parseInt(h[0]) - parseInt(house)), h = g.houses.filter(h => d(h) <= 10).sort((a, b) => d(a) - d(b))[0]; if (h) { no = h[0]; at = h.slice(1); bonus = .15; } }
      }
      const other = [...g.names.keys()].find(n => keyOf(n) !== keyOf(name)) || '';
      out.push({ address: no ? `${name}, ${no}` : name, name: other, house: no, kind: no ? 'house' : g.kind, exact, near: best >= .5 && (g.far < 7 || best > .95), lng: at[0], lat: at[1], score: best + bonus + (area === (g.kind === 'area') ? .1 : 0) - Math.min(.35, g.far * .03) });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 6).map(({ score, ...r }) => r);
  };
};
