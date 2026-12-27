const { generateText, extractJsonObject } = require('./llmService');

// Stage 1: instant local word-boundary guardrail blocks obvious English, Hindi, and Hinglish
// profanity, slurs, and violent threats in <1ms without spending Gemini/Groq quota.
const LOCAL_ABUSE_PATTERN =
  /\b(fuck\w*|shit\w*|bitch\w*|bastard\w*|asshole\w*|dickhead\w*|cunt\w*|motherfuck\w*|idiot\w*|moron\w*|stupid|shut\s+up|go\s+die|kill\s+yourself|kys|chutiy\w*|madarchod\w*|bhenchod\w*|behenchod\w*|bhosdik\w*|bsdk|harami\w*|kamin[ae]\w*|gandu\w*|gaandu\w*|lodu\w*|laudu\w*|randi\w*|ullu\s+ka\s+pattha|bakwas\s+band\s+kar|mar\s+ja)\b/i;

const MODERATION_SYSTEM_PROMPT = [
  'You are a strict real-time chat moderator for a live cricket match fan chat.',
  'Classify whether the user message is abusive, hateful, harassing, threatening, sexually explicit, encouraging self-harm/violence, or personally insulting (even if politely worded or disguised).',
  'Also detect and block abusive language, slurs, or harassment written in Hindi, Hinglish (Romanized Hindi), or other Indian languages, while still allowing enthusiastic Indian cricket banter (like "Kya shot hai!", "Jeetega India!").',
  'ALLOW passionate cricket fan banter and sports frustration such as: "What a six!", "Kohli is on fire!", "Terrible shot, should have left that", "Bowler is getting smashed", "Come on India!".',
  'BLOCK hate speech, slurs, harassment, threats, wishing harm/death, telling someone nobody wants them alive, degrading personal attacks on players or fans, or explicit content.',
  'Respond with ONLY valid JSON in this exact shape: {"abusive": true|false, "reason": "short 3-8 word reason"}.'
].join(' ');

// Two-stage moderation: fast local regex first, then light-tier LLM for nuanced/disguised abuse.
async function moderateMessage(text) {
  const cleanText = typeof text === 'string' ? text.trim() : '';

  if (LOCAL_ABUSE_PATTERN.test(cleanText)) {
    return {
      allowed: false,
      reason: 'Abusive or offensive language detected',
      source: 'local'
    };
  }

  try {
    const result = await generateText({
      tier: 'light',
      systemPrompt: MODERATION_SYSTEM_PROMPT,
      userPrompt: `Message: "${cleanText}"`,
      maxTokens: 80,
      temperature: 0,
      jsonMode: true,
      timeoutMs: 4500
    });

    const parsed = extractJsonObject(result.text);
    if (parsed && typeof parsed.abusive === 'boolean') {
      if (parsed.abusive) {
        return {
          allowed: false,
          reason:
            typeof parsed.reason === 'string' && parsed.reason.trim()
              ? parsed.reason.trim()
              : 'Abusive or harmful content detected',
          source: 'llm'
        };
      }
      return {
        allowed: true,
        reason: 'Clean',
        source: 'llm'
      };
    }

    return {
      allowed: true,
      reason: 'Passed local check',
      source: 'fallback'
    };
  } catch (err) {
    // Fail open when all LLM providers are unreachable so chat stays live after Stage 1 passes.
    console.warn('AI moderation unavailable, failing open:', err.message);
    return {
      allowed: true,
      reason: 'Passed local check',
      source: 'fallback'
    };
  }
}

module.exports = {
  moderateMessage
};
