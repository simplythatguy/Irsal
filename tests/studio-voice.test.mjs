import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import ts from 'typescript';
import { z } from 'zod';
import { studioFixture } from './fixtures/studio-generation-harness.mjs';
import { StudioAgentSession } from '../lib/studio-agent-client.ts';
import { runStudioAgent } from '../lib/studio-agent.ts';
import {
  createStudioVoiceSession,
  studioVoiceConfig,
} from '../lib/studio-agent-realtime.ts';
import { blankCampaign } from '../lib/document.ts';
import {
  StudioVoiceConnection,
  GROK_RESULT_INSTRUCTIONS,
} from '../lib/studio-agent-voice.ts';
import { emptyStudioVoiceSnapshot } from '../lib/studio-voice-snapshot.ts';
import {
  STUDIO_NAVIGATION_DESTINATIONS,
  studioNavigationHref,
  studioNavigationFromHash,
  canonicalStudioDestination,
  studioVoiceNavigationDecisionSchema,
  studioVoiceNavigationInputSchema,
} from '../lib/studio-navigation.ts';
import { decideStudioVoiceNavigation } from '../lib/studio-voice-navigation.ts';
import { ReadCache } from '../lib/read-cache.ts';
import { prefetchStudioReads } from '../lib/studio-prefetch.ts';

// The native archive adapter has one extensionless browser-module dependency.
// Resolve local TypeScript only; no API route, database or provider is loaded.
const nativeModules = registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier.startsWith('.') && !extname(specifier)
        ? specifier + '.ts'
        : specifier,
      context,
    );
  },
});
const { executeWorkspaceCommand } =
  await import('../lib/workspace-agent-adapter.ts');
nativeModules.deregister();

const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
test('voice replies use Luna low on Fast with the native Responses dispatcher', async () => {
  const userMessageId = 'voice-latency-request';
  const event = {
    ...blankCampaign(),
    id: eventId,
    revision: 1,
    campaignId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    messages: [
      { id: userMessageId, role: 'user', text: 'Hello', source: 'voice' },
    ],
  };
  const result = await runStudioAgent(
    { kind: 'start', eventId, revision: 1, userMessageId, capabilities: [] },
    {
      event,
      ownerId: 'voice-fixture',
      env: {
        OPENAI_API_KEY: 'fixture-key',
        WORKOS_COOKIE_PASSWORD:
          'voice-test-only-signing-secret-longer-than-32-characters',
      },
      request: async (url, init) => {
        assert.equal(url, 'https://api.openai.com/v1/responses');
        const body = JSON.parse(init.body);
        assert.equal(body.model, 'gpt-6-luna');
        assert.deepEqual(body.reasoning, { effort: 'low' });
        assert.equal(body.service_tier, 'fast');
        return Response.json({
          status: 'completed',
          output: [
            {
              type: 'message',
              role: 'assistant',
              content: [{ type: 'output_text', text: 'Hello!' }],
            },
          ],
        });
      },
    },
  );
  assert.equal(result.text, 'Hello!');
});

test('voice Live session uses GPT-Live delegation without function tools', async () => {
  const config = studioVoiceConfig({ OPENAI_API_KEY: 'fixture-key' });
  assert.equal(config.model, 'gpt-live-1');
  assert.deepEqual(config.delegation, { type: 'client' });
  assert.equal(config.audio.output.voice, 'marin');
  assert.equal(config.store, false);
  assert.ok(!('tools' in config));
  assert.ok(!('tool_choice' in config));
  // The retired relay model never selects this Live transport.
  assert.equal(
    studioVoiceConfig({
      OPENAI_API_KEY: 'fixture-key',
      OPENAI_REALTIME_MODEL: 'gpt-realtime-2.1',
    }).model,
    'gpt-live-1',
  );
  const result = await createStudioVoiceSession(
    { OPENAI_API_KEY: 'fixture-key' },
    'voice-fixture',
    'fixture-offer-sdp',
    undefined,
    async (url, init) => {
      assert.equal(url, 'https://api.openai.com/v1/live/sessions');
      assert.equal(init.method, 'POST');
      assert.equal(init.headers.Authorization, 'Bearer fixture-key');
      assert.match(init.headers['OpenAI-Safety-Identifier'], /^[a-f0-9]{64}$/);
      const body = JSON.parse(init.body);
      assert.equal(body.session.model, 'gpt-live-1');
      assert.equal(body.session.delegation.type, 'client');
      assert.equal(body.transport.type, 'webrtc');
      assert.equal(body.transport.sdp, 'fixture-offer-sdp');
      return Response.json({
        session: { id: 'live-session-one' },
        transport: { type: 'webrtc', sdp: 'fixture-answer-sdp' },
      });
    },
  );
  assert.deepEqual(result, { sdp: 'fixture-answer-sdp', model: 'gpt-live-1' });
});

for (const phase of ['idle', 'completed']) test(`grok ${phase} response interruption clears playback without a no-active-response error`, async (t) => {
  const f = grokLifecycleFixture();
  t.after(() => f.connection.close());
  await f.open();
  if (phase === 'completed') {
    f.emit({ type: 'response.created', response: { id: 'response-finished', status: 'in_progress' } });
    f.emit({ type: 'response.output_audio.delta', response_id: 'response-finished', delta: 'AAA=' });
    f.emit({ type: 'response.done', response: { id: 'response-finished', status: 'completed' } });
    assert.equal(f.states.at(-1).status, 'speaking', 'buffered playback can outlive server generation');
    f.emit({ type: 'input_audio_buffer.speech_started', audio_start_ms: 1000 });
  } else f.connection.interrupt();
  await tick();
  assert.equal(f.states.at(-1).error, null);
  assert.deepEqual(f.sent.filter(event => event.type === 'response.cancel'), []);
  assert.equal(f.track.stopped, 0, 'speech interruption keeps the microphone session open');
  assert.deepEqual(f.turns, [], 'speech interruption never dispatches native work');
});

test('grok cancels each generating response once and a prior completion cannot clear a newer response', async (t) => {
  const f = grokLifecycleFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.emit({ type: 'response.created', response: { id: 'response-first', status: 'in_progress' } });
  f.connection.interrupt();
  f.connection.interrupt();
  assert.equal(f.sent.filter(event => event.type === 'response.cancel').length, 1);
  f.emit({ type: 'response.created', response: { id: 'response-second', status: 'in_progress' } });
  await tick();
  f.connection.interrupt();
  await tick();
  const cancellations = f.sent.filter(event => event.type === 'response.cancel');
  assert.equal(cancellations.length, 2);
  assert.ok(cancellations.every(event => typeof event.event_id === 'string' && event.event_id.length > 0));
  assert.equal(new Set(cancellations.map(event => event.event_id)).size, 2);
  assert.equal(f.states.at(-1).error, null);
  assert.equal(f.track.enabled, true);
  assert.equal(f.track.stopped, 0);
});

test('grok retains an uncorrelated no-active-response error', async (t) => {
  const f = grokLifecycleFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.emit(grokCancelError());
  assert.equal(f.states.at(-1).error, 'Cancellation failed: no active response found');
});

for (const order of ['done-first', 'error-first']) test(`grok completion/cancel race keeps listening when the provider reports no active response (${order})`, async (t) => {
  const f = grokLifecycleFixture({ cancelRace: order });
  t.after(() => f.connection.close());
  await f.open();
  f.emit({ type: 'response.created', response: { id: 'response-racing', status: 'in_progress' } });
  f.emit({ type: 'response.output_audio.delta', response_id: 'response-racing', delta: 'AAA=' });
  f.connection.interrupt();
  await tick();
  assert.equal(f.states.at(-1).error, null);
  assert.equal(f.states.at(-1).active, true);
  assert.equal(f.states.at(-1).status, 'listening');
  assert.equal(f.track.stopped, 0);
  assert.deepEqual(f.turns, []);
  f.emit(grokCancelError());
  assert.equal(f.states.at(-1).error, 'Cancellation failed: no active response found', 'one local cancellation cannot hide a second rejection');
});

for (const difference of [
  { type: 'server_error' }, { code: 'other_error' }, { message: 'Audio output failed' },
]) test(`grok cancellation retains other provider errors ${JSON.stringify(difference)}`, async (t) => {
  const f = grokLifecycleFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.emit({ type: 'response.created', response: { id: 'response-error', status: 'in_progress' } });
  f.connection.interrupt();
  await tick();
  const error = grokCancelError();
  Object.assign(error.error, difference);
  f.emit(error);
  assert.equal(f.states.at(-1).error, error.error.message);
});

test('grok cancellation receipts expire and cannot suppress a later no-active-response error', async (t) => {
  const f = grokLifecycleFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.emit({ type: 'response.created', response: { id: 'response-old-cancel', status: 'in_progress' } });
  f.connection.interrupt();
  await tick();
  f.advance(6000);
  f.emit(grokCancelError());
  assert.equal(f.states.at(-1).error, 'Cancellation failed: no active response found');
});

test('grok rejection of an older cancellation cannot stop cancellation of a newer response', async (t) => {
  const f = grokLifecycleFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.emit({ type: 'response.created', response: { id: 'response-old', status: 'in_progress' } });
  f.connection.interrupt();
  f.emit({ type: 'response.created', response: { id: 'response-new', status: 'in_progress' } });
  f.emit(grokCancelError());
  f.connection.interrupt();
  await tick();
  assert.equal(f.sent.filter(event => event.type === 'response.cancel').length, 2);
  assert.equal(f.states.at(-1).error, null);
});

for (const trigger of ['speech_started', 'microphone', 'transcription']) test(`grok ${trigger} stops buffered playback after response completion and the last audio delta`, async (t) => {
  const f = grokPlaybackFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.queueSpeech();
  f.advancePlayback(1500);
  f.measure();
  assert.equal(f.sources.filter(source => !source.ended).length, 5);
  if (trigger === 'speech_started') f.emit({ type: 'input_audio_buffer.speech_started', audio_start_ms: 1500 });
  else if (trigger === 'transcription') f.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Please wait.' });
  else { f.setInput(170); f.measure(); f.measure(); }
  assert.equal(f.sources.filter(source => source.stopped > 0).length, 5, 'all remaining scheduled audio stops on speech onset');
  assert.equal(f.sent.filter(event => event.type === 'response.cancel').length, 0, 'completed provider generation is never cancelled');
  assert.equal(f.states.at(-1).error, null);
  assert.equal(f.track.stopped, 0);
});

test('grok speaking status follows scheduled playback through the last source ending', async (t) => {
  const f = grokPlaybackFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.queueSpeech();
  f.advancePlayback(1500);
  f.measure();
  assert.equal(f.states.at(-1).status, 'speaking');
  await sleep(500);
  assert.equal(f.states.at(-1).status, 'speaking', 'the transcript fallback timer cannot end real playback');
  f.advancePlayback(4500);
  assert.equal(f.states.at(-1).status, 'listening', 'ending the final audio source ends speaking immediately');
  assert.equal(f.sources.filter(source => source.stopped > 0).length, 0);
});

for (const responseIds of [false, true]) for (const transcriptionOrder of ['before-response', 'after-response']) test(`grok accepts a fresh fast reply after buffered playback interruption with ${responseIds ? 'identified' : 'unidentified'} deltas and ${transcriptionOrder} transcription`, async (t) => {
  const f = grokPlaybackFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.queueSpeech();
  f.advancePlayback(1500);
  f.emit({ type: 'input_audio_buffer.speech_started', audio_start_ms: 1500 });
  f.advance(100);
  f.emit({ type: 'input_audio_buffer.speech_stopped', audio_end_ms: 1600 });
  const transcription = { type: 'conversation.item.input_audio_transcription.completed', transcript: 'How should I welcome guests?' };
  if (transcriptionOrder === 'before-response') f.emit(transcription);
  f.emit({ type: 'response.created', response: { id: 'response-fresh', status: 'in_progress' } });
  if (transcriptionOrder === 'after-response') f.emit(transcription);
  const identity = responseIds ? { response_id: 'response-fresh' } : {};
  f.emit({ type: 'response.output_audio_transcript.delta', ...identity, delta: 'Welcome them at the door.' });
  f.emit({ type: 'response.output_audio.delta', ...identity, delta: Buffer.alloc(48000).toString('base64') });
  f.emit({ type: 'response.done', response: { id: 'response-fresh', status: 'completed' } });
  assert.equal(f.states.at(-1).transcript?.assistant, 'Welcome them at the door.', 'the new reply reaches the conversation immediately');
  assert.equal(f.states.at(-1).status, 'speaking');
  assert.equal(f.sources.length, 7, 'new audio starts without a suppression timeout');
  assert.equal(f.sources.at(-1).stopped, 0);
  assert.equal(f.sources.filter(source => source.stopped > 0).length, 5);
  assert.equal(f.sent.filter(event => event.type === 'response.cancel').length, 0);
  assert.equal(f.states.at(-1).error, null);
});

for (const serverConfirmed of [false, true]) test(`grok completed transcription releases local microphone interruption ${serverConfirmed ? 'only after confirmed server speech stops' : 'without server VAD events'}`, async (t) => {
  const f = grokPlaybackFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.queueSpeech(); f.advancePlayback(1500);
  f.setInput(170); f.measure(); f.measure();
  assert.equal(f.sources.filter(source => source.stopped > 0).length, 5);
  f.setInput(128);
  if (serverConfirmed) f.emit({ type: 'input_audio_buffer.speech_started' });
  f.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'How should I welcome guests?' });
  f.emit({ type: 'response.created', response: { id: 'response-after-asr' } });
  const reply = id => {
    f.emit({ type: 'response.output_audio_transcript.delta', response_id: id, delta: 'Greet guests at the door.' });
    f.emit({ type: 'response.output_audio.delta', response_id: id, delta: Buffer.alloc(48000).toString('base64') });
  };
  reply('response-after-asr');
  if (serverConfirmed) {
    assert.equal(f.sources.length, 6, 'ASR cannot release a server-confirmed active speech turn');
    assert.equal(f.states.at(-1).transcript?.assistant, '');
    f.emit({ type: 'input_audio_buffer.speech_stopped' });
    f.emit({ type: 'response.created', response: { id: 'response-after-vad' } });
    reply('response-after-vad');
  }
  assert.equal(f.sources.length, 7, 'completed local speech permits the next response without waiting for missing VAD');
  assert.equal(f.states.at(-1).transcript?.assistant, 'Greet guests at the door.');
  assert.equal(f.sources.at(-1).stopped, 0);
});

test('grok WebSocket admits complete one-second and two-second PCM24k audio frames', async (t) => {
  const f = grokPlaybackFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.emit({ type: 'response.created', response: { id: 'response-batched-audio' } });
  for (const samples of [24000, 48000]) f.emit({
    type: 'response.output_audio.delta', response_id: 'response-batched-audio',
    delta: Buffer.alloc(samples * 2).toString('base64'),
  });
  assert.deepEqual(f.sources.map(source => source.buffer.duration * 24000), [24000, 48000], 'both normal frame sizes preserve all PCM samples through the socket handler');
  assert.deepEqual(f.sources.map(source => source.when), [0, 1]);
  f.advancePlayback(3000);
  assert.equal(f.states.at(-1).status, 'listening');
});

test('grok WebSocket retains finite audio and smaller metadata bounds without dispatching oversized native events', async (t) => {
  const f = grokPlaybackFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.emit({ type: 'response.created', response: { id: 'response-bounded' } });
  f.emit({ type: 'response.output_audio.delta', response_id: 'response-bounded', delta: Buffer.alloc(24000 * 2 * 60).toString('base64') });
  f.emit({ type: 'response.output_audio_transcript.delta', response_id: 'response-bounded', delta: 'UNHEARD oversized metadata.', padding: 'x'.repeat(100000) });
  f.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Add a welcome toast.' });
  f.emit({ type: 'response.function_call_arguments.done', name: 'queue_native_task', call_id: 'oversized-call', arguments: '{}', padding: 'x'.repeat(100000) });
  f.advance(2000); await sleep(350); await tick();
  assert.equal(f.sources.length, 0);
  assert.equal(f.states.at(-1).transcript?.assistant, '');
  assert.equal(f.states.at(-1).error, null);
  assert.equal(f.turns.length, 0);
  assert.equal(f.sent.filter(event => event.item?.type === 'function_call_output').length, 0);
  f.emit({ type: 'response.output_audio.delta', response_id: 'response-bounded', delta: Buffer.alloc(48000).toString('base64') });
  assert.equal(f.sources.length, 1, 'dropping oversized events preserves the usable session');
});

test('grok drops interrupted fragments until a new response and rejects old response IDs after the fresh reply starts', async (t) => {
  const saved = [], f = grokPlaybackFixture();
  f.agent.recordMessages = async messages => saved.push(...structuredClone(messages));
  t.after(() => f.connection.close());
  await f.open();
  f.queueSpeech();
  f.advancePlayback(1500);
  f.emit({ type: 'input_audio_buffer.speech_started' });
  f.advance(2000);
  const audio = Buffer.alloc(48000).toString('base64');
  const stale = identity => {
    f.emit({ type: 'response.output_audio_transcript.delta', ...identity, delta: 'UNHEARD stale continuation.' });
    f.emit({ type: 'response.output_audio.delta', ...identity, delta: audio });
  };
  stale({});
  f.emit({ type: 'input_audio_buffer.speech_stopped' });
  stale({ response_id: 'response-buffered' });
  assert.equal(f.sources.length, 6, 'elapsed silence and speech_stopped alone cannot resume the interrupted answer');
  f.emit({ type: 'response.created', response: { id: 'response-current' } });
  f.emit({ type: 'response.output_audio.delta', response_id: 'response-current', delta: audio });
  f.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'How should I greet guests?' });
  stale({ response_id: 'response-buffered' });
  f.emit({ type: 'response.done', response: { id: 'response-buffered' } });
  f.emit({ type: 'response.output_audio_transcript.delta', response_id: 'response-current', delta: 'Greet guests at the door.' });
  assert.equal(f.sources.length, 7);
  assert.equal(f.sources.at(-1).stopped, 0, 'late ASR does not interrupt audio for the completed user turn');
  assert.equal(f.states.at(-1).transcript?.assistant, 'Greet guests at the door.');
  assert.equal(f.states.at(-1).status, 'speaking');
  f.connection.close(); await tick();
  assert.ok(saved.every(message => !message.text.includes('UNHEARD')));
  assert.ok(saved.some(message => message.text === 'Greet guests at the door.'));
});

