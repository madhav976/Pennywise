'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { MobileAppShell } from '@/components/layout/mobile-app-shell';
import { LoginForm } from '@/components/auth/login-form';
import { SignupForm } from '@/components/auth/signup-form';
import { ForgotPasswordForm } from '@/components/auth/forgot-password-form';
import { ResetPasswordForm } from '@/components/auth/reset-password-form';

export default function HomePage() {
  const pathname = usePathname();

  if (pathname === '/login') {
    return <LoginForm />;
  }
  if (pathname === '/signup') {
    return <SignupForm />;
  }
  if (pathname === '/forgot-password') {
    return <ForgotPasswordForm />;
  }
  if (pathname === '/reset-password') {
    return <ResetPasswordForm />;
  }

  return <MobileAppShell />;
}
