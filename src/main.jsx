import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { api, useSettings } from './hooks';
import { Browser } from './chrome/Browser';
import { NewTab } from './pages/NewTab';
import { Settings } from './pages/Settings';
import { History } from './pages/History';
import { Downloads } from './pages/Downloads';

const ROUTES = {
  chrome: [Browser, 'VALER'],
  newtab: [NewTab, 'Новая вкладка'],
  settings: [Settings, 'Настройки'],
  history: [History, 'История'],
  downloads: [Downloads, 'Загрузки'],
};
const routeOf = () => {
  const r = location.hash.replace(/^#\//, '');
  return ROUTES[r] ? r : 'newtab';
};

function App() {
  const [route, setRoute] = useState(routeOf());
  const settings = useSettings();

  useEffect(() => {
    const onHash = () => setRoute(routeOf());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    if (settings) document.documentElement.dataset.theme = settings.theme;
  }, [settings]);
  useEffect(() => { document.title = ROUTES[route][1]; }, [route]);

  if (!api) return <p style={{ padding: 24 }}>Откройте приложение через Electron (npm start).</p>;
  const Page = ROUTES[route][0];
  return <Page settings={settings} />;
}

createRoot(document.getElementById('root')).render(<App />);
