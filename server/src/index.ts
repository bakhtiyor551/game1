import express from 'express';
import cors from 'cors';
import http from 'http';
import { env } from './config';
import { initSessionStore } from './services/sessionStore';
import { authMiddleware, AuthedRequest } from './middleware/auth';
import { getMe } from './services/userService';
import authRoutes from './routes/auth';
import cardsRoutes from './routes/cards';
import runsRoutes from './routes/runs';
import { setupSocket } from './socket/battle';

async function main() {
  await initSessionStore();

  const app = express();
  app.use(
    cors({
      origin: [env.clientOrigin, 'http://localhost', 'http://127.0.0.1', 'http://localhost:80'],
      credentials: true,
    }),
  );
  app.use(express.json());

  app.get('/api/v1/health', (_req, res) => {
    res.json({ success: true, service: 'office-wars-api', env: env.nodeEnv });
  });

  app.use('/api/v1/auth', authRoutes);
  app.get('/api/v1/me', authMiddleware, (req, res) => getMe(req as AuthedRequest, res));
  app.use('/api/v1/cards', cardsRoutes);
  app.use('/api/v1/runs', runsRoutes);

  const server = http.createServer(app);
  setupSocket(server);

  server.listen(env.port, () => {
    console.log(`Office Wars API on :${env.port}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
