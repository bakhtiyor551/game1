import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../prisma';
import { signToken } from '../middleware/auth';
import { publicUser } from '../services/userService';

const router = Router();

const credsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  nickname: z.string().min(2).max(50).optional(),
});

router.post('/register', async (req, res) => {
  const parsed = credsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: 'Invalid payload' });
  }
  const { email, password, nickname } = parsed.data;
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return res.status(409).json({ success: false, error: 'Email already registered' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      nickname: nickname || email.split('@')[0].slice(0, 50),
    },
  });

  const cards = await prisma.card.findMany({ take: 10 });
  await prisma.userCard.createMany({
    data: cards.map((c, i) => ({
      userId: user.id,
      cardId: c.id,
      isInDeck: i < 10,
    })),
  });

  const token = signToken({ userId: user.id, email: user.email });
  return res.status(201).json({
    success: true,
    token,
    user: publicUser(user),
  });
});

router.post('/login', async (req, res) => {
  const parsed = credsSchema.omit({ nickname: true }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: 'Invalid payload' });
  }
  const { email, password } = parsed.data;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    return res.status(401).json({ success: false, error: 'Invalid credentials' });
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    return res.status(401).json({ success: false, error: 'Invalid credentials' });
  }
  const token = signToken({ userId: user.id, email: user.email });
  return res.json({
    success: true,
    token,
    user: publicUser(user),
  });
});

export default router;
