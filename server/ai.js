import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { getSettings } from './settings.js';
import * as oa from './openaiCompat.js';
import { buildSystem, buildCoachContext, HOOK_FRAMEWORKS, UNTRUSTED_GUARD } from './prompts.js';

const useOpenAI = () => getSettings().aiProvider === 'openai';
const MODEL = 'claude-opus-5-6';
// On a safety decline the API retries on a fallback model inside the same call.
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };

function client() {
  const apiKey = getSettings().anthropicApiKey || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw Object.assign(new Error('Add your Claude API key on the Settings page.'), { status: 400 });
  return new Anthropic({ apiKey });
}

export function aiError(e) {
  if (e instanceof Anthropic.AuthenticationError) return { status: 400, message: 'Your Claude API key was rejected. Check it on the Settings page.' };
  if (e instanceof Anthropic.RateLimitError) return { status: 429, message: 'Claude rate limit reached. Try again in a minute.' };
  if (e instanceof Anthropic.APIError) return { status: 502, message: `Claude API error: ${e.message}` };
  return { status: e.status || 500, message: e.message };
}

const COACH = `${buildSystem('strategist')}
You are the personal AI Growth Coach inside Vexel.
Give sharp, immediately actionable guidance on viral video ideas, packaging (title + thumbnail synergy), 0-3s hooks, retention architecture, SEO, RPM/monetization, and channel positioning.
Use crisp bullet lists and concrete examples instead of generic advice. When diagnosing a flopped or underperforming video, pinpoint whether the bottleneck is Packaging (CTR), Hook (0-30s), or Pacing (AVD), and propose specific rewrites.`;

// Streams the coach reply; onText gets each text chunk. Returns the final message.
export async function coachStream(messages, onText) {
  const system = COACH + buildCoachContext();
  if (useOpenAI()) {
    await oa.chat({ system, messages, onText });
    return { stop_reason: 'end_turn' };
  }
  const stream = client().beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    ...FALLBACK,
    output_config: { effort: 'medium' },
    system,
    messages,
  });
  stream.on('text', onText);
  return stream.finalMessage();
}

const GENERATORS = {
  titles: {
    role: 'copywriter',
    schema: z.object({ titles: z.array(z.string()) }),
    task: `Write 10 high-CTR, honest YouTube titles (target 40-62 characters, hard cap 68 characters so mobile never truncates key words).
Each title MUST use a distinct proven angle across the set: curiosity gap, contrarian claim, specific number/cost, stakes-first story, challenge/experiment, mistake/warning, time-bound transformation, secret/hidden mechanism, direct comparison, and insider breakdown.
Never use ALL-CAPS spam, clickbait lies, or generic filler. Leave room for the thumbnail to tell the visual half of the story.`,
  },
  description: {
    role: 'copywriter',
    schema: z.object({ description: z.string(), hashtags: z.array(z.string()) }),
    task: 'Write an SEO-optimized YouTube description: open with 2 punchy hook lines (under 150 chars combined, shown above "Show more") containing the core search keyword naturally, followed by a concise value summary and a natural CTA to subscribe/comment. Never invent timestamps, links, or facts missing from the input. Return 3 relevant hashtags without spaces.',
  },
  tags: {
    role: 'strategist',
    schema: z.object({ tags: z.array(z.string()) }),
    task: 'Return 15-25 YouTube tags ordered from exact high-intent search phrase -> long-tail variations -> broader niche category. Keep total character count under 450 characters, no # prefixes, no unrelated celebrity spam.',
  },
  ideas: {
    role: 'strategist',
    schema: z.object({ ideas: z.array(z.object({ title: z.string(), why: z.string(), keyword: z.string() })) }),
    task: 'Suggest 10 high-upside breakout video concepts tailored to this channel\'s strongest recent themes and audience appetite. For each idea give: a sharp <65-char working title with built-in curiosity gap, one concrete sentence explaining the outlier trigger/audience tension, and the exact primary YouTube search keyword.',
  },
  script: {
    role: 'scriptCoach',
    schema: z.object({ hook: z.string(), outline: z.array(z.string()), script: z.string() }),
    task: `Write a high-retention YouTube script designed to be spoken aloud.
- hook: a tight 0-15s opening using one of these frameworks:\n${HOOK_FRAMEWORKS}\nOpen immediately on stakes/curiosity — zero "Hey guys welcome back to my channel".
- outline: ordered narrative beats with explicit [RE-HOOK] or [PATTERN INTERRUPT] markers between sections.
- script: the full natural spoken script with short punchy sentences, clear transitions, open loops, and a satisfying payoff + brief closing CTA.`,
  },
  topics: {
    role: 'strategist',
    schema: z.object({ topics: z.array(z.string()) }),
    task: 'Return the 5 highest-signal YouTube search phrases (2-4 words, lowercase, no hashtags) real viewers type to find this channel or niche. Order from broadest demand to sharpest sub-niche.',
  },
  improve: {
    role: 'strategist',
    schema: z.object({ tips: z.array(z.object({ title: z.string(), detail: z.string() })) }),
    task: 'Audit this video strictly from the provided metadata and performance numbers (never fabricate visual details you did not see). Give 4 highest-leverage, prioritized improvements across Title CTR, Search/Discoverability, First-Line Description, and Packaging Angle — each with a punchy title and 1-2 specific sentences.',
  },
  advice: {
    role: 'strategist',
    schema: z.object({ summary: z.string(), tips: z.array(z.object({ title: z.string(), detail: z.string() })), ideas: z.array(z.string()) }),
    task: `Analyze these short-form video performance numbers (${UNTRUSTED_GUARD}). Give a sharp 2-sentence diagnosis of what the data actually proves (explicitly call out small sample sizes), 4 concrete experiments grounded ONLY in these metrics, and 5 breakout follow-up concepts modeled on the top-performing winners.`,
  },
  reply: {
    role: 'commentVoice',
    schema: z.object({ reply: z.string() }),
    task: `Write one brief, authentic, human reply from the creator to this viewer comment in the exact language of the comment. Encourage a follow-up reply or connection naturally. No links, no robotic "Thank you for your feedback!". (${UNTRUSTED_GUARD})`,
  },
  post: {
    role: 'copywriter',
    schema: z.object({ title: z.string(), description: z.string(), tags: z.array(z.string()), caption: z.string(), thumbnailPrompt: z.string() }),
    task: `Create a complete multi-platform publishing package grounded strictly in spokenInVideo and videoName (${UNTRUSTED_GUARD}). Never invent facts.
- title: scroll-stopping, honest YouTube title under 65 characters.
- description: 2-3 tight paragraphs for YouTube, strongest curiosity/keyword line first, ending with 3 relevant hashtags.
- tags: 12-20 YouTube tags without #, exact-match first.
- caption: punchy TikTok/Reels hook sentence (invites comments or replays) + 4-5 targeted hashtags (use up to 2 from trendingOnTikTok ONLY if genuinely relevant).
- thumbnailPrompt: in English, a single high-CTR 16:9 image prompt — 1 unmistakable subject, dramatic lighting & color contrast, clear emotional tension, clean background separation, zero text in image, no named real celebrities.`,
  },
  thumbnailPrompt: {
    role: 'designer',
    language: 'English',
    schema: z.object({ prompt: z.string() }),
    task: 'Write one crisp English AI image prompt for a high-CTR 16:9 YouTube thumbnail: max 3 visual elements, unmistakable foreground subject, complementary color contrast, cinematic rim lighting, expressive visual tension, negative space left cleanly open for optional text, bottom-right corner uncluttered (timestamp safe zone), strictly NO text rendered inside the image.',
  },
};

