import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './themes.css';

const THEMES = new Set(['classic', 'aurora', 'sky', 'midnight', 'sakura']);
let initialTheme = 'aurora';
try {
  const savedTheme = window.localStorage.getItem('playpick.theme');
  if (THEMES.has(savedTheme)) initialTheme = savedTheme;
} catch {
  // The saved state remains the source of truth when storage is unavailable.
}
document.documentElement.dataset.theme = initialTheme;

createRoot(document.getElementById('root')).render(<App />);
