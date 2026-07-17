import { PrismaClient, CardType, CardRarity } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const CARDS = [
  {
    name: 'Выпить эспрессо',
    type: CardType.BUFF,
    energyCost: 1,
    description: 'Накидывает +2 энергии на следующий ход.',
    baseValue: 2,
    rarity: CardRarity.COMMON,
    effectKey: 'next_energy',
    flavor: 'Двойной шот прямо в нервную систему!',
  },
  {
    name: 'Перевести стрелки',
    type: CardType.DEFENSE,
    energyCost: 2,
    description: 'Дает +8 «Пофигизма» (блокирует входящий стресс).',
    baseValue: 8,
    rarity: CardRarity.COMMON,
    effectKey: 'gain_block',
    flavor: 'Это задача отдела маркетинга, а не моя',
  },
  {
    name: 'Душный аргумент',
    type: CardType.ATTACK,
    energyCost: 1,
    description: 'Наносит конкуренту 6 единиц стресса.',
    baseValue: 6,
    rarity: CardRarity.COMMON,
    effectKey: 'deal_stress',
    flavor: 'А в регламенте от 2018 года написано иначе...',
  },
  {
    name: 'Пассивная агрессия',
    type: CardType.DEBUFF,
    energyCost: 2,
    description: 'Наносит 4 стресса и накладывает статус «Обида» (+2 урона каждый ход).',
    baseValue: 4,
    rarity: CardRarity.RARE,
    effectKey: 'deal_stress_and_grudge',
    flavor: 'С уважением, как и всегда...',
  },
  {
    name: 'Созвон в Zoom',
    type: CardType.ATTACK,
    energyCost: 1,
    description: 'Наносит 5 стресса.',
    baseValue: 5,
    rarity: CardRarity.COMMON,
    effectKey: 'deal_stress',
    flavor: 'Камера выключена, микрофон включён на всю.',
  },
  {
    name: 'Отпуск по трудовому',
    type: CardType.DEFENSE,
    energyCost: 1,
    description: 'Дает +5 Пофигизма.',
    baseValue: 5,
    rarity: CardRarity.COMMON,
    effectKey: 'gain_block',
    flavor: 'Заявление уже на столе у HR.',
  },
  {
    name: 'Ctrl+Z по письму',
    type: CardType.UTILITY,
    energyCost: 0,
    description: 'Снимает 4 стресса с себя.',
    baseValue: 4,
    rarity: CardRarity.COMMON,
    effectKey: 'heal_stress',
    flavor: 'Ещё никто не прочитал. Вроде.',
  },
  {
    name: 'Дедлайн вчера',
    type: CardType.ATTACK,
    energyCost: 2,
    description: 'Наносит 10 стресса.',
    baseValue: 10,
    rarity: CardRarity.RARE,
    effectKey: 'deal_stress',
    flavor: 'Клиент уже нервничает. Отлично.',
  },
  {
    name: 'Корпоративный мем',
    type: CardType.BUFF,
    energyCost: 1,
    description: '+1 энергии сейчас и +3 Пофигизма.',
    baseValue: 3,
    rarity: CardRarity.COMMON,
    effectKey: 'energy_and_block',
    flavor: 'В чате отдела уже 47 реакций.',
  },
  {
    name: 'Эскалация на тимлида',
    type: CardType.ATTACK,
    energyCost: 3,
    description: 'Наносит 14 стресса.',
    baseValue: 14,
    rarity: CardRarity.EPIC,
    effectKey: 'deal_stress',
    flavor: '«По-хорошему уже обсуждали».',
  },
];

const OPPONENTS = [
  { name: 'Коллега-душнила', maxStress: 50, attackPower: 7, floorMin: 1, floorMax: 1 },
  { name: 'HR с улыбкой', maxStress: 55, attackPower: 8, floorMin: 1, floorMax: 2 },
  { name: 'Тимлид «на пять минут»', maxStress: 70, attackPower: 10, floorMin: 2, floorMax: 3 },
];

async function main() {
  for (const card of CARDS) {
    const existing = await prisma.card.findFirst({ where: { name: card.name } });
    if (existing) {
      await prisma.card.update({ where: { id: existing.id }, data: card });
    } else {
      await prisma.card.create({ data: card });
    }
  }

  for (const opp of OPPONENTS) {
    const existing = await prisma.opponent.findFirst({ where: { name: opp.name } });
    if (existing) {
      await prisma.opponent.update({ where: { id: existing.id }, data: opp });
    } else {
      await prisma.opponent.create({ data: opp });
    }
  }

  const email = 'player@corporate.com';
  const passwordHash = await bcrypt.hash('password123', 10);
  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        nickname: 'Junior_Ivan',
        softCurrency: 1000,
        energy: 100,
      },
    });
  }

  const allCards = await prisma.card.findMany();
  const starterNames = [
    'Выпить эспрессо',
    'Перевести стрелки',
    'Душный аргумент',
    'Пассивная агрессия',
    'Созвон в Zoom',
    'Отпуск по трудовому',
    'Ctrl+Z по письму',
    'Дедлайн вчера',
    'Корпоративный мем',
    'Эскалация на тимлида',
  ];

  const existingUserCards = await prisma.userCard.count({ where: { userId: user.id } });
  if (existingUserCards === 0) {
    let deckCount = 0;
    for (const name of starterNames) {
      const card = allCards.find((c) => c.name === name);
      if (!card) continue;
      const inDeck = deckCount < 10;
      await prisma.userCard.create({
        data: {
          userId: user.id,
          cardId: card.id,
          isInDeck: inDeck,
          level: 1,
        },
      });
      if (inDeck) deckCount += 1;
    }
  }

  console.log('Seed OK:', { user: email, cards: allCards.length, password: 'password123' });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
