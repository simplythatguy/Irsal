'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardContent } from '@/components/ui/card';
import { ValueList, ValueRow } from '@/components/ui/value-row';
import { TabsContent } from '@/components/ui/tabs';
import { toast } from '@/lib/notifications';
import { SignOutButton } from './session-context';
import {
  accountRequest,
  notifyProfileUpdated,
  type Profile,
} from './account-request';
import {
  AccountSecurityDialog,
  type SecurityAction,
} from './account-security-dialog';
import { ProfilePhotoEditor } from './profile-photo-editor';
import { useReadCache } from '@/components/studio/read-cache';
import { LoadingIndicator } from '@/components/loading-indicator';

function ProfileLoading({ security = false }: { security?: boolean }) {
  return (
    <LoadingIndicator
      label={security ? 'Loading security settings' : 'Loading account'}
      page
    />
  );
}

function ProfileSection({
  embedded,
  value,
  children,
}: {
  embedded: boolean;
  value: string;
  children: ReactNode;
}) {
  return embedded ? (
    <section className="settings-panel">{children}</section>
  ) : (
    <TabsContent value={value} className="settings-panel">
      {children}
    </TabsContent>
  );
}

export function ProfileSettings({
  embedded = false,
  onSaved,
}: {
  embedded?: boolean;
  /** Replaces the success toast when the host screen shows its own saved state. */
  onSaved?: () => void;
}) {
  const cache = useReadCache();
  const [profile, setProfile] = useState<Profile | null>(
    () => cache.peek<Profile>('profile') ?? null,
  );
  const [firstName, setFirstName] = useState(() => profile?.firstName ?? '');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<SecurityAction | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  useEffect(() => {
    let active = true;
    void cache
      .read('profile', () => accountRequest(''))
      .then((result) => {
        if (active) {
          setProfile(result as Profile);
          setFirstName(result.firstName ?? '');
        }
      })
      .catch((error: Error) => {
        if (active) setLoadError(error.message);
      });
    return () => {
      active = false;
    };
  }, [cache]);
  function updateProfile(changes: Partial<Profile>) {
    const current = cache.peek<Profile>('profile') ?? profile;
    if (current) cache.remember('profile', { ...current, ...changes });
    setProfile((previous) =>
      previous ? { ...previous, ...changes } : previous,
    );
    notifyProfileUpdated(changes);
  }
  async function saveName() {
    if (submitting.current || !profile || firstName.trim() === profile.firstName) return;
    submitting.current = true;
    setBusy(true);
    try {
      const result = await accountRequest('', { firstName }, 'PUT');
      setFirstName(result.firstName ?? '');
      updateProfile({ firstName: result.firstName ?? '' });
      if (onSaved) onSaved();
      else toast.success('Profile saved.');
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  async function savePhoto(blob: Blob) {
    const response = await fetch('/api/auth/profile/avatar', {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: blob,
    });
    const result = (await response.json()) as {
      avatarUrl?: string;
      error?: string;
    };
    if (!response.ok)
      throw new Error(result.error ?? 'Your photo could not be saved.');
    updateProfile({ avatarUrl: result.avatarUrl ?? null });
    if (onSaved) onSaved();
    else toast.success('Profile photo updated.');
  }
  async function removePhoto() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await accountRequest('/avatar', {}, 'DELETE');
      updateProfile({ avatarUrl: null });
      if (onSaved) onSaved();
      else toast.success('Profile photo removed.');
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const loadingError = (
    <Card className="settings-card">
      <CardContent className="settings-loading">
        {loadError ? <p role="alert">{loadError}</p> : null}
      </CardContent>
    </Card>
  );
  return (
    <>
      <ProfileSection embedded={embedded} value="account">
        {!profile ? (
          loadError ? (
            loadingError
          ) : (
            <ProfileLoading />
          )
        ) : (
          <>
            <ValueList className="profile-rows">
              <ValueRow
                label={<label htmlFor="profile-first-name">First name</label>}
                control={
                  <Input
                    id="profile-first-name"
                    className="v2m-row-text"
                    name="given-name"
                    autoComplete="on"
                    maxLength={100}
                    value={firstName}
                    placeholder="Add"
                    onChange={(event) => setFirstName(event.target.value)}
                    onBlur={() => void saveName()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
                    }}
                  />
                }
              />
              <ValueRow
                label="Photo"
                aria-label={profile.avatarUrl ? 'Change photo' : 'Upload photo'}
                disabled={busy}
                onClick={() => fileInput.current?.click()}
                value={
                  <Avatar className="profile-avatar">
                    {profile.avatarUrl && <AvatarImage src={profile.avatarUrl} alt="Your profile photo" />}
                    <AvatarFallback>{(profile.firstName.trim() || profile.email).slice(0, 1).toUpperCase()}</AvatarFallback>
                  </Avatar>
                }
              />
              {profile.avatarUrl && <ValueRow label="Remove photo" disabled={busy} onClick={() => void removePhoto()} />}
              <ValueRow label="Email" aria-label="Change email" value={profile.email} onClick={() => setAction('email')} />
            </ValueList>
            <input
              ref={fileInput}
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-label="Upload profile photo"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                const chosen = event.target.files?.[0];
                event.target.value = '';
                if (!chosen) return;
                if (
                  !['image/jpeg', 'image/png', 'image/webp'].includes(chosen.type) ||
                  chosen.size > 10000000 ||
                  !chosen.size
                ) {
                  toast.error('Choose a JPG, PNG, or WebP photo smaller than 10 MB.');
                  return;
                }
                setPhoto(chosen);
              }}
            />
          </>
        )}
      </ProfileSection>
      <ProfileSection embedded={embedded} value="security">
        {!profile ? (
          loadError ? (
            loadingError
          ) : (
            <ProfileLoading security />
          )
        ) : (
          <>
            <ValueList className="profile-rows">
              <ValueRow
                label="Two-factor authentication"
                aria-label={profile.mfaEnabled ? 'Turn off two-factor authentication' : 'Set up two-factor authentication'}
                value={profile.mfaEnabled ? 'Authenticator app' : 'Off'}
                tone={profile.mfaEnabled ? 'done' : undefined}
                onClick={() => setAction(profile.mfaEnabled ? 'disable-mfa' : 'enable-mfa')}
              />
            </ValueList>
            <ValueList className="profile-rows">
              <SignOutButton row />
              <ValueRow label="Delete account" data-danger="" onClick={() => setAction('delete-account')} />
            </ValueList>
          </>
        )}
      </ProfileSection>
      {profile && action && (
        <AccountSecurityDialog
          action={action}
          profile={profile}
          onClose={() => setAction(null)}
          onMfaChange={(mfaEnabled) => updateProfile({ mfaEnabled })}
        />
      )}
      {photo && (
        <ProfilePhotoEditor
          file={photo}
          onClose={() => setPhoto(null)}
          onSave={savePhoto}
        />
      )}
    </>
  );
}
