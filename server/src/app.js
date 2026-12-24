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

const clientDistPath = path.resolve(__dirname, '../../client/dist');
const shouldServeClient =
  process.env.NODE_ENV === 'production' || fs.existsSync(clientDistPath);

if (shouldServeClient && fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));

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
