'use strict';
// Версия сайта без сервера (GitHub Pages). Пока администратор не создан, это пробная версия: всё хранится в браузере посетителя.
// После настройки общие данные лежат на GitHub, см. cloud.js.
window.LOCAL = (() => {
  const TYPES = ['flat', 'house', 'land'], ST = { active: 'В продаже', deposit: 'Задаток', sold: 'Продан', off: 'Снят с продажи' };
  const { config, demo } = window.SITE, C = window.CLOUD, GUEST = { id: 1, name: 'Гость', phone: '', role: 'admin', active: 1 }; let ME = GUEST, cloud = false;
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
  const read = async fresh => { if (cloud) return C.read(fresh); if (await db) { const s = await idb('kv', 'readonly', o => o.get('state')); if (s) return s; } if (mem) return mem; const n = seed(); await write(n); return n; };
  const write = async s => { if (cloud) return C.write(s); if (await db) await idb('kv', 'readwrite', o => { o.put(s, 'state'); }); else mem = s; };
  const parts = new Map(); // сколько частей у большого видео
  const setBlob = async (k, b, progress) => { if (cloud) parts.set(k, await C.setBlob(k, b, progress)); if (await db) try { await idb('blob', 'readwrite', o => { o.put(b, k); }); } catch (e) { if (!cloud) throw e; } blobs.set(k, b); urls.set(k, URL.createObjectURL(b)); };
  const drop = async ks => { if (cloud) (async () => { for (const k of ks) { const n = parts.get(k) || 1; for (let i = 0; i < n; i++) await C.delBlob(n > 1 ? k + '.' + i : k); } })().catch(() => { }); for (const k of ks) { if (urls.has(k)) URL.revokeObjectURL(urls.get(k)); urls.delete(k); blobs.delete(k); } if (ks.length && await db) await idb('blob', 'readwrite', o => { ks.forEach(k => o.delete(k)); }); };
  const keys = o => [...o.photos.map(p => 'p' + p), ...o.videos.flatMap(v => ['v' + v.id, 'c' + v.id])];
  const warm = async s => { if (!await db) return; for (const k of s.objs.flatMap(keys)) if (!urls.has(k)) { const b = await idb('blob', 'readonly', o => o.get(k)); if (b) urls.set(k, URL.createObjectURL(b)); } };
  // Фото из общего репозитория загружаются, когда попадают на экран, и остаются на устройстве
  const MIME = { p: 'image/jpeg', c: 'image/jpeg', v: 'video/mp4' }, busy = new Map();
  const fetchBlob = k => { if (urls.has(k)) return Promise.resolve(urls.get(k)); if (!busy.has(k)) busy.set(k, (async () => { let b = await db && await idb('blob', 'readonly', o => o.get(k)).catch(() => null); if (!b) { b = await C.getBlob(k, parts.get(k)); if (!b) return null; b = new Blob([b], { type: MIME[k[0]] }); if (await db) await idb('blob', 'readwrite', o => { o.put(b, k); }).catch(() => { }); } const u = URL.createObjectURL(b); urls.set(k, u); return u; })().finally(() => busy.delete(k))); return busy.get(k); };
  const keyIn = s => (/#k=([pcv]\d+)$/.exec(s || '') || [])[1];
  const seen = 'IntersectionObserver' in window && new IntersectionObserver(l => l.forEach(e => { if (!e.isIntersecting) return; seen.unobserve(e.target); const t = e.target, a = t.tagName === 'VIDEO' ? 'poster' : 'src', k = keyIn(t[a]); if (k) fetchBlob(k).then(u => { if (u) t[a] = u; }).catch(() => { }); }), { rootMargin: '200px' });
  if (seen) new MutationObserver(() => document.querySelectorAll('img[src*="#k="]:not([data-w]),video[poster*="#k="]:not([data-w])').forEach(e => { e.dataset.w = 1; seen.observe(e); })).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('play', e => { const v = e.target, k = v.tagName === 'VIDEO' && keyIn(v.src); if (!k) return; v.pause(); if (v.dataset.l) return; v.dataset.l = 1; const say = t => window.dispatchEvent(new CustomEvent('kut-toast', { detail: t })); say('Загружаю видео…'); fetchBlob(k).then(u => { if (!u) return say('Видео не найдено'); v.src = u; v.play().catch(() => say('Видео готово, нажмите ещё раз')); }).catch(e => say(e.message)).finally(() => delete v.dataset.l); }, true);
  const NOPIC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="#2a3b36"/><path d="M68 34l28 16-28 16z" fill="#f7e6c0"/></svg>');

  const boss = () => ME.role === 'admin', mine = o => boss() || o.agent_id === ME.id, team = s => cloud ? s.team : [GUEST], who = (s, id) => team(s).find(u => u.id === id) || { name: 'Сотрудник' };
  const view = ({ owner_name, owner_phone, own, ...o }) => (o.videos.forEach(v => v.parts && parts.set('v' + v.id, v.parts)), { ...o, photos: [...o.photos], videos: o.videos.map(v => ({ ...v })), can: mine(o) });
  // контакт собственника уходит на GitHub только зашифрованным: для агента объекта и администратора
  const pack = async (s, o, agent) => { if (!cloud) return o; const { owner_name, owner_phone, ...r } = o, to = team(s).filter(u => u.role === 'admin' || u.id === agent); return { ...r, own: await C.seal({ owner_name, owner_phone }, to) }; };
  const worker = (s, id) => team(s).find(u => u.id === +id && u.active) || fail('Сотрудник не найден или отключён');
  const newId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);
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
    return phone || same ? [{ id: x.id, address: x.address, agent: who(s, x.agent_id).name, status: x.status, why: phone ? 'тот же телефон собственника' : 'тот же адрес' }] : [];
  }).slice(0, 5);
  const readShow = b => { const start = String(b.start || ''); if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(start) || isNaN(Date.parse(start))) fail('Укажите дату и время'); return { client: need(str(b.client, 80), 'Укажите имя клиента'), client_phone: str(b.client_phone, 40), start, note: str(b.note, 1000) }; };

  let finder; const find = async t => { finder ||= fetch('addresses.json').then(r => r.json()).then(d => window.loadAddress(d, config.center, config.city)); try { return (await finder)(t); } catch { finder = null; fail('Поиск адреса сейчас недоступен. Поставьте точку на карте'); } };
  async function reverse(q) { const r = await fetch(`https://photon.komoot.io/reverse?limit=1&radius=0.2&lat=${+q.get('lat')}&lon=${+q.get('lng')}`); return ((await r.json()).features || []).map(f => { const p = f.properties; return { address: [p.street || (p.type === 'street' ? p.name : ''), p.housenumber].filter(Boolean).join(', ') || p.name || p.district || '' }; }).filter(x => x.address); }

  async function boot() {
    if (!C) return; if (C.session()) { cloud = true; await C.alive(); } else cloud = !!await C.loadGates();
  }
  const out = async () => { C.drop(); for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); if (await db) await idb('blob', 'readwrite', o => { o.clear(); }); };
  const readUser = async (s, b, old) => { const u = { name: need(str(b.name, 80), 'Укажите имя'), login: need(str(b.login, 60).toLowerCase(), 'Укажите логин'), phone: str(b.phone, 40) }; if (s && s.team.some(x => x.login === u.login && (!old || x.id !== old.id))) fail('Такой логин уже есть'); return u; };
  async function run(method, url, b, raw, fresh) {
    const u = new URL(url, 'http://x'), [, , what, id0, sub] = u.pathname.split('/'), id = +id0, is = (m, w, x) => method === m && what === w && sub === x;
    if (what === 'geocode') { const t = str(u.searchParams.get('q'), 150); return t.length < 3 ? [] : find(t); }
    if (what === 'reverse') return reverse(u.searchParams);
    if (what === 'state') await boot();
    if (what === 'login') { await C.login(str(b.login, 60).toLowerCase(), String(b.password || '')); return {}; }
    if (what === 'logout') { await out(); return {}; }
    if (what === 'setup') { await C.setup({ ...await readUser(null, b), password: String(b.password || ''), adminKey: str(b.adminKey, 300), staffKey: str(b.staffKey, 300) }); return {}; }
    if (cloud && !(await C.alive())) { if (what === 'state') return { setup: false, trial: false, user: null, config, team: [] }; await out(); fail('Вход закрыт. Войдите снова', { gone: true }); }
    const s = await read(fresh);
    if (cloud) { ME = s.team.find(u => u.id === C.session().id && u.active) || (await out(), fail('Вход закрыт. Войдите снова', { gone: true })); if (what === 'state' && boss()) await C.publish(s.team); }
    if ((what === 'users' || what === 'stats' || what === 'demo' || what === 'keys') && !boss()) fail('Это может только администратор');
    const log = (oid, w) => (s.hist.unshift({ object_id: oid, what: w, at: Date.now(), name: ME.name }), s.hist.length = Math.min(3000, s.hist.length)), obj = i => s.objs.find(o => o.id === i) || fail('Объект не найден'), own = i => { const o = obj(i); return mine(o) ? o : fail('Это объект другого агента'); };
    if (what === 'state') return { setup: false, trial: !cloud, user: { id: ME.id, name: ME.name, phone: ME.phone, role: ME.role }, config, team: team(s).map(u => ({ id: u.id, name: u.name, phone: u.phone, active: u.active })).sort((a, b) => a.name.localeCompare(b.name, 'ru')) };
    if (method === 'GET' && what === 'objects') {
      if (!id) { if (!cloud) await warm(s); return s.objs.map(view).sort((a, b) => b.created - a.created || b.id - a.id); }
      if (sub === 'history') return s.hist.filter(h => h.object_id === id).slice(0, 50);
      if (sub === 'owner') { const o = obj(id); if (!mine(o)) fail('Контакт собственника видит только агент объекта'); const w = cloud ? await C.open(o.own) : { owner_name: o.owner_name, owner_phone: o.owner_phone }; s.views.unshift({ at: Date.now(), name: ME.name, object_id: id }); s.views.length = Math.min(50, s.views.length); await write(s); return w; }
      return view(obj(id));
    }
    if (is('POST', 'objects') && !id) { const o = readObj(b), d = b.force ? [] : dups(s, o, 0); if (d.length) fail('Похоже, такой объект уже есть', { duplicates: d }); const t = Date.now(), agent = boss() && cloud && b.agent_id ? worker(s, b.agent_id).id : ME.id, n = { ...await pack(s, o, agent), id: ++s.next, agent_id: agent, demo: 0, status: 'active', created: t, updated: t, status_at: t, photos: [], videos: [] }; s.objs.push(n); log(n.id, 'Объект добавлен, цена ' + money(o.price)); await write(s); navigator.storage?.persist?.(); return view(n); }
    if (method === 'PUT' && what === 'objects') { const old = own(id), o = readObj(b), ch = (!cloud && digits(o.owner_phone) !== digits(old.owner_phone)) || norm(o.address) !== norm(old.address), d = b.force || !ch ? [] : dups(s, o, id); if (d.length) fail('Похоже, такой объект уже есть', { duplicates: d }); if (o.price !== old.price) log(id, `Цена: ${money(old.price)} → ${money(o.price)}`); const agent = boss() && cloud && b.agent_id && +b.agent_id !== old.agent_id ? worker(s, b.agent_id) : null; if (agent) log(id, 'Объект передан: ' + agent.name); Object.assign(old, await pack(s, o, agent ? agent.id : old.agent_id), { agent_id: agent ? agent.id : old.agent_id, updated: Date.now() }); await write(s); return view(old); }
    if (is('POST', 'objects', 'status')) { const o = own(id); if (!ST[b.status]) fail('Неизвестный статус'); if (o.status !== b.status) { log(id, `Статус: ${ST[o.status]} → ${ST[b.status]}`); o.status = b.status; o.status_at = o.updated = Date.now(); await write(s); } return view(o); }
    if (method === 'DELETE' && what === 'objects' && !boss()) fail('Удалять объекты может только администратор');
    const gone = async list => { const ids = new Set(list.map(o => o.id)); s.objs = s.objs.filter(o => !ids.has(o.id)); s.hist = s.hist.filter(h => !ids.has(h.object_id)); s.shows = s.shows.filter(x => !ids.has(x.object_id)); s.views = s.views.filter(x => !ids.has(x.object_id)); s.cols.forEach(c => { c.items = c.items.filter(i => !ids.has(i)); }); await write(s); await drop(list.flatMap(keys)); };
    if (method === 'DELETE' && what === 'objects') { await gone([obj(id)]); return {}; }
    if (method === 'DELETE' && what === 'demo') { const l = s.objs.filter(o => o.demo); await gone(l); return { deleted: l.length }; }
    if (is('POST', 'objects', 'photos')) { const o = own(id); if (o.photos.length >= 30) fail('Не больше 30 фото на объект'); const n = raw.kutId ||= newId(); if (!urls.has('p' + n)) await setBlob('p' + n, raw); o.photos.push(n); await write(s); return { id: n }; }
    if (is('POST', 'objects', 'videos')) { const o = own(id); if (o.videos.length >= 10) fail('Не больше 10 видео на объект'); const n = raw.kutId ||= newId(); if (!urls.has('v' + n)) await setBlob('v' + n, raw.file); if (raw.poster && !urls.has('c' + n)) await setBlob('c' + n, raw.poster); const p = parts.get('v' + n), x = { id: n, state: 'ready', ...(p > 1 ? { parts: p } : {}) }; o.videos.push(x); await write(s); return { ...x }; }
    if (method === 'DELETE' && what === 'photos') { own((s.objs.find(o => o.photos.includes(id)) || fail('Фото не найдено')).id); s.objs.forEach(o => { o.photos = o.photos.filter(p => p !== id); }); await write(s); await drop(['p' + id]); return {}; }
    if (method === 'DELETE' && what === 'videos') { own((s.objs.find(o => o.videos.some(v => v.id === id)) || fail('Видео не найдено')).id); s.objs.forEach(o => { o.videos = o.videos.filter(v => v.id !== id); }); await write(s); await drop(['v' + id, 'c' + id]); return {}; }
    if (what === 'collections') {
      if (method === 'GET') return s.cols.filter(mine).reverse().map(c => ({ ...c, agent: who(s, c.agent_id).name }));
      if (method === 'DELETE') { s.cols = s.cols.filter(c => c.id !== id || !mine(c)); await write(s); return {}; }
      const items = [...new Set((b.items || []).map(Number))]; if (!items.length || items.length > 50) fail('Выберите от 1 до 50 объектов'); items.forEach(obj); const c = { id: ++s.next, client: need(str(b.client, 80), 'Напишите, для кого подборка'), items, agent_id: ME.id, created: Date.now(), expires: Date.now() + 30 * 864e5 }; c.token = 'c' + c.id; s.cols.push(c); await write(s); return { token: c.token };
    }
    if (what === 'showings') {
      if (method === 'GET') return s.shows.flatMap(x => { const o = s.objs.find(o => o.id === x.object_id); const can = mine(x); return o && (can || o.agent_id === ME.id) ? [{ ...x, ...(can ? {} : { client: '', client_phone: '', note: '' }), agent: who(s, x.agent_id).name, address: o.address, type: o.type, can }] : []; }).sort((a, b) => a.start < b.start ? -1 : 1);
      if (method === 'POST') { const o = obj(+b.object_id), n = readShow(b); if (o.status === 'sold' || o.status === 'off') fail('Объект не в продаже'); if (s.shows.some(x => x.object_id === o.id && x.start === n.start && x.status === 'planned')) fail('На это время уже записан показ'); n.id = ++s.next; s.shows.push({ ...n, object_id: o.id, agent_id: ME.id, status: 'planned' }); await write(s); return { id: n.id }; }
      const x = s.shows.find(x => x.id === id) || fail('Показ не найден'); if (!mine(x)) fail('Это показ другого агента'); const m = { ...x, ...b }; if (!['planned', 'done', 'cancelled'].includes(m.status)) fail('Неизвестный статус'); Object.assign(x, readShow(m), { status: m.status }); await write(s); return {};
    }
    if (what === 'users' && cloud) {
      if (method === 'GET') return Promise.all(s.team.map(async u => ({ id: u.id, name: u.name, login: u.login, phone: u.phone, role: u.role, active: u.active, objects: s.objs.filter(o => o.agent_id === u.id).length, password: u.safe ? (await C.open(u.safe)).pass : '' })));
      const old = id ? s.team.find(u => u.id === id) || fail('Сотрудник не найден') : null, u = await readUser(s, b, old), relog = old && old.login !== u.login;
      if (!old) { const n = { id: Math.max(...s.team.map(x => x.id)) + 1, ...u, role: 'agent', active: 1 }; await C.addUser(s, n, b.password); s.team.push(n); }
      else {
        const active = b.active === false ? 0 : 1; if (old.role === 'admin' && !active) fail('Нельзя отключить себя'); Object.assign(old, u, { active });
        if (b.password) await C.setPass(s, old, b.password); else if (relog) old.gate.h = await C.hash(u.login);
        if (b.transfer) { const to = worker(s, b.transfer); if (to.id === old.id) fail('Выберите другого сотрудника'); for (const o of s.objs) if (o.agent_id === old.id) { o.own = await C.seal(await C.open(o.own), s.team.filter(x => x.role === 'admin' || x.id === to.id)); o.agent_id = to.id; log(o.id, 'Объект передан: ' + to.name); } }
      }
      await write(s); await C.publish(s.team); if (old && old.id === ME.id) C.keepMe(old); return {};
    }
    if (what === 'stats') { const from = Date.now() - (Number(u.searchParams.get('days')) || 30) * 864e5, row = u => { const my = s.objs.filter(o => !o.demo && o.agent_id === u.id), sold = my.filter(o => o.status === 'sold' && o.status_at >= from); return { id: u.id, name: u.name, active: u.active, added: my.filter(o => o.created >= from).length, shown: s.shows.filter(x => x.agent_id === u.id && x.status === 'done' && Date.parse(x.start) >= from).length, sent: s.cols.filter(c => c.agent_id === u.id && c.created >= from).length, sold: sold.length, sum: sold.reduce((n, o) => n + o.price, 0), now: my.filter(o => o.status === 'active').length }; }; return { agents: team(s).map(row).sort((a, b) => b.sold - a.sold || b.shown - a.shown || b.added - a.added), views: s.views.map(v => ({ ...v, address: s.objs.find(o => o.id === v.object_id)?.address || '' })) }; }
    fail('В этой версии сайта так нельзя');
  }
  let queue = Promise.resolve();
  // если двое сохранили одновременно, берём свежие данные и повторяем
  const tries = async (m, u, b, raw) => { for (let i = 0; ; i++) try { return u === '/api/keys' ? (await C.setKeys(b), {}) : await run(m, u, b, raw, i > 0 || (cloud && m !== 'GET')); } catch (e) { if (!e.conflict || i > 6) throw e; await new Promise(r => setTimeout(r, 200 + Math.random() * 500 * (i + 1))); } };
  // файлы идут вне очереди, чтобы сайт не ждал конца загрузки
  const send = async (url, raw) => { const n = raw.kutId ||= newId(); if (/\/photos$/.test(url)) { if (!urls.has('p' + n)) await setBlob('p' + n, raw); return; } if (!urls.has('v' + n)) await setBlob('v' + n, raw.file, raw.progress); if (raw.poster && !urls.has('c' + n)) await setBlob('c' + n, raw.poster); };
  const api = async (...a) => { if (cloud && a[3]) await send(a[1], a[3]); const p = queue.then(() => tries(...a)); queue = p.catch(() => { }); return p; };
  const poster = file => new Promise(ok => {
    const v = document.createElement('video'), src = URL.createObjectURL(file), done = b => { clearTimeout(t); v.removeAttribute('src'); URL.revokeObjectURL(src); ok(b); }, t = setTimeout(() => done(null), 6000);
    v.muted = v.playsInline = true; v.preload = 'auto'; v.onerror = () => done(null); v.onloadeddata = () => { v.currentTime = Math.min(.1, v.duration || 0); };
    v.onseeked = () => { try { const c = document.createElement('canvas'), k = Math.min(1, 640 / v.videoWidth); c.width = v.videoWidth * k; c.height = v.videoHeight * k; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(done, 'image/jpeg', .8); } catch { done(null); } }; v.src = src;
  });
  return {
    api, async video(id, file, progress) { const max = 100; if (file.size > max * 1048576) fail(`«${file.name}» больше ${max} МБ`); return api('POST', `/api/objects/${id}/videos`, null, { file, progress, poster: await poster(file) }); },
    photo: id => urls.get('p' + id) || NOPIC + (cloud ? '#k=p' + id : ''), clip: id => urls.get('v' + id) || (cloud ? '#k=v' + id : ''), poster: id => urls.get('c' + id) || NOPIC + (cloud ? '#k=c' + id : '')
  };
})();
