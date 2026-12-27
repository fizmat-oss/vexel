import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-'));
process.env.GROWTHLAB_SETTINGS = path.join(dir, 'settings.json');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ googleClientId: 'id', googleClientSecret: 'secret', googleRefreshToken: 'old', youtubeChannel: { id: 'A', title: 'First' } }));
const { getSettings, publicSettings, saveSettings } = await import('./settings.js');
const auth = await import('./youtubeAuth.js');

test('an old single connection keeps working, and saving other settings does not change it', () => {
  saveSettings({ myChannel: '@x' });
  assert.deepEqual([getSettings().youtubeChannel.id, getSettings().googleRefreshToken], ['A', 'old']);
});

test('channels can be added, switched, replaced and removed, and tokens never reach the browser', () => {
  auth.addAccount({ id: 'B', title: 'Second', refreshToken: 'b1' });
  assert.deepEqual([getSettings().youtubeAccounts.map((a) => a.id), getSettings().youtubeChannel.id], [['A', 'B'], 'B']);
  auth.useAccount('A');
  auth.addAccount({ id: 'B', title: 'Second', refreshToken: 'b2' });
  auth.useAccount('A');
  assert.deepEqual([getSettings().youtubeAccounts.length, getSettings().googleRefreshToken], [2, 'old']);
  assert.ok(!/old|b2|refresh/i.test(JSON.stringify(publicSettings())));
  auth.disconnect('A');
  assert.deepEqual([getSettings().youtubeChannel.id, getSettings().googleRefreshToken], ['B', 'b2']);
  assert.throws(() => auth.useAccount('A'));
  auth.disconnect('B');
  assert.equal(getSettings().youtubeChannel, null);
});

test('each channel gets its own access token', async () => {
  auth.addAccount({ id: 'A', title: 'First', refreshToken: 'ra' });
  auth.addAccount({ id: 'B', title: 'Second', refreshToken: 'rb' });
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => new Response(JSON.stringify({ access_token: `t-${o.body.get('refresh_token')}`, expires_in: 3600 }));
  try {
    assert.deepEqual([await auth.accessToken('A'), await auth.accessToken('B'), await auth.accessToken()], ['t-ra', 't-rb', 't-rb']);
    await assert.rejects(auth.accessToken('C'), /not connected/);
  } finally { globalThis.fetch = real; }
});

test('rotated refresh tokens persist, handle-only accounts never expire, and 7-day expiry links exact Google project', async () => {
  saveSettings({ googleClientId: '799605159814-abc.apps.googleusercontent.com', googleClientSecret: 'secret' });
  const pub = publicSettings();
  assert.equal(pub.googleProjectNumber, '799605159814');
  assert.equal(pub.googleAudienceUrl, 'https://console.cloud.google.com/auth/audience?project=799605159814');

  // Handle-only account (no OAuth refresh token)
  auth.addAccount({ id: 'H1', title: 'Handle Channel', handle: '@handle' });
  assert.equal(publicSettings().youtubeChannel.mode, 'handle');
  await assert.rejects(auth.accessToken('H1'), /quick @handle mode/);

  // Rotated refresh token is persisted cleanly
  auth.addAccount({ id: 'R1', title: 'OAuth Channel', refreshToken: 'r-old' });
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ access_token: 'acc-1', refresh_token: 'r-rotated', expires_in: 3600 }));
  try {
    assert.equal(await auth.accessToken('R1'), 'acc-1');
    assert.equal(getSettings().youtubeAccounts.find((x) => x.id === 'R1').refreshToken, 'r-rotated');
  } finally { globalThis.fetch = real; }

  // 7-day Google Testing-mode invalid_grant flags authError and links exact project Audience URL
  auth.addAccount({ id: 'E1', title: 'Expired Channel', refreshToken: 'r-dead' });
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }), { status: 400 });
  try {
    await assert.rejects(auth.accessToken('E1'), (e) => e.code === 'oauth_expired' && /project=799605159814/.test(e.link));
    assert.equal(publicSettings().youtubeAccounts.find((x) => x.id === 'E1').authError, 'expired_7d');
  } finally { globalThis.fetch = real; }
});
