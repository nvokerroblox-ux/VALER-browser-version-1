import React, { useEffect, useRef, useState } from 'react';
import { api, useBookmarks } from '../hooks';
import { Logo } from '../Logo';
import { ISearch } from '../icons';

const QUICK = [
  { title: 'Google', url: 'https://www.google.com', c: ['#4285f4', '#34a853'] },
  { title: 'YouTube', url: 'https://www.youtube.com', c: ['#ff0033', '#a30026'] },
  { title: 'Яндекс', url: 'https://yandex.ru', c: ['#fc3f1d', '#ffb400'] },
  { title: 'ВКонтакте', url: 'https://vk.com', c: ['#2787f5', '#1b5fb4'] },
  { title: 'Википедия', url: 'https://ru.wikipedia.org', c: ['#6b7280', '#374151'] },
  { title: 'GitHub', url: 'https://github.com', c: ['#7c5cff', '#2b1d6b'] },
  { title: 'Telegram', url: 'https://web.telegram.org', c: ['#2aabee', '#1a7bb8'] },
  { title: 'Reddit', url: 'https://www.reddit.com', c: ['#ff4500', '#b83200'] },
];

function Constellation() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let w = 0; let h = 0; let raf = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pts = [];
    const resize = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(90, Math.floor((w * h) / 16000));
      while (pts.length < n) pts.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25 });
      pts.length = n;
    };
    const tick = () => {
      const rgb = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim() || '139,92,246';
      ctx.clearRect(0, 0, w, h);
      for (const p of pts) {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > w) p.vx *= -1;
        if (p.y < 0 || p.y > h) p.vy *= -1;
      }
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        ctx.fillStyle = `rgba(${rgb},0.7)`;
        ctx.beginPath(); ctx.arc(a.x, a.y, 1.6, 0, 6.283); ctx.fill();
        for (let j = i + 1; j < pts.length; j++) {
          const b = pts[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 140) {
            ctx.strokeStyle = `rgba(${rgb},${0.22 * (1 - d / 140)})`;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    resize();
    window.addEventListener('resize', resize);
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, []);
  return <canvas ref={ref} className="constellation" />;
}

function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const hm = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const date = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="clock">
      <div className="clock-time">{hm}<span className="clock-sec">{String(now.getSeconds()).padStart(2, '0')}</span></div>
      <div className="clock-date">{date}</div>
    </div>
  );
}

export function NewTab({ settings }) {
  const [q, setQ] = useState('');
  const bookmarks = useBookmarks();
  const engine = { google: 'Google', yandex: 'Яндекс', duckduckgo: 'DuckDuckGo', bing: 'Bing' }[settings?.searchEngine] || 'Google';
  const marks = bookmarks
    .filter((b) => !QUICK.some((x) => x.url.replace(/\/$/, '') === b.url.replace(/\/$/, '')))
    .slice(0, 8);

  const submit = (e) => { e.preventDefault(); if (q.trim()) api.nav.go(q); };

  return (
    <div className="newtab">
      <div className="aurora"><i /><i /><i /></div>
      <Constellation />
      <main className="nt-main">
        <div className="wordmark-wrap">
          <Logo size={64} />
          <h1 className="wordmark">VALER</h1>
        </div>
        <Clock />
        <form className="nt-search" onSubmit={submit}>
          <ISearch size={20} />
          <input autoFocus spellCheck={false} autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder={`Поиск в ${engine} или адрес сайта`} aria-label="Поиск" />
          <button type="submit">Найти</button>
        </form>
        <div className="quick">
          {QUICK.map((l) => <Tile key={l.url} l={l} />)}
        </div>
        {marks.length > 0 && (
          <div className="quick small">
            {marks.map((b) => <Tile key={b.id} l={{ title: b.title, url: b.url, c: ['#6d4aff', '#2b1d6b'] }} />)}
          </div>
        )}
      </main>
    </div>
  );
}

function Tile({ l }) {
  return (
    <button className="tile" onClick={() => api.nav.go(l.url)} title={l.url}>
      <span className="tile-i" style={{ background: `linear-gradient(135deg, ${l.c[0]}, ${l.c[1]})` }}>
        {l.title.trim().charAt(0).toUpperCase()}
      </span>
      <span className="tile-t">{l.title}</span>
    </button>
  );
}
