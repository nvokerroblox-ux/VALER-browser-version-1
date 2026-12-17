import React from 'react';
import { api, useDownloads, fmtBytes, timeStr } from '../hooks';
import { Logo } from '../Logo';
import { IOpen, IFolder, IPause, IPlay, IClose, ITrash } from '../icons';

const STATE = { progressing: 'Загружается', paused: 'Приостановлено', completed: 'Завершено', cancelled: 'Отменено', interrupted: 'Прервано' };

export function Downloads() {
  const items = useDownloads();
  const hasFinished = items.some((d) => !['progressing', 'paused'].includes(d.state));
  return (
    <div className="page narrow">
      <header className="page-head">
        <div className="side-brand"><Logo size={30} /><h1>Загрузки</h1></div>
        <span className="grow" />
        <button className="btn ghost" disabled={!hasFinished} onClick={() => api.downloads.clear()}><ITrash size={15} />Очистить список</button>
      </header>
      {items.length === 0 && <p className="empty big">Загрузок пока нет. Скачанные файлы сохраняются в папку «Загрузки».</p>}
      <div className="list-stack">
        {items.map((d) => {
          const live = d.state === 'progressing' || d.state === 'paused';
          const pct = d.total > 0 ? Math.min(100, Math.round((d.received / d.total) * 100)) : 0;
          return (
            <div key={d.id} className="card dl">
              <div className="dl-main">
                <b className="dl-name" title={d.path}>{d.name}</b>
                <small className="muted">
                  {STATE[d.state]} · {live ? `${fmtBytes(d.received)}${d.total > 0 ? ` из ${fmtBytes(d.total)}` : ''}` : fmtBytes(d.received || d.total)} · {timeStr(d.time)}
                </small>
                {live && <div className="bar"><i className={d.total > 0 ? '' : 'indet'} style={{ width: d.total > 0 ? `${pct}%` : undefined }} /></div>}
              </div>
              <div className="dl-actions">
                {live && <button className="icon-btn" title={d.state === 'paused' ? 'Продолжить' : 'Пауза'} aria-label="Пауза" onClick={() => api.downloads.pause(d.id)}>{d.state === 'paused' ? <IPlay size={16} /> : <IPause size={16} />}</button>}
                {live && <button className="icon-btn" title="Отменить" aria-label="Отменить" onClick={() => api.downloads.cancel(d.id)}><IClose size={16} /></button>}
                {d.state === 'completed' && <button className="icon-btn" title="Открыть файл" aria-label="Открыть файл" onClick={() => api.downloads.open(d.id)}><IOpen size={16} /></button>}
                {d.state === 'completed' && <button className="icon-btn" title="Показать в папке" aria-label="Показать в папке" onClick={() => api.downloads.show(d.id)}><IFolder size={16} /></button>}
                {!live && <button className="icon-btn" title="Удалить из списка" aria-label="Удалить из списка" onClick={() => api.downloads.remove(d.id)}><ITrash size={16} /></button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