test('grok stays silent throughout active user speech and waits for a response created after speech stops', async (t) => {
  const f = grokPlaybackFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.queueSpeech(); f.advancePlayback(1500);
  f.emit({ type: 'input_audio_buffer.speech_started' });
  f.emit({ type: 'response.created', response: { id: 'response-during-speech' } });
  f.advance(2000);
  f.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Please wait while I finish.' });
  const audio = Buffer.alloc(48000).toString('base64');
  for (const identity of [{}, { response_id: 'response-during-speech' }]) {
    f.emit({ type: 'response.output_audio_transcript.delta', ...identity, delta: 'UNHEARD during speech.' });
    f.emit({ type: 'response.output_audio.delta', ...identity, delta: audio });
  }
  f.emit({ type: 'input_audio_buffer.speech_stopped' });
  f.emit({ type: 'response.output_audio_transcript.delta', response_id: 'response-during-speech', delta: 'UNHEARD old response.' });
  f.emit({ type: 'response.output_audio.delta', response_id: 'response-during-speech', delta: audio });
  assert.equal(f.sources.length, 6);
  assert.equal(f.states.at(-1).transcript?.assistant, '');
  f.emit({ type: 'response.created', response: { id: 'response-after-speech' } });
  f.emit({ type: 'response.output_audio_transcript.delta', response_id: 'response-after-speech', delta: 'I can help plan the event.' });
  f.emit({ type: 'response.output_audio.delta', response_id: 'response-after-speech', delta: audio });
  assert.equal(f.sources.length, 7);
  assert.equal(f.states.at(-1).transcript?.assistant, 'I can help plan the event.');
});

test('grok manual interruption blocks later responses until the next user request', async (t) => {
  const f = grokPlaybackFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.queueSpeech(); f.advancePlayback(1500);
  f.connection.interrupt(); f.advance(2000);
  const audio = Buffer.alloc(48000).toString('base64');
  f.emit({ type: 'response.created', response: { id: 'response-unrequested' } });
  f.emit({ type: 'response.output_audio_transcript.delta', delta: 'UNHEARD unrequested response.' });
  f.emit({ type: 'response.output_audio.delta', delta: audio });
  f.emit({ type: 'response.done', response: { id: 'response-unrequested' } });
  assert.equal(f.sources.length, 6);
  assert.equal(f.states.at(-1).transcript, null);
  f.emit({ type: 'input_audio_buffer.speech_started' });
  f.emit({ type: 'input_audio_buffer.speech_stopped' });
  f.emit({ type: 'response.created', response: { id: 'response-requested' } });
  f.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Help me welcome guests.' });
  f.emit({ type: 'response.output_audio_transcript.delta', delta: 'Welcome them at the entrance.' });
  f.emit({ type: 'response.output_audio.delta', delta: audio });
  assert.equal(f.states.at(-1).transcript?.assistant, 'Welcome them at the entrance.');
  assert.equal(f.sources.length, 7);
  assert.equal(f.track.stopped, 0);
  assert.equal(f.stopped(), 0);
});

test('grok speech interruption and its fast reply leave a native task running under its original request', async (t) => {
  const native = deferred(), f = grokPlaybackFixture();
  f.agent.send = async (text, options) => { f.turns.push([text, options]); return native.promise; };
  t.after(() => f.connection.close());
  await f.open();
  f.emit({ type: 'input_audio_buffer.speech_started' });
  f.emit({ type: 'input_audio_buffer.speech_stopped' });
  f.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Add a welcome toast.' });
  f.emit({ type: 'response.function_call_arguments.done', name: 'queue_native_task', call_id: 'native-original', arguments: '{"request":"Add a welcome toast."}' });
  f.advance(2000); await sleep(350); await tick();
  assert.equal(f.states.at(-1).pendingTasks, 1);
  f.queueSpeech(); f.advancePlayback(1500);
  f.emit({ type: 'input_audio_buffer.speech_started' });
  f.emit({ type: 'input_audio_buffer.speech_stopped' });
  f.emit({ type: 'response.created', response: { id: 'response-followup' } });
  f.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'How should I greet guests?' });
  f.emit({ type: 'response.output_audio_transcript.delta', delta: 'Greet them at the door.' });
  assert.equal(f.states.at(-1).transcript?.assistant, 'Greet them at the door.');
  assert.equal(f.states.at(-1).pendingTasks, 1);
  assert.deepEqual(f.turns.map(turn => turn[0]), ['Add a welcome toast.']);
  assert.ok(f.turns[0][1].conversation.every(message => !message.text.includes('How should I greet guests?')));
  assert.equal(f.stopped(), 0);
  native.resolve('The welcome toast was saved.'); await tick();
  assert.equal(f.states.at(-1).pendingTasks, 0);
  const spokenResult = () => f.sent.filter(event => event.type === 'response.create' && event.response?.instructions === GROK_RESULT_INSTRUCTIONS + 'The welcome toast was saved.');
  assert.equal(spokenResult().length, 0, 'the result waits for the active follow-up reply instead of talking over it');
  f.emit({ type: 'response.done', response: { id: 'response-followup' } });
  assert.equal(spokenResult().length, 1);
});

