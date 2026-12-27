import React from 'react';
import ReactDOM from 'react-dom/client';
import { optionsPageThemeCss } from '@/lib/theme';
import App from './App';
import './style.css';

// 主题 Token 与浮窗同源（lib/theme.ts），这里注入成 :root 变量
const themeStyle = document.createElement('style');
themeStyle.textContent = optionsPageThemeCss();
document.head.appendChild(themeStyle);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
