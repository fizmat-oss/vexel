// Videos over 20 MB: the plain Bot API refuses them, but a bot may fetch up to 2 GB over Telegram's own protocol (MTProto).
// A bot cannot look a group message up by number (it has no access hash), so this connection stays open, sees the videos
// as they arrive, and keeps the latest few until agents.js asks for one. Takes everything as arguments so it can be tried alone.
import fs from 'node:fs';
import bigInt from 'big-integer';
import { TelegramClient, Api } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { NewMessage } from 'telegram/events/index.js';

const G = (globalThis.clipnautBigFile ??= { seen: new Map() });

// Keeps one connection per api id + bot token; safe to call often.
export async function start({ apiId, apiHash, token }) {
  const key = `${apiId}:${token}`;
  if (G.key === key && G.client?.connected) return;
  if (G.starting) return G.starting;
  G.starting = (async () => {
    await G.client?.disconnect().catch(() => {});
    const client = new TelegramClient(new StringSession(''), Number(apiId), String(apiHash), { connectionRetries: 5, autoReconnect: true });
    client.setLogLevel('none');
    await client.start({ botAuthToken: token });
    client.addEventHandler((e) => {
      const m = e.message;
      if (!m?.media || !(m.video || m.document)) return;
      G.seen.set(`${m.chatId}:${m.id}`, m);
      for (const k of [...G.seen.keys()].slice(0, Math.max(0, G.seen.size - 20))) G.seen.delete(k); // the latest 20 only
    }, new NewMessage({}));
    G.client = client; G.key = key;
  })().finally(() => { G.starting = null; });
  return G.starting;
}

// The video of message messageId in the group (Bot API chat id like -100123…), saved to outFile.
export async function download(creds, chatId, messageId, outFile) {
  await start(creds);
  const key = `${chatId}:${messageId}`;
  let m;
  for (let i = 0; i < 40 && !(m = G.seen.get(key)); i++) await new Promise((r) => setTimeout(r, 500));
  if (!m) throw new Error('Telegram has not shown this video to the bot yet. Send it again.');
  // In pieces, so a Telegram timeout (-503, its servers are busy) costs one piece, not the whole video: it carries on from where it stopped.
  const d = m.document, size = Number(d?.size || 0), part = 512 * 1024;
  if (!d) throw new Error('That message has no video file.');
  const file = new Api.InputDocumentFileLocation({ id: d.id, accessHash: d.accessHash, fileReference: d.fileReference, thumbSize: '' });
  fs.writeFileSync(outFile, '');
  // A piece can also hang forever with no error (it once sat for hours): no data for a minute counts as a timeout.
  const stall = creds.stallMs ?? 60000, retryable = /503|Timeout|FLOOD|RPC_CALL_FAIL|CONNECTION|disconnect/i;
  let done = 0, tries = 0;
  while (!size || done < size) {
    const it = G.client.iterDownload({ file, dcId: d.dcId, offset: bigInt(done), requestSize: part, fileSize: bigInt(size) })[Symbol.asyncIterator]();
    try {
      for (;;) {
        let timer;
        const r = await Promise.race([it.next(), new Promise((_, no) => { timer = setTimeout(() => no(new Error('Timeout: Telegram stopped sending the video')), stall); })])
          .finally(() => clearTimeout(timer));
        if (r.done) break;
        fs.appendFileSync(outFile, r.value); done += r.value.length; tries = 0;
      }
      break;
    } catch (e) {
      it.return?.().catch(() => {});
      if (!retryable.test(String(e.message))) throw e;
      if (++tries > 30) throw new Error(`Telegram kept timing out (${e.message}). Send the video's YouTube link instead, or a video under 20 MB.`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  if (size && done < size) throw new Error('The download stopped early.');
}
