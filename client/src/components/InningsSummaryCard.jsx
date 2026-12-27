import { useState } from 'react';
import './InningsSummaryCard.css';

function InningsSummaryCard({ summaries = [] }) {
  const [selectedId, setSelectedId] = useState(null);

  if (!summaries || summaries.length === 0) {
    return null;
  }

  const visibleTabs = summaries.slice(0, 2);
  const matched = selectedId
    ? visibleTabs.find((item) => item.id === selectedId)
    : null;
  const current = matched || visibleTabs[0];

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
      </div>

      {visibleTabs.length > 1 && (
        <div
          className="summary-tabs"
          role="tablist"
          aria-label="Choose innings summary"
        >
          {visibleTabs.map((item, idx) => {
            const isActive = item.id === current.id;
            const prefix = idx === 0 ? 'Latest' : 'Previous';
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={
                  isActive
                    ? 'summary-tab summary-tab--active'
                    : 'summary-tab'
                }
                onClick={() => setSelectedId(item.id)}
              >
                {prefix} (Rd {item.matchRound} · Inn {item.innings})
              </button>
            );
          })}
        </div>
      )}

      <div className="summary-card__body" role="tabpanel">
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
