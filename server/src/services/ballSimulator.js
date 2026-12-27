const Match = require('../models/Match');
const Ball = require('../models/Ball');
const matchEvents = require('./matchEvents');
const {
  formatOvers,
  calculateRunRate,
  buildScoreboardFromMatch
} = require('./scorecard');

const ROSTERS = {
  India: {
    batters: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh'
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Hardik Pandya',
      'Kuldeep Yadav',
      'Ravindra Jadeja'
    ]
  },
  Australia: {
    batters: [
      'Travis Head',
      'David Warner',
      'Mitchell Marsh',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Matthew Wade',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood'
    ],
    bowlers: [
      'Mitchell Starc',
      'Josh Hazlewood',
      'Pat Cummins',
      'Adam Zampa',
      'Glenn Maxwell'
    ]
  }
};

const WICKET_TYPES = ['bowled', 'caught', 'lbw', 'runout'];
const VALID_EXTRAS = ['none', 'wide', 'noball', 'bye', 'legbye'];

const matchLocks = new Map();
let simulatorTimer = null;

// Serialize deliveries per match with a promise chain so timer ticks and admin POST /simulate never race.
function runWithMatchLock(matchId, task) {
  const previous = matchLocks.get(matchId) || Promise.resolve();
  const next = previous.then(task, task);
  matchLocks.set(
    matchId,
    next.catch(() => {})
  );
  return next;
}

function getTeamRoster(teamName) {
  return ROSTERS[teamName] || ROSTERS.India;
}

function pickOutcome(override = {}) {
  const hasOverride =
    override.runsBat !== undefined ||
    override.extraType !== undefined ||
    override.runsExtra !== undefined ||
    override.isWicket !== undefined ||
    override.wicketType !== undefined;

  if (hasOverride) {
    const extraType = VALID_EXTRAS.includes(override.extraType)
      ? override.extraType
      : 'none';
    const isLegal = extraType !== 'wide' && extraType !== 'noball';
    const runsBat =
      override.runsBat !== undefined ? Math.max(0, Number(override.runsBat) || 0) : 0;

    let runsExtra = 0;
    if (override.runsExtra !== undefined) {
      runsExtra = Math.max(0, Number(override.runsExtra) || 0);
    } else if (extraType === 'wide' || extraType === 'noball') {
      runsExtra = 1;
    } else if (extraType === 'bye' || extraType === 'legbye') {
      runsExtra = 1;
    }

    const isWicket = Boolean(override.isWicket);
    const wicketType = isWicket
      ? WICKET_TYPES.includes(override.wicketType)
        ? override.wicketType
        : 'caught'
      : null;

    return {
      runsBat,
      extraType,
      runsExtra,
      totalRuns: runsBat + runsExtra,
      isLegal,
      isWicket,
      wicketType
    };
  }

  const roll = Math.random() * 100;
  let runsBat = 0;
  let extraType = 'none';
  let runsExtra = 0;
  let isWicket = false;
  let wicketType = null;

  if (roll < 28) {
    runsBat = 0;
  } else if (roll < 56) {
    runsBat = 1;
  } else if (roll < 66) {
    runsBat = 2;
  } else if (roll < 68) {
    runsBat = 3;
  } else if (roll < 80) {
    runsBat = 4;
  } else if (roll < 86) {
    runsBat = 6;
  } else if (roll < 91) {
    extraType = 'wide';
    runsExtra = 1;
  } else if (roll < 93) {
    extraType = 'noball';
    runsExtra = 1;
  } else {
    isWicket = true;
    wicketType = WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)];
  }

  const isLegal = extraType !== 'wide' && extraType !== 'noball';
  return {
    runsBat,
    extraType,
    runsExtra,
    totalRuns: runsBat + runsExtra,
    isLegal,
    isWicket,
    wicketType
  };
}

