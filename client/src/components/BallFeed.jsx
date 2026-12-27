import './BallFeed.css';

function getOutcomeBadge(ball) {
  if (ball.isWicket) {
    return { label: 'W', className: 'ball-item__badge ball-item__badge--wicket' };
  }
  if (ball.extraType === 'wide') {
    return { label: 'WD', className: 'ball-item__badge ball-item__badge--extra' };
  }
  if (ball.extraType === 'noball') {
    return { label: 'NB', className: 'ball-item__badge ball-item__badge--extra' };
  }
  if (ball.runsBat === 4) {
    return { label: '4', className: 'ball-item__badge ball-item__badge--four' };
  }
  if (ball.runsBat === 6) {
    return { label: '6', className: 'ball-item__badge ball-item__badge--six' };
  }
  if (ball.extraType === 'bye') {
    return { label: `${ball.runsExtra}B`, className: 'ball-item__badge ball-item__badge--extra' };
  }
  if (ball.extraType === 'legbye') {
    return { label: `${ball.runsExtra}LB`, className: 'ball-item__badge ball-item__badge--extra' };
  }
  return {
    label: String(ball.totalRuns),
    className: 'ball-item__badge ball-item__badge--neutral'
  };
}

function BallFeed({ balls, loading, error }) {
  const orderedBalls = [...balls].reverse();

  return (
    <section className="ball-feed" aria-label="Ball-by-ball commentary">
      <div className="ball-feed__header">
        <h3 className="ball-feed__title">Ball-by-Ball</h3>
        <span className="ball-feed__count">
          {balls.length} ball{balls.length === 1 ? '' : 's'}
        </span>
      </div>

      {loading ? (
        <div className="ball-feed__state">Loading live commentary...</div>
      ) : error ? (
        <div className="ball-feed__state ball-feed__state--error" role="alert">
          {error}
        </div>
      ) : orderedBalls.length === 0 ? (
        <div className="ball-feed__state">
          No deliveries bowled yet. Check back in a moment or refresh.
        </div>
      ) : (
        <ul className="ball-feed__list">
          {orderedBalls.map((ball) => {
            const badge = getOutcomeBadge(ball);
            return (
              <li key={ball.seq} className="ball-item">
                <div className="ball-item__over-col">
                  <span className="ball-item__over-label">Ov</span>
                  <span className="ball-item__over">{ball.overLabel}</span>
                </div>
                <span className={badge.className}>{badge.label}</span>
                <div className="ball-item__content">
                  <span className="ball-item__meta">
                    {ball.bowler} to {ball.batter}
                    {ball.commentarySource === 'ai' && (
                      <span className="ball-ai-pill">AI</span>
                    )}
                  </span>
                  <p className="ball-item__commentary">{ball.commentary}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default BallFeed;
