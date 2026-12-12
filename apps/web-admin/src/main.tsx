import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'sonner';
import { App } from './App';
import { OfflineBanner, UpdatePrompt } from './components/Pwa';
import { I18nProvider } from './lib/i18n';
import { listenForInstallPrompt } from './lib/pwa';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, staleTime: 15_000 } },
});

// Catch the browser's install offer early; it can fire before React has mounted.
listenForInstallPrompt();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <OfflineBanner />
        <App />
        <UpdatePrompt />
        <Toaster position="top-right" richColors closeButton />
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
);
