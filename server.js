'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite'), { spawn, spawnSync } = require('node:child_process'), { pipeline } = require('node:stream/promises');

const PORT = +process.env.PORT || 4300, HOST = process.env.HOST || (JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, 'config.json'), 'utf8')).wifi && !process.env.DATA_DIR ? '0.0.0.0' : '127.0.0.1'); // wifi: true открывает сайт устройствам в той же сети
const HTTPS = process.env.HTTPS === '1'; // включить, когда сайт стоит за https
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data'), PHOTOS = path.join(DATA, 'photos'), VIDEOS = path.join(DATA, 'videos');
const FFMPEG = process.env.FFMPEG || 'ffmpeg', hasFfmpeg = spawnSync(FFMPEG, ['-version'], { windowsHide: true }).status === 0;
const VIDEO_MAX = 500 * 1024 * 1024, VIDEO_COUNT = 10;
const PUB = path.join(__dirname, 'public');
const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
// false: сайт видят только сотрудники. true: подборку по ссылке открывает и клиент.
if (process.env.CLIENT_LINKS) config.clientLinks = process.env.CLIENT_LINKS === '1';
const linkFrom = () => config.clientLinks ? Date.now() : 0; // срок ссылки важен только для клиентов
fs.mkdirSync(PHOTOS, { recursive: true }); fs.mkdirSync(VIDEOS, { recursive: true });