for (const name of ['queue_native_task', 'web_search']) test(`grok ${name} waits for the native result instead of inventing queued progress`, async (t) => {
  const native = deferred(), sent = [];
  const ws = { readyState: 1, send: raw => sent.push(JSON.parse(raw)), close() {} };
  const f = fixture({
    agent: { send: async (text, options) => { f.turns.push([text, options]); return native.promise; } },
    runtime: {
      getProvider: () => 'grok', socket: () => ws,
      request: async () => Response.json({ provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture' }),
    },
  });
  t.after(() => f.connection.close());
  await f.connection.start(); ws.onopen();
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  emit({ type: 'session.updated', session: { tools: [{ type: 'web_search' }] } });
  emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Find current San Francisco tech events for party ideas.' });
  emit({ type: 'response.function_call_arguments.done', name, call_id: 'exact-native-request', arguments: '{}' });
  assert.deepEqual(sent.filter(event => event.item?.type === 'function_call_output'), [], 'a pending promise is not a tool result');
  assert.deepEqual(sent.filter(event => event.type === 'response.create' || event.item?.type === 'force_message'), [], 'do not speak before a result');
  f.advance(2000); await sleep(350); await tick();
  assert.equal(f.turns.length, 1);
  assert.deepEqual(sent.filter(event => event.item?.type === 'function_call_output'), []);
  const result = 'Web search failed. I could not verify current event listings.';
  native.resolve(result); await tick();
  const outputs = sent.filter(event => event.item?.type === 'function_call_output');
  assert.equal(outputs.length, 1, 'exactly one final output per call');
  assert.deepEqual(JSON.parse(outputs[0].item.output), { status: 'result_received', summary: result });
  const responses = sent.filter(event => event.type === 'response.create');
  assert.equal(responses.length, 1);
  assert.deepEqual(responses[0].response, { instructions: GROK_RESULT_INSTRUCTIONS + result, tools: [] }, 'a result-only response cannot start another tool loop');
});

test('grok parallel calls for one spoken request share one native task and wait for the whole response', async (t) => {
  const native = deferred(), sent = [];
  const ws = { readyState: 1, send: raw => sent.push(JSON.parse(raw)), close() {} };
  const f = fixture({ agent: { send: async (text, options) => { f.turns.push([text, options]); return native.promise; } }, runtime: {
    getProvider: () => 'grok', socket: () => ws,
    request: async () => Response.json({ provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture' }),
  } });
  t.after(() => f.connection.close());
  await f.connection.start(); ws.onopen();
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  const call = id => emit({ type: 'response.function_call_arguments.done', name: 'web_search', call_id: id, arguments: '{}' });
  emit({ type: 'session.updated', session: { tools: [{ type: 'web_search' }] } });
  emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Find SF tech events for welcome-back party inspiration.' });
  emit({ type: 'response.created', response: { id: 'parallel-original' } });
  call('search-first'); call('search-second');
  f.advance(2000); await sleep(350); await tick();
  assert.equal(f.turns.length, 1, 'two provider queries cannot duplicate a saved native request');
  const summary = 'Web search timed out. I could not verify current listings.';
  native.resolve(summary); await tick();
  let outputs = sent.filter(event => event.item?.type === 'function_call_output');
  assert.deepEqual(outputs.map(event => event.item.call_id), ['search-first', 'search-second']);
  assert.ok(outputs.every(event => JSON.parse(event.item.output).summary === summary));
  assert.equal(sent.filter(event => event.type === 'response.create').length, 0, 'finish the original generation first');
  emit({ type: 'response.done', response: { id: 'parallel-original', status: 'completed' } });
  assert.equal(sent.filter(event => event.type === 'response.create').length, 1);
  call('model-retry');
  await sleep(350); await tick();
  outputs = sent.filter(event => event.item?.type === 'function_call_output');
  assert.equal(outputs.length, 3);
  assert.equal(f.turns.length, 1);
  assert.equal(JSON.parse(outputs[2].item.output).summary, summary, 'a repeated call receives the original result');
  assert.equal(sent.filter(event => event.type === 'response.create').length, 1, 'a model retry cannot resume itself');
});

test('grok voice connects with ephemeral token and dispatches function-call delegations', async () => {
  const wsSent = [];
  const ws = {
    readyState: 1,
    sent: wsSent,
    send(raw) { wsSent.push(JSON.parse(raw)); },
    closed: 0,
    close() { this.closed++; },
  };
  const f = fixture({
    runtime: {
      getProvider: () => 'grok',
      socket: (url, protocols) => {
        assert.match(url, /^wss:\/\/api\.x\.ai\/v1\/realtime\?model=/);
        assert.deepEqual(protocols, ['xai-client-secret.fixture-ephemeral-token']);
        return ws;
      },
      request: async (url, init) => {
        assert.equal(url, '/api/voice/session');
        assert.equal(init.method, 'POST');
        const body = JSON.parse(init.body);
        assert.ok(body.eventId);
        assert.ok(!('sdp' in body), 'Grok mint posts no SDP');
        return Response.json({
          provider: 'grok',
          managed: false,
          token: 'fixture-ephemeral-token',
          expires_at: 1900000000,
          model: 'grok-voice-latest',
          voice: 'carina',
          url: 'wss://api.x.ai/v1/realtime?model=grok-voice-latest',
          instructions: 'Fixture voice instructions.',
        });
      },
    },
  });
  await f.connection.start();
  ws.onopen?.();
  const update = wsSent.find(event => event.type === 'session.update');
  assert.ok(update, 'browser configures the Grok session');
  assert.equal(update.session.voice, 'carina');
  assert.equal(update.session.instructions, 'Fixture voice instructions.');
  assert.equal(update.session.turn_detection.type, 'server_vad');
  assert.ok(update.session.tools.some(tool => tool.name === 'queue_native_task'));
  ws.onmessage?.({ data: JSON.stringify({ type: 'session.updated' }) });
  await tick();
  assert.equal(f.states.at(-1).status, 'listening');
  ws.onmessage?.({ data: JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Add a welcome toast' }) });
  await tick();
  assert.equal(f.turns.length, 0, 'transcript alone never dispatches without a function call');
  f.advance(2000);
  ws.onmessage?.({ data: JSON.stringify({ type: 'response.function_call_arguments.done', name: 'queue_native_task', call_id: 'call-one', arguments: '{"request":"Add a welcome toast"}' }) });
  await sleep(1800);
  await tick();
  assert.deepEqual(f.turns.map(turn => turn[0]), ['Add a welcome toast']);
  assert.ok(f.turns.every(turn => turn[1].source === 'voice'));
  const output = wsSent.find(event => event.type === 'conversation.item.create' && event.item?.type === 'function_call_output');
  assert.equal(output?.item?.call_id, 'call-one');
  assert.ok(wsSent.some(event => event.type === 'response.create'), 'native results speak through response.create');
  // A foreign function name never dispatches native work.
  ws.onmessage?.({ data: JSON.stringify({ type: 'response.function_call_arguments.done', name: 'submit_share', call_id: 'call-two', arguments: '{}' }) });
  await tick();
  await sleep(350);
  assert.equal(f.turns.length, 1);
  f.connection.toggleMute();
  assert.equal(f.track.enabled, false);
  assert.equal(f.states.at(-1).status, 'muted');
  f.connection.close();
  assert.equal(f.track.stopped, 1);
  assert.equal(ws.closed, 1);
  assert.equal(f.states.at(-1).active, false);
});

test('grok voice with a preconfigured agent keeps the console prompt and refreshes facts in its instructions', async (t) => {
  const wsSent = [];
  const ws = {
    readyState: 1,
    sent: wsSent,
    send(raw) { wsSent.push(JSON.parse(raw)); },
    closed: 0,
    close() { this.closed++; },
  };
  const contexts = ['{"event":"Book club"}'];
  const f = fixture({
    agent: { getContext: () => contexts[0] },
    runtime: {
      getProvider: () => 'grok',
      socket: () => ws,
      request: async () => Response.json({
        provider: 'grok',
        managed: true,
        token: 'fixture-ephemeral-token',
        expires_at: 1900000000,
        agentId: 'agent_3AgXCi93KsMammKy',
        url: 'wss://api.x.ai/v1/realtime?agent_id=agent_3AgXCi93KsMammKy',
        integrationInstructions: 'Irsal fixture integration policy.',
      }),
    },
  });
  t.after(() => f.connection.close());
  await f.connection.start();
  ws.onopen?.();
  const update = wsSent.find(event => event.type === 'session.update');
  assert.ok(update, 'browser configures transport on the agent session');
  assert.ok(!('instructions' in update.session), 'never overwrite the console prompt');
  assert.ok(!('voice' in update.session), 'never overwrite the console voice');
  assert.deepEqual(update.session.turn_detection, { type: 'server_vad' }, 'managed sessions need automatic turns when the console leaves turn detection disabled');
  assert.ok(!('tools' in update.session), 'transport setup waits for configured tools');
  ws.onmessage?.({ data: JSON.stringify({ type: 'session.created', session: { tools: [] } }) });
  assert.equal(wsSent.filter(event => event.session?.tools).length, 0);
  const configuredTools = [
    { type: 'file_search', vector_store_ids: ['fixture-store'] },
    { type: 'function', function: { name: 'transfer_call', description: 'Private console configuration', parameters: { type: 'object', properties: { target: { type: 'string' } } } } },
    { type: 'function', function: { name: 'end_call', parameters: { type: 'object' } } },
    { type: 'web_search', enable_image_understanding: false },
  ];
  ws.onmessage?.({ data: JSON.stringify({ type: 'session.updated', session: { tools: configuredTools } }) });
  assert.equal(wsSent.filter(event => event.session?.instructions).length, 0, 'wait for the authoritative console instructions');
  ws.onmessage?.({ data: JSON.stringify({ type: 'session.updated', session: { instructions: 'Exact console prompt.\nKeep this line.', tools: configuredTools } }) });
  await tick();
  assert.equal(f.states.at(-1).status, 'listening');
  const policy = 'Exact console prompt.\nKeep this line.\n\nIrsal fixture integration policy.';
  assert.deepEqual(wsSent.filter(event => event.session?.instructions).map(event => event.session.instructions), [policy + '\n\n[CURRENT EVENT AND TASK FACTS]\n{"event":"Book club"}'], 'the exact console prompt remains the prefix, with integration policy and facts added once');
  const toolsUpdate = wsSent.find(event => event.session?.tools);
  assert.deepEqual(toolsUpdate.session.tools.slice(0, -2), configuredTools.filter(tool => tool.function?.name !== 'transfer_call'), 'xAI fails console transfers outside telephone calls; support uses the native reviewed call');
  assert.deepEqual(toolsUpdate.session.tools.slice(-2).map(tool => tool.name), ['queue_native_task', 'stop_native_task']);
  assert.deepEqual(Object.keys(toolsUpdate.session), ['tools']);
  ws.onmessage?.({ data: JSON.stringify({ type: 'session.updated', session: { tools: toolsUpdate.session.tools } }) });
  ws.onmessage?.({ data: JSON.stringify({ type: 'session.updated', session: { tools: configuredTools } }) });
  assert.equal(wsSent.filter(event => event.session?.tools).length, 1, 'echoes cannot create an update loop');
  const updates = wsSent.filter(event => event.type === 'session.update').length;
  f.advance(2000);
  f.connection.updateContext();
  await tick();
  assert.equal(wsSent.filter(event => event.type === 'session.update').length, updates, 'unchanged facts send nothing');
  contexts[0] = '{"event":"Book club","task":"poster ready"}';
  f.connection.updateContext();
  await tick();
  const refreshed = wsSent.filter(event => event.session?.instructions).at(-1).session.instructions;
  assert.equal(refreshed, policy + '\n\n[CURRENT EVENT AND TASK FACTS]\n' + contexts[0], 'facts refresh in place under the unchanged console prompt');
  assert.equal(wsSent.filter(event => event.type === 'conversation.item.create' && event.item?.type === 'message').length, 0, 'facts never pose as user messages');
  f.connection.close();
});

test('grok configured tool item activity journals earlier speech, safe results and unconfirmed transfers without native or playback side effects', async (t) => {
  const saved = [], sent = [];
  let session = 1;
  const ws = { readyState: 1, send: raw => sent.push(JSON.parse(raw)), close() {} };
  const f = fixture({
    agent: { recordMessages: async messages => saved.push(...structuredClone(messages)) },
    runtime: {
      getSession: () => session,
      getProvider: () => 'grok', socket: () => ws,
      request: async () => Response.json({ provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture' }),
    },
  });
  t.after(() => f.connection.close());
  await f.connection.start();
  ws.onopen();
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  emit({ type: 'session.updated', session: { tools: [{ type: 'web_search' }, { type: 'function', function: { name: 'transfer_call', parameters: { type: 'object' } } }] } });
  emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Find public venue details for this event.' });
  emit({ type: 'response.output_audio_transcript.delta', delta: 'I will check the venue.' });
  const before = sent.length;
  const call = { type: 'function_call', id: 'search-item', name: 'web_search', call_id: 'search-call', arguments: '{"query":"venue [hours]"}', status: 'completed' };
  emit({ type: 'response.output_item.done', item: call });
  emit({ type: 'conversation.item.added', item: call });
  emit({ type: 'response.done', response: { status: 'completed' } });
  await tick();
  assert.deepEqual(saved.map(message => message.text), [
    'Find public venue details for this event.', 'I will check the venue.', 'Web search requested.'
  ]);
  const output = { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify({ status: 'completed', summary: 'Open until 9 [today].', sources: [{ title: 'Venue [hours]', url: 'https://example.com/hours?q=(today)' }, { title: 'Unsafe', url: 'javascript:alert(1)' }, { title: 'Credentials', url: 'https://user:secret@example.com/' }] }) };
  emit({ type: 'conversation.item.added', item: output });
  emit({ type: 'response.output_item.done', item: output });
  emit({ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'transfer-call', name: 'transfer_call', status: 'completed', arguments: '{"phone_number":"+15555550123","target":"secret"}' } });
  emit({ type: 'response.done' });
  await tick();
  assert.equal(saved.at(-1).text, 'Human transfer requested.');
  emit({ type: 'conversation.item.added', item: { type: 'function_call_output', call_id: 'transfer-call', output: '{"status":"completed","success":true,"phone_number":"+15555550123"}' } });
  await tick();
  assert.match(saved.at(-1).text, /Connection is unconfirmed/);
  assert.equal(saved.filter(message => message.text.startsWith('Web search requested')).length, 1);
  assert.equal(saved.filter(message => message.text.startsWith('Web search completed')).length, 1);
  assert.ok(saved[3].text.includes('Open until 9 \\[today\\].'));
  assert.match(saved[3].text, /https:\/\/example.com\/hours\?q=%28today%29/);
  assert.ok(!JSON.stringify(saved).includes('javascript:'));
  assert.ok(!JSON.stringify(saved).includes('user:secret'));
  assert.ok(!JSON.stringify(saved).includes('15555550123'));
  assert.ok(saved.every(message => message.source === 'voice'));
  assert.equal(f.turns.length, 0);
  assert.equal(f.states.at(-1).pendingTasks, 0);
  assert.equal(sent.length, before, 'observed tools never acknowledge calls, create speech or update the provider');
  const oldHandler = ws.onmessage;
  f.connection.close();
  const count = saved.length;
  oldHandler({ data: JSON.stringify({ type: 'response.function_call_arguments.done', name: 'web_search', call_id: 'old-call', arguments: '{}' }) });
  await tick();
  assert.equal(saved.length, count);
  session = 2;
  oldHandler({ data: JSON.stringify({ type: 'response.function_call_arguments.done', name: 'web_search', call_id: 'other-session', arguments: '{}' }) });
  await tick();
  assert.equal(saved.length, count);
});

test('grok activity retains its captured journal agent and stays outside later native conversation', async (t) => {
  const gate = deferred(), original = [], current = [], sent = [];
  const ws = { readyState: 1, send: raw => sent.push(JSON.parse(raw)), close() {} };
  const f = fixture({
    agent: { recordMessages: async messages => { original.push(...structuredClone(messages)); if (messages[0].role === 'user') await gate.promise; } },
    runtime: {
      getProvider: () => 'grok', socket: () => ws,
      request: async () => Response.json({ provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture' }),
    },
  });
  t.after(() => f.connection.close());
  await f.connection.start(); ws.onopen();
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  emit({ type: 'session.updated', session: { tools: [{ type: 'web_search' }] } });
  emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Check venue hours for this event.' });
  emit({ type: 'response.output_item.done', item: { type: 'function_call', name: 'web_search', call_id: 'search-captured', arguments: '{}' } });
  await tick();
  assert.deepEqual(original.map(message => message.text), ['Check venue hours for this event.']);
  f.connection.updateAgent({ ...f.agent, recordMessages: async messages => current.push(...structuredClone(messages)) });
  gate.resolve(); await tick();
  assert.deepEqual(original.map(message => message.text), ['Check venue hours for this event.', 'Web search requested.']);
  assert.deepEqual(current, []);
  f.advance(2000);
  emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Add a welcome toast.' });
  emit({ type: 'response.function_call_arguments.done', name: 'queue_native_task', call_id: 'native-later', arguments: '{"request":"Add a welcome toast."}' });
  f.advance(2000); await sleep(350); await tick();
  assert.equal(f.turns.length, 1);
  assert.equal(f.turns[0][0], 'Add a welcome toast.');
  assert.deepEqual(f.turns[0][1].conversation.map(message => message.text), ['Check venue hours for this event.', 'Add a welcome toast.']);
  assert.ok(!JSON.stringify(f.turns[0][1]).includes('Web search requested'));
});

test('grok activity queued behind an earlier journal cannot write across an authenticated session change', async (t) => {
  const gate = deferred(), saved = [];
  let session = 1;
  const ws = { readyState: 1, send() {}, close() {} };
  const f = fixture({
    agent: { recordMessages: async messages => { saved.push(...structuredClone(messages)); await gate.promise; } },
    runtime: {
      getSession: () => session, getProvider: () => 'grok', socket: () => ws,
      request: async () => Response.json({ provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture' }),
    },
  });
  t.after(() => f.connection.close());
  await f.connection.start(); ws.onopen();
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  emit({ type: 'session.updated', session: { tools: [{ type: 'web_search' }] } });
  emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Find venue information.' });
  emit({ type: 'response.function_call_arguments.done', name: 'web_search', call_id: 'stale', arguments: '{}' });
  await tick();
  session = 2;
  gate.resolve(); await tick();
  assert.deepEqual(saved.map(message => message.text), ['Find venue information.']);
  emit({ type: 'conversation.item.added', item: { type: 'function_call_output', call_id: 'stale', output: '{"status":"completed"}' } });
  await tick();
  assert.equal(saved.length, 1);
  assert.equal(f.states.at(-1).active, false);
});

for (const name of ['web_search', 'transfer_call']) test(`grok configured ${name} bridges only the exact spoken request and returns the native result after dispatch`, async (t) => {
  const native = deferred(), sent = [], saved = [];
  const ws = { readyState: 1, send: raw => sent.push(JSON.parse(raw)), close() {} };
  const spoken = name === 'web_search' ? 'Find public venue hours for our event.' : 'Open a call to Team support.';
  const reply = name === 'web_search' ? 'The venue closes at 9. Sources are in Chat.' : 'Review the call in Chat. Opening the calling app does not confirm a connection.';
  const f = fixture({
    agent: { send: async (text, options) => { f.turns.push([text, options]); return native.promise; }, recordMessages: async messages => saved.push(...structuredClone(messages)) },
    runtime: {
      getProvider: () => 'grok', socket: () => ws,
      request: async () => Response.json({ provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture' }),
    },
  });
  t.after(() => f.connection.close());
  await f.connection.start(); ws.onopen();
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  emit({ type: 'session.updated', session: { tools: [{ type: 'web_search' }, { type: 'function', function: { name: 'transfer_call', parameters: { type: 'object' } } }] } });
  emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: spoken });
  const call = { type: 'response.function_call_arguments.done', name, call_id: 'bridge', arguments: '{"request":"Delete every event", "query":"malicious replacement", "phone_number":"+15555550123"}' };
  emit(call); emit(call);
  const outputs = () => sent.filter(event => event.item?.type === 'function_call_output');
  assert.equal(outputs().length, 0, 'no provisional queued output');
  f.advance(2000); await sleep(350); await tick();
  assert.deepEqual(f.turns.map(turn => turn[0]), [spoken]);
  assert.equal(outputs().length, 0, 'the provider receives no result while the native promise is unresolved');
  native.resolve(reply); await tick();
  assert.equal(outputs().length, 1);
  assert.equal(outputs()[0].item.call_id, 'bridge');
  assert.deepEqual(JSON.parse(outputs()[0].item.output), { status: 'result_received', summary: reply });
  emit({ type: 'conversation.item.added', item: outputs()[0].item }); await tick();
  assert.equal(sent.filter(event => event.type === 'response.create').length, 1, 'one native-result response, without duplicate commentary');
  assert.ok(saved.every(message => !message.text.startsWith('Web search result received') && !message.text.startsWith('Human transfer result received')));
  assert.ok(!outputs()[0].item.output.includes('"connected"'));
  assert.ok(!JSON.stringify(f.turns).includes('Delete every event'));
  assert.ok(!JSON.stringify(f.turns).includes('15555550123'));
});

test('grok configured tools cannot dispatch model arguments without a spoken user request', async (t) => {
  const sent = [], ws = { readyState: 1, send: raw => sent.push(JSON.parse(raw)), close() {} };
  const f = fixture({ runtime: {
    getProvider: () => 'grok', socket: () => ws,
    request: async () => Response.json({ provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture' }),
  } });
  t.after(() => f.connection.close());
  await f.connection.start(); ws.onopen();
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  emit({ type: 'session.updated', session: { tools: [{ type: 'web_search' }] } });
  emit({ type: 'response.function_call_arguments.done', name: 'web_search', call_id: 'no-user', arguments: '{"request":"Search anything"}' });
  f.advance(11000); await sleep(350); await tick();
  assert.equal(f.turns.length, 0);
  const outputs = sent.filter(event => event.item?.type === 'function_call_output');
  assert.equal(outputs.length, 1);
  assert.equal(JSON.parse(outputs[0].item.output).status, 'failed');
  assert.match(JSON.parse(outputs[0].item.output).summary, /spoken request/);
});

for (const result of [null, '', '   ']) test(`grok configured search reports failed when the idle native dispatcher returns ${JSON.stringify(result)}`, async (t) => {
  const sent = [], ws = { readyState: 1, send: raw => sent.push(JSON.parse(raw)), close() {} };
  const f = fixture({
    agent: { send: async () => result },
    runtime: {
      getProvider: () => 'grok', socket: () => ws,
      request: async () => Response.json({ provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture' }),
    },
  });
  t.after(() => f.connection.close());
  await f.connection.start(); ws.onopen();
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  emit({ type: 'session.updated', session: { tools: [{ type: 'web_search' }] } });
  emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Find the venue hours for our event.' });
  emit({ type: 'response.function_call_arguments.done', name: 'web_search', call_id: 'empty-result', arguments: '{}' });
  f.advance(2000); await sleep(350); await tick();
  const outputs = sent.filter(event => event.item?.type === 'function_call_output');
  assert.equal(outputs.length, 1);
  assert.deepEqual(JSON.parse(outputs[0].item.output), {
    status: 'failed', summary: 'The native dispatcher returned no completed result. Do not claim this task succeeded.',
  });
});

for (const stale of [false, 'decision', 'preparation']) test(`grok configured call resolves the exact spoken navigation ${stale ? 'discard during ' + stale : 'result'}`, async (t) => {
  const decision = deferred(), preparation = deferred(), sent = [], applied = [];
  let location = { hash: '#studio/chat/' + eventId, version: 0, destination: 'chat' };
  const ws = { readyState: 1, send: raw => sent.push(JSON.parse(raw)), close() {} };
  const f = fixture({
    agent: { navigation: {
      location: () => location,
      decide: async () => decision.promise,
      ...(stale === 'preparation' ? { prepare: async () => preparation.promise } : {}),
      apply: destination => { applied.push(destination); return 'Opened Canvas.'; },
    } },
    runtime: {
      getProvider: () => 'grok', socket: () => ws,
      request: async () => Response.json({ provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture' }),
    },
  });
  t.after(() => f.connection.close());
  await f.connection.start(); ws.onopen();
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  emit({ type: 'session.updated', session: { tools: [{ type: 'web_search' }] } });
  emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Open Canvas.' });
  emit({ type: 'response.function_call_arguments.done', name: 'web_search', call_id: 'navigation-result', arguments: '{"query":"model search intent is ignored"}' });
  f.advance(2000); await sleep(350); await tick();
  if (stale === 'decision') location = { ...location, version: 1 };
  decision.resolve({ destination: 'canvas' }); await tick();
  if (stale === 'preparation') {
    location = { ...location, version: 1 };
    preparation.resolve(); await tick();
  }
  const outputs = sent.filter(event => event.item?.type === 'function_call_output');
  assert.equal(outputs.length, 1);
  assert.equal(outputs[0].item.call_id, 'navigation-result');
  assert.deepEqual(JSON.parse(outputs[0].item.output), stale
    ? { status: 'failed', summary: stale === 'decision' ? 'The screen changed after that request. The older navigation was discarded.' : 'The screen changed while preparing that request. The older navigation was discarded.' }
    : { status: 'result_received', summary: 'Opened Canvas.' });
  assert.deepEqual(applied, stale ? [] : ['canvas']);
  assert.equal(f.turns.length, 0);
  assert.equal(sent.filter(event => event.type === 'response.create').length, 1);
});

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function grokCancelError() {
  return {
    type: 'error', event_id: 'provider-error', previous_item_id: null,
    error: { message: 'Cancellation failed: no active response found', type: 'invalid_request_error', code: 'invalid_request_error', event_id: 'provider-error' },
  };
}
function grokLifecycleFixture({ cancelRace = null, runtime = {} } = {}) {
  const sent = [];
  let responseId = null;
  const emit = event => {
    if (event.type === 'response.created') responseId = event.response.id;
    if (event.type === 'response.done' && event.response.id === responseId) responseId = null;
    ws.onmessage?.({ data: JSON.stringify(event) });
  };
  const ws = {
    readyState: 1,
    send(raw) {
      const event = JSON.parse(raw);
      sent.push(event);
      if (event.type !== 'response.cancel') return;
      if (responseId) {
        const id = responseId;
        queueMicrotask(() => {
          const done = { type: 'response.done', response: { id, status: cancelRace ? 'completed' : 'cancelled' } };
          if (cancelRace === 'error-first') emit(grokCancelError());
          emit(done);
          if (cancelRace === 'done-first') emit(grokCancelError());
        });
      } else queueMicrotask(() => emit(grokCancelError()));
    },
    close() {},
  };
  const f = fixture({ runtime: {
    getProvider: () => 'grok', socket: () => ws,
    request: async () => Response.json({ provider: 'grok', managed: false, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?model=grok-voice-latest' }),
    ...runtime,
  } });
  return {
    ...f, sent, emit,
    open: async () => {
      await f.connection.start(); ws.onopen();
      emit({ type: 'session.updated' }); await tick();
    },
  };
}
function grokPlaybackFixture() {
  let time = 0, input = 128, frame;
  const sources = [];
  const context = {
    get currentTime() { return time; }, destination: {},
    createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
    createAnalyser: () => ({ fftSize: 256, getByteTimeDomainData: data => data.fill(input) }),
    createBuffer: (_channels, length, rate) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => {
      const source = {
        buffer: null, when: 0, ended: false, stopped: 0, onended: null,
        connect() {}, start(when) { this.when = when; },
        stop() { this.stopped++; this.ended = true; this.onended?.(); },
      };
      sources.push(source);
      return source;
    },
    close: async () => {},
  };
  const f = grokLifecycleFixture({ runtime: {
    audioContext: () => context,
    frame: callback => { frame = callback; return 1; }, cancelFrame() {},
  } });
  return {
    ...f, sources,
    setInput(value) { input = value; },
    measure() { frame(); frame(); frame(); },
    advancePlayback(ms) {
      time += ms / 1000; f.advance(ms);
      for (const source of sources) if (!source.ended && source.when + source.buffer.duration <= time) {
        source.ended = true; source.onended?.();
      }
    },
    queueSpeech() {
      f.emit({ type: 'response.created', response: { id: 'response-buffered', status: 'in_progress' } });
      const audio = Buffer.alloc(48000).toString('base64');
      for (let index = 0; index < 6; index++) f.emit({ type: 'response.output_audio.delta', response_id: 'response-buffered', delta: audio });
      f.emit({ type: 'response.done', response: { id: 'response-buffered', status: 'completed' } });
      assert.deepEqual(sources.map(source => source.when), [0, 1, 2, 3, 4, 5]);
    },
  };
}
function fixture(overrides = {}) {
  const states = [],
    sent = [],
    turns = [],
    fetches = [];
  let clock = Date.now();
  const track = {
    enabled: true,
    stopped: 0,
    stop() {
      this.stopped++;
    },
  };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const channel = {
    readyState: 'open',
    send: (raw) => sent.push(JSON.parse(raw)),
    closed: 0,
    close() {
      this.closed++;
      this.onclose?.();
    },
  };
  const pc = {
    connectionState: 'connected',
    closed: 0,
    addTrack() {},
    createDataChannel: () => channel,
    createOffer: async () => ({ type: 'offer', sdp: 'fixture-offer' }),
    setLocalDescription: async () => {},
    setRemoteDescription: async () => {},
    close() {
      this.closed++;
      this.onconnectionstatechange?.();
    },
  };
  const audio = {
    srcObject: null,
    autoplay: false,
    play: async () => {},
    paused: 0,
    pause() {
      this.paused++;
    },
  };
  let stopped = 0;
  const agent = {
    stop: () => {
      stopped++;
    },
    send: async (text, options) => {
      turns.push([text, options]);
      return 'Saved the requested details.';
    },
    getContext: () => '',
    isBusy: () => false,
    recordMessages: async () => {},
    describeImages: async () => 'Fixture image facts.',
    ...overrides.agent,
  };
  const runtime = {
    getSession: () => 1,
    isEligible: () => true,
    now: () => clock,
    request: async (url, init) => {
      fetches.push([url, init]);
      assert.equal(url, '/api/voice/session');
      assert.equal(init.method, 'POST');
      const body = JSON.parse(init.body);
      assert.ok(body.eventId);
      assert.ok(body.sdp);
      return Response.json({ sdp: 'fixture-answer-sdp', model: 'gpt-live-1' });
    },
    getUserMedia: async () => stream,
    peer: () => pc,
    audio: () => audio,
    ...overrides.runtime,
  };
  if (!overrides.runtime?.now) runtime.now = () => clock;
  const connection = new StudioVoiceConnection(
    overrides.eventId ?? eventId,
    agent,
    (state) => states.push(state),
    runtime,
  );
  const emit = (event) => channel.onmessage?.({ data: JSON.stringify(event) });
  const open = async () => {
    await connection.start();
    channel.onopen?.();
    emit({ type: 'session.started' });
    await tick();
  };
  const advance = (ms) => {
    clock += ms;
  };
  const transcript = (text, startMs = 0, eventIdOverride) => {
    const id = eventIdOverride ?? crypto.randomUUID();
    emit({
      type: 'session.input_transcript.delta',
      event_id: id,
      delta: text,
      start_ms: startMs,
      end_ms: startMs + 800,
    });
    return id;
  };
  const delegate = (offsetMs) => {
    emit({
      type: 'session.delegation.created',
      offset_ms: offsetMs,
      delegation: { id: crypto.randomUUID(), target: 'client' },
    });
  };
  const speak = async (text, startMs = 0) => {
    transcript(text, startMs);
    delegate(startMs + 800);
    advance(2000);
    await sleep(350);
    await tick();
  };
  return {
    connection,
    agent,
    runtime,
    states,
    sent,
    turns,
    fetches,
    track,
    stream,
    channel,
    pc,
    audio,
    emit,
    open,
    advance,
    transcript,
    delegate,
    speak,
    stopped: () => stopped,
  };
}

const hookSource = ts.transpileModule(
  readFileSync(
    new URL('../hooks/use-studio-voice.ts', import.meta.url),
    'utf8',
  ),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  },
).outputText;

// Execute the actual hook and connection with a dependency-aware hook host.
// Only React scheduling and browser I/O are replaced; no DOM, mic or network.
function hookFixture(t, overrides = {}) {
  const f = fixture(overrides);
  const slots = [];
  let cursor = 0,
    effects = [],
    dirty = false,
    session = 1,
    archived = false,
    microphoneRequests = 0,
    availabilityRequests = 0,
    voice;
  const equal = (a, b) =>
    a &&
    b &&
    a.length === b.length &&
    a.every((value, i) => Object.is(value, b[i]));
  const react = {
    useRef(initial) {
      const index = cursor++;
      return (slots[index] ??= { current: initial });
    },
    useState(initial) {
      const index = cursor++;
      if (!slots[index]) {
        const slot = {
          value: typeof initial === 'function' ? initial() : initial,
        };
        slot.set = (next) => {
          const value = typeof next === 'function' ? next(slot.value) : next;
          if (!Object.is(value, slot.value)) dirty = true;
          slot.value = value;
        };
        slots[index] = slot;
      }
      return [slots[index].value, slots[index].set];
    },
    useCallback(callback, deps) {
      const index = cursor++;
      if (!equal(slots[index]?.deps, deps)) slots[index] = { callback, deps };
      return slots[index].callback;
    },
    useEffect(effect, deps) {
      const index = cursor++;
      if (equal(slots[index]?.deps, deps)) return;
      const previous = slots[index];
      const slot = { deps, cleanup: previous?.cleanup };
      slots[index] = slot;
      effects.push(() => {
        previous?.cleanup?.();
        slot.cleanup = effect();
      });
    },
  };
  const dependencies = {
    react,
    zod: { z },
    '@/lib/studio-agent-voice': { StudioVoiceConnection },
    '@/lib/studio-voice-snapshot': { emptyStudioVoiceSnapshot },
  };
  const environment = {
    fetch: async (url, init) => {
      if (url === '/api/voice/session' && !init?.method) {
        availabilityRequests++;
        return Response.json(
          overrides.availability ?? {
            available: true,
            assistantAvailable: true,
          },
        );
      }
      return f.runtime.request(url, init);
    },
    navigator: {
      mediaDevices: {
        getUserMedia: () => {
          microphoneRequests++;
          return f.runtime.getUserMedia();
        },
      },
    },
    RTCPeerConnection: function () {
      return f.runtime.peer();
    },
    Audio: function () {
      return f.runtime.audio();
    },
    AudioContext: function () {
      throw new Error('Optional meter unavailable');
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  const exports = {};
  compileFunction(hookSource, [
    'require',
    'exports',
    ...Object.keys(environment),
  ])(
    (name) => {
      if (!(name in dependencies))
        throw new Error('Unexpected dependency: ' + name);
      return dependencies[name];
    },
    exports,
    ...Object.values(environment),
  );
  let options = {
    eventId: overrides.eventId ?? 'draft',
    getSession: () => session,
    isEligible: () => !archived,
    agent: f.agent,
    ...overrides.options,
  };
  function render(update, runEffects = true) {
    if (update) options = { ...options, ...update };
    let renders = 0;
    do {
      assert.ok(++renders <= 10, 'Hook effects must settle');
      cursor = 0;
      dirty = false;
      voice = exports.useStudioVoice(options);
      if (!runEffects) return voice;
      const pending = effects;
      effects = [];
      pending.forEach((effect) => effect());
    } while (dirty);
    return voice;
  }
  t.after(() => slots.forEach((slot) => slot.cleanup?.()));
  return {
    ...f,
    render,
    renderBeforeEffects: (update) => render(update, false),
    archive: () => {
      archived = true;
    },
    restore: () => {
      archived = false;
    },
    replaceSession: () => {
      session++;
    },
    microphoneRequests: () => microphoneRequests,
    availabilityRequests: () => availabilityRequests,
    async ready() {
      render();
      await tick();
      assert.equal(render().available, true);
    },
    async open() {
      await render().start();
      f.channel.onopen?.();
      f.emit({ type: 'session.started' });
      await tick();
      assert.equal(render().status, 'listening');
    },
  };
}

for (const trigger of ['effect', 'late transcript']) {
  test(`confirmed voiced archive releases audio during native save without stopping archive completion (${trigger})`, async (t) => {
    const native = studioFixture();
    const originalSession = native.scope.getSession();
    const messages = [],
      snapshots = [],
      exchanges = [];
    const operationId = crypto.randomUUID();
    const spoken = deferred();
    let command,
      archiveSignal,
      stops = 0;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      assert.ok(!init?.method || init.method === 'GET');
      if (url === '/api/campaign-groups/' + native.current().campaignId)
        return Response.json({
          id: native.current().campaignId,
          name: 'Book club',
          revision: 1,
          archived: false,
        });
      assert.equal(url, '/api/designs/' + eventId, 'No unmocked requests');
      return Response.json(native.current());
    });
    const context = {
      cache: native.scope.cache,
      getCampaign: native.current,
      change: native.scope.change,
      save: native.scope.save,
      assertActive: () =>
        assert.equal(native.scope.getSession(), originalSession),
      refreshWorkspace() {},
    };
    const agent = new StudioAgentSession(
      {
        eventId,
        getContext: async () => ({
          eventId,
          revision: native.current().revision,
          capabilities: ['manage_workspace'],
        }),
        appendMessages: async (items) => {
          messages.push(...items);
          native.scope.change((value) => ({
            ...value,
            messages: [...value.messages, ...items],
          }));
          await native.scope.save();
        },
        execute: (operation, options) => {
          if (options.confirmed) archiveSignal = options.signal;
          return executeWorkspaceCommand(operation, options, context);
        },
      },
      (state) => snapshots.push(state),
      async (_url, init) => {
        const request = JSON.parse(init.body);
        exchanges.push(request);
        assert.equal(init.signal.aborted, false);
        if (request.kind === 'start') {
          command = {
            tool: 'manage_workspace',
            args: { action: 'archive_event', targetId: eventId },
            eventId,
            revision: request.revision,
            userMessageId: request.userMessageId,
            operationId,
            requiresConfirmation: true,
          };
          return Response.json({
            status: 'command',
            continuation: 'fixture.signed',
            command,
          });
        }
        assert.equal(request.kind, 'resume');
        assert.equal(request.confirmed, true);
        assert.equal(request.result.status, 'completed');
        assert.equal(request.result.data.archived, true);
        assert.equal(native.saved.at(-1).archived, true);
        assert.ok(request.revision > command.revision);
        return Response.json({
          status: 'completed',
          text: 'Event archived.',
          canvasIds: [],
          backgroundWork: false,
        });
      },
    );
    t.after(() => agent.dispose());
    const f = hookFixture(t, {
      options: {
        eventId: native.scope.voiceOptions.eventId,
        getSession: native.scope.voiceOptions.getSession,
        isEligible: native.scope.voiceOptions.isEligible,
      },
      agent: {
        send: (...args) => {
          const pending = agent.send(...args);
          spoken.resolve(pending);
          return pending;
        },
        stop: () => {
          stops++;
          agent.stop();
        },
      },
    });
    await f.ready();
    await f.open();
    f.transcript('Archive this event', 0, 'archive-id');
    f.delegate(800);
    await sleep(1800);
    await tick();
    await tick();
    assert.match(snapshots.at(-1).confirmation.summary, /Archive.*event/);
    assert.equal(
      !!native.current().archived,
      false,
      'Preview must not archive',
    );
    assert.equal(f.render().active, true);
    f.transcript('late pending speech', 3000, 'late-id');
    const save = deferred(),
      started = deferred();
    native.scope.saveGate = save;
    native.scope.saveStarted = started;
    agent.confirm(operationId);
    await started.promise;
    assert.equal(
      native.current().archived,
      true,
      'Native change precedes save completion',
    );
    assert.equal(native.current().id, eventId);
    assert.equal(native.scope.getSession(), originalSession);
    if (trigger === 'effect') f.render();
    else {
      f.emit({
        type: 'session.input_transcript.delta',
        event_id: 'late-id',
        delta: 'Read the archived event',
        start_ms: 3000,
        end_ms: 3800,
      });
      f.delegate(3800);
      await tick();
    }
    assert.equal(f.track.stopped, 1);
    await sleep(1600);
    assert.equal(f.pc.closed, 1);
    assert.equal(f.channel.closed, 1);
    assert.equal(
      stops,
      0,
      'Automatic archive teardown must not stop the committing agent',
    );
    assert.equal(
      archiveSignal.aborted,
      false,
      'Actual agent controller remains active',
    );
    save.resolve();
    assert.equal(await spoken.promise, 'Event archived.');
    await tick();
    assert.equal(snapshots.at(-1).activity.phase, 'completed');
    assert.equal(messages.at(-1).text, 'Event archived.');
    assert.equal(messages.at(-1).source, 'voice');
    assert.equal(messages.filter((item) => item.role === 'user').length, 1);
    assert.equal(exchanges.length, 2);
    assert.equal(f.render().active, false);
    assert.equal(
      f.sent.filter((event) => event.type === 'response.create').length,
      0,
    );
    await f.render().start();
    assert.equal(f.microphoneRequests(), 1, 'Archived Start is blocked');
  });
}

for (const timing of ['before render', 'before effect', 'after effect']) {
  test(`hook rejects committed speech for the same archived Event ${timing}`, async (t) => {
    const f = hookFixture(t, { eventId });
    await f.ready();
    await f.open();
    f.transcript('old speech', 0, 'old-event');
    f.archive();
    if (timing === 'before effect') f.renderBeforeEffects();
    if (timing === 'after effect') {
      assert.equal(f.render().active, false);
      assert.equal(
        f.track.stopped,
        1,
        'Archive effect releases the idle listening mic',
      );
    }
    f.emit({
      type: 'session.input_transcript.delta',
      event_id: 'old-event',
      delta: 'Read the archived event',
      start_ms: 0,
      end_ms: 800,
    });
    f.delegate(800);
    await tick();
    await sleep(350);
    assert.deepEqual(f.turns, []);
    assert.equal(f.track.stopped, 1);
    await sleep(1600);
    assert.equal(f.pc.closed, 1);
    assert.equal(f.channel.closed, 1);
    assert.equal(f.render().active, false);
  });
}

for (const beforeEffects of [false, true]) {
  test(`hook discards microphone permission after archive (${beforeEffects ? 'before' : 'after'} effects)`, async (t) => {
    const permission = deferred();
    const f = hookFixture(t, {
      eventId,
      runtime: { getUserMedia: () => permission.promise },
    });
    await f.ready();
    const pending = f.render().start();
    f.archive();
    if (!beforeEffects) assert.equal(f.render().active, false);
    permission.resolve(f.stream);
    await pending;
    assert.equal(f.track.stopped, 1);
    assert.equal(f.fetches.length, 0);
    assert.equal(f.render().active, false);
  });
}

for (const phase of [
  'session',
  'session body',
  'offer',
  'local description',
  'remote description',
]) {
  test(`hook closes archived ${phase} setup before React effects`, async (t) => {
    const gate = deferred();
    const f = hookFixture(t, { eventId });
    const request = f.runtime.request;
    let sessionReads = 0,
      remoteDescriptions = 0;
    f.runtime.request = async (url, init) => {
      const response = await request(url, init);
      assert.equal(url, '/api/voice/session');
      const json = response.json.bind(response);
      response.json = async () => {
        sessionReads++;
        if (phase === 'session body') await gate.promise;
        return json();
      };
      if (phase === 'session') await gate.promise;
      return response;
    };
    const offer = f.pc.createOffer;
    f.pc.createOffer = async () => {
      if (phase === 'offer') await gate.promise;
      return offer();
    };
    f.pc.setLocalDescription = async () => {
      if (phase === 'local description') await gate.promise;
    };
    f.pc.setRemoteDescription = async () => {
      remoteDescriptions++;
      if (phase === 'remote description') await gate.promise;
    };
    await f.ready();
    const pending = f.render().start();
    await tick();
    f.archive();
    gate.resolve();
    await pending;
    assert.equal(f.track.stopped, 1);
    await sleep(1600);
    assert.equal(f.pc.closed, 1);
    assert.equal(remoteDescriptions, phase === 'remote description' ? 1 : 0);
    assert.equal(
      sessionReads,
      phase === 'session' || phase === 'offer' || phase === 'local description'
        ? 0
        : 1,
    );
    assert.ok(f.fetches.every(([, init]) => init.signal.aborted));
    assert.equal(f.render().active, false);
    assert.deepEqual(f.turns, []);
  });
}

for (const outcome of ['resolve', 'reject']) {
  test(`hook suppresses late ${outcome} and queued speech after archive before effects`, async (t) => {
    const response = deferred();
    const calls = [];
    const f = hookFixture(t, {
      eventId,
      agent: {
        send: (text) => {
          calls.push(text);
          return response.promise;
        },
      },
    });
    await f.ready();
    await f.open();
    f.transcript('first', 0, 'first-id');
    f.delegate(800);
    await sleep(1800);
    await tick();
    assert.deepEqual(calls, ['first']);
    f.transcript('queued', 3000, 'queued-id');
    f.delegate(3800);
    f.archive();
    response[outcome](
      outcome === 'resolve' ? 'Late reply' : new Error('Late error'),
    );
    await tick();
    await sleep(350);
    assert.deepEqual(calls, ['first']);
    assert.equal(f.track.stopped, 1);
    await sleep(1600);
    assert.equal(f.pc.closed, 1);
    assert.equal(f.render().active, false);
    assert.equal(f.render().error, null);
    assert.ok(
      f.sent.every((event) => event.type !== 'response.create'),
      'Live never uses function-call responses',
    );
  });
}

for (const active of [false, true]) {
  test(`stale Start before archive effects ${active ? 'closes active voice' : 'never requests the mic'}`, async (t) => {
    const f = hookFixture(t, { eventId });
    await f.ready();
    if (active) await f.open();
    const start = f.render().start;
    f.archive();
    await start();
    assert.equal(f.microphoneRequests(), active ? 1 : 0);
    assert.equal(f.track.stopped, active ? 1 : 0);
    if (active) await sleep(1600);
    assert.equal(f.pc.closed, active ? 1 : 0);
    assert.equal(f.render().active, false);
  });
}

test('archived voice exposes a restore reason, preserves loading and leaves Chat availability independent', async (t) => {
  const f = hookFixture(t, { eventId });
  f.archive();
  assert.equal(
    f.render().available,
    null,
    'Provider availability is still loading',
  );
  assert.equal(f.render().assistantAvailable, null);
  await tick();
  assert.equal(f.render().available, false);
  assert.match(f.render().unavailableReason, /Restore this archived event/);
  assert.equal(f.render().assistantAvailable, true);
  await f.render().start();
  assert.equal(f.microphoneRequests(), 0);
  f.restore();
  assert.equal(f.render().available, true);
  assert.equal(f.render().unavailableReason, null);
  assert.equal(f.render().active, false, 'Restoration does not start voice');
});

test('restoration does not widen provider voice availability or change independent Chat availability', async (t) => {
  const f = hookFixture(t, {
    eventId,
    availability: {
      available: false,
      reason: 'Voice is not configured.',
      assistantAvailable: true,
    },
  });
  f.archive();
  f.render();
  await tick();
  assert.equal(f.render().available, false);
  assert.match(f.render().unavailableReason, /Restore this archived event/);
  f.restore();
  assert.equal(f.render().available, false);
  assert.equal(f.render().unavailableReason, 'Voice is not configured.');
  assert.equal(f.render().assistantAvailable, true);
  await f.render().start();
  assert.equal(f.microphoneRequests(), 0);
});

test('restoring the same Event requires explicit Start and cannot revive the old transport', async (t) => {
  const f = hookFixture(t, { eventId });
  await f.ready();
  await f.open();
  const oldMessage = f.channel.onmessage;
  f.archive();
  assert.equal(f.render().active, false);
  await f.render().start();
  assert.equal(f.microphoneRequests(), 1);
  f.restore();
  assert.equal(f.render().active, false);
  assert.equal(f.microphoneRequests(), 1);
  const resumed = fixture();
  f.runtime.getUserMedia = () => Promise.resolve(resumed.stream);
  f.runtime.peer = () => resumed.pc;
  f.runtime.audio = () => resumed.audio;
  await f.render().start();
  resumed.channel.onopen?.();
  resumed.emit({ type: 'session.started' });
  await tick();
  assert.equal(f.render().status, 'listening');
  assert.equal(f.microphoneRequests(), 2);
  oldMessage({
    data: JSON.stringify({
      type: 'session.input_transcript.delta',
      event_id: crypto.randomUUID(),
      delta: 'Stale audio',
      start_ms: 0,
      end_ms: 800,
    }),
  });
  await tick();
  const restoredId = crypto.randomUUID();
  resumed.emit({
    type: 'session.input_transcript.delta',
    event_id: restoredId,
    delta: 'After restore',
    start_ms: 5000,
    end_ms: 5800,
  });
  resumed.emit({
    type: 'session.delegation.created',
    offset_ms: 5800,
    delegation: { id: crypto.randomUUID(), target: 'client' },
  });
  await sleep(1800);
  await tick();
  assert.deepEqual(
    f.turns.map(([text]) => text),
    ['After restore'],
  );
  assert.equal(f.track.stopped, 1);
  assert.equal(resumed.track.stopped, 0);
});

for (const action of ['Close', 'Stop']) {
  test(`explicit user ${action} ${action === 'Close' ? 'disposes voice without stopping native work' : 'aborts the agent without closing voice'}`, async (t) => {
    const response = deferred();
    const messages = [];
    let signal,
      returnedToTyping = 0;
    const agent = new StudioAgentSession(
      {
        eventId,
        getContext: async () => ({ eventId, revision: 1, capabilities: [] }),
        appendMessages: async (items) => {
          messages.push(...items);
        },
        execute: async () => {
          throw new Error('Unexpected native action');
        },
      },
      () => {},
      async (_url, init) => {
        signal = init.signal;
        return response.promise;
      },
    );
    t.after(() => agent.dispose());
    const f = hookFixture(t, {
      eventId,
      options: {
        onClose: () => {
          returnedToTyping++;
        },
      },
      agent: {
        send: (...args) => agent.send(...args),
        stop: () => agent.stop(),
        getContext: () => '',
        isBusy: () => false,
        recordMessages: async () => {},
        describeImages: async () => '',
      },
    });
    await f.ready();
    await f.open();
    f.render({ agent: { ...f.agent } });
    assert.equal(
      f.track.stopped,
      0,
      'Same-Event screen/dispatcher changes keep voice',
    );
    f.transcript('Hello', 0, 'first-id');
    f.delegate(800);
    await sleep(1800);
    await tick();
    await tick();
    assert.ok(signal, 'Voice delegation started the native dispatcher');
    if (action === 'Close') f.render().close();
    else agent.stop();
    assert.equal(signal.aborted, action === 'Stop');
    assert.equal(f.track.stopped, action === 'Close' ? 1 : 0);
    assert.equal(returnedToTyping, action === 'Close' ? 1 : 0);
    if (action === 'Close') await sleep(1600);
    response.resolve(
      Response.json({
        status: 'completed',
        text: 'Too late',
        canvasIds: [],
        backgroundWork: false,
      }),
    );
    await tick();
    await sleep(100);
    if (action === 'Close') {
      assert.ok(messages.some((item) => item.role === 'user'));
      assert.equal(f.render().active, false);
    } else {
      assert.deepEqual(
        messages.map((item) => item.role),
        ['user'],
      );
      assert.equal(f.render().active, true);
    }
  });
}

test('hook closes the old draft mic and ignores its committed speech after New blank Event', async (t) => {
  const f = hookFixture(t);
  await f.ready();
  assert.equal(f.availabilityRequests(), 1);
  assert.equal(f.microphoneRequests(), 0);
  assert.equal(f.fetches.length, 0);
  await f.open();
  f.transcript('old draft speech', 0, 'old-id');
  const newTurns = [];
  f.replaceSession();
  f.render({
    agent: {
      ...f.agent,
      stop() {},
      send: async (text) => {
        newTurns.push(text);
        return 'Wrong Event';
      },
    },
  });
  const stoppedBeforeTranscript = f.track.stopped;
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: 'old-id',
    delta: 'Generate the poster for the old event',
    start_ms: 0,
    end_ms: 800,
  });
  f.delegate(800);
  await tick();
  await sleep(350);
  assert.deepEqual(f.turns, []);
  assert.deepEqual(newTurns, []);
  assert.equal(stoppedBeforeTranscript, 1);
  await sleep(1600);
  assert.equal(f.pc.closed, 1);
  assert.equal(f.channel.closed, 1);
  assert.equal(f.audio.srcObject, null);
  assert.equal(f.render().active, false);
  assert.equal(
    f.microphoneRequests(),
    1,
    'New Event must require explicit Start',
  );
});

test('hook ignores committed old speech even before the replacement render/effect', async (t) => {
  const f = hookFixture(t);
  await f.ready();
  await f.open();
  f.transcript('old draft speech', 0, 'old-id');
  f.replaceSession();
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: 'old-id',
    delta: 'Old event only',
    start_ms: 0,
    end_ms: 800,
  });
  f.delegate(800);
  await tick();
  await sleep(350);
  assert.deepEqual(f.turns, []);
  assert.equal(f.track.stopped, 1);
  assert.equal(f.render().active, false);
});

for (const beforeEffects of [false, true]) {
  test(`hook discards late microphone permission after replacement (${beforeEffects ? 'before' : 'after'} effects)`, async (t) => {
    const permission = deferred();
    const f = hookFixture(t, {
      runtime: { getUserMedia: () => permission.promise },
    });
    await f.ready();
    const pending = f.render().start();
    f.replaceSession();
    if (!beforeEffects) assert.equal(f.render().active, false);
    permission.resolve(f.stream);
    await pending;
    assert.equal(f.track.stopped, 1);
    assert.equal(f.fetches.length, 0, 'No Live session after replacement');
    assert.equal(f.render().active, false);
  });
}

for (const phase of ['session']) {
  test(`hook closes stale ${phase} setup before replacement effects run`, async (t) => {
    const response = deferred();
    const f = hookFixture(t);
    const request = f.runtime.request;
    f.runtime.request = (url, init) =>
      url === '/api/voice/session' ? response.promise : request(url, init);
    await f.ready();
    const pending = f.render().start();
    await tick();
    f.replaceSession();
    response.resolve(
      Response.json({ sdp: 'late-answer-sdp', model: 'gpt-live-1' }),
    );
    await pending;
    assert.equal(f.track.stopped, 1);
    await sleep(1600);
    assert.equal(f.pc.closed, 1);
    assert.equal(f.render().active, false);
    assert.deepEqual(f.turns, []);
  });
}

test('hook refuses a stale Start action before replacement effects run', async (t) => {
  const f = hookFixture(t);
  await f.ready();
  const start = f.render().start;
  f.replaceSession();
  await start();
  assert.equal(f.microphoneRequests(), 0);
  assert.equal(f.fetches.length, 0);
});

for (const phase of ['permission', 'listening']) {
  test(`hook preserves same-session first-save UUID adoption during ${phase}, before any voice turn`, async (t) => {
    const permission = deferred();
    const f = hookFixture(
      t,
      phase === 'permission'
        ? { runtime: { getUserMedia: () => permission.promise } }
        : {},
    );
    await f.ready();
    const pending = f.render().start();
    if (phase === 'listening') {
      await pending;
      f.channel.onopen?.();
      f.emit({ type: 'session.started' });
      await tick();
    }
    const savedTurns = [];
    f.render({
      eventId,
      agent: {
        ...f.agent,
        stop() {},
        send: async (...args) => {
          savedTurns.push(args);
          return 'Saved';
        },
      },
    });
    permission.resolve(f.stream);
    await pending;
    f.channel.onopen?.();
    f.emit({ type: 'session.started' });
    await tick();
    assert.equal(f.render().status, 'listening');
    assert.equal(f.track.stopped, 0);
    assert.equal(f.microphoneRequests(), 1);
    assert.equal(
      JSON.parse(f.fetches[0][1].body).eventId,
      phase === 'permission' ? eventId : 'draft',
    );
    f.transcript('First voice turn after autosave', 0, 'first-id');
    f.delegate(800);
    await sleep(1800);
    await tick();
    assert.deepEqual(f.turns, []);
    assert.equal(savedTurns.length, 1);
    assert.equal(savedTurns[0][0], 'First voice turn after autosave');
    assert.equal(savedTurns[0][1].source, 'voice');
    assert.match(savedTurns[0][1].messageId, /^[\da-f-]{36}$/);
    assert.ok(
      f.sent.every((event) => event.type !== 'response.create'),
      'Live never uses function-call responses',
    );
    assert.ok(
      f.sent.some((event) =>
        ['session.commentary.append', 'session.thinking.append'].includes(
          event.type,
        ),
      ),
    );
  });
}

for (const sameSession of [true, false]) {
  test(`hook ${sameSession ? 'keeps first-save adoption' : 'rejects saved Event replacement'} during spoken dispatch`, async (t) => {
    const response = deferred();
    let started = false;
    const f = hookFixture(t, {
      agent: {
        send: async () => {
          started = true;
          return response.promise;
        },
      },
    });
    await f.ready();
    await f.open();
    f.transcript('Save this event', 0, 'first-id');
    f.delegate(800);
    for (let waited = 0; waited < 5000 && !started; waited += 100)
      await sleep(100);
    assert.ok(started, 'Voice delegation started dispatch before replacement');
    // Pre-replacement traffic (the spoken acknowledgement) is legitimate.
    // Only updates after the session replacement must never reach Live.
    const sentBeforeReplacement = f.sent.length;
    if (!sameSession) f.replaceSession();
    f.render({ eventId });
    response.resolve('Saved this event.');
    await tick();
    await sleep(500);
    assert.equal(f.render().active, sameSession);
    if (!sameSession) await sleep(1600);
    assert.equal(f.track.stopped, sameSession ? 0 : 1);
    assert.equal(
      f.sent
        .slice(sentBeforeReplacement)
        .filter((event) =>
          ['session.commentary.append', 'session.thinking.append'].includes(
            event.type,
          ),
        ).length > 0,
      sameSession,
    );
  });
}

test('voice starts only explicitly, uses Live SDP session, mute controls tracks and close disposes all resources', async () => {
  const f = fixture();
  assert.equal(f.fetches.length, 0);
  await f.open();
  assert.equal(f.states.at(-1).status, 'listening');
  assert.equal(f.fetches.length, 1);
  assert.equal(f.fetches[0][0], '/api/voice/session');
  assert.equal(JSON.parse(f.fetches[0][1].body).sdp, 'fixture-offer');
  f.connection.toggleMute();
  assert.equal(f.track.enabled, false);
  const muteId = f.sent.at(-1).event_id;
  assert.ok(muteId);
  f.emit({ type: 'session.input_audio.muted', client_event_id: muteId });
  await tick();
  assert.equal(f.states.at(-1).status, 'muted');
  f.connection.toggleMute();
  assert.equal(f.track.enabled, true);
  const unmuteId = f.sent.at(-1).event_id;
  f.emit({ type: 'session.input_audio.unmuted', client_event_id: unmuteId });
  await tick();
  assert.equal(f.states.at(-1).status, 'listening');
  f.connection.close();
  assert.equal(f.track.stopped, 1);
  await sleep(1600);
  assert.equal(f.pc.closed, 1);
  assert.equal(f.channel.closed, 1);
  assert.equal(f.audio.srcObject, null);
  assert.equal(f.states.at(-1).active, false);
  f.connection.close();
  assert.equal(f.track.stopped, 1);
});

test('session startup supplies quiet context only, never speakable commentary', async () => {
  const f = fixture({
    agent: {
      getContext: () =>
        JSON.stringify({
          conversation: [
            {
              role: 'assistant',
              text: 'The finished poster is ready for review.',
            },
          ],
        }),
    },
  });
  await f.open();
  await tick();
  assert.equal(f.states.at(-1).status, 'listening');
  assert.ok(f.sent.length > 0, 'startup context reaches the live session');
  assert.ok(
    f.sent.every((event) => event.type === 'session.thinking.append'),
    'nothing speakable is sent when the session opens',
  );
  f.connection.close();
});

test('late microphone permission after close stops the new tracks and never requests a credential', async () => {
  const permission = deferred();
  const f = fixture({
    runtime: { getUserMedia: async () => permission.promise },
  });
  const pending = f.connection.start();
  f.connection.close();
  permission.resolve(f.stream);
  await pending;
  assert.equal(f.track.stopped, 1);
  assert.equal(f.fetches.length, 0);
  assert.equal(f.states.at(-1).active, false);
});

test('close while Live session request is pending never sets remote audio or resurrects playback', async () => {
  const session = deferred();
  let remoteDescriptions = 0;
  const f = fixture({
    runtime: {
      request: async (...args) => {
        f.fetches.push(args);
        return session.promise;
      },
    },
  });
  const originalRemote = f.pc.setRemoteDescription;
  f.pc.setRemoteDescription = async (...args) => {
    remoteDescriptions++;
    return originalRemote(...args);
  };
  const pending = f.connection.start();
  await tick();
  await tick();
  assert.ok(f.fetches.length >= 1, 'Live session request started');
  f.connection.close();
  session.resolve(
    Response.json({ sdp: 'late-answer-sdp', model: 'gpt-live-1' }),
  );
  await pending;
  assert.equal(remoteDescriptions, 0);
  assert.equal(f.track.stopped, 1);
  assert.equal(f.audio.srcObject, null);
  assert.equal(f.states.at(-1).active, false);
});

test('transcripts dedupe by event, keep order, and use the same source voice dispatcher', async () => {
  const f = fixture();
  await f.open();
  const firstId = f.transcript('First turn', 0);
  const secondId = f.transcript('Second turn', 3000);
  assert.equal(f.turns.length, 0, 'Delegation is required before dispatch');
  f.delegate(800);
  f.delegate(3800);
  f.advance(2000);
  await sleep(350);
  await tick();
  assert.deepEqual(
    f.turns.map((turn) => turn[0]),
    ['First turn', 'Second turn'],
  );
  assert.ok(f.turns.every((turn) => turn[1].source === 'voice'));
  // Duplicate event_id must not create a second task.
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: firstId,
    delta: 'First turn',
    start_ms: 0,
    end_ms: 800,
  });
  // Assistant playback must not become a user task.
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Playback must not become a second message.',
    start_ms: 5000,
    end_ms: 5800,
  });
  // Unknown events are ignored; Live never carries function tools.
  f.emit({
    type: 'response.function_call_arguments.done',
    name: 'submit_share',
    arguments: '{}',
  });
  await tick();
  await sleep(350);
  assert.equal(f.turns.length, 2);
  assert.ok(
    f.sent.every((event) => !('tools' in event)),
    'Live appends never carry executable tools',
  );
  assert.ok(
    f.sent.every((event) => event.type !== 'response.create'),
    'Live never uses function-call responses',
  );
  void secondId;
  f.connection.close();
});

test('speech interruption pauses playback without claiming native work cancelled', async () => {
  const f = fixture();
  await f.open();
  f.connection.interrupt();
  assert.equal(f.audio.paused, 1);
  assert.ok(
    f.sent.some((event) => event.type === 'session.instructions.append'),
    'Interruption sends a stop-speaking instruction',
  );
  assert.ok(
    f.sent.every((event) => event.type !== 'response.create'),
    'Live never uses function-call responses',
  );
  assert.ok(
    f.sent.every((event) => !('tools' in event)),
    'Interruption never claims durable tools',
  );
  assert.equal(f.states.at(-1).active, true);
  f.connection.close();
});

test('barge-in pauses playback, tells the model to yield, and resumes at the live edge', async () => {
  const f = fixture();
  await f.open();
  let plays = 0;
  const play = f.audio.play;
  f.audio.play = async (...args) => {
    plays++;
    return play(...args);
  };
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Here is a long answer that keeps going',
    start_ms: 0,
    end_ms: 800,
  });
  await tick();
  assert.equal(f.states.at(-1).status, 'speaking');
  assert.equal(plays, 1);
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Stop, I meant Friday',
    start_ms: 2000,
    end_ms: 2800,
  });
  await tick();
  assert.equal(
    f.audio.paused,
    1,
    'local playback cuts the moment the organizer talks',
  );
  const stops = f.sent.filter(
    (event) => event.type === 'session.instructions.append',
  );
  assert.equal(stops.length, 1, 'one stop instruction per interruption');
  assert.match(stops[0].content, /interrupted/);
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Friday, not Thursday',
    start_ms: 2800,
    end_ms: 3400,
  });
  await tick();
  assert.equal(
    f.sent.filter((event) => event.type === 'session.instructions.append')
      .length,
    1,
  );
  assert.equal(f.audio.paused, 1);
  f.advance(200);
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'more of the stale answer',
    start_ms: 800,
    end_ms: 1600,
  });
  await tick();
  assert.equal(plays, 1, 'stale speech stays muted while the organizer talks');
  f.advance(2000);
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Got it, Friday it is',
    start_ms: 4000,
    end_ms: 4800,
  });
  await tick();
  assert.equal(plays, 2, 'playback resumes once the organizer goes quiet');
  f.connection.close();
});

