'use strict';
const test = require('node:test'), assert = require('node:assert'), { spawn, spawnSync } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const PORT = 4399, B = 'http://127.0.0.1:' + PORT, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'realty-'));
let srv; const jar = {};
async function call(who, method, url, body, headers = { 'X-App': '1' }) {
  const raw = Buffer.isBuffer(body), r = await fetch(B + url, { method, headers: { ...headers, ...(jar[who] ? { Cookie: jar[who] } : {}) }, body: raw ? body : body && JSON.stringify(body) });
  const c = r.headers.get('set-cookie'); if (c && who) jar[who] = c.split(';')[0];
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { } return { s: r.status, j, t };
}
const flat = { type: 'flat', address: 'ул. Тестовая, 5', district: 'Анар', lat: 40.52, lng: 72.8, price: 50000, rooms: 2, area: 50, floor: 2, floors: 5, description: 'Светлая', note: 'СЕКРЕТ-ЗАМЕТКА', owner_name: 'ВЛАДЕЛЕЦ', owner_phone: '+996 700 111 222' };
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300)]);
test.before(async () => { srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT, DATA_DIR: dir, HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.once('data', r)); });
test.after(async () => { const e = new Promise(r => srv.once('exit', r)); srv.kill(); await e; fs.rmSync(dir, { recursive: true, force: true }); });

