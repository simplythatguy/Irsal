import { failure } from '@/lib/server';
import { readPublicEventCover } from '@/lib/event-registration-store';
export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    return await readPublicEventCover((await context.params).slug);
  } catch (error) {
    return failure(error);
  }
}
