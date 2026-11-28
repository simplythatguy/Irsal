import { mapsConfigurationResponse } from '@/lib/maps-config';

/** The read-only map on public event pages; it carries no account or event data. */
export function GET() {
  return mapsConfigurationResponse();
}
