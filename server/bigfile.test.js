import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bigInt from 'big-integer';
import { download } from './bigfile.js';

const G = globalThis.clipnautBigFile, creds = { apiId: 1, apiHash: 'x', token: 't', stallMs: 50 };
const fakeVideo = (size) => ({ document: { id: bigInt(1), accessHash: bigInt(2), fileReference: Buffer.alloc(0), size, dcId: 2 } });

test('a download that hangs with no error starts again from where it stopped', async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bigfile-')), 'video'), calls = [];
  G.key = '1:t'; G.seen.set('-100:5', fakeVideo(6));
  G.client = {
    connected: true,
    iterDownload: ({ offset }) => {
      calls.push(Number(offset));
      return (async function* () {
        if (calls.length === 1) { yield Buffer.from('abc'); await new Promise(() => {}); } // stuck forever
        yield Buffer.from('def');
      })();
    },
  };
  await download(creds, -100, 5, out);
  assert.equal(fs.readFileSync(out, 'utf8'), 'abcdef');
  assert.deepEqual(calls, [0, 3]);
});

test('an error that is not a timeout stops at once', async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bigfile-')), 'video');
  G.seen.set('-100:6', fakeVideo(6));
  G.client = { connected: true, iterDownload: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error('BAD_REQUEST')) }) }) };
  await assert.rejects(download(creds, -100, 6, out), /BAD_REQUEST/); // not a timeout: no retries
});
