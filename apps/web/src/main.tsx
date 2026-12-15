import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/roboto-mono';
import { App } from './App';
import './styles.css';
import { initAuth } from './auth';

void initAuth().catch(() => { /* the server still refuses unsigned requests */ }).finally(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>));