const db = new DatabaseSync(path.join(DATA, 'base.db'));
db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, login TEXT NOT NULL UNIQUE, phone TEXT NOT NULL DEFAULT '', role TEXT NOT NULL, hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS objects(id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', address TEXT NOT NULL, district TEXT NOT NULL DEFAULT '', lat REAL NOT NULL, lng REAL NOT NULL, price INTEGER NOT NULL, rooms INTEGER, area REAL, land REAL, floor INTEGER, floors INTEGER, condition TEXT NOT NULL DEFAULT '', documents TEXT NOT NULL DEFAULT '', utilities TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', owner_name TEXT NOT NULL DEFAULT '', owner_phone TEXT NOT NULL DEFAULT '', agent_id INTEGER NOT NULL REFERENCES users(id), demo INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL, status_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS photos(id INTEGER PRIMARY KEY AUTOINCREMENT, object_id INTEGER NOT NULL REFERENCES objects(id) ON DELETE CASCADE, file TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS videos(id INTEGER PRIMARY KEY AUTOINCREMENT, object_id INTEGER NOT NULL REFERENCES objects(id) ON DELETE CASCADE, file TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'processing');
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, object_id INTEGER NOT NULL REFERENCES objects(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS owner_views(id INTEGER PRIMARY KEY, object_id INTEGER NOT NULL REFERENCES objects(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS collections(id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, client TEXT NOT NULL, agent_id INTEGER NOT NULL REFERENCES users(id), created INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS collection_items(collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE, object_id INTEGER NOT NULL REFERENCES objects(id) ON DELETE CASCADE, PRIMARY KEY(collection_id, object_id));
CREATE TABLE IF NOT EXISTS showings(id INTEGER PRIMARY KEY, object_id INTEGER NOT NULL REFERENCES objects(id) ON DELETE CASCADE, agent_id INTEGER NOT NULL REFERENCES users(id), client TEXT NOT NULL, client_phone TEXT NOT NULL DEFAULT '', start TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'planned');`);

const cache = new Map();
const q = s => cache.get(s) || cache.set(s, db.prepare(s)).get(s);
const all = (s, ...a) => q(s).all(...a), one = (s, ...a) => q(s).get(...a), run = (s, ...a) => q(s).run(...a);
function tx(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

const DAY = 864e5;
const TYPES = { flat: 'Квартира', house: 'Дом', land: 'Участок' };
const STATUS = { active: 'В продаже', deposit: 'Задаток', sold: 'Продан', off: 'Снят с продажи' };
class Fail extends Error { constructor(code, msg, extra) { super(msg); this.code = code; this.extra = extra; } }
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const digits = s => String(s || '').replace(/\D/g, '').slice(-9); // последние 9 цифр: +996 700.. и 0700.. совпадут
const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9ңөү]/g, '');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function hashPass(p) { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(p, salt, 64).toString('hex'); }
function checkPass(p, h) { const [salt, k] = h.split(':'); return crypto.timingSafeEqual(crypto.scryptSync(p, salt, 64), Buffer.from(k, 'hex')); }
const DUMMY = hashPass(crypto.randomBytes(9).toString('hex'));
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
function num(v, name, min, max, int) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) throw new Fail(400, `Проверьте поле «${name}»`);
  return n;
}
const need = (v, msg) => { if (v == null || v === '') throw new Fail(400, msg); return v; };
function password(p) { p = String(p ?? ''); if (p.length < 8 || p.length > 200) throw new Fail(400, 'Пароль должен быть не короче 8 символов'); return p; }

const cookie = (v, age, secure = HTTPS) => `sid${PORT}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
function openSession(res, id, secure) {
  const t = crypto.randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires<?', Date.now());
  run('INSERT INTO sessions VALUES(?,?,?)', sha(t), id, Date.now() + 14 * DAY);
  res.setHeader('Set-Cookie', cookie(t, 14 * 86400, secure || HTTPS));
}
const sid = req => (new RegExp(`(?:^|;\\s*)sid${PORT}=([a-f0-9]{64})`).exec(req.headers.cookie || '') || [])[1];
function auth(req) {
  const t = sid(req);
  return t ? one('SELECT u.id,u.name,u.login,u.phone,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1', sha(t), Date.now()) : undefined;
}
// Через туннель Cloudflare все приходят с этого компьютера, настоящий адрес лежит в заголовке. Верим ему только от своего компьютера.
const viaTunnel = req => /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress || '') && !!req.headers['cf-connecting-ip'];
const ipOf = req => viaTunnel(req) ? String(req.headers['cf-connecting-ip']).slice(0, 60) : req.socket.remoteAddress;
const fails = new Map();
function throttle(key, max = 8) {
  const f = fails.get(key);
  if (f && f.until > Date.now() && f.n >= max) throw new Fail(429, 'Слишком много попыток. Подождите 15 минут');
  if (fails.size > 5000) fails.clear();
}
function failed(key) { const f = fails.get(key); fails.set(key, f && f.until > Date.now() ? { n: f.n + 1, until: f.until } : { n: 1, until: Date.now() + 15 * 6e4 }); }

const mine = (u, o) => u.role === 'admin' || o.agent_id === u.id;
function getObj(id) { return one('SELECT * FROM objects WHERE id=?', id) || (() => { throw new Fail(404, 'Объект не найден'); })(); }
function ownObj(u, id) { const o = getObj(id); if (!mine(u, o)) throw new Fail(403, 'Менять объект может только его агент или администратор'); return o; }
function view(u, o, ph, vd) {
  const { owner_name, owner_phone, ...r } = o; // контакты собственника отдаются только через /owner
  return { ...r, photos: ph || all('SELECT id FROM photos WHERE object_id=? ORDER BY id', o.id).map(p => p.id), videos: vd || all('SELECT id,state FROM videos WHERE object_id=? ORDER BY id', o.id), can: mine(u, o) };
}
const log = (u, id, what) => run('INSERT INTO history(object_id,user_id,what,at) VALUES(?,?,?,?)', id, u.id, what, Date.now());
const money = n => String(n).replace(/\B(?=(\d{3})+$)/g, ' ') + ' ' + config.currency;

function readObj(b) {
  if (!Object.hasOwn(TYPES, b.type)) throw new Fail(400, 'Выберите тип объекта');
  const flat = b.type === 'flat', land = b.type === 'land';
  const o = {
    type: b.type, address: need(str(b.address), 'Укажите адрес'), district: str(b.district, 80),
    lat: need(num(b.lat, 'Точка на карте', -90, 90), 'Поставьте точку на карте'), lng: need(num(b.lng, 'Точка на карте', -180, 180), 'Поставьте точку на карте'),
    price: need(num(b.price, 'Цена', 1, 1e9, true), 'Укажите цену'),
    rooms: land ? null : num(b.rooms, 'Комнаты', 1, 50, true), area: land ? null : num(b.area, 'Площадь', 1, 1e5),
    land: flat ? null : num(b.land, 'Участок, соток', 0.1, 1e5),
    floor: flat ? num(b.floor, 'Этаж', -2, 200, true) : null, floors: land ? null : num(b.floors, 'Этажей', 1, 200, true),
    condition: land ? '' : str(b.condition, 60), documents: str(b.documents, 60), utilities: flat ? '' : str(b.utilities, 200),
    description: str(b.description, 4000), note: str(b.note, 2000), owner_name: str(b.owner_name, 100), owner_phone: str(b.owner_phone, 40)
  };
  if (!land) need(o.area, 'Укажите площадь');
  if (!flat) need(o.land, 'Укажите площадь участка в сотках');
  if (flat) need(o.rooms, 'Укажите количество комнат');
  if (o.floor && o.floors && o.floor > o.floors) throw new Fail(400, 'Этаж больше, чем этажей в доме');
  return o;
}
function duplicates(o, skip = 0) {
  const ph = digits(o.owner_phone), ad = norm(o.address);
  return all("SELECT o.id,o.type,o.address,o.owner_phone,o.rooms,o.area,o.floor,o.status,u.name agent FROM objects o JOIN users u ON u.id=o.agent_id WHERE o.id<>?", skip).flatMap(x => {
    const phone = ph.length >= 9 && digits(x.owner_phone) === ph;
    const same = ad.length > 5 && norm(x.address) === ad && x.type === o.type && (o.type !== 'flat' || (x.rooms === o.rooms && (x.floor == null || o.floor == null || x.floor === o.floor)));
    return phone || same ? [{ id: x.id, address: x.address, agent: x.agent, status: x.status, why: phone ? 'тот же телефон собственника' : 'тот же адрес' }] : [];
  }).slice(0, 5);
}
const FIELDS = ['type', 'address', 'district', 'lat', 'lng', 'price', 'rooms', 'area', 'land', 'floor', 'floors', 'condition', 'documents', 'utilities', 'description', 'note', 'owner_name', 'owner_phone'];
function insertObj(o, agent, demo = 0, status = 'active') {
  const t = Date.now();
  return Number(run(`INSERT INTO objects(${FIELDS.join()},agent_id,demo,status,created,updated,status_at) VALUES(${FIELDS.map(() => '?').join()},?,?,?,?,?,?)`, ...FIELDS.map(f => o[f]), agent, demo, status, t, t, t).lastInsertRowid);
}
function activeUser(id) { return one('SELECT id,name FROM users WHERE id=? AND active=1', Number(id) || 0) || (() => { throw new Fail(400, 'Сотрудник не найден или отключён'); })(); }
function unlink(files) { for (const f of files) fs.rmSync(path.join(PHOTOS, f.file), { force: true }); }
const vpath = (file, ext) => path.join(VIDEOS, file + ext);
function unlinkVideos(list) { for (const v of list) for (const e of ['.src', '.mp4', '.jpg']) try { fs.rmSync(vpath(v.file, e), { force: true }); } catch { } } // занятый файл уберёт convert()

// Видео переводится в MP4 (H.264), который открывается везде. Метаданные, включая GPS съёмки, стираются.
const ff = args => new Promise(ok => { let err = ''; const p = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); p.stderr.on('data', d => { err = (err + d).slice(-8000); }); p.on('error', e => ok({ code: -1, err: e.message })); p.on('close', code => ok({ code, err })); });
async function convert(v) {
  const src = vpath(v.file, '.src'), mp4 = vpath(v.file, '.mp4'), fd = fs.openSync(src), head = Buffer.alloc(12); fs.readSync(fd, head, 0, 12, 0); fs.closeSync(fd);
  const input = ['-protocol_whitelist', 'file', '-f', videoKind(head), '-i', src];
  const hdr = /arib-std-b67|smpte2084/.test((await ff(input)).err);
  const size = "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p";
  const enc = vf => ff([...input, '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1', '-vf', vf, '-fpsmax', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-c:a', 'aac', '-ac', '2', '-b:a', '128k', '-movflags', '+faststart', '-f', 'mp4', mp4]);
  let r = hdr ? await enc('zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,' + size) : { code: 1 };
  if (r.code) r = await enc(size);
  if (!r.code) r = await ff(['-i', mp4, '-frames:v', '1', '-q:v', '4', '-f', 'image2', '-update', '1', vpath(v.file, '.jpg')]);
  if (r.code) console.error('Видео не обработано:', r.err.slice(-400));
  return !r.code;
}
const videoKind = b => b.toString('latin1', 4, 8) === 'ftyp' ? 'mov' : b.readUInt32BE(0) === 0x1a45dfa3 ? 'matroska' : '';
let queue = Promise.resolve();
function enqueue(v) { // по одному, чтобы не загружать компьютер
  queue = queue.then(async () => {
    if (!one('SELECT 1 FROM videos WHERE id=?', v.id)) return unlinkVideos([v]);
    let ok = false; try { ok = await convert(v); } catch (e) { console.error(e.message); }
    const r = run('UPDATE videos SET state=? WHERE id=?', ok ? 'ready' : 'failed', v.id);
    if (!ok || !r.changes) unlinkVideos([v]); else fs.rmSync(vpath(v.file, '.src'), { force: true });
  }).catch(e => console.error(e));
}

function readUser(b, old) {
  const u = { name: need(str(b.name, 80), 'Укажите имя'), login: need(str(b.login, 60).toLowerCase(), 'Укажите логин'), phone: str(b.phone, 40), role: b.role === 'admin' ? 'admin' : 'agent' };
  if (one('SELECT 1 FROM users WHERE login=? AND id<>?', u.login, old ? old.id : 0)) throw new Fail(409, 'Такой логин уже есть');
  return u;
}
async function geo(url) {
  let r; try { r = await fetch(url, { headers: { 'User-Agent': 'realty-site/1.0' }, signal: AbortSignal.timeout(8000) }); } catch { throw new Fail(502, 'Поиск адреса сейчас недоступен. Поставьте точку на карте'); }
  if (!r.ok) throw new Fail(502, 'Поиск адреса сейчас недоступен. Поставьте точку на карте');
  return ((await r.json()).features || []).map(f => {
    const p = f.properties, street = [p.street || (p.type === 'street' ? p.name : ''), p.housenumber].filter(Boolean).join(', ');
    return { address: street || p.name || p.district || '', name: p.name && p.name !== p.street ? p.name : '', district: p.locality || p.district || '', city: p.city || p.county || '', lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
  }).filter(x => x.address);
}
const mask = (u, s) => ({ ...s, can: u.role === 'admin' || s.agent_id === u.id, client: u.role === 'admin' || s.agent_id === u.id ? s.client : '', client_phone: u.role === 'admin' || s.agent_id === u.id ? s.client_phone : '', note: u.role === 'admin' || s.agent_id === u.id ? s.note : '' });

// Маршруты: [метод, шаблон, доступ, обработчик]
const routes = [];
const on = (m, p, access, fn) => routes.push([m, new RegExp('^' + p.replace(/:id/g, '(\\d+)') + '$'), access, fn]);

on('GET', '/api/state', 'open', c => ({ setup: !one('SELECT 1 FROM users'), user: c.user || null, config, team: c.user ? all('SELECT id,name,phone,active FROM users ORDER BY name') : [] }));
on('POST', '/api/setup', 'open', c => {
  if (one('SELECT 1 FROM users')) throw new Fail(403, 'Администратор уже создан');
  if (setupCode && c.body.code !== setupCode) throw new Fail(403, 'Неверный код из окна сервера');
  const u = readUser({ ...c.body, role: 'admin' }), p = password(c.body.password);
  const id = tx(() => {
    const id = Number(run('INSERT INTO users(name,login,phone,role,hash,created) VALUES(?,?,?,?,?,?)', u.name, u.login, u.phone, 'admin', hashPass(p), Date.now()).lastInsertRowid);
    if (c.body.demo) for (const d of require('./demo.js')) insertObj({ ...readObj({ ...d, description: 'Пример объекта. Данные вымышлены.', owner_name: 'Пример', owner_phone: '' }) }, id, 1, d.status);
    return id;
  });
  openSession(c.res, id); return {};
});
on('POST', '/api/login', 'open', c => {
  const login = str(c.body.login, 60).toLowerCase(), ip = ipOf(c.req), key = login + '|' + ip, from = 'ip|' + ip;
  throttle(key); throttle(from, 40);
  const u = one('SELECT * FROM users WHERE login=?', login);
  if (!checkPass(String(c.body.password ?? '').slice(0, 200), u ? u.hash : DUMMY) || !u || !u.active) { failed(key); failed(from); throw new Fail(401, 'Неверный логин или пароль'); }
  fails.delete(key); openSession(c.res, u.id, viaTunnel(c.req)); return {};
});
on('POST', '/api/logout', 'user', c => { run('DELETE FROM sessions WHERE token=?', sha(sid(c.req))); c.res.setHeader('Set-Cookie', cookie('', 0)); return {}; });
on('POST', '/api/password', 'user', c => {
  if (!checkPass(String(c.body.old ?? '').slice(0, 200), one('SELECT hash FROM users WHERE id=?', c.user.id).hash)) throw new Fail(400, 'Текущий пароль неверный');
  run('UPDATE users SET hash=? WHERE id=?', hashPass(password(c.body.password)), c.user.id);
  run('DELETE FROM sessions WHERE user_id=? AND token<>?', c.user.id, sha(sid(c.req))); return {};
});

on('GET', '/api/objects', 'user', c => {
  const ph = new Map(); for (const p of all('SELECT id,object_id FROM photos ORDER BY id')) ph.has(p.object_id) ? ph.get(p.object_id).push(p.id) : ph.set(p.object_id, [p.id]);
  const vd = new Map(); for (const { object_id, ...v } of all('SELECT id,object_id,state FROM videos ORDER BY id')) vd.has(object_id) ? vd.get(object_id).push(v) : vd.set(object_id, [v]);
  return all('SELECT * FROM objects ORDER BY created DESC,id DESC').map(o => view(c.user, o, ph.get(o.id) || [], vd.get(o.id) || []));
});
on('GET', '/api/objects/:id', 'user', c => view(c.user, getObj(c.id)));
on('GET', '/api/objects/:id/history', 'user', c => { getObj(c.id); return all('SELECT h.what,h.at,u.name FROM history h JOIN users u ON u.id=h.user_id WHERE object_id=? ORDER BY h.id DESC LIMIT 50', c.id); });
on('GET', '/api/objects/:id/owner', 'user', c => {
  const o = getObj(c.id);
  if (!mine(c.user, o)) throw new Fail(403, 'Контакт собственника видят только агент объекта и администратор');
  run('INSERT INTO owner_views(object_id,user_id,at) VALUES(?,?,?)', o.id, c.user.id, Date.now());
  return { owner_name: o.owner_name, owner_phone: o.owner_phone };
});
on('POST', '/api/objects', 'user', c => {
  const o = readObj(c.body), d = c.body.force ? [] : duplicates(o);
  if (d.length) throw new Fail(409, 'Похоже, такой объект уже есть', { duplicates: d });
  const agent = c.user.role === 'admin' && c.body.agent_id ? activeUser(c.body.agent_id).id : c.user.id;
  const id = tx(() => { const id = insertObj(o, agent); log(c.user, id, 'Объект добавлен, цена ' + money(o.price)); return id; });
  return view(c.user, getObj(id));
});
on('PUT', '/api/objects/:id', 'user', c => {
  const old = ownObj(c.user, c.id), o = readObj(c.body);
  const changed = digits(o.owner_phone) !== digits(old.owner_phone) || norm(o.address) !== norm(old.address);
  const d = c.body.force || !changed ? [] : duplicates(o, old.id);
  if (d.length) throw new Fail(409, 'Похоже, такой объект уже есть', { duplicates: d });
  const agent = c.user.role === 'admin' && c.body.agent_id && +c.body.agent_id !== old.agent_id ? activeUser(c.body.agent_id) : null;
  tx(() => {
    run(`UPDATE objects SET ${FIELDS.map(f => f + '=?').join()},agent_id=?,updated=? WHERE id=?`, ...FIELDS.map(f => o[f]), agent ? agent.id : old.agent_id, Date.now(), old.id);
    if (o.price !== old.price) log(c.user, old.id, `Цена: ${money(old.price)} → ${money(o.price)}`);
    if (agent) log(c.user, old.id, 'Объект передан: ' + agent.name);
  });
  return view(c.user, getObj(old.id));
});
on('POST', '/api/objects/:id/status', 'user', c => {
  const o = ownObj(c.user, c.id), s = c.body.status;
  if (!Object.hasOwn(STATUS, s)) throw new Fail(400, 'Неизвестный статус');
  if (s !== o.status) tx(() => { const t = Date.now(); run('UPDATE objects SET status=?,status_at=?,updated=? WHERE id=?', s, t, t, o.id); log(c.user, o.id, `Статус: ${STATUS[o.status]} → ${STATUS[s]}`); });
  return view(c.user, getObj(o.id));
});
on('DELETE', '/api/objects/:id', 'admin', c => { getObj(c.id); const f = all('SELECT file FROM photos WHERE object_id=?', c.id), v = all('SELECT file FROM videos WHERE object_id=?', c.id); run('DELETE FROM objects WHERE id=?', c.id); unlink(f); unlinkVideos(v); return {}; });
on('DELETE', '/api/demo', 'admin', () => { const f = all('SELECT file FROM photos WHERE object_id IN (SELECT id FROM objects WHERE demo=1)'); const v = all('SELECT file FROM videos WHERE object_id IN (SELECT id FROM objects WHERE demo=1)'), r = run('DELETE FROM objects WHERE demo=1'); unlink(f); unlinkVideos(v); return { deleted: Number(r.changes) }; });
on('POST', '/api/objects/:id/photos', 'user', c => {
  const o = ownObj(c.user, c.id), b = c.raw;
  if (!(b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)) throw new Fail(400, 'Нужно фото в формате JPEG');
  if (one('SELECT count(*) n FROM photos WHERE object_id=?', o.id).n >= 30) throw new Fail(400, 'Не больше 30 фото на объект');
  const file = crypto.randomUUID() + '.jpg'; fs.writeFileSync(path.join(PHOTOS, file), b);
  return { id: Number(run('INSERT INTO photos(object_id,file) VALUES(?,?)', o.id, file).lastInsertRowid) };
});
on('DELETE', '/api/photos/:id', 'user', c => {
  const p = one('SELECT * FROM photos WHERE id=?', c.id); if (!p) throw new Fail(404, 'Фото не найдено');
  ownObj(c.user, p.object_id); run('DELETE FROM photos WHERE id=?', p.id); unlink([p]); return {};
});
on('POST', '/api/objects/:id/videos', 'user', async c => {
  const o = ownObj(c.user, c.id);
  if (!hasFfmpeg) throw new Fail(503, 'На сервере не установлен ffmpeg, видео добавить нельзя');
  if (one('SELECT count(*) n FROM videos WHERE object_id=?', o.id).n >= VIDEO_COUNT) throw new Fail(400, `Не больше ${VIDEO_COUNT} видео на объект`);
  if (Number(c.req.headers['content-length']) > VIDEO_MAX) throw new Fail(413, 'Видео больше 500 МБ');
  const file = crypto.randomUUID(), src = vpath(file, '.src'); let n = 0, id;
  try {
    await pipeline(c.req, async function* (s) { let first = true; for await (const d of s) { if (first && !(d.length >= 12 && videoKind(d))) throw new Fail(400, 'Нужно видео MP4, MOV или WebM'); first = false; if ((n += d.length) > VIDEO_MAX) throw new Fail(413, 'Видео больше 500 МБ'); yield d; } }, fs.createWriteStream(src));
    if (!n) throw new Fail(400, 'Пустой файл');
    id = Number(run('INSERT INTO videos(object_id,file) VALUES(?,?)', o.id, file).lastInsertRowid);
  } catch (e) { fs.rmSync(src, { force: true }); throw e; }
  enqueue({ id, file }); return { id, state: 'processing' };
});
on('DELETE', '/api/videos/:id', 'user', c => {
  const v = one('SELECT * FROM videos WHERE id=?', c.id); if (!v) throw new Fail(404, 'Видео не найдено');
  ownObj(c.user, v.object_id); run('DELETE FROM videos WHERE id=?', v.id); unlinkVideos([v]); return {};
});
on('GET', '/video/:id(/poster)?', 'user', c => sendVideo(c.req, c.res, one("SELECT file FROM videos WHERE id=? AND state='ready'", c.id), c.url.pathname.endsWith('/poster')));
on('GET', '/photo/:id', 'user', c => { const p = one('SELECT file FROM photos WHERE id=?', c.id); if (!p) throw new Fail(404, 'Фото не найдено'); sendPhoto(c.res, p.file); });

on('GET', '/api/collections', 'user', c => all('SELECT c.*,u.name agent FROM collections c JOIN users u ON u.id=c.agent_id WHERE c.agent_id=? OR ? ORDER BY c.id DESC', c.user.id, c.user.role === 'admin' ? 1 : 0)
  .map(x => ({ ...x, items: all('SELECT object_id id FROM collection_items WHERE collection_id=?', x.id).map(i => i.id) })));
on('POST', '/api/collections', 'user', c => {
  const ids = [...new Set((Array.isArray(c.body.items) ? c.body.items : []).map(Number))];
  if (!ids.length || ids.length > 50) throw new Fail(400, 'Выберите от 1 до 50 объектов');
  const client = need(str(c.body.client, 80), 'Напишите, для кого подборка'), token = crypto.randomBytes(16).toString('hex');
  for (const i of ids) getObj(i);
  tx(() => { const id = run('INSERT INTO collections(token,client,agent_id,created,expires) VALUES(?,?,?,?,?)', token, client, c.user.id, Date.now(), Date.now() + 30 * DAY).lastInsertRowid; for (const i of ids) run('INSERT INTO collection_items VALUES(?,?)', id, i); });
  return { token };
});
on('DELETE', '/api/collections/:id', 'user', c => { const r = run('DELETE FROM collections WHERE id=? AND (agent_id=? OR ?)', c.id, c.user.id, c.user.role === 'admin' ? 1 : 0); if (!r.changes) throw new Fail(404, 'Подборка не найдена'); return {}; });

on('GET', '/api/showings', 'user', c => all('SELECT s.*,u.name agent,o.address,o.type,o.agent_id object_agent FROM showings s JOIN users u ON u.id=s.agent_id JOIN objects o ON o.id=s.object_id WHERE ? OR s.agent_id=? OR o.agent_id=? ORDER BY s.start', c.user.role === 'admin' ? 1 : 0, c.user.id, c.user.id).map(s => mask(c.user, s)));
function readShow(b) {
  const start = String(b.start || '');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(start) || isNaN(Date.parse(start))) throw new Fail(400, 'Укажите дату и время');
  return [need(str(b.client, 80), 'Укажите имя клиента'), str(b.client_phone, 40), start, str(b.note, 1000)];
}
const SHOW = ['planned', 'done', 'cancelled'];
on('POST', '/api/showings', 'user', c => {
  const o = getObj(Number(c.body.object_id) || 0), s = readShow(c.body);
  if (o.status === 'sold' || o.status === 'off') throw new Fail(400, 'Объект не в продаже');
  const busy = one("SELECT u.name FROM showings s JOIN users u ON u.id=s.agent_id WHERE s.object_id=? AND s.start=? AND s.status='planned'", o.id, s[2]);
  if (busy) throw new Fail(409, `На это время уже записан показ (${busy.name})`);
  return { id: Number(run('INSERT INTO showings(client,client_phone,start,note,object_id,agent_id) VALUES(?,?,?,?,?,?)', ...s, o.id, c.user.id).lastInsertRowid) };
});
on('PUT', '/api/showings/:id', 'user', c => {
  const s = one('SELECT * FROM showings WHERE id=?', c.id);
  if (!s) throw new Fail(404, 'Показ не найден');
  if (c.user.role !== 'admin' && s.agent_id !== c.user.id) throw new Fail(403, 'Это показ другого агента');
  const m = { ...s, ...c.body }; if (!SHOW.includes(m.status)) throw new Fail(400, 'Неизвестный статус');
  run('UPDATE showings SET client=?,client_phone=?,start=?,note=?,status=? WHERE id=?', ...readShow(m), m.status, s.id); return {};
});

on('GET', '/api/users', 'admin', () => all('SELECT id,name,login,phone,role,active,(SELECT count(*) FROM objects WHERE agent_id=users.id) objects FROM users ORDER BY active DESC,name'));
on('POST', '/api/users', 'admin', c => { const u = readUser(c.body); return { id: Number(run('INSERT INTO users(name,login,phone,role,hash,created) VALUES(?,?,?,?,?,?)', u.name, u.login, u.phone, u.role, hashPass(password(c.body.password)), Date.now()).lastInsertRowid) }; });
on('PUT', '/api/users/:id', 'admin', c => {
  const old = one('SELECT * FROM users WHERE id=?', c.id); if (!old) throw new Fail(404, 'Сотрудник не найден');
  const u = readUser(c.body, old), active = c.body.active === false ? 0 : 1;
  if (old.id === c.user.id && (!active || u.role !== 'admin')) throw new Fail(400, 'Нельзя отключить себя или снять с себя права администратора');
  const pass = c.body.password ? hashPass(password(c.body.password)) : old.hash;
  const to = c.body.transfer ? activeUser(c.body.transfer) : null;
  if (to && to.id === old.id) throw new Fail(400, 'Выберите другого сотрудника');
  tx(() => {
    run('UPDATE users SET name=?,login=?,phone=?,role=?,active=?,hash=? WHERE id=?', u.name, u.login, u.phone, u.role, active, pass, old.id);
    if (!active || (c.body.password && old.id !== c.user.id)) run('DELETE FROM sessions WHERE user_id=?', old.id);
    if (to) { for (const o of all('SELECT id FROM objects WHERE agent_id=?', old.id)) log(c.user, o.id, 'Объект передан: ' + to.name); run('UPDATE objects SET agent_id=? WHERE agent_id=?', to.id, old.id); }
  }); return {};
});
on('GET', '/api/stats', 'admin', c => {
  const days = Math.min(3650, Math.max(1, Number(c.url.searchParams.get('days')) || 30)), from = Date.now() - days * DAY;
  const d = new Date(from), p = n => String(n).padStart(2, '0'), local = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  return {
    agents: all(`SELECT u.id,u.name,u.active,
      (SELECT count(*) FROM objects WHERE agent_id=u.id AND demo=0 AND created>=?) added,
      (SELECT count(*) FROM showings WHERE agent_id=u.id AND status='done' AND start>=?) shown,
      (SELECT count(*) FROM collections WHERE agent_id=u.id AND created>=?) sent,
      (SELECT count(*) FROM objects WHERE agent_id=u.id AND demo=0 AND status='sold' AND status_at>=?) sold,
      (SELECT coalesce(sum(price),0) FROM objects WHERE agent_id=u.id AND demo=0 AND status='sold' AND status_at>=?) sum,
      (SELECT count(*) FROM objects WHERE agent_id=u.id AND demo=0 AND status='active') now
      FROM users u ORDER BY sold DESC,shown DESC,added DESC,name`, from, local, from, from, from),
    views: all('SELECT v.at,u.name,o.id object_id,o.address FROM owner_views v JOIN users u ON u.id=v.user_id JOIN objects o ON o.id=v.object_id ORDER BY v.id DESC LIMIT 50')
  };
});

// exact: найден именно этот дом. near: улица, район или соседний дом
const findAddress = require('./address.js')(JSON.parse(fs.readFileSync(path.join(__dirname, 'addresses.json'), 'utf8')), config.center, config.city);
on('GET', '/api/geocode', 'user', c => { const t = str(c.url.searchParams.get('q'), 150); return t.length < 3 ? [] : findAddress(t); });
on('GET', '/api/reverse', 'user', c => {
  const g = k => need(num(c.url.searchParams.get(k), 'Точка', -180, 180), 'Нет точки');
  return geo(`https://photon.komoot.io/reverse?limit=1&radius=0.2&lat=${g('lat')}&lon=${g('lng')}`);
});

// Страница для клиента: без точного адреса, координат, собственника и служебной заметки
const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? b : c;
function facts(o) {
  return [['Комнат', o.rooms], ['Площадь', o.area && o.area + ' м²'], ['Участок', o.land && o.land + ' ' + (Number.isInteger(o.land) ? plural(o.land, 'сотка', 'сотки', 'соток') : 'сотки')], ['Этаж', o.floor && o.floor + (o.floors ? ' из ' + o.floors : '')], ['Этажей', !o.floor && o.floors], ['Ремонт', o.condition], ['Документы', o.documents], ['Коммуникации', o.utilities]].filter(f => f[1]);
}
function clientPage(req, res, token) {
  const c = one('SELECT c.*,u.name agent,u.phone FROM collections c JOIN users u ON u.id=c.agent_id WHERE token=? AND expires>?', token, linkFrom());
  const items = c ? all("SELECT o.* FROM collection_items i JOIN objects o ON o.id=i.object_id WHERE i.collection_id=? AND o.status IN('active','deposit') ORDER BY o.price", c.id) : [];
  const phone = c && c.phone || config.phone || '', call = phone.replace(/[^\d+]/g, ''); let wa = phone.replace(/\D/g, ''); if (/^0\d{9}$/.test(wa)) wa = '996' + wa.slice(1);
  const waLink = t => `https://wa.me/${wa}?text=${encodeURIComponent(t)}`, hasWa = wa.length > 9, base = '/p/' + token, insta = String(config.instagram || '').replace(/^@/, '');
  const logo = `<img class="logo" src="/brand/logo.svg" width="344" height="106" alt="${esc(config.name)}">`, mark = '<img class="bigmark" src="/brand/mark.svg" alt="">';
  for (const o of items) { o.ph = all('SELECT id FROM photos WHERE object_id=? ORDER BY id', o.id); o.vd = all("SELECT id FROM videos WHERE object_id=? AND state='ready' ORDER BY id", o.id); }
  const n = items.length, cover = items.find(o => o.ph.length), count = `${n} ${plural(n, 'вариант', 'варианта', 'вариантов')}`;
  const title = !c ? 'Подборка больше недоступна' : n ? (n === 1 ? 'Вариант' : count) + ' для вас' : 'Эти варианты уже проданы';
  const lead = !c ? 'Срок ссылки истёк или агент её закрыл. Попросите у агента новую.' : n ? `${n > 1 ? `От ${money(items[0].price)} до ${money(items[n - 1].price)}` : money(items[0].price)}, ${esc(config.city)}. Подборку составил ваш агент, ${esc(c.agent)}.` : 'Напишите агенту, и он подберёт новые.';
  const acts = (call ? `<a class="btn" href="tel:${esc(call)}">Позвонить</a>` : '') + (hasWa ? `<a class="btn fill" href="${waLink('Здравствуйте! Пишу по вашей подборке недвижимости.')}" rel="noreferrer">WhatsApp</a>` : '');
  const body = `<main><section class="dark hero${cover ? '' : ' solo'}"><div class="txt">${logo}<h1>${title}</h1><p>${lead}</p></div>${cover ? `<div class="pic"><img src="${base}/photo/${cover.ph[0].id}" alt=""></div>` : mark}</section>
${n ? `<div class="items">${items.map(o => { const k = o.ph.length + o.vd.length; return `<article class="item${k ? '' : ' nopic'}">${k ? `<div class="gal${k > 1 ? ' many' : ''}" tabindex="0" role="group" aria-label="Фото и видео объекта №${o.id}">${o.ph.map(p => `<img src="${base}/photo/${p.id}" alt="Фото объекта №${o.id}" loading="lazy">`).join('')}${o.vd.map(v => `<video controls playsinline preload="none" poster="${base}/video/${v.id}/poster" src="${base}/video/${v.id}"></video>`).join('')}</div>` : ''}
<div class="info">${o.status === 'deposit' ? '<span class="dep">Внесён задаток</span>' : ''}<p class="price">${money(o.price)}</p><h2>${TYPES[o.type]}${o.district ? ', ' + esc(o.district) : ''}</h2><dl class="facts">${facts(o).map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}<div><dt>Номер объекта</dt><dd>${o.id}</dd></div></dl>${o.description ? `<p class="pre">${esc(o.description)}</p>` : ''}${hasWa ? `<a class="btn fill" rel="noreferrer" href="${waLink(`Здравствуйте! Интересует объект №${o.id}: ${TYPES[o.type].toLowerCase()}${o.district ? ', ' + o.district : ''}, ${money(o.price)}. Можно посмотреть?`)}">Хочу посмотреть</a>` : ''}</div></article>`; }).join('')}</div>` : ''}</main>
<footer class="dark foot">${n ? mark : ''}${c ? `<h2>${n ? 'Понравился вариант? Договоримся о показе.' : 'Подберём другие варианты.'}</h2><div><p>${esc(c.agent)}</p>${phone ? `<p>${esc(phone)}</p>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}` : ''}<div class="end">${logo}${insta ? `<a href="https://instagram.com/${encodeURIComponent(insta)}" rel="noreferrer">Instagram: @${esc(insta)}</a>` : ''}</div></footer>${n && acts ? `<nav class="bar" aria-label="Связаться с агентом">${acts}</nav>` : ''}`;
  const origin = `${HTTPS ? 'https' : 'http'}://${/^[\w.:-]+$/.test(req.headers.host || '') ? req.headers.host : 'localhost'}`;
  res.writeHead(c ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  res.end(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="#2a3b36"><title>${title}. ${esc(config.name)}</title><meta property="og:title" content="${title}. ${esc(config.name)}"><meta property="og:description" content="Подборка недвижимости, ${esc(config.city)}"><meta property="og:image" content="${origin}/brand/share.jpg"><link rel="icon" href="/brand/icon.svg"><link rel="stylesheet" href="/client.css"></head><body${n && acts ? ' class="hasbar"' : ''}>${body}</body></html>`);
}
function sendPhoto(res, file) {
  const f = path.join(PHOTOS, file); if (!fs.existsSync(f)) throw new Fail(404, 'Фото не найдено');
  res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' }); fs.createReadStream(f).pipe(res);
}
function sendVideo(req, res, v, poster) {
  const f = v && vpath(v.file, poster ? '.jpg' : '.mp4'); if (!f || !fs.existsSync(f)) throw new Fail(404, 'Видео не найдено');
  const size = fs.statSync(f).size, h = { 'Content-Type': poster ? 'image/jpeg' : 'video/mp4', 'Cache-Control': 'private, max-age=3600', 'Accept-Ranges': 'bytes' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let a = 0, b = size - 1; // перемотка; без этого iPhone не играет видео
  if (m && (m[1] || m[2])) {
    if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]); } else a = Math.max(0, size - +m[2]);
    if (a > b) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); return res.end(); }
    h['Content-Range'] = `bytes ${a}-${b}/${size}`;
  }
  res.writeHead(h['Content-Range'] ? 206 : 200, { ...h, 'Content-Length': b - a + 1 }); pipeline(fs.createReadStream(f, { start: a, end: b }), res).catch(() => { });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8' };
function statics(res, p) {
  const f = path.join(PUB, p === '/' ? 'index.html' : p);
  if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) throw new Fail(404, 'Страница не найдена');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': p.startsWith('/vendor/') ? 'public, max-age=604800' : 'no-cache' }); fs.createReadStream(f).pipe(res);
}
function readBody(req, max) {
  return new Promise((ok, no) => { const a = []; let n = 0; req.on('data', d => { n += d.length; if (n > max) { no(new Fail(413, 'Файл слишком большой')); req.resume(); a.length = 0; } else a.push(d); }); req.on('end', () => ok(Buffer.concat(a))); req.on('error', no); });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tiles.openfreemap.org; connect-src 'self' https://tiles.openfreemap.org; worker-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
    let m;
    if (p.startsWith('/p/') && !config.clientLinks && !auth(req)) { res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' }); return res.end(); }
    if (req.method === 'GET' && (m = /^\/p\/([a-f0-9]{32})$/.exec(p))) return clientPage(req, res, m[1]);
    if (req.method === 'GET' && (m = /^\/p\/([a-f0-9]{32})\/photo\/(\d+)$/.exec(p))) {
      const f = one("SELECT p.file FROM photos p JOIN collection_items i ON i.object_id=p.object_id JOIN collections c ON c.id=i.collection_id JOIN objects o ON o.id=p.object_id WHERE c.token=? AND c.expires>? AND p.id=? AND o.status IN('active','deposit')", m[1], linkFrom(), +m[2]);
      if (!f) throw new Fail(404, 'Фото не найдено'); return sendPhoto(res, f.file);
    }
    if (req.method === 'GET' && (m = /^\/p\/([a-f0-9]{32})\/video\/(\d+)(\/poster)?$/.exec(p)))
      return sendVideo(req, res, one("SELECT v.file FROM videos v JOIN collection_items i ON i.object_id=v.object_id JOIN collections c ON c.id=i.collection_id JOIN objects o ON o.id=v.object_id WHERE c.token=? AND c.expires>? AND v.id=? AND v.state='ready' AND o.status IN('active','deposit')", m[1], linkFrom(), +m[2]), !!m[3]);
    for (const [method, re, access, fn] of routes) {
      if (method !== req.method || !(m = re.exec(p))) continue;
      const user = auth(req);
      if (access !== 'open' && !user) throw new Fail(401, 'Войдите в систему');
      if (access === 'admin' && user.role !== 'admin') throw new Fail(403, 'Доступно только администратору');
      const c = { req, res, url, user, id: +m[1], body: {} };
      if (method !== 'GET') {
        if (req.headers['x-app'] !== '1') throw new Fail(403, 'Запрос отклонён'); // чужой сайт не может добавить этот заголовок
        const photo = p.endsWith('/photos'), video = p.endsWith('/videos'); if (!video) c.raw = await readBody(req, photo ? 8e6 : 2e5);
        if (!photo && !video && c.raw.length) { try { c.body = JSON.parse(c.raw); } catch { } if (!c.body || typeof c.body !== 'object') throw new Fail(400, 'Неверный запрос'); }
      }
      const out = await fn(c);
      if (out !== undefined) { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(out)); }
      return;
    }
    if (req.method !== 'GET') throw new Fail(404, 'Не найдено');
    statics(res, p);
  } catch (e) {
    if (!(e instanceof Fail)) { if (e instanceof URIError) e = new Fail(400, 'Неверный адрес'); else console.error(e); }
    if (res.headersSent || res.destroyed) return res.destroy();
    if (!req.readableEnded) { req.resume(); res.setHeader('Connection', 'close'); }
    res.writeHead(e instanceof Fail ? e.code : 500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: e instanceof Fail ? e.message : 'Ошибка сервера', ...(e.extra || {}) }));
  }
});
server.requestTimeout = 60 * 6e4; // большое видео с телефона грузится долго
for (const v of all("SELECT id,file FROM videos WHERE state='processing'")) enqueue(v); // доделать после перезапуска
const local = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
const setupCode = !local && !one('SELECT 1 FROM users') ? crypto.randomBytes(4).toString('hex') : '';
server.listen(PORT, HOST, () => { console.log(`Сайт работает: http://localhost:${PORT}`); if (!local) for (const a of Object.values(require('node:os').networkInterfaces()).flat()) if (a.family === 'IPv4' && !a.internal) console.log(`С других устройств в этой сети: http://${a.address}:${PORT}`); if (setupCode) console.log('Код для создания администратора: ' + setupCode); });
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Сайт уже запущен. Откройте http://localhost:${PORT}` : e.message); process.exit(1); });
