import { Metadata } from 'next';
import { SignupForm } from '@/components/auth/signup-form';

export const metadata: Metadata = {
  title: 'Create Account — Pennywise',
  description: 'Create a new Pennywise personal expense account.',
};

export default function SignupPage() {
  return <SignupForm />;
}
