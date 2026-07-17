import dotenv from 'dotenv';
dotenv.config();

export const env = {
  port: Number(process.env.PORT || 3001),
  databaseUrl: process.env.DATABASE_URL || '',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  jwtSecret: process.env.JWT_SECRET || 'office_wars_dev_secret_change_me',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  runEnergyCost: Number(process.env.RUN_ENERGY_COST || 15),
  nodeEnv: process.env.NODE_ENV || 'development',
};
