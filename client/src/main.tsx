import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installPressFeedback } from './audio/pressFeedback';
import { markDiscordPhone } from './discord/sdk';
import './index.css';
import './styles/look.css';
import './styles/press.css';

installPressFeedback();
markDiscordPhone();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
