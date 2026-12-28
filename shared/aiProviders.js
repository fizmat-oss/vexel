// AI services that speak the OpenAI chat format: [address, name, where to get a key]. Any other address works too.
export const NIM_URL = 'https://integrate.api.nvidia.com/v1';
export const AI_PROVIDERS = [
  [NIM_URL, 'NVIDIA NIM (free)', 'https://build.nvidia.com'],
  ['https://api.openai.com/v1', 'OpenAI (ChatGPT)', 'https://platform.openai.com/api-keys'],
  ['https://generativelanguage.googleapis.com/v1beta/openai', 'Google Gemini', 'https://aistudio.google.com/apikey'],
  ['https://api.groq.com/openai/v1', 'Groq', 'https://console.groq.com/keys'],
  ['https://openrouter.ai/api/v1', 'OpenRouter', 'https://openrouter.ai/settings/keys'],
  ['https://api.deepseek.com/v1', 'DeepSeek', 'https://platform.deepseek.com/api_keys'],
  ['https://api.x.ai/v1', 'xAI (Grok)', 'https://console.x.ai'],
  ['https://api.mistral.ai/v1', 'Mistral', 'https://console.mistral.ai/api-keys'],
  ['https://api.cohere.ai/compatibility/v1', 'Cohere', 'https://dashboard.cohere.com/api-keys'],
  ['https://api.perplexity.ai', 'Perplexity', 'https://www.perplexity.ai/settings/api'],
  ['https://api.together.xyz/v1', 'Together AI', 'https://api.together.ai/settings/api-keys'],
  ['https://api.fireworks.ai/inference/v1', 'Fireworks AI', 'https://app.fireworks.ai/settings/users/api-keys'],
  ['https://api.cerebras.ai/v1', 'Cerebras', 'https://cloud.cerebras.ai'],
  ['https://api.sambanova.ai/v1', 'SambaNova', 'https://cloud.sambanova.ai/apis'],
  ['https://router.huggingface.co/v1', 'Hugging Face', 'https://huggingface.co/settings/tokens'],
  ['https://api.moonshot.ai/v1', 'Moonshot (Kimi)', 'https://platform.moonshot.ai/console/api-keys'],
  ['https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'Alibaba (Qwen)', 'https://bailian.console.alibabacloud.com/?apiKey=1'],
  ['https://api.z.ai/api/paas/v4', 'Z.ai (GLM)', 'https://z.ai/manage-apikey/apikey-list'],
  ['http://localhost:11434/v1', 'Ollama (on this computer)'],
  ['http://localhost:1234/v1', 'LM Studio (on this computer)'],
];
export const cleanAiUrl = (u) => String(u || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '') || NIM_URL;
export const isLocalAi = (u) => /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(u); // needs no key
export const aiName = (u) => AI_PROVIDERS.find(([x]) => x === u)?.[1] || u.replace(/^https?:\/\//, '').split('/')[0];
