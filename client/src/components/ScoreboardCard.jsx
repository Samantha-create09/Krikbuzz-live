import './ScoreboardCard.css';

function getBallPillInfo(ball) {
  if (ball.isWicket) {
    return { label: 'W', className: 'ball-pill ball-pill--wicket' };
  }
  if (ball.extraType === 'wide') {
    return { label: 'WD', className: 'ball-pill ball-pill--extra' };
  }
  if (ball.extraType === 'noball') {
    return {
      label: ball.runsBat > 0 ? `${ball.runsBat}nb` : 'NB',
      className: 'ball-pill ball-pill--extra'
    };
  }
  if (ball.runsBat === 4) {
    return { label: '4', className: 'ball-pill ball-pill--four' };
  }
  if (ball.runsBat === 6) {
    return { label: '6', className: 'ball-pill ball-pill--six' };
  }
  if (ball.extraType === 'bye') {
    return { label: `${ball.runsExtra}b`, className: 'ball-pill ball-pill--extra' };
  }
  if (ball.extraType === 'legbye') {
    return { label: `${ball.runsExtra}lb`, className: 'ball-pill ball-pill--extra' };
  }
  return {
    label: String(ball.totalRuns),
    className: 'ball-pill ball-pill--neutral'
  };
}

function getTeamBadgeClass(teamName) {
  const normalized = (teamName || '').toLowerCase();
  if (normalized.includes('ind')) {
    return 'team-pill team-pill--ind';
  }
  if (normalized.includes('aus')) {
    return 'team-pill team-pill--aus';
  }
  return 'team-pill';
}

function getTeamShort(teamName, fallback) {
  if (fallback) return fallback;
  const normalized = (teamName || '').toLowerCase();
  if (normalized.includes('ind')) return 'IND';
  if (normalized.includes('aus')) return 'AUS';
  return (teamName || 'TM').slice(0, 3).toUpperCase();
}

function ScoreboardCard({ scoreboard, recentBalls = [] }) {
  if (!scoreboard) {
    return null;
  }

  const oversPerInnings = scoreboard.oversPerInnings || 5;
  const maxBalls = oversPerInnings * 6;
  const ballsRemaining = Math.max(0, maxBalls - (scoreboard.legalBalls || 0));
  const runsNeeded =
    scoreboard.innings === 2 && scoreboard.target !== null
      ? Math.max(0, scoreboard.target - scoreboard.runs)
      : null;

  const isCompleted = scoreboard.status === 'completed';

  return (
    <section className="scoreboard-card" aria-label="Live scoreboard">
      <div className="scoreboard-card__top">
        <h2 className="scoreboard-card__title">{scoreboard.title}</h2>
        <div className="scoreboard-card__badges">
          <span
            className={
              isCompleted ? 'sb-badge sb-badge--done' : 'sb-badge sb-badge--live'
            }
          >
            {isCompleted ? 'Completed' : 'Live'}
          </span>
          <span className="sb-badge sb-badge--round">
            Rd {scoreboard.matchRound}
          </span>
        </div>
      </div>

      <div className="scoreboard-card__body">
        <div className="sb-matchup">
          <div className="sb-teams">
            <span className={getTeamBadgeClass(scoreboard.battingTeam)}>
              {getTeamShort(scoreboard.battingTeam)}
            </span>
            <strong>{scoreboard.battingTeam}</strong>
            <span className="sb-vs">vs</span>
            <span className={getTeamBadgeClass(scoreboard.bowlingTeam)}>
              {getTeamShort(scoreboard.bowlingTeam)}
            </span>
            <span>{scoreboard.bowlingTeam}</span>
          </div>
          <span className="sb-innings-tag">
            Innings {scoreboard.innings}
          </span>
        </div>

        <div className="sb-score-row" aria-live="polite">
          <div className="sb-score-main">
            <span className="sb-runs">
              {scoreboard.runs}/{scoreboard.wickets}
            </span>
            <span className="sb-overs">
              ({scoreboard.overs} / {oversPerInnings} ov)
            </span>
          </div>
          <div className="sb-crr">
            <span className="sb-crr__label">CRR</span>
            <span className="sb-crr__value">
              {Number(scoreboard.runRate || 0).toFixed(2)}
            </span>
          </div>
        </div>

        {isCompleted && scoreboard.lastResultText ? (
          <div className="sb-chase-banner sb-chase-banner--result">
            {scoreboard.lastResultText}
          </div>
        ) : scoreboard.innings === 2 && scoreboard.target !== null ? (
          <div className="sb-chase-banner">
            Target {scoreboard.target} · Need {runsNeeded} run
            {runsNeeded === 1 ? '' : 's'} from {ballsRemaining} ball
            {ballsRemaining === 1 ? '' : 's'}
          </div>
        ) : null}

        <div className="sb-players">
          <div className="sb-player-col">
            <span className="sb-player-label">Batting</span>
            <span className="sb-player-name">{scoreboard.striker}*</span>
            <span className="sb-player-name sb-player-name--muted">
              {scoreboard.nonStriker}
            </span>
          </div>
          <div className="sb-player-col">
            <span className="sb-player-label">Bowling</span>
            <span className="sb-player-name">{scoreboard.bowler}</span>
            <span className="sb-player-name sb-player-name--muted">
              Over {scoreboard.currentOver} of {oversPerInnings}
            </span>
          </div>
        </div>

        <div className="sb-recent">
          <span className="sb-recent__label">Last 6</span>
          {recentBalls.length === 0 ? (
            <span className="sb-recent__empty">No balls yet</span>
          ) : (
            <div className="sb-pills">
              {recentBalls.map((ball) => {
                const { label, className } = getBallPillInfo(ball);
                return (
                  <span
                    key={ball.seq}
                    className={className}
                    title={`Over ${ball.overLabel}`}
                  >
                    {label}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default ScoreboardCard;
