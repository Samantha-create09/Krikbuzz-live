const Ball = require('../models/Ball');
const matchEvents = require('./matchEvents');
const { generateText } = require('./llmService');
const { getRoomClientCount } = require('../ws/hub');

const MIN_SPACING_MS = 2500;
const matchState = new Map();
let ballListener = null;

const COMMENTARY_SYSTEM_PROMPT =
  'You are a live cricket commentator. Write ONE vivid, crisp commentary sentence (max 22 words) describing ONLY this delivery using the exact names and numbers provided. NEVER invent shot distances, bowling speeds, stadium names, or player career stats. Output plain text only.';

function getMatchState(matchId) {
  let state = matchState.get(matchId);
  if (!state) {
    state = { inFlight: false, lastStartedAt: 0 };
    matchState.set(matchId, state);
  }
  return state;
}

function cleanCommentaryLine(raw) {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
}

// Runs asynchronously after the deterministic ball event has already fanned out over WebSocket,
// so LLM latency never delays live deliveries.
async function generateCommentaryForBall(
  matchId,
  ball,
  scoreboard,
  options = {}
) {
  const force = Boolean(options.force);

  // Skip LLM calls when nobody is watching the match so the looping demo doesn't burn API quota.
  if (!force && getRoomClientCount(matchId) === 0) {
    return null;
  }

  const state = getMatchState(matchId);
  const now = Date.now();
  if (!force && (state.inFlight || now - state.lastStartedAt < MIN_SPACING_MS)) {
    return null;
  }

  state.inFlight = true;
  state.lastStartedAt = now;

  try {
    const snap = ball.scoreboard || scoreboard || {};
    const scoreAfterBall = `${snap.runs ?? 0}/${snap.wickets ?? 0} (${snap.overs ?? '0.0'} ov)`;

    const facts = {
      overLabel: ball.overLabel,
      battingTeam: ball.battingTeam,
      bowlingTeam: ball.bowlingTeam,
      batter: ball.batter,
      nonStriker: ball.nonStriker,
      bowler: ball.bowler,
      runsBat: ball.runsBat,
      extraType: ball.extraType,
      runsExtra: ball.runsExtra,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      dismissedBatter: ball.dismissedBatter,
      scoreAfterBall,
      target: snap.target !== undefined ? snap.target : null
    };

    const result = await generateText({
      tier: 'light',
      systemPrompt: COMMENTARY_SYSTEM_PROMPT,
      userPrompt: `Delivery facts JSON:\n${JSON.stringify(facts)}`,
      maxTokens: 70,
      temperature: 0.35,
      timeoutMs: 4000
    });

    const aiLine = cleanCommentaryLine(result.text);
    if (!aiLine) {
      return null;
    }

    await Ball.updateOne(
      { matchId, seq: ball.seq },
      { $set: { commentary: aiLine, commentarySource: 'ai' } }
    );

    matchEvents.emit('commentaryUpdate', {
      matchId,
      seq: ball.seq,
      commentary: aiLine,
      source: 'ai'
    });

    return { seq: ball.seq, commentary: aiLine, source: 'ai', provider: result.provider };
  } catch (err) {
    // Keep the deterministic fallback commentary already persisted on the Ball document.
    return null;
  } finally {
    state.inFlight = false;
  }
}

function initAiCommentaryListener() {
  if (ballListener) {
    matchEvents.off('ball', ballListener);
  }

  ballListener = ({ matchId, ball, scoreboard }) => {
    void generateCommentaryForBall(matchId, ball, scoreboard);
  };

  matchEvents.on('ball', ballListener);
}

module.exports = {
  initAiCommentaryListener,
  generateCommentaryForBall
};