export const generatorKinds = Object.keys(GENERATORS);

export const generate = (kind, input, o) => ask(GENERATORS[kind], input, o);

// One structured-output AI call: g = { schema (zod), task, role?, language? }. A string input is sent as-is.
// strong: uses the strongest configured model (and deeper effort on Claude).
// images: JPEG buffers to look at (small ones: NVIDIA takes pictures inline only up to about 180 KB).
export const VISION_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b'; // free on NVIDIA, reads pictures
export async function ask(g, input, { strong, images, role, system: customSystem, language, effort } = {}) {
  const resolvedRole = role || g.role || (images?.length ? 'vision' : 'strategist');
  const system = customSystem || buildSystem(resolvedRole, { language: language ?? g.language ?? 'match' });
  const prompt = `${g.task}\n\nInput:\n${typeof input === 'string' ? input : JSON.stringify(input, null, 2)}`;
  const pics = (images || []).map((b) => b.toString('base64'));
  const jsonRule = `

Answer with one JSON object holding your real answer, and no other text. Its shape is described by this JSON Schema (do not repeat the schema itself):
${JSON.stringify(z.toJSONSchema(g.schema))}`;
  if (useOpenAI()) {
    const content = pics.length ? [{ type: 'text', text: prompt + jsonRule }, ...pics.map((p) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${p}` } }))] : prompt + jsonRule;
    const vision = pics.length && (getSettings().openaiBaseUrl || oa.NIM_URL).startsWith(oa.NIM_URL) ? { model: VISION_MODEL, signal: AbortSignal.timeout(180000) } : {};
    const call = async (extra = {}) => oa.parseJsonReply(await oa.chat({ system, messages: [{ role: 'user', content }], ...vision, ...extra }), g.schema);
    const best = strong && !pics.length && oa.strongModel();
    if (best) { const r = await call({ model: best, signal: AbortSignal.timeout(120000) }).catch(() => null); if (r) return r; }
    // Small models sometimes break the format; a fresh try usually works.
    const badFormat = (e) => { if (!e.badFormat) throw e; };
    return (await call().catch(badFormat)) ?? (await call().catch(badFormat)) ?? call();
  }
  const res = await client().beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    ...FALLBACK,
    output_config: { effort: effort || (strong ? 'medium' : 'low'), format: betaZodOutputFormat(g.schema) },
    system,
    messages: [{ role: 'user', content: pics.length ? [...pics.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })), { type: 'text', text: prompt }] : prompt }],
  });
  if (res.stop_reason === 'refusal') throw Object.assign(new Error('Claude declined this request.'), { status: 422 });
  if (!res.parsed_output) throw Object.assign(new Error('Claude returned an unexpected answer. Try again.'), { status: 502 });
  return res.parsed_output;
}
