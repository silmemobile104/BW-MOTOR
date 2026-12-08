const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const morgan = require('morgan');
const apiRoutes = require('./routes');
const { errorHandler } = require('./middlewares/errorHandler');

const app = express();

// Trust proxy when deployed on Render.com (for secure HttpOnly cookies behind reverse proxy)
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false, // Allows Tailwind CDN, Lucide CDN, and Google Fonts cleanly
    crossOriginEmbedderPolicy: false,
  })
);
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// API Routes
app.use('/api', apiRoutes);

// Static Frontend (Single Repo Render.com Deployment)
const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir));

// Fallback for SPA navigation
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ success: false, message: 'ไม่พบเส้นทาง API ที่ร้องขอ' });
  }
  return res.sendFile(path.join(publicDir, 'index.html'));
});

app.use(errorHandler);

module.exports = app;
