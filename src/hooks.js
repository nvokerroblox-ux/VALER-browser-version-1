import { useEffect, useState } from 'react';

export const api = window.valer;

/** Подписка на данные из основного процесса: первичная загрузка + обновления. */
export function useRemote(get, subscribe, initial) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    let alive = true;
    get().then((d) => alive && setValue(d)).catch(() => {});
    const off = subscribe((d) => setValue(d));
    return () => { alive = false; off(); };
  }, []);
  return value;
}

export const useSettings = () => useRemote(api.settings.get, api.settings.onChange, null);
export const useBookmarks = () => useRemote(api.bookmarks.get, api.bookmarks.onChange, []);
export const useHistory = () => useRemote(api.history.get, api.history.onChange, []);
export const useDownloads = () => useRemote(api.downloads.get, api.downloads.onChange, []);

export const timeStr = (t) =>
  new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

export function fmtBytes(n) {
  if (!n || n < 0) return '0 Б';
  const u = ['Б', 'КБ', 'МБ', 'ГБ'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}
