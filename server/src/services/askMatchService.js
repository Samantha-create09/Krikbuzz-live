const { buildVerifiedMatchStats } = require('./matchStatsService');
const { generateText } = require('./llmService');

const REFUSAL_MESSAGE =
  "I can't answer that from the stored match data — I only have live ball-by-ball stats for this match.";

const ASK_SYSTEM_PROMPT = [
  "You are Krikbuzz Live's factual match analyst. Answer the fan's question using ONLY the exact numbers, names, and facts in the VERIFIED_MATCH_STATS JSON below.",
  'HARD RULES:',
  '(1) NEVER invent, guess, or extrapolate any stat, score, player, venue, weather, toss, bowling speed, or career record not explicitly present in VERIFIED_MATCH_STATS.',
  `(2) If the question asks for anything not in VERIFIED_MATCH_STATS (including items listed in unavailableDataNote or future predictions), politely refuse by saying: "${REFUSAL_MESSAGE}"`,
  '(3) Keep answers crisp (1-3 sentences) and cite exact figures.'
].join(' ');

const UNANSWERABLE_PATTERN =
  /\b(toss|stadium|venue|ground|city|weather|rain|temp|temperature|humidity|wind|pitch|crowd|attendance|umpire|referee|speed|km\/h|mph|hawk-?eye|career|history|historical|average|age|injur|who will win|predict|future)\b/i;

function formatTopScorerText(topScorer) {
  if (!topScorer || !topScorer.names || topScorer.names.length === 0) {
    return 'No runs have been scored yet in this match round.';
  }
  if (topScorer.tied) {
    return `It is a tie at the top: ${topScorer.names.join(' and ')} each have ${topScorer.runs} runs.`;
  }
  return `${topScorer.names[0]} is the top scorer with ${topScorer.runs} runs off ${topScorer.ballsFaced} balls.`;
}

function formatTopWicketTakerText(topWicketTaker) {
  if (!topWicketTaker || !topWicketTaker.names || topWicketTaker.names.length === 0) {
    return 'No bowler has taken a wicket yet in this match round.';
  }
  if (topWicketTaker.tied) {
    return `${topWicketTaker.names.join(' and ')} are tied with ${topWicketTaker.wickets} wicket${topWicketTaker.wickets === 1 ? '' : 's'} each.`;
  }
  return `${topWicketTaker.names[0]} leads the bowling with ${topWicketTaker.wickets} wicket${topWicketTaker.wickets === 1 ? '' : 's'} for ${topWicketTaker.runsConceded} runs in ${topWicketTaker.overs} overs.`;
}

function buildDeterministicAnswer(question, stats) {
  const q = question.toLowerCase();

  if (UNANSWERABLE_PATTERN.test(q)) {
    return REFUSAL_MESSAGE;
  }

  if (/(top\s*scorer|most\s*runs|highest\s*score|leading\s*batter|who\s*scored)/i.test(q)) {
    return formatTopScorerText(stats.overallLeaders.topScorer);
  }

  if (/(wicket|top\s*bowler|best\s*bowler|leading\s*bowler)/i.test(q)) {
    return formatTopWicketTakerText(stats.overallLeaders.topWicketTaker);
  }

  if (/(highest|best|biggest|most\s*runs).*(over)/i.test(q)) {
    const ho = stats.overallLeaders.highestScoringOver;
    if (!ho) {
      return 'No overs have been bowled yet in this match round.';
    }
    return `Innings ${ho.innings} Over ${ho.over} (${ho.battingTeam}) is the highest-scoring over with ${ho.runs} runs (${ho.wickets} wicket${ho.wickets === 1 ? '' : 's'}).`;
  }

  if (/(leaderboard|standing|points|fan)/i.test(q)) {
    const top = stats.predictionLeaderboardTop5;
    if (!top || top.length === 0) {
      return 'No fan predictions have been scored on the leaderboard yet.';
    }
    return `Top of the prediction leaderboard: ${top
      .slice(0, 3)
      .map((entry, idx) => `#${idx + 1} ${entry.name} (${entry.points} pts)`)
      .join(', ')}.`;
  }

  if (/(score|run\s*rate|target|need|require|chase|status)/i.test(q)) {
    const m = stats.matchInfo;
    let text = `${m.battingTeam} are ${m.runs}/${m.wickets} in ${m.overs} overs (CRR ${m.runRate}).`;
    if (m.target !== null) {
      text += ` Target is ${m.target}`;
      if (m.runsNeeded !== null && m.ballsRemaining !== null) {
        text += ` (${m.runsNeeded} needed from ${m.ballsRemaining} balls, RRR ${m.requiredRunRate}).`;
      } else {
        text += '.';
      }
    }
    return text;
  }

  return REFUSAL_MESSAGE;
}

async function answerMatchQuestion(matchId, question) {
  const cleanQuestion = typeof question === 'string' ? question.trim() : '';
  const stats = await buildVerifiedMatchStats(matchId);

  try {
    const userPrompt = [
      'VERIFIED_MATCH_STATS:',
      JSON.stringify(stats),
      '',
      `FAN QUESTION: ${cleanQuestion}`
    ].join('\n');

    const result = await generateText({
      tier: 'strong',
      systemPrompt: ASK_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 220,
      temperature: 0.1,
      timeoutMs: 7000
    });

    const answer = result.text.trim();
    if (!answer) {
      throw new Error('Empty answer from LLM');
    }

    return {
      answer,
      grounded: true,
      source: 'llm',
      statsSnapshotAtSeq: stats.statsSnapshotAtSeq
    };
  } catch (err) {
    console.warn('Ask the Match LLM fallback:', err.message);
    return {
      answer: buildDeterministicAnswer(cleanQuestion, stats),
      grounded: true,
      source: 'fallback',
      statsSnapshotAtSeq: stats.statsSnapshotAtSeq
    };
  }
}

module.exports = {
  answerMatchQuestion,
  REFUSAL_MESSAGE
};
