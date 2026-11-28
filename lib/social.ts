import { devOffline, runtimeEnv } from './server';
import * as legacy from './social-postproxy';
import * as modern from './zernio-accounts';
import type { SocialPlatform } from './social-contract';
export type { SocialAccount } from './social-contract';
export {
  postproxy,
  PostproxyError,
  safeProviderMessage,
  mapSocial,
  ownedSocialGroups,
} from './social-postproxy';
export const socialProvider = () =>
  runtimeEnv().SOCIAL_PROVIDER ||
  (runtimeEnv().ZERNIO_API_KEY?.trim() ? 'zernio' : 'postproxy');
export const socialConfigured = () =>
  socialProvider() === 'zernio'
    ? !!runtimeEnv().ZERNIO_API_KEY?.trim()
    : legacy.socialConfigured();
// WhatsApp sandbox is a separate messaging surface, never simulated post analytics.
export const socialSandbox = () =>
  devOffline() || (socialProvider() === 'postproxy' && legacy.socialSandbox());
export const publishingConfigured = () =>
  socialConfigured() &&
  !!runtimeEnv().PUBLISH_QUEUE &&
  !!runtimeEnv().SOCIAL_MEDIA_SIGNING_KEY;
export const listSocialAccounts = (force = true) =>
  socialProvider() === 'zernio'
    ? modern.listZernioAccounts(force)
    : legacy.listSocialAccounts(force);
export const connectSocialAccount = (
  input: {
    platform: SocialPlatform;
    requestId: string;
    profileId?: string;
    returnTo: string;
  },
  origin: string,
) =>
  socialProvider() === 'zernio'
    ? modern.connectZernioAccount(input, origin)
    : legacy.connectSocialAccount(input, origin);
export const disconnectSocialAccount = (
  profileId: string,
  requestId: string,
) =>
  socialProvider() === 'zernio'
    ? modern.disconnectZernioAccount(profileId, requestId)
    : legacy.disconnectSocialAccount(profileId, requestId);
