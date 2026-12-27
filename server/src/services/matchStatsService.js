const Match = require('../models/Match');
const Ball = require('../models/Ball');
const { formatOvers, calculateRunRate } = require('./scorecard');
const { getMatchLeaderboard } = require('./predictionService');

const UNAVAILABLE_DATA_NOTE =
  'toss winner, stadium/venue name, weather/pitch report, crowd attendance, umpire names, bowling speeds (km/h), ball-tracking/Hawk-Eye, player career/historical stats outside this live match, player ages/injuries, future outcomes';

// Compute every batter, bowler, over, and leader stat deterministically in JS from stored balls
// before calling the LLM so the model never has to do arithmetic or guess numbers.
function buildInningsStats(balls, inningsMeta = {}) {
  const batterMap = new Map();
  const bowlerMap = new Map();
  const overMap = new Map();

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let extrasTotal = 0;
  let wides = 0;
  let noBalls = 0;

  function ensureBatter(name) {
    if (!batterMap.has(name)) {
      batterMap.set(name, {
        name,
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissal: null
      });
    }
    return batterMap.get(name);
  }

  function ensureBowler(name) {
    if (!bowlerMap.has(name)) {
      bowlerMap.set(name, {
        name,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0
      });
    }
    return bowlerMap.get(name);
  }

  for (const ball of balls) {
    const runsBat = Number(ball.runsBat) || 0;
    const runsExtra = Number(ball.runsExtra) || 0;
    const ballTotal =
      typeof ball.totalRuns === 'number' ? ball.totalRuns : runsBat + runsExtra;

    totalRuns += ballTotal;
    extrasTotal += runsExtra;

    if (ball.isLegal) {
      legalBalls += 1;
    }
    if (ball.isWicket) {
      wickets += 1;
    }
    if (ball.extraType === 'wide') {
      wides += runsExtra;
    }
    if (ball.extraType === 'noball') {
      noBalls += runsExtra;
    }
    if (runsBat === 4) {
      fours += 1;
    } else if (runsBat === 6) {
      sixes += 1;
    }

    const batter = ensureBatter(ball.batter);
    batter.runs += runsBat;
    // Wides do not count as a ball faced; no-balls DO count as a ball faced.
    if (ball.extraType !== 'wide') {
      batter.ballsFaced += 1;
    }
    if (runsBat === 4) batter.fours += 1;
    if (runsBat === 6) batter.sixes += 1;

    if (ball.isWicket) {
      const outName = ball.dismissedBatter || ball.batter;
      const outBatter = ensureBatter(outName);
      outBatter.isOut = true;
      outBatter.dismissal = ball.wicketType || 'out';
    }

    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) {
      bowler.legalBalls += 1;
    }
    if (ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
      bowler.runsConceded += ballTotal;
    }
    if (ball.extraType === 'wide') {
      bowler.wides += 1;
    }
    if (ball.extraType === 'noball') {
      bowler.noBalls += 1;
    }
    if (ball.isWicket && ball.wicketType !== 'runout') {
      bowler.wickets += 1;
    }

    const overNum = ball.over;
    if (!overMap.has(overNum)) {
      overMap.set(overNum, { over: overNum, runs: 0, wickets: 0, legalBalls: 0 });
    }
    const overEntry = overMap.get(overNum);
    overEntry.runs += ballTotal;
    if (ball.isWicket) overEntry.wickets += 1;
    if (ball.isLegal) overEntry.legalBalls += 1;
  }

  const batters = Array.from(batterMap.values())
    .map((b) => ({
      ...b,
      strikeRate:
        b.ballsFaced > 0 ? Number(((b.runs / b.ballsFaced) * 100).toFixed(1)) : 0
    }))
    .sort((a, b) => b.runs - a.runs || a.ballsFaced - b.ballsFaced || a.name.localeCompare(b.name));

  const bowlers = Array.from(bowlerMap.values())
    .map((bw) => ({
      name: bw.name,
      overs: formatOvers(bw.legalBalls),
      legalBalls: bw.legalBalls,
      runsConceded: bw.runsConceded,
      wickets: bw.wickets,
      economy: calculateRunRate(bw.runsConceded, bw.legalBalls),
      wides: bw.wides,
      noBalls: bw.noBalls
    }))
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy || a.name.localeCompare(b.name));

  const oversSummary = Array.from(overMap.values()).sort((a, b) => a.over - b.over);

  let topScorer = null;
  if (batters.length > 0) {
    const highRuns = batters[0].runs;
    const leaders = batters.filter((b) => b.runs === highRuns);
    topScorer = {
      names: leaders.map((b) => b.name),
      runs: highRuns,
      ballsFaced: leaders.length === 1 ? leaders[0].ballsFaced : null,
      tied: leaders.length > 1
    };
  }

  let topWicketTaker = null;
  if (bowlers.length > 0 && bowlers[0].wickets > 0) {
    const highWickets = bowlers[0].wickets;
    const leaders = bowlers.filter((bw) => bw.wickets === highWickets);
    topWicketTaker = {
      names: leaders.map((bw) => bw.name),
      wickets: highWickets,
      runsConceded: leaders.length === 1 ? leaders[0].runsConceded : null,
      overs: leaders.length === 1 ? leaders[0].overs : null,
      tied: leaders.length > 1
    };
  }

  const battingTeam =
    inningsMeta.battingTeam || (balls[0] ? balls[0].battingTeam : '');
  const bowlingTeam =
    inningsMeta.bowlingTeam || (balls[0] ? balls[0].bowlingTeam : '');

  return {
    innings: inningsMeta.innings || (balls[0] ? balls[0].innings : 1),
    battingTeam,
    bowlingTeam,
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    fours,
    sixes,
    extras: {
      total: extrasTotal,
      wides,
      noBalls
    },
    batters,
    bowlers,
    oversSummary,
    topScorer,
    topWicketTaker
  };
}

