import '@fontsource-variable/baloo-2';
import '../../../assets/fonts/fonts.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startLook } from './data/look';
import { StoreProvider } from './data/store';
import { Compact } from './screens/Compact';
import './style.css';

startLook();
const view = location.hash.slice(1);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>{view === 'popup' || view === 'widget' ? <Compact kind={view} /> : <App />}</StoreProvider>
  </StrictMode>,
);
