import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.GROWTHLAB_SETTINGS = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vexel-keys-')), 'settings.json');
const { getSettings, nvidiaKey, pickEditable, publicSettings, removeAi, saveSettings } = await import('./settings.js');
const { chat, listModels } = await import('./openaiCompat.js');
const { AI_PROVIDERS, NIM_URL } = await import('../shared/aiProviders.js');
const save = (body) => saveSettings(pickEditable(body));
const OPENAI = 'https://api.openai.com/v1', GROQ = 'https://api.groq.com/openai/v1';

test('each AI service keeps its own key and model', () => {
  fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ aiProvider: 'openai', openaiApiKey: 'nvapi-old', openaiModel: 'nemo' })); // saved by an older Vexel
  save({ openaiBaseUrl: OPENAI });
  assert.equal(getSettings().openaiApiKey, undefined, 'the NVIDIA key never goes to OpenAI');
  save({ openaiApiKey: 'sk-open', openaiModel: 'gpt' });
  save({ openaiBaseUrl: `${GROQ}/chat/completions/`, openaiApiKey: 'gsk-groq', openaiModel: 'llama' });
  assert.deepEqual(publicSettings().aiKeys.map((a) => a.url).sort(), [NIM_URL, OPENAI, GROQ].sort());
  assert.ok(!/nvapi-old|sk-open|gsk-groq/.test(JSON.stringify(publicSettings())), 'the browser never gets a whole key');
  save({ openaiBaseUrl: OPENAI });
  assert.equal(getSettings().openaiApiKey, 'sk-open');
  assert.equal(getSettings().openaiModel, 'gpt');
  assert.equal(nvidiaKey(), 'nvapi-old', 'NVIDIA still makes the pictures');
  removeAi(GROQ);
  assert.equal(getSettings().openaiApiKey, 'sk-open');
  removeAi(OPENAI);
  assert.equal(getSettings().openaiApiKey, undefined);
  assert.deepEqual(publicSettings().aiKeys.map((a) => a.url), [NIM_URL]);
  assert.throws(() => save({ openaiBaseUrl: 'file:///etc' }), /https/);
});

test('a service on this computer needs no key, and any address works', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)).on('end', () => {
      seen.push({ url: req.url, body: b && JSON.parse(b) });
      if (req.url === '/v1/models') return res.end(JSON.stringify([{ id: 'b' }, { id: 'a' }]));
      res.end('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    save({ aiProvider: 'openai', openaiBaseUrl: `http://127.0.0.1:${server.address().port}/v1/` });
    assert.deepEqual(await listModels(), ['a', 'b']);
    await assert.rejects(chat({ system: '', messages: [] }), /Choose a/);
    save({ openaiModel: 'a' });
    assert.equal(await chat({ system: 's', messages: [] }), 'hi');
    assert.equal(seen.at(-1).body.max_tokens, 8000);
  } finally { server.close(); }
});

test('the list has no doubles and only safe addresses', () => {
  assert.equal(new Set(AI_PROVIDERS.map(([u]) => u)).size, AI_PROVIDERS.length);
  for (const [u, , keys] of AI_PROVIDERS) assert.match(u, keys ? /^https:\/\/.*[^/]$/ : /^http:\/\/localhost:\d+\/v1$/);
});
