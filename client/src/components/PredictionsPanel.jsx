import { useState } from 'react';
import { apiRequest } from '../api/client';
import './PredictionsPanel.css';

const BUCKET_OPTIONS = [
  { value: '0-5', label: '0-5', unit: 'runs' },
  { value: '6-10', label: '6-10', unit: 'runs' },
  { value: '11+', label: '11+', unit: 'runs' }
];

// Mirrors the backend over-lock rule so fans are prompted for the next truly open over
// (including skipping the current over if a wide/no-ball was already bowled before legalBalls increments).
function getNextOpenTarget(scoreboard, balls) {
  if (!scoreboard || scoreboard.status === 'completed') {
    return null;
  }

  const oversPerInnings = scoreboard.oversPerInnings || 5;
  const legalBalls = scoreboard.legalBalls || 0;
  const currentOver =
    scoreboard.currentOver || Math.floor(legalBalls / 6) + 1;

  const hasBallInCurrentOver = (balls || []).some(
    (ball) =>
      ball.matchRound === scoreboard.matchRound &&
      ball.innings === scoreboard.innings &&
      ball.over === currentOver
  );

  if (
    !hasBallInCurrentOver &&
    legalBalls % 6 === 0 &&
    legalBalls < oversPerInnings * 6
  ) {
    return {
      matchRound: scoreboard.matchRound,
      innings: scoreboard.innings,
      over: currentOver
    };
  }

  if (currentOver < oversPerInnings) {
    return {
      matchRound: scoreboard.matchRound,
      innings: scoreboard.innings,
      over: currentOver + 1
    };
  }

  if (scoreboard.innings === 1) {
    return {
      matchRound: scoreboard.matchRound,
      innings: 2,
      over: 1
    };
  }

  return null;
}

function getPredictionBadge(prediction) {
  if (prediction.status !== 'scored') {
    return { label: 'Pending', className: 'pred-badge pred-badge--pending' };
  }
  if (prediction.points === 10) {
    return { label: '+10 pts Exact', className: 'pred-badge pred-badge--exact' };
  }
  if (prediction.points === 3) {
    return { label: '+3 pts Close', className: 'pred-badge pred-badge--close' };
  }
  return { label: '0 pts', className: 'pred-badge pred-badge--miss' };
}

