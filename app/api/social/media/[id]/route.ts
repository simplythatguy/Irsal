import { failure } from '@/lib/server';
import { serveSocialMedia } from '@/lib/social-media';
async function handle(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    return await serveSocialMedia(request, (await context.params).id);
  } catch (error) {
    return failure(error);
  }
}
export const GET = handle;
export const HEAD = handle;
