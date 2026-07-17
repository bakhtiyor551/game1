import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { RunStatus } from '@prisma/client';
import { authMiddleware, AuthedRequest } from '../middleware/auth';
import { prisma } from '../prisma';
import { env } from '../config';
import { restoreEnergy, publicUser } from '../services/userService';
import { createCombatState, CombatCard } from '../services/combatEngine';
import { clearCombat, loadCombat, publicCombatView, saveCombat } from '../services/combatSession';

const router = Router();
router.use(authMiddleware);

router.post('/start', async (req: AuthedRequest, res) => {
  const userId = req.user!.userId;
  const user = await restoreEnergy(userId);

  if (user.energy < env.runEnergyCost) {
    return res.status(400).json({ success: false, error: 'Not enough energy' });
  }

  const active = await prisma.run.findFirst({
    where: { userId, status: RunStatus.ACTIVE },
  });
  if (active) {
    const combat = await loadCombat(active.id);
    return res.json({
      success: true,
      resumed: true,
      run_id: active.id,
      floor: active.floor,
      energy_left: user.energy,
      combat: combat ? publicCombatView(combat) : null,
    });
  }

  const deckCards = await prisma.userCard.findMany({
    where: { userId, isInDeck: true },
    include: { card: true },
  });
  if (deckCards.length < 10) {
    return res.status(400).json({ success: false, error: 'Deck must have at least 10 cards' });
  }

  const floor = 1;
  const opponent =
    (await prisma.opponent.findFirst({
      where: { floorMin: { lte: floor }, floorMax: { gte: floor } },
      orderBy: { id: 'asc' },
    })) || (await prisma.opponent.findFirst());

  if (!opponent) {
    return res.status(500).json({ success: false, error: 'No opponents configured' });
  }

  const runId = `run_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { energy: { decrement: env.runEnergyCost } },
    }),
    prisma.run.create({
      data: {
        id: runId,
        userId,
        floor,
        opponentId: opponent.id,
        energySpent: env.runEnergyCost,
        status: RunStatus.ACTIVE,
      },
    }),
  ]);

  const deck: CombatCard[] = deckCards.map((uc) => ({
    userCardId: uc.id,
    cardId: uc.cardId,
    name: uc.card.name,
    type: uc.card.type,
    energyCost: uc.card.energyCost,
    baseValue: uc.card.baseValue,
    effectKey: uc.card.effectKey as CombatCard['effectKey'],
    description: uc.card.description,
    flavor: uc.card.flavor,
  }));

  const combat = createCombatState({
    runId,
    userId,
    floor,
    deck,
    enemyName: opponent.name,
    enemyMaxStress: opponent.maxStress,
    enemyAttackPower: opponent.attackPower,
  });
  await saveCombat(combat);

  const updated = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

  return res.json({
    success: true,
    run_id: runId,
    floor,
    energy_left: updated.energy,
    opponents: [
      {
        id: opponent.id,
        name: opponent.name,
        hp: opponent.maxStress,
      },
    ],
    combat: publicCombatView(combat),
  });
});

router.get('/:id', async (req: AuthedRequest, res) => {
  const run = await prisma.run.findFirst({
    where: { id: req.params.id, userId: req.user!.userId },
    include: { opponent: true },
  });
  if (!run) return res.status(404).json({ success: false, error: 'Run not found' });
  const combat = await loadCombat(run.id);
  return res.json({
    success: true,
    run: {
      run_id: run.id,
      floor: run.floor,
      status: run.status,
      opponent: { id: run.opponent.id, name: run.opponent.name, hp: run.opponent.maxStress },
      reward_soft: run.rewardSoft,
      reward_xp: run.rewardXp,
    },
    combat: combat ? publicCombatView(combat) : null,
  });
});

router.post('/:id/abandon', async (req: AuthedRequest, res) => {
  const run = await prisma.run.findFirst({
    where: { id: req.params.id, userId: req.user!.userId, status: RunStatus.ACTIVE },
  });
  if (!run) return res.status(404).json({ success: false, error: 'Active run not found' });
  await prisma.run.update({ where: { id: run.id }, data: { status: RunStatus.ABANDONED } });
  await clearCombat(run.id);
  return res.json({ success: true });
});

router.post('/:id/complete', async (req: AuthedRequest, res) => {
  const run = await prisma.run.findFirst({
    where: { id: req.params.id, userId: req.user!.userId },
  });
  if (!run) return res.status(404).json({ success: false, error: 'Run not found' });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.userId } });
  return res.json({
    success: true,
    run: {
      run_id: run.id,
      status: run.status,
      reward_soft: run.rewardSoft,
      reward_xp: run.rewardXp,
    },
    user: publicUser(user),
  });
});

export default router;
