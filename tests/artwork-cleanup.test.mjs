import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanupAccepted, cleanupReference } from '../lib/artwork-cleanup.ts';
import {
  openAITextConfig,
  copyTextConfig,
  directionTextConfig,
} from '../lib/text-provider.ts';
test('cleanup continues from preserved artwork to remove remaining marks, but restarts from the original after artwork drift', () => {
  const original = { image: 'study' },
    cleaned = { image: 'cleaned' };
  const remaining = {
    containsLettering: false,
    containsFunctionalMarks: true,
    preservesArtwork: true,
    evidence: 'One calendar remains.',
  };
  assert.equal(cleanupReference(original, cleaned, remaining), cleaned);
  assert.equal(cleanupAccepted(remaining), false);
  assert.equal(
    cleanupAccepted({ ...remaining, containsFunctionalMarks: false }),
    true,
  );
  assert.equal(
    cleanupAccepted({
      ...remaining,
      containsFunctionalMarks: false,
      containsLettering: true,
    }),
    false,
  );
  assert.equal(
    cleanupReference(original, cleaned, {
      ...remaining,
      preservesArtwork: false,
    }),
    original,
  );
  assert.equal(
    cleanupAccepted({
      ...remaining,
      containsFunctionalMarks: false,
      preservesArtwork: false,
    }),
    false,
  );
});
test('Luna max is scoped to copy while Astra keeps design and review effort', () => {
  const env = {
    OPENAI_MODEL: 'gpt-5.6-luna',
    OPENAI_DESIGN_MODEL: 'gpt-6-astra',
    OPENAI_REVIEW_MODEL: 'gpt-6-astra',
    OPENAI_REASONING_EFFORT: 'max',
  };
  assert.deepEqual(openAITextConfig(env, 'general', 'low'), {
    serviceTier: 'fast',
    model: 'gpt-5.6-luna',
    reasoningEffort: 'max',
  });
  assert.deepEqual(openAITextConfig(env, 'design'), {
    serviceTier: 'fast',
    model: 'gpt-6-astra',
    reasoningEffort: 'medium',
  });
  for (const purpose of ['design', 'review'])
    assert.deepEqual(openAITextConfig(env, purpose, 'low'), {
      serviceTier: 'fast',
      model: 'gpt-6-astra',
      reasoningEffort: 'low',
    });
  assert.equal(openAITextConfig({}, 'general').reasoningEffort, 'max');
  assert.throws(
    () =>
      openAITextConfig({ ...env, OPENAI_REASONING_EFFORT: 'typo' }, 'general'),
    /must be/,
  );
});

test('Gemini copywriting is independent of GPT art direction and image providers', () => {
  const env = {
    TEXT_PROVIDER: 'openai',
    COPY_PROVIDER: 'gemini',
    GEMINI_COPY_MODEL: 'gemini-3.8-flash',
    OPENAI_API_KEY: 'test-key',
    OPENAI_REASONING_EFFORT: 'max',
  };
  assert.deepEqual(copyTextConfig(env), {
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    thinkingLevel: 'low',
  });
  assert.deepEqual(openAITextConfig(env, 'design'), {
    serviceTier: 'fast',
    model: 'gpt-6-astra',
    reasoningEffort: 'medium',
  });
  assert.deepEqual(openAITextConfig(env, 'review'), {
    serviceTier: 'fast',
    model: 'gpt-6-astra',
    reasoningEffort: 'low',
  });
  assert.equal(
    copyTextConfig({ ...env, COPY_PROVIDER: 'openai' }).provider,
    'openai',
  );
  assert.equal(
    copyTextConfig({ ...env, COPY_PROVIDER: 'auto' }).provider,
    'openai',
  );
  assert.throws(
    () => copyTextConfig({ ...env, COPY_PROVIDER: 'typo' }),
    /COPY_PROVIDER/,
  );
});

test('fast initial concepts retain independent providers and leave visual design/review settings intact', () => {
  const env = {
    TEXT_PROVIDER: 'openai',
    OPENAI_API_KEY: 'test-key',
    GEMINI_API_KEY: 'test-key',
    OPENAI_REASONING_EFFORT: 'max',
  };
  assert.deepEqual(directionTextConfig(env), {
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    thinkingLevel: 'low',
  });
  assert.deepEqual(
    directionTextConfig({
      ...env,
      GEMINI_DIRECTION_MODEL: 'custom-flash',
      GEMINI_DIRECTION_THINKING_LEVEL: 'medium',
    }),
    { provider: 'gemini', model: 'custom-flash', thinkingLevel: 'medium' },
  );
  assert.deepEqual(
    directionTextConfig({ ...env, DIRECTION_PROVIDER: 'openai' }),
    {
      provider: 'openai',
      model: 'gpt-6-astra',
      reasoningEffort: 'medium',
      serviceTier: 'fast',
    },
  );
  assert.equal(
    directionTextConfig({ OPENAI_API_KEY: 'test-key' }).provider,
    'openai',
  );
  assert.equal(openAITextConfig(env, 'design').reasoningEffort, 'medium');
  assert.equal(openAITextConfig(env, 'review').reasoningEffort, 'low');
  assert.equal(
    copyTextConfig({
      ...env,
      COPY_PROVIDER: 'gemini',
      GEMINI_COPY_THINKING_LEVEL: 'medium',
    }).thinkingLevel,
    'medium',
  );
  assert.throws(
    () => directionTextConfig({ ...env, DIRECTION_PROVIDER: 'typo' }),
    /DIRECTION_PROVIDER/,
  );
  assert.throws(
    () =>
      directionTextConfig({
        ...env,
        GEMINI_DIRECTION_THINKING_LEVEL: 'minimal',
      }),
    /THINKING_LEVEL/,
  );
});
