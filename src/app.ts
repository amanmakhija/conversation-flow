import express, { Request, Response, NextFunction } from 'express';
import morgan from 'morgan';
import { apiLimiter } from './middlewares/rateLimiter';
import errorHandler from './middlewares/errorHandler';
import conversationRoutes from './routes/conversationRoutes';
import adminRoutes from './routes/adminRoutes';
import logger from './utils/logger';
import AppError from './utils/AppError';
import { ErrorCode } from './types';

const app = express();

// ─── Body parsing ──────────────────────────────────────────────────────────
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: false }));

// ─── HTTP request logging ──────────────────────────────────────────────────
if (process.env.NODE_ENV !== 'test') {
  app.use(
    morgan('combined', {
      stream: { write: (msg: string) => logger.http(msg.trim()) },
    })
  );
}

// ─── Rate limiting ─────────────────────────────────────────────────────────
app.use('/api/', apiLimiter);

// ─── Health check ──────────────────────────────────────────────────────────
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ─── Routes ────────────────────────────────────────────────────────────────
app.use('/api/v1/conversations', conversationRoutes);
app.use('/api/v1/admin', adminRoutes);

// ─── 404 handler ──────────────────────────────────────────────────────────
app.all('*', (req: Request, _res: Response, next: NextFunction) => {
  next(new AppError(`Route ${req.method} ${req.originalUrl} not found.`, 404, ErrorCode.INTERNAL_ERROR));
});

// ─── Global error handler ─────────────────────────────────────────────────
app.use(errorHandler);

export default app;
