'use strict';
const LOCAL = window.LOCAL; // версия без сервера, см. web/local.js
const photoUrl = id => LOCAL ? LOCAL.photo(id) : '/photo/' + id, clipUrl = id => LOCAL ? LOCAL.clip(id) : '/video/' + id, posterUrl = id => LOCAL ? LOCAL.poster(id) : `/video/${id}/poster`;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TYPES = { flat: 'Квартира', house: 'Дом', land: 'Участок' }, STATUS = { active: 'В продаже', deposit: 'Задаток', sold: 'Продан', off: 'Снят с продажи' };
const SHOW = { planned: 'Запланирован', done: 'Состоялся', cancelled: 'Отменён' };
const CONDITIONS = ['ПСО', 'Требует ремонта', 'Хороший', 'Евроремонт'], DOCS = ['Красная книга', 'Техпаспорт', 'ДДУ', 'В процессе оформления'], UTIL = ['Свет', 'Вода', 'Газ', 'Канализация', 'Отопление'];
const EMPTY = { q: '', type: '', status: 'sale', pmin: '', pmax: '', rooms: [], amin: '', amax: '', lmin: '', lmax: '', floors: [], notfirst: false, notlast: false, district: '', condition: '', documents: '', agent: '', screen: false, sort: 'new' };
let S = { objs: [], f: { ...EMPTY }, pop: null, aslist: false, at: null, sel: new Set(), only: null, day: ymd(new Date()), month: null }, dirty = false;