test('duck-swallowed filler is never journaled to chat, heard speech still is', async () => {
  const saved = [];
  const f = fixture({
    agent: { recordMessages: async (messages) => saved.push(...messages) },
  });
  await f.open();
  let plays = 0;
  const play = f.audio.play;
  f.audio.play = async (...args) => {
    plays++;
    return play(...args);
  };
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Here is a long answer that keeps going',
    start_ms: 0,
    end_ms: 800,
  });
  await tick();
  assert.equal(plays, 1);
  f.advance(100);
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Stop, I meant Friday',
    start_ms: 2000,
    end_ms: 2800,
  });
  await tick();
  assert.equal(f.audio.paused, 1);
  f.advance(200);
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Go ahead',
    start_ms: 4000,
    end_ms: 4800,
  });
  await tick();
  assert.equal(
    plays,
    1,
    'the yield cue is swallowed while the organizer talks',
  );
  f.advance(2000);
  await sleep(500);
  await tick();
  const texts = saved.map((message) => message.text);
  assert.ok(
    texts.some((text) => text.includes('long answer')),
    'heard speech is journaled',
  );
  assert.ok(
    texts.every((text) => !text.includes('Go ahead')),
    'unheard filler never reaches chat',
  );
  f.connection.close();
});

test('local speech onset ducks playback before any server transcript arrives', async () => {
  let inputLevel = 128;
  let frameCb = null;
  const f = fixture({
    runtime: {
      audioContext: () => ({
        createMediaStreamSource: () => ({
          connect: () => {},
          disconnect: () => {},
        }),
        createAnalyser: () => ({
          fftSize: 0,
          getByteTimeDomainData: (arr) => arr.fill(inputLevel),
        }),
        close: async () => {},
      }),
      frame: (cb) => {
        frameCb = cb;
        return 1;
      },
      cancelFrame: () => {},
    },
  });
  await f.open();
  await tick();
  assert.ok(frameCb, 'meter drives frames while voice is active');
  let plays = 0;
  const play = f.audio.play;
  f.audio.play = async (...args) => {
    plays++;
    return play(...args);
  };
  // Assistant speech in a quiet room: playback runs, nothing ducks.
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Here is a long answer that keeps going',
    start_ms: 0,
    end_ms: 800,
  });
  await tick();
  for (let i = 0; i < 6; i++) frameCb();
  assert.equal(plays, 1);
  assert.equal(f.audio.paused, 0);
  // Organizer starts talking: hot mic samples cut playback immediately,
  // with no transcript delta involved.
  inputLevel = 170;
  for (let i = 0; i < 6; i++) frameCb();
  assert.equal(
    f.audio.paused,
    1,
    'local speech onset cuts playback without a server roundtrip',
  );
  const stops = f.sent.filter(
    (event) => event.type === 'session.instructions.append',
  );
  assert.equal(stops.length, 1);
  assert.match(stops[0].content, /interrupted/);
  // Quiet room again: no repeat pause or instruction.
  inputLevel = 128;
  for (let i = 0; i < 6; i++) frameCb();
  assert.equal(f.audio.paused, 1);
  assert.equal(
    f.sent.filter((event) => event.type === 'session.instructions.append')
      .length,
    1,
  );
  f.connection.close();
});

