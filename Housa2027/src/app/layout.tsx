import type { Metadata, Viewport } from 'next';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter';
import InitColorSchemeScript from '@mui/material/InitColorSchemeScript';
import { Providers } from '@/components/Providers';
import { AppShell } from '@/components/AppShell';
import { getMe } from '@/features/agent/server';

export const metadata: Metadata = {
  title: { default: 'Housa: see what your home would net you', template: '%s · Housa' },
  description: 'Housa is where agents compete to sell your home, on your terms. See your cash at close, list privately, and compare offers from Dallas–Fort Worth agents.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Housa brand type is Avenir (installed on Apple devices). Nunito Sans is the closest free match for everyone else. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito+Sans:wght@400;600;700;800&display=swap" />
      </head>
      <body>
        <InitColorSchemeScript attribute="class" defaultMode="dark" />
        <AppRouterCacheProvider options={{ enableCssLayer: true }}>
          <Providers>
            <AppShell agentName={getMe().name}>{children}</AppShell>
          </Providers>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
