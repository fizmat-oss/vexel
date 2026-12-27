// Official Telegram Bot API Brand Sync for Vexel:
// Renames every configured bot's display name, short/full descriptions, commands, and attempts avatar sync,
// plus updates the Agent Team Group title ("Vexel HQ"), description, and group logo photo!
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND } from '../shared/brand.js';
import { getSettings } from './settings.js';
import * as agents from './agents.js';
import * as remote from './remote.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const AVATAR_PATH = path.join(ROOT, 'public', 'icons', 'vexel-avatar.png');

async function tgJson(token, method, body = {}) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25000),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(j.description || `HTTP ${r.status}`);
  return j.result;
}

async function tgPhoto(token, method, fields, filePath, fieldName = 'photo') {
  if (!fs.existsSync(filePath)) throw new Error('Vexel avatar PNG missing');
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  const bytes = fs.readFileSync(filePath);
  form.append(fieldName, new Blob([bytes], { type: 'image/png' }), 'vexel-logo.png');
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(j.description || `HTTP ${r.status}`);
  return j.result;
}

export function botBrandDisplayName(agent) {
  const raw = String(agent?.name || 'Agent').trim();
  if (/^vexel\b/i.test(raw)) return raw.slice(0, 64);
  if (['chief', 'research', 'health', 'judge', 'critic'].includes(agent?.kind)) {
    return `${BRAND.name} ${raw}`.slice(0, 64);
  }
  return `${BRAND.name} · ${raw}`.slice(0, 64);
}

async function syncSingleBot({ label, token, displayName, shortDesc, desc, commands, avatarPath = AVATAR_PATH }) {
  const report = { label, displayName, nameOk: false, descOk: false, photoOk: false, notes: [] };
  try {
    await tgJson(token, 'setMyName', { name: displayName });
    report.nameOk = true;
  } catch (e) { report.notes.push(`name: ${e.message}`); }

  try {
    await tgJson(token, 'setMyShortDescription', { short_description: shortDesc.slice(0, 120) });
    await tgJson(token, 'setMyDescription', { description: desc.slice(0, 512) });
    report.descOk = true;
  } catch (e) { report.notes.push(`desc: ${e.message}`); }

  if (commands?.length) {
    await tgJson(token, 'setMyCommands', { commands }).catch((e) => report.notes.push(`commands: ${e.message}`));
  }

  // Bot API 9.4+ supports setMyProfilePhoto with attach://<file>; try cleanly without failing the sync
  if (fs.existsSync(avatarPath)) {
    try {
      await tgPhoto(token, 'setMyProfilePhoto', { photo: { type: 'static', photo: 'attach://vexel_avatar' } }, avatarPath, 'vexel_avatar');
      report.photoOk = true;
    } catch (e) {
      report.notes.push(`avatar: ${e.message}`);
    }
  }
  return report;
}

export async function syncTelegramBrand({ announce = false, groupTitle = BRAND.groupTitle } = {}) {
  const settings = getSettings();
  const agState = agents.state();
  const bots = [];
  const group = { configured: !!agState.team?.chat, titleOk: false, descOk: false, photoOk: false, notes: [] };

  // 1. Sync main Control / Notification Bot (settings.telegramToken)
  if (settings.telegramToken) {
    bots.push(await syncSingleBot({
      label: 'Control Bot',
      token: settings.telegramToken,
      displayName: BRAND.controlBotName,
      shortDesc: `${BRAND.name} AI Creator OS — Phone access, alerts & Daily Pulse.`,
      desc: `Official ${BRAND.name} Control Bot: instant phone remote access, Daily Pulse briefings, ${BRAND.paperName}, and real-time system alerts.`,
      commands: [
        { command: 'status', description: `Live ${BRAND.name} status & upcoming posts` },
        { command: 'link', description: `Get your private ${BRAND.name} phone link` },
      ],
    }));
  }

  // 2. Sync all configured Agent Team bots
  const seenTokens = new Set([settings.telegramToken].filter(Boolean));
  let chiefToken = null;
  for (const a of agState.agents || []) {
    if (!a.token || seenTokens.has(a.token)) continue;
    seenTokens.add(a.token);
    if (a.id === 'chief') chiefToken = a.token;
    const displayName = botBrandDisplayName(a);
    const isCore = ['chief', 'research', 'health', 'judge', 'critic'].includes(a.kind);
    bots.push(await syncSingleBot({
      label: `${a.name} (@${a.botName || a.id})`,
      token: a.token,
      displayName,
      shortDesc: isCore
        ? `${BRAND.name} AI Crew — ${a.name} agent.`
        : `${BRAND.name} Channel Agent for ${a.account || a.name}.`,
      desc: isCore
        ? `${displayName} inside ${BRAND.groupTitle} (${BRAND.name} AI Creator OS).`
        : `${displayName} — autonomous channel growth & publishing agent powered by ${BRAND.name}.`,
      commands: a.id === 'chief'
        ? [
            { command: 'today', description: "Every channel's week and what needs you" },
            { command: 'pulse', description: `${BRAND.name} Morning Daily Pulse brief` },
            { command: 'scout', description: 'What Vexel Scout can do' },
            { command: 'research', description: 'Scout: what people said about a topic (30 days)' },
            { command: 'trends', description: 'Scout: hot topics for every channel or niche' },
            { command: 'vs', description: 'Scout: compare A vs B' },
            { command: 'titles', description: 'Scout: top-viewed titles this month' },
            { command: 'video', description: 'Scout: research a topic & make an AI short' },
            { command: 'clips', description: 'Scout: clip the hottest YouTube video on a topic' },
          ]
        : undefined,
    }));
  }

  // 3. Sync Telegram Team Group title, description, and Vexel logo photo
  if (agState.team?.chat && chiefToken) {
    try {
      await tgJson(chiefToken, 'setChatTitle', { chat_id: agState.team.chat, title: String(groupTitle || BRAND.groupTitle).slice(0, 128) });
      group.titleOk = true;
    } catch (e) { group.notes.push(`title: ${e.message}`); }

    try {
      await tgJson(chiefToken, 'setChatDescription', { chat_id: agState.team.chat, description: BRAND.groupDescription.slice(0, 255) });
      group.descOk = true;
    } catch (e) { group.notes.push(`desc: ${e.message}`); }

    try {
      await tgPhoto(chiefToken, 'setChatPhoto', { chat_id: String(agState.team.chat) }, AVATAR_PATH, 'photo');
      group.photoOk = true;
    } catch (e) { group.notes.push(`photo: ${e.message}`); }
  }

  if (announce) {
    const msg = `⚡ Welcome to ${BRAND.name} (v2.0)\n\nYour entire studio, AI prompts, agents, and Telegram HQ have been upgraded & rebranded to ${BRAND.name}.\n\nNew inside ${BRAND.name}:\n• Packaging Lab (YouTube Feed Simulator, CV Eye-Tracking Heatmap, Swipe File & Rescue Doctor)\n• Script Coach & Viral Deconstructor + YouTube Upload Kit\n• Niche RPM Explorer & Channel Growth Projections\n• Upgraded Obsidian-Mint UI + 12 Specialized AI Personas`;
    if (agState.team?.chat && chiefToken) {
      await tgJson(chiefToken, 'sendMessage', { chat_id: agState.team.chat, text: msg }).catch(() => {});
    }
    remote.tell(msg);
  }

  return { brand: BRAND.name, groupTitle, bots, group };
}