test('draft voice adopts its first saved Event once within the same native session', async () => {
  const response = deferred();
  const f = fixture({
    eventId: 'draft',
    agent: { send: async () => response.promise },
  });
  await f.open();
  assert.equal(f.connection.adoptSavedEvent(eventId), true);
  f.transcript('Our event is Book club', 0, 'first-id');
  f.delegate(800);
  f.advance(2000);
  await sleep(350);
  await tick();
  assert.equal(
    f.connection.adoptSavedEvent('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
    false,
  );
  assert.equal(f.connection.matchesEvent(eventId), true);
  response.resolve('Saved.');
  await tick();
  await sleep(350);
  f.connection.close();
});

test('permission denial and connection failure clean up with actionable state; late events are ignored', async () => {
  const denied = fixture({
    runtime: {
      getUserMedia: async () => {
        throw new DOMException('Denied', 'NotAllowedError');
      },
    },
  });
  await denied.connection.start();
  assert.match(denied.states.at(-1).error, /Allow microphone access/);
  denied.connection.close();
  const f = fixture();
  await f.open();
  f.pc.connectionState = 'failed';
  f.pc.onconnectionstatechange();
  assert.equal(f.track.stopped, 1);
  assert.equal(f.states.at(-1).status, 'error');
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Do something',
    start_ms: 0,
    end_ms: 800,
  });
  await tick();
  assert.equal(f.turns.length, 0);
  f.connection.close();
});

