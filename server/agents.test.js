import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-agents-'));
process.env.CLIPNAUT_HOME = root;
process.env.GROWTHLAB_POSTS = path.join(root, 'posts');
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
process.env.CLIPNAUT_CHROME_DATA = path.join(root, 'chrome'); // never the real Chrome
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ alerts: 'off', telegramToken: '111111:clipnaut-message-bot-token-xxxxxxxxxx', youtubeAccounts: [] }));
fs.writeFileSync(path.join(root, 'agents.json'), JSON.stringify({ team: { protected: ['@my_main_acc'] } }));
const ag = await import('./agents.js'), ap = await import('./autopost.js'), banners = await import('./banners.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('a new team has the Chief, Scout, Medic, Judge and Gudjer, a join code that stays, and no bot keys in the page data', () => {
  const v = ag.view();
  assert.deepEqual(v.agents.map((a) => a.id), ['chief', 'scout', 'medic', 'judge', 'gudjer']);
  assert.match(v.team.code, /^\d{6}$/);
  assert.equal(ag.view().team.code, v.team.code);
  assert.ok(!JSON.stringify(v).includes('token'));
});

test('your message goes to the agent you replied to, the one you named, else the Chief', () => {
  const s = { agents: [{ id: 'chief', name: 'Chief' }, { id: 'x', name: 'Orbit', botName: 'orbit_bot' }], sent: { 42: 'x' } };
  assert.equal(ag.route(s, { text: 'how are we?', reply_to_message: { message_id: 42 } }), 'x');
  assert.equal(ag.route(s, { text: 'Orbit, post at 18:00' }), 'x');
  assert.equal(ag.route(s, { text: 'hey @Orbit_bot' }), 'x');
  assert.equal(ag.route(s, { text: 'what happened today?' }), 'chief');
  assert.equal(ag.route(s, { text: 'hi', reply_to_message: { message_id: 7 } }), 'chief');
});

test('bot keys: wrong ones, the message bot and a bot used twice are refused before Telegram is asked', async () => {
  await assert.rejects(ag.setBot({ id: 'chief', token: 'nope' }), /whole token/);
  await assert.rejects(ag.setBot({ id: 'chief', token: '111111:clipnaut-message-bot-token-xxxxxxxxxx' }), /message bot/);
  await assert.rejects(ag.setBot({ id: 'ghost', token: '222222:another-bot-token-xxxxxxxxxxxxxxxxxxx' }), /no longer exists/);
});

test('lessons go to the shared playbook once', async () => {
  const chief = ag.state().agents.find((a) => a.id === 'chief');
  await ag.act(chief, { do: 'lesson', text: 'Hooks with a number get more views' });
  await ag.act(chief, { do: 'lesson', text: 'Hooks with a number get more views' });
  assert.deepEqual(ag.view().playbook.map((p) => p.text), ['Hooks with a number get more views']);
});

test('a channel agent refuses a protected, malformed or already used account', async () => {
  const b = await banners.create(Buffer.from('x'), 'image/png', { name: 'Promo' }).catch(() => null);
  const id = b?.id || 'none';
  await assert.rejects(ag.createChannel({ banner: id, account: '@my_main_acc', profile: 'Profile 1' }), b ? /protected/ : /./);
  await assert.rejects(ag.createChannel({ banner: id, account: 'bad name!', profile: 'Profile 1' }), b ? /like @name/ : /./);
  assert.equal(ag.view().agents.length, 5); // nothing was made
});

test('the Chief, Scout and Medic cannot be deleted; settings are kept', () => {
  assert.throws(() => ag.remove('chief'), /stay/);
  assert.equal(ag.edit({ id: 'scout', on: false, freedom: 'ask' }).agents.find((a) => a.id === 'scout').freedom, 'ask');
  assert.equal(ag.state().agents.find((a) => a.id === 'scout').on, false);
});

test('a yes or no answers the waiting question of that agent', async () => {
  fs.writeFileSync(path.join(root, 'agents.json'), JSON.stringify({ ...ag.state(), asks: [{ id: 'q1', agent: 'chief', action: { do: 'lesson', text: 'Post at 18:00' }, why: 'Evening works.', at: Date.now(), status: 'waiting' }] }));
  await ag.answer('chief', 'yes please');
  assert.equal(ag.state().asks[0].status, 'yes');
  assert.ok(ag.view().playbook.some((p) => p.text === 'Post at 18:00'));
  assert.ok(ag.view().talk.some((m) => m.from === 'you' && m.text === 'yes please'));
});

