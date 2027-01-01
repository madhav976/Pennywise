'use client';

import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

import dynamic from 'next/dynamic';

const Preview = dynamic(() => import('@/components/site/preview').then(m => m.Preview));
const Desktop = createContext(false);
const query = '(min-width: 768px)';
const matches = () => window.matchMedia(query).matches;
function subscribe(update: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

export const useDesktop = () => useContext(Desktop);
const authRoutes = new Set(['/login', '/signup', '/verify-email', '/email-verified', '/forgot-password', '/reset-password']);

// Only mounted by the browser layout. Native exports always inherit false, even on tablets.
export function BrowserFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const wide = useSyncExternalStore(subscribe, matches, () => false);
  if (authRoutes.has(path)) {
    return <div className="desk-auth">
      <aside aria-hidden="true">
        <div><h2>Your money,<br/>made <em>simple.</em></h2>
          <p>Spending, savings and upcoming bills in one place.</p></div>
        {wide && <Preview/>}
      </aside>
      {children}
    </div>;
  }
  return <Desktop.Provider value={wide && path === '/dashboard'}>{children}</Desktop.Provider>;
}
