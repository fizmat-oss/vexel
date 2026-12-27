import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-city-'));
process.env.CLIPNAUT_HOME = root;
process.env.GROWTHLAB_POSTS = path.join(root, 'posts');
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ alerts: 'off', youtubeAccounts: [{ id: 'A', title: 'Mine' }] }));
const ap = await import('./autopost.js'), city = await import('./city.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const c = (name, views, videos = 8, source = 'outlier', status = 'ok') => ({ id: name, name, on: true, source, niche: ['space'], videos, views, health: { status } });

test('the judge picks the fewest views per video among accounts with enough videos', () => {
  assert.equal(city.pickWorst([c('a', 500), c('b', 20), c('c', 1, 2)]).worst.name, 'b'); // c is too new to judge
  assert.equal(city.pickWorst([c('a', 500), c('b', 20, 8, 'uploads'), c('d', 90)]).worst.name, 'd'); // uploads follows channels: next worst
  assert.equal(city.pickWorst([c('a', 50), c('b', 50)]).worst, null);
  assert.equal(city.pickWorst([c('a', 50)]).worst, null);
  assert.equal(city.pickWorst([c('a', 50, 8, 'ai', 'bad')]).worst.name, 'a'); // alone with bad numbers
  assert.match(city.pickWorst([c('a', 50, 2)]).why, /Too early/);
});

test('AI agents can be judged; an account posting to a protected TikTok account never is', () => {
  const autos = [{ id: 'agent', ext: ['@new_one'] }, { id: 'mine', ext: ['@My_Main_Acc'] }, { id: 'plain' }];
  assert.deepEqual(city.judgeable([c('agent', 1), c('mine', 0), c('plain', 5)], autos, ['my_main_acc']).map((x) => x.id), ['agent', 'plain']);
  assert.equal(city.pickWorst(city.judgeable([c('agent', 1), c('mine', 0), c('plain', 5)], autos, ['my_main_acc'])).worst.id, 'agent');
});

test('grades, the crown for the best and a yellow card for the one just above the worst', () => {
  assert.deepEqual([90, 60, 50, 40, 10, null].map((score) => city.grade({ score })), ['A', 'B', 'C', 'D', 'F', '']);
  const list = [c('top', 900), c('mid', 300), c('low', 100), c('bottom', 5), c('new', 9999, 2)];
  assert.deepEqual(city.honours(list, 'bottom'), { crown: 'top', card: 'low' }); // the new one has too few videos
  assert.deepEqual(city.honours(list.slice(0, 2), null), { crown: 'top', card: null }); // two accounts: no card
  assert.deepEqual(city.honours([c('only', 50)], null), { crown: null, card: null });
});

test("the judge's answer is cleaned: one emoji, known kinds, never the old niche", () => {
  const v = city.cleanVerdict({ name: 'Ocean <b>Lab</b>', icon: 'Here: \u{1F419}\u{1F991}', niche: 'deep sea', kind: 'hack', look: 'anime', tone: 'nope', speech: 'Guilty.' }, c('a', 1));
  assert.deepEqual([v.name, v.icon, v.niche, v.kind, v.look, v.tone], ['Ocean bLabb', '\u{1F419}', 'deep sea', 'ai', 'anime', '']);
  assert.equal(city.cleanVerdict({ niche: 'cats', icon: 'x' }, c('a', 1)).icon, '\u{1F300}');
  assert.throws(() => city.cleanVerdict({ niche: 'Space' }, c('a', 1)), /new niche/);
});

test('a profile change is handed to the right extension once, can get lost, and a newer one replaces a waiting one', () => {
  const a = ap.saveAutomation({ name: 'Mystery Vault', times: ['12:00'], ext: '@Acc', source: 'outlier', niche: 'mysteries' });
  assert.throws(() => city.queueProfile(ap.saveAutomation({ name: 'YT only', times: ['12:00'], yt: ['A'], source: 'outlier', niche: 'x' }).id), /no TikTok account/);
  city.queueProfile(a.id, { bio: 'old' });
  city.queueProfile(a.id, { bio: 'Unsolved mysteries daily', picture: 'p.png' });
  assert.deepEqual(city.profileWaiting(), ['@Acc']); // the first one was replaced
  assert.equal(city.profileFor('@other'), null);
  const j = city.profileFor('acc');
  assert.deepEqual([j.name, j.bio, j.picture], ['Mystery Vault', 'Unsolved mysteries daily', true]);
  assert.equal(city.profileFor('@acc'), null); // claimed: never twice
  assert.deepEqual(city.profileDone({ id: j.id }), { ok: true });
  assert.throws(() => city.profileDone({ id: j.id }), /Nothing was waiting/);
  city.queueProfile(a.id);
  const k = city.profileFor('@acc', Date.now() - 30 * 60000); // claimed half an hour ago, never answered
  city.profileFor('@acc');
  assert.match(city.city().profiles.find((x) => x.id === k.id).error, /stopped answering/);
  assert.throws(() => city.picture(k.id), /No picture/);
  // TikTok locks the name for a week: the job waits until then, and nobody opens Chrome for it before.
  city.queueProfile(a.id, { bio: 'b', picture: 'p.png' });
  const l = city.profileFor('@acc'), later = Date.now() + 4 * 86400000;
  city.profileDone({ id: l.id, error: 'locked', later });
  assert.deepEqual([city.profileWaiting(), city.profileFor('@acc')], [[], null]);
  assert.deepEqual(city.profileWaiting(later + 1), ['@Acc']);
  const again = city.profileFor('@acc', later + 1);
  assert.deepEqual([again.id, again.picture], [l.id, false]); // the picture was already put on
});

test("undo brings back only what the judge changed; the user's later edits stay", () => {
  const a = ap.saveAutomation({ name: 'Mystery Vault', icon: '🔐', times: ['12:00'], ext: '@undo', source: 'ai', niche: 'mysteries', make: { minLen: 20, maxLen: 45, format: 'crop' }, made: { look: 'comic', tone: 'scary' } });
  const f = path.join(root, 'city.json'), s = JSON.parse(fs.readFileSync(f, 'utf8'));
  const before = { name: 'CarTalk', icon: '🚗', niche: ['car reviews'], source: 'outlier', ideas: [], made: { look: 'cinematic', tone: 'curious' }, make: { minLen: 20, maxLen: 45, format: 'blur' } };
  fs.writeFileSync(f, JSON.stringify({ ...s, courts: [{ at: 1, ranking: [], why: '', verdict: { id: a.id, before, after: {}, text: '' } }, ...s.courts] }));
  ap.saveAutomation({ ...ap.automations().find((x) => x.id === a.id), make: { minLen: 30, maxLen: 60, format: 'crop' }, times: ['09:00', '18:00'] }); // edited after the verdict
  city.undo();
  const b = ap.automations().find((x) => x.id === a.id);
  assert.deepEqual([b.name, b.icon, b.niche, b.source, b.made.look, b.made.tone, b.make.format], ['CarTalk', '🚗', ['car reviews'], 'outlier', 'cinematic', 'curious', 'blur']);
  assert.deepEqual([b.make.minLen, b.make.maxLen, b.times], [30, 60, ['09:00', '18:00']]);
});

test('icon and rebirth time survive saving from the form; undo needs a verdict', () => {
  const a = ap.saveAutomation({ name: 'Orbit', times: ['12:00'], yt: ['A'], source: 'outlier', niche: 'space' });
  ap.patchAuto(a.id, { icon: '\u{1F680}', bornAt: 5 });
  const b = ap.saveAutomation({ ...ap.automations().find((x) => x.id === a.id), icon: undefined, name: 'Orbit 2' });
  assert.deepEqual([b.icon, b.bornAt, b.name], ['\u{1F680}', 5, 'Orbit 2']);
  assert.equal(city.city().citizens.find((x) => x.id === a.id).doing.mood, 'rest');
  assert.throws(() => city.undo(), /no verdict/);
});

test('a trial: prosecutor, two witnesses and the defense argue; then the jury (you) or the judge rules', async () => {
  const say = (guilty, sentence = 'jail') => async (g, input) => (g.schema.shape.guilty ? { guilty, sentence, reason: '  Rules   stand. ' } : { text: `line ${input.trialSoFar.length + 1}` });
  const worst = { ...c('weak', 40), recent: [{ title: 'A clip' }] }, best = c('star', 100), list = [worst, best];
  const t = await city.argue(worst, list, best, 'Ada Lex', say(false));
  assert.deepEqual(t.lines.map((l) => [l.role, l.name]), [['prosecutor', city.PROSECUTOR], ['witness', 'star'], ['defense', 'Ada Lex'], ['witness', 'Scout'], ['prosecutor', city.PROSECUTOR], ['defense', 'Ada Lex']]);
  assert.equal(t.lines[5].text, 'line 6');
  assert.equal(t.accused, 'weak');
  const facts = city.factsOf(worst, list);
  assert.deepEqual(await city.ruling(t, facts, undefined, say(false)), { guilty: false, sentence: '', text: 'Rules stand.' }); // a good defense wins
  assert.equal((await city.ruling(t, facts, undefined, say(true, 'jail'))).sentence, 'jail'); // close to the others: 2 days in jail
  assert.equal((await city.ruling(t, facts, true, say(false))).guilty, true); // your vote decides, whatever the judge thinks
  assert.equal((await city.ruling(t, facts, false, say(true))).guilty, false);
  const alone = await city.argue(worst, [worst], null, null, say(true));
  assert.equal(alone.defender, 'weak'); // no lawyer: it defends itself
  assert.equal(alone.lines.filter((l) => l.role === 'witness').length, 1); // nobody better to testify: only Scout
  const awful = await city.argue(c('awful', 10), list, best, 'Ada Lex', say(false));
  assert.equal(awful.forced, true);
  assert.deepEqual(await city.ruling(awful, facts, undefined, say(false, 'jail')), { guilty: true, sentence: 'rebirth', text: 'Rules stand.' }); // under 15% of the best: guilty by law, a new life
});

test('a lawsuit: the pair with the same topics, the one with more views sues; damages never more than the wallet', async () => {
  const x = (id, views, titles) => ({ ...c(id, views), niche: ['space facts'], recent: titles.map((title) => ({ title })) });
  const big = x('big', 500, ['Mars rover finds water', 'Jupiter storm explained']), copy = x('copy', 100, ['Mars rover water news', 'Jupiter storm facts']), other = { ...c('cook', 50), niche: ['cooking'], recent: [{ title: 'Pasta tonight' }] };
  const pair = city.suitPair([copy, other, big]);
  assert.equal(pair.plaintiff.id, 'big');
  assert.equal(pair.defendant.id, 'copy');
  assert.equal(city.suitPair([big, other]), null);
  const think = async (g) => (g.schema.shape.liable ? { liable: true, damages: 999, reason: 'Copied.' } : { text: 'I object.' });
  const r = await city.lawsuit([copy, other, big], { copy: 40 }, think);
  assert.equal(r.damages, 40); // all it has, not 999
  assert.deepEqual(r.lines.map((l) => l.role), ['plaintiff', 'defense', 'judge']);
});

test('the market: an account keeps a lawyer fee; the crown buys an extra video, the rest one thing for home', () => {
  const m = (coins, items = []) => ({ wallets: { a: coins }, items: { a: items } }), acc = { ...c('a', 10), source: 'outlier' };
  assert.equal(city.wish(acc, m(city.LAWYER + 29), null), null);
  assert.equal(city.wish(acc, m(city.LAWYER + 30), null), 'garden');
  assert.equal(city.wish(acc, m(city.LAWYER + 60), 'a'), 'extra');
  assert.equal(city.wish({ ...acc, source: 'clips' }, m(city.LAWYER + 60), 'a'), 'garden'); // clips from the Shorts page cannot be made by hand
  assert.equal(city.wish(acc, m(city.LAWYER + 50, ['garden']), null), 'pet');
});

test('an election: candidates vote for themselves, the AI votes the rest, a forgotten voter goes with more views', () => {
  const cands = [c('star', 100), c('mid', 50)], voters = [...cands, c('v1', 1), c('v2', 1), c('v3', 1)];
  assert.deepEqual(city.count(cands, voters, [{ voter: 'v1', vote: 'mid' }, { voter: 'v2', vote: 'mid' }, { voter: 'star', vote: 'mid' }]), { star: 2, mid: 3 });
  assert.deepEqual(city.count(cands, voters, []), { star: 4, mid: 1 });
});
