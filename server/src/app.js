const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const healthRouter = require('./routes/health');
const authRouter = require('./routes/auth');
const matchesRouter = require('./routes/matches');

const app = express();

app.use(cors());
app.use(express.json());

app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);

// Serve the built React app from the same Express server in production (and when dist exists)
// so Railway deploys both API and frontend under a single URL with no CORS mismatch.
const clientDistPath = path.resolve(__dirname, '../../client/dist');
const shouldServeClient =
  process.env.NODE_ENV === 'production' || fs.existsSync(clientDistPath);

if (shouldServeClient && fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));

  // SPA fallback: return index.html for client-side GET routes while letting /api and /ws pass through.
  app.use((req, res, next) => {
    if (
      req.method !== 'GET' ||
      req.path.startsWith('/api') ||
      req.path.startsWith('/ws')
    ) {
      return next();
    }

    return res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

module.exports = app;