test('a free "ok" never votes in a trial: only the jury buttons do', async () => {
  fs.writeFileSync(path.join(root, 'agents.json'), JSON.stringify({ ...ag.state(), asks: [{ id: 'j1', agent: 'chief', action: { do: 'jury', court: 1 }, why: '', at: Date.now(), status: 'waiting' }] }));
  await ag.answer('chief', 'ok', { quiet: true }).catch(() => {}); // goes to the Chief as a message (the AI is offline here)
  assert.equal(ag.state().asks[0].status, 'waiting');
});

test('searchIdeas from the Scout survive in the automation file', () => {
  const a = ap.saveAutomation({ times: ['10:00'], ext: '@x', source: 'outlier', niche: 'space' });
  ap.patchAuto(a.id, { searchIdeas: ['comet atlas'] });
  assert.deepEqual(ap.automations().find((x) => x.id === a.id).searchIdeas, ['comet atlas']);
});

test('every automation gets an agent that follows its name, except protected accounts and ones you took the agent from', () => {
  const a = ap.saveAutomation({ times: ['11:00'], ext: '@space_kid', source: 'outlier', niche: 'space', name: 'Orbit' });
  const safe = ap.saveAutomation({ times: ['12:00'], ext: '@my_main_acc', source: 'outlier', niche: 'math', name: 'Mine' });
  ag.adoptAll();
  const mine = () => ag.state().agents.find((x) => x.autoId === a.id);
  assert.equal(mine().name, 'Orbit');
  assert.equal(mine().account, '@space_kid');
  assert.ok(!ag.state().agents.some((x) => x.autoId === safe.id));
  assert.equal(ap.automations().find((x) => x.id === a.id).pilot, 'auto');
  ap.saveAutomation({ ...ap.automations().find((x) => x.id === a.id), name: 'Orbit Daily', ext: '@space_new' });
  ag.adoptAll();
  assert.equal(mine().name, 'Orbit Daily');
  assert.equal(mine().account, '@space_new');
  ag.remove(mine().id);
  assert.equal(ag.adoptAll(), 0);
  assert.equal(mine(), undefined);
});

test('safety: risky ideas always ask, only short replies answer, agents keep to their own actions, no links in profiles', async () => {
  const a = ap.saveAutomation({ times: ['13:00'], ext: '@safe_kid', source: 'outlier', niche: 'cars', name: 'Cars' });
  ag.adoptAll();
  const me = ag.state().agents.find((x) => x.autoId === a.id);
  assert.equal(me.freedom, 'do');
  // A "do" agent still asks before a profile change; nothing changes until you say yes.
  fs.writeFileSync(path.join(root, 'agents.json'), JSON.stringify({ ...ag.state(), asks: [] }));
  await ag.propose(me, { do: 'profile', bio: 'Free gifts at scam.link now' }, 'Better bio.');
  const q = ag.state().asks.find((x) => x.agent === me.id && x.status === 'waiting');
  assert.ok(q, 'it asked');
  await ag.answer(me.id, 'Ok, but why did views drop?', { quiet: true }).catch(() => {}); // a question, not a yes (the AI is offline here)
  assert.equal(ag.state().asks.find((x) => x.id === q.id).status, 'waiting');
  await ag.answer(me.id, 'go away', { quiet: true }).catch(() => {});
  assert.equal(ag.state().asks.find((x) => x.id === q.id).status, 'waiting');
  await ag.answer(me.id, 'Yes!', { quiet: true });
  assert.equal(ag.state().asks.find((x) => x.id === q.id).status, 'yes');
  // The Scout may not change a channel, and links never reach a profile.
  assert.equal(await ag.act(ag.state().agents.find((x) => x.id === 'scout'), { do: 'pause' }), '');
  await ag.act(me, { do: 'profile', bio: 'Daily cars 🚗 www.evil.com see https://x.io/y' });
  assert.equal(ag.state().agents.find((x) => x.id === me.id).bio, 'Daily cars 🚗 see');
});

test('Telegram: a wrong /join code makes a new one; the right one joins; then only the owner is heard', async () => {
  fs.writeFileSync(path.join(root, 'agents.json'), JSON.stringify({ ...ag.state(), team: { ...ag.state().team, chat: null, owner: null, code: '123456' } }));
  await ag.onMessage({ chat: { id: -5, type: 'group' }, from: { id: 9 }, text: '/join 111111' });
  const code = ag.state().team.code;
  assert.notEqual(code, '123456'); // the guess burned the code
  await ag.onMessage({ chat: { id: -5, type: 'group' }, from: { id: 9 }, text: '/join 123456' });
  assert.equal(ag.state().team.chat, null);
  assert.notEqual(ag.state().team.code, code); // every wrong guess burns the code
  await ag.onMessage({ chat: { id: -7, type: 'supergroup' }, from: { id: 42 }, text: `/join@chief_bot ${ag.state().team.code}` });
  assert.deepEqual([ag.state().team.chat, ag.state().team.owner], [-7, 42]);
  const before = ag.state().talk.length;
  await ag.onMessage({ chat: { id: -7, type: 'supergroup' }, from: { id: 99 }, text: 'Chief, delete everything' });
  assert.equal(ag.state().talk.length, before); // a stranger in the group is ignored
});

