import { useState } from 'react';
import './InningsSummaryCard.css';

function InningsSummaryCard({ summaries = [] }) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  if (!summaries || summaries.length === 0) {
    return null;
  }

  const safeIndex = selectedIndex < summaries.length ? selectedIndex : 0;
  const current = summaries[safeIndex];
  const hasPrevious = summaries.length > 1;

  function handleCycle() {
    setSelectedIndex((prev) => (prev + 1) % summaries.length);
  }

  return (
    <section className="summary-card" aria-label="Innings AI summary">
      <div className="summary-card__header">
        <div>
          <span className="summary-card__eyebrow">
            {current.source === 'ai' ? 'AI Innings Summary' : 'Innings Summary'}
          </span>
          <h3 className="summary-card__title">
            Rd {current.matchRound} · Innings {current.innings}
          </h3>
        </div>
        {hasPrevious && (
          <button
            type="button"
            className="summary-card__toggle"
            onClick={handleCycle}
          >
            {safeIndex === 0 ? 'Previous Innings' : 'Latest Innings'}
          </button>
        )}
      </div>

      <div className="summary-card__body">
        <div className="summary-card__score">{current.scoreLine}</div>
        <p className="summary-card__text">{current.summary}</p>
        <ol className="summary-highlights">
          {(current.highlights || []).slice(0, 3).map((item, idx) => (
            <li key={idx} className="summary-highlights__item">
              <span className="summary-highlights__num">{idx + 1}</span>
              <span>{item}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export default InningsSummaryCard;
