import test from 'node:test';
import assert from 'node:assert/strict';
import { StudioGrokActivity } from '../lib/studio-grok-activity.ts';

const configured = () => {
  const activity = new StudioGrokActivity();
  activity.configure([{ type: 'web_search', enable_image_understanding: false }, { type: 'function', function: { name: 'transfer_call', parameters: { type: 'object' } } }]);
  return activity;
};
const request = (callId, name = 'web_search', args = '{}') => ({ type: 'response.function_call_arguments.done', call_id: callId, name, arguments: args });
const output = (callId, result) => ({ type: 'conversation.item.added', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(result) } });

test('provider item lifecycle records one request and requires function output before reporting a result', () => {
  const activity = configured();
  const item = { type: 'function_call', call_id: 'search', name: 'web_search', arguments: '', status: 'in_progress' };
  assert.deepEqual(activity.observe({ type: 'response.output_item.added', item }), []);
  assert.deepEqual(activity.observe({ type: 'conversation.item.added', item }), []);
  assert.deepEqual(activity.observe(request('search', 'web_search', '{"query":"venue"}')), ['Web search requested.']);
  assert.deepEqual(activity.observe({ type: 'response.output_item.done', item: { ...item, status: 'completed', arguments: '{"query":"venue"}' } }), []);
  assert.deepEqual(activity.observe({ type: 'response.done', response: { status: 'completed', output: [output('search', { status: 'completed' }).item] } }), []);
  assert.deepEqual(activity.observe(output('search', { status: 'completed' })), ['Web search completed.']);
  assert.deepEqual(activity.observe(output('search', { status: 'completed' })), []);
});

test('an unconfirmed or queued output can be followed by an explicit result without duplicate stages', () => {
  const activity = configured();
  activity.observe(request('transfer', 'transfer_call'));
  assert.deepEqual(activity.observe(output('transfer', { status: 'queued' })), []);
  assert.deepEqual(activity.observe(output('transfer', { status: 'completed', success: true })), ['Human transfer result received. Connection is unconfirmed.']);
  assert.deepEqual(activity.observe(output('transfer', { connected: true })), ['Human transfer reported connected.']);
  assert.deepEqual(activity.observe(output('transfer', { connected: true })), []);
  activity.observe({ type: 'response.output_item.added', item: { type: 'function_call', call_id: 'search', name: 'web_search', arguments: '' } });
  assert.deepEqual(activity.observe(output('search', { status: 'in_progress' })), []);
  assert.deepEqual(activity.observe(output('search', { status: 'completed', summary: 'Venue hours found.' })), ['Web search requested.', 'Web search completed.\n\nVenue hours found.']);
  activity.observe(request('native-result'));
  assert.deepEqual(activity.observe(output('native-result', { status: 'result_received', summary: 'Native answer shown in Chat.' })), []);
});

test('only advertised search and transfer tools create activity and unknown output stays unconfirmed', () => {
  const activity = configured();
  assert.deepEqual(activity.observe(request('native', 'queue_native_task')), []);
  assert.deepEqual(activity.observe(request('other', 'submit_share')), []);
  assert.deepEqual(activity.observe(output('unknown', { status: 'connected' })), []);
  assert.deepEqual(activity.observe(request('transfer', 'transfer_call', '{"phone_number":"+15555550123","hidden_config":"private"}')), ['Human transfer requested.']);
  assert.deepEqual(activity.observe(output('transfer', { status: 'completed', success: true, phone_number: '+15555550123' })), ['Human transfer result received. Connection is unconfirmed.']);
  assert.deepEqual(activity.observe(request('search')), ['Web search requested.']);
  assert.deepEqual(activity.observe(output('search', { hidden: 'private' })), ['Web search result received. Completion is unconfirmed.']);
});

test('observed transfer connection and failure need explicit result fields', () => {
  const activity = configured();
  activity.observe(request('connected', 'transfer_call'));
  assert.deepEqual(activity.observe(output('connected', { status: 'connected', target: 'private' })), ['Human transfer reported connected.']);
  activity.observe(request('failed', 'transfer_call'));
  assert.deepEqual(activity.observe(output('failed', { status: 'failed', error: 'private target' })), ['Human transfer failed.']);
  activity.observe(request('search-failed'));
  assert.deepEqual(activity.observe(output('search-failed', { success: false, error: 'private config' })), ['Web search failed.']);
});

test('search output escapes Markdown and exposes only bounded credential-free web sources', () => {
  const activity = configured();
  assert.deepEqual(activity.observe(request('safe', 'web_search', '{"query":"[venue](javascript:alert(1))"}')), ['Web search requested.']);
  const result = activity.observe(output('safe', {
    status: 'completed', summary: '<script> **Venue** [hours]',
    sources: [
      { title: '[title](javascript:x)', url: 'https://example.com/a(b)?q=x[y]' },
      { url: 'javascript:alert(1)' }, { url: 'data:text/html,no' }, { url: 'file:///private' },
      { url: 'https://user:password@example.com/' }, { url: 'https://example.com/\nprivate' },
    ],
    arguments: 'private tool arguments', phone_number: '+15555550123',
  }));
  assert.equal(result.length, 1);
  assert.equal(result[0], 'Web search completed.\n\n\\<script\\> \\*\\*Venue\\*\\* \\[hours\\]\n\nSources:\n- [\\[title\\]\\(javascript:x\\)](https://example.com/a%28b%29?q=x%5By%5D)');
  assert.ok(!result[0].includes('private'));
  assert.ok(!result[0].includes('15555550123'));
});

test('activity parsing and retained deduplication are bounded', () => {
  const activity = configured();
  assert.deepEqual(activity.observe(request('huge', 'web_search', 'x'.repeat(24001))), []);
  for (let index = 0; index < 200; index++) assert.deepEqual(activity.observe(request('call-' + index)), ['Web search requested.']);
  assert.deepEqual(activity.observe(request('overflow')), []);
  assert.deepEqual(activity.observe(request('call-0')), []);
  assert.deepEqual(activity.observe(output('call-0', { summary: '['.repeat(10000), sources: Array.from({ length: 6 }, () => ({ title: '['.repeat(1000), url: 'https://example.com/' + 'a'.repeat(700) })) }))[0].length < 10000, true);
  assert.deepEqual(activity.observe({ type: 'conversation.item.added', item: { type: 'function_call_output', call_id: 'call-1', output: 'x'.repeat(24001) } }), []);
});
