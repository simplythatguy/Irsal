'use client';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import Link from 'next/link';
import { StudioNotifications } from '@/components/studio/notifications';
import { toast } from '@/lib/notifications';
import type { StudioUser } from '@/lib/auth-policy';
import { SessionContext } from './session-context';
import { formatPageTitle } from '@/lib/home-route';
import { loadStudioModule } from '@/lib/studio-entry';
import { StudioReadCache } from '@/components/studio/read-cache';
import { StudioBoot } from './studio-boot';
import { useStudioSettings } from '@/hooks/use-studio-settings';

type StudioModule =
  | { status: 'loading' }
  | {
      status: 'ready';
      Component: typeof import('@/components/studio/main').default;
    }
  | { status: 'failed' };

async function authRequest(path: string, body?: unknown) {
  const response = await fetch('/api/auth/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const result = (await response.json()) as {
    user?: StudioUser | null;
    error?: string;
    mfaRequired?: boolean;
  };
  if (!response.ok)
    throw new Error(result.error ?? 'Sign-in could not be completed.');
  return result;
}

export default function StudioAccess() {
  const [user, setUser] = useState<StudioUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code' | 'mfa'>('email');
  const [busy, setBusy] = useState(false);
  const [studioModule, setStudioModule] = useState<StudioModule>({
    status: 'loading',
  });
  const submitting = useRef(false);
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void loadStudioModule()
      .then((module) => {
        if (active)
          setStudioModule({ status: 'ready', Component: module.default });
      })
      .catch(() => {
        if (active) setStudioModule({ status: 'failed' });
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const location = new URL(window.location.href);
    const authError = location.searchParams.get('auth_error');
    if (location.searchParams.get('account') === 'closed') {
      toast.success(
        'Your account is closed. Permanent data deletion is in progress.',
      );
      location.searchParams.delete('account');
      window.history.replaceState(window.history.state, '', location);
    }
    if (authError) {
      toast.error(
        authError === 'access_denied'
          ? 'You do not have access.'
          : 'Google sign-in could not be completed. Please try again.',
      );
      location.searchParams.delete('auth_error');
      window.history.replaceState(window.history.state, '', location);
    }
    void authRequest('session')
      .then((result) => {
        if (active) {
          setUser(result.user ?? null);
          if (result.mfaRequired) setStep('mfa');
        }
      })
      .catch((error: Error) => {
        if (active) toast.error(error.message);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!checking && !user) {
      document.title = formatPageTitle(
        step === 'mfa' ? 'Two-Factor Authentication' : 'Sign In',
      );
    }
  }, [checking, user, step]);

  useEffect(() => {
    if (step !== 'email') codeInput.current?.focus();
  }, [step]);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || checking) return;
    submitting.current = true;
    setBusy(true);
    try {
      if (step === 'email') {
        await authRequest('sign-in', { email });
        setEmail(email.trim().toLowerCase());
        setStep('code');
      } else {
        const result = await authRequest(
          step === 'mfa' ? 'mfa' : 'verify',
          step === 'mfa' ? { code } : { email, code },
        );
        if (result.mfaRequired) {
          setCode('');
          setStep('mfa');
        }
        if (result.user) {
          setCode('');
          setUser(result.user);
        }
      }
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (checking) {
    return <StudioBoot />;
  }

  if (user) {
    if (studioModule.status === 'loading') return <StudioBoot />;
    if (studioModule.status === 'failed')
      return (
        <main className="irsal-sign-in">
          <SignInTheme />
          <div className="irsal-sign-in-content" role="alert">
            <h1 className="irsal-sign-in-title">Studio could not load</h1>
            <button
              type="button"
              className="irsal-sign-in-submit"
              onClick={() => window.location.reload()}
            >
              Reload Studio
            </button>
          </div>
        </main>
      );
    const Studio = studioModule.Component;
    return (
      <SessionContext.Provider value={user}>
        <StudioReadCache key={user.id}>
          <Studio />
        </StudioReadCache>
      </SessionContext.Provider>
    );
  }

  return (
    <main className="irsal-sign-in">
      <SignInTheme />
      <div className="irsal-sign-in-content">
        <Link className="irsal-sign-in-brand" href="/" aria-label="Irsal home">
          {/* Static brand asset; keep the auth wordmark aligned with the studio. */}
          {/* oxlint-disable-next-line next/no-img-element */}
          <img src="/irsal-icon.png" width={38} height={38} alt="" />
          <span className="irsal-sign-in-wordmark">
            irsal<span>.</span>
          </span>
        </Link>
        <h1 className="irsal-sign-in-title">
          {step === 'email'
            ? 'Sign in'
            : step === 'mfa'
              ? 'Authenticator code'
              : 'Check your email'}
        </h1>
        <form
          onSubmit={(event) => void submit(event)}
          aria-label="Sign in"
          aria-busy={busy || checking}
        >
          {step === 'email' ? (
            <>
              <button
                type="button"
                className="irsal-google-sign-in"
                disabled={busy || checking}
                onClick={() => window.location.assign('/api/auth/google')}
              >
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                >
                  <path
                    fill="#4285F4"
                    d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-1.99 3.02v2.51h3.23c1.89-1.74 2.98-4.31 2.98-7.36Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.23-2.51c-.9.6-2.04.97-3.39.97-2.61 0-4.83-1.77-5.62-4.15H3.04v2.59A10 10 0 0 0 12 22Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M6.38 13.9a6 6 0 0 1 0-3.8V7.51H3.04a10 10 0 0 0 0 8.98l3.34-2.59Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.95c1.47 0 2.79.51 3.82 1.51l2.86-2.86A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.96 5.51l3.34 2.59C7.17 7.72 9.39 5.95 12 5.95Z"
                  />
                </svg>
                Continue with Google
              </button>
              <span className="irsal-sign-in-divider">or</span>
              <label className="sr-only" htmlFor="sign-in-email">
                Email
              </label>
              <input
                id="sign-in-email"
                type="email"
                name="email"
                autoComplete="email"
                placeholder="Email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                maxLength={254}
                disabled={busy}
              />
              <button
                className="irsal-sign-in-submit"
                type="submit"
                disabled={busy || checking}
              >
                {busy ? 'Sending code…' : 'Continue with email'}
              </button>
            </>
          ) : (
            <>
              <label className="sr-only" htmlFor="sign-in-code">
                Six-digit verification code
              </label>
              <p className="irsal-sign-in-hint" id="sign-in-code-hint">
                {step === 'mfa'
                  ? 'Enter the six-digit code from your authenticator app.'
                  : `Enter the six-digit code sent to ${email}.`}
              </p>
              <input
                ref={codeInput}
                id="sign-in-code"
                className="irsal-sign-in-code"
                aria-describedby="sign-in-code-hint"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                }
                required
                disabled={busy}
              />
              <button
                className="irsal-sign-in-submit"
                type="submit"
                disabled={busy || code.length !== 6}
              >
                {busy ? 'Signing in…' : 'Continue'}
              </button>
              <button
                type="button"
                className="irsal-sign-in-back"
                disabled={busy}
                onClick={() =>
                  void (async () => {
                    setBusy(true);
                    try {
                      await authRequest('sign-out', {});
                      setCode('');
                      setStep('email');
                    } catch (error) {
                      toast.error((error as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  })()
                }
              >
                Back to sign in
              </button>
            </>
          )}
        </form>
      </div>
      <div className="auth-notifications">
        <StudioNotifications />
      </div>
    </main>
  );
}

function SignInTheme() {
  useStudioSettings();
  return null;
}
