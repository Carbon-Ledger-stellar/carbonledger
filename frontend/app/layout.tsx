import './globals.css';
import type { Metadata } from 'next';
import { StyleRegistry } from '../lib/style-registry';
import { ThemeProvider } from '../lib/theme-context';
import Navbar from '../components/Navbar';
import ServiceWorkerRegistration from '../components/ServiceWorkerRegistration';
import AppProviders from '../components/AppProviders';
import RealtimeNotificationProvider from '../components/RealtimeNotificationProvider';
import LocaleProvider from '../components/LocaleProvider';
import ErrorBoundary from '../components/ErrorBoundary';
import PauseBanner from '../components/PauseBanner';
import en from '../public/locales/en/common.json';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'),
  title: 'Carbon Ledger',
  description: 'Carbon credit marketplace and tracking platform',
  viewport: 'width=device-width, initial-scale=1',
  openGraph: {
    siteName: 'Carbon Ledger',
    type: 'website',
  },
};

async function getPauseStatus(): Promise<boolean> {
  const baseUrl =
    process.env.NEXT_PUBLIC_API_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    'http://localhost:3000';
  try {
    const res = await fetch(`${baseUrl}/api/pause-status`, {
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { paused?: boolean };
    return data?.paused === true;
  } catch {
    return false;
  }
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isPaused = await getPauseStatus();

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=yes" />

        {/* PWA / Web App Manifest */}
        <link rel="manifest" href="/manifest.json" />

        {/* Theme colour — matches manifest theme_color */}
        <meta name="theme-color" content="#059669" />

        {/* iOS / Safari PWA support */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="CarbonLedger" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />

        {/* Favicon */}
        <link rel="icon" href="/icons/icon-192.png" type="image/png" />
        {/*
          Sets data-theme synchronously before first paint (#967, #1410).
          Without this, ThemeProvider's useEffect (which reads localStorage)
          can't run until after hydration, so every load flashes the light
          theme for a moment even when the user picked dark — this blocking
          script runs before the browser paints anything, so there's no flash.
          It restores the persisted preference from localStorage and falls
          back to the system theme via prefers-color-scheme when none is set.
        */}
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('theme');var r=(t==='light'||t==='dark')?t:(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.setAttribute('data-theme', r);document.documentElement.style.colorScheme=r;}catch(e){}})();`,
          }}
        />

        {/*
          Critical above-the-fold CSS inlined in <head> so the first paint
          already has the correct layout/theme and no unstyled flash occurs
          on slow (3G) connections (#1774). Kept intentionally small and
          in sync with globals.css tokens.
        */}
        <style
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `:root{--bg:#ffffff;--fg:#111827;--muted:#6b7280;--surface:#f9fafb;--border:#e5e7eb;--accent:#059669;--accent-fg:#ffffff}html[data-theme="dark"]{--bg:#0b1220;--fg:#f9fafb;--muted:#9ca3af;--surface:#111827;--border:#1f2937;--accent:#10b981;--accent-fg:#052e16}*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:0}html{background:var(--bg);color-scheme:light}html[data-theme="dark"]{color-scheme:dark}body{background:var(--bg);color:var(--fg);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;line-height:1.5;-webkit-font-smoothing:antialiased}.skip-link{position:absolute;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden}.skip-link:focus{position:static;width:auto;height:auto;padding:.5rem 1rem;background:var(--accent);color:var(--accent-fg)}header,nav{min-height:56px}main{min-height:60vh}`,
          }}
        />
      </head>
       <body>
         <StyleRegistry>
           <ErrorBoundary>
             <LocaleProvider initialMessages={en}>
               <a href="#main-content" className="skip-link">Skip to main content</a>
               <ServiceWorkerRegistration />
               <ThemeProvider>
                 <AppProviders>
                   <RealtimeNotificationProvider>
                     <Navbar />
                     {isPaused && <PauseBanner />}
                     <main id="main-content">
                       {children}
                     </main>
                   </RealtimeNotificationProvider>
                 </AppProviders>
               </ThemeProvider>
             </LocaleProvider>
           </ErrorBoundary>
         </StyleRegistry>
       </body>
    </html>
  );
}
