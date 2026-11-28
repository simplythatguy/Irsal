'use client';
import { useRef, useState } from 'react';
import { api } from '@/lib/client';

export function TicketRecovery({ slug, open }: { slug: string; open: boolean }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [error, setError] = useState('');
  // Closing keeps the email and any ambiguous attempt, so reopening offers a fresh request.
  const [shown, setShown] = useState(open);
  if (shown !== open) {
    setShown(open);
    if (!open) { setNotice(''); setError(''); }
  }
  const attempt = useRef<{ email: string; requestId: string } | null>(null);
  const lock = useRef(false);
  async function recover() {
    if (lock.current) return;
    const address = email.trim().toLowerCase();
    if (!address) return;
    const value = attempt.current?.email === address ? attempt.current : { email: address, requestId: crypto.randomUUID() };
    attempt.current = value;
    lock.current = true; setBusy(true); setError('');
    try {
      await api<{ message: string }>('/api/events/public/' + encodeURIComponent(slug) + '/recover', { method: 'POST', body: JSON.stringify(value) });
      attempt.current = null;
      setNotice('If a saved confirmation is available for that email, it will be sent to the registered address. You can also contact the organizer for help.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Please try again in a few minutes.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <div className="public-event-recovery">{notice ? <output>{notice}</output> : <form onSubmit={(event) => { event.preventDefault(); void recover(); }}>
      <p>Use the email address from your registration. Confirmation links are private.</p>
      <label htmlFor="ticket-recovery-email">Registration email</label>
      <input id="ticket-recovery-email" type="email" autoComplete="email" required maxLength={254} value={email} disabled={busy} onChange={(event) => setEmail(event.target.value)} />
      {error && <p className="public-event-error" role="alert">{error}</p>}
      <button className="public-event-primary" type="submit" disabled={busy || !email.trim()}>{busy ? 'Requesting…' : 'Request confirmation'}</button>
    </form>}</div>;
}
