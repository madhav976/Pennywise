'use client';

import Link from 'next/link';
import { useState } from 'react';
import { usePennywise } from '@/context/pennywise-context';
import { apiFetch } from '@/lib/api-client';

export default function DeleteAccount() {
  const {user,signOut,isAuthLoading} = usePennywise();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  return <main className="max-w-md mx-auto px-6 py-16 space-y-6">
    <Link href={user ? '/dashboard':'/login'}>← Back to PennyWise</Link>
    <h1 className="text-3xl font-bold">Delete your PennyWise profile</h1>
    <p>This permanently removes your login, profile, accounts, transactions, receipts, transfers, goals and recurring records from the active database. This cannot be undone.</p>
    <p>Sign out on other devices to clear offline copies. Provider backups and information previously sent to Google may remain under their retention policies. <Link className="underline" href="/privacy">Privacy Policy</Link></p>
    {isAuthLoading ? <p>Checking account…</p> : !user ?
      <Link className="inline-block rounded-full bg-[#DFFF52] p-4" href="/login?next=/delete-account">Sign in to delete your profile</Link> :
      <form className="grid gap-4" onSubmit={async event=>{
        event.preventDefault();
        if (busy) return;
        const fields = new FormData(event.currentTarget);
        setBusy(true);
        setError('');
        try {
          const response = await apiFetch('/api/auth/delete',{
            method:'DELETE',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({password:fields.get('password'),confirmation:fields.get('confirmation')}),
          });
          if ([404,405].includes(response.status)) {setError('The server needs an update before account deletion is available.');return;}
          if (!response.ok) {setError((await response.json()).error || 'Deletion failed.');return;}
          window.alert('Your PennyWise profile was deleted.');
          await signOut();
        } catch { setError('Could not confirm deletion. Check your connection and sign-in status.'); }
        finally {setBusy(false);}
      }}>
        <strong>{user.email}</strong>
        <label>Current password<input className="mt-2 w-full p-3 rounded-xl" name="password" type="password" autoComplete="current-password" required/></label>
        <label>Type DELETE to confirm<input className="mt-2 w-full p-3 rounded-xl" name="confirmation" pattern="DELETE" autoComplete="off" required/></label>
        <p role="alert">{error}</p>
        <button disabled={busy} className="bg-red-700 text-white p-4 rounded-full">{busy?'Deleting…':'Permanently delete my profile'}</button>
      </form>}
  </main>;
}
