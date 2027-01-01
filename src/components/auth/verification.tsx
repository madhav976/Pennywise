'use client';

import { useEffect, useState, type ReactNode, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, Clock3, Globe, Mail, RefreshCw, ShieldCheck, Smartphone, Sparkles } from 'lucide-react';
import { apiFetch, isCapacitorNative } from '@/lib/api-client';
import { androidLoginIntent, pendingSignup, rememberSignup, secondsRemaining, startResendDelay } from '@/lib/verification';

const primary = 'flex items-center justify-center gap-2 rounded-full h-12 w-full bg-[#191B19] text-white text-sm font-semibold shadow-pw-card hover:bg-[#303630] active:scale-[.99] transition disabled:opacity-60';
const secondary = 'flex items-center justify-center gap-2 text-sm font-semibold min-h-11 hover:underline';
const field = 'w-full h-12 px-4 rounded-2xl bg-white border border-[#D9E1D7] text-sm focus:outline-none focus:ring-2 focus:ring-[#2E7D32]/40';

function VerificationScreen({ state, title, children }: {
  state: 'success' | 'inbox' | 'expired';
  title: string;
  children: ReactNode;
}) {
  const Icon = state === 'success' ? Check : state === 'inbox' ? Mail : Clock3;
  return (
    <main className="min-h-dvh bg-[#E4EAE0] text-[#191B19] flex justify-center">
      <div className="max-w-[430px] w-full bg-[#F5F7F3] flex flex-col px-6 pt-[calc(2rem+env(safe-area-inset-top,0px))] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] shadow-pw-elevated">
        <div className="flex items-center gap-2.5">
          <span className="grid place-items-center w-10 h-10 rounded-2xl bg-[#191B19] text-[#DFFF52]"><Sparkles size={20}/></span>
          <span className="text-lg font-semibold tracking-tight">PennyWise</span>
        </div>
        <section className="my-auto py-10 text-center motion-safe:animate-fadeIn">
          <div aria-hidden="true" className="mx-auto mb-7 relative grid place-items-center w-32 h-32 rounded-full border border-dashed border-[#AEC4A7]">
            <span className="absolute h-3 w-3 right-3 top-3 rounded-full bg-[#C7ED40] ring-4 ring-[#F5F7F3]" />
            <Sparkles className="absolute left-0 bottom-4 text-[#40783B] bg-[#F5F7F3]" size={19}/>
            <div className="grid place-items-center w-24 h-24 rounded-full bg-[#E2EFDA]">
              <div className="grid place-items-center rounded-full bg-[#28723C] text-white w-[70px] h-[70px] shadow-pw-card">
                <Icon size={state === 'success' ? 40 : 32} strokeWidth={state === 'success' ? 3 : 2}
                  className={state === 'success' ? 'pw-verified-check' : ''}/>
              </div>
            </div>
          </div>
          <h1 className="text-[28px] leading-tight tracking-tight font-bold">{title}</h1>
          {children}
        </section>
        <div className="flex justify-center items-center gap-1.5 text-xs text-[#586257]">
          <ShieldCheck className="text-[#28723C]" size={15}/> PennyWise account security
        </div>
      </div>
    </main>
  );
}

export function EmailVerified() {
  const [intent, setIntent] = useState('');
  useEffect(() => {
    if (/Android/i.test(navigator.userAgent)) setIntent(androidLoginIntent(window.location.origin));
  }, []);
  return (
    <VerificationScreen state="success" title="Email verified!">
      <p className="text-sm leading-6 text-[#555F54] mt-3 mb-8 mx-auto max-w-[310px]">
        Your PennyWise account is ready. Sign in on the app or website to access your dashboard.
      </p>
      {intent && <a className={primary} href={intent}>
        <Smartphone size={17} className="text-[#DFFF52]"/> Open PennyWise App
      </a>}
      <Link href="/login" className={intent ? secondary + ' mt-2' : primary}>
        <Globe size={16}/> Sign in on Website {!intent && <ArrowRight size={17} className="text-[#DFFF52]"/>}
      </Link>
      <p className="mt-6 text-xs text-[#626B60] leading-5">
        {intent ? 'If the app doesn’t open, launch PennyWise on your phone.' : 'Using Android? Open PennyWise on your phone to sign in.'}
        <br/>You can close this page.
      </p>
    </VerificationScreen>
  );
}