const money = n => Number(n).toLocaleString('ru-RU') + ' ' + S.config.currency;
const date = t => new Date(t).toLocaleDateString('ru-RU'), dt = t => new Date(t).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
function ymd(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const opts = (list, cur, first) => (first != null ? `<option value="">${first}</option>` : '') + list.map(x => { const [v, t] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(t)}</option>`; }).join('');
const badge = (s, names = STATUS) => `<span class="st ${s}">${names[s]}</span>`;
const mini = o => o.type === 'land' ? `${o.land} сот.` : [o.rooms && o.rooms + 'к', o.area && o.area + ' м²'].filter(Boolean).join(', ');
const isAdmin = () => S.user.role === 'admin', agentOf = id => S.team.find(u => u.id === id) || { name: '', phone: '' };
const wa = p => { let d = String(p || '').replace(/\D/g, ''); if (/^0\d{9}$/.test(d)) d = '996' + d.slice(1); return d.length > 9 ? 'https://wa.me/' + d : ''; };
const tel = p => 'tel:' + String(p).replace(/[^\d+]/g, '');
let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3500); }
function uploadVideo(id, file, onProgress) {
  if (LOCAL) return LOCAL.video(id, file, onProgress);
  return new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('POST', `/api/objects/${id}/videos`); x.setRequestHeader('X-App', '1'); x.setRequestHeader('Content-Type', 'application/octet-stream'); x.upload.onprogress = e => e.lengthComputable && onProgress(Math.round(e.loaded / e.total * 100)); x.onerror = () => no(new Error('Связь прервалась, видео не загружено')); x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { } x.status === 200 ? ok(j) : no(new Error(j.error || 'Видео не загружено')); }; x.send(file); });
}
const isVideo = f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|3gp)$/i.test(f.name);
const up = {}; // id объекта → что сейчас загружается
async function addMedia(id, files) {
  if (up[id]) return toast('Дождитесь конца текущей загрузки');
  const errs = [], say = t => { up[id] = t; const e = $(`[data-up="${id}"]`); if (e) e.textContent = t; }, o = () => S.objs.find(x => x.id === id);
  let i = 0;
  for (const f of files) {
    const n = files.length > 1 ? ` ${++i} из ${files.length}` : '';
    try {
      if (isVideo(f)) { if (f.size > 500 * 1024 * 1024) throw new Error(`«${f.name}» больше 500 МБ`); say(`Загрузка${n}: 0%`); const v = await uploadVideo(id, f, p => say(`Загрузка${n}: ${p}%`)); o()?.videos.push(v); }
      else { say(`Загрузка${n}`); const p = await api('POST', `/api/objects/${id}/photos`, null, await shrink(f)); o()?.photos.push(p.id); }
    } catch (x) { errs.push(x.message); }
    if (o()) drawMedia(o());
  }
  delete up[id]; if (o()) drawMedia(o()); toast(errs.length ? 'Не загружено: ' + errs.join('; ') : 'Загружено');
}
let poll;
function drawMedia(o) {
  const box = $(`[data-media="${o.id}"]`); if (!box) return;
  const ready = o.videos.filter(v => v.state === 'ready'), wait = o.videos.filter(v => v.state === 'processing').length, bad = o.videos.filter(v => v.state === 'failed').length;
  const key = JSON.stringify([o.photos, ready]), g = $('.gallery', box); // не трогаем галерею, если в ней играет видео и состав не изменился
  if (!g || g.dataset.key !== key) {
    g?.remove();
    if (o.photos.length || ready.length) { box.insertAdjacentHTML('afterbegin', `<div class="gallery">${o.photos.map(p => `<img src="${photoUrl(p)}" alt="Фото объекта" data-big="${p}">`).join('')}${ready.map(v => `<video controls playsinline preload="none" poster="${posterUrl(v.id)}" src="${clipUrl(v.id)}"></video>`).join('')}</div>`); $('.gallery', box).dataset.key = key; }
    $$('[data-big]', box).forEach(i => i.onclick = () => modal(`<img src="${photoUrl(i.dataset.big)}" alt="Фото объекта"><button class="btn" data-close>Закрыть</button>`, 'photo'));
  }
  $('.mstate', box).innerHTML = `<span data-up="${o.id}">${esc(up[o.id] || '')}</span>${wait ? `<span>Видео обрабатывается: ${wait}. Страницу можно закрыть.</span>` : ''}${bad ? `<span class="err">Не удалось обработать видео: ${bad}. Удалите его в «Изменить» и загрузите снова.</span>` : ''}`;
  const inp = $('input[type=file]', box); if (inp) inp.disabled = !!up[o.id];
  clearTimeout(poll); if (wait) poll = setTimeout(async () => { try { const n = await api('GET', '/api/objects/' + o.id); put(n); drawMedia(n); } catch { } }, 3000);
}
async function api(method, url, body, raw) {
  if (LOCAL) try { return await LOCAL.api(method, url, body, raw); } catch (e) { if (e.gone) setTimeout(() => location.reload(), 1200); throw e; }
  let r; try { r = await fetch(url, { method, headers: { 'X-App': '1', ...(raw ? { 'Content-Type': 'image/jpeg' } : body ? { 'Content-Type': 'application/json' } : {}) }, body: raw || (body ? JSON.stringify(body) : undefined) }); } catch { throw new Error('Нет связи с сервером'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && url !== '/api/login') setTimeout(() => location.reload(), 1200); throw Object.assign(new Error(j.error || 'Ошибка'), j); }
  return j;
}
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };
function submit(form, fn) { form.onsubmit = async e => { e.preventDefault(); const b = $('[type=submit]', form), er = $('.err', form); if (er) er.textContent = ''; b.disabled = true; try { await fn(Object.fromEntries(new FormData(form))); } catch (x) { er ? er.textContent = x.message : toast(x.message); er && er.scrollIntoView({ block: 'nearest' }); } finally { b.disabled = false; } }; }
function modal(html, cls = '') { const d = $('#dlg'); d.className = cls; d.innerHTML = html; if (!d.open) d.showModal(); $$('[data-close]', d).forEach(b => b.onclick = () => d.close()); return d; }
function ask(text, yes) { return new Promise(ok => { const d = modal(`<div class="stack"><h2>${esc(text)}</h2><div class="row"><button class="btn primary" id="yes">${esc(yes)}</button><button class="btn" data-close>Отмена</button></div></div>`); let r = false; $('#yes').onclick = () => { r = true; d.close(); }; d.addEventListener('close', () => ok(r), { once: true }); }); }
async function copy(t, done = 'Ссылка скопирована') { try { await navigator.clipboard.writeText(t); toast(done); } catch { modal(`<div class="stack"><h2>Скопируйте вручную</h2><textarea rows="8" readonly>${esc(t)}</textarea><button class="btn" data-close>Закрыть</button></div>`); $('#dlg textarea').select(); } }

function gate() {
  const g = $('#gate'); g.hidden = false; const hello = `<div class="hello"><img class="glogo" src="/brand/logo.svg" alt="${esc(S.config.name)}"><img class="gmark" src="/brand/mark.svg" alt=""></div>`;
  if (S.setup) {
    g.innerHTML = hello + `<form class="stack"><h1>Создайте администратора</h1><p class="muted">Это ваш вход. Сотрудников добавите потом в разделе «Команда».</p><label>Ваше имя<input name="name" required autocomplete="name"></label><label>Телефон<input name="phone" type="tel" autocomplete="tel"></label><label>Логин<input name="login" required autocomplete="username"></label><label>Пароль, от 8 символов<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>${['localhost', '127.0.0.1'].includes(location.hostname) ? '' : '<label>Код из окна сервера<input name="code"></label>'}<label class="check"><input type="checkbox" name="demo" checked>Добавить 10 примеров объектов</label><p class="err" role="alert"></p><button class="btn primary" type="submit">Создать и войти</button></form>`;
    submit($('form', g), async b => { await api('POST', '/api/setup', { ...b, demo: !!b.demo }); location.reload(); });
  } else {
    g.innerHTML = hello + `<form class="stack"><h1>Вход для сотрудников</h1><label>Логин<input name="login" required autocomplete="username"></label><label>Пароль<input name="password" type="password" required autocomplete="current-password"></label><p class="err" role="alert"></p><button class="btn primary" type="submit">Войти</button></form>`;
    submit($('form', g), async b => { await api('POST', '/api/login', b); location.reload(); });
  }
}

/* ---------- Список и фильтры ---------- */
const facts = o => [o.rooms && o.rooms + '-комн.', o.area && o.area + ' м²', o.land && o.land + ' сот.', o.floor ? `${o.floor}${o.floors ? '/' + o.floors : ''} этаж` : o.floors && o.floors + ' эт.'].filter(Boolean);
function match(o) {
  const f = S.f, lo = (v, x) => v === '' || (x != null && x >= +v), hi = (v, x) => v === '' || (x != null && x <= +v);
  if (S.only) return S.only.includes(o.id);
  if (f.type && o.type !== f.type) return false;
  if (f.status === 'sale' ? !['active', 'deposit'].includes(o.status) : f.status && o.status !== f.status) return false;
  if (!lo(f.pmin, o.price) || !hi(f.pmax, o.price) || !lo(f.amin, o.area) || !hi(f.amax, o.area) || !lo(f.lmin, o.land) || !hi(f.lmax, o.land)) return false;
  if (f.floors.length && !f.floors.some(n => n === 10 ? o.floor >= 10 : o.floor === n)) return false;
  if (f.rooms.length && !f.rooms.some(r => r === 4 ? o.rooms >= 4 : o.rooms === r)) return false;
  if (f.notfirst && o.floor === 1 || f.notlast && o.floor && o.floor === o.floors) return false;
  for (const k of ['district', 'condition', 'documents']) if (f[k] && o[k] !== f[k]) return false;
  if (f.agent && o.agent_id !== +f.agent) return false;
  if (f.q) { const t = `${o.id} ${o.address} ${o.district} ${o.description} ${o.note}`.toLowerCase(); if (!f.q.toLowerCase().split(/\s+/).every(w => t.includes(w.replace('№', '')))) return false; }
  return true;
}
const SORT = { new: (a, b) => b.created - a.created || b.id - a.id, cheap: (a, b) => a.price - b.price, rich: (a, b) => b.price - a.price, area: (a, b) => (b.area || b.land || 0) - (a.area || a.land || 0) };
function filtered() { return S.objs.filter(match).sort(SORT[S.f.sort]); }
const extra = () => ['amin', 'amax', 'lmin', 'lmax', 'district', 'condition', 'documents', 'agent', 'screen'].filter(k => S.f[k]).length + (S.f.status !== 'sale' ? 1 : 0);
const uniq = k => [...new Set(S.objs.map(o => o[k]).filter(Boolean))].sort();
function range(t, a, b) { return `<div class="grid2 wide"><label>${t} от<input data-f="${a}" inputmode="decimal" type="number" min="0" value="${esc(S.f[a])}"></label><label>до<input data-f="${b}" inputmode="decimal" type="number" min="0" value="${esc(S.f[b])}"></label></div>`; }
const priceText = () => { const { pmin: a, pmax: b } = S.f, k = v => (+v).toLocaleString('ru'); return a && b ? k(a) + ' – ' + k(b) : a ? 'от ' + k(a) : b ? 'до ' + k(b) : 'Цена'; };
const floorText = () => { const f = S.f, l = [...f.floors].sort((a, b) => a - b).map(n => n === 10 ? '10+' : n); return l.length ? 'Этаж ' + l.join(', ') : f.notfirst || f.notlast ? 'Этаж: ' + [f.notfirst && 'не первый', f.notlast && 'не последний'].filter(Boolean).join(', ') : 'Этаж'; };
function chipText() {
  const f = S.f, n = extra(), set = (k, t, on) => { const b = $(`[data-pop="${k}"]`); if (b) { b.textContent = t; b.classList.toggle('set', on); } };
  set('price', priceText(), !!(f.pmin || f.pmax)); set('floor', floorText(), !!(f.floors.length || f.notfirst || f.notlast)); set('more', 'Ещё' + (n ? ` (${n})` : ''), n > 0);
  if ($('#reset')) $('#reset').hidden = !(n || f.q || f.type || f.pmin || f.pmax || f.rooms.length || f.floors.length || f.notfirst || f.notlast);
}
function openPop(k) { S.pop = k; $$('.pop').forEach(p => p.hidden = p.dataset.for !== k); $$('[data-pop]').forEach(b => b.setAttribute('aria-expanded', b.dataset.pop === k)); }
function listView() {
  document.body.classList.remove('edit'); RMap.pointMode(null);
  const f = S.f, floors = !f.type || f.type === 'flat'; if (S.pop === 'floor' && !floors) S.pop = null;
  $('#side').innerHTML = `<div class="filters"><div class="frow"><input type="search" data-f="q" placeholder="Адрес, район или № объекта" aria-label="Поиск" value="${esc(f.q)}"><div class="seg" role="group" aria-label="Тип">${[['', 'Все'], ['flat', 'Квартиры'], ['house', 'Дома'], ['land', 'Участки']].map(([v, t]) => `<button type="button" data-type="${v}" aria-pressed="${f.type === v}">${t}</button>`).join('')}</div><a class="btn primary add" href="#/new" aria-label="Добавить объект"><span aria-hidden="true">+</span><em>Добавить объект</em></a></div>
  <div class="frow two">${f.type === 'land' ? '' : `<div class="seg" role="group" aria-label="Комнаты">${[1, 2, 3, 4].map(r => `<button type="button" data-room="${r}" aria-pressed="${f.rooms.includes(r)}">${r === 4 ? '4+' : r}${r === 1 ? ' комн.' : ''}</button>`).join('')}</div>`}<div class="seg">${floors ? '<button type="button" data-pop="floor"></button>' : ''}<button type="button" data-pop="price"></button><button type="button" data-pop="more"></button><button type="button" id="reset">Сбросить</button></div></div>
  ${floors ? `<div class="pop" data-for="floor" hidden><b id="fl">Этаж</b><div class="seg" role="group" aria-labelledby="fl">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button type="button" data-floor="${n}" aria-pressed="${f.floors.includes(n)}">${n === 10 ? '10+' : n}</button>`).join('')}</div><div class="row" style="gap:4px 18px"><label class="check"><input type="checkbox" data-f="notfirst"${f.notfirst ? ' checked' : ''}>Не первый</label><label class="check"><input type="checkbox" data-f="notlast"${f.notlast ? ' checked' : ''}>Не последний</label></div></div>` : ''}
  <div class="pop" data-for="price" hidden><b>Цена, ${S.config.currency}</b><div class="grid2"><input data-f="pmin" type="number" min="0" inputmode="numeric" placeholder="От" aria-label="Цена от" value="${esc(f.pmin)}"><input data-f="pmax" type="number" min="0" inputmode="numeric" placeholder="До" aria-label="Цена до" value="${esc(f.pmax)}"></div></div>
  <div class="pop more" data-for="more" hidden><label>Статус<select data-f="status">${opts([['sale', 'В продаже и задаток'], ...Object.entries(STATUS), ['', 'Все']], f.status)}</select></label><label>Район<select data-f="district">${opts(uniq('district'), f.district, 'Любой')}</select></label>
  ${f.type === 'land' ? '' : range('Площадь, м²', 'amin', 'amax')}${f.type === 'flat' ? '' : range('Участок, сот.', 'lmin', 'lmax')}
  <label>Ремонт<select data-f="condition">${opts(uniq('condition'), f.condition, 'Любой')}</select></label><label>Документы<select data-f="documents">${opts(uniq('documents'), f.documents, 'Любые')}</select></label>
  <label class="wide">Агент<select data-f="agent">${opts(S.team.map(u => [u.id, u.name]), f.agent, 'Все')}</select></label><label class="check wide"><input type="checkbox" data-f="screen"${f.screen ? ' checked' : ''}>Только то, что видно на карте</label></div></div><div id="list"></div>`;
  $$('[data-f]', $('#side')).forEach(i => i.addEventListener(i.tagName === 'SELECT' || i.type === 'checkbox' ? 'change' : 'input', () => { S.only = null; S.f[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value; drawList(); }));
  $$('[data-type]').forEach(b => b.onclick = () => { S.only = null; f.type = b.dataset.type; if (f.type === 'land') { f.rooms = []; f.amin = f.amax = ''; } if (f.type === 'flat') f.lmin = f.lmax = ''; if (f.type === 'house' || f.type === 'land') { f.floors = []; f.notfirst = f.notlast = false; } listView(); });
  $$('[data-room]').forEach(b => b.onclick = () => { S.only = null; const r = +b.dataset.room; f.rooms = f.rooms.includes(r) ? f.rooms.filter(x => x !== r) : [...f.rooms, r]; b.setAttribute('aria-pressed', f.rooms.includes(r)); drawList(); });
  $$('[data-floor]').forEach(b => b.onclick = () => { S.only = null; const n = +b.dataset.floor; f.floors = f.floors.includes(n) ? f.floors.filter(x => x !== n) : [...f.floors, n]; b.setAttribute('aria-pressed', f.floors.includes(n)); drawList(); });
  $$('[data-pop]').forEach(b => b.onclick = () => openPop(S.pop === b.dataset.pop ? null : b.dataset.pop)); openPop(S.pop); $('#reset').onclick = () => { S.f = { ...EMPTY, rooms: [], floors: [] }; S.only = null; listView(); };
  drawList();
}
const pic = o => o.photos.length ? `<img class="pic" src="${photoUrl(o.photos[0])}" alt="" loading="lazy">` : (v => v ? `<img class="pic" src="${posterUrl(v.id)}" alt="" loading="lazy">` : '<div class="pic none">Нет фото</div>')(o.videos.find(v => v.state === 'ready'));
function drawList(moved) {
  const box = $('#list'); if (!box) return;
  chipText(); const all = filtered(); if (!moved) RMap.show(all);
  const list = S.f.screen && !S.only ? all.filter(RMap.inside) : all;
  document.body.classList.toggle('picking', S.sel.size > 0);
  const key = list.map(o => o.id).join(), at = S.at && S.at.key === key ? S.at : { key, x: 0, y: 0 };
  box.innerHTML = `<div class="listhead"><b>${S.only ? 'Выбрано на карте' : 'Найдено'}: ${list.length}</b>${S.only ? '<button class="link" id="unonly">Показать все</button>' : `<select id="sort" aria-label="Сортировка">${opts([['new', 'Сначала новые'], ['cheap', 'Дешевле'], ['rich', 'Дороже'], ['area', 'Больше площадь']], S.f.sort)}</select>`}<button class="btn" type="button" id="aslist">${S.aslist ? 'На карте' : 'Списком'}</button></div>
  <div class="cards">${list.map(o => `<article class="card ${o.status === 'sold' || o.status === 'off' ? 'off' : ''}" data-id="${o.id}"><a class="cover" href="#/o/${o.id}" aria-label="${TYPES[o.type]}, ${esc(o.address)}, ${money(o.price)}"></a>${pic(o)}<div><div class="row between"><span class="price">${money(o.price)}</span>${o.status === 'active' ? '' : badge(o.status)}</div><div class="full">${TYPES[o.type]}, ${facts(o).join(', ')}</div><div class="mini">${mini(o)}</div><div class="muted">${esc(o.address)}</div><label><input type="checkbox" data-sel="${o.id}"${S.sel.has(o.id) ? ' checked' : ''}>В подборку</label></div></article>`).join('') || `<div class="empty"><p>${S.objs.length ? 'По этим условиям ничего нет. Измените фильтры.' : 'Объектов пока нет.'}</p><a class="btn" href="#/new">Добавить объект</a></div>`}</div>
  ${S.sel.size ? `<div class="pickbar"><span>Выбрано: ${S.sel.size}</span><span class="row"><button class="link" id="unsel">Очистить</button><button class="btn primary" id="mkcol">Создать подборку</button></span></div>` : ''}`;
  const cs = $('.cards', box); cs.scrollLeft = at.x; cs.scrollTop = at.y; S.at = at; cs.onscroll = () => { at.x = cs.scrollLeft; at.y = cs.scrollTop; };
  cs.onwheel = e => { if (S.aslist || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY) || cs.scrollWidth <= cs.clientWidth) return; e.preventDefault(); cs.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 30 : 1); };
  $('#aslist').onclick = () => { S.aslist = !S.aslist; document.body.classList.toggle('aslist', S.aslist); S.at = null; drawList(true); $('#aslist').focus(); };
  $('#sort') && ($('#sort').onchange = e => { S.f.sort = e.target.value; drawList(); }); $('#unonly') && ($('#unonly').onclick = () => { S.only = null; drawList(); });
  $$('[data-sel]').forEach(c => c.onchange = () => { const id = +c.dataset.sel; c.checked ? S.sel.add(id) : S.sel.delete(id); drawList(true); $(`[data-sel="${id}"]`)?.focus({ preventScroll: true }); });
  $$('.card').forEach(c => { c.onmouseenter = () => RMap.hot(c.dataset.id); c.onmouseleave = () => RMap.hot(null); });
  $('#unsel') && ($('#unsel').onclick = () => { S.sel.clear(); drawList(true); }); $('#mkcol') && ($('#mkcol').onclick = newCollection);
}
function newCollection() {
  const d = modal(`<form class="stack"><h2>Подборка для клиента</h2><p class="muted">${S.config.clientLinks ? 'Клиент увидит фото, цену, район и описание. Точный адрес, контакты собственника и заметки скрыты. Ссылка работает 30 дней.' : 'Получится готовый текст для WhatsApp: цена, район и характеристики. Точного адреса и контактов собственника в нём нет.'}</p><label>Для кого<input name="client" required placeholder="Имя клиента"></label><p class="err" role="alert"></p><div class="row"><button class="btn primary" type="submit">Создать</button><button class="btn" type="button" data-close>Отмена</button></div></form>`);
  submit($('form', d), async b => { const items = [...S.sel], r = await api('POST', '/api/collections', { ...b, items }); S.sel.clear(); shareBox(r.token, items); drawList(true); });
}
const link = t => location.origin + '/p/' + t, isLocal = () => ['localhost', '127.0.0.1'].includes(location.hostname);
function clientText(ids) { // без точного адреса, собственника и заметок
  const l = ids.map(i => S.objs.find(o => o.id === i)).filter(o => o && (o.status === 'active' || o.status === 'deposit'));
  return l.length ? `${S.config.name}. Варианты для вас:\n\n` + l.map((o, i) => `${i + 1}. ${TYPES[o.type]}${o.district ? ', ' + o.district : ''}\n${[...facts(o), o.condition && 'Ремонт: ' + o.condition, o.documents, o.utilities].filter(Boolean).join(', ')}\nЦена: ${money(o.price)}${o.status === 'deposit' ? ' (внесён задаток)' : ''}. Объект №${o.id}`).join('\n\n') + `\n\nВаш агент: ${[S.user.name, S.user.phone].filter(Boolean).join(', ')}` : '';
}
function shareBox(t, ids) {
  if (!S.config.clientLinks) {
    const text = clientText(ids); if (!text) return toast('Все объекты из подборки уже проданы или сняты');
    const d = modal(`<div class="stack"><h2>Текст для клиента</h2><textarea rows="12" aria-label="Текст для клиента">${esc(text)}</textarea><p class="muted">Текст можно поправить перед отправкой. Фото прикрепите в WhatsApp отдельно.</p><div class="row"><a class="btn primary" id="wa" target="_blank" rel="noreferrer">WhatsApp</a><button class="btn" id="cp">Скопировать</button>${LOCAL ? '' : `<a class="btn" target="_blank" href="/p/${t}">Показать с экрана</a>`}<button class="btn" data-close>Закрыть</button></div></div>`), ta = $('textarea', d);
    const upd = () => { $('#wa', d).href = 'https://wa.me/?text=' + encodeURIComponent(ta.value); }; ta.oninput = upd; upd(); $('#cp', d).onclick = () => copy(ta.value, 'Текст скопирован'); return;
  }
  const d = modal(`<div class="stack"><h2>Подборка готова</h2><input readonly value="${link(t)}" aria-label="Ссылка">${isLocal() ? '<p class="err">Сейчас сайт работает только на этом компьютере. У клиента ссылка откроется после размещения сайта в интернете.</p>' : ''}<div class="row"><button class="btn primary" id="cp">Скопировать</button><a class="btn" target="_blank" rel="noreferrer" href="https://wa.me/?text=${encodeURIComponent('Подборка недвижимости для вас: ' + link(t))}">WhatsApp</a><a class="btn" target="_blank" href="/p/${t}">Посмотреть</a><button class="btn" data-close>Закрыть</button></div></div>`);
  $('#cp', d).onclick = () => copy(link(t));
}

