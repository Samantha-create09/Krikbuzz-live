const WICKET_ALERTS_KEY = 'krikbuzz_wicket_alerts';

export function isNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getWicketAlertsPreference() {
  if (!isNotificationSupported()) {
    return false;
  }
  return (
    localStorage.getItem(WICKET_ALERTS_KEY) === 'true' &&
    Notification.permission === 'granted'
  );
}

export function setWicketAlertsPreference(enabled) {
  localStorage.setItem(WICKET_ALERTS_KEY, enabled ? 'true' : 'false');
}

export async function requestWicketAlertPermission() {
  if (!isNotificationSupported()) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') {
    setWicketAlertsPreference(true);
    return 'granted';
  }
  if (Notification.permission === 'denied') {
    setWicketAlertsPreference(false);
    return 'denied';
  }

  const result = await Notification.requestPermission();
  setWicketAlertsPreference(result === 'granted');
  return result;
}

export async function sendWicketNotification(ball, scoreboard) {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return;
  }

  const outBatter = ball.dismissedBatter || ball.batter || 'Batter';
  const dismissal = ball.wicketType
    ? ball.wicketType.charAt(0).toUpperCase() + ball.wicketType.slice(1)
    : 'Out';
  const scoreInfo = scoreboard
    ? `${scoreboard.battingTeam} ${scoreboard.runs}/${scoreboard.wickets} (${scoreboard.overs} ov)`
    : '';

  const title = `WICKET! ${outBatter} OUT!`;
  const options = {
    body: `${dismissal} by ${ball.bowler}${scoreInfo ? ` · ${scoreInfo}` : ''}`,
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: `wicket-${ball.seq}`
  };

  try {
    // Prefer the Service Worker notification API so alerts work cleanly in installed PWAs.
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return;
      }
    }
    new Notification(title, options);
  } catch (err) {
    // Silently skip if the browser blocks background notifications in this context.
  }
}