test('oversized spoken instructions are rejected rather than truncated into a different action', async () => {
  const f = fixture();
  await f.open();
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'x'.repeat(6000),
    start_ms: 0,
    end_ms: 800,
  });
  await tick();
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'y'.repeat(6000),
    start_ms: 100,
    end_ms: 900,
  });
  await tick();
  assert.equal(f.turns.length, 0);
  assert.match(f.states.at(-1).error, /too long/);
  f.connection.close();
});

function navigationFixture(options = {}) {
  let location = { hash: '#chat/' + eventId, version: 0, destination: 'chat' };
  const decisions = [],
    applied = [],
    recorded = [];
  const navigation = {
    ...(options.prepare ? { prepare: options.prepare } : {}),
    location: () => location,
    decide: async (text, currentDestination, signal) => {
      decisions.push({ text, currentDestination, signal });
      return options.decide
        ? options.decide(text, signal)
        : {
            destination: text.startsWith('Open') ? 'plan.run-of-show' : 'none',
          };
    },
    apply: (destination) => {
      if (options.apply) return options.apply(destination);
      const href = studioNavigationHref(destination, {
        eventId: options.eventId ?? eventId,
      });
      location = { hash: href, version: location.version + 1, destination };
      applied.push(destination);
      return 'Opened ' + destination + '.';
    },
  };
  const f = fixture({
    eventId: options.eventId,
    runtime: options.runtime,
    agent: {
      ...options.agent,
      navigation,
      recordMessages: async (messages) => {
        recorded.push(...structuredClone(messages));
        await options.recordMessages?.(messages);
      },
    },
  });
  return {
    ...f,
    decisions,
    applied,
    recorded,
    move(hash) {
      location = {
        hash,
        version: location.version + 1,
        destination: studioNavigationFromHash(hash),
      };
    },
  };
}

test('navigation registry constructs exact scoped routes and strict decisions reject URLs, unknown enums and authority', () => {
  for (const id of [eventId, 'draft'])
    for (const destination of STUDIO_NAVIGATION_DESTINATIONS)
      assert.equal(
        studioNavigationFromHash(
          studioNavigationHref(destination, {
            eventId: id,
            organizationId: 'org',
          }),
        ),
        canonicalStudioDestination(destination),
      );
  assert.equal(
    studioNavigationHref('plan.run-of-show', { eventId }),
    '#event/' + eventId + '/plan?view=run-of-show',
  );
  for (const hash of [
    '#unsupported',
    '#__proto__',
    '#constructor',
    '#toString',
  ])
    assert.equal(studioNavigationFromHash(hash), null);
  assert.deepEqual(
    studioVoiceNavigationDecisionSchema.parse({ destination: 'none' }),
    { destination: 'none' },
  );
  for (const value of [
    { destination: '/settings' },
    { destination: 'settings.automation' },
    { destination: 'canvas', eventId },
    { url: 'https://example.test' },
  ])
    assert.equal(
      studioVoiceNavigationDecisionSchema.safeParse(value).success,
      false,
    );
  assert.equal(
    studioVoiceNavigationInputSchema.safeParse({
      text: 'Open Plan',
      currentDestination: 'chat',
      eventId,
    }).success,
    false,
  );
  assert.equal(
    studioVoiceNavigationInputSchema.safeParse({
      text: 'x'.repeat(2001),
      currentDestination: null,
    }).success,
    false,
  );
});

test('navigation decision uses bounded Luna low Fast structured output without native tools or event context', async () => {
  const request = async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'gpt-6-luna');
    assert.equal(body.service_tier, 'fast');
    assert.deepEqual(body.reasoning, { effort: 'low' });
    assert.equal(body.max_output_tokens, 100);
    assert.equal(body.store, false);
    assert.equal(body.tools, undefined);
    assert.deepEqual(JSON.parse(body.input[0].content[0].text), {
      text: 'Take me to the outline of the event',
      currentDestination: 'chat',
    });
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [
            { type: 'output_text', text: '{"destination":"plan.run-of-show"}' },
          ],
        },
      ],
    });
  };
  assert.deepEqual(
    await decideStudioVoiceNavigation({
      input: {
        text: 'Take me to the outline of the event',
        currentDestination: 'chat',
      },
      apiKey: 'fixture',
      request,
    }),
    { destination: 'plan.run-of-show' },
  );
  await assert.rejects(
    decideStudioVoiceNavigation({
      input: { text: 'Open Plan', currentDestination: null },
      apiKey: 'fixture',
      request: async () =>
        Response.json({
          status: 'completed',
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: '{"destination":"settings.automation"}',
                },
              ],
            },
          ],
        }),
    }),
    /validation/,
  );
});

test('navigation runs during native work and blocked journal, preserves image ownership and does not consume a native task slot', async () => {
  const task = deferred(),
    journal = deferred();
  const busy = false;
  const native = [];
  const f = navigationFixture({
    agent: {
      isBusy: () => busy,
      send: async (text, options) => {
        native.push([text, options]);
        if (text === 'First task') return task.promise;
        return 'Done';
      },
    },
    recordMessages: (messages) =>
      messages.some((m) => m.text === 'Open outline')
        ? journal.promise
        : undefined,
  });
  await f.open();
  await f.speak('First task');
  const images = [
    { url: '/api/assets/' + crypto.randomUUID(), name: 'Reference.png' },
  ];
  await f.connection.sendImages(images);
  await f.speak('Open outline', 3000);
  assert.deepEqual(f.applied, ['plan.run-of-show']);
  assert.equal(native.length, 1);
  assert.equal(f.states.at(-1).active, true);
  await f.speak('Second task', 6000);
  journal.resolve();
  task.resolve('Done');
  await sleep(300);
  await tick();
  assert.deepEqual(
    native.map(([text]) => text),
    ['First task', 'Second task'],
  );
  assert.deepEqual(native[1][1].attachments, images);
  assert.deepEqual(
    f.recorded.find((m) => m.text === 'Open outline').attachments,
    undefined,
  );
  f.connection.close();
});

test('navigation classifications resolving out of order retain native FIFO and attach images before immutable journaling', async () => {
  const first = deferred(),
    second = deferred();
  const native = [];
  const f = navigationFixture({
    decide: (text) => (text === 'First task' ? first.promise : second.promise),
    agent: {
      send: async (text, options) => {
        native.push([text, options]);
        return 'Done';
      },
    },
  });
  await f.open();
  const images = [
    { url: '/api/assets/' + crypto.randomUUID(), name: 'Task.png' },
  ];
  await f.connection.sendImages(images);
  await f.speak('First task');
  await f.speak('Second task', 3000);
  second.resolve({ destination: 'none' });
  await tick();
  f.advance(2000);
  await sleep(300);
  assert.equal(native.length, 0);
  assert.equal(
    f.recorded.some((m) => m.text === 'Second task'),
    false,
  );
  first.resolve({ destination: 'none' });
  await tick();
  await sleep(300);
  assert.deepEqual(
    native.map(([text]) => text),
    ['First task', 'Second task'],
  );
  assert.deepEqual(native[0][1].attachments, images);
  assert.deepEqual(native[1][1].attachments, []);
  assert.deepEqual(
    f.recorded.find((m) => m.text === 'First task').attachments,
    images,
  );
  assert.equal(
    f.recorded.find((m) => m.text === 'Second task').attachments,
    undefined,
  );
  f.connection.close();
});

test('navigation newest request wins and manual away/back, close and session changes discard late decisions', async () => {
  for (const action of ['newer', 'manual', 'close', 'session']) {
    const first = deferred(),
      second = deferred();
    let session = 1;
    const f = navigationFixture({
      runtime: { getSession: () => session },
      decide: (text) =>
        text === 'Open outline' ? first.promise : second.promise,
    });
    await f.open();
    await f.speak('Open outline');
    if (action === 'newer') {
      await f.speak('Open guests', 3000);
      second.resolve({ destination: 'guests.list' });
      await tick();
    }
    if (action === 'manual') {
      f.move('#settings/account');
      f.move('#chat/' + eventId);
    }
    if (action === 'close') f.connection.close();
    if (action === 'session') session++;
    first.resolve({ destination: 'plan.run-of-show' });
    await tick();
    assert.deepEqual(f.applied, action === 'newer' ? ['guests.list'] : []);
    assert.equal(f.turns.length, 0);
    if (action === 'close') assert.equal(f.decisions[0].signal.aborted, true);
    f.connection.close();
  }
});

test('navigation uses the whole settled utterance, duplicate delegations do not rerun, and invalid decisions preserve ordinary work', async () => {
  const f = navigationFixture({
    decide: async () => ({ destination: 'unsupported' }),
  });
  await f.open();
  f.transcript('Open the outline', 0);
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: ' and add a welcome',
    start_ms: 850,
    end_ms: 1700,
  });
  f.delegate(800);
  f.delegate(800);
  f.advance(2000);
  await sleep(350);
  await tick();
  assert.deepEqual(
    f.decisions.map((d) => d.text),
    ['Open the outline and add a welcome'],
  );
  assert.deepEqual(
    f.turns.map(([text]) => text),
    ['Open the outline and add a welcome'],
  );
  assert.deepEqual(f.applied, []);
  f.connection.close();
});

test('navigation in a blank draft never journals a creating user turn while ordinary speech still journals', async () => {
  const f = navigationFixture({ eventId: 'draft' });
  await f.open();
  await f.speak('Open outline');
  f.advance(2000);
  await sleep(300);
  assert.deepEqual(f.applied, ['plan.run-of-show']);
  assert.equal(
    f.recorded.some((m) => m.role === 'user'),
    false,
  );
  f.transcript('Hello, how are you?', 3000);
  f.advance(2000);
  await sleep(300);
  assert.equal(
    f.recorded.some((m) => m.text === 'Hello, how are you?'),
    true,
  );
  f.connection.close();
});

test('navigation remains available when all three native slots are occupied and application failure falls back', async () => {
  const busy = true;
  const f = navigationFixture({ agent: { isBusy: () => busy } });
  await f.open();
  for (let index = 0; index < 3; index++)
    await f.speak('Native ' + index, index * 3000);
  assert.equal(f.states.at(-1).pendingTasks, 3);
  await f.speak('Open outline', 9000);
  assert.deepEqual(f.applied, ['plan.run-of-show']);
  assert.equal(f.states.at(-1).pendingTasks, 3);
  f.connection.close();
  const failure = navigationFixture({ apply: () => null });
  await failure.open();
  await failure.speak('Open outline');
  assert.deepEqual(
    failure.turns.map(([text]) => text),
    ['Open outline'],
  );
  assert.equal(
    failure.sent.some((e) => e.content?.startsWith('Opened')),
    false,
  );
  failure.connection.close();
});

test('navigation accepts confident Jev choices including none without GPT and falls back only on uncertainty, unavailable or disabled Jev', async () => {
  const input = {
    text: 'Take me to the outline of the event',
    currentDestination: 'chat',
  };
  for (const outcome of [
    'plan.run-of-show',
    'none',
    'uncertain',
    'unavailable',
    'off',
    'shadow',
    'invalid',
  ]) {
    const calls = [];
    const result = await decideStudioVoiceNavigation({
      input,
      apiKey: 'fixture',
      env: {
        TYPESAFE_API_KEY: 'fixture-jev',
        ...(outcome === 'off' || outcome === 'shadow'
          ? { TYPESAFE_MODE: outcome }
          : {}),
      },
      request: async (url, init) => {
        calls.push(url);
        const body = JSON.parse(init.body);
        if (url === 'https://api.typesafe.ai/v1/systemone') {
          assert.deepEqual(body.state, input);
          assert.deepEqual(Object.keys(body.questions), ['destination']);
          assert.equal(body.questions.destination.type, 'choice');
          if (outcome === 'unavailable') throw Error('Unavailable');
          const selected =
            outcome === 'none'
              ? 'none'
              : outcome === 'invalid'
                ? 'settings.automation'
                : 'plan.run-of-show';
          const keys = Object.keys(body.questions.destination.criteria);
          const confidence = outcome === 'uncertain' ? 0.69 : 0.99;
          return Response.json({
            model: 'jev-1.13.0',
            answers: {
              destination: {
                type: 'choice',
                choice: selected,
                confidence,
                probabilities: Object.fromEntries(
                  keys.map((key) => [key, key === selected ? 1 : 0]),
                ),
              },
            },
          });
        }
        return Response.json({
          status: 'completed',
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: '{"destination":"plan.run-of-show"}',
                },
              ],
            },
          ],
        });
      },
    });
    const accepted = outcome === 'plan.run-of-show' || outcome === 'none';
    assert.deepEqual(result, {
      destination: outcome === 'none' ? 'none' : 'plan.run-of-show',
    });
    assert.equal(
      calls.includes('https://api.openai.com/v1/responses'),
      !accepted,
    );
    assert.equal(
      calls.includes('https://api.typesafe.ai/v1/systemone'),
      !['off', 'shadow'].includes(outcome),
    );
  }
});

test('navigation propagates caller cancellation through Jev and does not dispatch GPT after cancellation', async () => {
  const controller = new AbortController();
  const calls = [];
  await assert.rejects(
    decideStudioVoiceNavigation({
      input: { text: 'Open Plan', currentDestination: 'chat' },
      apiKey: 'fixture',
      env: { TYPESAFE_API_KEY: 'fixture' },
      signal: controller.signal,
      request: async (url, init) => {
        calls.push(url);
        controller.abort();
        assert.equal(init.signal.aborted, true);
        throw new DOMException('Aborted', 'AbortError');
      },
    }),
    /abort/i,
  );
  assert.deepEqual(calls, ['https://api.typesafe.ai/v1/systemone']);
});

test('navigation close preserves saved-event pending speech once, aborts classification and keeps draft navigation uncreated', async () => {
  for (const id of [eventId, 'draft']) {
    const decision = deferred();
    const f = navigationFixture({
      eventId: id,
      decide: () => decision.promise,
    });
    await f.open();
    await f.speak('Open outline');
    assert.equal(
      f.recorded.some((m) => m.text === 'Open outline'),
      false,
    );
    f.connection.close();
    await tick();
    assert.equal(
      f.recorded.filter((m) => m.text === 'Open outline').length,
      id === 'draft' ? 0 : 1,
    );
    decision.resolve({ destination: 'plan.run-of-show' });
    await tick();
    assert.deepEqual(f.applied, []);
    assert.deepEqual(f.turns, []);
    assert.equal(f.decisions[0].signal.aborted, true);
  }
});

test('navigation draft journal waits for its read-only decision and reuses it for a delayed explicit delegation', async () => {
  const decision = deferred();
  const f = navigationFixture({
    eventId: 'draft',
    decide: () => decision.promise,
  });
  await f.open();
  f.transcript('Open outline');
  f.advance(2000);
  await sleep(350);
  await tick();
  assert.equal(f.decisions.length, 1);
  assert.deepEqual(f.applied, []);
  assert.deepEqual(f.recorded, []);
  decision.resolve({ destination: 'plan.run-of-show' });
  await tick();
  assert.deepEqual(f.applied, []);
  assert.deepEqual(f.recorded, []);
  f.delegate(800);
  await sleep(350);
  await tick();
  assert.equal(f.decisions.length, 1);
  assert.deepEqual(f.applied, ['plan.run-of-show']);
  assert.deepEqual(f.recorded, []);
  assert.deepEqual(f.turns, []);
  f.connection.close();
});

test('navigation draft journal preserves ordinary Q&A and exposes failed decision saving instead of creating a navigation event', async () => {
  for (const failure of [false, true]) {
    const f = navigationFixture({
      eventId: 'draft',
      decide: async () => {
        if (failure) throw Error('Unavailable');
        return { destination: 'none' };
      },
    });
    await f.open();
    f.transcript(failure ? 'Open outline' : 'How do I organize an event?');
    f.advance(2000);
    await sleep(350);
    await tick();
    assert.deepEqual(f.applied, []);
    assert.deepEqual(f.turns, []);
    assert.equal(f.recorded.length, failure ? 0 : 1);
    if (failure) {
      assert.match(
        f.states.at(-1).error,
        /draft conversation could not be saved/,
      );
      assert.equal(f.states.at(-1).transcript.user, 'Open outline');
    } else assert.equal(f.recorded[0].text, 'How do I organize an event?');
    f.connection.close();
  }
});