/* ---------- Карточка объекта ---------- */
async function objectView(id) {
  document.body.classList.remove('edit', 'picking'); RMap.pointMode(null);
  const o = S.objs.find(x => x.id === id); if (!o) { $('#side').innerHTML = '<div class="empty"><p>Объект не найден</p><a class="btn" href="#/">К списку</a></div>'; return; }
  RMap.show(filtered().some(x => x.id === id) ? filtered() : [...filtered(), o]); RMap.fly(o); setTimeout(() => RMap.hot(id), 700);
  const a = agentOf(o.agent_id), sale = o.status === 'active' || o.status === 'deposit';
  $('#side').innerHTML = `<div class="pane"><a class="link" href="#/">← К списку</a><div class="media" data-media="${id}"><div class="mstate muted"></div>${o.can ? '<label class="btn addmedia">Добавить фото и видео<input type="file" accept="image/*,video/*" multiple></label>' : ''}</div>
  <div><div class="row between"><h1>${money(o.price)}</h1>${badge(o.status)}</div>${o.area || o.land ? `<p class="muted">${o.type === 'land' ? money(Math.round(o.price / o.land)) + ' за сотку' : o.area ? money(Math.round(o.price / o.area)) + ' за м²' : ''}</p>` : ''}</div>
  <div><h2>${TYPES[o.type]}, ${esc(o.address)}</h2><p class="muted">${esc([S.config.city, o.district].filter(Boolean).join(', '))}. Объект №${o.id}</p></div>
  <p class="facts">${[...facts(o), o.condition, o.documents, ...(o.utilities ? o.utilities.split(', ') : [])].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}</p>
  ${o.description ? `<p class="pre">${esc(o.description)}</p>` : ''}
  <div class="row"><a class="btn" target="_blank" rel="noreferrer" href="${S.config.twogis}/geo/${o.lng.toFixed(6)},${o.lat.toFixed(6)}?m=${o.lng.toFixed(6)}%2C${o.lat.toFixed(6)}%2F18">Открыть в 2ГИС</a>${sale ? '<button class="btn" id="addshow">Записать показ</button>' : ''}<button class="btn" id="tosel">${S.sel.has(id) ? 'Убрать из подборки' : 'В подборку'}</button></div>
  ${o.can ? `<div class="box"><h3>Продажа</h3><div class="row">${o.status !== 'active' ? '<button class="btn primary" data-st="active">Вернуть в продажу</button>' : '<button class="btn" data-st="deposit">Взят задаток</button>'}${o.status !== 'sold' ? '<button class="btn" data-st="sold">Продан</button>' : ''}${o.status !== 'off' && o.status !== 'sold' ? '<button class="btn danger" data-st="off">Снять с продажи</button>' : ''}</div></div>` : ''}
  ${o.note ? `<div class="box"><h3>Заметка для своих</h3><p class="pre">${esc(o.note)}</p></div>` : ''}
  <div class="box"><h3>Собственник</h3><div id="own">${o.can ? '<button class="btn" id="owner">Показать контакт</button>' : `<p class="muted">Контакт видит только агент объекта. Обратитесь к нему.</p>`}</div></div>
  <div class="box"><h3>Агент</h3><p>${esc(a.name)}</p>${a.phone && a.id !== S.user.id ? `<div class="row"><a class="btn" href="${esc(tel(a.phone))}">${esc(a.phone)}</a>${wa(a.phone) ? `<a class="btn" target="_blank" rel="noreferrer" href="${wa(a.phone)}">WhatsApp</a>` : ''}</div>` : ''}</div>
  ${o.can ? `<div class="row"><a class="btn" href="#/edit/${id}">Изменить</a>${isAdmin() ? '<button class="btn danger" id="del">Удалить навсегда</button>' : ''}</div>` : ''}
  <div><h3>История</h3><ul class="hist" id="hist"></ul></div></div>`;
  $('#side').scrollTop = 0;
  drawMedia(o); const add = $('.addmedia input'); if (add) add.onchange = () => { const l = [...add.files]; add.value = ''; if (l.length) addMedia(id, l); };
  $$('[data-st]').forEach(b => b.onclick = guard(async () => { const s = b.dataset.st; if ((s === 'sold' || s === 'off') && !await ask(s === 'off' ? 'Снять объект с продажи?' : 'Отметить объект проданным?', s === 'off' ? 'Снять' : 'Продан')) return; put(await api('POST', `/api/objects/${id}/status`, { status: s })); toast('Статус: ' + STATUS[s]); objectView(id); }));
  $('#owner') && ($('#owner').onclick = guard(async () => { const w = await api('GET', `/api/objects/${id}/owner`); $('#own').innerHTML = `<p>${esc(w.owner_name) || 'Имя не указано'}</p>${w.owner_phone ? `<div class="row"><a class="btn" href="${esc(tel(w.owner_phone))}">${esc(w.owner_phone)}</a>${wa(w.owner_phone) ? `<a class="btn" target="_blank" rel="noreferrer" href="${wa(w.owner_phone)}">WhatsApp</a>` : ''}</div>` : '<p class="muted">Телефон не указан</p>'}`; }));
  $('#tosel').onclick = e => { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); e.target.textContent = S.sel.has(id) ? 'Убрать из подборки' : 'В подборку'; toast('В подборке: ' + S.sel.size); };
  $('#addshow') && ($('#addshow').onclick = () => showForm({ object_id: id }));
  $('#del') && ($('#del').onclick = guard(async () => { if (!await ask('Удалить объект, фото, показы и историю? Вернуть их будет нельзя.', 'Удалить навсегда')) return; await api('DELETE', '/api/objects/' + id); S.objs = S.objs.filter(x => x.id !== id); S.sel.delete(id); location.hash = '#/'; toast('Объект удалён'); }));
  try { const h = await api('GET', `/api/objects/${id}/history`); if ($('#hist')) $('#hist').innerHTML = h.map(x => `<li>${esc(x.what)}<br><span class="muted">${dt(x.at)}, ${esc(x.name)}</span></li>`).join('') || `<li class="muted">Добавлен ${date(o.created)}</li>`; } catch { }
}
function put(o) { const i = S.objs.findIndex(x => x.id === o.id); i < 0 ? S.objs.unshift(o) : S.objs[i] = o; }

