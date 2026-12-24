import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import AdminApp from './AdminApp';
import { comeBack } from './route';
import './english/shell';
import '../index.css';
import './admin.css';

const signInFailed = comeBack();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AdminApp signInFailed={signInFailed} />
  </StrictMode>
);
