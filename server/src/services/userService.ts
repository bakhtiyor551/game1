import { Response } from 'express';
import { AuthedRequest } from '../middleware/auth';
import { prisma } from '../prisma';
import { env } from '../config';

const ENERGY_MAX = 100;
const ENERGY_RESTORE_PER_HOUR = 10;

export async function restoreEnergy(userId: number) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const now = new Date();
  const hours = Math.floor((now.getTime() - user.lastEnergyRestore.getTime()) / (1000 * 60 * 60));
  if (hours <= 0 || user.energy >= ENERGY_MAX) {
    return user;
  }
  const restored = Math.min(ENERGY_MAX, user.energy + hours * ENERGY_RESTORE_PER_HOUR);
  return prisma.user.update({
    where: { id: userId },
    data: {
      energy: restored,
      lastEnergyRestore: now,
    },
  });
}

export function publicUser(user: {
  id: number;
  email: string;
  nickname: string;
  level: number;
  experience: number;
  softCurrency: number;
  hardCurrency: number;
  energy: number;
}) {
  return {
    id: user.id,
    email: user.email,
    nickname: user.nickname,
    level: user.level,
    experience: user.experience,
    soft_currency: user.softCurrency,
    hard_currency: user.hardCurrency,
    energy: user.energy,
  };
}

export async function getMe(req: AuthedRequest, res: Response) {
  if (!req.user) return res.status(401).json({ success: false, error: 'Unauthorized' });
  const user = await restoreEnergy(req.user.userId);
  return res.json({ success: true, user: publicUser(user), run_energy_cost: env.runEnergyCost });
}
