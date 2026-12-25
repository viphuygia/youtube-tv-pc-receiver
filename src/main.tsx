import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import KaraokeTVApp from './karaoke/KaraokeTVApp.tsx';
import KaraokeRemoteApp from './karaoke/KaraokeRemoteApp.tsx';
import './index.css';

const pathname = window.location.pathname.toLowerCase();

let RootComponent = App;
if (pathname === '/karaoke/remote' || pathname.startsWith('/karaoke/remote/')) {
  RootComponent = KaraokeRemoteApp;
} else if (pathname === '/karaoke' || pathname.startsWith('/karaoke/')) {
  RootComponent = KaraokeTVApp;
}

createRoot(document.getElementById('root')!).render(<RootComponent />);
