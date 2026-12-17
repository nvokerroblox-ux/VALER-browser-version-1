'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// API доступен ТОЛЬКО внутренним страницам VALER (valer://app).
// Обычные сайты не получают ничего.
if (location.protocol === 'valer:' && location.host === 'app') {
  const inv = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
  const sub = (channel, cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  };

  contextBridge.exposeInMainWorld('valer', {
    tabs: {
      get: () => inv('tabs:get'),
      create: (url) => inv('tabs:create', url),
      close: (id) => inv('tabs:close', id),
      activate: (id) => inv('tabs:activate', id),
      openInternal: (page) => inv('tabs:open-internal', page),
      reopen: () => inv('tabs:reopen'),
      onState: (cb) => sub('tabs:state', cb),
    },
    nav: {
      go: (url) => inv('nav:go', url),
      back: () => inv('nav:back'),
      forward: () => inv('nav:forward'),
      reload: () => inv('nav:reload'),
      stop: () => inv('nav:stop'),
      home: () => inv('nav:home'),
    },
    bookmarks: {
      get: () => inv('bookmarks:get'),
      add: (b) => inv('bookmarks:add', b),
      remove: (id) => inv('bookmarks:remove', id),
      toggleCurrent: () => inv('bookmarks:toggle-current'),
      onChange: (cb) => sub('bookmarks:changed', cb),
    },
    settings: {
      get: () => inv('settings:get'),
      set: (patch) => inv('settings:set', patch),
      onChange: (cb) => sub('settings:changed', cb),
    },
    history: {
      get: () => inv('history:get'),
      remove: (id) => inv('history:remove', id),
      clear: () => inv('history:clear'),
      onChange: (cb) => sub('history:changed', cb),
    },
    downloads: {
      get: () => inv('downloads:get'),
      open: (id) => inv('downloads:open', id),
      show: (id) => inv('downloads:show', id),
      pause: (id) => inv('downloads:pause', id),
      cancel: (id) => inv('downloads:cancel', id),
      remove: (id) => inv('downloads:remove', id),
      clear: () => inv('downloads:clear'),
      onChange: (cb) => sub('downloads:changed', cb),
    },
    privacy: {
      clear: (opts) => inv('privacy:clear', opts),
    },
    ui: {
      setInset: (px) => inv('ui:inset', px),
      overlay: (open) => inv('ui:overlay', open),
      devtools: () => inv('ui:devtools'),
      info: () => inv('app:info'),
      onFocusAddress: (cb) => sub('ui:focus-address', cb),
    },
  });
}
