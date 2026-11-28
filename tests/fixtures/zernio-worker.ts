import { zernio, ZernioError } from '../../lib/zernio';
const worker = {
  async fetch() {
    try {
      return Response.json(await zernio('accounts'));
    } catch (error) {
      return Response.json(
        {
          error: error instanceof Error ? error.message : 'Failed',
          providerStatus:
            error instanceof ZernioError ? error.providerStatus : null,
        },
        { status: 502 },
      );
    }
  },
};

export default worker;
