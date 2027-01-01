'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, CalendarDays, ChevronLeft, ChevronRight, CirclePlus, House,
  LogOut, MessageSquareText, PanelLeftClose, PanelLeftOpen, Repeat2, ScanLine,
  Settings, Sparkles, Target, Wallet, type LucideIcon } from 'lucide-react';
import { type NavTab, usePennywise } from '@/context/pennywise-context';
import { formatMonthLabel } from '@/lib/money';

const pages: Record<NavTab, [string, LucideIcon]> = {
  home: ['Dashboard', House],
  transactions: ['Transactions', ArrowLeftRight],
  accounts: ['Accounts', Wallet],
  goals: ['Savings goals', Target],
  recurring: ['Recurring bills', Repeat2],
  calendar: ['Calendar', CalendarDays],
  'ai-chat': ['PennyWise AI', MessageSquareText],
};

const groups: [string, NavTab[]][] = [
  ['Workspace', ['home', 'transactions', 'accounts']],
  ['Planning', ['goals', 'recurring', 'calendar']],
  ['Assistant', ['ai-chat']],
];

const preference = 'pennywise.sidebar.compact';

export function Sidebar() {
  const { user, activeTab, setActiveTab, openSettingsSheet, signOut, isSigningOut } = usePennywise();
  const [collapsed, setCompact] = useState(false);
  const [tablet, setTablet] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const compact = tablet ? !drawer : collapsed;
  const toggleRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1120px)');
    function update() {
      setTablet(media.matches);
      setDrawer(false);
    }
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    try { setCompact(localStorage.getItem(preference) === '1'); } catch { /* optional preference */ }
  }, []);
  function toggle() {
    if (tablet) return setDrawer(!drawer);
    setCompact(!compact);
    try { localStorage.setItem(preference, compact ? '0' : '1'); } catch { /* still works in memory */ }
  }
  useEffect(() => { window.scrollTo(0, 0); }, [activeTab]);
  const name = user?.fullName || user?.email || 'Profile';
  return <>
    {drawer && <button className="desk-scrim" aria-label="Close sidebar" tabIndex={-1} onClick={() => setDrawer(false)}/>}
    <aside className="desk-side" data-compact={compact} data-drawer={drawer}
      onBlur={e => { if (drawer && !e.currentTarget.contains(e.relatedTarget)) setDrawer(false); }}
      onKeyDown={e => {
        if (drawer && e.key === 'Escape') {
          setDrawer(false);
          toggleRef.current?.focus();
        }
      }}
      onClick={e => {
        if (drawer && e.target instanceof Element && !e.target.closest('.desk-collapse')) setDrawer(false);
      }}>
    <div className="desk-brand">
      <button onClick={() => setActiveTab('home')} aria-label="PennyWise home"><i><Sparkles/></i><span>PennyWise</span></button>
      <button ref={toggleRef} aria-expanded={!compact} onClick={toggle} className="desk-collapse" title={compact ? 'Expand sidebar' : 'Collapse sidebar'}>
        {compact ? <PanelLeftOpen/> : <PanelLeftClose/>}
      </button>
    </div>
    <nav aria-label="Main navigation">
      {groups.map(([label, tabs]) => <div key={label}>
        <h2>{label}</h2>
        {tabs.map(tab => {
          const [name, Icon] = pages[tab];
          return <button key={tab} title={name} aria-label={name}
            aria-current={activeTab === tab ? 'page' : undefined} onClick={() => setActiveTab(tab)}>
            <Icon/><span>{name}</span>
          </button>;
        })}
      </div>)}
    </nav>
    <div className="desk-profile">
      <button title="Settings" aria-label="Settings" onClick={openSettingsSheet}><Settings/><span>Settings</span></button>
      <button onClick={() => void signOut()} disabled={isSigningOut} title="Log out" aria-label="Log out"><LogOut/><span>Log out</span></button>
      <button className="desk-user" title="Profile and preferences" aria-label="Profile and preferences" onClick={openSettingsSheet}>
        <i>{name.slice(0,1).toUpperCase()}</i><span>{name}<small>My profile</small></span>
      </button>
    </div>
    </aside>
  </>;
}

export function Toolbar() {
  const { activeTab, user, openAddFlow, selectedMonth, setSelectedMonth, today } = usePennywise();
  const home = activeTab === 'home';
  function shift(delta: number) {
    const [year, month] = selectedMonth.split('-').map(Number);
    setSelectedMonth(new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 7));
  }
  return <header className="desk-bar">
    <div className="desk-identity">
      <div>{home ? 'Dashboard' : pages[activeTab][0]}</div>
      <time dateTime={today}>{new Date(today + 'T12:00:00').toLocaleDateString('en-GB', {weekday:'short', day:'numeric', month:'short', year:'numeric'})}</time>
    </div>
    <div className="desk-actions">
      <button onClick={() => openAddFlow('scan')} title="Scan receipt" aria-label="Scan receipt"><ScanLine/><span>Scan receipt</span></button>
      <button onClick={() => openAddFlow('chooser')}><CirclePlus/>Add transaction</button>
    </div>
    {home && <div className="desk-greeting">
      <h1>Welcome back{user?.fullName?.trim() ? ', ' + user.fullName.trim().split(/\s+/)[0] : ''}</h1>
      <div className="desk-period">
        <button aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft/></button>
        <span>{formatMonthLabel(selectedMonth)}</span>
        <button aria-label="Next month" onClick={() => shift(1)}><ChevronRight/></button>
      </div>
    </div>}
  </header>;
}
