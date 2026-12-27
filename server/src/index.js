const http = require('http');
const path = require('path');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const seedAdmin = require('./services/seedAdmin');
const { initRealtimeBus } = require('./services/realtimeBus');
const { startDemoSimulator } = require('./services/ballSimulator');
const { initPredictionScoringListener } = require('./services/predictionService');
const { initAiCommentaryListener } = require('./services/aiCommentaryService');
const { initInningsSummaryListener } = require('./services/inningsSummaryService');
const app = require('./app');
const { attachWebSocketHub } = require('./ws/hub');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const PORT = process.env.PORT || 5000;

async function startServer() {
  await connectDB();
  await seedAdmin();
  await initRealtimeBus();

  const server = http.createServer(app);
  // Attach WS hub and event listeners before starting the simulator
  // so no early ball, commentary, overComplete, or inningsComplete event is missed.
  attachWebSocketHub(server);
  initPredictionScoringListener();
  initAiCommentaryListener();
  initInningsSummaryListener();
  await startDemoSimulator();

  server.listen(PORT, () => {
    console.log(`Krikbuzz Live server listening on port ${PORT}`);
  });
}

startServer();
