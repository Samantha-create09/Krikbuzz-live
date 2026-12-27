const DEFAULT_GEMINI_LIGHT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_GEMINI_STRONG_MODEL = 'gemini-3.8-flash';
const DEFAULT_GROQ_FALLBACK_MODEL = 'openai/gpt-oss-20b';
const GEMINI_COOLDOWN_MS = 30000;

// Short cooldown per Gemini model after 429/503 spikes so traffic routes straight to Groq
// instead of stalling every request for 5-8s and spamming error logs.
const geminiCooldowns = new Map();

function normalizeWhitespace(text) {
  if (typeof text !== 'string') {
    return '';
  }
  // Models like openai/gpt-oss-20b occasionally emit narrow non-breaking spaces or
  // non-breaking hyphens inside player names/phrases; normalize them cleanly.
  return text
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/\u2011/g, '-')
    .trim();
}

function extractJsonObject(text) {
  if (typeof text !== 'string') {
    return null;
  }

  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  if (!cleaned) {
    return null;
  }

  try {
    return JSON.parse(cleaned);
  } catch (err) {
    // Some models add brief text around JSON even when asked for JSON only.
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch (innerErr) {
        return null;
      }
    }
    return null;
  }
}

async function callGemini({
  model,
  apiKey,
  systemPrompt,
  userPrompt,
  maxTokens,
  temperature,
  jsonMode,
  timeoutMs
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body = {
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        maxOutputTokens: maxTokens,
        temperature
      }
    };

    if (systemPrompt) {
      body.systemInstruction = { parts: [{ text: systemPrompt }] };
    }
    if (jsonMode) {
      body.generationConfig.responseMimeType = 'application/json';
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      const error = new Error(
        `Gemini HTTP ${response.status}${errorText ? `: ${errorText.slice(0, 160)}` : ''}`
      );
      error.status = response.status;
      throw error;
    }

    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = normalizeWhitespace(
      parts
        .map((part) => (typeof part.text === 'string' ? part.text : ''))
        .join('')
    );

    if (!text) {
      throw new Error('Gemini returned an empty response');
    }

    return { text, provider: 'gemini', model };
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq({
  model,
  apiKey,
  systemPrompt,
  userPrompt,
  maxTokens,
  temperature,
  jsonMode,
  timeoutMs
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const messages = [];
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    messages.push({ role: 'user', content: userPrompt });

    // Reasoning models like openai/gpt-oss-20b consume tokens for thinking before
    // emitting final JSON, so give jsonMode enough headroom and low reasoning effort.
    const body = {
      model,
      messages,
      max_tokens: jsonMode ? Math.max(maxTokens, 350) : maxTokens,
      temperature
    };
    if (model.includes('gpt-oss')) {
      body.reasoning_effort = 'low';
    }
    if (jsonMode) {
      body.response_format = { type: 'json_object' };
    }

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      const error = new Error(
        `Groq HTTP ${response.status}${errorText ? `: ${errorText.slice(0, 160)}` : ''}`
      );
      error.status = response.status;
      throw error;
    }

    const data = await response.json();
    const text = normalizeWhitespace(data?.choices?.[0]?.message?.content || '');

    if (!text) {
      throw new Error('Groq returned an empty response');
    }

    return { text, provider: 'groq', model };
  } finally {
    clearTimeout(timer);
  }
}

function shouldFallbackToGroq(err) {
  if (!err) return true;
  if (err.name === 'AbortError') return true;
  if (typeof err.status !== 'number') return true;
  return err.status === 429 || err.status >= 500 || err.status === 404;
}

// Tiered Gemini call with automatic Groq fallback so rate limits or transient outages
// on the primary provider never break live moderation or AI features.
async function generateText({
  tier = 'light',
  systemPrompt = '',
  userPrompt,
  maxTokens = 150,
  temperature = 0.2,
  jsonMode = false,
  timeoutMs
}) {
  const effectiveTimeoutMs =
    typeof timeoutMs === 'number' ? timeoutMs : tier === 'strong' ? 8000 : 5500;
  const geminiKey = process.env.GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const geminiModel =
    tier === 'strong'
      ? process.env.GEMINI_STRONG_MODEL || DEFAULT_GEMINI_STRONG_MODEL
      : process.env.GEMINI_LIGHT_MODEL || DEFAULT_GEMINI_LIGHT_MODEL;
  const groqModel = process.env.GROQ_FALLBACK_MODEL || DEFAULT_GROQ_FALLBACK_MODEL;

  let geminiError = null;

  const cooldownUntil = geminiCooldowns.get(geminiModel) || 0;
  const isCoolingDown = Date.now() < cooldownUntil;

  if (geminiKey && !(isCoolingDown && groqKey)) {
    try {
      return await callGemini({
        model: geminiModel,
        apiKey: geminiKey,
        systemPrompt,
        userPrompt,
        maxTokens,
        temperature,
        jsonMode,
        timeoutMs: effectiveTimeoutMs
      });
    } catch (err) {
      geminiError = err;
      if (err && (err.status === 429 || err.status === 503)) {
        geminiCooldowns.set(geminiModel, Date.now() + GEMINI_COOLDOWN_MS);
      }
      if (!groqKey || !shouldFallbackToGroq(err)) {
        throw err;
      }
      console.warn(
        `Gemini (${geminiModel}) unavailable, falling back to Groq (${groqModel}): ${err.message}`
      );
    }
  } else if (!groqKey) {
    throw new Error('No LLM API key configured (set GEMINI_API_KEY or GROQ_API_KEY)');
  }

  if (groqKey) {
    try {
      return await callGroq({
        model: groqModel,
        apiKey: groqKey,
        systemPrompt,
        userPrompt,
        maxTokens,
        temperature,
        jsonMode,
        timeoutMs: effectiveTimeoutMs
      });
    } catch (groqError) {
      const reason = geminiError
        ? `Gemini failed (${geminiError.message}); Groq failed (${groqError.message})`
        : groqError.message;
      throw new Error(reason);
    }
  }

  throw geminiError || new Error('All LLM providers failed');
}

module.exports = {
  generateText,
  extractJsonObject
};
