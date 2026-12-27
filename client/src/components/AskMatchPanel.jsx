import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client';
import './AskMatchPanel.css';

const STARTER_QUESTIONS = [
  'Who is the top scorer?',
  'Who has taken the most wickets?',
  'What is the current run rate and target?',
  'Which over had the most runs?',
  'What is the stadium weather right now?'
];

function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    if (endRef.current) {
      endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [history.length, asking]);

  async function submitQuestion(rawQuestion) {
    const clean = rawQuestion.trim();
    if (!clean || asking) return;

    setAsking(true);
    setError('');
    setQuestion('');

    const entryId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setHistory((prev) => [
      ...prev,
      { id: `${entryId}-q`, role: 'user', text: clean }
    ]);

    try {
      const data = await apiRequest(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: clean })
      });

      setHistory((prev) => [
        ...prev,
        {
          id: `${entryId}-a`,
          role: 'ai',
          text: data.answer,
          source: data.source
        }
      ]);
    } catch (err) {
      setError(err.message || 'Unable to get an answer right now.');
    } finally {
      setAsking(false);
    }
  }

  function handleFormSubmit(event) {
    event.preventDefault();
    submitQuestion(question);
  }

  return (
    <section className="ask-panel" aria-label="Ask the match AI analyst">
      <div className="ask-panel__header">
        <h2 className="ask-panel__title">Ask the Match</h2>
        <span className="ask-grounding-badge">
          Grounded in live match data · Zero invented stats
        </span>
      </div>

      <div className="ask-chips" aria-label="Starter questions">
        {STARTER_QUESTIONS.map((chip) => (
          <button
            key={chip}
            type="button"
            className="ask-chip"
            onClick={() => submitQuestion(chip)}
            disabled={asking}
          >
            {chip}
          </button>
        ))}
      </div>

      <div className="ask-history" role="log" aria-live="polite">
        {history.length === 0 ? (
          <p className="ask-empty">
            Tap a question above or ask anything about the live score, top
            scorers, wickets, or overs. Unrecorded info like stadium weather or
            toss will be politely declined.
          </p>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              className={
                item.role === 'user'
                  ? 'ask-msg ask-msg--user'
                  : 'ask-msg ask-msg--ai'
              }
            >
              <span className="ask-msg__label">
                {item.role === 'user' ? 'You' : 'Match Analyst'}
              </span>
              <div
                className={
                  item.role === 'user'
                    ? 'ask-msg__bubble ask-msg__bubble--user'
                    : 'ask-msg__bubble ask-msg__bubble--ai'
                }
              >
                {item.text}
              </div>
            </div>
          ))
        )}

        {asking && (
          <div className="ask-msg ask-msg--ai">
            <span className="ask-msg__label">Match Analyst</span>
            <div className="ask-msg__bubble ask-msg__bubble--ai ask-msg__bubble--loading">
              Checking verified match stats...
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div className="ask-error" role="alert">
          {error}
        </div>
      )}

      {/* Flex row leaves clean space beside the input for a Voice Mic button in Phase 8. */}
      <div className="ask-composer-wrap">
        <form className="ask-composer" onSubmit={handleFormSubmit}>
          <input
            type="text"
            className="ask-input"
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              if (error) setError('');
            }}
            maxLength={300}
            placeholder="Ask about this match..."
            aria-label="Ask the match question"
            disabled={asking}
          />
          <button
            type="submit"
            className="ask-send-btn"
            disabled={asking || !question.trim()}
          >
            {asking ? 'Asking...' : 'Ask'}
          </button>
        </form>
      </div>
    </section>
  );
}

export default AskMatchPanel;
