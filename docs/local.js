window.SITE = {"config":{"name":"Кут Инвест","phone":"","instagram":"","city":"Ош","center":[72.7985,40.5235],"zoom":12.3,"currency":"$","twogis":"https://2gis.kg","districts":["Центр","Анар","Кулатова","Черёмушки","Юго-Восток","Амир-Тимур","Ак-Тилек","Туран","Манас-Ата","Толойкон","Учар","Озгур"],"clientLinks":false},"demo":[{"type":"flat","address":"ул. Ленина, пример 1","district":"Центр","lat":40.53163,"lng":72.79485,"price":72000,"rooms":3,"area":74,"floor":3,"floors":5,"condition":"Евроремонт","documents":"Красная книга"},{"type":"flat","address":"ул. Курманжан Датка, пример 2","district":"Центр","lat":40.52685,"lng":72.7954,"price":54000,"rooms":2,"area":56,"floor":4,"floors":9,"condition":"Хороший","documents":"Красная книга"},{"type":"flat","address":"мкр. Анар, пример 3","district":"Анар","lat":40.51886,"lng":72.7665,"price":46000,"rooms":2,"area":52,"floor":6,"floors":9,"condition":"ПСО","documents":"ДДУ"},{"type":"flat","address":"мкр. Кулатова, пример 4","district":"Кулатова","lat":40.5177,"lng":72.76053,"price":33500,"rooms":1,"area":38,"floor":1,"floors":5,"condition":"Требует ремонта","documents":"Красная книга"},{"type":"flat","address":"мкр. Юго-Восток, пример 5","district":"Юго-Восток","lat":40.49734,"lng":72.82745,"price":49000,"rooms":2,"area":50,"floor":5,"floors":5,"condition":"Хороший","documents":"Красная книга","status":"deposit"},{"type":"flat","address":"пр. Масалиева, пример 6","district":"Центр","lat":40.54075,"lng":72.80288,"price":88000,"rooms":4,"area":105,"floor":7,"floors":10,"condition":"Евроремонт","documents":"Красная книга"},{"type":"house","address":"Амир-Тимур, пример 7","district":"Амир-Тимур","lat":40.51625,"lng":72.7896,"price":98000,"rooms":5,"area":150,"land":5,"floors":1,"condition":"Хороший","documents":"Красная книга","utilities":"Свет, Вода, Газ"},{"type":"house","address":"Черёмушки, пример 8","district":"Черёмушки","lat":40.52222,"lng":72.78099,"price":165000,"rooms":7,"area":260,"land":7,"floors":2,"condition":"Евроремонт","documents":"Красная книга","utilities":"Свет, Вода, Газ, Канализация"},{"type":"land","address":"Толойкон, пример 9","district":"Толойкон","lat":40.5047,"lng":72.70701,"price":28000,"land":6,"documents":"Красная книга","utilities":"Свет, Вода"},{"type":"land","address":"Озгур, пример 10","district":"Озгур","lat":40.44939,"lng":72.85593,"price":19500,"land":8,"documents":"Красная книга","utilities":"Свет"}]};
window.loadAddress = (() => { const module = {};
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

return module.exports; })();
// Версия сайта без сервера (GitHub Pages). Всё хранится в браузере посетителя (IndexedDB), наружу ничего не уходит.
window.LOCAL = (() => {
  const TYPES = ['flat', 'house', 'land'], ST = { active: 'В продаже', deposit: 'Задаток', sold: 'Продан', off: 'Снят с продажи' };
  const { config, demo } = window.SITE, ME = { id: 1, name: 'Гость', phone: '', role: 'admin', active: 1 };
  const fail = (m, x) => { throw Object.assign(new Error(m), x); };
  const str = (v, n = 200) => String(v ?? '').trim().slice(0, n), need = (v, m) => v == null || v === '' ? fail(m) : v;
  const num = (v, name, a, b, int) => { if (v == null || String(v).trim() === '') return null; const n = Number(String(v).replace(/\s/g, '').replace(',', '.')); if (!Number.isFinite(n) || n < a || n > b || (int && !Number.isInteger(n))) fail(`Проверьте поле «${name}»`); return n; };
  const digits = s => String(s || '').replace(/\D/g, '').slice(-9), norm = s => String(s).toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-яөүң0-9]/g, '');
  const money = n => Number(n).toLocaleString('ru-RU') + ' ' + config.currency;

  /* хранилище */
  let mem = null; const blobs = new Map(), urls = new Map();
  const db = new Promise(ok => { try { const r = indexedDB.open('kut-invest', 1); r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('blob'); }; r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch { ok(null); } });
  const idb = async (store, mode, fn) => { const d = await db; return new Promise((ok, no) => { const t = d.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(new Error('Не хватило места в браузере. Удалите лишние фото или видео')); }); };
  const seed = () => { const now = Date.now(), s = { next: 100, objs: [], hist: [], cols: [], shows: [], views: [] }; demo.forEach((d, i) => s.objs.push({ rooms: null, area: null, land: null, floor: null, floors: null, condition: '', documents: '', utilities: '', note: '', owner_name: 'Пример', owner_phone: '', status: 'active', ...d, description: 'Пример объекта. Данные вымышлены.', id: i + 1, agent_id: 1, demo: 1, created: now - 864e5 + i, updated: now, status_at: now, photos: [], videos: [] })); return s; };
  const read = async () => { if (await db) { const s = await idb('kv', 'readonly', o => o.get('state')); if (s) return s; } if (mem) return mem; const n = seed(); await write(n); return n; };
  const write = async s => { if (await db) await idb('kv', 'readwrite', o => { o.put(s, 'state'); }); else mem = s; };
  const setBlob = async (k, b) => { if (await db) await idb('blob', 'readwrite', o => { o.put(b, k); }); blobs.set(k, b); urls.set(k, URL.createObjectURL(b)); };
  const drop = async ks => { for (const k of ks) { if (urls.has(k)) URL.revokeObjectURL(urls.get(k)); urls.delete(k); blobs.delete(k); } if (ks.length && await db) await idb('blob', 'readwrite', o => { ks.forEach(k => o.delete(k)); }); };
  const keys = o => [...o.photos.map(p => 'p' + p), ...o.videos.flatMap(v => ['v' + v.id, 'c' + v.id])];
  const warm = async s => { if (!await db) return; for (const k of s.objs.flatMap(keys)) if (!urls.has(k)) { const b = await idb('blob', 'readonly', o => o.get(k)); if (b) urls.set(k, URL.createObjectURL(b)); } };
  const NOPIC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="#2a3b36"/><path d="M68 34l28 16-28 16z" fill="#f7e6c0"/></svg>');

  const view = ({ owner_name, owner_phone, ...o }) => ({ ...o, photos: [...o.photos], videos: o.videos.map(v => ({ ...v })), can: true });
  function readObj(b) {
    if (!TYPES.includes(b.type)) fail('Выберите тип объекта'); const flat = b.type === 'flat', land = b.type === 'land';
    const o = { type: b.type, address: need(str(b.address), 'Укажите адрес'), district: str(b.district, 80), lat: need(num(b.lat, 'Точка на карте', -90, 90), 'Поставьте точку на карте'), lng: need(num(b.lng, 'Точка на карте', -180, 180), 'Поставьте точку на карте'), price: need(num(b.price, 'Цена', 1, 1e9, true), 'Укажите цену'),
      rooms: land ? null : num(b.rooms, 'Комнаты', 1, 50, true), area: land ? null : num(b.area, 'Площадь', 1, 1e5), land: flat ? null : num(b.land, 'Участок, соток', .1, 1e5), floor: flat ? num(b.floor, 'Этаж', -2, 200, true) : null, floors: land ? null : num(b.floors, 'Этажей', 1, 200, true),
      condition: land ? '' : str(b.condition, 60), documents: str(b.documents, 60), utilities: flat ? '' : str(b.utilities), description: str(b.description, 4000), note: str(b.note, 2000), owner_name: str(b.owner_name, 100), owner_phone: str(b.owner_phone, 40) };
    if (!land) need(o.area, 'Укажите площадь'); if (!flat) need(o.land, 'Укажите площадь участка в сотках'); if (flat) need(o.rooms, 'Укажите количество комнат');
    if (o.floor && o.floors && o.floor > o.floors) fail('Этаж больше, чем этажей в доме'); return o;
  }
  const dups = (s, o, skip) => s.objs.filter(x => x.id !== skip).flatMap(x => {
    const phone = digits(o.owner_phone).length >= 9 && digits(x.owner_phone) === digits(o.owner_phone), ad = norm(o.address);
    const same = ad.length > 5 && norm(x.address) === ad && x.type === o.type && (o.type !== 'flat' || (x.rooms === o.rooms && (x.floor == null || o.floor == null || x.floor === o.floor)));
    return phone || same ? [{ id: x.id, address: x.address, agent: ME.name, status: x.status, why: phone ? 'тот же телефон собственника' : 'тот же адрес' }] : [];
  }).slice(0, 5);
  const readShow = b => { const start = String(b.start || ''); if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(start) || isNaN(Date.parse(start))) fail('Укажите дату и время'); return { client: need(str(b.client, 80), 'Укажите имя клиента'), client_phone: str(b.client_phone, 40), start, note: str(b.note, 1000) }; };

  let finder; const find = async t => { finder ||= fetch('addresses.json').then(r => r.json()).then(d => window.loadAddress(d, config.center, config.city)); try { return (await finder)(t); } catch { finder = null; fail('Поиск адреса сейчас недоступен. Поставьте точку на карте'); } };
  async function reverse(q) { const r = await fetch(`https://photon.komoot.io/reverse?limit=1&radius=0.2&lat=${+q.get('lat')}&lon=${+q.get('lng')}`); return ((await r.json()).features || []).map(f => { const p = f.properties; return { address: [p.street || (p.type === 'street' ? p.name : ''), p.housenumber].filter(Boolean).join(', ') || p.name || p.district || '' }; }).filter(x => x.address); }

  async function run(method, url, b, raw) {
    const u = new URL(url, 'http://x'), [, , what, id0, sub] = u.pathname.split('/'), id = +id0, is = (m, w, x) => method === m && what === w && sub === x;
    if (what === 'geocode') { const t = str(u.searchParams.get('q'), 150); return t.length < 3 ? [] : find(t); }
    if (what === 'reverse') return reverse(u.searchParams);
    const s = await read(), log = (oid, w) => s.hist.unshift({ object_id: oid, what: w, at: Date.now(), name: ME.name }), obj = i => s.objs.find(o => o.id === i) || fail('Объект не найден');
    if (what === 'state') return { setup: false, user: { ...ME }, config, team: [{ ...ME }] };
    if (method === 'GET' && what === 'objects') {
      if (!id) { await warm(s); return s.objs.map(view).sort((a, b) => b.created - a.created || b.id - a.id); }
      if (sub === 'history') return s.hist.filter(h => h.object_id === id).slice(0, 50);
      if (sub === 'owner') { const o = obj(id); s.views.unshift({ at: Date.now(), name: ME.name, object_id: id }); s.views.length = Math.min(50, s.views.length); await write(s); return { owner_name: o.owner_name, owner_phone: o.owner_phone }; }
      return view(obj(id));
    }
    if (is('POST', 'objects') && !id) { const o = readObj(b), d = b.force ? [] : dups(s, o, 0); if (d.length) fail('Похоже, такой объект уже есть', { duplicates: d }); const t = Date.now(), n = { ...o, id: ++s.next, agent_id: 1, demo: 0, status: 'active', created: t, updated: t, status_at: t, photos: [], videos: [] }; s.objs.push(n); log(n.id, 'Объект добавлен, цена ' + money(o.price)); await write(s); navigator.storage?.persist?.(); return view(n); }
    if (method === 'PUT' && what === 'objects') { const old = obj(id), o = readObj(b), ch = digits(o.owner_phone) !== digits(old.owner_phone) || norm(o.address) !== norm(old.address), d = b.force || !ch ? [] : dups(s, o, id); if (d.length) fail('Похоже, такой объект уже есть', { duplicates: d }); if (o.price !== old.price) log(id, `Цена: ${money(old.price)} → ${money(o.price)}`); Object.assign(old, o, { updated: Date.now() }); await write(s); return view(old); }
    if (is('POST', 'objects', 'status')) { const o = obj(id); if (!ST[b.status]) fail('Неизвестный статус'); if (o.status !== b.status) { log(id, `Статус: ${ST[o.status]} → ${ST[b.status]}`); o.status = b.status; o.status_at = o.updated = Date.now(); await write(s); } return view(o); }
    const gone = async list => { const ids = new Set(list.map(o => o.id)); s.objs = s.objs.filter(o => !ids.has(o.id)); s.hist = s.hist.filter(h => !ids.has(h.object_id)); s.shows = s.shows.filter(x => !ids.has(x.object_id)); s.views = s.views.filter(x => !ids.has(x.object_id)); s.cols.forEach(c => { c.items = c.items.filter(i => !ids.has(i)); }); await write(s); await drop(list.flatMap(keys)); };
    if (method === 'DELETE' && what === 'objects') { await gone([obj(id)]); return {}; }
    if (method === 'DELETE' && what === 'demo') { const l = s.objs.filter(o => o.demo); await gone(l); return { deleted: l.length }; }
    if (is('POST', 'objects', 'photos')) { const o = obj(id); if (o.photos.length >= 30) fail('Не больше 30 фото на объект'); const n = ++s.next; await setBlob('p' + n, raw); o.photos.push(n); await write(s); return { id: n }; }
    if (is('POST', 'objects', 'videos')) { const o = obj(id); if (o.videos.length >= 10) fail('Не больше 10 видео на объект'); const n = ++s.next; await setBlob('v' + n, raw.file); if (raw.poster) await setBlob('c' + n, raw.poster); o.videos.push({ id: n, state: 'ready' }); await write(s); return { id: n, state: 'ready' }; }
    if (method === 'DELETE' && what === 'photos') { s.objs.forEach(o => { o.photos = o.photos.filter(p => p !== id); }); await write(s); await drop(['p' + id]); return {}; }
    if (method === 'DELETE' && what === 'videos') { s.objs.forEach(o => { o.videos = o.videos.filter(v => v.id !== id); }); await write(s); await drop(['v' + id, 'c' + id]); return {}; }
    if (what === 'collections') {
      if (method === 'GET') return [...s.cols].reverse().map(c => ({ ...c, agent: ME.name }));
      if (method === 'DELETE') { s.cols = s.cols.filter(c => c.id !== id); await write(s); return {}; }
      const items = [...new Set((b.items || []).map(Number))]; if (!items.length || items.length > 50) fail('Выберите от 1 до 50 объектов'); items.forEach(obj); const c = { id: ++s.next, client: need(str(b.client, 80), 'Напишите, для кого подборка'), items, agent_id: 1, created: Date.now(), expires: Date.now() + 30 * 864e5 }; c.token = 'c' + c.id; s.cols.push(c); await write(s); return { token: c.token };
    }
    if (what === 'showings') {
      if (method === 'GET') return s.shows.flatMap(x => { const o = s.objs.find(o => o.id === x.object_id); return o ? [{ ...x, agent: ME.name, address: o.address, type: o.type, can: true }] : []; }).sort((a, b) => a.start < b.start ? -1 : 1);
      if (method === 'POST') { const o = obj(+b.object_id), n = readShow(b); if (o.status === 'sold' || o.status === 'off') fail('Объект не в продаже'); if (s.shows.some(x => x.object_id === o.id && x.start === n.start && x.status === 'planned')) fail('На это время уже записан показ'); n.id = ++s.next; s.shows.push({ ...n, object_id: o.id, agent_id: 1, status: 'planned' }); await write(s); return { id: n.id }; }
      const x = s.shows.find(x => x.id === id) || fail('Показ не найден'), m = { ...x, ...b }; if (!['planned', 'done', 'cancelled'].includes(m.status)) fail('Неизвестный статус'); Object.assign(x, readShow(m), { status: m.status }); await write(s); return {};
    }
    if (what === 'stats') { const from = Date.now() - (Number(u.searchParams.get('days')) || 30) * 864e5, own = s.objs.filter(o => !o.demo), sold = own.filter(o => o.status === 'sold' && o.status_at >= from); return { agents: [{ id: 1, name: ME.name, active: 1, added: own.filter(o => o.created >= from).length, shown: s.shows.filter(x => x.status === 'done' && Date.parse(x.start) >= from).length, sent: s.cols.filter(c => c.created >= from).length, sold: sold.length, sum: sold.reduce((n, o) => n + o.price, 0), now: own.filter(o => o.status === 'active').length }], views: s.views.map(v => ({ ...v, address: s.objs.find(o => o.id === v.object_id)?.address || '' })) }; }
    fail('В этой версии сайта так нельзя');
  }
  let queue = Promise.resolve();
  const api = (...a) => { const p = queue.then(() => run(...a)); queue = p.catch(() => { }); return p; };
  const poster = file => new Promise(ok => {
    const v = document.createElement('video'), src = URL.createObjectURL(file), done = b => { clearTimeout(t); v.removeAttribute('src'); URL.revokeObjectURL(src); ok(b); }, t = setTimeout(() => done(null), 6000);
    v.muted = v.playsInline = true; v.preload = 'auto'; v.onerror = () => done(null); v.onloadeddata = () => { v.currentTime = Math.min(.1, v.duration || 0); };
    v.onseeked = () => { try { const c = document.createElement('canvas'), k = Math.min(1, 640 / v.videoWidth); c.width = v.videoWidth * k; c.height = v.videoHeight * k; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(done, 'image/jpeg', .8); } catch { done(null); } }; v.src = src;
  });
  return {
    api, async video(id, file) { if (file.size > 100 * 1048576) fail(`«${file.name}» больше 100 МБ`); return api('POST', `/api/objects/${id}/videos`, null, { file, poster: await poster(file) }); },
    photo: id => urls.get('p' + id) || NOPIC, clip: id => urls.get('v' + id) || '', poster: id => urls.get('c' + id) || NOPIC
  };
})();
