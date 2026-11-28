export {
  state,
  ApiError,
  database,
  runtimeEnv,
  readJson,
  rateLimit,
  failure,
  withAuth,
} from './studio-agent-transport.mjs';
export const carousel = { accounts: [], calls: [], select: () => [] };
export async function listSocialAccounts() {
  return { accounts: carousel.accounts };
}
export async function generateOpenAIStructured(schema, guide, input) {
  carousel.calls.push({ guide, input });
  return schema.parse({ canvasIds: carousel.select(input) });
}
