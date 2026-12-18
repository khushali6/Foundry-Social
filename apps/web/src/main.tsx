import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/instrument-serif/400.css';
import '@fontsource-variable/jetbrains-mono';
import { App } from './App';
import './styles.css';
import { initAuth } from './auth';

// Ovelle was called Foundry: carry this browser's saved layout choices (foundry.* keys) over to the new names once.
try { for (const k of Object.keys(localStorage)) if (k.startsWith('foundry.')) { const n = `ovelle.${k.slice(8)}`; if (localStorage.getItem(n) === null) localStorage.setItem(n, localStorage.getItem(k) ?? ''); localStorage.removeItem(k); } } catch { /* storage unavailable */ }

void initAuth().catch(() => { /* the server still refuses unsigned requests */ }).finally(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>));
