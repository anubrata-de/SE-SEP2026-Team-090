import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import './index.css';

function Scaffold() {
  return (
    <main className="container py-16">
      <h1 className="text-3xl font-bold">Mentor Connect</h1>
      <p className="mt-2 text-muted-foreground">Frontend scaffold. Pages arrive in the next commits.</p>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <Scaffold />
  </StrictMode>,
);
