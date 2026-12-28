import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-platform-'));
process.env.CLIPNAUT_HOME = root;
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
process.env.VEXEL_PUBLIC_URL = 'https://anna.example.com/';
const { howToInstall } = await import('./ffmpeg.js'), { macVoice } = await import('./voices.js'), { startupFile } = await import('./control.js');
const remote = await import('./remote.js'), { redirectUri } = await import('./youtubeAuth.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('a missing program: the command for this system', () => {
  assert.equal(howToInstall('ffprobe', 'win32'), 'winget install Gyan.FFmpeg');
  assert.equal(howToInstall('ffmpeg', 'darwin'), 'brew install ffmpeg-full');
  assert.equal(howToInstall('ffmpeg', 'linux'), 'sudo apt install ffmpeg');
  assert.match(howToInstall('yt-dlp', 'linux'), /latest\/download\/yt-dlp/);
  assert.equal(howToInstall('say', 'darwin'), '');
});

test('starting at sign-in: one file per system, and odd folder names stay whole', () => {
  const win = startupFile('C:\\Vexel', 'win32', 'C:\\Users\\a', 'C:\\Users\\a\\AppData\\Roaming');
  assert.match(win.file, /Startup\\Vexel\.cmd$/);
  assert.match(win.text, /"C:\\Vexel\\start\.cmd"/);
  const mac = startupFile('/Users/a/R&D/vexel', 'darwin', '/Users/a');
  assert.equal(mac.file, '/Users/a/Library/LaunchAgents/com.vexel.start.plist');
  assert.match(mac.text, /<string>\/Users\/a\/R&amp;D\/vexel\/start\.sh<\/string>/);
  const linux = startupFile('/home/a/my vexel 100%', 'linux', '/home/a');
  assert.equal(linux.file, '/home/a/.config/autostart/vexel.desktop');
  assert.match(linux.text, /Exec=\/bin\/bash "\/home\/a\/my vexel 100%%\/start\.sh"/);
});

test('the Mac voice speaks the language and is not a joke voice', () => {
  const list = 'Albert              en_US    # Hello! My name is Albert.\nBad News            en_US    # Hello!\nSamantha            en_US    # Hello!\nMilena              ru_RU    # Привет!\n';
  assert.equal(macVoice(list, 'en'), 'Samantha');
  assert.equal(macVoice(list, 'ru'), 'Milena');
  assert.equal(macVoice(list, 'hy'), undefined);
});

test('a hosted Vexel uses its own address: always on, no tunnel, and Google comes back to it', () => {
  const s = remote.state();
  assert.deepEqual([s.on, s.hosted, s.url], [true, true, 'https://anna.example.com']);
  assert.equal(s.link, `https://anna.example.com/?key=${remote.key()}`);
  assert.equal(redirectUri({ headers: { host: 'localhost:5173' } }), 'https://anna.example.com/api/youtube/callback');
});

test('new installs use .vexel; an older data folder is never left behind', () => {
  const dataIn = (old) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vexel-home-'));
    if (old) fs.mkdirSync(path.join(home, old));
    const { VEXEL_HOME, CLIPNAUT_HOME, ...env } = process.env;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', `console.log((await import(${JSON.stringify(new URL('./paths.js', import.meta.url).href)})).DATA)`], { env: { ...env, HOME: home, USERPROFILE: home }, encoding: 'utf8' });
    return path.basename(out.trim());
  };
  assert.equal(dataIn(), '.vexel');
  assert.equal(dataIn('.clipnaut'), '.clipnaut');
  assert.equal(dataIn('.vidiq-clone'), '.vidiq-clone');
});
