import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/rubik/400.css';
import '@fontsource/rubik/500.css';
import '@fontsource/rubik/700.css';
import '@fontsource/rubik/800.css';
import '@fontsource/oswald/500.css';
import '@fontsource/oswald/600.css';
import '@fontsource/oswald/700.css';
import '../ui/theme.css';
import { Crash } from './ui/Crash';
import { OperationApp } from './ui/OperationApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Crash>
      <OperationApp />
    </Crash>
  </StrictMode>,
);
