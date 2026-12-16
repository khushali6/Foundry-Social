import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/jetbrains-mono';
import { App } from './App';
import './styles.css';
import { initAuth } from './auth';

void initAuth().catch(() => { /* the server still refuses unsigned requests */ }).finally(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>));
