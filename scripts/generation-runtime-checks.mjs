import assert from 'node:assert/strict';

// Capture this envelope with an authenticated, no-store /api/status request.
// No cookies, API keys, reference images or user content belong in the file.
export function assertGenerationRuntime(evidence, origin, now = Date.now()) {
  assert.equal(
    evidence.origin,
    origin,
    'Runtime evidence is for another site.',
  );
  const age = now - Date.parse(evidence.checkedAt);
  assert.ok(
    age >= -5000 && age < 300000,
    'Fetch fresh authenticated runtime evidence (under five minutes old).',
  );
  const status = evidence.status;
  assert.equal(
    status.ai,
    true,
    'The selected image provider has no credential.',
  );
  assert.deepEqual(
    status.artwork,
    {
      provider: 'runware',
      model: 'openai:gpt-image@2.5-sunburst',
    },
    'New posters must use Runware Sunburst.',
  );
  for (const purpose of [
    'imageCleanup',
    'imageRoutineEdit',
    'imagePrecisionEdit',
  ])
    assert.equal(
      status.openai[purpose],
      'openai:gpt-image@2.5-sunburst',
      `${purpose} must use Sunburst.`,
    );
  for (const purpose of ['general', 'design', 'review'])
    assert.equal(
      status.openai[purpose]?.serviceTier,
      'fast',
      `${purpose} GPT text requests must use Fast.`,
    );
  assert.deepEqual(
    status.generation,
    {
      promptModel: 'gpt-6-astra',
      promptServiceTier: 'fast',
      promptVersion: 'poster-prompt-v12',
      referenceRelease: 'event-posters-20260923',
      referenceDirectionModel: 'gpt-6-astra',
    },
    'The deployed prompt/reference configuration does not match the released recipe.',
  );
  assert.equal(
    status.socialSandbox,
    origin !== 'https://irsal.ai',
    'Social publishing environment changed.',
  );
  return {
    artwork: status.artwork,
    edits: status.openai.imagePrecisionEdit,
    ...status.generation,
  };
}