function buildCommentary({
  batter,
  bowler,
  runsBat,
  extraType,
  runsExtra,
  isWicket,
  wicketType
}) {
  if (isWicket) {
    const descriptions = {
      bowled: `OUT! ${bowler} cleans up ${batter} with a sharp delivery!`,
      caught: `OUT! ${batter} skies it and is safely caught off ${bowler}!`,
      lbw: `OUT! Trapped in front! ${bowler} gets ${batter} LBW.`,
      runout: `OUT! Direct hit and ${batter} is run out searching for a quick single.`
    };
    return descriptions[wicketType] || `OUT! ${batter} departs off ${bowler}!`;
  }

  if (extraType === 'wide') {
    return `Wide ball from ${bowler}, drifting down the leg side (+${runsExtra}).`;
  }
  if (extraType === 'noball') {
    return runsBat > 0
      ? `No ball from ${bowler}! ${batter} takes advantage for ${runsBat} off the bat.`
      : `No ball from ${bowler} for overstepping — free hit coming up!`;
  }
  if (extraType === 'bye') {
    return `Beaten past the bat, ${runsExtra} bye sneaked through.`;
  }
  if (extraType === 'legbye') {
    return `Clips the pad off ${bowler} for ${runsExtra} leg bye.`;
  }

  if (runsBat === 6) {
    return `SIX! ${batter} launches ${bowler} cleanly over the boundary!`;
  }
  if (runsBat === 4) {
    return `FOUR! Crisp drive from ${batter} races to the rope off ${bowler}.`;
  }
  if (runsBat === 3) {
    return `Good running between the wickets — ${batter} picks up three.`;
  }
  if (runsBat === 2) {
    return `${batter} works ${bowler} into the gap and comes back for two.`;
  }
  if (runsBat === 1) {
    return `${batter} tucks ${bowler} away for a quick single to rotate strike.`;
  }

  return `Dot ball — tidy delivery from ${bowler}, defended solidly by ${batter}.`;
}

async function ensureDemoMatch() {
  const existing = await Match.findOne({ matchId: 'demo' });
  if (existing) {
    return existing;
  }

  const india = getTeamRoster('India');
  const australia = getTeamRoster('Australia');

  try {
    const match = await Match.create({
      matchId: 'demo',
      title: 'IND vs AUS · Live T20 Demo',
      teamA: 'India',
      teamB: 'Australia',
      teamAShort: 'IND',
      teamBShort: 'AUS',
      status: 'live',
      oversPerInnings: 5,
      matchRound: 1,
      lastSeq: 0,
      currentInnings: 1,
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      target: null,
      striker: india.batters[0],
      nonStriker: india.batters[1],
      bowler: australia.bowlers[0],
      battingOrderIndex: 2,
      lastResultText: ''
    });
    console.log('Created demo match: IND vs AUS (Round 1)');
    return match;
  } catch (err) {
    if (err && err.code === 11000) {
      return Match.findOne({ matchId: 'demo' });
    }
    throw err;
  }
}

