import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { environment } from './config';

function Placeholder() {
  return <p>MOP: {environment.label || 'рабочая база'}</p>;
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Placeholder />
    </StrictMode>,
  );
}
