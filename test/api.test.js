import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../src/api.js';

function page(number, records, total, totalPages) {
  return Response.json({
    data: records,
    pagination: { page: number, total, totalPages, hasNext: number < totalPages }
  });
}

function mockApi(responses, maxAttempts = 5) {
  const calls = [];
  const waits = [];
  const api = createApi({
    apiKey: 'test-key',
    maxAttempts,
    wait: async ms => waits.push(ms),
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const response = responses.shift();
      if (response instanceof Error) throw response;
      if (!response) throw new Error('Unexpected request');
      return response;
    }
  });
  return { api, calls, waits };
}

test('Paginates with the API key and retries the same page after 429, 500 and 503', async () => {
  const { api, calls, waits } = mockApi([
    page(1, [{ id: 'A' }], 2, 2),
    new Response(null, { status: 429, headers: { 'Retry-After': '2' } }),
    new Response(null, { status: 500 }),
    new Response(null, { status: 503 }),
    page(2, [{ id: 'B' }], 2, 2)
  ]);

  assert.deepEqual(await api.getAllPatients(), [{ id: 'A' }, { id: 'B' }]);
  const urls = calls.map(call => new URL(call.url));
  assert.deepEqual(urls.map(url => url.searchParams.get('page')), ['1', '2', '2', '2', '2']);
  assert.ok(urls.every(url => url.searchParams.get('limit') === '20'));
  assert.ok(calls.every(call => call.options.headers['x-api-key'] === 'test-key'));
  assert.deepEqual(waits, [300, 2000, 1000, 2000]);
});

test('Recovers from a network error, invalid JSON, and a missing pagination object', async () => {
  const { api } = mockApi([
    new Error('Connection reset'),
    new Response('invalid JSON'),
    Response.json({ data: [{ id: 'A' }] }),
    page(1, [{ id: 'A' }], 1, 1)
  ]);
  assert.deepEqual(await api.getAllPatients(), [{ id: 'A' }]);
});

test('Uses totalPages if hasNext is absent and accepts nested records', async () => {
  const { api } = mockApi([
    Response.json({ data: { patients: [{ id: 'A' }], pagination: { page: 1, totalPages: 1 } } })
  ]);
  assert.deepEqual(await api.getAllPatients(), [{ id: 'A' }]);
});

test('Rejects authentication failures without retries', async () => {
  const { api, calls } = mockApi([new Response(null, { status: 401 })]);
  await assert.rejects(api.getAllPatients(), /401/);
  assert.equal(calls.length, 1);
});

test('Stops after the configured number of GET attempts', async () => {
  const { api, calls } = mockApi([new Response(null, { status: 503 }), new Error('Timeout')], 2);
  await assert.rejects(api.getAllPatients(), /after 2 attempts/);
  assert.equal(calls.length, 2);
});

test('Never returns a partial result when the final count differs', async () => {
  const { api } = mockApi([page(1, [{ id: 'A' }], 2, 1)]);
  await assert.rejects(api.getAllPatients(), /Incomplete/);
});

const alerts = {
  high_risk_patients: ['A'],
  fever_patients: ['A'],
  data_quality_issues: []
};

test('Sends exactly the three reviewed lists to the submission endpoint', async () => {
  const result = { success: true, results: { attempt_number: 1 } };
  const { api, calls } = mockApi([Response.json(result)]);
  assert.deepEqual(await api.submitAlerts(alerts), result);
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url, 'https://assessment.ksensetech.com/api/submit-assessment');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers['Content-Type'], 'application/json');
  assert.equal(options.headers['x-api-key'], 'test-key');
  assert.deepEqual(JSON.parse(options.body), alerts);
});

test('Rejects a malformed alert list before sending a request', async () => {
  const { api, calls } = mockApi([]);
  await assert.rejects(api.submitAlerts({ ...alerts, fever_patients: ['A', 'A'] }), /Duplicate/);
  assert.equal(calls.length, 0);
});

test('A timeout or HTTP 503 during submission never triggers another POST', async () => {
  for (const failure of [new Error('Timeout'), new Response(null, { status: 503 })]) {
    const { api, calls } = mockApi([failure]);
    await assert.rejects(api.submitAlerts(alerts), /Check the assessment page/);
    assert.equal(calls.length, 1);
  }
});
