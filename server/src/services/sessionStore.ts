import Redis from 'ioredis';
import { env } from './config';

type MemoryStore = Map<string, { value: string; expiresAt?: number }>;

const memory: MemoryStore = new Map();

let redis: Redis | null = null;
let useMemory = false;

export async function initSessionStore(): Promise<void> {
  try {
    redis = new Redis(env.redisUrl, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      connectTimeout: 2000,
    });
    await redis.connect();
    await redis.ping();
    useMemory = false;
    console.log('[session] Redis connected');
  } catch (err) {
    useMemory = true;
    redis = null;
    console.warn('[session] Redis unavailable, using in-memory store', err instanceof Error ? err.message : err);
  }
}

function cleanupMemory() {
  const now = Date.now();
  for (const [key, entry] of memory.entries()) {
    if (entry.expiresAt && entry.expiresAt <= now) memory.delete(key);
  }
}

export async function sessionGet(key: string): Promise<string | null> {
  if (!useMemory && redis) {
    return redis.get(key);
  }
  cleanupMemory();
  const entry = memory.get(key);
  if (!entry) return null;
  if (entry.expiresAt && entry.expiresAt <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return entry.value;
}

export async function sessionSet(key: string, value: string, ttlSeconds = 3600): Promise<void> {
  if (!useMemory && redis) {
    await redis.set(key, value, 'EX', ttlSeconds);
    return;
  }
  memory.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function sessionDel(key: string): Promise<void> {
  if (!useMemory && redis) {
    await redis.del(key);
    return;
  }
  memory.delete(key);
}
