const { WebSocketServer } = require('ws');

function attachWebSocketHub(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    console.log('WebSocket client connected to /ws');

    ws.send(
      JSON.stringify({
        type: 'connected',
        message: 'Krikbuzz WS ready'
      })
    );

    ws.on('error', (err) => {
      console.error('WebSocket error:', err.message);
    });
  });

  return wss;
}

module.exports = attachWebSocketHub;
