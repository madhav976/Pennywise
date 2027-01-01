import Link from 'next/link';
import { ArrowUpRight, Download, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import './site.css';

export const repo = 'https://github.com/madhav976/Pennywise';

export function Brand() {
  return <Link href="/" className="pw-brand"><span><Sparkles aria-hidden size={23}/></span>PennyWise</Link>;
}

export function SiteFrame({children}: {children: ReactNode}) {
  return <div className="pw-site">
    <header className="pw-wrap pw-header">
      <Brand />
      <nav aria-label="Explore PennyWise"><a href="/#features">Features</a><a href="/#how">How it works</a><a href="/#faq">FAQ</a></nav>
      <div className="pw-actions">
        <Link href="/login">Log in</Link>
        <Link href="/signup" className="pw-button pw-outline">Sign up</Link>
        <Link href="/install" className="pw-button"><Download size={16}/>Install</Link>
      </div>
    </header>
    <main>{children}</main>
    <footer className="pw-wrap pw-footer">
      <Brand/>
      <nav aria-label="Resources">
        <Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/delete-account">Delete account</Link>
        <a href={repo + '/issues'}>Support</a><a href={repo + '/releases'}>GitHub Releases <ArrowUpRight size={14}/></a>
      </nav>
    </footer>
  </div>;
}
