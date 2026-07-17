import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware, AuthedRequest } from '../middleware/auth';
import { prisma } from '../prisma';

const router = Router();

router.use(authMiddleware);

function mapCard(uc: {
  id: number;
  level: number;
  isInDeck: boolean;
  card: {
    id: number;
    name: string;
    type: string;
    energyCost: number;
    description: string | null;
    baseValue: number;
    rarity: string;
    effectKey: string;
    flavor: string | null;
  };
}) {
  return {
    user_card_id: uc.id,
    level: uc.level,
    is_in_deck: uc.isInDeck,
    card: {
      id: uc.card.id,
      name: uc.card.name,
      type: uc.card.type,
      energy_cost: uc.card.energyCost,
      description: uc.card.description,
      base_value: uc.card.baseValue,
      rarity: uc.card.rarity,
      effect_key: uc.card.effectKey,
      flavor: uc.card.flavor,
    },
  };
}

router.get('/catalog', async (_req, res) => {
  const cards = await prisma.card.findMany({ orderBy: { id: 'asc' } });
  res.json({
    success: true,
    cards: cards.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      energy_cost: c.energyCost,
      description: c.description,
      base_value: c.baseValue,
      rarity: c.rarity,
      effect_key: c.effectKey,
      flavor: c.flavor,
    })),
  });
});

router.get('/', async (req: AuthedRequest, res) => {
  const cards = await prisma.userCard.findMany({
    where: { userId: req.user!.userId },
    include: { card: true },
    orderBy: { id: 'asc' },
  });
  res.json({ success: true, cards: cards.map(mapCard) });
});

router.get('/deck', async (req: AuthedRequest, res) => {
  const cards = await prisma.userCard.findMany({
    where: { userId: req.user!.userId, isInDeck: true },
    include: { card: true },
    orderBy: { id: 'asc' },
  });
  res.json({ success: true, cards: cards.map(mapCard), count: cards.length });
});

const putSchema = z.object({
  user_card_ids: z.array(z.number().int().positive()).min(10).max(20),
});

router.put('/deck', async (req: AuthedRequest, res) => {
  const parsed = putSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: 'Deck must contain 10–20 cards' });
  }
  const ids = [...new Set(parsed.data.user_card_ids)];
  if (ids.length < 10 || ids.length > 20) {
    return res.status(400).json({ success: false, error: 'Deck must contain 10–20 unique cards' });
  }

  const owned = await prisma.userCard.findMany({
    where: { userId: req.user!.userId, id: { in: ids } },
  });
  if (owned.length !== ids.length) {
    return res.status(400).json({ success: false, error: 'Some cards are not owned' });
  }

  await prisma.$transaction([
    prisma.userCard.updateMany({
      where: { userId: req.user!.userId },
      data: { isInDeck: false },
    }),
    prisma.userCard.updateMany({
      where: { userId: req.user!.userId, id: { in: ids } },
      data: { isInDeck: true },
    }),
  ]);

  const deck = await prisma.userCard.findMany({
    where: { userId: req.user!.userId, isInDeck: true },
    include: { card: true },
  });

  return res.json({ success: true, cards: deck.map(mapCard), count: deck.length });
});

export default router;