export function VerificationInbox({ address = '' }: { address?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(address);
  const [sentTo, setSentTo] = useState(address);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [remaining, setRemaining] = useState(address ? 60 : 0);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (address) return;
    const query = new URLSearchParams(window.location.search);
    setReason(query.has('expired') ? 'expired' : query.has('retry') ? 'retry' : '');
    void pendingSignup().then(value => setEmail(current => current || value));
  }, [address]);

  useEffect(() => {
    const tick = () => setRemaining(secondsRemaining());
    tick();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  useEffect(() => {
    if (!sentTo || !isCapacitorNative()) return;
    // Returning from a mail app is a navigation hint, never proof of verification.
    const resume = () => {
      if (document.visibilityState === 'visible') router.replace('/login');
    };
    document.addEventListener('visibilitychange', resume);
    return () => document.removeEventListener('visibilitychange', resume);
  }, [sentTo, router]);

  async function resend(event: FormEvent) {
    event.preventDefault();
    if (sending || secondsRemaining()) return;
    const target = (sentTo || email).trim();
    setSending(true);
    setNotice('');
    setError('');
    try {
      const result = await apiFetch('/api/auth/resend', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: target }),
      });
      const body = await result.json();
      if (result.status === 429 || (result.ok && body.success)) {
        startResendDelay();
        setRemaining(60);
      }
      if (!result.ok || !body.success) {
        setError(body.error || 'Unable to send the email. Please try again.');
        return;
      }
      await rememberSignup(target);
      setSentTo(target);
      setNotice('New link requested. Use the newest email in your inbox.');
    } catch {
      setError('Unable to reach PennyWise. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  }

  const expired = !sentTo && reason === 'expired';
  const title = sentTo ? 'Check your inbox' : expired ? 'Link expired or already used' :
    reason === 'retry' ? 'Couldn’t verify this link' : 'Resend verification email';
  return (
    <VerificationScreen state={expired ? 'expired' : 'inbox'} title={title}>
      <p className="mt-3 mb-6 text-sm leading-6 text-[#555F54]">
        {sentTo ? <>If your account needs verification, look for a confirmation link at
          <strong className="block text-[#191B19] break-all mt-1">{sentTo}</strong></> :
          expired ? 'If you’ve verified your email, sign in. Otherwise, request a new link below.' :
          reason === 'retry' ? 'Try opening the latest email again, or request a new link.' :
          'Enter the email you used to create your account.'}
      </p>
      {sentTo && <Link href="/login" replace className={primary}>Continue to sign in <ArrowRight size={17} className="text-[#DFFF52]"/></Link>}
      <form onSubmit={resend} className="mt-4 space-y-3">
        {!sentTo && <label className="block text-left text-xs font-semibold">Email address
          <input type="email" required autoComplete="email" maxLength={254} value={email} disabled={sending}
            onChange={event => setEmail(event.target.value)} className={field + ' mt-2'} />
        </label>}
        {sentTo && <p className="text-xs text-[#626B60]">Can’t find it? Check your spam folder.</p>}
        <button type="submit" disabled={sending || remaining > 0}
          className={sentTo ? secondary + ' w-full disabled:text-[#606C5D] disabled:no-underline' : primary}>
          <RefreshCw size={15} className={sending ? 'animate-spin' : ''}/>
          {sending ? 'Requesting…' : remaining ? 'Resend in ' + remaining + 's' : 'Resend verification email'}
        </button>
        {error && <p role="alert" className="text-xs text-[#B42318]">{error}</p>}
        <p role="status" className="text-xs text-[#28723C]">{notice}</p>
      </form>
      {!sentTo && <Link href="/login" className={secondary}>Back to sign in</Link>}
    </VerificationScreen>
  );
}
