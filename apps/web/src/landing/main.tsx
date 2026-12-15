import { createRoot } from 'react-dom/client';
import '@fontsource-variable/host-grotesk';
import Enter from './Enter';
import Landing from './Landing';
import './landing.css';

// Without access, the server answers the app's addresses with this same page: there it asks for the code.
createRoot(document.getElementById('root')!).render(/\/(app|memories)\/?$/.test(location.pathname) ? <Enter /> : <Landing />);