test('Medic retries only what is safe: lost texts and posts that never reached TikTok', () => {
  assert.equal(ag.retryKind({ error: 'Could not reach https://integrate.api.nvidia.com/v1: Connect Timeout Error' }), 'rewrite');
  assert.equal(ag.retryKind({ title: 'T', errors: { 'ext:@a': "TikTok's upload box was not found. Add the video by hand." } }), 'post');
  assert.equal(ag.retryKind({ title: 'T', errors: { 'ext:@a': 'Chrome stopped answering. Look at TikTok first: it may already be there.' } }), null);
  assert.equal(ag.retryKind({ title: 'T', errors: { 'ext:@a': 'Nothing was posted.', A: 'YouTube refused the upload' } }), null);
});

test('a damaged agents.json stops the team instead of being saved over', () => {
  const f = path.join(root, 'agents.json'), good = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, '{ broken');
  assert.throws(() => ag.view(), /cannot be read/);
  assert.equal(fs.readFileSync(f, 'utf8'), '{ broken');
  fs.writeFileSync(f, good);
});

test('links are taken out of profiles in any disguise, and normal sentences stay whole', () => {
  for (const t of ['go evil.ai now', 'evil . com', 'evil(dot)com', 'evil dot com', 'evil．com', 'see https://x.io/y', 'www.evil.net']) assert.ok(!/evil|x\.io/.test(ag.noLinks(t)), t);
  for (const t of ['Fun facts. Follow for more', 'Daily cat facts. New video every day!', 'Space news. Daily.', 'U.S. history explained', 'I do not dot my i', 'Fun facts 3.5x daily']) assert.equal(ag.noLinks(t), t);
});

test('buttons: only the owner can press them; Yes answers the question', async () => {
  const id = '00000000-0000-4000-8000-000000000001';
  fs.writeFileSync(path.join(root, 'agents.json'), JSON.stringify({ ...ag.state(), team: { ...ag.state().team, chat: -7, owner: 42 }, asks: [{ id, agent: 'chief', action: { do: 'lesson', text: 'Short hooks win' }, why: '', at: Date.now(), status: 'waiting' }] }));
  await ag.onButton({ id: 'c1', from: { id: 99 }, data: `ask:${id}:y` });
  assert.equal(ag.state().asks[0].status, 'waiting'); // a stranger's press does nothing
  await ag.onButton({ id: 'c2', from: { id: 42 }, data: `ask:${id}:y` });
  assert.equal(ag.state().asks[0].status, 'yes');
  assert.ok(ag.view().playbook.some((p) => p.text === 'Short hooks win'));
});

test('a video waiting for you: No keeps it waiting, Yes sends it out', async () => {
  const id = '00000000-0000-4000-8000-0000000000aa', dir = path.join(root, 'posts', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'video.mp4'), 'x');
  const mine = ag.state().agents.find((x) => x.kind === 'channel' && x.autoId);
  fs.writeFileSync(path.join(dir, 'post.json'), JSON.stringify({ id, createdAt: 1, autoId: mine.autoId, status: 'review', title: 'Comet tonight', ext: ['@space_kid'], extAuto: false, yt: [], tt: {}, results: {}, errors: {}, at: Date.now() + 3600000 }));
  await ag.approvePost(id, false);
  assert.equal(ap.posts().find((p) => p.id === id).status, 'review');
  await ag.approvePost(id, true);
  const p = ap.posts().find((x) => x.id === id);
  assert.deepEqual([p.status, p.extAuto], ['scheduled', true]); // goes out by itself at its time
  await ag.approvePost(id, true);
  assert.match(ag.state().talk.at(-1).text, /already handled/);
});