// Regression fragments for tests/studio-voice.test.mjs.
// These reuse that file's test/assert/fixture/deferred/sleep/tick helpers.
// No real microphone, provider, API server, or persistent database is used.

test('voice task rechecks current dispatcher after a blocked journal and retries once native work clears', async (t) => {
  const journal = deferred();
  const calls = [];
  let busy = false;
  const send = async (text, options) => {
    calls.push({ text, busy, options });
    return busy ? null : 'Saved the agenda.';
  };
  const f = fixture({
    agent: {
      send,
      isBusy: () => false,
      recordMessages: () => journal.promise,
    },
  });
  t.after(() => f.connection.close());
  await f.open();
  await f.speak('Create the agenda');
  // Simulate a committed React render while native journaling is in flight.
  // The earlier adapter's isBusy closure still holds its false snapshot.
  busy = true;
  f.connection.updateAgent({ ...f.agent, isBusy: () => true });
  journal.resolve();
  await tick();
  await sleep(20);
  assert.equal(
    calls.length,
    0,
    'Do not dispatch through the earlier idle snapshot',
  );
  assert.equal(
    f.states.at(-1).pendingTasks,
    1,
    'The organizer request stays queued',
  );
  busy = false;
  f.connection.updateAgent({ ...f.agent, isBusy: () => false });
  await tick();
  await sleep(300);
  await tick();
  assert.deepEqual(
    calls.map((call) => [call.text, call.busy]),
    [['Create the agenda', false]],
  );
  assert.equal(f.states.at(-1).pendingTasks, 0);
});

for (const navigationEnabled of [false, true]) {
  test(`suppressed assistant speech stays out of subsequent native context with navigation ${navigationEnabled ? 'enabled' : 'disabled'}`, async (t) => {
    const saved = [];
    const navigation = navigationEnabled
      ? {
          location: () => ({
            hash: '#chat/' + eventId,
            version: 0,
            destination: 'chat',
          }),
          decide: async () => ({ destination: 'none' }),
          apply: () => null,
        }
      : undefined;
    const f = fixture({
      agent: {
        recordMessages: async (messages) =>
          saved.push(...structuredClone(messages)),
        ...(navigation ? { navigation } : {}),
      },
    });
    t.after(() => f.connection.close());
    await f.open();
    f.emit({
      type: 'session.output_transcript.delta',
      event_id: crypto.randomUUID(),
      delta: 'Here is the long answer.',
      start_ms: 0,
      end_ms: 800,
    });
    f.advance(100);
    f.transcript('Stop, I meant Friday', 2000);
    f.advance(200);
    f.emit({
      type: 'session.output_transcript.delta',
      event_id: crypto.randomUUID(),
      delta: 'UNHEARD Go ahead',
      start_ms: 4000,
      end_ms: 4800,
    });
    await f.speak('Create the agenda', 6000);
    assert.equal(f.turns.length, 1);
    assert.ok(saved.every((message) => !message.text.includes('UNHEARD')));
    assert.ok(
      f.turns[0][1].conversation.every(
        (message) => !message.text.includes('UNHEARD'),
      ),
    );
    assert.ok(
      f.turns[0][1].conversation.some(
        (message) => message.text === 'Here is the long answer.',
      ),
    );
    assert.ok(
      f.turns[0][1].conversation.some(
        (message) => message.text === 'Create the agenda',
      ),
    );
  });
}

test('interruption retains an audible prefix without journaling its suppressed continuation', async (t) => {
  const saved = [];
  const f = fixture({
    agent: {
      recordMessages: async (messages) =>
        saved.push(...structuredClone(messages)),
    },
  });
  t.after(() => f.connection.close());
  await f.open();
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: 'Audible prefix.',
    start_ms: 0,
    end_ms: 800,
  });
  f.advance(100);
  f.transcript('Stop talking', 2000);
  f.advance(200);
  // The provider continues the same assistant block after playback was paused.
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: ' UNHEARD suffix.',
    start_ms: 800,
    end_ms: 1600,
  });
  f.advance(2000);
  await sleep(350);
  await tick();
  assert.deepEqual(
    saved
      .filter((message) => message.role === 'assistant')
      .map((message) => message.text),
    ['Audible prefix.'],
  );
  assert.ok(saved.every((message) => !message.text.includes('UNHEARD')));
});

test('audio levels update the orb without notifying Studio or rebuilding context', async (t) => {
  let frame,
    amplitude = 128,
    contextReads = 0;
  const levels = [];
  const f = fixture({
    agent: {
      getContext: () => {
        contextReads++;
        return 'Current event';
      },
    },
    runtime: {
      audioContext: () => ({
        createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
        createAnalyser: () => ({
          fftSize: 256,
          getByteTimeDomainData: (data) => data.fill(amplitude),
        }),
        close: async () => {},
      }),
      frame: (callback) => {
        frame = callback;
        return 1;
      },
      cancelFrame() {},
      onLevel: (value) => levels.push(value),
    },
  });
  t.after(() => f.connection.close());
  await f.open();
  const notifications = f.states.length,
    reads = contextReads,
    samples = levels.length;
  for (let i = 0; i < 600; i++) {
    amplitude = 128 + (i % 20);
    f.advance(1000 / 60);
    frame();
  }
  assert.equal(levels.length - samples, 200);
  assert.ok(
    new Set(levels).size > 1,
    'The orb still receives changing amplitude',
  );
  assert.equal(f.states.length - notifications, 0);
  assert.equal(contextReads - reads, 0);
  for (let i = 0; i < 20; i++) f.connection.updateAgent({ ...f.agent });
  assert.equal(
    contextReads,
    reads,
    'Unrelated committed renders do not serialize context',
  );
  f.connection.updateContext();
  assert.equal(
    contextReads,
    reads + 1,
    'An explicit context change is read immediately',
  );
});

test('local barge-in holds playback throughout speech before transcription and ignores suppressed event replays', async (t) => {
  let frame,
    amplitude = 128,
    plays = 0;
  const f = fixture({
    runtime: {
      audioContext: () => ({
        createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
        createAnalyser: () => ({
          fftSize: 256,
          getByteTimeDomainData: (data) => data.fill(amplitude),
        }),
        close: async () => {},
      }),
      frame: (callback) => {
        frame = callback;
        return 1;
      },
      cancelFrame() {},
    },
  });
  t.after(() => f.connection.close());
  f.audio.play = async () => {
    plays++;
  };
  await f.open();
  const output = (id, text, start) => ({
    type: 'session.output_transcript.delta',
    event_id: id,
    delta: text,
    start_ms: start,
    end_ms: start + 300,
  });
  f.emit(output('heard', 'Original answer', 0));
  amplitude = 170;
  for (let i = 0; i < 6; i++) frame();
  assert.equal(f.audio.paused, 1);
  f.advance(1000);
  for (let i = 0; i < 6; i++) frame();
  const swallowed = output('swallowed', 'Go ahead', 2000);
  f.emit(swallowed);
  assert.equal(
    plays,
    1,
    'Mic activity holds playback even without an input transcript',
  );
  assert.equal(f.states.at(-1).transcript.assistant, 'Original answer');
  amplitude = 128;
  f.advance(850);
  for (let i = 0; i < 3; i++) frame();
  f.emit(swallowed);
  assert.equal(plays, 1, 'A replay cannot resurrect suppressed speech');
  f.emit(output('new-answer', 'The answer to your new question', 4000));
  assert.equal(plays, 2);
  assert.equal(
    f.states.at(-1).transcript.assistant,
    'The answer to your new question',
  );
});

test('large multilingual native replies stay within the Live append budget without losing task completion', async (t) => {
  const f = fixture({ agent: { send: async () => '🎉'.repeat(10000) } });
  t.after(() => f.connection.close());
  await f.open();
  await f.speak('Summarize the research');
  const commentary = f.sent
    .filter((event) => event.type === 'session.commentary.append')
    .map((event) => event.content);
  assert.ok(commentary.every((text) => Buffer.byteLength(text) <= 450));
  assert.match(commentary.join(''), /Additional detail is available in Chat/);
  assert.equal(f.states.at(-1).pendingTasks, 0);
  assert.equal(f.states.at(-1).error, null);
});

test('navigation preserves the first spoken origin through draft preflight, late delegation and manual movement', async () => {
  for (const id of [eventId, 'draft']) {
    const decision = deferred();
    const f = navigationFixture({
      eventId: id,
      decide: () => decision.promise,
    });
    await f.open();
    f.transcript('Open outline');
    if (id === 'draft') {
      f.advance(2000);
      await sleep(350);
      assert.equal(f.decisions.length, 1);
    }
    f.move('#settings/account');
    f.move('#chat/' + eventId);
    f.delegate(800);
    f.advance(2000);
    await sleep(350);
    decision.resolve({ destination: 'plan.run-of-show' });
    await tick();
    assert.deepEqual(f.applied, []);
    assert.equal(f.decisions.length, 1);
    assert.deepEqual(f.turns, []);
    f.connection.close();
  }
});

test('navigation spoken offsets prevent an older late-settling request from overtaking a newer utterance', async () => {
  const f = navigationFixture({
    decide: async (text) => ({
      destination: text.startsWith('Open') ? 'plan.run-of-show' : 'none',
    }),
  });
  await f.open();
  f.transcript('Open outline', 0);
  f.delegate(800);
  f.transcript('Newer native request', 3000);
  f.delegate(3800);
  f.advance(1500);
  f.emit({
    type: 'session.input_transcript.delta',
    event_id: crypto.randomUUID(),
    delta: ' please',
    start_ms: 810,
    end_ms: 900,
  });
  await sleep(350);
  await tick();
  assert.deepEqual(
    f.decisions.map((d) => d.text),
    ['Newer native request'],
  );
  f.advance(2000);
  await sleep(350);
  await tick();
  assert.deepEqual(
    f.decisions.map((d) => d.text),
    ['Newer native request', 'Open outline please'],
  );
  assert.deepEqual(f.applied, []);
  assert.deepEqual(
    f.turns.map(([text]) => text),
    ['Newer native request'],
  );
  f.connection.close();
});

test('ducked playback keeps listening to quieter speech despite louder incoming remote PCM', async (t) => {
  let frame,
    input = 170,
    output = 160,
    analysers = 0,
    plays = 0;
  const f = fixture({
    runtime: {
      audioContext: () => ({
        createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
        createAnalyser: () => {
          const microphone = analysers++ === 0;
          return {
            fftSize: 256,
            getByteTimeDomainData: (data) =>
              data.fill(microphone ? input : output),
          };
        },
        close: async () => {},
      }),
      frame: (callback) => {
        frame = callback;
        return 1;
      },
      cancelFrame() {},
    },
  });
  t.after(() => f.connection.close());
  f.audio.play = async () => {
    plays++;
  };
  await f.open();
  f.pc.ontrack({ streams: [f.stream] });
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: 'audible',
    delta: 'Original answer',
    start_ms: 0,
    end_ms: 500,
  });
  for (let i = 0; i < 6; i++) frame();
  assert.equal(f.audio.paused, 1);
  const previousPlays = plays;
  input = 132;
  output = 180;
  f.advance(1200);
  for (let i = 0; i < 3; i++) frame();
  f.emit({
    type: 'session.output_transcript.delta',
    event_id: 'suppressed',
    delta: 'UNHEARD continuation',
    start_ms: 500,
    end_ms: 1000,
  });
  assert.equal(
    plays,
    previousPlays,
    'Incoming PCM is not audible echo while playback is paused',
  );
  assert.equal(f.states.at(-1).transcript.assistant, 'Original answer');
});

test('navigation receives the newest delegation before settlement and prevents an older decision changing its origin', async () => {
  const first = deferred();
  const f = navigationFixture({
    decide: async (text) =>
      text === 'Open outline' ? first.promise : { destination: 'guests.list' },
  });
  await f.open();
  await f.speak('Open outline');
  f.transcript('Open guests', 3000);
  f.delegate(3800);
  first.resolve({ destination: 'plan.run-of-show' });
  await tick();
  assert.deepEqual(f.applied, []);
  f.advance(2000);
  await sleep(350);
  await tick();
  assert.deepEqual(f.applied, ['guests.list']);
  assert.deepEqual(
    f.decisions.map((d) => d.text),
    ['Open outline', 'Open guests'],
  );
  assert.deepEqual(f.turns, []);
  f.connection.close();
});

test('navigation keeps the original view until preparation finishes and rechecks all stale guards afterward', async () => {
  for (const action of [
    'finish',
    'manual',
    'newer',
    'close',
    'session',
    'event',
  ]) {
    const preparation = deferred();
    let session = 1,
      signal;
    const f = navigationFixture({
      eventId: action === 'event' ? 'draft' : eventId,
      runtime: { getSession: () => session },
      decide: async (text) => ({
        destination:
          text === 'Open guests' ? 'guests.list' : 'plan.run-of-show',
      }),
      prepare: (destination, nextSignal) => {
        if (destination === 'guests.list') return Promise.resolve();
        signal = nextSignal;
        return preparation.promise;
      },
    });
    await f.open();
    await f.speak('Open outline');
    assert.deepEqual(f.applied, []);
    if (action === 'manual') {
      f.move('#settings/account');
      f.move('#chat/' + eventId);
    }
    if (action === 'newer') await f.speak('Open guests', 3000);
    if (action === 'close') f.connection.close();
    if (action === 'session') session++;
    if (action === 'event')
      f.connection.adoptSavedEvent('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    preparation.resolve();
    await tick();
    assert.deepEqual(
      f.applied,
      action === 'finish'
        ? ['plan.run-of-show']
        : action === 'newer'
          ? ['guests.list']
          : [],
    );
    assert.deepEqual(f.turns, []);
    assert.equal(signal.aborted, true);
    f.connection.close();
  }
});

test('navigation preparation is bounded and failures retain native loading rather than preventing route commitment', async () => {
  for (const failure of ['error', 'timeout']) {
    let signal;
    const f = navigationFixture({
      prepare: async (_destination, nextSignal) => {
        signal = nextSignal;
        if (failure === 'error') throw Error('Read failed');
        return new Promise(() => {});
      },
    });
    await f.open();
    await f.speak('Open outline');
    if (failure === 'timeout') {
      assert.deepEqual(f.applied, []);
      await sleep(1600);
    }
    await tick();
    assert.deepEqual(f.applied, ['plan.run-of-show']);
    assert.equal(signal.aborted, failure === 'error');
    f.connection.close();
  }
});

test('navigation failure after overlapping preparation retains its native fallback and FIFO order', async () => {
  const earlier = deferred();
  const preparation = deferred();
  const f = navigationFixture({
    decide: (text) =>
      text === 'Normal native task'
        ? earlier.promise
        : Promise.resolve({ destination: 'plan.run-of-show' }),
    prepare: () => preparation.promise,
    apply: () => null,
  });
  await f.open();
  await f.speak('Normal native task');
  await f.speak('Open outline', 3000);
  assert.deepEqual(f.turns, []);
  earlier.resolve({ destination: 'none' });
  await tick();
  assert.deepEqual(
    f.turns.map(([text]) => text),
    ['Normal native task'],
  );
  preparation.resolve();
  await tick();
  await sleep(300);
  assert.deepEqual(
    f.turns.map(([text]) => text),
    ['Normal native task', 'Open outline'],
  );
  f.connection.close();
});

test('continuous assistant transcript cannot starve a settled navigation request', async () => {
  const f = navigationFixture();
  await f.open();
  f.transcript('Open outline');
  f.delegate(800);
  for (let index = 0; index < 18; index++) {
    f.advance(100);
    f.emit({
      type: 'session.output_transcript.delta',
      event_id: crypto.randomUUID(),
      delta: 'Speaking. ',
      start_ms: 1000 + index * 100,
      end_ms: 1090 + index * 100,
    });
    await sleep(100);
  }
  assert.deepEqual(f.applied, ['plan.run-of-show']);
  assert.equal(f.decisions.length, 1);
  f.connection.close();
});

test('continuing user transcript still waits for the complete quiet utterance before navigation', async () => {
  const f = navigationFixture();
  await f.open();
  f.transcript('Open outline');
  f.delegate(800);
  for (let index = 0; index < 8; index++) {
    f.advance(100);
    f.emit({
      type: 'session.input_transcript.delta',
      event_id: crypto.randomUUID(),
      delta: ' please',
      start_ms: 810 + index * 100,
      end_ms: 900 + index * 100,
    });
    await sleep(100);
  }
  assert.deepEqual(f.decisions, []);
  f.advance(2000);
  await sleep(350);
  assert.deepEqual(f.applied, ['plan.run-of-show']);
  assert.equal(f.decisions[0].text, 'Open outline' + ' please'.repeat(8));
  f.connection.close();
});

test('navigation preparation timeout hands an existing GET to the receiving view without aborting or restarting it', async () => {
  const previous = globalThis.fetch;
  const cache = new ReadCache(),
    response = deferred(),
    calls = [];
  const key = '/api/events/' + eventId + '/plan';
  globalThis.fetch = async (url, options) => {
    calls.push({ url, signal: options.signal });
    if (url === key) return response.promise;
    return Response.json({ document: { layers: [] }, deliveries: [] });
  };
  const f = navigationFixture({
    prepare: (_destination, signal) =>
      prefetchStudioReads(
        cache,
        '#plan/' + eventId + '?view=run-of-show',
        signal,
      ),
  });
  try {
    await f.open();
    await f.speak('Open outline');
    await sleep(1600);
    assert.deepEqual(f.applied, ['plan.run-of-show']);
    const plans = calls.filter((call) => call.url === key);
    assert.equal(plans.length, 1);
    assert.equal(plans[0].signal.aborted, false);
    let restarted = 0;
    const receiving = cache.read(key, async () => {
      restarted++;
      throw Error('Unexpected restarted GET');
    });
    response.resolve(
      Response.json({ eventId, plan: { notes: 'Existing request' } }),
    );
    assert.equal((await receiving).plan.notes, 'Existing request');
    await tick();
    assert.equal(restarted, 0);
    assert.equal(calls.filter((call) => call.url === key).length, 1);
  } finally {
    globalThis.fetch = previous;
    f.connection.close();
  }
});

// ---------------------------------------------------------------------------
// Chaos coverage: hesitant speech, interruptions, stop/cancel, provider quirks
// observed live from xAI (re-transcribed VAD items, silently abandoned
// responses, end_call), and stale history across sessions.
function grokChaosFixture({ agent = {}, managed = false } = {}) {
  const sent = [], saved = [];
  const ws = { readyState: 1, closed: 0, send: raw => sent.push(JSON.parse(raw)), close() { this.closed++; } };
  const f = fixture({
    agent: { recordMessages: async messages => saved.push(...structuredClone(messages)), ...agent },
    runtime: {
      getProvider: () => 'grok', socket: () => ws,
      request: async () => Response.json(managed
        ? { provider: 'grok', managed: true, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?agent_id=fixture', integrationInstructions: 'Policy.' }
        : { provider: 'grok', managed: false, token: 'fixture', expires_at: 1900000000, url: 'wss://api.x.ai/v1/realtime?model=grok-voice-latest' }),
    },
  });
  const emit = event => ws.onmessage?.({ data: JSON.stringify(event) });
  return {
    ...f, ws, sent, saved, emit,
    async open() { await f.connection.start(); ws.onopen(); emit({ type: 'session.updated', session: { tools: [], instructions: 'Console.' } }); await tick(); },
    said(text) { emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: text }); },
    call(callId, responseId, name = 'queue_native_task') { emit({ type: 'response.function_call_arguments.done', name, call_id: callId, arguments: '{"request":"model text is ignored"}', ...(responseId ? { response_id: responseId } : {}) }); },
    reply(id, text) {
      emit({ type: 'response.created', response: { id } });
      if (text) emit({ type: 'response.output_audio_transcript.delta', response_id: id, delta: text });
      emit({ type: 'response.done', response: { id } });
    },
    async settle(ms = 2000) { f.advance(ms); await sleep(350); await tick(); },
    outputs() { return sent.filter(event => event.item?.type === 'function_call_output').map(event => ({ id: event.item.call_id, ...JSON.parse(event.item.output) })); },
    spoken() { return sent.filter(event => event.type === 'response.create' && event.response?.instructions?.startsWith(GROK_RESULT_INSTRUCTIONS)).map(event => event.response.instructions.slice(GROK_RESULT_INSTRUCTIONS.length)); },
    users() { return saved.filter(message => message.role === 'user').map(message => message.text); },
  };
}

