import React, { useEffect, useState } from 'react';
import { api, useBookmarks, hostOf } from '../hooks';
import { Logo } from '../Logo';
import { IPalette, ISearch, IBookmark, IShield, IInfo, ITrash, ICheck } from '../icons';

const THEMES = [
  { id: 'violet', name: 'Фиолетовая ночь', bg: '#0c0a1f', fg: '#8b5cf6' },
  { id: 'blue', name: 'Глубокий синий', bg: '#07101f', fg: '#3b82f6' },
  { id: 'black', name: 'Чёрная', bg: '#000000', fg: '#7c5cff' },
  { id: 'light', name: 'Светлая', bg: '#f6f5fd', fg: '#6d4aff' },
];
const ENGINES = [
  ['google', 'Google'], ['yandex', 'Яндекс'], ['duckduckgo', 'DuckDuckGo'], ['bing', 'Bing'],
];
const SECTIONS = [
  ['look', 'Внешний вид', IPalette], ['search', 'Поиск и запуск', ISearch],
  ['bookmarks', 'Закладки', IBookmark], ['privacy', 'Приватность', IShield], ['about', 'О браузере', IInfo],
];

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="row toggle">
      <span><b>{label}</b>{hint && <small>{hint}</small>}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i className="switch" />
    </label>
  );
}

export function Settings({ settings }) {
  const [section, setSection] = useState('look');
  if (!settings) return null;
  const set = (patch) => api.settings.set(patch);
  return (
    <div className="page settings">
      <aside className="side">
        <div className="side-brand"><Logo size={30} /><span>Настройки</span></div>
        {SECTIONS.map(([id, name, Icon]) => (
          <button key={id} className={`side-item${section === id ? ' on' : ''}`} onClick={() => setSection(id)}>
            <Icon size={17} />{name}
          </button>
        ))}
      </aside>
      <section className="content" key={section}>
        {section === 'look' && (
          <>
            <h2>Внешний вид</h2>
            <div className="theme-grid">
              {THEMES.map((t) => (
                <button key={t.id} className={`theme-card${settings.theme === t.id ? ' on' : ''}`} onClick={() => set({ theme: t.id })}>
                  <span className="theme-prev" style={{ background: t.bg }}>
                    <i style={{ background: t.fg }} /><i style={{ background: t.fg, opacity: 0.4, width: '40%' }} />
                  </span>
                  <span className="theme-name">{t.name}{settings.theme === t.id && <ICheck size={15} />}</span>
                </button>
              ))}
            </div>
            <div className="card">
              <Toggle label="Показывать панель закладок" hint="Быстрый доступ к сохранённым сайтам под адресной строкой"
                checked={settings.showBookmarksBar} onChange={(v) => set({ showBookmarksBar: v })} />
            </div>
          </>
        )}
        {section === 'search' && <SearchSection settings={settings} set={set} />}
        {section === 'bookmarks' && <BookmarksSection />}
        {section === 'privacy' && <PrivacySection settings={settings} set={set} />}
        {section === 'about' && <About />}
      </section>
    </div>
  );
}

function SearchSection({ settings, set }) {
  const [home, setHome] = useState(settings.homepage);
  useEffect(() => setHome(settings.homepage), [settings.homepage]);
  return (
    <>
      <h2>Поиск и запуск</h2>
      <div className="card">
        <h3>Поисковая система</h3>
        <p className="muted">Используется в адресной строке и на стартовой странице.</p>
        <div className="radios">
          {ENGINES.map(([id, name]) => (
            <label key={id} className={`radio${settings.searchEngine === id ? ' on' : ''}`}>
              <input type="radio" name="engine" checked={settings.searchEngine === id} onChange={() => set({ searchEngine: id })} />{name}
            </label>
          ))}
        </div>
      </div>
      <div className="card">
        <h3>Домашняя страница</h3>
        <p className="muted">Открывается при запуске и по кнопке «Домой». Адрес сайта или valer://newtab.</p>
        <div className="inline">
          <input className="field" value={home} onChange={(e) => setHome(e.target.value)} spellCheck={false}
            onKeyDown={(e) => e.key === 'Enter' && set({ homepage: home })} />
          <button className="btn" onClick={() => set({ homepage: home })}>Сохранить</button>
          <button className="btn ghost" onClick={() => set({ homepage: 'valer://newtab' })}>Стартовая страница VALER</button>
        </div>
      </div>
    </>
  );
}

