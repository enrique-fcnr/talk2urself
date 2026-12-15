import { createRoot } from 'react-dom/client';
import '@fontsource-variable/host-grotesk';
import Landing from './Landing';
import './landing.css';

createRoot(document.getElementById('root')!).render(<Landing />);
