import { Metadata } from 'next';
import { MobileAppShell } from '@/components/layout/mobile-app-shell';

export const metadata: Metadata = {
  title: 'Dashboard — Pennywise',
  description: 'Manage personal expenses, AI receipt scans, goals, and accounts.',
};

export default function DashboardPage() {
  return <MobileAppShell />;
}