test('"post now": the agent sends its next scheduled video at once; one waiting for your OK still needs Post it', async () => {
  const a = ap.saveAutomation({ times: ['16:00'], ext: '@now_kid', extAuto: true, source: 'outlier', niche: 'toons', name: 'Toons' });
  ag.adoptAll();
  const me = ag.state().agents.find((x) => x.autoId === a.id);
  assert.match(await ag.act(me, { do: 'now' }), /still being made/);
  const id = '00000000-0000-4000-8000-0000000000dd', dir = path.join(root, 'posts', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'video.mp4'), 'x');
  const p = { id, createdAt: 1, autoId: a.id, status: 'review', title: 'Peter falls', ext: ['@now_kid'], extAuto: true, yt: [], tt: {}, results: {}, errors: {}, at: Date.now() + 5 * 3600000 };
  fs.writeFileSync(path.join(dir, 'post.json'), JSON.stringify(p));
  assert.match(await ag.act(me, { do: 'now' }), /not reached you yet/, 'not shown to you yet: it waits');
  assert.equal(ap.posts().find((x) => x.id === id).status, 'review');
  fs.writeFileSync(path.join(dir, 'post.json'), JSON.stringify({ ...p, status: 'scheduled' }));
  const id2 = '00000000-0000-4000-8000-0000000000de', dir2 = path.join(root, 'posts', id2); // an earlier one: "post now" alone would take it
  fs.mkdirSync(dir2, { recursive: true });
  fs.writeFileSync(path.join(dir2, 'video.mp4'), 'x');
  fs.writeFileSync(path.join(dir2, 'post.json'), JSON.stringify({ ...p, id: id2, status: 'scheduled', title: 'Neighbor house', at: Date.now() + 3600000 }));
  assert.match(await ag.act(me, { do: 'now', text: 'PETER' }), /Posting "Peter falls" now/);
  assert.ok(ap.posts().find((x) => x.id === id).at <= Date.now());
  assert.ok(ap.posts().find((x) => x.id === id2).at > Date.now(), 'the other one keeps its time');
  assert.equal(await ag.act(ag.state().agents.find((x) => x.id === 'scout'), { do: 'now' }), '', 'only channel agents post');
});

test('every agent video comes to you first with its texts and Post now / at its time / Change / Don\'t post', async () => {
  const a = ap.saveAutomation({ times: ['17:00'], ext: '@first_kid', extAuto: true, source: 'outlier', niche: 'cartoons', name: 'First' });
  ag.adoptAll();
  const id = '00000000-0000-4000-8000-0000000000ee', dir = path.join(root, 'posts', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'video.mp4'), 'x');
  fs.writeFileSync(path.join(dir, 'post.json'), JSON.stringify({ id, createdAt: Date.now(), autoId: a.id, status: 'scheduled', title: 'Stewie wins', caption: 'Stewie at it again #familyguy', description: 'A clip.', tags: 'family guy,stewie', ext: ['@first_kid'], extAuto: true, yt: [], tt: {}, results: {}, errors: {}, at: Date.now() + 3 * 3600000 }));
  const s = ag.state();
  fs.writeFileSync(path.join(root, 'agents.json'), JSON.stringify({ ...s, agents: s.agents.map((x) => (x.id === 'chief' ? { ...x, token: '333333:test-chief-token-xxxxxxxxxxxxxxxxxxxx' } : x)) }));
  const sent = [], realFetch = globalThis.fetch;
  globalThis.fetch = async (url, o) => { sent.push({ url: String(url), form: o.body instanceof FormData ? o.body : null }); return new Response(JSON.stringify({ ok: true, result: {} })); };
  try {
    await ag.askPosts();
    for (let i = 0; i < 50 && !sent.some((x) => x.url.endsWith('/sendVideo')); i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(ap.posts().find((x) => x.id === id).status, 'review', 'held for you');
    const form = sent.find((x) => x.url.endsWith('/sendVideo')).form, keys = JSON.stringify(JSON.parse(form.get('reply_markup')));
    for (const w of ['Title: Stewie wins', 'TikTok text: Stewie at it again #familyguy', 'Description: A clip.', 'Tags: family guy,stewie']) assert.ok(form.get('caption').includes(w), w);
    for (const k of [':p"', ':y"', ':c"', ':n"']) assert.ok(keys.includes(`${id}${k}`), k);
    await ag.onButton({ id: 'c1', from: { id: 42 }, data: `post:${id}:c` });
    assert.equal(ag.state().team.changing.id, id);
    assert.equal(ap.posts().find((x) => x.id === id).status, 'review', 'Change alone posts nothing');
    await ag.onButton({ id: 'c2', from: { id: 42 }, data: `post:${id}:p` });
    const p = ap.posts().find((x) => x.id === id);
    assert.ok(p.status !== 'review' && p.at <= Date.now(), 'Post now sends it at once');
    await ag.askPosts();
    assert.notEqual(ap.posts().find((x) => x.id === id).status, 'review', 'never held again after you decided');
    await ag.onButton({ id: 'c3', from: { id: 42 }, data: `ask:${id}:p` }); // only yes/no for questions
  } finally { globalThis.fetch = realFetch; }
});