function buildOverallLeaders(allBatters, allBowlers, inningsBreakdown) {
  let topScorer = null;
  if (allBatters.length > 0) {
    const high = Math.max(...allBatters.map((b) => b.runs));
    const tied = allBatters.filter((b) => b.runs === high);
    topScorer = {
      names: tied.map((b) => b.name),
      team: tied.length === 1 ? tied[0].team : null,
      runs: high,
      ballsFaced: tied.length === 1 ? tied[0].ballsFaced : null,
      tied: tied.length > 1
    };
  }

  let topWicketTaker = null;
  const maxWickets =
    allBowlers.length > 0 ? Math.max(...allBowlers.map((bw) => bw.wickets)) : 0;
  if (maxWickets > 0) {
    const tied = allBowlers.filter((bw) => bw.wickets === maxWickets);
    topWicketTaker = {
      names: tied.map((bw) => bw.name),
      team: tied.length === 1 ? tied[0].team : null,
      wickets: maxWickets,
      runsConceded: tied.length === 1 ? tied[0].runsConceded : null,
      overs: tied.length === 1 ? tied[0].overs : null,
      tied: tied.length > 1
    };
  }

  let highestScoringOver = null;
  for (const inn of inningsBreakdown) {
    for (const ov of inn.oversSummary) {
      if (!highestScoringOver || ov.runs > highestScoringOver.runs) {
        highestScoringOver = {
          innings: inn.innings,
          battingTeam: inn.battingTeam,
          over: ov.over,
          runs: ov.runs,
          wickets: ov.wickets
        };
      }
    }
  }

  const totalBoundaries = inningsBreakdown.reduce(
    (acc, inn) => ({
      fours: acc.fours + inn.fours,
      sixes: acc.sixes + inn.sixes
    }),
    { fours: 0, sixes: 0 }
  );

  return {
    topScorer,
    topWicketTaker,
    highestScoringOver,
    totalBoundaries
  };
}

async function buildVerifiedMatchStats(matchId, targetRound = null) {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) {
    const error = new Error('Match not found');
    error.status = 404;
    throw error;
  }

  const round = targetRound !== null ? targetRound : match.matchRound;
  const balls = await Ball.find({ matchId, matchRound: round })
    .sort({ seq: 1 })
    .lean();

  const inn1Balls = balls.filter((b) => b.innings === 1);
  const inn2Balls = balls.filter((b) => b.innings === 2);

  const inningsBreakdown = [];
  if (inn1Balls.length > 0) {
    inningsBreakdown.push(
      buildInningsStats(inn1Balls, {
        innings: 1,
        battingTeam: match.teamA,
        bowlingTeam: match.teamB
      })
    );
  }
  if (inn2Balls.length > 0) {
    inningsBreakdown.push(
      buildInningsStats(inn2Balls, {
        innings: 2,
        battingTeam: match.teamB,
        bowlingTeam: match.teamA
      })
    );
  }

  const allBatters = inningsBreakdown.flatMap((inn) =>
    inn.batters.map((b) => ({ ...b, team: inn.battingTeam }))
  );
  const allBowlers = inningsBreakdown.flatMap((inn) =>
    inn.bowlers.map((bw) => ({ ...bw, team: inn.bowlingTeam }))
  );

  const overallLeaders = {
    ...buildOverallLeaders(allBatters, allBowlers, inningsBreakdown),
    totalBallsRecorded: balls.length
  };

  const oversPerInnings = match.oversPerInnings || 5;
  const maxBalls = oversPerInnings * 6;
  const ballsRemaining =
    match.currentInnings === 2
      ? Math.max(0, maxBalls - (match.legalBalls || 0))
      : null;
  const runsNeeded =
    match.currentInnings === 2 && match.target !== null
      ? Math.max(0, match.target - (match.runs || 0))
      : null;
  const requiredRunRate =
    match.currentInnings === 2 &&
    match.target !== null &&
    ballsRemaining !== null &&
    ballsRemaining > 0
      ? Number((runsNeeded / (ballsRemaining / 6)).toFixed(2))
      : null;

  const leaderboard = await getMatchLeaderboard(matchId);

  const matchInfo = {
    matchId: match.matchId,
    title: match.title,
    status: match.status,
    matchRound: round,
    currentInnings: match.currentInnings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    runs: match.runs,
    wickets: match.wickets,
    overs: formatOvers(match.legalBalls),
    legalBalls: match.legalBalls,
    runRate: calculateRunRate(match.runs, match.legalBalls),
    target: match.target !== undefined ? match.target : null,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    striker: match.striker,
    nonStriker: match.nonStriker,
    bowler: match.bowler,
    lastResultText: match.lastResultText || ''
  };

  const recentBalls = balls.slice(-6).map((b) => ({
    overLabel: b.overLabel,
    innings: b.innings,
    batter: b.batter,
    bowler: b.bowler,
    totalRuns: b.totalRuns,
    extraType: b.extraType,
    isWicket: b.isWicket,
    dismissedBatter: b.dismissedBatter,
    commentary: b.commentary
  }));

  return {
    matchInfo,
    inningsBreakdown,
    overallLeaders,
    recentBalls,
    predictionLeaderboardTop5: leaderboard.slice(0, 5),
    statsSnapshotAtSeq: match.lastSeq || 0,
    unavailableDataNote: UNAVAILABLE_DATA_NOTE
  };
}

module.exports = {
  buildInningsStats,
  buildVerifiedMatchStats
};
