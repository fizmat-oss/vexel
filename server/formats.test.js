import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drawRedditCardPng, drawChatFramePng, renderRedditStory, renderFakeTextChat } from './formats.js';
import { probe } from './banners.js';

test('drawRedditCardPng and drawChatFramePng generate valid PNG cards for all themes', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipnaut-fmt-png-'));
  try {
    const rDark = drawRedditCardPng({ subreddit: 'r/AITA', author: 'u/demo', title: 'Test Reddit title here', theme: 'dark' }, path.join(tmpDir, 'rd.png'));
    const rLight = drawRedditCardPng({ subreddit: 'r/AskReddit', title: 'Light card test', theme: 'light' }, path.join(tmpDir, 'rl.png'));
    assert.ok(fs.statSync(rDark).size > 5000);
    assert.ok(fs.statSync(rLight).size > 5000);

    for (const theme of ['imessage', 'whatsapp', 'discord']) {
      const c = drawChatFramePng({
        theme, contactName: 'Mom',
        messages: [{ side: 'left', text: 'Where are you?' }, { side: 'right', text: 'On my way!' }],
        typingSide: 'left',
      }, path.join(tmpDir, `${theme}.png`));
      assert.ok(fs.statSync(c).size > 5000);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('renderRedditStory and renderFakeTextChat produce valid 1080x1920 H.264+AAC videos locally', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipnaut-fmt-vid-'));
  try {
    const rDir = path.join(tmpDir, 'reddit');
    fs.mkdirSync(rDir);
    const rOut = await renderRedditStory({
      subreddit: 'r/AskReddit', author: 'u/tester', title: 'Short test title.', body: 'This is a quick viral story test.',
      voice: 'windows', bgSource: 'studio:escape_pro', theme: 'dark',
    }, rDir);
    const rm = await probe(rOut.file);
    assert.equal(rm.width, 1080);
    assert.equal(rm.height, 1920);
    assert.equal(rm.audio, true);
    assert.ok(rm.duration > 2.5);

    const cDir = path.join(tmpDir, 'chat');
    fs.mkdirSync(cDir);
    const cOut = await renderFakeTextChat({
      theme: 'imessage', contactName: 'Alex',
      leftVoice: 'windows', rightVoice: 'windows', bgSource: 'studio:multiply',
      messages: [{ side: 'left', text: 'Hey!' }, { side: 'right', text: 'Wait what happened?' }],
    }, cDir);
    const cm = await probe(cOut.file);
    assert.equal(cm.width, 1080);
    assert.equal(cm.height, 1920);
    assert.equal(cm.audio, true);
    assert.ok(cm.duration > 2.0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
