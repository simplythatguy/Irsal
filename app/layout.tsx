import type { Metadata, Viewport } from 'next';
import { Geist_Mono } from 'next/font/google';
import { headers } from 'next/headers';
import { STUDIO_ROUTE_BOOT_SCRIPT } from '@/lib/home-route';
import './globals.css';
import '@fontsource-variable/inter/opsz.css';
import './tokens.css';
import './brand.css';
import './auth.css';
import './loading.css';
import './landing.css';

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
  preload: false,
});

export const metadata: Metadata = {
  title: {
    default: 'Irsal \u00b7 Event workspace',
    template: '%s \u00b7 Irsal',
  },
  description:
    'Plan events, create posters, prepare social posts, and manage RSVPs and guest check-in in one workspace.',
  metadataBase: new URL('https://irsal.ai'),
  openGraph: {
    type: 'website',
    siteName: 'Irsal',
    title: 'Irsal',
    description:
      'Describe your event once. Irsal plans it, designs the posters, writes the posts and runs the door.',
    images: [
      {
        url: '/og.jpg?v=8',
        width: 1200,
        height: 630,
        alt: 'The Irsal logo surrounded by a wall of event posters.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Irsal',
    description:
      'Describe your event once. Irsal plans it, designs the posters, writes the posts and runs the door.',
    images: ['/og.jpg?v=8'],
  },
  manifest: '/manifest.webmanifest?v=2',
  icons: {
    icon: [
      { url: '/favicon-32.png?v=2', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-192.png?v=2', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png?v=2',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get('x-irsal-nonce') ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: STUDIO_ROUTE_BOOT_SCRIPT }}
        />
      </head>
      <body className={`${geistMono.variable} antialiased`}>{children}</body>
    </html>
  );
}