test('полный сценарий и права', async () => {
  assert.equal((await call('', 'GET', '/api/objects')).s, 401);
  assert.equal((await call('adm', 'POST', '/api/setup', { name: 'Админ', login: 'admin', password: 'test-pass-1', demo: true })).s, 200);
  assert.equal((await call('x', 'POST', '/api/setup', { name: 'Б', login: 'b', password: 'test-pass-1' })).s, 403);
  assert.equal((await call('adm', 'GET', '/api/objects')).j.length, 10);
  const ids = {};
  for (const l of ['a1', 'a2']) { ids[l] = (await call('adm', 'POST', '/api/users', { name: l, login: l, phone: '0555000001', password: 'test-pass-1' })).j.id; assert.equal((await call(l, 'POST', '/api/login', { login: l, password: 'test-pass-1' })).s, 200); }
  assert.equal((await call('a1', 'POST', '/api/objects', flat, {})).s, 403, 'запрос с чужого сайта');
  const o = (await call('a1', 'POST', '/api/objects', flat)).j; assert.ok(o.id);

  // контакты собственника
  assert.equal((await call('a1', 'GET', `/api/objects/${o.id}/owner`)).j.owner_phone, flat.owner_phone);
  assert.equal((await call('adm', 'GET', `/api/objects/${o.id}/owner`)).s, 200);
  assert.equal((await call('a2', 'GET', `/api/objects/${o.id}/owner`)).s, 403);
  for (const u of ['/api/objects', `/api/objects/${o.id}/history`, '/api/state', '/api/showings']) assert.doesNotMatch((await call('a2', 'GET', u)).t, /111 222|ВЛАДЕЛЕЦ/);
  // чужой агент ничего не меняет
  assert.equal((await call('a2', 'PUT', '/api/objects/' + o.id, flat)).s, 403);
  assert.equal((await call('a2', 'POST', `/api/objects/${o.id}/status`, { status: 'off' })).s, 403);
  assert.equal((await call('a2', 'POST', `/api/objects/${o.id}/photos`, jpg)).s, 403);
  for (const u of ['/api/users', '/api/stats']) assert.equal((await call('a2', 'GET', u)).s, 403);
  assert.equal((await call('a1', 'DELETE', '/api/objects/' + o.id)).s, 403);
  // дубли, в том числе телефон в другом формате
  const d = await call('a2', 'POST', '/api/objects', { ...flat, address: 'Другая', owner_phone: '0700111222' });
  assert.equal(d.s, 409); assert.equal(d.j.duplicates[0].id, o.id); assert.doesNotMatch(d.t, /ВЛАДЕЛЕЦ|700/);

  // подборка
  const ph = (await call('a1', 'POST', `/api/objects/${o.id}/photos`, jpg)).j.id;
  assert.equal((await call('a1', 'POST', `/api/objects/${o.id}/photos`, Buffer.alloc(300, 60))).s, 400);
  assert.equal((await call('', 'GET', '/photo/' + ph)).s, 401);
  const tok = (await call('a2', 'POST', '/api/collections', { client: 'ИМЯКЛИЕНТА', items: [o.id] })).j.token;
  // посторонний без входа не видит ни подборку, ни фото
  for (const u of ['', '/photo/' + ph]) { const r = await fetch(`${B}/p/${tok}${u}`, { redirect: 'manual' }); assert.equal(r.status, 302); assert.equal(await r.text(), ''); }
  let p = await call('a2', 'GET', '/p/' + tok);
  assert.equal(p.s, 200); assert.match(p.t, /50 000/); assert.doesNotMatch(p.t, /Тестовая|ВЛАДЕЛЕЦ|СЕКРЕТ|111 222|40\.52|ИМЯКЛИЕНТА/);
  assert.equal((await call('a2', 'GET', `/p/${tok}/photo/${ph}`)).s, 200);

  // видео: настоящий ролик с GPS-меткой, как у iPhone
  const src = path.join(dir, 'in.mov');
  spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=s=1920x1080:d=1', '-metadata', 'location=+40.5316+072.7948/', '-movflags', 'use_metadata_tags', src]);
  const mov = fs.readFileSync(src); assert.match(mov.toString('latin1'), /40\.5316/);
  assert.equal((await call('a2', 'POST', `/api/objects/${o.id}/videos`, mov)).s, 403);
  assert.equal((await call('a1', 'POST', `/api/objects/${o.id}/videos`, Buffer.alloc(500, 65))).s, 400);
  const v = (await call('a1', 'POST', `/api/objects/${o.id}/videos`, mov)).j; assert.equal(v.state, 'processing');
  let vs; for (let i = 0; i < 100; i++) { vs = (await call('a1', 'GET', '/api/objects/' + o.id)).j.videos[0].state; if (vs !== 'processing') break; await new Promise(r => setTimeout(r, 200)); } assert.equal(vs, 'ready');
  assert.equal((await call('', 'GET', '/video/' + v.id)).s, 401);
  const pub = await fetch(`${B}/p/${tok}/video/${v.id}`, { headers: { Cookie: jar.a2 } }), bytes = Buffer.from(await pub.arrayBuffer()); assert.equal(pub.status, 200); assert.doesNotMatch(bytes.toString('latin1'), /40\.5316/);
  const part = await fetch(`${B}/p/${tok}/video/${v.id}`, { headers: { Cookie: jar.a2, Range: 'bytes=0-1' } }); assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 2);
  assert.equal((await call('a2', 'GET', `/p/${tok}/video/${v.id}/poster`)).s, 200);
  assert.equal((await call('a2', 'DELETE', '/api/videos/' + v.id)).s, 403);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'videos')).map(f => path.extname(f)).sort(), ['.jpg', '.mp4']);

  // показы
  const s = (await call('a2', 'POST', '/api/showings', { object_id: o.id, client: 'Покупатель', client_phone: '0777', start: '2030-01-02T10:00' })).j.id;
  assert.equal((await call('a1', 'POST', '/api/showings', { object_id: o.id, client: 'К', start: '2030-01-02T10:00' })).s, 409);
  const seen = await call('a1', 'GET', '/api/showings'); assert.equal(seen.j.length, 1); assert.doesNotMatch(seen.t, /Покупатель|0777/);
  assert.equal((await call('a1', 'PUT', '/api/showings/' + s, { status: 'done' })).s, 403);
  assert.equal((await call('a2', 'PUT', '/api/showings/' + s, { status: 'done' })).s, 200);

  // снятие и возврат в продажу
  assert.equal((await call('a1', 'POST', `/api/objects/${o.id}/status`, { status: 'off' })).j.status, 'off');
  p = await call('a2', 'GET', '/p/' + tok); assert.doesNotMatch(p.t, /50 000/); assert.equal((await call('a2', 'GET', `/p/${tok}/photo/${ph}`)).s, 404); assert.equal((await call('a2', 'GET', `/p/${tok}/video/${v.id}`)).s, 404);
  assert.equal((await call('a1', 'DELETE', '/api/videos/' + v.id)).s, 200); assert.equal(fs.readdirSync(path.join(dir, 'videos')).length, 0);
  assert.equal((await call('a1', 'POST', `/api/objects/${o.id}/status`, { status: 'sold' })).j.status, 'sold');
  const st = (await call('adm', 'GET', '/api/stats?days=30')).j, A = st.agents.find(a => a.id === ids.a1);
  assert.deepEqual([A.added, A.sold, A.sum], [1, 1, 50000]); assert.equal(st.agents.find(a => a.id === ids.a2).shown, 1); assert.equal(st.views.length, 2);

  // увольнение: доступ пропадает сразу, объекты переходят
  assert.equal((await call('adm', 'PUT', '/api/users/' + ids.a1, { name: 'a1', login: 'a1', active: false, transfer: ids.a2 })).s, 200);
  assert.equal((await call('a1', 'GET', '/api/objects')).s, 401);
  assert.equal((await call('a1', 'POST', '/api/login', { login: 'a1', password: 'test-pass-1' })).s, 401);
  assert.equal((await call('a2', 'GET', `/api/objects/${o.id}/owner`)).s, 200);
  assert.equal((await call('adm', 'DELETE', '/api/demo')).j.deleted, 10);
  assert.equal((await call('adm', 'GET', '/api/objects')).j.length, 1);
  // файлы сервера недоступны
  for (const u of ['/../server.js', '/%2e%2e/config.json', '/..%5cserver.js', '/data/base.db']) assert.equal((await call('', 'GET', u)).s, 404);
  // подбор пароля
  let last; for (let i = 0; i < 9; i++) last = (await call('', 'POST', '/api/login', { login: 'admin', password: 'bad' })).s; assert.equal(last, 429);
});