function BookmarksSection() {
  const bookmarks = useBookmarks();
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const add = (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    let u = url.trim();
    if (!/^[a-z]+:\/\//i.test(u)) u = `https://${u}`;
    api.bookmarks.add({ title: title.trim() || hostOf(u), url: u });
    setTitle(''); setUrl('');
  };
  return (
    <>
      <h2>Закладки</h2>
      <form className="card inline" onSubmit={add}>
        <input className="field" placeholder="Название" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="field grow" placeholder="Адрес сайта" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} />
        <button className="btn" type="submit">Добавить</button>
      </form>
      <div className="card list">
        {bookmarks.length === 0 && <p className="empty">Закладок пока нет. Добавьте сайт выше или нажмите ★ в адресной строке.</p>}
        {bookmarks.map((b) => (
          <div key={b.id} className="row item">
            <span className="avatar">{(b.title || '?').charAt(0).toUpperCase()}</span>
            <button className="link" onClick={() => api.nav.go(b.url)}><b>{b.title}</b><small>{b.url}</small></button>
            <button className="icon-btn" title="Удалить закладку" aria-label="Удалить закладку" onClick={() => api.bookmarks.remove(b.id)}><ITrash size={16} /></button>
          </div>
        ))}
      </div>
    </>
  );
}

function PrivacySection({ settings, set }) {
  const [what, setWhat] = useState({ history: true, cookies: false, cache: true, downloads: false });
  const [done, setDone] = useState(false);
  const clear = async () => {
    await api.privacy.clear(what);
    setDone(true);
    setTimeout(() => setDone(false), 2500);
  };
  const labels = { history: 'История посещений', cookies: 'Файлы cookie и данные сайтов', cache: 'Кэш', downloads: 'Список загрузок' };
  return (
    <>
      <h2>Приватность</h2>
      <div className="card">
        <Toggle label="Сохранять историю посещений" checked={settings.saveHistory} onChange={(v) => set({ saveHistory: v })} />
        <Toggle label="Отправлять сайтам запрос «Не отслеживать»" hint="Заголовки DNT и Sec-GPC"
          checked={settings.doNotTrack} onChange={(v) => set({ doNotTrack: v })} />
        <Toggle label="Блокировать рекламные трекеры" hint="Сторонние запросы к известным рекламным и аналитическим доменам"
          checked={settings.blockTrackers} onChange={(v) => set({ blockTrackers: v })} />
        <Toggle label="Блокировать сторонние cookie" hint="Некоторые сайты (например, виджеты входа) могут работать неправильно"
          checked={settings.blockThirdPartyCookies} onChange={(v) => set({ blockThirdPartyCookies: v })} />
        <Toggle label="Очищать данные при выходе" hint="История, cookie, кэш и загрузки удаляются при закрытии браузера"
          checked={settings.clearOnExit} onChange={(v) => set({ clearOnExit: v })} />
      </div>
      <div className="card">
        <h3>Очистить данные просмотра</h3>
        <div className="checks">
          {Object.keys(labels).map((k) => (
            <label key={k} className="check">
              <input type="checkbox" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} />{labels[k]}
            </label>
          ))}
        </div>
        <div className="inline">
          <button className="btn danger" disabled={!Object.values(what).some(Boolean)} onClick={clear}>Очистить данные</button>
          {done && <span className="ok-note"><ICheck size={16} /> Готово</span>}
        </div>
      </div>
    </>
  );
}

function About() {
  const [info, setInfo] = useState(null);
  useEffect(() => { api.ui.info().then(setInfo); }, []);
  return (
    <>
      <h2>О браузере</h2>
      <div className="card about">
        <Logo size={72} />
        <div>
          <h3>VALER {info && info.version}</h3>
          <p className="muted">Быстрый браузер с тёмным дизайном на движке Chromium.</p>
          {info && <p className="muted">Chromium {info.chrome} · Electron {info.electron}</p>}
        </div>
      </div>
    </>
  );
}
