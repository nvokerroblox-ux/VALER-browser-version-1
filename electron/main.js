'use strict';
const {
  app, BrowserWindow, WebContentsView, Menu, ipcMain, session, shell,
  protocol, net, dialog, clipboard,
} = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { Store } = require('./store');

// ───────────────────────── Константы ─────────────────────────
const DIST = path.join(__dirname, '..', 'dist');
const PRELOAD = path.join(__dirname, 'preload.js');
const ICON = path.join(__dirname, 'icon.png');
const INTERNAL_PAGES = ['newtab', 'settings', 'history', 'downloads'];
const PAGE_TITLES = { newtab: 'Новая вкладка', settings: 'Настройки', history: 'История', downloads: 'Загрузки' };

const THEMES = {
  violet: { bg: '#0c0a1f', fg: '#e9e6ff' },
  blue: { bg: '#07101f', fg: '#e3eeff' },
  black: { bg: '#000000', fg: '#f0f0f5' },
  light: { bg: '#e9e8f6', fg: '#1b1840' },
};
const SEARCH_ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s' },
  yandex: { name: 'Яндекс', url: 'https://yandex.ru/search/?text=%s' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
};
const DEFAULT_SETTINGS = {
  theme: 'violet',
  searchEngine: 'google',
  homepage: 'valer://newtab',
  showBookmarksBar: true,
  saveHistory: true,
  doNotTrack: true,
  blockTrackers: true,
  blockThirdPartyCookies: false,
  clearOnExit: false,
};
const TRACKER_DOMAINS = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com',
  'google-analytics.com', 'scorecardresearch.com', 'adnxs.com', 'criteo.com', 'criteo.net',
  'taboola.com', 'outbrain.com', 'hotjar.com', 'amazon-adsystem.com', 'rubiconproject.com',
  'pubmatic.com', 'openx.net', 'moatads.com', 'quantserve.com', 'an.yandex.ru', 'mc.yandex.ru',
];

