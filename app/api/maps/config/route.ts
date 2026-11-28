import { withAuth } from '@/lib/auth';
import { mapsConfigurationResponse } from '@/lib/maps-config';

export const GET = withAuth(async () => mapsConfigurationResponse());
