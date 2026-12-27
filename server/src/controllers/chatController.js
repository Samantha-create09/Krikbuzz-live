const Match = require('../models/Match');
const ChatMessage = require('../models/ChatMessage');
const matchEvents = require('../services/matchEvents');
const { checkChatRateLimit } = require('../services/rateLimiter');
const { moderateMessage } = require('../services/moderationService');

function toPublicMessage(doc) {
  return {
    id: doc._id.toString(),
    matchId: doc.matchId,
    userId: doc.userId.toString(),
    userName: doc.userName,
    userRole: doc.userRole,
    text: doc.text,
    createdAt: doc.createdAt
  };
}

async function getChatMessages(req, res) {
  try {
    const { id } = req.params;
    const match = await Match.findOne({ matchId: id }).select('matchId').lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const recent = await ChatMessage.find({ matchId: id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    // Reverse to oldest-first so chat reads naturally top-to-bottom.
    const messages = recent.reverse().map(toPublicMessage);
    return res.status(200).json({ messages });
  } catch (err) {
    console.error('getChatMessages error:', err.message);
    return res.status(500).json({ error: 'Unable to load chat messages' });
  }
}

async function postChatMessage(req, res) {
  try {
    const { id } = req.params;
    const rawText = req.body && req.body.text;
    const text = typeof rawText === 'string' ? rawText.trim() : '';

    const match = await Match.findOne({ matchId: id }).select('matchId').lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    if (!text || text.length > 300) {
      return res
        .status(400)
        .json({ error: 'Message text is required (1-300 characters)' });
    }

    // Check rate limit BEFORE calling AI moderation so spammers cannot burn LLM quota.
    const rateKey = `${id}:${req.user._id.toString()}`;
    const rateCheck = checkChatRateLimit(rateKey, 5, 10000);
    if (!rateCheck.allowed) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(rateCheck.retryAfterMs / 1000)
      );
      res.set('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: 'Rate limit exceeded. Maximum 5 messages per 10 seconds.',
        retryAfterMs: rateCheck.retryAfterMs
      });
    }

    const modResult = await moderateMessage(text);
    if (!modResult.allowed) {
      return res.status(422).json({
        error: 'Message blocked by AI moderation',
        reason: modResult.reason,
        flagged: true
      });
    }

    const saved = await ChatMessage.create({
      matchId: id,
      userId: req.user._id,
      userName: req.user.name,
      userRole: req.user.role,
      text
    });

    const message = toPublicMessage(saved);
    matchEvents.emit('chat', { matchId: id, message });

    return res.status(201).json({ message });
  } catch (err) {
    console.error('postChatMessage error:', err.message);
    return res.status(500).json({ error: 'Unable to send chat message' });
  }
}

module.exports = {
  getChatMessages,
  postChatMessage
};