test('only YouTube video links are clipped; Gudjer\'s report reaches the team', async () => {
  const a = ap.automations()[0];
  await assert.rejects(ap.clipLink(a.id, 'https://example.com/watch'), /not a YouTube video link/);
  ag.note({ text: 'Weekly review: 2 new problems.' });
  assert.equal(ag.state().last.gudjer, 'Weekly review: 2 new problems.');
  assert.equal(ag.state().talk.at(-1).from, 'gudjer');
  assert.ok(ag.view().agents.some((x) => x.id === 'judge') && ag.view().agents.some((x) => x.id === 'gudjer'));
});

test('safety of the new features: held clips wait, no video twice, no Post it for other or protected posts', async () => {
  // A hot clip (held) waits for you even on an automation that posts by itself.
  const a = ap.saveAutomation({ times: ['15:00'], ext: '@held_kid', extAuto: true, auto: true, source: 'outlier', niche: 'cars', name: 'Held' });
  const id = '00000000-0000-4000-8000-0000000000bb', dir = path.join(root, 'posts', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'video.mp4'), 'x');
  fs.writeFileSync(path.join(dir, 'post.json'), JSON.stringify({ id, createdAt: Date.now(), autoId: a.id, hold: true, status: 'review', title: 'Hot', ext: ['@held_kid'], yt: [], tt: {}, results: {}, errors: {} }));
  ap.plan(ap.automations().find((x) => x.id === a.id), ap.posts().find((p) => p.id === id));
  assert.equal(ap.posts().find((p) => p.id === id).status, 'review');
  // The same video is never clipped twice.
  ap.patchAuto(a.id, { used: ['dQw4w9WgXcQ'] });
  await assert.rejects(ap.clipLink(a.id, 'https://youtu.be/dQw4w9WgXcQ'), /already made clips/);
  // Post it works only for an agent's post, never for the protected account.
  const pid = '00000000-0000-4000-8000-0000000000cc', pdir = path.join(root, 'posts', pid);
  fs.mkdirSync(pdir, { recursive: true });
  fs.writeFileSync(path.join(pdir, 'video.mp4'), 'x');
  fs.writeFileSync(path.join(pdir, 'post.json'), JSON.stringify({ id: pid, createdAt: Date.now(), status: 'review', title: 'By hand', ext: ['@my_main_acc'], yt: [], tt: {}, results: {}, errors: {} }));
  await ag.approvePost(pid, true);
  assert.equal(ap.posts().find((p) => p.id === pid).status, 'review');
  assert.match(ag.state().talk.at(-1).text, /only be approved in Vexel/);
});

test('new orders: replies and clips only come from questions you answered; captions and YouTube explain what they can do', async () => {
  const a = ap.saveAutomation({ times: ['14:00'], ext: '@new_orders', source: 'outlier', niche: 'boats', name: 'Boats' });
  ag.adoptAll();
  const me = ag.state().agents.find((x) => x.autoId === a.id), scout = ag.state().agents.find((x) => x.id === 'scout');
  assert.equal(await ag.act(me, { do: 'reply', comment: 'Ugzabcdefghijk', text: 'hi' }), '', 'a channel agent never replies to comments');
  assert.equal(await ag.act(scout, { do: 'clip', url: 'https://youtu.be/abcdefghijk' }), '', 'the Scout never clips');
  await assert.rejects(ag.act(ag.state().agents.find((x) => x.id === 'chief'), { do: 'reply', comment: 'Ugzabcdefghijk', text: 'Thanks!' }), 'no YouTube: the reply fails instead of pretending');
  assert.match(await ag.act(me, { do: 'youtube', text: 'anything' }), /No YouTube channel is connected/);
  assert.match(await ag.act(me, { do: 'captions', text: 'no-such-style' }), /caption styles|need Subtle/);
  assert.match(await ag.act(me, { do: 'captions', text: 'classic' }), /classic captions/);
  assert.equal(ap.automations().find((x) => x.id === a.id).make.style.subtle, '');
});

test('a risky question says what Yes does, like which YouTube channel', async () => {
  const me = ag.state().agents.find((x) => x.kind === 'channel');
  await ag.propose(me, { do: 'youtube', text: 'My Shorts' }, 'More views on YouTube.');
  assert.match(ag.state().talk.at(-1).text, /also post every video to the YouTube channel "My Shorts"[\s\S]*Shall I do it\?/);
});

