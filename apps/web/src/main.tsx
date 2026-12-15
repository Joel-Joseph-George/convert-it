import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider, createRouter } from '@tanstack/react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { routeTree } from './routeTree.gen';
import { initInstallPrompt } from './features/pwa/installPrompt';
import { initLaunchQueue } from './features/share/launchInbox';
import { offerReloadOnStaleChunks, watchForUpdates } from './features/pwa/updatePrompt';
import './styles/globals.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

const rootElement = document.getElementById('root');
if (rootElement && !rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </React.StrictMode>
  );
}

initInstallPrompt();
// Files opened with ConvertIt from the computer's "Open with" menu go to the share page.
initLaunchQueue(() => {
  if (router.state.location.pathname !== '/share') void router.navigate({ to: '/share' });
});
offerReloadOnStaleChunks();

// Installable PWA: offline shell, cached vendor assets and "Share → ConvertIt".
// Production only, so the dev server never serves stale modules from the cache.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => watchForUpdates(registration))
      .catch((error: unknown) => {
        console.warn('Service worker registration failed', error);
      });
  });
}
