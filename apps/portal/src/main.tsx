import { startInstallableApp } from '@aos/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createApp } from './router';
import './styles/app.css';

// No UiRoot and no font files: the portal uses no toasts, tooltips or motion, and
// the phone's own font, so a first visit on a slow connection downloads less.
const { queryClient, router } = createApp();
startInstallableApp();

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('The #root element is missing from index.html');

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
