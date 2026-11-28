'use client';
import { clearLegacyLoadingHints } from '@/lib/loading-state';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { exitReasons } from '@/lib/account-deletion-policy';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { accountRequest, type Profile } from './account-request';
import { toast } from '@/lib/notifications';

export type SecurityAction =
  | 'email'
  | 'enable-mfa'
  | 'disable-mfa'
  | 'delete-account';
type Phase =
  | 'intro'
  | 'verify-email'
  | 'verify-mfa'
  | 'apply-action'
  | 'new-email-code'
  | 'enroll-mfa'
  | 'confirm-deletion';

export function AccountSecurityDialog({
  action,
  profile,
  onClose,
  onMfaChange,
}: {
  action: SecurityAction;
  profile: Profile;
  onClose: () => void;
  onMfaChange: (enabled: boolean) => void;
}) {
  const [phase, setPhase] = useState<Phase>('intro');
  const [email, setEmail] = useState('');
  const [reasons, setReasons] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [enrollment, setEnrollment] = useState<{
    qrCode: string;
    secret: string;
  } | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const submitting = useRef(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const identityStep = phase === 'verify-email' || phase === 'verify-mfa';
  const codeStep =
    identityStep || phase === 'new-email-code' || phase === 'enroll-mfa';
  useEffect(() => {
    if (codeStep && !busy) codeInput.current?.focus();
  }, [phase, codeStep, busy]);
  const heading =
    action === 'delete-account' &&
    (phase === 'intro' || phase === 'confirm-deletion')
      ? 'Delete your account'
      : phase === 'intro'
        ? action === 'email'
          ? 'Change email address'
          : action === 'enable-mfa'
            ? 'Set up two-factor authentication'
            : 'Turn off two-factor authentication'
        : identityStep
          ? 'Verify your identity'
          : phase === 'new-email-code'
            ? 'Verify your new email'
            : phase === 'enroll-mfa'
              ? 'Connect your authenticator'
              : 'Continue your update';
  const description =
    action === 'delete-account' && phase === 'intro'
      ? 'Your account, designs, revision history and uploaded images will be permanently deleted. First, we’ll verify your identity.'
      : phase === 'confirm-deletion'
        ? 'This cannot be undone. You’ll be signed out on every device, and your data will be scheduled for permanent deletion.'
        : phase === 'intro'
          ? action === 'email'
            ? 'Enter your new address. We’ll verify both emails before making the change.'
            : action === 'enable-mfa'
              ? 'You’ll verify your identity, then connect an authenticator app.'
              : 'We’ll verify your identity before removing the extra sign-in step.'
          : phase === 'verify-email'
            ? `Enter the six-digit code sent to ${profile.email}.`
            : phase === 'verify-mfa'
              ? 'Enter the six-digit code from your current authenticator app.'
              : phase === 'new-email-code'
                ? `Enter the code sent to ${email.trim().toLowerCase()}. Your designs will stay with your account.`
                : phase === 'enroll-mfa'
                  ? 'Scan the QR code with your authenticator app, then enter its six-digit code.'
                  : 'Your identity is verified. Continue to finish the update.';

  async function run(task: () => Promise<void>) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  async function finishVerification() {
    // Retain a retry step if delivery/enrollment fails after consuming the code.
    setPhase('apply-action');
    setCode('');
    if (action === 'email') {
      await accountRequest('/email', {
        action: 'start',
        email: email.trim().toLowerCase(),
      });
      setPhase('new-email-code');
    } else if (action === 'enable-mfa') {
      const result = await accountRequest('/mfa', { action: 'start' });
      if (!result.qrCode || !result.secret)
        throw new Error('Authenticator setup could not be started.');
      setEnrollment({ qrCode: result.qrCode, secret: result.secret });
      setPhase('enroll-mfa');
    } else if (action === 'delete-account') {
      setPhase('confirm-deletion');
    } else {
      await accountRequest('/mfa', { action: 'disable' });
      onMfaChange(false);
      toast.success('Two-factor authentication turned off.');
      onClose();
    }
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async () => {
      if (phase === 'intro') {
        await accountRequest('/verify', { action: 'send' });
        setResendAt(Date.now() + 30000);
        setPhase('verify-email');
      } else if (identityStep) {
        const result = await accountRequest('/verify', {
          action: phase === 'verify-email' ? 'email' : 'mfa',
          code,
        });
        if (result.mfaRequired) {
          setCode('');
          setPhase('verify-mfa');
        } else await finishVerification();
      } else if (phase === 'confirm-deletion') {
        await accountRequest(
          '/delete',
          { confirmation, reasons, other },
          'DELETE',
        );
        clearLegacyLoadingHints();
        window.location.replace('/?account=closed');
      } else if (phase === 'apply-action') await finishVerification();
      else if (phase === 'new-email-code') {
        await accountRequest('/email', { action: 'confirm', code });
        clearLegacyLoadingHints();
        window.location.replace('/');
      } else {
        await accountRequest('/mfa', { action: 'confirm', code });
        setEnrollment(null);
        onMfaChange(true);
        toast.success('Two-factor authentication enabled.');
        onClose();
      }
    });
  }
  async function close() {
    if (phase === 'intro') {
      onClose();
      return;
    }
    await run(async () => {
      // Pending setup expires server-side; a failed cleanup must not trap the dialog.
      if (enrollment)
        await accountRequest('/mfa', { action: 'cancel' }).catch(() => {});
      await accountRequest('/verify', { action: 'cancel' }).catch(() => {});
      setEnrollment(null);
      onClose();
    });
  }
  const step = phase === 'intro' ? 1 : identityStep ? 2 : 3;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) void close();
      }}
    >
      <DialogContent className="account-dialog" showCloseButton={!busy}>
        <div className="account-step-label">
          <span>Step {step} of 3</span>
        </div>
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} aria-busy={busy}>
          {phase === 'intro' && action === 'email' && (
            <label className="account-field" htmlFor="account-new-email">
              New email address
              <Input
                id="account-new-email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                placeholder="you@example.com"
                disabled={busy}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
          )}
          {phase === 'intro' && action === 'delete-account' && (
            <fieldset className="account-exit-reasons" disabled={busy}>
              <legend>
                What made you leave? <span>(Optional)</span>
              </legend>
              <p>Select any that apply.</p>
              {exitReasons.map((reason) => (
                <label key={reason.value} className="account-exit-reason">
                  <Checkbox
                    checked={reasons.includes(reason.value)}
                    onCheckedChange={(checked) =>
                      setReasons((previous) =>
                        checked
                          ? [...previous, reason.value]
                          : previous.filter((value) => value !== reason.value),
                      )
                    }
                  />
                  <span>{reason.label}</span>
                </label>
              ))}
              {reasons.includes('other') && (
                <label className="account-field" htmlFor="account-exit-other">
                  Tell us more (optional)
                  <Textarea
                    id="account-exit-other"
                    value={other}
                    maxLength={1000}
                    rows={3}
                    placeholder="What could we improve?"
                    onChange={(event) => setOther(event.target.value)}
                  />
                </label>
              )}
            </fieldset>
          )}
          {phase === 'confirm-deletion' && (
            <label
              className="account-field"
              htmlFor="account-delete-confirmation"
            >
              Type DELETE to confirm
              <Input
                id="account-delete-confirmation"
                value={confirmation}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </label>
          )}
          {enrollment && phase === 'enroll-mfa' && (
            <div className="account-authenticator">
              <Image
                unoptimized
                src={enrollment.qrCode}
                alt="Authenticator setup QR code"
                width={192}
                height={192}
              />
              <details>
                <summary>Can’t scan the code?</summary>
                <p>Enter this setup key in your authenticator:</p>
                <code>{enrollment.secret}</code>
              </details>
            </div>
          )}
          {codeStep && (
            <label className="account-field" key={phase} htmlFor="account-code">
              {phase === 'verify-email' || phase === 'new-email-code'
                ? 'Email verification code'
                : 'Authenticator code'}
              <Input
                id="account-code"
                ref={codeInput}
                className="account-code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={code}
                disabled={busy}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                }
              />
            </label>
          )}
          {error && (
            <p className="account-error" role="alert">
              {error}
            </p>
          )}
          {phase === 'verify-email' && (
            <Button
              type="button"
              variant="ghost"
              className="account-resend"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (Date.now() < resendAt)
                    throw new Error(
                      'Wait a moment before requesting another code.',
                    );
                  await accountRequest('/verify', { action: 'send' });
                  setResendAt(Date.now() + 30000);
                  toast.success('A new code has been sent.');
                })
              }
            >
              Send a new code
            </Button>
          )}
          <div className="account-dialog-actions">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void close()}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={phase === 'confirm-deletion' ? 'destructive' : 'default'}
              className={
                phase === 'confirm-deletion' ? 'confirm-destructive' : undefined
              }
              disabled={
                busy ||
                (phase === 'confirm-deletion' && confirmation !== 'DELETE') ||
                (codeStep && code.length !== 6) ||
                (phase === 'intro' &&
                  action === 'email' &&
                  (!email.trim() ||
                    email.trim().toLowerCase() === profile.email))
              }
            >
              {busy
                ? 'Please wait…'
                : phase === 'confirm-deletion'
                  ? 'Permanently delete account'
                  : phase === 'enroll-mfa'
                    ? 'Enable 2FA'
                    : phase === 'new-email-code'
                      ? 'Save email'
                      : 'Continue'}
            </Button>
          </div>
          {phase === 'enroll-mfa' && (
            <p className="account-footnote">
              Keep access to your authenticator. For account recovery, contact
              team@irsal.ai.
            </p>
          )}
          {phase === 'new-email-code' && (
            <p className="account-footnote">
              You’ll sign in again after your email is updated.
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
