import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installPressFeedback } from './audio/pressFeedback';
import { markDiscordPhone } from './discord/sdk';
import { startSplash } from './splash';
import './index.css';
import './styles/look.css';
import './styles/press.css';
import './styles/logo.css';

installPressFeedback();
markDiscordPhone();
startSplash();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