function PredictionsPanel({
  matchId,
  scoreboard,
  balls,
  user,
  leaderboard,
  myPredictions,
  lastScoredInfo,
  onPredictionCreated,
  onOpenAuth
}) {
  const [submittingBucket, setSubmittingBucket] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const nextTarget = getNextOpenTarget(scoreboard, balls);

  const existingPrediction = nextTarget
    ? myPredictions.find(
        (pred) =>
          pred.matchRound === nextTarget.matchRound &&
          pred.innings === nextTarget.innings &&
          pred.over === nextTarget.over
      )
    : null;

  async function handlePredict(bucket) {
    if (!nextTarget) return;
    setSubmittingBucket(bucket);
    setError('');
    setSuccessMsg('');

    try {
      const data = await apiRequest(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        body: JSON.stringify({
          innings: nextTarget.innings,
          over: nextTarget.over,
          bucket
        })
      });

      if (data.prediction && onPredictionCreated) {
        onPredictionCreated(data.prediction);
      }
      setSuccessMsg(
        `Locked ${bucket} runs for Innings ${nextTarget.innings} · Over ${nextTarget.over}`
      );
    } catch (err) {
      setError(err.message || 'Unable to submit prediction.');
    } finally {
      setSubmittingBucket('');
    }
  }

  return (
    <div className="predict-stack">
      <section className="predict-card" aria-label="Next over prediction">
        <div className="predict-card__header">
          <div>
            <span className="predict-card__eyebrow">Over Prediction</span>
            <h2 className="predict-card__title">
              {nextTarget
                ? `Predict Innings ${nextTarget.innings} · Over ${nextTarget.over}`
                : 'Round Wrapping Up'}
            </h2>
          </div>
          {nextTarget && (
            <span className="sb-badge sb-badge--round">
              Rd {nextTarget.matchRound}
            </span>
          )}
        </div>

        <p className="predict-card__hint">
          Pick the run total before the first ball of the over. 10 pts exact · 3
          pts adjacent.
        </p>

        {error && (
          <div className="predict-error" role="alert">
            {error}
          </div>
        )}

        {successMsg && !existingPrediction && (
          <div className="predict-toast" role="status">
            {successMsg}
          </div>
        )}

        {!nextTarget ? (
          <p className="predict-card__note">
            No upcoming over left in this round. The next round will open
            predictions automatically in a few seconds.
          </p>
        ) : !user ? (
          <div className="predict-auth-prompt">
            <p className="predict-card__note">
              Sign in to lock your call for Over {nextTarget.over} and climb the
              live leaderboard.
            </p>
            <button
              type="button"
              className="predict-auth-btn"
              onClick={onOpenAuth}
            >
              Log In to Predict
            </button>
          </div>
        ) : existingPrediction ? (
          <div className="predict-locked" role="status">
            Locked: {existingPrediction.bucket} runs · Waiting for over to
            finish
          </div>
        ) : (
          <div className="predict-buckets">
            {BUCKET_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="bucket-btn"
                onClick={() => handlePredict(opt.value)}
                disabled={Boolean(submittingBucket)}
              >
                <span className="bucket-btn__range">{opt.label}</span>
                <span className="bucket-btn__unit">
                  {submittingBucket === opt.value ? 'Saving...' : opt.unit}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {user && (
        <section className="predict-card" aria-label="Your recent predictions">
          <div className="predict-card__header">
            <h3 className="predict-card__title">Your Recent Predictions</h3>
          </div>

          {myPredictions.length === 0 ? (
            <p className="predict-empty">
              You have not placed a prediction yet. Pick an over above to start
              scoring!
            </p>
          ) : (
            <ul className="predict-list">
              {myPredictions.slice(0, 8).map((pred) => {
                const badge = getPredictionBadge(pred);
                return (
                  <li key={pred._id} className="predict-row">
                    <div className="predict-row__main">
                      <span className="predict-row__title">
                        Rd {pred.matchRound} · Inn {pred.innings} · Over{' '}
                        {pred.over}
                      </span>
                      <span className="predict-row__sub">
                        Pick: {pred.bucket} runs
                        {pred.status === 'scored' && pred.actualRuns !== null
                          ? ` · Actual: ${pred.actualRuns} runs (${pred.actualBucket})`
                          : ''}
                      </span>
                    </div>
                    <span className={badge.className}>{badge.label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <section className="predict-card" aria-label="Live leaderboard">
        <div className="predict-card__header">
          <div>
            <span className="predict-card__eyebrow">Standings</span>
            <h3 className="predict-card__title">Live Leaderboard</h3>
          </div>
          {lastScoredInfo && (
            <span className="lb-updated-pill" role="status">
              Inn {lastScoredInfo.innings} Ov {lastScoredInfo.over}:{' '}
              {lastScoredInfo.actualRuns} runs
            </span>
          )}
        </div>

        {leaderboard.length === 0 ? (
          <p className="predict-empty">
            No predictions yet. Be the first fan on the board!
          </p>
        ) : (
          <div className="lb-table" role="table" aria-label="Fan standings">
            <div className="lb-row lb-row--head" role="row">
              <span role="columnheader">#</span>
              <span role="columnheader">Fan</span>
              <span role="columnheader" className="lb-num">
                Exact
              </span>
              <span role="columnheader" className="lb-num">
                Pts
              </span>
            </div>
            {leaderboard.map((entry, idx) => {
              const isMe = user && entry.userId === user.id;
              return (
                <div
                  key={entry.userId}
                  className={isMe ? 'lb-row lb-row--me' : 'lb-row'}
                  role="row"
                >
                  <span className="lb-rank" role="cell">
                    {idx + 1}
                  </span>
                  <span className="lb-name" role="cell" title={entry.name}>
                    {entry.name}
                    {isMe ? ' (You)' : ''}
                  </span>
                  <span className="lb-num" role="cell">
                    {entry.exactHits}
                  </span>
                  <span className="lb-pts" role="cell">
                    {entry.points}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default PredictionsPanel;