/* ---------- Форма объекта ---------- */
// Координаты из ссылки 2ГИС (…?m=72.8,40.5/18 или /geo/72.8,40.5) или из строки «40.5, 72.8»
function parsePoint(s) {
  let t = s.trim(); try { t = decodeURIComponent(t); } catch { }
  if (/2gis\./i.test(t)) { const m = /\/(\d+\.\d+),(\d+\.\d+)/.exec(t) || /[?&]m=(\d+\.\d+),(\d+\.\d+)/.exec(t); return m ? { lng: +m[1], lat: +m[2] } : { bad: true }; }
  const m = /^(-?\d+\.\d+)[,\s]+(-?\d+\.\d+)$/.exec(t); if (!m) return null;
  let lat = +m[1], lng = +m[2]; if (Math.abs(lat - S.config.center[0]) < 5 && Math.abs(lng - S.config.center[1]) < 5) [lat, lng] = [lng, lat];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : { bad: true };
}
async function shrink(file) { // уменьшает фото и заодно стирает из него GPS-метку
  let img; try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error(`Не удалось открыть «${file.name}». Подойдут JPG и PNG`); }
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); img.close();
  return new Promise(r => c.toBlob(r, 'image/jpeg', .82));
}
async function editView(id) {
  const old = id && S.objs.find(x => x.id === id); if (id && (!old || !old.can)) { location.hash = '#/'; return; }
  const o = old ? { ...old, ...await api('GET', `/api/objects/${id}/owner`) } : { type: 'flat', documents: 'Красная книга' };
  document.body.classList.add('edit'); document.body.classList.remove('picking');
  let pt = old ? { lat: o.lat, lng: o.lng } : null, manual = !!old, rough = '', files = [], timer, seq = 0;
  const v = k => esc(o[k] ?? ''), n = (k, t, a = '') => `<label data-k="${k}">${t}<input name="${k}" type="number" step="any" inputmode="decimal" value="${v(k)}" ${a}></label>`, u = (o.utilities || '').split(', ');
  $('#side').innerHTML = `<form class="pane" novalidate><a class="link" href="${id ? '#/o/' + id : '#/'}">← Отмена</a><h1>${id ? 'Изменить объект №' + id : 'Новый объект'}</h1>
  <label>Тип<select name="type">${opts(Object.entries(TYPES), o.type)}</select></label>
  <div class="stack"><label>Адрес или ссылка из 2ГИС<input name="address" value="${v('address')}" autocomplete="off" placeholder="Улица, дом"></label><div class="sugg" id="sugg" hidden></div><p class="ptinfo" id="ptinfo" role="status"></p></div>
  <label>Район<input name="district" list="dl" value="${v('district')}"></label><datalist id="dl">${opts([...new Set([...S.config.districts, ...uniq('district')])])}</datalist>
  ${n('price', 'Цена, ' + S.config.currency)}
  <div class="grid2">${n('rooms', 'Комнат')}${n('area', 'Площадь, м²')}${n('land', 'Участок, соток')}${n('floor', 'Этаж')}${n('floors', 'Этажей в доме')}<label data-k="condition">Ремонт<select name="condition">${opts([...new Set([...CONDITIONS, o.condition].filter(Boolean))], o.condition, 'Не указан')}</select></label></div>
  <label>Документы<select name="documents">${opts([...new Set([...DOCS, o.documents].filter(Boolean))], o.documents, 'Не указаны')}</select></label>
  <div data-k="utilities"><p class="muted">Коммуникации</p><div class="row">${UTIL.map(x => `<label class="check"><input type="checkbox" data-util="${x}"${u.includes(x) ? ' checked' : ''}>${x}</label>`).join('')}</div></div>
  <label>Описание<textarea name="description" placeholder="Состояние, планировка, что рядом, торг, когда удобно показать">${v('description')}</textarea></label>
  ${o.note ? `<label>Старая заметка для своих<textarea name="note">${v('note')}</textarea></label>` : ''}
  <div class="box"><h3>Собственник</h3><p class="muted">${S.trial ? 'Пробная версия: сохранится только на этом устройстве.' : 'Видит только агент объекта.'}</p><label>Имя<input name="owner_name" value="${v('owner_name')}" autocomplete="off"></label><label>Телефон<input name="owner_phone" type="tel" value="${v('owner_phone')}" autocomplete="off"></label></div>
  ${isAdmin() ? `<label>Агент<select name="agent_id">${opts(S.team.filter(t => t.active || t.id === o.agent_id).map(t => [t.id, t.name]), o.agent_id || S.user.id)}</select></label>` : ''}
  <div class="stack"><label>Фото до 30 штук, видео до 10 штук по ${LOCAL ? 100 : 500} МБ<input type="file" id="ph" accept="image/*,video/*" multiple></label><div class="thumbs" id="thumbs"></div></div>
  <p class="err" role="alert"></p><div id="dups"></div><button class="btn primary" type="submit">${id ? 'Сохранить' : 'Добавить объект'}</button></form>`;
  $('#side').scrollTop = 0;
  const form = $('#side form'), info = t => { const e = $('#ptinfo'); e.classList.toggle('warn', !!rough); e.textContent = t || rough || (pt ? 'Точка стоит. Её можно перетащить на карте.' : 'Начните писать адрес, точка появится сама. Или нажмите на карту.'); };
  RMap.pointMode(async (lng, lat) => { pt = { lng, lat }; manual = true; rough = ''; info(); if (!form.address.value.trim()) { try { const [r] = await api('GET', `/api/reverse?lat=${lat}&lng=${lng}`); if (r && !form.address.value.trim()) form.address.value = r.address; } catch { } } });
  if (pt) RMap.setPoint(pt.lng, pt.lat, false, true); info();
  const kinds = () => { const t = form.type.value, hide = { flat: ['land', 'utilities'], house: ['floor'], land: ['rooms', 'area', 'floor', 'floors', 'condition'] }[t]; $$('[data-k]', form).forEach(e => e.hidden = hide.includes(e.dataset.k)); }; form.type.onchange = kinds; kinds();
  const pick = x => {
    pt = { lat: x.lat, lng: x.lng }; RMap.setPoint(x.lng, x.lat, false, x.exact ? 17.5 : 16);
    rough = x.exact ? '' : x.house ? `Этого дома на карте нет, показан соседний: ${x.address}. Перетащите точку на нужный дом.` : x.kind === 'area' ? 'Показан район. Перетащите точку на нужный дом.' : /\d/.test(form.address.value) ? 'Этого дома на карте нет, показана улица. Перетащите точку на нужный дом.' : 'Показана улица. Допишите номер дома или перетащите точку.';
    info(x.exact ? `Дом найден: ${x.address}. Проверьте точку на карте.` : '');
  };
  const auto = x => { // первая находка сразу встаёт на карту, пока агент не поставил точку сам
    if (x && x.near) return pick(x);
    if (pt) rough = 'Такой адрес не найден, точка осталась на прежнем месте. Поправьте её на карте.';
    info(pt ? '' : 'Такого адреса на карте нет. Нажмите на карту, где стоит дом, или вставьте ссылку из 2ГИС.');
  };
  form.oninput = () => { dirty = true; };
  form.address.oninput = () => {
    clearTimeout(timer); const s = form.address.value, my = ++seq, p = parsePoint(s), box = $('#sugg'); box.hidden = true;
    if (p) { if (p.bad) { $('#ptinfo').textContent = 'В ссылке нет координат. Скопируйте полную ссылку из адресной строки 2ГИС или нажмите на карту.'; return; } form.address.value = ''; RMap.setPoint(p.lng, p.lat, true, true); return; }
    if (!s.trim()) manual = false; if (s.trim().length < 3) return;
    if (!manual) info('Ищу адрес на карте…');
    timer = setTimeout(async () => { try { const r = await api('GET', '/api/geocode?q=' + encodeURIComponent(s)); if (my !== seq || !form.isConnected) return; if (!manual) auto(r[0]); if (!r.length) return; box.innerHTML = r.map((x, i) => `<button type="button" data-i="${i}">${esc(x.address)}${x.name ? ' (' + esc(x.name) + ')' : ''}<br><span class="muted">${esc(x.exact ? 'Дом есть на карте' : x.house ? 'Соседний дом' : x.kind === 'area' ? 'Район' : 'Улица')}</span></button>`).join(''); box.hidden = false; $$('button', box).forEach(b => b.onclick = () => { const x = r[b.dataset.i]; if (x.exact || !/\d/.test(form.address.value)) form.address.value = x.address; box.hidden = true; seq++; pick(x); }); } catch (e) { if (my === seq && !manual && form.isConnected) info(e.message); } }, 250);
  };
  const thumbs = () => { $('#thumbs').innerHTML = (old ? old.photos : []).map(p => `<div><img src="${photoUrl(p)}" alt="Фото"><button type="button" data-rm="${p}" aria-label="Удалить фото">×</button></div>`).join('') + (old ? old.videos : []).map(v => `<div>${v.state === 'ready' ? `<img src="${posterUrl(v.id)}" alt="Видео"><i>Видео</i>` : `<span class="vid">${v.state === 'failed' ? 'Ошибка видео' : 'Видео в работе'}</span>`}<button type="button" data-rv="${v.id}" aria-label="Удалить видео">×</button></div>`).join('') + files.map((f, i) => `<div>${f.video ? `<span class="vid">${esc(f.video.name)}</span>` : `<img src="${f.url}" alt="Новое фото">`}<button type="button" data-rf="${i}" aria-label="Убрать файл">×</button></div>`).join(''); $$('[data-rf]').forEach(b => b.onclick = () => { const [f] = files.splice(+b.dataset.rf, 1); if (f.url) URL.revokeObjectURL(f.url); thumbs(); }); $$('[data-rv]').forEach(b => b.onclick = guard(async () => { if (!await ask('Удалить видео навсегда?', 'Удалить')) return; await api('DELETE', '/api/videos/' + b.dataset.rv); old.videos = old.videos.filter(v => v.id !== +b.dataset.rv); thumbs(); })); $$('[data-rm]').forEach(b => b.onclick = guard(async () => { if (!await ask('Удалить фото навсегда?', 'Удалить')) return; await api('DELETE', '/api/photos/' + b.dataset.rm); old.photos = old.photos.filter(p => p !== +b.dataset.rm); thumbs(); })); }; thumbs();
  let busy = Promise.resolve(); $('#ph').onchange = e => { const l = [...e.target.files]; e.target.value = ''; dirty = true; busy = (async () => { for (const f of l) { try { if (isVideo(f)) { if (f.size > 500 * 1024 * 1024) throw new Error(`«${f.name}» больше 500 МБ`); files.push({ video: f }); thumbs(); continue; } const blob = await shrink(f); files.push({ blob, url: URL.createObjectURL(blob) }); thumbs(); } catch (x) { toast(x.message); } } })(); };
  let force = false;
  submit(form, async b => {
    await busy; if (!pt) throw new Error('Поставьте точку на карте'); if (rough && !await ask('Точка стоит примерно, не на самом доме. Сохранить так?', 'Сохранить так')) return;
    let r; $('#dups').innerHTML = '';
    try { r = await api(id ? 'PUT' : 'POST', '/api/objects' + (id ? '/' + id : ''), { ...b, ...pt, utilities: $$('[data-util]:checked', form).map(c => c.dataset.util).join(', '), force }); }
    catch (x) { if (x.duplicates) { $('#dups').innerHTML = `<div class="box">${x.duplicates.map(d => `<p><a href="#/o/${d.id}" target="_blank">№${d.id}, ${esc(d.address)}</a><br><span class="muted">${d.why}, агент ${esc(d.agent)}, ${STATUS[d.status].toLowerCase()}</span></p>`).join('')}<button type="button" class="btn" id="force">Это другой объект, сохранить</button></div>`; $('#force').onclick = () => { force = true; form.requestSubmit(); }; } throw x; }
    let bad = 0, why = ''; for (const f of files.filter(f => f.blob)) { try { r.photos.push((await api('POST', `/api/objects/${r.id}/photos`, null, f.blob)).id); } catch (x) { bad++; why = x.message; } }
    const vids = files.filter(f => f.video).map(f => f.video); put(r); dirty = false; location.hash = '#/o/' + r.id; if (vids.length) addMedia(r.id, vids); toast(bad ? `Сохранено, но не загрузилось фото: ${bad}. ${why}` : 'Объект сохранён');
  });
}

