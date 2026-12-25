// Cricket overs use base-6 notation (6 legal balls = 1 over), so 7 balls is "1.1", not 1.17.
function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInOver = safeBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

// Run rate is runs per 6-ball over; guard against division by zero before the first legal ball.
function calculateRunRate(runs, legalBalls) {
  const safeBalls = Number(legalBalls) || 0;
  if (safeBalls <= 0) {
    return 0;
  }
  const overs = safeBalls / 6;
  return Number(((Number(runs) || 0) / overs).toFixed(2));
}

function buildScoreboardFromMatch(match) {
  const oversPerInnings = match.oversPerInnings || 5;
  const legalBalls = match.legalBalls || 0;
  const maxBalls = oversPerInnings * 6;
  const currentOver =
    legalBalls >= maxBalls ? oversPerInnings : Math.floor(legalBalls / 6) + 1;

  return {
    matchId: match.matchId,
    title: match.title,
    teamA: match.teamA,
    teamB: match.teamB,
    teamAShort: match.teamAShort,
    teamBShort: match.teamBShort,
    status: match.status,
    matchRound: match.matchRound,
    innings: match.currentInnings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    runs: match.runs,
    wickets: match.wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(match.runs, legalBalls),
    target: match.target !== undefined ? match.target : null,
    striker: match.striker,
    nonStriker: match.nonStriker,
    bowler: match.bowler,
    currentOver,
    oversPerInnings,
    lastSeq: match.lastSeq,
    lastResultText: match.lastResultText || ''
  };
}

function computeScoreboardFromBalls(balls, oversPerInnings = 5) {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  for (const ball of balls) {
    const bat = Number(ball.runsBat) || 0;
    const extra = Number(ball.runsExtra) || 0;
    const total =
      typeof ball.totalRuns === 'number' ? ball.totalRuns : bat + extra;

    runs += total;
    if (ball.isWicket) {
      wickets += 1;
    }
    if (ball.isLegal) {
      legalBalls += 1;
    }
  }

  const maxBalls = oversPerInnings * 6;
  const currentOver =
    legalBalls >= maxBalls ? oversPerInnings : Math.floor(legalBalls / 6) + 1;

  return {
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    currentOver,
    oversPerInnings
  };
}

module.exports = {
  formatOvers,
  calculateRunRate,
  buildScoreboardFromMatch,
  computeScoreboardFromBalls
};
