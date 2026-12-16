import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installBrowserBack } from './backButton';
import './styles.css';

// Só no navegador: o APK tem entrada própria (`mobile/src/main.tsx`) e usa o voltar do Android.
installBrowserBack();

createRoot(document.getElementById('root')!).render(<App />);
