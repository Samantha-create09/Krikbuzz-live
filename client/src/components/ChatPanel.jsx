import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client';
import './ChatPanel.css';

const MAX_LENGTH = 300;

function formatTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function ChatPanel({
  matchId,
  messages,
  loading,
  user,
  onMessageSent,
  onOpenAuth
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const endRef = useRef(null);

  useEffect(() => {
    if (endRef.current) {
      endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length]);

  async function handleSubmit(event) {
    event.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || sending) return;

    setSending(true);
    setFeedback(null);

    try {
      const data = await apiRequest(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ text: cleanText })
      });
      if (data.message && onMessageSent) {
        onMessageSent(data.message);
      }
      setText('');
    } catch (err) {
      if (err.status === 422) {
        const reason = err.data && err.data.reason ? err.data.reason : '';
        setFeedback({
          type: 'blocked',
          text: reason
            ? `Message blocked by AI moderation: ${reason}`
            : 'Message blocked by AI moderation.'
        });
      } else if (err.status === 429) {
        setFeedback({
          type: 'ratelimit',
          text: 'Slow down! Max 5 messages per 10 seconds.'
        });
      } else {
        setFeedback({
          type: 'error',
          text: err.message || 'Unable to send message.'
        });
      }
    } finally {
      setSending(false);
    }
  }

  const alertClass =
    feedback && feedback.type === 'blocked'
      ? 'chat-alert chat-alert--blocked'
      : feedback && feedback.type === 'ratelimit'
        ? 'chat-alert chat-alert--ratelimit'
        : 'chat-alert chat-alert--error';

  return (
    <section className="chat-panel" aria-label="Live fan chat">
      <div className="chat-panel__header">
        <h2 className="chat-panel__title">Fan Chat</h2>
        <span className="chat-panel__hint">AI-moderated · 5 msg / 10s</span>
      </div>

      <div className="chat-messages" role="log" aria-live="polite">
        {loading ? (
          <p className="chat-empty">Loading fan chat...</p>
        ) : messages.length === 0 ? (
          <p className="chat-empty">
            No fan messages yet — start the match buzz!
          </p>
        ) : (
          messages.map((msg) => {
            const isMine = user && msg.userId === user.id;
            return (
              <div
                key={msg.id}
                className={
                  isMine
                    ? 'chat-bubble-row chat-bubble-row--mine'
                    : 'chat-bubble-row'
                }
              >
                <div className="chat-meta">
                  <span className="chat-sender">
                    {isMine ? 'You' : msg.userName}
                  </span>
                  {msg.userRole === 'admin' && (
                    <span className="chat-admin-pill">ADMIN</span>
                  )}
                  <span>{formatTime(msg.createdAt)}</span>
                </div>
                <div
                  className={
                    isMine ? 'chat-bubble chat-bubble--mine' : 'chat-bubble'
                  }
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {user ? (
        <div className="chat-composer-wrap">
          {feedback && (
            <div className={alertClass} role="alert">
              {feedback.text}
            </div>
          )}

          <form className="chat-composer" onSubmit={handleSubmit}>
            <div className="chat-input-row">
              <input
                type="text"
                className="chat-input"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (feedback) setFeedback(null);
                }}
                maxLength={MAX_LENGTH}
                placeholder="React to the match..."
                aria-label="Chat message"
                disabled={sending}
              />
              <button
                type="submit"
                className="chat-send-btn"
                disabled={sending || !text.trim()}
              >
                {sending ? 'Sending...' : 'Send'}
              </button>
            </div>
            <div className="chat-composer__footer">
              <span>Keep it respectful — passionate cricket banter welcome.</span>
              <span>
                {text.length}/{MAX_LENGTH}
              </span>
            </div>
          </form>
        </div>
      ) : (
        <div className="chat-login-bar">
          <span className="chat-login-bar__text">
            Log in to join fan chat
          </span>
          <button
            type="button"
            className="chat-login-btn"
            onClick={onOpenAuth}
          >
            Log In
          </button>
        </div>
      )}
    </section>
  );
}

export default ChatPanel;
