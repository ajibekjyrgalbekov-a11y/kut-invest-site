'use strict';
// Собирает версию без сервера в папку docs для GitHub Pages: node build-pages.js
const fs = require('node:fs'), path = require('node:path'), at = (...p) => path.join(__dirname, ...p), rd = f => fs.readFileSync(at(f), 'utf8');
fs.rmSync(at('docs'), { recursive: true, force: true }); fs.cpSync(at('public'), at('docs'), { recursive: true });
fs.rmSync(at('docs', 'client.css')); fs.writeFileSync(at('docs', '.nojekyll'), '');
const { name, phone, instagram, city, center, zoom, currency, twogis, districts } = JSON.parse(rd('config.json')), config = { name, phone, instagram, city, center, zoom, currency, twogis, districts, clientLinks: false };
const v = Date.now().toString(36), rel = s => s.replace(/(["'(])\/(brand|vendor)\//g, '$1$2/');
fs.writeFileSync(at('docs', 'style.css'), rel(rd('public/style.css'))); fs.writeFileSync(at('docs', 'app.js'), rel(rd('public/app.js')));
fs.writeFileSync(at('docs', 'local.js'), `window.SITE = ${JSON.stringify({ config, demo: require('./demo.js'), repo: { owner: 'ajibekjyrgalbekov-a11y', site: 'kut-invest-site', data: 'kut-invest-data' } })};\nwindow.loadAddress = (() => { const module = {};\n${rd('address.js')}\nreturn module.exports; })();\n${rd('web/cloud.js')}\n${rd('web/local.js').replace("'use strict';\n", '')}`);
fs.copyFileSync(at('addresses.json'), at('docs', 'addresses.json'));
let h = rel(rd('public/index.html')).replace('"/style.css"', `"style.css?${v}"`).replace('<script src="/map.js"></script><script src="/app.js"></script>', `<script src="map.js?${v}"></script><script src="local.js?${v}"></script><script src="app.js?${v}"></script>`);
if (/(src|href)="\//.test(h)) throw new Error('В index.html остались пути от корня'); fs.writeFileSync(at('docs', 'index.html'), h);
console.log('Готово: папка docs');
