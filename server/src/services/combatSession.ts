import { sessionDel, sessionGet, sessionSet } from './sessionStore';
import { CombatState, publicCombatView } from './combatEngine';
import { prisma } from '../prisma';
import { RunStatus } from '@prisma/client';

const keyFor = (runId: string) => `combat:${runId}`;

export async function saveCombat(state: CombatState): Promise<void> {
  await sessionSet(keyFor(state.runId), JSON.stringify(state), 60 * 60 * 2);
}

export async function loadCombat(runId: string): Promise<CombatState | null> {
  const raw = await sessionGet(keyFor(runId));
  if (!raw) return null;
  return JSON.parse(raw) as CombatState;
}

export async function clearCombat(runId: string): Promise<void> {
  await sessionDel(keyFor(runId));
}

export async function finalizeRunIfNeeded(state: CombatState) {
  if (state.status === 'active') return { already: false as const };

  const run = await prisma.run.findUnique({ where: { id: state.runId } });
  if (!run || run.status !== RunStatus.ACTIVE) {
    return { already: true as const, run };
  }

  if (state.status === 'victory') {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: state.userId } });
    let level = user.level;
    let experience = user.experience + state.rewardXp;
    const xpToLevel = level * 100;
    if (experience >= xpToLevel) {
      experience -= xpToLevel;
      level += 1;
    }

    await prisma.$transaction([
      prisma.run.update({
        where: { id: state.runId },
        data: {
          status: RunStatus.VICTORY,
          rewardSoft: state.rewardSoft,
          rewardXp: state.rewardXp,
        },
      }),
      prisma.user.update({
        where: { id: state.userId },
        data: {
          softCurrency: { increment: state.rewardSoft },
          experience,
          level,
        },
      }),
    ]);
  } else {
    await prisma.run.update({
      where: { id: state.runId },
      data: { status: RunStatus.DEFEAT },
    });
  }

  return { already: false as const };
}

export { publicCombatView };