/* ---------- Показы ---------- */
function showForm(s) {
  const now = new Date(Date.now() + 36e5), start = s.start || `${ymd(now)}T${String(now.getHours()).padStart(2, '0')}:00`, sale = S.objs.filter(o => o.status === 'active' || o.status === 'deposit');
  const d = modal(`<form class="stack"><h2>${s.id ? 'Изменить показ' : 'Записать показ'}</h2>${s.id ? `<p>${esc(s.address)}</p>` : `<label>Объект<select name="object_id" required>${opts(sale.map(o => [o.id, `№${o.id}, ${o.address}, ${money(o.price)}`]), s.object_id, 'Выберите')}</select></label>`}<label>Дата и время<input name="start" type="datetime-local" required value="${esc(start)}"></label><label>Клиент<input name="client" required value="${esc(s.client)}"></label><label>Телефон клиента<input name="client_phone" type="tel" value="${esc(s.client_phone)}"></label><label>Заметка<textarea name="note">${esc(s.note)}</textarea></label><p class="err" role="alert"></p><div class="row"><button class="btn primary" type="submit">Сохранить</button><button class="btn" type="button" data-close>Отмена</button></div></form>`);
  submit($('form', d), async b => { await api(s.id ? 'PUT' : 'POST', '/api/showings' + (s.id ? '/' + s.id : ''), b); S.day = b.start.slice(0, 10); d.close(); toast('Показ сохранён'); if (location.hash === '#/shows') showsView(); });
}
async function showsView() {
  const list = await api('GET', '/api/showings'); if (location.hash !== '#/shows') return;
  const [y, m] = (S.month || S.day).split('-').map(Number), first = (new Date(y, m - 1, 1).getDay() + 6) % 7, n = new Date(y, m, 0).getDate(), today = ymd(new Date());
  const count = d => list.filter(s => s.start.startsWith(d) && s.status !== 'cancelled').length, day = list.filter(s => s.start.startsWith(S.day));
  $('#page').innerHTML = `<div><div class="row between"><h1>Показы</h1><button class="btn primary" id="add">Записать показ</button></div><div class="cal"><section class="panel"><div class="row between"><button class="btn" id="prev" aria-label="Предыдущий месяц">←</button><h2>${new Date(y, m - 1).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</h2><button class="btn" id="next" aria-label="Следующий месяц">→</button></div><div class="month">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(x => `<span>${x}</span>`).join('')}${'<i></i>'.repeat(first)}${Array.from({ length: n }, (_, i) => { const d = `${y}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`, c = count(d); return `<button type="button" data-d="${d}" class="${d === today ? 'today' : ''}" aria-pressed="${d === S.day}" aria-label="${i + 1}, показов: ${c}">${i + 1}<small>${c || ''}</small></button>`; }).join('')}</div></section>
  <section class="panel"><h2>${new Date(S.day + 'T00:00').toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>${day.map(s => `<article class="show"><div class="row between"><time>${s.start.slice(11)}</time>${badge(s.status, SHOW)}</div><a href="#/o/${s.object_id}">${TYPES[s.type]}, ${esc(s.address)}</a>${s.can ? `<p>${esc(s.client)}${s.client_phone ? `, <a href="${esc(tel(s.client_phone))}">${esc(s.client_phone)}</a>` : ''}</p>${s.note ? `<p class="pre muted">${esc(s.note)}</p>` : ''}` : ''}<p class="muted">Показывает ${esc(s.agent)}</p>${s.can ? `<div class="row">${s.status === 'planned' ? `<button class="btn" data-s="done" data-id="${s.id}">Состоялся</button><button class="btn" data-s="cancelled" data-id="${s.id}">Отменить</button>` : `<button class="btn" data-s="planned" data-id="${s.id}">Вернуть в план</button>`}<button class="btn" data-ed="${s.id}">Изменить</button></div>` : ''}</article>`).join('') || '<p class="muted">На этот день показов нет.</p>'}</section></div></div>`;
  const go = k => () => { S.month = ymd(new Date(y, m - 1 + k, 1)); showsView(); }; $('#prev').onclick = go(-1); $('#next').onclick = go(1); $('#add').onclick = () => showForm({ start: S.day >= today ? S.day + 'T12:00' : '' });
  $$('[data-d]').forEach(b => b.onclick = () => { S.day = S.month = b.dataset.d; showsView(); });
  $$('[data-s]').forEach(b => b.onclick = guard(async () => { await api('PUT', '/api/showings/' + b.dataset.id, { status: b.dataset.s }); showsView(); })); $$('[data-ed]').forEach(b => b.onclick = () => showForm(list.find(s => s.id === +b.dataset.ed)));
}

