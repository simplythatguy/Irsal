import { runtimeEnv } from './server';

/** Guests receive the same browser key as Studio, so it must stay restricted to Maps and to Irsal's referrers. */
export function mapsConfigurationResponse() {
  const env = runtimeEnv() as ReturnType<typeof runtimeEnv> & {
    GOOGLE_MAPS_BROWSER_KEY?: string;
    GOOGLE_MAPS_KEY_MODE?: string;
    GOOGLE_MAPS_MAP_ID?: string;
  };
  const key = env.GOOGLE_MAPS_BROWSER_KEY?.trim();
  return Response.json(
    key
      ? {
          available: true,
          key,
          mode: env.GOOGLE_MAPS_KEY_MODE === 'demo' ? 'demo' : 'production',
          mapId: env.GOOGLE_MAPS_MAP_ID?.trim() || 'DEMO_MAP_ID',
        }
      : { available: false },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
