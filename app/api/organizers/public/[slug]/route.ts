import { failure } from '@/lib/server';
import { readPublicOrganizer } from '@/lib/event-discovery-store';
type Context = { params: Promise<{ slug: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    return Response.json(
      await readPublicOrganizer((await context.params).slug),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
}