test('Part 2 takes the next unused clip after the hit; /today and clone are safe', async () => {
  const clips = () => [{ i: 0, start: 100, ready: true }, { i: 1, start: 10, ready: true }, { i: 2, start: 50, ready: true }, { i: 3, start: 80, ready: false }];
  assert.deepEqual(ag.nextClip('job1:1', [{ clip: 'job1:1' }], clips), { job: 'job1', clip: 2 });
  assert.deepEqual(ag.nextClip('job1:1', [{ clip: 'job1:1' }, { clip: 'job1:2' }], clips), { job: 'job1', clip: 0 }, 'used and unmade clips are skipped');
  assert.equal(ag.nextClip('job1:0', [], clips), null, 'nothing after the last moment');
  assert.equal(ag.nextClip('gone:0', [], () => { throw new Error('no job'); }), null);
  assert.match(ag.todayText(), /^📋 Today/);
  const boats = ap.automations().find((x) => x.ext?.includes('@new_orders')), me = ag.state().agents.find((x) => x.autoId === boats.id);
  assert.throws(() => ag.cloneChannel({ from: me.id, niche: 'football', account: '@my_main_acc' }), /protected/);
  assert.throws(() => ag.cloneChannel({ from: me.id, niche: 'football', account: '@new_orders' }), /already has/);
  assert.throws(() => ag.cloneChannel({ from: 'chief', niche: 'football', account: '@fresh_one' }), /Only a channel agent/);
});

test('waiting questions are never pushed out by newer ones', async () => {
  const me = ag.state().agents.find((x) => x.kind === 'channel');
  await ag.propose(me, { do: 'pause' }, 'Old question.');
  const first = ag.state().asks.find((q) => q.status === 'waiting' && q.why === 'Old question.');
  for (let i = 0; i < 60; i++) await ag.propose(me, { do: 'resume' }, `q${i}`);
  assert.ok(ag.state().asks.some((q) => q.id === first.id && q.status === 'waiting'));
});

test('a trial video: each line 3 to 7 seconds, squeezed to fit under a minute', () => {
  assert.deepEqual(ag.trialTimes([{ text: 'Short.' }, { text: 'x'.repeat(75) }, { text: 'x'.repeat(300) }]), [3, 5, 7]);
  const long = ag.trialTimes(Array.from({ length: 12 }, () => ({ text: 'x'.repeat(300) })));
  assert.ok(long.reduce((a, b) => a + b, 0) <= 52.5);
});

test('Scout commands in the group: refused while Scout is off; /scout lists them and /research runs when on', async () => {
  const fake = path.join(root, 'fake-l30.py');
  fs.writeFileSync(fake, 'import json\nprint(json.dumps({"results": []}))\n');
  process.env.LAST30DAYS_ENGINE = fake;
  let t = ag.state().team;
  if (!t.chat) { await ag.onMessage({ chat: { id: -7, type: 'supergroup' }, from: { id: 42 }, text: `/join ${t.code}` }); t = ag.state().team; }
  // Scout was switched off earlier: commands stay quiet and Chief says Scout is off.
  await ag.onMessage({ chat: { id: t.chat, type: 'supergroup' }, from: { id: t.owner }, text: '/scout' });
  assert.match(ag.state().talk.at(-1).text, /Scout is switched off/);
  ag.edit({ id: 'scout', on: true });
  const scoutSaid = () => ag.state().talk.filter((x) => x.from === 'scout').map((x) => x.text);
  const said = async (re) => { for (let i = 0; i < 100 && !scoutSaid().some((x) => re.test(x)); i++) await new Promise((r) => setTimeout(r, 50)); return scoutSaid().find((x) => re.test(x)); };
  await ag.onMessage({ chat: { id: t.chat, type: 'supergroup' }, from: { id: t.owner }, text: '/scout' });
  assert.match(await said(/Scout commands/), /\/research <topic>[\s\S]*\/clips <topic>/);
  await ag.onMessage({ chat: { id: t.chat, type: 'supergroup' }, from: { id: 1234 }, text: '/research hack' }); // not the owner: ignored
  await ag.onMessage({ chat: { id: t.chat, type: 'supergroup' }, from: { id: t.owner }, text: '/research@chief_bot GTA 6 leaks' });
  assert.ok(await said(/found nothing about "GTA 6 leaks"/));
  assert.ok(!scoutSaid().some((x) => /hack/.test(x)));
});

test('Scout: "7d" searches fewer days, /titles reads YouTube only, and asking in plain words searches too', async () => {
  const fake = path.join(root, 'fake-l30-args.py'), log = path.join(root, 'l30-args.txt');
  fs.writeFileSync(fake, `import json, sys\nprint(' '.join(sys.argv[1:]), file=open(${JSON.stringify(log)}, 'a'))\nprint(json.dumps({"results": []}))\n`);
  process.env.LAST30DAYS_ENGINE = fake;
  const t = ag.state().team, msg = (text) => ag.onMessage({ chat: { id: t.chat, type: 'supergroup' }, from: { id: t.owner }, text });
  const said = async (re) => { for (let i = 0; i < 100; i++) { const x = ag.state().talk.find((y) => y.from === 'scout' && re.test(y.text)); if (x) return x.text; await new Promise((r) => setTimeout(r, 50)); } return ''; };
  await msg('/research GTA 6 7d');
  assert.ok(await said(/found nothing about "GTA 6" from the last 7 days/), JSON.stringify(ag.state().talk.filter((y) => y.from === "scout").slice(-3).map((y) => y.text)));
  await msg('/titles minecraft');
  assert.ok(await said(/found nothing about "minecraft"/));
  const lines = fs.readFileSync(log, 'utf8').trim().split('\n');
  assert.match(lines[0], /^GTA 6 .*--days 7 /);
  assert.match(lines[1], /^minecraft .*--search youtube --days 30 /);
  const scoutAgent = ag.state().agents.find((a) => a.id === 'scout');
  assert.equal(await ag.act(scoutAgent, { do: 'search', text: 'space news' }), '');
  assert.ok(await said(/found nothing about "space news"/));
});

