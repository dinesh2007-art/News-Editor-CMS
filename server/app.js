const path = require('path');
const express = require('express');
const helmet = require('helmet');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const sectionRoutes = require('./routes/sectionRoutes');
const tagRoutes = require('./routes/tagRoutes');
const articleRoutes = require('./routes/articleRoutes');
const articleController = require('./controllers/articleController');
const feedRoutes = require('./routes/feedRoutes');
const feedController = require('./controllers/feedController');
const { setOnPublishHook } = articleController;
const { generateFeedFile } = require('./services/feedService');

function createApp() {
  const app = express();

  setOnPublishHook(() => generateFeedFile());

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'"],
        },
      },
    })
  );

  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/sections', sectionRoutes);
  app.use('/api/tags', tagRoutes);
  app.use('/api/articles', articleRoutes);
  app.get('/api/authors', articleController.listPublishedAuthors);
  app.use('/api/feed', feedRoutes);
  app.get('/api/feed.xml', feedController.getFeed);

  const clientDir = path.join(__dirname, '..', 'client');
  app.use(express.static(path.join(clientDir, 'pages')));
  app.use('/css', express.static(path.join(clientDir, 'assets', 'css')));
  app.use('/js', express.static(path.join(clientDir, 'js')));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
