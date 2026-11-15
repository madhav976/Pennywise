import { Metadata } from 'next';
import { LoginForm } from '@/components/auth/login-form';

export const metadata: Metadata = {
  title: 'Sign In — Pennywise',
  description: 'Sign in to your Pennywise personal expense tracker.',
};

export default function LoginPage() {
  return <LoginForm />;
}