/* ---------- Подборки, команда, статистика ---------- */
async function collectionsView() {
  const list = await api('GET', '/api/collections'); if (location.hash !== '#/collections') return;
  $('#page').innerHTML = `<div><h1>Подборки</h1>${list.map(c => `<section class="panel"><div class="row between"><h2>${esc(c.client)}</h2><span class="muted">${!S.config.clientLinks ? date(c.created) : c.expires < Date.now() ? 'Срок истёк' : 'Работает до ' + date(c.expires)}</span></div><p>${c.items.map(i => { const o = S.objs.find(x => x.id === i); return o ? `<a href="#/o/${i}">${esc(o.address)}</a> (${money(o.price)}${o.status === 'active' ? '' : ', ' + STATUS[o.status].toLowerCase()})` : ''; }).filter(Boolean).join('; ') || 'Объекты удалены'}</p>${isAdmin() ? `<p class="muted">Агент ${esc(c.agent)}</p>` : ''}<div class="row">${!S.config.clientLinks || c.expires > Date.now() ? `<button class="btn" data-share="${c.token}">Отправить клиенту</button>` : ''}<button class="btn danger" data-del="${c.id}">Удалить</button></div></section>`).join('') || '<section class="panel empty"><p>Подборок пока нет. В списке объектов отметьте «В подборку» у нужных вариантов.</p><a class="btn" href="#/">К объектам</a></section>'}</div>`;
  $$('[data-share]').forEach(b => b.onclick = () => shareBox(b.dataset.share, list.find(c => c.token === b.dataset.share).items)); $$('[data-del]').forEach(b => b.onclick = guard(async () => { if (!await ask(S.config.clientLinks ? 'Удалить подборку? Ссылка у клиента перестанет открываться.' : 'Удалить подборку?', 'Удалить')) return; await api('DELETE', '/api/collections/' + b.dataset.del); collectionsView(); }));
}
async function teamView() {
  const list = await api('GET', '/api/users'); if (location.hash !== '#/team') return;
  $('#page').innerHTML = `<div><div class="row between"><h1>Команда</h1><button class="btn primary" id="add">Добавить сотрудника</button></div><section class="panel scroll"><table class="sheet"><thead><tr><th>Имя</th><th>Логин</th>${LOCAL ? '<th>Пароль</th>' : ''}<th>Телефон</th><th>Права</th><th class="n">Объектов</th><th></th></tr></thead><tbody>${list.map(u => `<tr><td>${esc(u.name)}${u.active ? '' : ' <span class="st off">Отключён</span>'}</td><td data-l="Логин">${esc(u.login)}</td>${LOCAL ? `<td data-l="Пароль">${u.password ? `<button class="btn" data-pw="${u.id}">Показать</button>` : '<span class="muted">Знаете только вы</span>'}</td>` : ''}<td data-l="Телефон">${esc(u.phone || 'не указан')}</td><td data-l="Права">${u.role === 'admin' ? 'Администратор' : 'Агент'}</td><td class="n" data-l="Объектов">${u.objects}</td><td><button class="btn" data-u="${u.id}">Изменить</button></td></tr>`).join('')}</tbody></table></section>${S.objs.some(o => o.demo) ? '<section class="panel"><h2>Примеры объектов</h2><p>Когда начнёте вносить свои объекты, примеры можно убрать одной кнопкой.</p><div><button class="btn danger" id="demo">Удалить примеры</button></div></section>' : ''}</div>`;
  $$('[data-pw]').forEach(b => b.onclick = () => { const u = list.find(u => u.id === +b.dataset.pw); if (b.textContent === 'Показать') b.textContent = u.password; else copy(`Сайт: ${location.origin + location.pathname}\nЛогин: ${u.login}\nПароль: ${u.password}`, 'Ссылка, логин и пароль скопированы'); });
  $('#add').onclick = () => userForm(null, list); $$('[data-u]').forEach(b => b.onclick = () => userForm(list.find(u => u.id === +b.dataset.u), list));
  $('#demo') && ($('#demo').onclick = guard(async () => { if (!await ask('Удалить все примеры вместе с их показами? Вернуть их будет нельзя.', 'Удалить примеры')) return; const r = await api('DELETE', '/api/demo'); S.objs = S.objs.filter(o => !o.demo); S.sel.clear(); toast('Удалено примеров: ' + r.deleted); teamView(); }));
}
function userForm(u, list) {
  const me = u && u.id === S.user.id, others = list.filter(x => x.active && (!u || x.id !== u.id));
  const d = modal(`<form class="stack"><h2>${u ? 'Сотрудник' : 'Новый сотрудник'}</h2><label>Имя<input name="name" required value="${esc(u?.name)}"></label><label>Телефон, он попадёт в текст для клиента<input name="phone" type="tel" value="${esc(u?.phone)}"></label><label>Логин<input name="login" required autocomplete="off" value="${esc(u?.login)}"></label><label>${u ? 'Новый пароль, если нужно сменить' : LOCAL ? 'Пароль, от 10 символов' : 'Пароль, от 8 символов'}<input name="password" type="${LOCAL && !me ? 'text' : 'password'}" minlength="${LOCAL ? 10 : 8}" autocomplete="new-password"${u ? '' : ` required value="${LOCAL ? makePass() : ''}"`}></label>${LOCAL && !me ? '<button class="btn" type="button" id="gen">Придумать новый пароль</button>' : ''}<label class="check"${LOCAL && !me ? ' hidden' : ''}><input type="checkbox" id="seepass">Показать пароль</label>${me || LOCAL ? '' : `<label>Права<select name="role">${opts([['agent', 'Агент'], ['admin', 'Администратор, видит все контакты']], u?.role || 'agent')}</select></label>`}${u && !me ? `<label class="check"><input type="checkbox" name="active"${u.active ? ' checked' : ''}>Может входить на сайт</label>${u.objects && others.length ? `<label>Передать все его объекты<select name="transfer">${opts(others.map(x => [x.id, x.name]), '', 'Не передавать')}</select></label>` : ''}` : ''}<p class="err" role="alert"></p><div class="row"><button class="btn primary" type="submit">Сохранить</button><button class="btn" type="button" data-close>Отмена</button></div></form>`);
  $('#gen', d) && ($('#gen', d).onclick = () => { $('[name=password]', d).value = makePass(); });
  $('#seepass', d).onchange = e => { $('[name=password]', d).type = e.target.checked ? 'text' : 'password'; };
  submit($('form', d), async b => { await api(u ? 'PUT' : 'POST', '/api/users' + (u ? '/' + u.id : ''), { ...b, role: me ? 'admin' : b.role, active: me || !u ? true : !!b.active }); d.close(); toast('Сохранено'); await load(); teamView(); });
}
async function statsView(days = 30) {
  const r = await api('GET', '/api/stats?days=' + days); if (location.hash !== '#/stats') return;
  $('#page').innerHTML = `<div><div class="row between"><h1>Статистика</h1><select id="days" style="width:auto" aria-label="Период">${opts([[7, 'За 7 дней'], [30, 'За 30 дней'], [90, 'За 90 дней'], [365, 'За год']], days)}</select></div><section class="panel scroll"><table class="sheet"><thead><tr><th>Сотрудник</th><th class="n">Добавил</th><th class="n">Показал</th><th class="n">Подборок</th><th class="n">Продал</th><th class="n">Сумма продаж</th><th class="n">Сейчас в продаже</th></tr></thead><tbody>${r.agents.map(a => `<tr><td>${esc(a.name)}${a.active ? '' : ' <span class="st off">Отключён</span>'}</td><td class="n" data-l="Добавил">${a.added}</td><td class="n" data-l="Показал">${a.shown}</td><td class="n" data-l="Подборок">${a.sent}</td><td class="n" data-l="Продал">${a.sold}</td><td class="n" data-l="Сумма продаж">${money(a.sum)}</td><td class="n" data-l="Сейчас в продаже">${a.now}</td></tr>`).join('')}</tbody></table><p class="muted">Примеры объектов не считаются. Сумма продаж берётся из цены в карточке.</p></section><section class="panel"><h2>Кто открывал контакты собственников</h2><ul class="hist">${r.views.map(v => `<li>${dt(v.at)}, ${esc(v.name)}: <a href="#/o/${v.object_id}">№${v.object_id}, ${esc(v.address)}</a></li>`).join('') || '<li class="muted">Пока никто</li>'}</ul></section></div>`;
  $('#days').onchange = e => guard(statsView)(+e.target.value);
}
const about = '<h2>Пробная версия сайта</h2><p>Можно пользоваться всем: картой, фильтрами, добавлением объектов, показами и подборками.</p><p><b>То, что вы добавите, сохранится только на этом устройстве.</b> Другие люди этого не увидят, а при очистке браузера данные пропадут. Общая база и вход для сотрудников появятся, когда администратор их включит.</p>';
function localInfo() {
  const d = modal(`<div class="stack">${about}<div class="row"><button class="btn primary" data-close>Понятно</button>${S.objs.some(o => o.demo) ? '<button class="btn" id="demo">Убрать примеры</button>' : ''}<a class="btn" href="#/setup">Я администратор</a></div></div>`);
  $('#demo', d) && ($('#demo', d).onclick = guard(async () => { if (!await ask('Удалить все примеры вместе с их показами? Вернуть их будет нельзя.', 'Удалить примеры')) return; const r = await api('DELETE', '/api/demo'); S.objs = S.objs.filter(o => !o.demo); S.sel.clear(); toast('Удалено примеров: ' + r.deleted); route(); }));
}
const keyLink = (name, text) => `<a href="https://github.com/settings/personal-access-tokens/new?name=${name}&target_name=${window.SITE.repo.owner}&expires_in=365&contents=write" target="_blank" rel="noopener">${text}</a>`;
const keyHelp = () => { const { site, data } = window.SITE.repo; return `<div class="muted"><p>Ключи создаются в вашем аккаунте GitHub и действуют год. В обоих выберите «Only select repositories».</p><p>${keyLink('kut-admin', 'Создать ключ администратора')}: отметьте ${site} и ${data}.</p><p>${keyLink('kut-staff', 'Создать ключ сотрудников')}: отметьте только ${data}.</p><p>Никому их не отправляйте.</p></div>`; };
const keyFields = need => `<label>Ключ администратора<input name="adminKey" type="password" autocomplete="off"${need ? ' required' : ' placeholder="Не менять"'}></label><label>Ключ сотрудников<input name="staffKey" type="password" autocomplete="off"${need ? ' required' : ' placeholder="Не менять"'}></label>`;
function setupView() {
  $('#page').innerHTML = `<div style="max-width:560px"><h1>Включить вход для сотрудников</h1><form class="panel stack"><p>Заполняет администратор, один раз. После этого сайт откроется только по логину и паролю.</p><label>Ваше имя<input name="name" required></label><label>Телефон<input name="phone" type="tel"></label><label>Логин<input name="login" required autocomplete="username"></label><label>Пароль, от 10 символов<input name="password" type="password" minlength="10" required autocomplete="new-password"></label><p class="ptinfo warn">Запишите пароль. Если вы его забудете, восстановить вход и контакты собственников будет нельзя.</p>${keyHelp()}${keyFields(true)}<p class="err" role="alert"></p><button class="btn primary" type="submit">Включить</button></form></div>`;
  submit($('#page form'), async b => { await api('POST', '/api/setup', b); location.hash = '#/team'; location.reload(); });
}
function keysForm(text) { return `<form class="stack"><h2>Ключи GitHub</h2><p class="muted">${esc(text)}</p>${keyHelp()}${keyFields(false)}<label>Ваш пароль на сайте<input name="password" type="password" required autocomplete="current-password"></label><p class="err" role="alert"></p><div class="row"><button class="btn primary" type="submit">Заменить</button><button class="btn" type="button" data-close>Отмена</button></div></form>`; }
function keysGate(text) {
  const g = $('#gate'); g.hidden = false; g.innerHTML = `<div class="hello"><img class="glogo" src="/brand/logo.svg" alt="${esc('Кут Инвест')}"></div><div style="align-self:center;padding:24px" class="stack"><p>${esc(text)}</p><div class="row"><button class="btn primary" id="fix">Заменить ключи</button><button class="btn" id="out">Выйти</button></div></div>`;
  $('#out').onclick = async () => { await api('POST', '/api/logout'); location.reload(); };
  $('#fix').onclick = () => { const d = modal(keysForm('Только для администратора. Пустое поле оставит прежний ключ.')); submit($('form', d), async b => { await api('POST', '/api/keys', b); location.reload(); }); };
}
function cloudProfile() {
  const d = modal(`<div class="stack"><h2>${esc(S.user.name)}</h2><p class="muted">${isAdmin() ? 'Администратор. Пароли сотрудников и свой меняйте в разделе «Команда».' : 'Забыли или хотите сменить пароль? Обратитесь к администратору.'}</p><div class="row">${isAdmin() ? '<button class="btn" id="keys">Ключи GitHub</button>' : ''}<button class="btn" id="out">Выйти</button><button class="btn" data-close>Закрыть</button></div></div>`);
  $('#out', d).onclick = guard(async () => { await api('POST', '/api/logout'); location.hash = '#/'; location.reload(); });
  $('#keys', d) && ($('#keys', d).onclick = () => { const k = modal(keysForm('Меняйте, когда срок ключа закончился или уволился сотрудник. Пустое поле оставит прежний ключ.')); submit($('form', k), async b => { await api('POST', '/api/keys', b); k.close(); toast('Ключи заменены. Сотрудникам нужно войти заново'); }); });
}
function makePass() { const a = 'abcdefghjkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint32Array(12)); return [...r].map((x, i) => (i && i % 4 === 0 ? '-' : '') + a[x % a.length]).join(''); }
function profile() {
  if (S.trial) return localInfo(); if (LOCAL) return cloudProfile();
  const d = modal(`<form class="stack"><h2>${esc(S.user.name)}</h2><p class="muted">Сменить пароль</p><label>Текущий пароль<input name="old" type="password" required autocomplete="current-password"></label><label>Новый пароль, от 8 символов<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><p class="err" role="alert"></p><div class="row"><button class="btn primary" type="submit">Сменить</button><button class="btn" type="button" id="out">Выйти</button><button class="btn" type="button" data-close>Закрыть</button></div></form>`);
  submit($('form', d), async b => { await api('POST', '/api/password', b); d.close(); toast('Пароль изменён'); }); $('#out').onclick = guard(async () => { await api('POST', '/api/logout'); location.href = '/'; });
}

let prev = location.hash;
const route = guard(async () => {
  if (dirty) { if (!confirm('Уйти без сохранения? Введённые данные пропадут.')) { history.replaceState(null, '', prev); return; } dirty = false; }
  prev = location.hash; const [, p = '', id] = (location.hash || '#/').split('/'), pages = { shows: showsView, collections: collectionsView, stats: statsView, ...(S.trial ? { setup: setupView } : { team: teamView }) }, isPage = !!pages[p];
  if ($('#dlg').open) $('#dlg').close();
  const home = !isPage && !['o', 'new', 'edit'].includes(p); document.body.classList.toggle('home', home); document.body.classList.toggle('aslist', home && !!S.aslist);
  $('#work').hidden = isPage; $('#page').hidden = !isPage; document.body.classList.toggle('edit', p === 'new' || p === 'edit'); if (p === 'o') setMap(false);
  $$('#top nav a').forEach(a => a.getAttribute('href') === (isPage ? '#/' + p : '#/') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (isPage) { $('#page').innerHTML = '<div class="muted">Загрузка…</div>'; await pages[p](); }
  else if (p === 'o') await objectView(+id); else if (p === 'new') await editView(); else if (p === 'edit') await editView(+id); else listView();
});
function setMap(on) { document.body.classList.toggle('showmap', on); $('#flip').textContent = on ? 'Список' : 'Карта'; }
async function load() { Object.assign(S, await api('GET', '/api/state')); if (S.user) S.objs = await api('GET', '/api/objects'); }
// iPhone: не приближать страницу при нажатии на поле. Увеличивать пальцами по-прежнему можно
if (/iPhone|iPod/.test(navigator.userAgent)) $('meta[name=viewport]').content += ',maximum-scale=1';
(async () => {
  addEventListener('kut-toast', e => toast(e.detail));
  try { await load(); } catch (e) { if (LOCAL && e.key) return keysGate(e.message); $('#gate').hidden = false; $('#gate').textContent = e.message; return; }
  document.title = S.config.name; if (!S.user) return gate();
  $('#app').hidden = false;
  $('#top').innerHTML = `<a class="home" href="#/"><i class="mk"></i><img src="/brand/logo.svg" alt="${esc(S.config.name)}, к объектам"></a><nav aria-label="Разделы"><a href="#/"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg>Объекты</a><a href="#/shows"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/></svg>Показы</a><a href="#/collections"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h12v12H8zM4 8v12h12"/></svg>Подборки</a>${isAdmin() ? (S.trial ? '' : '<a href="#/team"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-4 2.500-6 6-6s6 2 6 6M16 5a3 3 0 010 6M17 14c2.500.5 4 2.500 4 6"/></svg>Команда</a>') + '<a href="#/stats"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20v-7M12 20V5M19 20v-10"/></svg>Статистика</a>' : ''}</nav><button id="me" aria-label="Мой профиль, ${esc(S.user.name)}"><i>${esc(S.user.name.trim()[0] || '?')}</i><span>${S.trial ? 'Пробная' : esc(S.user.name)}</span></button>`;
  $('#me').onclick = profile; $('#flip').onclick = () => setMap(!document.body.classList.contains('showmap'));
  addEventListener('pointerdown', e => { if (S.pop && !e.target.closest?.('.filters')) openPop(null); }); addEventListener('keydown', e => { if (e.key === 'Escape' && S.pop) { const k = S.pop; openPop(null); $(`[data-pop="${k}"]`)?.focus(); } });
  addEventListener('hashchange', route); addEventListener('beforeunload', e => { if (dirty || Object.keys(up).length) e.preventDefault(); });
  RMap.init(S.config, { pick: ids => { if (ids.length === 1) location.hash = '#/o/' + ids[0]; else { S.only = ids; setMap(false); if (['', '#/'].includes(location.hash)) drawList(); else location.hash = '#/'; } }, move: () => { if (S.f.screen) drawList(true); } });
  route();
  if (S.trial) { let seen; try { seen = localStorage.kutSeen; localStorage.kutSeen = 1; } catch { } if (!seen && !location.hash.startsWith('#/setup')) setTimeout(localInfo, 400); }
  setInterval(async () => { if (document.hidden || dirty || !['', '#/'].includes(location.hash)) return; try { const n = await api('GET', '/api/objects'); if (JSON.stringify(n) !== JSON.stringify(S.objs)) { S.objs = n; drawList(); } } catch { } }, 60000);
})();
