'use client';
import { ValueRow } from '@/components/ui/value-row';
import { createContext, useContext, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { StudioUser } from '@/lib/auth-policy';
import { toast } from '@/lib/notifications';
import { clearLegacyLoadingHints } from '@/lib/loading-state';

export const SessionContext = createContext<StudioUser | null>(null);

/** Sign out; `row` draws it as a value row in an account list. */
export function SignOutButton({ row = false }: { row?: boolean } = {}) {
  const user = useContext(SessionContext);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  async function signOut() {
    setBusy(true);
    try {
      const response = await fetch('/api/auth/sign-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!response.ok) throw new Error('Sign out failed');
      clearLegacyLoadingHints();
      window.location.replace('/');
    } catch {
      toast.error('Could not sign out. Check your connection and try again.');
      setBusy(false);
    }
  }
  if (row)
    return <ValueRow label={busy ? 'Signing out…' : 'Sign out'} disabled={busy} onClick={() => void signOut()} />;
  return (
    <Button
      variant="outline"
      className="profile-sign-out"
      type="button"
      aria-label="Sign out"
      title="Sign out"
      disabled={busy}
      onClick={() => void signOut()}
    >
      {busy ? 'Signing out…' : 'Sign out'}
    </Button>
  );
}
