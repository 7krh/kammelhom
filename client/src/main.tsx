import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installPressFeedback } from './audio/pressFeedback';
import { watchPip } from './discord/pip';
import { isRunningInsideDiscord, markDiscordPhone } from './discord/sdk';
import { startSplash } from './splash';
import './index.css';
import './styles/look.css';
import './styles/press.css';
import './styles/logo.css';
import './styles/pip.css';
import './styles/clean.css';

installPressFeedback();
markDiscordPhone();
watchPip(isRunningInsideDiscord());
startSplash();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
