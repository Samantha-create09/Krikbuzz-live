const http = require('http');
const path = require('path');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const seedAdmin = require('./services/seedAdmin');
const { startDemoSimulator } = require('./services/ballSimulator');
const app = require('./app');
const { attachWebSocketHub } = require('./ws/hub');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const PORT = process.env.PORT || 5000;

async function startServer() {
  await connectDB();
  await seedAdmin();

  const server = http.createServer(app);
  // Attach the WS hub before starting the simulator so early ball events are never missed.
  attachWebSocketHub(server);
  await startDemoSimulator();

  server.listen(PORT, () => {
    console.log(`Krikbuzz Live server listening on port ${PORT}`);
  });
}

startServer();
