export type CardEffectKey =
  | 'deal_stress'
  | 'gain_block'
  | 'next_energy'
  | 'deal_stress_and_grudge'
  | 'heal_stress'
  | 'energy_and_block';

export interface CombatCard {
  userCardId: number;
  cardId: number;
  name: string;
  type: string;
  energyCost: number;
  baseValue: number;
  effectKey: CardEffectKey;
  description?: string | null;
  flavor?: string | null;
}

export interface CombatState {
  runId: string;
  userId: number;
  floor: number;
  turn: 'player' | 'enemy';
  playerEnergy: number;
  nextTurnBonusEnergy: number;
  playerStress: number;
  playerMaxStress: number;
  playerBlock: number;
  enemyId: string;
  enemyName: string;
  enemyStress: number;
  enemyMaxStress: number;
  enemyAttackPower: number;
  enemyGrudge: number;
  drawPile: CombatCard[];
  discardPile: CombatCard[];
  hand: CombatCard[];
  combatLog: string[];
  status: 'active' | 'victory' | 'defeat';
  rewardSoft: number;
  rewardXp: number;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function drawCards(state: CombatState, count: number) {
  for (let i = 0; i < count; i += 1) {
    if (state.drawPile.length === 0) {
      if (state.discardPile.length === 0) break;
      state.drawPile = shuffle(state.discardPile);
      state.discardPile = [];
      state.combatLog.push('Колода перемешана из сброса.');
    }
    const card = state.drawPile.shift();
    if (card) state.hand.push(card);
  }
}

export function createCombatState(input: {
  runId: string;
  userId: number;
  floor: number;
  deck: CombatCard[];
  enemyName: string;
  enemyMaxStress: number;
  enemyAttackPower: number;
}): CombatState {
  const state: CombatState = {
    runId: input.runId,
    userId: input.userId,
    floor: input.floor,
    turn: 'player',
    playerEnergy: 3,
    nextTurnBonusEnergy: 0,
    playerStress: 0,
    playerMaxStress: 100,
    playerBlock: 0,
    enemyId: 'enemy_1',
    enemyName: input.enemyName,
    enemyStress: 0,
    enemyMaxStress: input.enemyMaxStress,
    enemyAttackPower: input.enemyAttackPower,
    enemyGrudge: 0,
    drawPile: shuffle(input.deck),
    discardPile: [],
    hand: [],
    combatLog: [`Бой начат: ${input.enemyName}. Этаж ${input.floor}.`],
    status: 'active',
    rewardSoft: 50 + input.floor * 25,
    rewardXp: 40 + input.floor * 20,
  };
  drawCards(state, 5);
  return state;
}

function checkEnd(state: CombatState) {
  if (state.enemyStress >= state.enemyMaxStress) {
    state.status = 'victory';
    state.combatLog.push(`Победа! ${state.enemyName} выгорел.`);
  } else if (state.playerStress >= state.playerMaxStress) {
    state.status = 'defeat';
    state.combatLog.push('Ментальное выгорание. Забег проигран.');
  }
}

function applyCard(state: CombatState, card: CombatCard) {
  switch (card.effectKey) {
    case 'deal_stress':
      state.enemyStress += card.baseValue;
      state.combatLog.push(`Игрок разыграл «${card.name}»: +${card.baseValue} стресса врагу.`);
      break;
    case 'gain_block':
      state.playerBlock += card.baseValue;
      state.combatLog.push(`Игрок разыграл «${card.name}»: +${card.baseValue} Пофигизма.`);
      break;
    case 'next_energy':
      state.nextTurnBonusEnergy += card.baseValue;
      state.combatLog.push(`Игрок разыграл «${card.name}»: +${card.baseValue} энергии на следующий ход.`);
      break;
    case 'deal_stress_and_grudge':
      state.enemyStress += card.baseValue;
      state.enemyGrudge += 2;
      state.combatLog.push(
        `Игрок разыграл «${card.name}»: +${card.baseValue} стресса и статус «Обида» (+2/ход).`,
      );
      break;
    case 'heal_stress':
      state.playerStress = Math.max(0, state.playerStress - card.baseValue);
      state.combatLog.push(`Игрок разыграл «${card.name}»: −${card.baseValue} стресса.`);
      break;
    case 'energy_and_block':
      state.playerEnergy += 1;
      state.playerBlock += card.baseValue;
      state.combatLog.push(`Игрок разыграл «${card.name}»: +1 энергия и +${card.baseValue} Пофигизма.`);
      break;
    default:
      state.enemyStress += card.baseValue;
      state.combatLog.push(`Игрок разыграл «${card.name}».`);
  }
  checkEnd(state);
}

export function playCard(state: CombatState, userCardId: number): { ok: boolean; error?: string; state: CombatState } {
  if (state.status !== 'active') return { ok: false, error: 'Бой уже завершён', state };
  if (state.turn !== 'player') return { ok: false, error: 'Сейчас ход противника', state };

  const idx = state.hand.findIndex((c) => c.userCardId === userCardId);
  if (idx < 0) return { ok: false, error: 'Карты нет в руке', state };

  const card = state.hand[idx];
  if (state.playerEnergy < card.energyCost) {
    return { ok: false, error: 'Недостаточно эйчар-ресурса', state };
  }

  state.playerEnergy -= card.energyCost;
  state.hand.splice(idx, 1);
  state.discardPile.push(card);
  applyCard(state, card);

  return { ok: true, state };
}

export function endPlayerTurn(state: CombatState): CombatState {
  if (state.status !== 'active') return state;
  if (state.turn !== 'player') return state;

  state.turn = 'enemy';
  state.combatLog.push('Ход противника.');

  // Grudge DoT
  if (state.enemyGrudge > 0) {
    state.enemyStress += state.enemyGrudge;
    state.combatLog.push(`Обида: +${state.enemyGrudge} стресса врагу.`);
    checkEnd(state);
    if (state.status !== 'active') return state;
  }

  // Enemy attack
  const raw = state.enemyAttackPower + Math.floor(Math.random() * 4);
  const blocked = Math.min(state.playerBlock, raw);
  const dealt = raw - blocked;
  state.playerBlock = Math.max(0, state.playerBlock - raw);
  state.playerStress += dealt;
  state.combatLog.push(
    `${state.enemyName} наносит ${raw} стресса (${blocked} заблокировано Пофигизмом).`,
  );
  checkEnd(state);
  if (state.status !== 'active') return state;

  // Start player turn: block resets
  state.playerBlock = 0;
  state.turn = 'player';
  state.playerEnergy = 3 + state.nextTurnBonusEnergy;
  state.nextTurnBonusEnergy = 0;

  // Discard hand and draw 5
  state.discardPile.push(...state.hand);
  state.hand = [];
  drawCards(state, 5);
  state.combatLog.push('Ваш ход. Пофигизм сброшен.');

  return state;
}

export function publicCombatView(state: CombatState) {
  return {
    run_id: state.runId,
    status: state.status,
    turn: state.turn,
    floor: state.floor,
    player: {
      energy: state.playerEnergy,
      stress: state.playerStress,
      max_stress: state.playerMaxStress,
      block: state.playerBlock,
      next_energy_bonus: state.nextTurnBonusEnergy,
    },
    enemy: {
      id: state.enemyId,
      name: state.enemyName,
      stress: state.enemyStress,
      max_stress: state.enemyMaxStress,
      grudge: state.enemyGrudge,
    },
    hand: state.hand.map((c) => ({
      user_card_id: c.userCardId,
      card_id: c.cardId,
      name: c.name,
      type: c.type,
      energy_cost: c.energyCost,
      base_value: c.baseValue,
      effect_key: c.effectKey,
      description: c.description,
      flavor: c.flavor,
    })),
    draw_count: state.drawPile.length,
    discard_count: state.discardPile.length,
    combat_log: state.combatLog.slice(-12),
    reward:
      state.status === 'victory'
        ? { soft_currency: state.rewardSoft, experience: state.rewardXp }
        : null,
  };
}