async function simulateNextBallInternal(matchId, override = {}) {
  let match = await Match.findOne({ matchId });
  if (!match) {
    const error = new Error('Match not found');
    error.status = 404;
    throw error;
  }

  // Loop a finished match into a new round, but never reset lastSeq so reconnecting
  // clients using ?since=<seq> stay strictly ordered and { matchId, seq } stays unique.
  if (match.status === 'completed') {
    const teamARoster = getTeamRoster(match.teamA);
    const teamBRoster = getTeamRoster(match.teamB);

    match.matchRound += 1;
    match.status = 'live';
    match.currentInnings = 1;
    match.battingTeam = match.teamA;
    match.bowlingTeam = match.teamB;
    match.runs = 0;
    match.wickets = 0;
    match.legalBalls = 0;
    match.target = null;
    match.striker = teamARoster.batters[0];
    match.nonStriker = teamARoster.batters[1];
    match.bowler = teamBRoster.bowlers[0];
    match.battingOrderIndex = 2;
    match.lastResultText = '';
  }

  const battingRoster = getTeamRoster(match.battingTeam);
  const bowlingRoster = getTeamRoster(match.bowlingTeam);

  const overIndex = Math.floor(match.legalBalls / 6);
  const over = overIndex + 1;
  const priorLegalInOver = match.legalBalls % 6;

  const outcome = pickOutcome(override);
  const {
    runsBat,
    extraType,
    runsExtra,
    totalRuns,
    isLegal,
    isWicket,
    wicketType
  } = outcome;

  // Wides and no-balls do not increment legalBalls, so their label reuses the current ball number with a suffix.
  const ballInOver = isLegal
    ? priorLegalInOver + 1
    : priorLegalInOver > 0
      ? priorLegalInOver
      : 1;

  const extraSuffix =
    extraType === 'wide' ? 'wd' : extraType === 'noball' ? 'nb' : '';
  const overLabel = `${overIndex}.${ballInOver}${extraSuffix}`;

  const batter = match.striker || battingRoster.batters[0];
  const nonStriker = match.nonStriker || battingRoster.batters[1];
  const bowler = match.bowler || bowlingRoster.bowlers[0];
  const dismissedBatter = isWicket ? batter : null;

  const commentary =
    typeof override.commentary === 'string' && override.commentary.trim()
      ? override.commentary.trim()
      : buildCommentary({
          batter,
          bowler,
          runsBat,
          extraType,
          runsExtra,
          isWicket,
          wicketType
        });

  const ballInnings = match.currentInnings;
  const ballBattingTeam = match.battingTeam;
  const ballBowlingTeam = match.bowlingTeam;
  const ballMatchRound = match.matchRound;

  const nextRuns = match.runs + totalRuns;
  const nextWickets = match.wickets + (isWicket ? 1 : 0);
  const nextLegalBalls = match.legalBalls + (isLegal ? 1 : 0);
  const maxBalls = match.oversPerInnings * 6;

  const isOverComplete = isLegal && nextLegalBalls % 6 === 0;
  const targetReached =
    ballInnings === 2 && match.target !== null && nextRuns >= match.target;
  const isInningsComplete =
    nextLegalBalls >= maxBalls || nextWickets >= 10 || targetReached;
  const isMatchComplete = ballInnings === 2 && isInningsComplete;

  const ballScoreboardSnapshot = {
    innings: ballInnings,
    battingTeam: ballBattingTeam,
    bowlingTeam: ballBowlingTeam,
    runs: nextRuns,
    wickets: nextWickets,
    legalBalls: nextLegalBalls,
    overs: formatOvers(nextLegalBalls),
    runRate: calculateRunRate(nextRuns, nextLegalBalls),
    target: match.target,
    currentOver: over,
    isOverComplete,
    isInningsComplete,
    isMatchComplete
  };

  // Atomically increment lastSeq in MongoDB and omit it from the later $set so sequence numbers never collide or regress.
  const seqDoc = await Match.findOneAndUpdate(
    { matchId },
    { $inc: { lastSeq: 1 } },
    { new: true }
  );
  const seq = seqDoc.lastSeq;

  const ball = await Ball.create({
    matchId,
    matchRound: ballMatchRound,
    seq,
    innings: ballInnings,
    over,
    ballInOver,
    overLabel,
    battingTeam: ballBattingTeam,
    bowlingTeam: ballBowlingTeam,
    batter,
    nonStriker,
    bowler,
    runsBat,
    extraType,
    runsExtra,
    totalRuns,
    isLegal,
    isWicket,
    wicketType,
    dismissedBatter,
    commentary,
    scoreboard: ballScoreboardSnapshot
  });

  let nextStriker = batter;
  let nextNonStriker = nonStriker;
  let nextBowler = bowler;
  let nextBattingOrderIndex = match.battingOrderIndex;

  if (isWicket && nextBattingOrderIndex < battingRoster.batters.length) {
    nextStriker = battingRoster.batters[nextBattingOrderIndex];
    nextBattingOrderIndex += 1;
  }

  const runsForStrikeSwap =
    extraType === 'bye' || extraType === 'legbye' ? runsExtra : runsBat;
  if (runsForStrikeSwap % 2 === 1) {
    const temp = nextStriker;
    nextStriker = nextNonStriker;
    nextNonStriker = temp;
  }

  if (isOverComplete && !isInningsComplete) {
    const temp = nextStriker;
    nextStriker = nextNonStriker;
    nextNonStriker = temp;

    const completedOvers = Math.floor(nextLegalBalls / 6);
    nextBowler =
      bowlingRoster.bowlers[completedOvers % bowlingRoster.bowlers.length];
  }

  const nextMatchFields = {
    matchRound: ballMatchRound,
    status: 'live',
    currentInnings: ballInnings,
    battingTeam: ballBattingTeam,
    bowlingTeam: ballBowlingTeam,
    runs: nextRuns,
    wickets: nextWickets,
    legalBalls: nextLegalBalls,
    target: match.target,
    striker: nextStriker,
    nonStriker: nextNonStriker,
    bowler: nextBowler,
    battingOrderIndex: nextBattingOrderIndex,
    lastResultText: match.lastResultText
  };

  if (isInningsComplete) {
    if (ballInnings === 1) {
      const nextTarget = nextRuns + 1;
      const teamBRoster = getTeamRoster(match.teamB);
      const teamARoster = getTeamRoster(match.teamA);

      nextMatchFields.currentInnings = 2;
      nextMatchFields.battingTeam = match.teamB;
      nextMatchFields.bowlingTeam = match.teamA;
      nextMatchFields.runs = 0;
      nextMatchFields.wickets = 0;
      nextMatchFields.legalBalls = 0;
      nextMatchFields.target = nextTarget;
      nextMatchFields.striker = teamBRoster.batters[0];
      nextMatchFields.nonStriker = teamBRoster.batters[1];
      nextMatchFields.bowler = teamARoster.bowlers[0];
      nextMatchFields.battingOrderIndex = 2;
      nextMatchFields.lastResultText = `Innings break: ${match.teamB} need ${nextTarget} to win`;
    } else {
      nextMatchFields.status = 'completed';
      if (match.target !== null && nextRuns >= match.target) {
        const wicketsLeft = Math.max(0, 10 - nextWickets);
        nextMatchFields.lastResultText = `${ballBattingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
      } else if (match.target !== null && nextRuns === match.target - 1) {
        nextMatchFields.lastResultText = 'Match tied';
      } else {
        const runMargin = Math.max(0, (match.target || 0) - 1 - nextRuns);
        nextMatchFields.lastResultText = `${ballBowlingTeam} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
      }
    }
  }

  const updatedMatch = await Match.findOneAndUpdate(
    { matchId },
    { $set: nextMatchFields },
    { new: true }
  );

  const scoreboard = buildScoreboardFromMatch(updatedMatch);

  matchEvents.emit('ball', { matchId, ball, scoreboard });

  // Both events emit ballMatchRound, ballInnings, and over captured BEFORE switching
  // the match document, so prediction scoring always targets the exact over that just finished.
  if (isOverComplete) {
    matchEvents.emit('overComplete', {
      matchId,
      over,
      innings: ballInnings,
      matchRound: ballMatchRound,
      scoreboard
    });
  }

  if (isInningsComplete) {
    matchEvents.emit('inningsComplete', {
      matchId,
      over,
      innings: ballInnings,
      matchRound: ballMatchRound,
      isMatchComplete,
      scoreboard
    });
  }

  // Prune very old balls asynchronously every 200 deliveries so MongoDB Atlas free-tier
  // storage stays bounded while preserving 5,000 balls of replay history.
  if (seq % 200 === 0 && seq > 5000) {
    const pruneBeforeSeq = seq - 5000;
    Ball.deleteMany({ matchId, seq: { $lte: pruneBeforeSeq } }).catch((err) => {
      console.warn('Old ball cleanup warning:', err.message);
    });
  }

  return { ball, scoreboard };
}

function simulateNextBall(matchId, override = {}) {
  return runWithMatchLock(matchId, () =>
    simulateNextBallInternal(matchId, override)
  );
}

async function startDemoSimulator() {
  if (process.env.DISABLE_SIMULATOR === 'true') {
    console.log('Demo ball simulator disabled via DISABLE_SIMULATOR=true');
    return null;
  }

  await ensureDemoMatch();

  if (simulatorTimer) {
    return simulatorTimer;
  }

  simulatorTimer = setInterval(async () => {
    try {
      await simulateNextBall('demo');
    } catch (err) {
      console.error('Demo simulator tick error:', err.message);
    }
  }, 3000);

  console.log('Demo ball simulator started (3s interval)');
  return simulatorTimer;
}

function stopDemoSimulator() {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
}

module.exports = {
  ensureDemoMatch,
  simulateNextBall,
  startDemoSimulator,
  stopDemoSimulator
};