test('поиск адреса по скачанной базе', () => {
  const c = require('./config.json'), find = require('./address.js')(require('./addresses.json'), c.center, c.city);
  for (const q of ['Ленина 331', 'г. Ош, ул. Ленина, д. 331', 'ул. Ленина 331, кв 5']) { const r = find(q)[0]; assert.ok(r.exact, q); assert.ok(Math.abs(r.lng - 72.7949) < .001 && Math.abs(r.lat - 40.5316) < .001, q); }
  const s = find('Курманжан Датка 99999')[0]; assert.ok(!s.exact && s.near && s.kind === 'street');
  assert.equal(find('мкр. Анар')[0].kind, 'area');
  assert.equal(find('абвгдежз 5').length, 0);
  assert.ok(!find('Черёмушки').some(r => r.near), 'дальнее село не должно подставляться само');
  for (const q of ['', '5', '...', 'ул.', '((((', 'кв 5']) find(q);
});

test('вход через открытую ссылку: защищённая кука и лимит попыток по адресу', async () => {
  const go = (body, ip) => fetch(`http://127.0.0.1:${PORT}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App': '1', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });
  const ok = await go({ login: 'a2', password: 'test-pass-1' }, '203.0.113.5');
  assert.equal(ok.status, 200); assert.match(ok.headers.get('set-cookie'), /HttpOnly.*Secure/);
  let last; for (let i = 0; i < 41; i++) last = (await go({ login: 'x' + i, password: 'bad' }, '203.0.113.9')).status;
  assert.equal(last, 429);
  assert.equal((await go({ login: 'a2', password: 'test-pass-1' }, '203.0.113.6')).status, 200);
  for (const u of ['/api/objects', '/api/collections', '/api/objects/1/owner', '/photo/1', '/video/1']) assert.notEqual((await fetch(`http://127.0.0.1:${PORT}${u}`)).status, 200, u);
});

test('аккаунтами управляет только администратор', async () => {
  const jar = {}, go = async (who, method, url, body) => { const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'Content-Type': 'application/json', 'X-App': '1', 'CF-Connecting-IP': '203.0.113.77', Cookie: jar[who] || '' }, body: body && JSON.stringify(body) }); const c = r.headers.get('set-cookie'); if (c) jar[who] = c.split(';')[0]; return { s: r.status, j: await r.json().catch(() => ({})) }; };
  assert.equal((await go('boss', 'POST', '/api/login', { login: 'admin', password: 'test-pass-1' })).s, 200);
  const { j: { id } } = await go('boss', 'POST', '/api/users', { name: 'Новый', login: 'novy', password: 'first-pass-1' });
  assert.equal((await go('n', 'POST', '/api/login', { login: 'novy', password: 'first-pass-1' })).s, 200);
  // агент не видит список, не создаёт, не меняет пароли и не делает себя администратором
  for (const [m, u, b] of [['GET', '/api/users'], ['POST', '/api/users', { name: 'X', login: 'x', password: 'xxxxxxxx1' }], ['PUT', '/api/users/' + id, { name: 'Новый', login: 'novy', role: 'admin' }], ['PUT', '/api/users/1', { name: 'A', login: 'admin', password: 'hacked-111' }], ['GET', '/api/stats']]) assert.equal((await go('n', m, u, b)).s, 403, m + u);
  // администратор меняет пароль: старый не подходит, открытый вход закрывается, новый работает
  assert.equal((await go('boss', 'PUT', '/api/users/' + id, { name: 'Новый', login: 'novy', role: 'agent', password: 'second-pass-2' })).s, 200);
  assert.equal((await go('n', 'GET', '/api/objects')).s, 401);
  assert.equal((await go('n', 'POST', '/api/login', { login: 'novy', password: 'first-pass-1' })).s, 401);
  assert.equal((await go('n', 'POST', '/api/login', { login: 'novy', password: 'second-pass-2' })).s, 200);
  // отключённый сотрудник не входит
  await go('boss', 'PUT', '/api/users/' + id, { name: 'Новый', login: 'novy', role: 'agent', active: false });
  assert.equal((await go('n', 'GET', '/api/objects')).s, 401);
});
