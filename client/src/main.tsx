import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installPressFeedback } from './audio/pressFeedback';
import { preloadCoreCardAssets } from './components/cards/cardAssets';
import './index.css';

preloadCoreCardAssets();
installPressFeedback();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