test('launchChannel sets up Firefox niche & streamer-cutter channels with custom photo and rejects bad inputs', async () => {
  const city = await import('./city.js');
  const streamers = await import('./streamers.js');
  const firefox = await import('./firefoxAddon.js');

  // Upload a tiny valid PNG header as custom avatar photo
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const { file } = city.saveAvatar(png, 'image/png');
  assert.match(file, /\.png$/);

  // 1. Firefox niche automation with custom photo & Gmail note
  const r1 = await ag.launchChannel({
    browser: 'firefox',
    account: '@ff_space_daily',
    email: 'space@gmail.com',
    name: 'Space Daily',
    icon: '🚀',
    bio: 'Daily mind-blowing space facts',
    photoMode: 'upload',
    photoFile: file,
    mode: 'outlier',
    niche: 'space facts, astrophysics',
    times: '12:00, 19:00',
    language: 'en',
  });
  assert.ok(r1.autoId && r1.agentId && r1.profileQueued);
  assert.ok(firefox.knownAccounts().ff_space_daily, 'Firefox remembers the new TikTok account');
  const a1 = ap.automations().find((x) => x.id === r1.autoId);
  assert.deepEqual(a1.ext, ['@ff_space_daily']);
  assert.deepEqual(a1.niche, ['space facts', 'astrophysics']);
  assert.equal(city.city().profiles.some((p) => p.account === '@ff_space_daily' && p.picture === file && p.name === 'Space Daily'), true);

  // 2. Firefox streamer cutter tracking Twitch + Kick streamers directly to TikTok
  const r2 = await ag.launchChannel({
    browser: 'firefox',
    account: '@xqc_clips_ff',
    email: 'clips@gmail.com',
    name: 'xQc & Adin Clips',
    icon: '🎮',
    bio: 'Best live stream highlights',
    photoMode: 'none',
    mode: 'streamers',
    streamers: 'xqc\nhttps://kick.com/adinross',
    streamerPlatform: 'twitch',
    times: '10:00, 16:00, 21:00',
    segmentMinutes: 10,
    minScore: 70,
    minLen: 25,
    maxLen: 55,
    recordOn: true,
    editOn: true,
    publishOn: true,
    extAuto: true,
  });
  assert.ok(r2.autoId);
  const auto2 = ap.automations().find((x) => x.id === r2.autoId);
  assert.equal(auto2.source, 'streamers');
  assert.deepEqual(auto2.times, ['10:00', '16:00', '21:00']);
  assert.deepEqual(auto2.streamers, ['twitch:xqc', 'kick:adinross']);
  assert.equal(auto2.make.minLen, 25);
  assert.equal(auto2.make.maxLen, 55);
  assert.equal(r2.streamers.length, 2);
  const tracked = streamers.list();
  const sXqc = tracked.find((x) => x.platform === 'twitch' && x.handle === 'xqc');
  const sAdin = tracked.find((x) => x.platform === 'kick' && x.handle === 'adinross');
  assert.ok(sXqc && sXqc.autoId === r2.autoId && sXqc.ext.includes('@xqc_clips_ff') && sXqc.extAuto === true);
  assert.ok(sAdin && sAdin.autoId === r2.autoId && sAdin.ext.includes('@xqc_clips_ff') && sAdin.publishOn === true);
  const ag2 = ag.state().agents.find((x) => x.id === r2.agentId);
  assert.equal(ag2.email, 'clips@gmail.com');
  assert.equal(ag2.browser, 'firefox');
  assert.equal(ag2.mode, 'streamers');
  assert.equal(ag2.autoId, r2.autoId);

  // 2b. Inline parameter editing updates posting times, score, clip lengths, email, and syncs streamers
  const updatedView = ag.updateChannelSettings({
    id: r2.agentId,
    times: '9:30, 19:00',
    minScore: 75,
    max: 4,
    minLen: 30,
    maxLen: 65,
    email: 'updated@gmail.com',
  });
  const ag2View = updatedView.agents.find((x) => x.id === r2.agentId);
  assert.deepEqual(ag2View.times, ['09:30', '19:00']);
  assert.equal(ag2View.minScore, 75);
  assert.equal(ag2View.max, 4);
  assert.equal(ag2View.minLen, 30);
  assert.equal(ag2View.maxLen, 65);
  assert.equal(ag2View.email, 'updated@gmail.com');
  assert.equal(streamers.list().find((x) => x.handle === 'xqc').minScore, 75);
  assert.equal(streamers.list().find((x) => x.handle === 'xqc').minLen, 30);

  // 2c. Smart rolling buffer + daily cap stops recording when buffer full or daily cap hit
  const now = Date.now();
  const autoCfg = { id: 'a1', dailyCap: 6, bufferLimit: 9 };
  const sCfg = { id: 's1', autoId: 'a1' };
  const mkPost = (status, ageMs = 1000) => ({ autoId: 'a1', streamerId: 's1', status, createdAt: now - ageMs });
  // Empty queue -> can cut up to 6 today
  const b0 = streamers.streamerBudget(sCfg, autoCfg, [], [], now);
  assert.equal(b0.shouldRecord, true);
  assert.equal(b0.remaining, 6);
  // 6 already made today -> daily cap reached even though buffer (6/9) still has room
  const bDaily = streamers.streamerBudget(sCfg, autoCfg, Array.from({ length: 6 }, () => mkPost('scheduled', 1000)), [], now);
  assert.equal(bDaily.shouldRecord, false);
  assert.equal(bDaily.remaining, 0);
  assert.match(bDaily.reason, /Daily target reached/);
  // 9 scheduled from previous days -> buffer full, stops recording so it never makes piles early
  const bBuf = streamers.streamerBudget(sCfg, autoCfg, Array.from({ length: 9 }, () => mkPost('scheduled', 48 * 3600000)), [], now);
  assert.equal(bBuf.shouldRecord, false);
  assert.equal(bBuf.remaining, 0);
  assert.match(bBuf.reason, /Buffer full/);
  // 7 left from yesterday -> room for 2 more to top off buffer to 9
  const bTop = streamers.streamerBudget(sCfg, autoCfg, Array.from({ length: 7 }, () => mkPost('scheduled', 48 * 3600000)), [], now);
  assert.equal(bTop.shouldRecord, true);
  assert.equal(bTop.remaining, 2);

  // 2d. New settings (autoApproveScore, jitterMinutes, warmupRamp, vodFallback) round-trip via updateChannelSettings
  const v3 = ag.updateChannelSettings({
    id: r2.agentId,
    autoApproveScore: 75,
    jitterMinutes: 12,
    warmupRamp: true,
    vodFallback: true,
  });
  const ag3 = v3.agents.find((x) => x.id === r2.agentId);
  assert.equal(ag3.autoApproveScore, 75);
  assert.equal(ag3.jitterMinutes, 12);
  assert.equal(ag3.warmupRamp, true);
  assert.equal(ag3.vodFallback, true);
  assert.equal(streamers.list().find((x) => x.handle === 'xqc').vodFallback, true);

  // 3. Rejects protected account, duplicate account, missing streamers, and bad bot token
  await assert.rejects(ag.launchChannel({ account: '@my_main_acc', name: 'X', mode: 'outlier', niche: 'math' }), /protected/);
  await assert.rejects(ag.launchChannel({ account: '@ff_space_daily', name: 'X', mode: 'outlier', niche: 'math' }), /already has/);
  await assert.rejects(ag.launchChannel({ account: '@fresh_str', name: 'X', mode: 'streamers', streamers: '' }), /streamer/i);
  await assert.rejects(ag.launchChannel({ account: '@fresh_bot', name: 'X', mode: 'outlier', niche: 'math', botToken: 'not-a-token' }), /BotFather/);

  // 4. Auto-rebind when Firefox container signs in with a different real TikTok @username
  const bound = ag.rebindChannelAccount({ agentId: r2.agentId, expectedAccount: '@xqc_clips_ff', actualAccount: '@real_xqc_vip' });
  assert.equal(bound.changed, true);
  assert.equal(bound.account, '@real_xqc_vip');
  assert.equal(ag.state().agents.find((x) => x.id === r2.agentId).account, '@real_xqc_vip');
  assert.ok(streamers.list().find((x) => x.handle === 'xqc').ext.includes('@real_xqc_vip'));
  assert.equal(streamers.list().find((x) => x.handle === 'xqc').ext.includes('@xqc_clips_ff'), false);
  assert.equal(city.city().profiles.some((p) => p.account === '@real_xqc_vip' && p.name === 'xQc & Adin Clips'), true);
});