// valer:// должен быть зарегистрирован до app.ready
protocol.registerSchemesAsPrivileged([
  { scheme: 'valer', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

app.setAppUserModelId('com.valer.browser');

// ───────────────────────── Состояние ─────────────────────────
let settingsStore, bookmarksStore, historyStore, downloadsStore;
let settings = { ...DEFAULT_SETTINGS };
let win = null;
let tabs = [];
let activeId = null;
let inset = 126; // высота интерфейса над страницей (сообщает UI)
let overlayOpen = false;
let htmlFull = false;
let stateQueued = false;
const closedStack = [];
const activeDownloads = new Map();
const permissionCache = new Map();

// ───────────────────────── Утилиты URL ─────────────────────────
const isInternalUrl = (u) => typeof u === 'string' && u.startsWith('valer://app/');
const toInternalUrl = (page) => `valer://app/index.html#/${page}`;
function fromInternalUrl(u) {
  const m = /^valer:\/\/app\/index\.html#\/([a-z]+)/.exec(u || '');
  return m && INTERNAL_PAGES.includes(m[1]) ? `valer://${m[1]}` : u;
}

function resolveInput(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return 'valer://newtab';
  const internal = /^valer:\/\/([a-z]+)\/?$/i.exec(s);
  if (internal) {
    const page = internal[1].toLowerCase();
    return INTERNAL_PAGES.includes(page) ? `valer://${page}` : 'valer://newtab';
  }
  if (/^(https?|file|about|view-source):/i.test(s)) return s;
  if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?([/?#].*)?$/i.test(s)) return `http://${s}`;
  if (!/\s/.test(s) && /^[^\s/]+\.\p{L}{2,}([/:?#].*)?$/u.test(s)) return `https://${s}`;
  const engine = SEARCH_ENGINES[settings.searchEngine] || SEARCH_ENGINES.google;
  return engine.url.replace('%s', encodeURIComponent(s));
}

function loadTarget(tab, target) {
  tab.failedUrl = null;
  const m = /^valer:\/\/([a-z]+)$/.exec(target);
  const url = m ? toInternalUrl(m[1]) : target;
  return tab.wc.loadURL(url).catch(() => {});
}

function siteOf(host) {
  const p = host.split('.');
  if (p.length <= 2) return host;
  const last = p[p.length - 1];
  const second = p[p.length - 2];
  const take = last.length === 2 && ['co', 'com', 'org', 'net', 'gov', 'edu', 'ac'].includes(second) ? 3 : 2;
  return p.slice(-take).join('.');
}
function isThirdParty(details) {
  if (details.resourceType === 'mainFrame' || !details.referrer) return false;
  try {
    return siteOf(new URL(details.url).hostname) !== siteOf(new URL(details.referrer).hostname);
  } catch { return false; }
}
function isTracker(host) {
  return TRACKER_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

// ───────────────────────── Хранилища ─────────────────────────
function initStores() {
  settingsStore = new Store('settings', DEFAULT_SETTINGS);
  bookmarksStore = new Store('bookmarks', { items: [] });
  historyStore = new Store('history', { items: [] });
  downloadsStore = new Store('downloads', { items: [] });
  settings = { ...DEFAULT_SETTINGS, ...settingsStore.data };
  for (const d of downloadsStore.data.items) {
    if (d.state === 'progressing' || d.state === 'paused') d.state = 'interrupted';
  }
}
const flushAll = () => [settingsStore, bookmarksStore, historyStore, downloadsStore].forEach((s) => s && s.flush());

function broadcast(channel, data) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send(channel, data);
  for (const t of tabs) {
    if (!t.wc.isDestroyed() && isInternalUrl(t.wc.getURL())) t.wc.send(channel, data);
  }
}

// ───────────────────────── Вкладки ─────────────────────────
const activeTab = () => tabs.find((t) => t.id === activeId) || null;
const tabById = (id) => tabs.find((t) => t.id === id) || null;
const tabFromEvent = (e) => tabs.find((t) => t.wc === e.sender) || activeTab();

function tabDisplayUrl(t) {
  const u = fromInternalUrl(t.failedUrl || t.wc.getURL());
  return u === 'valer://newtab' ? '' : u;
}

function tabsState() {
  return {
    activeId,
    tabs: tabs.map((t) => {
      const url = t.wc.getURL();
      const nav = t.wc.navigationHistory;
      return {
        id: t.id,
        title: t.title,
        url: tabDisplayUrl(t),
        realUrl: fromInternalUrl(t.failedUrl || url),
        favicon: t.favicon,
        loading: t.loading,
        internal: isInternalUrl(url),
        canGoBack: nav.canGoBack(),
        canGoForward: nav.canGoForward(),
      };
    }),
  };
}

function sendState() {
  if (stateQueued) return;
  stateQueued = true;
  queueMicrotask(() => {
    stateQueued = false;
    if (!win || win.isDestroyed()) return;
    win.webContents.send('tabs:state', tabsState());
    const t = activeTab();
    if (t) win.setTitle(`${t.title || 'VALER'} — VALER`);
  });
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const t = activeTab();
  if (!t) return;
  const [w, h] = win.getContentSize();
  const y = htmlFull ? 0 : inset;
  t.view.setBounds({ x: 0, y, width: w, height: Math.max(0, h - y) });
}

function errorPageUrl(failedUrl, code, desc) {
  const reasons = {
    '-105': 'Не удаётся найти адрес сервера. Проверьте, нет ли опечатки в адресе.',
    '-106': 'Нет подключения к интернету. Проверьте сеть и повторите попытку.',
    '-102': 'Сервер отклонил соединение.',
    '-109': 'Адрес недоступен.',
    '-118': 'Время ожидания ответа от сервера истекло.',
    '-200': 'Ошибка сертификата безопасности. Сайт может быть небезопасным.',
    '-201': 'Часы на компьютере отстают или спешат — из-за этого не удаётся проверить сертификат.',
    '-202': 'Сертификат сайта недействителен.',
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!doctype html><html lang="ru"><meta charset="utf-8"><title>Не удаётся открыть сайт</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0a1f;color:#e9e6ff;font:15px/1.6 "Segoe UI Variable","Segoe UI",system-ui,sans-serif}
main{max-width:520px;padding:32px}
h1{font-size:26px;margin:0 0 8px;font-weight:650}
p{margin:6px 0;color:#b9b3e6}
code{color:#a78bfa;word-break:break-all}
a{display:inline-block;margin-top:18px;padding:10px 20px;border-radius:12px;background:linear-gradient(135deg,#6d4aff,#9b5cff);color:#fff;text-decoration:none;font-weight:600}
small{display:block;margin-top:18px;color:#7c76a8}
</style><main>
<h1>Не удаётся открыть сайт</h1>
<p>${esc(reasons[String(code)] || 'Не удалось загрузить страницу.')}</p>
<p><code>${esc(failedUrl)}</code></p>
<a href="${esc(failedUrl)}">Повторить</a>
<small>Код ошибки: ${esc(desc)} (${esc(code)})</small></main></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

const EXTERNAL_PROTOCOLS = ['mailto:', 'tel:'];
function handleExternal(url) {
  try {
    if (EXTERNAL_PROTOCOLS.includes(new URL(url).protocol)) shell.openExternal(url);
  } catch { /* ignore */ }
}

function createTab(input, { activate = true } = {}) {
  const target = resolveInput(input);
  const internalPage = /^valer:\/\/([a-z]+)$/.exec(target);
  const view = new WebContentsView({
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });
  view.setBackgroundColor(internalPage ? (THEMES[settings.theme] || THEMES.violet).bg : '#ffffff');
  const wc = view.webContents;
  const tab = {
    id: crypto.randomUUID(), view, wc,
    title: internalPage ? PAGE_TITLES[internalPage[1]] : 'Загрузка…',
    favicon: null, loading: false, failedUrl: null,
  };
  tabs.push(tab);
  wireTab(tab);
  if (activate) activateTab(tab.id);
  loadTarget(tab, target);
  sendState();
  return tab;
}

function wireTab(tab) {
  const { wc } = tab;
  const touch = () => sendState();

  wc.on('page-title-updated', (_e, title) => {
    tab.title = title || tab.title;
    const h = historyStore.data.items[0];
    if (h && h.url === wc.getURL() && title) { h.title = title; historyStore.save(); }
    touch();
  });
  wc.on('page-favicon-updated', (_e, favicons) => { tab.favicon = favicons[0] || null; touch(); });
  wc.on('did-start-loading', () => { tab.loading = true; touch(); });
  wc.on('did-stop-loading', () => { tab.loading = false; touch(); });
  wc.on('did-navigate', (_e, url) => {
    if (!url.startsWith('data:text/html')) {
      tab.failedUrl = null;
      tab.favicon = null;
      if (/^https?:/i.test(url)) addHistory(url, wc.getTitle());
    }
    touch();
  });
  wc.on('did-navigate-in-page', (_e, url, isMain) => {
    if (isMain && /^https?:/i.test(url)) addHistory(url, wc.getTitle());
    touch();
  });
  wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return;
    tab.failedUrl = url;
    tab.title = 'Не удаётся открыть сайт';
    wc.loadURL(errorPageUrl(url, code, desc)).catch(() => {});
  });
  wc.on('render-process-gone', () => { tab.loading = false; touch(); });

  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url) || url === 'about:blank') createTab(url);
    else handleExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    let proto = '';
    try { proto = new URL(url).protocol; } catch { /* ignore */ }
    const fromInternal = isInternalUrl(wc.getURL());
    if (proto === 'valer:' && !fromInternal) { e.preventDefault(); return; }
    if (!['http:', 'https:', 'file:', 'valer:', 'data:', 'about:', 'blob:'].includes(proto)) {
      e.preventDefault();
      handleExternal(url);
    }
  });
  wc.on('enter-html-full-screen', () => { htmlFull = true; win.setFullScreen(true); layout(); });
  wc.on('leave-html-full-screen', () => { htmlFull = false; win.setFullScreen(false); layout(); });
  wc.on('context-menu', (_e, p) => showPageMenu(tab, p));
}

function activateTab(id) {
  const next = tabById(id);
  if (!next) return;
  const prev = activeTab();
  if (prev && prev !== next) {
    try { win.contentView.removeChildView(prev.view); } catch { /* ignore */ }
  }
  activeId = id;
  overlayOpen = false;
  win.contentView.addChildView(next.view);
  next.view.setVisible(true);
  layout();
  next.wc.focus();
  sendState();
}

function closeTab(id) {
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx < 0) return;
  const tab = tabs[idx];
  const url = fromInternalUrl(tab.failedUrl || tab.wc.getURL());
  if (url && url !== 'valer://newtab' && !url.startsWith('data:')) closedStack.push(url);
  if (tabs.length === 1) { win.close(); return; }
  try { win.contentView.removeChildView(tab.view); } catch { /* ignore */ }
  tabs.splice(idx, 1);
  if (!tab.wc.isDestroyed()) tab.wc.close();
  if (activeId === id) activateTab(tabs[Math.min(idx, tabs.length - 1)].id);
  else sendState();
}

function cycleTab(step) {
  if (tabs.length < 2) return;
  const i = tabs.findIndex((t) => t.id === activeId);
  activateTab(tabs[(i + step + tabs.length) % tabs.length].id);
}

function openInternal(page) {
  if (!INTERNAL_PAGES.includes(page)) return;
  const existing = tabs.find((t) => t.wc.getURL().endsWith(`#/${page}`) && isInternalUrl(t.wc.getURL()));
  if (existing) activateTab(existing.id);
  else createTab(`valer://${page}`);
}

function focusAddress() {
  if (!win) return;
  win.webContents.focus();
  win.webContents.send('ui:focus-address');
}

// ───────────────────────── Навигация ─────────────────────────
const nav = {
  go(tab, input) { if (tab) loadTarget(tab, resolveInput(input)); },
  back(tab) { if (tab && tab.wc.navigationHistory.canGoBack()) tab.wc.navigationHistory.goBack(); },
  forward(tab) { if (tab && tab.wc.navigationHistory.canGoForward()) tab.wc.navigationHistory.goForward(); },
  reload(tab, ignoreCache) {
    if (!tab) return;
    if (tab.failedUrl) loadTarget(tab, tab.failedUrl);
    else if (ignoreCache) tab.wc.reloadIgnoringCache();
    else tab.wc.reload();
  },
  stop(tab) { if (tab) tab.wc.stop(); },
  home(tab) { if (tab) loadTarget(tab, resolveInput(settings.homepage)); },
};

function zoom(delta) {
  const t = activeTab();
  if (!t) return;
  t.wc.setZoomLevel(delta === 0 ? 0 : Math.max(-4, Math.min(5, t.wc.getZoomLevel() + delta)));
}

// ───────────────────────── Закладки / история ─────────────────────────
function addBookmark({ title, url }) {
  if (typeof url !== 'string' || !url.trim()) return;
  const clean = url.trim();
  const items = bookmarksStore.data.items;
  if (items.some((b) => b.url === clean)) return;
  items.push({ id: crypto.randomUUID(), title: String(title || clean).slice(0, 200), url: clean, added: Date.now() });
  bookmarksStore.save();
  broadcast('bookmarks:changed', items);
}
function toggleCurrentBookmark() {
  const t = activeTab();
  if (!t) return;
  const url = fromInternalUrl(t.failedUrl || t.wc.getURL());
  if (!url || url === 'valer://newtab' || url.startsWith('data:')) return;
  const items = bookmarksStore.data.items;
  const found = items.find((b) => b.url === url);
  if (found) {
    bookmarksStore.data.items = items.filter((b) => b.id !== found.id);
    bookmarksStore.save();
    broadcast('bookmarks:changed', bookmarksStore.data.items);
  } else {
    addBookmark({ title: t.title, url });
  }
}

function addHistory(url, title) {
  if (!settings.saveHistory) return;
  const items = historyStore.data.items;
  const last = items[0];
  if (last && last.url === url && Date.now() - last.time < 5000) {
    last.time = Date.now();
    if (title) last.title = title;
  } else {
    items.unshift({ id: crypto.randomUUID(), url, title: title || url, time: Date.now() });
    if (items.length > 3000) items.length = 3000;
  }
  historyStore.save();
  broadcast('history:changed', items);
}

async function clearBrowsingData({ history, cookies, cache, downloads }) {
  const ses = session.defaultSession;
  if (history) {
    historyStore.data.items = [];
    historyStore.save();
    broadcast('history:changed', []);
  }
  if (downloads) {
    downloadsStore.data.items = downloadsStore.data.items.filter((d) => activeDownloads.has(d.id));
    downloadsStore.save();
    broadcast('downloads:changed', downloadsStore.data.items);
  }
  if (cookies) {
    await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'websql'] });
  }
  if (cache) await ses.clearCache();
}

// ───────────────────────── Загрузки ─────────────────────────
function uniquePath(file) {
  if (!fs.existsSync(file)) return file;
  const { dir, name, ext } = path.parse(file);
  for (let i = 1; i < 1000; i++) {
    const candidate = path.join(dir, `${name} (${i})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  return file;
}

function setupDownloads(ses) {
  ses.on('will-download', (_e, item) => {
    const savePath = uniquePath(path.join(app.getPath('downloads'), item.getFilename()));
    item.setSavePath(savePath);
    const d = {
      id: crypto.randomUUID(), name: path.basename(savePath), url: item.getURL(), path: savePath,
      total: item.getTotalBytes(), received: 0, state: 'progressing', time: Date.now(),
    };
    downloadsStore.data.items.unshift(d);
    activeDownloads.set(d.id, item);
    let last = 0;
    const push = () => broadcast('downloads:changed', downloadsStore.data.items);
    push();
    item.on('updated', (_ev, state) => {
      d.received = item.getReceivedBytes();
      d.total = item.getTotalBytes();
      d.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      if (Date.now() - last > 250) { last = Date.now(); push(); }
    });
    item.once('done', (_ev, state) => {
      d.received = item.getReceivedBytes();
      d.state = state; // completed | cancelled | interrupted
      activeDownloads.delete(d.id);
      downloadsStore.save();
      push();
    });
  });
}

// ───────────────────────── Сессия и приватность ─────────────────────────
const PERMISSION_LABELS = {
  media: 'использовать камеру или микрофон', geolocation: 'узнать ваше местоположение',
  notifications: 'показывать уведомления', midi: 'использовать MIDI-устройства',
  'clipboard-read': 'читать буфер обмена',
};
const SILENT_PERMISSIONS = ['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock'];

function setupSession() {
  const ses = session.defaultSession;

  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
    if (settings.blockTrackers && details.resourceType !== 'mainFrame') {
      try { if (isTracker(new URL(details.url).hostname)) return cb({ cancel: true }); } catch { /* ignore */ }
    }
    cb({});
  });
  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
    const headers = details.requestHeaders;
    if (settings.doNotTrack) { headers.DNT = '1'; headers['Sec-GPC'] = '1'; }
    if (settings.blockThirdPartyCookies && isThirdParty(details)) delete headers.Cookie;
    cb({ requestHeaders: headers });
  });
  ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
    const headers = details.responseHeaders || {};
    if (settings.blockThirdPartyCookies && isThirdParty(details)) {
      for (const k of Object.keys(headers)) if (k.toLowerCase() === 'set-cookie') delete headers[k];
    }
    cb({ responseHeaders: headers });
  });

  ses.setPermissionCheckHandler((_wc, permission) => SILENT_PERMISSIONS.includes(permission));
  ses.setPermissionRequestHandler(async (_wc, permission, cb, details) => {
    if (SILENT_PERMISSIONS.includes(permission)) return cb(true);
    const label = PERMISSION_LABELS[permission];
    if (!label) return cb(false);
    let origin = 'сайт';
    try { origin = new URL(details.requestingUrl).origin; } catch { /* ignore */ }
    const key = `${origin}|${permission}`;
    if (permissionCache.has(key)) return cb(permissionCache.get(key));
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', title: 'Запрос разрешения', buttons: ['Разрешить', 'Заблокировать'],
      defaultId: 1, cancelId: 1, message: `${origin} хочет ${label}`,
    });
    const allow = response === 0;
    permissionCache.set(key, allow);
    cb(allow);
  });

  setupDownloads(ses);
}

function registerProtocol() {
  protocol.handle('valer', (req) => {
    const u = new URL(req.url);
    if (u.host !== 'app') return new Response('Not found', { status: 404 });
    let rel = decodeURIComponent(u.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

// ───────────────────────── Контекстное меню страницы ─────────────────────────
function showPageMenu(tab, p) {
  const wc = tab.wc;
  const t = [];
  if (p.linkURL) {
    t.push(
      { label: 'Открыть ссылку в новой вкладке', click: () => createTab(p.linkURL) },
      { label: 'Копировать адрес ссылки', click: () => clipboard.writeText(p.linkURL) },
      { type: 'separator' },
    );
  }
  if (p.mediaType === 'image' && p.srcURL) {
    t.push(
      { label: 'Открыть изображение в новой вкладке', click: () => createTab(p.srcURL) },
      { label: 'Сохранить изображение', click: () => wc.downloadURL(p.srcURL) },
      { label: 'Копировать адрес изображения', click: () => clipboard.writeText(p.srcURL) },
      { type: 'separator' },
    );
  }
  if (p.isEditable) {
    t.push(
      { label: 'Вырезать', role: 'cut', enabled: p.editFlags.canCut },
      { label: 'Копировать', role: 'copy', enabled: p.editFlags.canCopy },
      { label: 'Вставить', role: 'paste', enabled: p.editFlags.canPaste },
      { label: 'Выделить всё', role: 'selectAll' },
      { type: 'separator' },
    );
  } else if (p.selectionText) {
    const engine = SEARCH_ENGINES[settings.searchEngine] || SEARCH_ENGINES.google;
    const short = p.selectionText.trim().slice(0, 28);
    t.push(
      { label: 'Копировать', role: 'copy' },
      { label: `Искать «${short}» в ${engine.name}`, click: () => createTab(p.selectionText) },
      { type: 'separator' },
    );
  }
  t.push(
    { label: 'Назад', enabled: wc.navigationHistory.canGoBack(), click: () => nav.back(tab) },
    { label: 'Вперёд', enabled: wc.navigationHistory.canGoForward(), click: () => nav.forward(tab) },
    { label: 'Обновить', click: () => nav.reload(tab) },
    { type: 'separator' },
    { label: 'Просмотреть код элемента', click: () => wc.inspectElement(p.x, p.y) },
  );
  Menu.buildFromTemplate(t).popup({ window: win });
}

// ───────────────────────── Горячие клавиши (меню) ─────────────────────────
function buildMenu() {
  const act = (label, accelerator, click) => ({ label, accelerator, click });
  const tabNumbers = [1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
    act(`Вкладка ${n}`, `CommandOrControl+${n}`, () => tabs[n - 1] && activateTab(tabs[n - 1].id)));
  tabNumbers.push(act('Последняя вкладка', 'CommandOrControl+9', () => tabs.length && activateTab(tabs[tabs.length - 1].id)));

  return Menu.buildFromTemplate([
    {
      label: 'Вкладки',
      submenu: [
        act('Новая вкладка', 'CommandOrControl+T', () => createTab('valer://newtab')),
        act('Закрыть вкладку', 'CommandOrControl+W', () => activeId && closeTab(activeId)),
        act('Закрыть вкладку', 'CommandOrControl+F4', () => activeId && closeTab(activeId)),
        act('Открыть закрытую вкладку', 'CommandOrControl+Shift+T', () => {
          const url = closedStack.pop();
          if (url) createTab(url);
        }),
        act('Следующая вкладка', 'CommandOrControl+Tab', () => cycleTab(1)),
        act('Следующая вкладка', 'CommandOrControl+PageDown', () => cycleTab(1)),
        act('Предыдущая вкладка', 'CommandOrControl+Shift+Tab', () => cycleTab(-1)),
        act('Предыдущая вкладка', 'CommandOrControl+PageUp', () => cycleTab(-1)),
        ...tabNumbers,
      ],
    },
    {
      label: 'Навигация',
      submenu: [
        act('Адресная строка', 'CommandOrControl+L', focusAddress),
        act('Адресная строка', 'F6', focusAddress),
        act('Адресная строка', 'Alt+D', focusAddress),
        act('Назад', 'Alt+Left', () => nav.back(activeTab())),
        act('Вперёд', 'Alt+Right', () => nav.forward(activeTab())),
        act('Обновить', 'CommandOrControl+R', () => nav.reload(activeTab())),
        act('Обновить', 'F5', () => nav.reload(activeTab())),
        act('Обновить без кэша', 'CommandOrControl+Shift+R', () => nav.reload(activeTab(), true)),
        act('Домашняя страница', 'Alt+Home', () => nav.home(activeTab())),
      ],
    },
    {
      label: 'Разделы',
      submenu: [
        act('Добавить в закладки', 'CommandOrControl+D', toggleCurrentBookmark),
        act('Панель закладок', 'CommandOrControl+Shift+B', () => setSettings({ showBookmarksBar: !settings.showBookmarksBar })),
        act('История', 'CommandOrControl+H', () => openInternal('history')),
        act('Загрузки', 'CommandOrControl+J', () => openInternal('downloads')),
        act('Настройки', 'CommandOrControl+,', () => openInternal('settings')),
        act('Очистить данные', 'CommandOrControl+Shift+Delete', () => openInternal('settings')),
      ],
    },
    {
      label: 'Вид',
      submenu: [
        act('Увеличить', 'CommandOrControl+Plus', () => zoom(0.5)),
        act('Увеличить', 'CommandOrControl+=', () => zoom(0.5)),
        act('Уменьшить', 'CommandOrControl+-', () => zoom(-0.5)),
        act('Масштаб 100%', 'CommandOrControl+0', () => zoom(0)),
        act('Инструменты разработчика', 'F12', () => activeTab()?.wc.toggleDevTools()),
        act('Инструменты разработчика', 'CommandOrControl+Shift+I', () => activeTab()?.wc.toggleDevTools()),
      ],
    },
    {
      label: 'Правка',
      submenu: [
        { role: 'undo', label: 'Отменить' }, { role: 'redo', label: 'Повторить' }, { type: 'separator' },
        { role: 'cut', label: 'Вырезать' }, { role: 'copy', label: 'Копировать' },
        { role: 'paste', label: 'Вставить' }, { role: 'selectAll', label: 'Выделить всё' },
      ],
    },
  ]);
}

// ───────────────────────── Окно ─────────────────────────
function applyTheme() {
  const th = THEMES[settings.theme] || THEMES.violet;
  if (!win || win.isDestroyed()) return;
  win.setBackgroundColor(th.bg);
  try { win.setTitleBarOverlay({ color: th.bg, symbolColor: th.fg, height: 40 }); } catch { /* не Windows */ }
}

function setSettings(patch) {
  const next = { ...settings };
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in DEFAULT_SETTINGS) || typeof v !== typeof DEFAULT_SETTINGS[k]) continue;
    if (k === 'theme' && !THEMES[v]) continue;
    if (k === 'searchEngine' && !SEARCH_ENGINES[v]) continue;
    next[k] = k === 'homepage' ? (String(v).trim() || 'valer://newtab') : v;
  }
  settings = next;
  settingsStore.data = { ...settings };
  settingsStore.save();
  applyTheme();
  broadcast('settings:changed', settings);
  return settings;
}

function createWindow() {
  const th = THEMES[settings.theme] || THEMES.violet;
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 760, minHeight: 500,
    show: false, title: 'VALER', icon: ICON, backgroundColor: th.bg,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: th.bg, symbolColor: th.fg, height: 40 },
    webPreferences: {
      preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  Menu.setApplicationMenu(buildMenu());
  win.setMenuBarVisibility(false);

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('did-fail-load', (_event, code, description, url) => {
  console.error('VALER LOAD ERROR:', code, description, url);
});

win.webContents.on('did-finish-load', () => {
  console.log('VALER PAGE LOADED');
});

win.once('ready-to-show', () => {
  console.log('VALER WINDOW READY');
  win.show();
});
  for (const ev of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, layout);
  win.on('closed', () => { win = null; tabs = []; });

  win.loadURL('valer://app/index.html#/chrome');

  const startUrl = process.argv.slice(1).find((a) => /^https?:\/\//i.test(a));
  createTab(startUrl || settings.homepage);
}

// ───────────────────────── IPC ─────────────────────────
function isTrusted(e) {
  try {
    const u = new URL(e.senderFrame.url);
    return u.protocol === 'valer:' && u.host === 'app' && e.senderFrame === e.sender.mainFrame;
  } catch { return false; }
}
function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (!isTrusted(e)) throw new Error('Доступ запрещён');
    return fn(e, ...args);
  });
}
const fromChrome = (e) => win && e.sender === win.webContents;

function registerIpc() {
  handle('tabs:get', () => tabsState());
  handle('tabs:create', (_e, url) => { createTab(url || 'valer://newtab'); });
  handle('tabs:close', (_e, id) => closeTab(id));
  handle('tabs:activate', (_e, id) => activateTab(id));
  handle('tabs:open-internal', (_e, page) => openInternal(page));
  handle('tabs:reopen', () => { const u = closedStack.pop(); if (u) createTab(u); });

  handle('nav:go', (e, url) => nav.go(fromChrome(e) ? activeTab() : tabFromEvent(e), url));
  handle('nav:back', () => nav.back(activeTab()));
  handle('nav:forward', () => nav.forward(activeTab()));
  handle('nav:reload', () => nav.reload(activeTab()));
  handle('nav:stop', () => nav.stop(activeTab()));
  handle('nav:home', () => nav.home(activeTab()));

  handle('bookmarks:get', () => bookmarksStore.data.items);
  handle('bookmarks:add', (_e, b) => addBookmark(b || {}));
  handle('bookmarks:remove', (_e, id) => {
    bookmarksStore.data.items = bookmarksStore.data.items.filter((b) => b.id !== id);
    bookmarksStore.save();
    broadcast('bookmarks:changed', bookmarksStore.data.items);
  });
  handle('bookmarks:toggle-current', () => toggleCurrentBookmark());

  handle('settings:get', () => settings);
  handle('settings:set', (_e, patch) => setSettings(patch));

  handle('history:get', () => historyStore.data.items);
  handle('history:remove', (_e, id) => {
    historyStore.data.items = historyStore.data.items.filter((h) => h.id !== id);
    historyStore.save();
    broadcast('history:changed', historyStore.data.items);
  });
  handle('history:clear', () => clearBrowsingData({ history: true }));

  const dl = (id) => downloadsStore.data.items.find((d) => d.id === id);
  handle('downloads:get', () => downloadsStore.data.items);
  handle('downloads:open', async (_e, id) => {
    const d = dl(id);
    if (d && d.state === 'completed') await shell.openPath(d.path);
  });
  handle('downloads:show', (_e, id) => { const d = dl(id); if (d) shell.showItemInFolder(d.path); });
  handle('downloads:pause', (_e, id) => {
    const item = activeDownloads.get(id);
    if (!item) return;
    if (item.isPaused()) item.resume(); else item.pause();
  });
  handle('downloads:cancel', (_e, id) => { const item = activeDownloads.get(id); if (item) item.cancel(); });
  handle('downloads:remove', (_e, id) => {
    if (activeDownloads.has(id)) return;
    downloadsStore.data.items = downloadsStore.data.items.filter((d) => d.id !== id);
    downloadsStore.save();
    broadcast('downloads:changed', downloadsStore.data.items);
  });
  handle('downloads:clear', () => clearBrowsingData({ downloads: true }));

  handle('privacy:clear', async (_e, o) => {
    await clearBrowsingData({ history: !!o?.history, cookies: !!o?.cookies, cache: !!o?.cache, downloads: !!o?.downloads });
    return true;
  });

  handle('ui:inset', (_e, px) => {
    if (Number.isFinite(px) && px > 0 && px < 400) { inset = Math.round(px); layout(); }
  });
  handle('ui:overlay', async (_e, open) => {
    const t = activeTab();
    if (!t) return null;
    overlayOpen = !!open;
    if (!open) { t.view.setVisible(true); return null; }
    let shot = null;
    try {
      const img = await t.wc.capturePage();
      shot = `data:image/jpeg;base64,${img.toJPEG(75).toString('base64')}`;
    } catch { /* без снимка */ }
    if (overlayOpen) t.view.setVisible(false);
    return shot;
  });
  handle('ui:devtools', () => activeTab()?.wc.toggleDevTools());
  handle('app:info', () => ({
    version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome,
    engines: Object.fromEntries(Object.entries(SEARCH_ENGINES).map(([k, v]) => [k, v.name])),
  }));
}

// ───────────────────────── Запуск ─────────────────────────
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const url = argv.slice(1).find((a) => /^https?:\/\//i.test(a));
    if (url) createTab(url);
  });

  app.whenReady().then(() => {
    initStores();
    registerProtocol();
    setupSession();
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());

  let quitting = false;
  app.on('before-quit', (e) => {
    if (quitting) return;
    if (settings.clearOnExit) {
      e.preventDefault();
      quitting = true;
      clearBrowsingData({ history: true, cookies: true, cache: true, downloads: true })
        .catch(() => {})
        .finally(() => { flushAll(); app.exit(0); });
    } else {
      flushAll();
    }
  });
}
