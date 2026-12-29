import policies from '@/lib/policies.json';
import Link from 'next/link';

export default function Policy() {
  return <main className="mx-auto max-w-xl px-6 py-16 space-y-6 leading-relaxed">
    <Link href="/">← PennyWise</Link>
    <h1 className="text-3xl font-bold">Privacy Policy</h1>
    {policies.privacy.slice(1).map(([title,body])=><section key={title}>
      <h2 className="font-bold">{title}</h2><p>{body}</p>
    </section>)}
    <footer className="flex flex-wrap gap-4 underline">
      <Link href="/delete-account">Delete profile</Link>
      <a href="https://github.com/madhav976/Pennywise/issues">Public support</a>
      <a href="https://ai.google.dev/gemini-api/terms">Gemini terms</a>
    </footer>
  </main>;
}
