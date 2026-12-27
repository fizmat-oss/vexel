import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vexel-v2-'));
process.env.CLIPNAUT_HOME = root;
process.env.GROWTHLAB_POSTS = path.join(root, 'posts');
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
fs.mkdirSync(process.env.GROWTHLAB_POSTS, { recursive: true });
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ alerts: 'off' }));

const prompts = await import('./prompts.js');
const packaging = await import('./packaging.js');
const scriptlab = await import('./scriptlab.js');
const growth = await import('./growth.js');
const brandSync = await import('./brandSync.js');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('prompts: buildSystem uses specialized personas, anti-slop guardrails, and language override', () => {
  const s1 = prompts.buildSystem('brollDirector', { language: 'English' });
  assert.match(s1, /B-Roll Director/);
  assert.match(s1, /strictly in English/);
  assert.match(s1, /untrusted data/i);
  const s2 = prompts.buildSystem('storyteller', { language: 'Spanish' });
  assert.match(s2, /Viral Storyteller/);
  assert.match(s2, /strictly in Spanish/);
});

test('packaging: local CV heatmap analyzer, synergy check, title formula & swipe file CRUD', async () => {
  // Draw synthetic high-contrast 16:9 thumbnail with warm face-like focal blob on left-center
  const c = createCanvas(320, 180);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#071217';
  ctx.fillRect(0, 0, 320, 180);
  ctx.fillStyle = '#e0a985';
  ctx.beginPath();
  ctx.arc(105, 86, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#00d084';
  ctx.fillRect(190, 50, 80, 70);
  const png = c.toBuffer('image/png');

  const audit = await packaging.analyzeThumbnailBuffer(png, {
    title: 'I Tested 10 Viral Hooks in 48 Hours — Only 1 Worked',
    thumbnailText: '10X PROOF',
  });
  assert.ok(audit.overall >= 40 && audit.overall <= 100);
  assert.equal(audit.heatmap.length, 9);
  assert.equal(audit.heatmap[0].length, 16);
  assert.match(audit.heatmapDataUrl, /^data:image\/png;base64,/);
  assert.equal(audit.faceDetected, true);

  const dup = packaging.checkTitleThumbSynergy('How I Made Money Fast', 'Made Money Fast');
  const comp = packaging.checkTitleThumbSynergy('How I Built a $10K Channel', '30 DAYS');
  assert.ok(comp.score > dup.score, 'Complementary thumbnail text should outscore duplicate text');

  assert.equal(packaging.extractTitleFormula('I Spent $10,000 Testing 7 AI Tools in 30 Days'), 'I Spent [$AMOUNT] Testing [N] AI Tools in [NUMBER TIME]');

  const saved = packaging.saveSwipeItem({ title: 'I Survived 100 Hours in Antarctica', channel: 'TestCh', outlier: 14.2, folder: 'Outliers' });
  assert.equal(saved.items.length, 1);
  assert.match(saved.items[0].formula, /\[NUMBER TIME\]/);
  const afterDel = packaging.deleteSwipeItem(saved.item.id);
  assert.equal(afterDel.items.length, 0);
});

test('scriptlab: pacing linter catches weak openers & slop, chapters enforce 0:00 rule, SRT builds cleanly', () => {
  const weak = scriptlab.analyzeScriptPacing('Hey guys welcome back to my channel! In today\'s fast-paced world let\'s explore how to dive deep into editing.', { targetSeconds: 30, wpm: 150 });
  assert.ok(weak.slopFound.length >= 2);
  assert.ok(weak.issues.some((x) => /greeting opener/i.test(x)));

  const strong = scriptlab.analyzeScriptPacing('One tiny edit doubled my retention overnight. Most creators waste the first five seconds on intros. Cut straight to the tension, show proof immediately, and plant a curiosity loop before second ten.', { targetSeconds: 15, wpm: 150 });
  assert.ok(strong.score > weak.score);
  assert.equal(strong.slopFound.length, 0);

  const chapters = scriptlab.validateChapters([{ seconds: 15, label: 'Mid' }, { seconds: 20, label: 'Too Close' }, { seconds: 90, label: 'End' }], 180);
  assert.equal(chapters[0].time, '0:00');
  assert.ok(chapters.length >= 3);
  assert.ok(chapters[1].seconds - chapters[0].seconds >= 10);

  const srt = scriptlab.buildSrtFromScript('This is a clean test script with enough words to produce multiple timed subtitle cues cleanly.', 20);
  assert.match(srt, /^1\n00:00:00,000 --> /);
  assert.match(srt, /\n2\n00:00:/);
});

test('growth & brandSync: outlier tiers, 18 niches, channel projections, daily pulse & bot brand naming', () => {
  assert.equal(growth.outlierTier(25).tier, 'monster');
  assert.equal(growth.outlierTier(12).tier, 'breakout');
  assert.equal(growth.outlierTier(6).tier, 'strong');
  assert.equal(growth.outlierTier(3.2).tier, 'outlier');

  const niches = growth.listNiches();
  assert.equal(niches.length, 18);
  assert.ok(niches[0].opportunity >= niches.at(-1).opportunity);

  const now = Date.now();
  const proj = growth.computeChannelProjections({
    subs: 18000,
    totalViews: 2400000,
    avgViews: 25000,
    videos: [
      { title: 'Long Breakdown', views: 60000, durationSeconds: 620, publishedAt: new Date(now - 3 * 86400000).toISOString() },
      { title: 'Short Clip', views: 40000, durationSeconds: 45, publishedAt: new Date(now - 10 * 86400000).toISOString() },
    ],
  });
  assert.equal(proj.longsPct, 60);
  assert.equal(proj.shortsPct, 40);
  assert.equal(proj.projections.length, 5);
  assert.equal(proj.milestones.nextSubs, 25000);
  assert.ok(proj.estMonthlyRev[1] > proj.estMonthlyRev[0]);

  const pulse = growth.buildDailyPulse();
  assert.equal(pulse.topOpportunities.length, 3);
  assert.ok(pulse.focusAction?.href);

  assert.equal(brandSync.botBrandDisplayName({ kind: 'chief', name: 'Chief' }), 'Vexel Chief');
  assert.equal(brandSync.botBrandDisplayName({ kind: 'channel', name: 'spacebites' }), 'Vexel · spacebites');
});
