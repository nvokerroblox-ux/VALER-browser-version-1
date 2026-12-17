import React, { useMemo, useState } from 'react';
import { api, useHistory, timeStr, hostOf } from '../hooks';
import { Logo } from '../Logo';
import { ISearch, ITrash, IClose } from '../icons';

function dayLabel(t) {
  const d = new Date(t); const today = new Date();
  const diff = Math.round((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (diff === 0) return 'Сегодня';
  if (diff === 1) return 'Вчера';
  return d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function History() {
  const items = useHistory();
  const [q, setQ] = useState('');
  const [confirm, setConfirm] = useState(false);

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out = [];
    for (const h of items) {
      if (s && !`${h.title} ${h.url}`.toLowerCase().includes(s)) continue;
      const label = dayLabel(h.time);
      let g = out[out.length - 1];
      if (!g || g.label !== label) { g = { label, rows: [] }; out.push(g); }
      g.rows.push(h);
    }
    return out;
  }, [items, q]);

  return (
    <div className="page narrow">
      <header className="page-head">
        <div className="side-brand"><Logo size={30} /><h1>История</h1></div>
        <label className="search-field"><ISearch size={16} />
          <input placeholder="Поиск по истории" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className={`btn ${confirm ? 'danger' : 'ghost'}`} disabled={!items.length}
          onClick={() => { if (confirm) { api.history.clear(); setConfirm(false); } else setConfirm(true); }}
          onBlur={() => setConfirm(false)}>
          <ITrash size={15} />{confirm ? 'Точно очистить?' : 'Очистить историю'}
        </button>
      </header>
      {groups.length === 0 && <p className="empty big">{q ? 'Ничего не найдено.' : 'История пуста. Посещённые сайты появятся здесь.'}</p>}
      {groups.map((g) => (
        <section key={g.label} className="card list">
          <h3 className="group">{g.label}</h3>
          {g.rows.map((h) => (
            <div key={h.id} className="row item">
              <span className="time">{timeStr(h.time)}</span>
              <button className="link" onClick={() => api.nav.go(h.url)}><b>{h.title}</b><small>{hostOf(h.url)}</small></button>
              <button className="icon-btn" title="Удалить из истории" aria-label="Удалить из истории" onClick={() => api.history.remove(h.id)}><IClose size={15} /></button>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
