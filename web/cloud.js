// Общие данные на GitHub. Объекты лежат в закрытом репозитории, в открытом только зашифрованные «замки» для входа.
// Замок открывается паролем сотрудника и даёт ключ к закрытому репозиторию. Контакты собственников зашифрованы для агента и администратора.
window.CLOUD = (() => {
  const { owner, site, data } = window.SITE.repo, API = 'https://api.github.com/repos/' + owner + '/', E = new TextEncoder(), D = new TextDecoder(), X = crypto.subtle;
  const fail = (m, x) => { throw Object.assign(new Error(m), x); }, wait = ms => new Promise(r => setTimeout(r, ms));
  const b64 = b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }, un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));

  /* шифрование */
  const OAEP = { name: 'RSA-OAEP', hash: 'SHA-256' };
  const hash = async t => b64(await X.digest('SHA-256', E.encode('kut-invest|' + t)));
  const passKey = async (p, salt) => X.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: un(salt), iterations: 600000 }, await X.importKey('raw', E.encode(p), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const enc = async (k, o) => { const iv = rnd(12); return { iv: b64(iv), ct: b64(await X.encrypt({ name: 'AES-GCM', iv }, k, E.encode(JSON.stringify(o)))) }; };
  const dec = async (k, b) => JSON.parse(D.decode(await X.decrypt({ name: 'AES-GCM', iv: un(b.iv) }, k, un(b.ct))));
  const pair = async () => { const k = await X.generateKey({ ...OAEP, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']); return { pub: await X.exportKey('jwk', k.publicKey), priv: await X.exportKey('jwk', k.privateKey) }; };
  const seal = async (o, users) => { const raw = rnd(32), b = await enc(await X.importKey('raw', raw, 'AES-GCM', false, ['encrypt']), o); b.k = {}; for (const u of users) b.k[u.id] = b64(await X.encrypt(OAEP, await X.importKey('jwk', u.pub, OAEP, false, ['encrypt']), raw)); return b; };
  const open = async b => { const mine = b && b.k[sess.id]; if (!mine) fail('Контакт собственника видит только агент объекта'); const raw = await X.decrypt(OAEP, await X.importKey('jwk', sess.priv, OAEP, false, ['decrypt']), un(mine)); return dec(await X.importKey('raw', raw, 'AES-GCM', false, ['decrypt']), b); };
  const lock = async (login, pass, secret) => { const salt = b64(rnd(16)); return { h: await hash(login), salt, box: await enc(await passKey(pass, salt), secret) }; };

  /* GitHub */
  let sess = null; try { sess = JSON.parse(localStorage.kutSession || 'null'); } catch { }
  const save = v => { sess = v; try { v ? localStorage.kutSession = JSON.stringify(v) : localStorage.removeItem('kutSession'); } catch { } };
  async function gh(path, { method = 'GET', body, token = sess && sess.token, raw, etag } = {}) {
    let r; try { r = await fetch(API + path, { method, cache: 'no-store', headers: { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(etag ? { 'If-None-Match': etag } : {}) }, body: body && JSON.stringify(body) }); } catch { fail('Нет интернета или GitHub недоступен', { net: true }); }
    if (r.status === 401) fail('Ключ доступа к GitHub больше не действует. Администратору нужно его заменить', { key: true });
    if (r.status === 429 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) fail('Слишком много запросов к GitHub. Подождите немного', { limit: true });
    return r;
  }
  const file = (repo, path) => `${repo}/contents/${path}`;
  async function put(repo, path, content, sha, branch, token) {
    const r = await gh(file(repo, path), { method: 'PUT', token, body: { message: 'update', content, ...(sha ? { sha } : {}), ...(branch ? { branch } : {}) } });
    if (r.status === 409 || r.status === 422) fail('Данные только что изменил другой сотрудник. Попробуйте ещё раз', { conflict: true });
    if (r.status === 403 || r.status === 404) fail('У ключа GitHub нет права записи', { key: true }); if (!r.ok) fail('GitHub не сохранил данные');
    return (await r.json()).content.sha;
  }
  async function getJson(repo, path, ref = '', o = {}) { // файл больше 1 МБ GitHub отдаёт только вторым запросом
    const url = file(repo, path) + ref, r = await gh(url, o); if (r.status === 304) return { same: true }; if (r.status === 404) return null; if (!r.ok) fail('GitHub не отдал данные');
    const j = await r.json(); let text = j.content ? D.decode(un(j.content.replace(/\s/g, ''))) : ''; if (!text) text = await (await gh(`${repo}/git/blobs/${j.sha}`, { ...o, etag: '', raw: true })).text();
    return { sha: j.sha, etag: r.headers.get('etag'), value: JSON.parse(text) };
  }
  const text64 = o => b64(E.encode(JSON.stringify(o)));

  /* замки для входа: открытый файл без имён, логинов и телефонов */
  let gates, checked = 0;
  async function loadGates() { // только что созданный файл GitHub показывает не сразу
    for (let i = 0; ; i++) { const r = await fetchGates(); if (r || !sess || i > 3) { if (!r && sess) fail('Не удалось проверить вход. Обновите страницу'); checked = Date.now(); return gates = r; } await wait(1500); }
  }
  async function fetchGates() {
    const ref = '?ref=accounts'; let r;
    try { r = await getJson(site, 'accounts.json', ref); }
    catch (e) { if (!e.key && !e.limit) throw e; try { r = await getJson(site, 'accounts.json', ref, { token: '' }); } catch (e) { if (!e.limit) throw e; const x = await fetch(`https://raw.githubusercontent.com/${owner}/${site}/accounts/accounts.json`, { cache: 'no-store' }).catch(() => fail('Нет интернета или GitHub недоступен')); r = x.ok ? { value: await x.json() } : x.status === 404 ? null : fail('GitHub недоступен'); } }
    return r;
  }
  async function publish(team, token) { for (let i = 0; ; i++) try { return await publishOnce(team, token); } catch (e) { if (!e.conflict || i > 5) throw e; await wait(1000 * (i + 1)); } }
  async function publishOnce(team, token) {
    const list = team.filter(u => u.active).map(u => ({ id: u.id, ...u.gate })), cur = await getJson(site, 'accounts.json', '?ref=accounts', { token });
    if (cur && JSON.stringify(cur.value.users) === JSON.stringify(list)) return;
    await put(site, 'accounts.json', text64({ v: 1, users: list }), cur && cur.sha, 'accounts', token); gates = { value: { v: 1, users: list } }; checked = Date.now();
  }
  const drop = () => { save(null); st = null; };
  async function alive() { // смена пароля или отключение закрывает вход на всех устройствах
    if (!sess) return false; if (Date.now() - checked > 45000 || !gates) await loadGates(); const g = gates && gates.value.users.find(u => u.id === sess.id);
    if (!g || g.box.ct.slice(0, 24) !== sess.sum) { drop(); return false; } return true;
  }
  async function login(name, pass, ready) {
    if (!ready) await loadGates(); if (!gates) fail('Не удалось проверить вход. Подождите минуту и попробуйте ещё раз'); const h = await hash(name), g = gates.value.users.find(u => u.h === h), bad = 'Неверный логин или пароль';
    let s; try { s = await dec(await passKey(pass, g ? g.salt : b64(rnd(16))), g.box); } catch { fail(bad); }
    save({ id: g.id, sum: g.box.ct.slice(0, 24), ...s }); st = null;
  }

  /* состояние: один файл в закрытом репозитории */
  let st = null, seen = 0, top = 0; // top: самый новый номер версии, который мы видели
  async function read(fresh) {
    if (st && !fresh && Date.now() - seen < 4000) return JSON.parse(st.text);
    for (let i = 0; ; i++) {
      const r = await getJson(data, 'state.json', '', { etag: st && st.etag }); if (!r) fail('Общие данные не найдены', { key: true });
      if (!r.same) { const rev = r.value.rev || 0; if (rev < top) { if (st) break; if (i < 8) { await wait(400 * (i + 1)); continue; } } st = { sha: r.sha, etag: r.etag, text: JSON.stringify(r.value) }; top = rev; }
      break;
    }
    seen = Date.now(); return JSON.parse(st.text);
  }
  async function write(s) { s.rev = (s.rev || 0) + 1; try { const sha = await put(data, 'state.json', text64(s), st && st.sha); st = { sha, etag: '', text: JSON.stringify(s) }; top = s.rev; seen = Date.now(); } catch (e) { if (e.conflict) st = null; throw e; } }
  const PART = 8 * 1048576; // большие видео лежат частями
  async function setPart(name, blob) { const c = b64(await blob.arrayBuffer()); for (let i = 0; ; i++) try { return await put(data, 'media/' + name, c); } catch (e) { if (!(e.conflict || e.net) || i > 5) throw e; if (e.conflict && i && (await gh(file(data, 'media/' + name))).ok) return; await wait(300 + Math.random() * 900 * (i + 1)); } }
  async function setBlob(name, blob, progress) { const n = Math.ceil(blob.size / PART); if (n < 2) { await setPart(name, blob); return 1; } for (let i = 0; i < n; i++) { if (progress) progress(Math.round(i / n * 100)); await setPart(name + '.' + i, blob.slice(i * PART, (i + 1) * PART)); } return n; }
  async function getBlob(name, parts = 1) { const list = []; for (let i = 0; i < parts; i++) { const r = await gh(file(data, 'media/' + name + (parts > 1 ? '.' + i : '')), { raw: true }); if (!r.ok) return null; list.push(await r.blob()); } return new Blob(list); }
  async function delBlob(name) { for (let i = 0; i < 4; i++) { const r = await gh(file(data, 'media/' + name)); if (!r.ok) return; const { sha } = await r.json(), d = await gh(file(data, 'media/' + name), { method: 'DELETE', body: { message: 'delete', sha } }); if (d.ok) return; await wait(400 * (i + 1)); } }

  /* сотрудники */
  const strong = p => { if (String(p || '').length < 10) fail('Пароль должен быть от 10 символов'); return String(p); };
  const admin = s => s.team.find(u => u.role === 'admin');
  const secretOf = u => ({ token: u.role === 'admin' ? sess.token : sess.staff, ...(u.role === 'admin' ? { staff: sess.staff } : {}) });
  async function addUser(s, u, pass) { const k = await pair(); Object.assign(u, { pub: k.pub, gate: await lock(u.login, strong(pass), { token: sess.staff, priv: k.priv }), safe: await seal({ pass, priv: k.priv }, [admin(s)]) }); }
  async function setPass(s, u, pass) {
    strong(pass); if (u.role === 'admin') { u.gate = await lock(u.login, pass, { ...secretOf(u), priv: sess.priv }); return; }
    const { priv } = await open(u.safe); u.gate = await lock(u.login, pass, { ...secretOf(u), priv }); u.safe = await seal({ pass, priv }, [admin(s)]);
  }
  const keepMe = u => save({ ...sess, sum: u.gate.box.ct.slice(0, 24) });
  async function checkKeys(adminKey, staffKey) {
    if (adminKey === staffKey) fail('Нужны два разных ключа: для администратора и для сотрудников');
    for (const [t, n] of [[adminKey, 'администратора'], [staffKey, 'сотрудников']]) { let r; try { r = await gh(data, { token: t }); } catch (e) { fail(e.key ? `Ключ ${n} не подходит` : e.message); } if (!r.ok) fail(`Ключ ${n} не видит репозиторий ${data}`); if (!(await r.json()).private) fail(`Репозиторий ${data} открыт для всех. Сделайте его закрытым (Private)`); }
  }
  async function setup({ name, phone, login: l, password, adminKey, staffKey }) {
    strong(password); await checkKeys(adminKey, staffKey); await loadGates(); if (gates) fail('Администратор уже создан');
    const old = await getJson(data, 'state.json', '', { token: adminKey }); if (old && old.value.objs.length) fail(`В репозитории ${data} уже есть объекты. Настройка остановлена, чтобы их не потерять`);
    const k = await pair(), me = { id: 1, name, phone, login: l, role: 'admin', active: 1, pub: k.pub, gate: await lock(l, password, { token: adminKey, staff: staffKey, priv: k.priv }) };
    const ref = await gh(`${site}/git/ref/heads/accounts`, { token: adminKey }); if (ref.status === 404) { const m = await gh(`${site}/git/ref/heads/main`, { token: adminKey }), c = m.ok && await gh(`${site}/git/refs`, { method: 'POST', token: adminKey, body: { ref: 'refs/heads/accounts', sha: (await m.json()).object.sha } }); if (!c || !c.ok) fail(`У ключа администратора нет права записи в ${site}`); }
    await put(data, 'state.json', text64({ next: 0, objs: [], hist: [], cols: [], shows: [], views: [], team: [me] }), old && old.sha, '', adminKey);
    await publish([me], adminKey); await login(l, password, true);
  }
  async function setKeys({ adminKey, staffKey, password }) { // раз в год или когда уходит сотрудник
    const a = adminKey || sess.token, b = staffKey || sess.staff; await loadGates(); const g = gates.value.users.find(u => u.id === sess.id);
    try { await dec(await passKey(String(password || ''), g.salt), g.box); } catch { fail('Ваш пароль неверный'); }
    await checkKeys(a, b); save({ ...sess, token: a, staff: b }); const s = await read(true);
    for (const u of s.team) if (u.role === 'admin') u.gate = await lock(u.login, password, { token: a, staff: b, priv: sess.priv }); else if (staffKey) { const { pass, priv } = await open(u.safe); u.gate = await lock(u.login, pass, { token: b, priv }); }
    await write(s); await publish(s.team); keepMe(admin(s));
  }
  return { hash, seal, open, login, setup, setKeys, alive, loadGates, publish, read, write, setBlob, getBlob, delBlob, addUser, setPass, keepMe, admin, drop, session: () => sess };
})();
