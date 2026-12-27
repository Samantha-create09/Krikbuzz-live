const InningsSummary = require('../models/InningsSummary');
const matchEvents = require('./matchEvents');
const { buildVerifiedMatchStats } = require('./matchStatsService');
const { generateText, extractJsonObject } = require('./llmService');

let inningsListener = null;

const SUMMARY_SYSTEM_PROMPT = [
  'You are a concise cricket broadcast analyst.',
  'Summarize ONLY the completed innings using the exact numbers and player names provided in INNINGS_STATS JSON.',
  'NEVER invent venues, weather, toss details, bowling speeds, or career records.',
  'Return ONLY valid JSON in this exact shape: {"summary": "1-2 factual sentences summarizing the innings", "highlights": ["highlight 1", "highlight 2", "highlight 3"]}.',
  'The highlights array MUST contain EXACTLY 3 crisp, factual bullet points.'
].join(' ');

function toPublicSummary(doc) {
  return {
    id: doc._id.toString(),
    matchId: doc.matchId,
    matchRound: doc.matchRound,
    innings: doc.innings,
    battingTeam: doc.battingTeam,
    bowlingTeam: doc.bowlingTeam,
    scoreLine: doc.scoreLine,
    summary: doc.summary,
    highlights: doc.highlights,
    source: doc.source,
    createdAt: doc.createdAt
  };
}

function buildFallbackSummary(inningsStats, scoreLine) {
  const { battingTeam, bowlingTeam, totalRuns, wickets, overs, runRate, fours, sixes, topScorer, topWicketTaker, oversSummary } =
    inningsStats;

  const summary = `${battingTeam} posted ${totalRuns}/${wickets} in ${overs} overs against ${bowlingTeam} at a run rate of ${runRate}.`;

  const h1 =
    topScorer && topScorer.names && topScorer.names.length > 0
      ? topScorer.tied
        ? `Joint top scorers: ${topScorer.names.join(' & ')} (${topScorer.runs} runs each)`
        : `Top scorer: ${topScorer.names[0]} made ${topScorer.runs} runs (${topScorer.ballsFaced} balls)`
      : `${battingTeam} finished at ${scoreLine}`;

  const h2 =
    topWicketTaker && topWicketTaker.names && topWicketTaker.names.length > 0
      ? topWicketTaker.tied
        ? `Leading wicket-takers: ${topWicketTaker.names.join(' & ')} (${topWicketTaker.wickets} wkts each)`
        : `Pick of bowlers: ${topWicketTaker.names[0]} took ${topWicketTaker.wickets}/${topWicketTaker.runsConceded} in ${topWicketTaker.overs} ov`
      : `${bowlingTeam} conceded ${totalRuns} runs with ${fours} fours and ${sixes} sixes`;

  let bestOver = null;
  for (const ov of oversSummary || []) {
    if (!bestOver || ov.runs > bestOver.runs) {
      bestOver = ov;
    }
  }

  const h3 = bestOver
    ? `Biggest over: Over ${bestOver.over} produced ${bestOver.runs} runs (${bestOver.wickets} wkt${bestOver.wickets === 1 ? '' : 's'})`
    : `Boundaries hit: ${fours} fours and ${sixes} sixes`;

  return { summary, highlights: [h1, h2, h3] };
}

async function generateInningsSummary({ matchId, matchRound, innings }) {
  const stats = await buildVerifiedMatchStats(matchId, matchRound);
  const inningsStats = stats.inningsBreakdown.find(
    (inn) => inn.innings === Number(innings)
  );

  if (!inningsStats) {
    return null;
  }

  const scoreLine = `${inningsStats.battingTeam} ${inningsStats.totalRuns}/${inningsStats.wickets} (${inningsStats.overs} ov)`;
  const fallback = buildFallbackSummary(inningsStats, scoreLine);

  let finalSummary = fallback.summary;
  let finalHighlights = fallback.highlights;
  let source = 'fallback';

  try {
    const result = await generateText({
      tier: 'strong',
      systemPrompt: SUMMARY_SYSTEM_PROMPT,
      userPrompt: `SCORE_LINE: ${scoreLine}\nINNINGS_STATS:\n${JSON.stringify(inningsStats)}`,
      maxTokens: 320,
      temperature: 0.25,
      jsonMode: true,
      timeoutMs: 7000
    });

    const parsed = extractJsonObject(result.text);
    if (
      parsed &&
      typeof parsed.summary === 'string' &&
      parsed.summary.trim()
    ) {
      finalSummary = parsed.summary.trim();

      const cleanedHighlights = Array.isArray(parsed.highlights)
        ? parsed.highlights
            .map((item) => (typeof item === 'string' ? item.trim() : ''))
            .filter(Boolean)
            .slice(0, 3)
        : [];

      // Always guarantee exactly 3 factual highlights.
      while (cleanedHighlights.length < 3) {
        cleanedHighlights.push(fallback.highlights[cleanedHighlights.length]);
      }

      finalHighlights = cleanedHighlights;
      source = 'ai';
    }
  } catch (err) {
    console.warn('Innings summary LLM fallback:', err.message);
  }

  const saved = await InningsSummary.findOneAndUpdate(
    { matchId, matchRound, innings: inningsStats.innings },
    {
      $set: {
        battingTeam: inningsStats.battingTeam,
        bowlingTeam: inningsStats.bowlingTeam,
        scoreLine,
        summary: finalSummary,
        highlights: finalHighlights,
        source,
        createdAt: new Date()
      }
    },
    { upsert: true, new: true }
  );

  const publicSummary = toPublicSummary(saved);
  matchEvents.emit('inningsSummary', { matchId, summary: publicSummary });
  return publicSummary;
}

async function getRecentSummaries(matchId, limit = 4) {
  const docs = await InningsSummary.find({ matchId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  return docs.map(toPublicSummary);
}

function initInningsSummaryListener() {
  if (inningsListener) {
    matchEvents.off('inningsComplete', inningsListener);
  }

  inningsListener = ({ matchId, matchRound, innings }) => {
    void generateInningsSummary({ matchId, matchRound, innings }).catch(
      (err) => {
        console.error('Innings summary generation error:', err.message);
      }
    );
  };

  matchEvents.on('inningsComplete', inningsListener);
}

module.exports = {
  initInningsSummaryListener,
  generateInningsSummary,
  getRecentSummaries
};
