import React, { useEffect, useRef, useState } from 'react';
import { api, useBookmarks, useDownloads, hostOf } from '../hooks';
import { Logo } from '../Logo';
import {
  IBack, IForward, IReload, IStop, IClose, IHome, IStar, IStarFill, IDownload, IDots,
  IPlus, ILock, IWarn, ISearch, IClock, IGear, IBookmark, IShield,
} from '../icons';

const THEME_LIST = [
  { id: 'violet', name: 'Фиолетовая ночь', color: '#8b5cf6' },
  { id: 'blue', name: 'Глубокий синий', color: '#3b82f6' },
  { id: 'black', name: 'Чёрная', color: '#0a0a0e' },
  { id: 'light', name: 'Светлая', color: '#e9e8f6' },
];

export function Browser({ settings }) {
  const [state, setState] = useState({ tabs: [], activeId: null });
  const [ov, setOv] = useState(null); // { kind: 'menu' | 'suggest', shot }
  const ovWanted = useRef(false);
  const chromeRef = useRef(null);
  const bookmarks = useBookmarks();
  const downloads = useDownloads();
  const tab = state.tabs.find((t) => t.id === state.activeId);

  useEffect(() => {
    api.tabs.get().then(setState);
    return api.tabs.onState(setState);
  }, []);

  // Сообщаем main высоту интерфейса, чтобы страница заняла остальное место.
  useEffect(() => {
    const el = chromeRef.current;
    const send = () => api.ui.setInset(Math.ceil(el.getBoundingClientRect().height));
    const ro = new ResizeObserver(send);
    ro.observe(el);
    send();
    return () => ro.disconnect();
  }, []);

  // Страница рисуется поверх интерфейса, поэтому на время открытых меню она скрывается
  // (main отдаёт её снимок, чтобы фон не мигал).
  const openOv = async (kind) => {
    if (ovWanted.current) { setOv((o) => o && { ...o, kind }); return; }
    ovWanted.current = true;
    const shot = await api.ui.overlay(true);
    if (!ovWanted.current) { api.ui.overlay(false); return; }
    setOv({ kind, shot });
  };
  const closeOv = () => {
    if (!ovWanted.current) return;
    ovWanted.current = false;
    setOv(null);
    api.ui.overlay(false);
  };

  const prevActive = useRef(null);
  useEffect(() => {
    if (prevActive.current !== state.activeId) {
      prevActive.current = state.activeId;
      ovWanted.current = false;
      setOv(null);
    }
  }, [state.activeId]);

  useEffect(() => {
    if (!ov) return undefined;
    const down = (e) => { if (!e.target.closest('[data-popup]')) closeOv(); };
    const key = (e) => { if (e.key === 'Escape') closeOv(); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [ov]);

  const bookmarked = !!tab && bookmarks.some((b) => b.url === tab.realUrl);
  const activeDl = downloads.filter((d) => d.state === 'progressing' || d.state === 'paused').length;
  const canBookmark = !!tab && tab.url !== '' && !tab.realUrl.startsWith('data:');
  const act = (fn) => () => { closeOv(); fn(); };

  return (
    <div className="app">
      <div className="chrome" ref={chromeRef}>
        {/* Вкладки (она же область перетаскивания окна) */}
        <div className="tabstrip">
          <div className="brand"><Logo size={22} /></div>
          <div className="tabs">
            {state.tabs.map((t) => (
              <div key={t.id} className={`tab${t.id === state.activeId ? ' active' : ''}`} title={t.title}
                onMouseDown={(e) => {
                  if (e.button === 1) { e.preventDefault(); api.tabs.close(t.id); }
                  else if (e.button === 0) api.tabs.activate(t.id);
                }}>
                <TabIcon t={t} />
                <span className="tab-title">{t.title}</span>
                <button className="tab-x" aria-label="Закрыть вкладку" title="Закрыть вкладку"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); api.tabs.close(t.id); }}>
                  <IClose size={13} />
                </button>
              </div>
            ))}
          </div>
          <button className="icon-btn new-tab" title="Новая вкладка (Ctrl+T)" aria-label="Новая вкладка"
            onClick={() => api.tabs.create('valer://newtab')}>
            <IPlus size={16} />
          </button>
          <div className="win-controls-space" />
        </div>

        {/* Панель инструментов */}
        <div className="toolbar">
          <button className="icon-btn" title="Назад (Alt+←)" aria-label="Назад" disabled={!tab?.canGoBack}
            onClick={() => api.nav.back()}><IBack /></button>
          <button className="icon-btn" title="Вперёд (Alt+→)" aria-label="Вперёд" disabled={!tab?.canGoForward}
            onClick={() => api.nav.forward()}><IForward /></button>
          <button className="icon-btn" title={tab?.loading ? 'Остановить' : 'Обновить (F5)'}
            aria-label={tab?.loading ? 'Остановить' : 'Обновить'}
            onClick={() => (tab?.loading ? api.nav.stop() : api.nav.reload())}>
            {tab?.loading ? <IStop size={17} /> : <IReload />}
          </button>
          <button className="icon-btn" title="Домашняя страница (Alt+Home)" aria-label="Домашняя страница"
            onClick={() => api.nav.home()}><IHome /></button>

          <Omnibox tab={tab} bookmarks={bookmarks} bookmarked={bookmarked} canBookmark={canBookmark}
            ov={ov} openOv={openOv} closeOv={closeOv} />

          <button className="icon-btn dl-btn" title="Загрузки (Ctrl+J)" aria-label="Загрузки"
            onClick={() => api.tabs.openInternal('downloads')}>
            <IDownload />{activeDl > 0 && <span className="badge">{activeDl}</span>}
          </button>

          <div className="menu-wrap" data-popup>
            <button className={`icon-btn${ov?.kind === 'menu' ? ' on' : ''}`} title="Меню" aria-label="Меню"
              onClick={() => (ov?.kind === 'menu' ? closeOv() : openOv('menu'))}><IDots /></button>
            {ov?.kind === 'menu' && (
              <div className="popup menu" role="menu">
                <MenuItem icon={<IPlus size={16} />} label="Новая вкладка" keys="Ctrl+T" onClick={act(() => api.tabs.create('valer://newtab'))} />
                <MenuItem icon={<IReload size={16} />} label="Открыть закрытую вкладку" keys="Ctrl+Shift+T" onClick={act(api.tabs.reopen)} />
                <div className="sep" />
                <MenuItem icon={<IBookmark size={16} />} label={settings?.showBookmarksBar ? 'Скрыть панель закладок' : 'Показать панель закладок'}
                  keys="Ctrl+Shift+B" onClick={act(() => api.settings.set({ showBookmarksBar: !settings?.showBookmarksBar }))} />
                <MenuItem icon={<IClock size={16} />} label="История" keys="Ctrl+H" onClick={act(() => api.tabs.openInternal('history'))} />
                <MenuItem icon={<IDownload size={16} />} label="Загрузки" keys="Ctrl+J" onClick={act(() => api.tabs.openInternal('downloads'))} />
                <MenuItem icon={<IGear size={16} />} label="Настройки" keys="Ctrl+," onClick={act(() => api.tabs.openInternal('settings'))} />
                <MenuItem icon={<IShield size={16} />} label="Инструменты разработчика" keys="F12" onClick={act(api.ui.devtools)} />
                <div className="sep" />
                <div className="theme-row">
                  <span>Тема</span>
                  <div>
                    {THEME_LIST.map((th) => (
                      <button key={th.id} className={`swatch${settings?.theme === th.id ? ' sel' : ''}`}
                        style={{ background: th.color }} title={th.name} aria-label={th.name}
                        onClick={() => api.settings.set({ theme: th.id })} />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Панель закладок */}
        {settings?.showBookmarksBar && (
          <div className="bmbar">
            {bookmarks.length === 0 && <span className="hint">Нажмите ★ в адресной строке, чтобы сохранить сайт в закладки</span>}
            {bookmarks.map((b) => (
              <button key={b.id} className="bm" title={b.url}
                onClick={() => api.nav.go(b.url)}
                onAuxClick={(e) => { if (e.button === 1) api.tabs.create(b.url); }}>
                <span className="bm-i">{(b.title || hostOf(b.url)).trim().charAt(0).toUpperCase()}</span>
                <span className="bm-t">{b.title}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Область страницы: пока видна страница, этот блок закрыт ею */}
      <div className={`stage${ov ? ' dim' : ''}`}>
        {ov?.shot && <img className="shot" src={ov.shot} alt="" />}
      </div>
    </div>
  );
}

function TabIcon({ t }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [t.favicon]);
  if (t.loading) return <span className="spinner" />;
  if (t.internal) return <Logo size={15} />;
  if (t.favicon && !bad) return <img className="fav" src={t.favicon} alt="" onError={() => setBad(true)} />;
  return <span className="fav-dot">{hostOf(t.realUrl).charAt(0).toUpperCase()}</span>;
}

function MenuItem({ icon, label, keys, onClick }) {
  return (
    <button className="mi" role="menuitem" onClick={onClick}>
      <span className="mi-i">{icon}</span><span className="mi-l">{label}</span>{keys && <kbd>{keys}</kbd>}
    </button>
  );
}

function Omnibox({ tab, bookmarks, bookmarked, canBookmark, ov, openOv, closeOv }) {
  const inputRef = useRef(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [sel, setSel] = useState(0);
  const [pool, setPool] = useState([]);

  useEffect(() => api.ui.onFocusAddress(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }), []);

  const q = text.trim().toLowerCase();
  let items = [];
  if (editing && dirty && q) {
    const seen = new Set();
    const matches = [
      ...bookmarks.map((b) => ({ kind: 'bookmark', title: b.title, url: b.url })),
      ...pool.map((h) => ({ kind: 'history', title: h.title, url: h.url })),
    ].filter((m) => {
      if (seen.has(m.url)) return false;
      if (!`${m.title} ${m.url}`.toLowerCase().includes(q)) return false;
      seen.add(m.url);
      return true;
    }).slice(0, 6);
    items = [{ kind: 'search', title: text.trim(), url: text.trim() }, ...matches];
  }

  useEffect(() => {
    if (items.length) openOv('suggest');
    else if (ov?.kind === 'suggest') closeOv();
  }, [items.length > 0]);

  const go = (value) => {
    api.nav.go(value);
    setEditing(false); setDirty(false);
    inputRef.current?.blur();
    closeOv();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); setSel((s) => (s + 1) % items.length); }
    else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); setSel((s) => (s - 1 + items.length) % items.length); }
    else if (e.key === 'Enter') { e.preventDefault(); go(items[sel] && sel > 0 ? items[sel].url : text); }
    else if (e.key === 'Escape') { setDirty(false); inputRef.current?.blur(); }
  };

  const url = tab?.url || '';
  let lead = <ISearch size={15} />;
  if (url.startsWith('https://')) lead = <ILock size={15} className="ok" />;
  else if (url.startsWith('http://')) lead = <IWarn size={15} className="warn" />;
  else if (url.startsWith('valer://')) lead = <Logo size={15} />;

  return (
    <div className="omnibox" data-popup>
      <span className="lead" title={url.startsWith('http://') ? 'Соединение не защищено' : ''}>{lead}</span>
      <input ref={inputRef} className="addr" spellCheck={false} autoComplete="off"
        placeholder="Введите запрос или адрес сайта"
        value={editing ? text : url}
        onFocus={async (e) => {
          setEditing(true); setText(url); setDirty(false); setSel(0);
          e.target.select();
          try { setPool((await api.history.get()).slice(0, 600)); } catch { /* ignore */ }
        }}
        onBlur={() => { setEditing(false); setDirty(false); if (ov?.kind === 'suggest') closeOv(); }}
        onChange={(e) => { setText(e.target.value); setDirty(true); setSel(0); }}
        onKeyDown={onKeyDown} />
      <button className={`star${bookmarked ? ' on' : ''}`} disabled={!canBookmark}
        title={bookmarked ? 'Удалить из закладок (Ctrl+D)' : 'Добавить в закладки (Ctrl+D)'}
        aria-label="Закладка" onClick={() => api.bookmarks.toggleCurrent()}>
        {bookmarked ? <IStarFill size={17} /> : <IStar size={17} />}
      </button>

      {ov?.kind === 'suggest' && items.length > 0 && (
        <div className="popup suggest" role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {items.map((it, i) => (
            <button key={`${it.kind}${it.url}`} className={`sg${i === sel ? ' sel' : ''}`}
              onMouseEnter={() => setSel(i)} onClick={() => go(it.url)}>
              <span className="sg-i">{it.kind === 'search' ? <ISearch size={15} /> : it.kind === 'bookmark' ? <IStar size={15} /> : <IClock size={15} />}</span>
              <span className="sg-t">{it.kind === 'search' ? `Искать: ${it.title}` : it.title}</span>
              {it.kind !== 'search' && <span className="sg-u">{hostOf(it.url)}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
