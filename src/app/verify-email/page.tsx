import { VerificationInbox } from '@/components/auth/verification';

export const metadata = { title: 'Verify your email — PennyWise', robots: { index: false } };

export default function Page() {
  return <VerificationInbox />;
}
