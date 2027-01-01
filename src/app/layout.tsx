import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import '@/components/site/site.css';
import '@/components/desktop/desktop.css';
import { BrowserFrame } from '@/components/desktop/viewport';
import { PennywiseProvider } from '@/context/pennywise-context';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Pennywise — AI Personal Expense Tracker',
  description:
    'Track everyday spending, scan receipts and plan savings with PennyWise on Android and the web.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#F5F7F3',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const native = process.env.CAPACITOR_BUILD === 'true';
  return (
    <html lang="en" data-pw-web={native ? undefined : 'true'} className={plusJakarta.variable}>
      <body className="font-sans antialiased selection:bg-[#DFFF52] selection:text-[#191B19]">
        <PennywiseProvider nativeBuild={native}>
          {native ? children : <BrowserFrame>{children}</BrowserFrame>}
        </PennywiseProvider>
      </body>
    </html>
  );
}

