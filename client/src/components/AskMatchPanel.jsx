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

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [asking, setAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);
  const recognitionRef = useRef(null);
  const transcriptRef = useRef('');

  const voiceSupported = Boolean(getSpeechRecognitionCtor());
  const ttsSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    if (endRef.current) {
      endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [history.length, asking]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch (err) {
          // Ignore teardown errors on unmount.
        }
      }
      if (ttsSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [ttsSupported]);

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

  function handleToggleVoice() {
    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }

    setError('');
    transcriptRef.current = '';

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    recognition.onstart = () => {
      setListening(true);
    };

    recognition.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i += 1) {
        combined += event.results[i][0].transcript;
      }
      const cleaned = combined.trim();
      transcriptRef.current = cleaned;
      setQuestion(cleaned);
    };

    recognition.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setError('Microphone error. Please check mic permission or type your question.');
      }
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      const spoken = transcriptRef.current.trim();
      transcriptRef.current = '';
      if (spoken) {
        void submitQuestion(spoken);
      }
    };

    try {
      recognition.start();
    } catch (err) {
      setListening(false);
      setError('Unable to start voice recognition right now.');
    }
  }

  function handleSpeakAnswer(text) {
    if (!ttsSupported || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-IN';
    utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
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
            disabled={asking || listening}
          >
            {chip}
          </button>
        ))}
      </div>

      <div className="ask-history" role="log" aria-live="polite">
        {history.length === 0 ? (
          <p className="ask-empty">
            Tap a question above, ask by voice, or type about the live score,
            top scorers, wickets, or overs. Unrecorded info like stadium weather
            or toss will be politely declined.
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
              <div className="ask-msg__meta">
                <span className="ask-msg__label">
                  {item.role === 'user' ? 'You' : 'Match Analyst'}
                </span>
                {item.role === 'ai' && ttsSupported && (
                  <button
                    type="button"
                    className="ask-speak-btn"
                    onClick={() => handleSpeakAnswer(item.text)}
                    aria-label="Read answer aloud"
                    title="Read answer aloud"
                  >
                    Read answer
                  </button>
                )}
              </div>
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

      {listening && (
        <div className="ask-listening-pill" role="status" aria-live="polite">
          <span className="ask-listening-dot" aria-hidden="true" />
          Listening... speak your question
        </div>
      )}

      {error && (
        <div className="ask-error" role="alert">
          {error}
        </div>
      )}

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
            type="button"
            className={
              listening ? 'ask-mic-btn ask-mic-btn--active' : 'ask-mic-btn'
            }
            onClick={handleToggleVoice}
            disabled={!voiceSupported || asking}
            aria-label="Ask by voice"
            title={
              voiceSupported
                ? listening
                  ? 'Stop listening'
                  : 'Ask by voice'
                : 'Voice input works in Chrome/Edge'
            }
          >
            {listening ? 'Stop' : 'Mic'}
          </button>
          <button
            type="submit"
            className="ask-send-btn"
            disabled={asking || listening || !question.trim()}
          >
            {asking ? 'Asking...' : 'Ask'}
          </button>
        </form>
      </div>
    </section>
  );
}

export default AskMatchPanel;
