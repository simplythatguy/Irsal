import { failure } from '@/lib/server';
import { receivePostproxyWebhook } from '@/lib/social-webhook';
export async function POST(request: Request) {
  try {
    return await receivePostproxyWebhook(request);
  } catch (error) {
    return failure(error);
  }
}