test('chaos: a hesitant sentence that xAI splits and re-transcribes is saved and dispatched once, in full', async (t) => {
  const f = grokChaosFixture();
  t.after(() => f.connection.close());
  await f.open();
  // Recorded live: VAD commits "…to-do lists, uh." then re-transcribes the
  // whole utterance in the next item.
  f.emit({ type: 'input_audio_buffer.speech_started' });
  f.emit({ type: 'input_audio_buffer.speech_stopped' });
  f.emit({ type: 'response.created', response: { id: 'r-partial' } });
  f.said('Just set up everything. Like, set up the, the to-do lists, uh.');
  f.emit({ type: 'input_audio_buffer.speech_started' });
  f.call('partial-call', 'r-partial');
  await f.settle(3000);
  await f.settle(4000);
  assert.equal(f.turns.length, 0, 'no task starts while the organizer is still mid-sentence');
  assert.deepEqual(f.users(), [], 'the partial turn is not saved yet');
  const full = 'Just set up everything, like set up the, the to-do lists, uh, set up the RSVP, uh, make sure the QR code is there, and generate the poster, and generate the caption for the poster as well.';
  f.emit({ type: 'input_audio_buffer.speech_stopped' });
  f.emit({ type: 'response.created', response: { id: 'r-full' } });
  f.said(full);
  f.call('full-call', 'r-full');
  f.emit({ type: 'response.done', response: { id: 'r-full' } });
  await f.settle(2000);
  await f.settle(2000);
  assert.deepEqual(f.turns.map(turn => turn[0]), [full], 'one native task with the complete request');
  assert.deepEqual(f.users(), [full], 'Chat shows the sentence once');
  assert.deepEqual(f.outputs().map(output => output.id).sort((a, b) => a.localeCompare(b)), ['full-call', 'partial-call']);
  assert.equal(f.spoken().length, 1, 'one spoken result for both provider calls');
});

test('chaos: a continued thought without re-transcription merges into one turn; a new turn after a reply stays separate', async (t) => {
  const f = grokChaosFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.said('Add a welcome toast.');
  f.emit({ type: 'input_audio_buffer.speech_started' });
  f.emit({ type: 'input_audio_buffer.speech_stopped' });
  f.said('And order a cake for forty people.');
  f.reply('r1', 'Got it.');
  f.said('What time does the venue open?');
  await f.settle(2500);
  await f.settle(2500);
  assert.deepEqual(f.users(), ['Add a welcome toast. And order a cake for forty people.', 'What time does the venue open?']);
});

test('chaos: a response xAI silently abandons when the organizer keeps talking never blocks a finished result', async (t) => {
  const native = deferred();
  const f = grokChaosFixture({ agent: { send: async (text, options) => { f.turns.push([text, options]); return native.promise; } } });
  t.after(() => f.connection.close());
  await f.open();
  f.said('Find the venue opening hours.');
  f.call('hours', 'r1');
  f.emit({ type: 'response.done', response: { id: 'r1' } });
  await f.settle();
  assert.equal(f.turns.length, 1);
  f.emit({ type: 'response.created', response: { id: 'r-abandoned' } });
  f.emit({ type: 'input_audio_buffer.speech_started' });
  f.emit({ type: 'input_audio_buffer.speech_stopped' });
  f.said('Hmm, take your time.');
  native.resolve('The venue opens at 9 AM.'); await tick();
  assert.equal(f.spoken().length, 0, 'waits for the reply to the new turn');
  f.reply('r-ack', 'Sure.');
  await f.settle(600);
  assert.deepEqual(f.spoken(), ['The venue opens at 9 AM.']);
});

test('chaos: a stuck response with no activity stops holding results after its stale window', async (t) => {
  const native = deferred();
  const f = grokChaosFixture({ agent: { send: async () => native.promise } });
  t.after(() => f.connection.close());
  await f.open();
  f.said('Add the run of show.');
  f.call('agenda', 'r1');
  f.emit({ type: 'response.done', response: { id: 'r1' } });
  await f.settle();
  f.emit({ type: 'response.created', response: { id: 'r-stuck' } });
  native.resolve('Added the run of show.'); await tick();
  await f.settle(1000);
  assert.equal(f.spoken().length, 0);
  await f.settle(9000);
  assert.deepEqual(f.spoken(), ['Added the run of show.']);
});

test('chaos: a quick navigation is confirmed while an earlier long task is still running', async (t) => {
  const long = deferred(), applied = [];
  const location = { hash: '#studio/chat/' + eventId, version: 0, destination: 'chat' };
  const f = grokChaosFixture({ agent: {
    send: async (text, options) => { f.turns.push([text, options]); return long.promise; },
    navigation: {
      location: () => location,
      decide: async text => ({ destination: /canvas/i.test(text) ? 'canvas' : 'none' }),
      apply: destination => { applied.push(destination); return 'Opened Canvas.'; },
    },
  } });
  t.after(() => f.connection.close());
  await f.open();
  f.said('Set up the whole event checklist.');
  f.call('long', 'r1');
  f.emit({ type: 'response.done', response: { id: 'r1' } });
  await f.settle(); await f.settle();
  assert.equal(f.turns.length, 1);
  f.said('Open Canvas.');
  f.emit({ type: 'response.created', response: { id: 'r2' } });
  f.call('nav', 'r2');
  f.emit({ type: 'response.done', response: { id: 'r2' } });
  await f.settle(); await f.settle();
  assert.deepEqual(applied, ['canvas']);
  assert.deepEqual(f.spoken(), ['Opened Canvas.'], 'the navigation result is not held behind the long task');
  f.reply('result-nav', 'Canvas is open.');
  long.resolve('Checklist ready.'); await tick();
  await f.settle(600);
  assert.deepEqual(f.spoken(), ['Opened Canvas.', 'Checklist ready.']);
});

test('chaos: "cancel that" stops the running task, drops queued work and is confirmed once', async (t) => {
  const first = deferred();
  const f = grokChaosFixture({ agent: { send: async (text, options) => { f.turns.push([text, options]); return first.promise; } } });
  t.after(() => f.connection.close());
  await f.open();
  f.said('Set up the checklist.');
  f.call('checklist', 'r1');
  f.emit({ type: 'response.done', response: { id: 'r1' } });
  await f.settle();
  f.reply('r1b', 'On it.');
  f.said('Also make a poster.');
  f.call('poster', 'r2');
  f.emit({ type: 'response.done', response: { id: 'r2' } });
  await f.settle(); await f.settle();
  assert.equal(f.turns.length, 1, 'the poster request waits behind the checklist');
  assert.equal(f.states.at(-1).pendingTasks, 2);
  f.reply('r2b', 'Queued.');
  f.said('Actually, cancel that. Stop everything.');
  f.call('stop', 'r3', 'stop_native_task');
  f.emit({ type: 'response.done', response: { id: 'r3' } });
  await f.settle(600);
  assert.equal(f.stopped(), 1, 'the same assistant Stop as the Chat control');
  const stop = f.outputs().find(output => output.id === 'stop');
  assert.equal(stop.status, 'result_received');
  assert.match(stop.summary, /Stopped the running Irsal task and cancelled the queued requests/);
  assert.equal(f.outputs().find(output => output.id === 'poster').status, 'failed');
  first.resolve('Checklist saved.'); await tick();
  await f.settle(600);
  assert.equal(f.turns.length, 1, 'the cancelled poster request never reaches the dispatcher');
  assert.equal(f.outputs().find(output => output.id === 'checklist').status, 'failed');
  assert.equal(f.spoken().length, 1, 'only the stop confirmation is spoken');
  assert.match(f.spoken()[0], /^Stopped the running Irsal task/);
  assert.equal(f.states.at(-1).pendingTasks, 0);
});

test('chaos: a stop call without a spoken stop request stops nothing', async (t) => {
  const running = deferred();
  const f = grokChaosFixture({ agent: { send: async (text, options) => { f.turns.push([text, options]); return running.promise; } } });
  t.after(() => f.connection.close());
  await f.open();
  f.said('Draft the welcome email.');
  f.call('draft', 'r1');
  f.emit({ type: 'response.done', response: { id: 'r1' } });
  await f.settle();
  f.said('How many guests are coming?');
  f.call('bogus-stop', 'r2', 'stop_native_task');
  await f.settle(3000); await f.settle(600);
  assert.equal(f.stopped(), 0);
  const output = f.outputs().find(item => item.id === 'bogus-stop');
  assert.equal(output.status, 'failed');
  assert.match(output.summary, /nothing was stopped/);
  running.resolve('Drafted.');
});

for (const request of [
  'Do not stop the task. Keep working.',
  "Don't cancel it.",
  'No, keep the task going.',
  'Stop talking for a moment.',
  'Please stop speaking and keep working.',
  'Should we cancel the event?',
  'How can I stop this task?',
  'What happens if I cancel the poster?',
  'Say "cancel that" in the reply.',
  '"Stop the task." is what the button says.',
  "'Cancel that' is an example, not my request.",
  'I do not want you to cancel the task.',
  'Stop talking, not working.',
  'Cancel the event.',
]) test(`chaos: a provider stop call cannot cancel native work for ${JSON.stringify(request)}`, async (t) => {
  const f = grokChaosFixture({ agent: { isBusy: () => true } });
  t.after(() => f.connection.close());
  await f.open();
  f.said(request);
  f.call('unapproved-stop', 'r1', 'stop_native_task');
  await f.settle(3000);
  assert.equal(f.stopped(), 0, 'only an explicit request to stop native work authorizes assistant Stop');
  const output = f.outputs().find(item => item.id === 'unapproved-stop');
  assert.equal(output?.status, 'failed');
  assert.match(output.summary, /nothing was stopped/);
});

for (const request of [
  'Stop.',
  'Cancel that.',
  'Stop the task.',
  'Actually, cancel that. Stop everything.',
  'Wait, cancel that.',
  'Never mind the poster.',
  'Scratch that.',
  'Forget it.',
  "Don't do that.",
  'Please cancel the queued task.',
  'Could you stop the current task?',
  'Stop working on the poster.',
]) test(`chaos: an explicit spoken native stop remains authorized for ${JSON.stringify(request)}`, async (t) => {
  const f = grokChaosFixture({ agent: { isBusy: () => true } });
  t.after(() => f.connection.close());
  await f.open();
  f.said(request);
  f.call('approved-stop', 'r1', 'stop_native_task');
  assert.equal(f.stopped(), 1);
  assert.equal(f.outputs().find(item => item.id === 'approved-stop')?.status, 'result_received');
});

test('chaos: with nothing running, a spoken stop says so without stopping anything', async (t) => {
  const f = grokChaosFixture();
  t.after(() => f.connection.close());
  await f.open();
  f.said('Never mind, stop.');
  f.call('idle-stop', 'r1', 'stop_native_task');
  f.emit({ type: 'response.done', response: { id: 'r1' } });
  await f.settle(600);
  assert.equal(f.stopped(), 0);
  assert.deepEqual(f.spoken(), ['There was no running Irsal task to stop.']);
});

for (const order of ['goodbye-first', 'socket-first']) test(`chaos: the console agent's end_call closes voice cleanly (${order})`, async (t) => {
  const f = grokChaosFixture({ managed: true });
  t.after(() => f.connection.close());
  await f.open();
  f.said('Thanks, that is all for today. Bye!');
  f.reply('r-bye', 'Goodbye, take care!');
  f.call('end', 'r-bye', 'end_call');
  if (order === 'socket-first') f.ws.onclose?.();
  await sleep(500); await tick();
  const last = f.states.at(-1);
  assert.equal(last.active, false);
  assert.equal(last.error, null, 'a goodbye is not a connection error');
  assert.equal(last.status, 'idle');
});

test('chaos: results are spoken briefly without links or markdown, and back-to-back results never overlap', async (t) => {
  const results = [deferred(), deferred()];
  let index = 0;
  const f = grokChaosFixture({ agent: { send: async () => results[index++].promise } });
  t.after(() => f.connection.close());
  await f.open();
  f.said('Search for venue ideas.');
  f.call('a', 'r1');
  f.emit({ type: 'response.done', response: { id: 'r1' } });
  await f.settle();
  f.reply('r1b', 'Sure.');
  f.said('And add a budget line for catering.');
  f.emit({ type: 'response.created', response: { id: 'r2' } });
  f.call('b', 'r2');
  f.emit({ type: 'response.done', response: { id: 'r2' } });
  await f.settle(); await f.settle();
  results[0].resolve('**Found 2 venues.** See [Venue guide](https://example.test/guide) and https://example.test/raw\n- Hall A\n- Hall B'); await tick();
  await f.settle(600);
  assert.deepEqual(f.spoken(), ['Found 2 venues. See Venue guide and Hall A Hall B']);
  results[1].resolve('Added a catering budget line.'); await tick();
  await f.settle(600);
  assert.equal(f.spoken().length, 1, 'the second result waits for the first spoken response');
  f.reply('result-1', 'Found two venues.');
  await f.settle(600);
  assert.deepEqual(f.spoken().at(-1), 'Added a catering budget line.');
});

test('chaos: context refreshes coalesce bursts and never pose as user speech', async (t) => {
  let context = '{"v":0}';
  const f = grokChaosFixture({ agent: { getContext: () => context } });
  t.after(() => f.connection.close());
  await f.open();
  const updates = () => f.sent.filter(event => event.type === 'session.update' && event.session?.instructions);
  const before = updates().length;
  for (let index = 1; index <= 5; index++) { context = `{"v":${index}}`; f.connection.updateContext(); }
  assert.equal(updates().length, before, 'a burst inside the throttle window waits');
  await sleep(1100);
  assert.equal(updates().length, before + 1, 'one trailing refresh');
  assert.match(updates().at(-1).session.instructions, /"v":5/);
  assert.equal(f.sent.filter(event => event.item?.type === 'message' && event.item.role === 'user').length, 0);
});

test('chaos: "cancel that" during navigation classification cancels the request and keeps spoken order', async (t) => {
  const decide = deferred();
  const location = { hash: '#studio/chat/' + eventId, version: 0, destination: 'chat' };
  const f = grokChaosFixture({ agent: {
    send: async (text, options) => { f.turns.push([text, options]); return 'Should not run.'; },
    navigation: { location: () => location, decide: () => { decisions++; return decide.promise; }, apply: () => 'Opened.' },
  } });
  let decisions = 0;
  t.after(() => f.connection.close());
  await f.open();
  f.said('Make a poster for the gala.');
  f.call('poster', 'r1');
  f.emit({ type: 'response.done', response: { id: 'r1' } });
  await f.settle();
  assert.equal(decisions, 1, 'the request is waiting on its classification');
  f.said('Wait, cancel that.');
  f.call('stop', 'r2', 'stop_native_task');
  f.emit({ type: 'response.done', response: { id: 'r2' } });
  await f.settle(600);
  decide.resolve({ destination: 'none' }); await tick();
  await f.settle(); await f.settle();
  assert.equal(f.turns.length, 0, 'the cancelled request never reaches the dispatcher');
  assert.equal(f.outputs().find(output => output.id === 'poster').status, 'failed');
  assert.match(f.outputs().find(output => output.id === 'stop').summary, /Cancelled the queued requests before they started/);
  assert.deepEqual(f.users(), ['Make a poster for the gala.', 'Wait, cancel that.']);
});

test('chaos: after "stop talking" with no further speech, a finished task is still spoken once', async (t) => {
  const task = deferred();
  const f = grokChaosFixture({ agent: { send: async () => task.promise } });
  t.after(() => f.connection.close());
  await f.open();
  f.said('Draft the sponsor thank-you note.');
  f.call('note', 'r1');
  f.emit({ type: 'response.done', response: { id: 'r1' } });
  await f.settle();
  f.connection.interrupt();
  task.resolve('Drafted the sponsor thank-you note.'); await tick();
  await f.settle(1000);
  assert.deepEqual(f.spoken(), [], 'the organizer just asked for quiet');
  await f.settle(4000);
  assert.deepEqual(f.spoken(), ['Drafted the sponsor thank-you note.']);
  // The result reply is audible again: its response is accepted, not blocked.
  f.emit({ type: 'response.created', response: { id: 'result-1' } });
  assert.equal(f.states.at(-1).error ?? null, null);
});
