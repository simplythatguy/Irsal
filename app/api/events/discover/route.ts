import { failure } from '@/lib/server';
import { readEventDirectory } from '@/lib/event-discovery-store';
export async function GET(request: Request) {
  try {
    return Response.json(
      await readEventDirectory(
        Object.fromEntries(new URL(request.url).searchParams),
      ),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
}
