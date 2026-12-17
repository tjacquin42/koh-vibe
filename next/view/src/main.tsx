// Fonts are bundled, never fetched: the web view's security policy blocks
// Google Fonts, and the panel has to render the same offline.
import '@fontsource-variable/bricolage-grotesque/opsz.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createBridge } from './bridge';

const root = document.getElementById('root');
if (root !== null) {
  const bridge = createBridge();
  // Outside the editor the page shows a sample: fetched there only, so the extension's bundle leaves it out.
  const preview = bridge.inEditor ? Promise.resolve(undefined) : import('./fixture');
  void preview.then((sample) =>
    createRoot(root).render(
      <StrictMode>
        <App bridge={bridge} preview={sample} />
      </StrictMode>,
    ),
  );
}
