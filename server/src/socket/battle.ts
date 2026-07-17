import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { env } from '../config';
import { verifyToken } from '../middleware/auth';
import { playCard, endPlayerTurn } from '../services/combatEngine';
import {
  loadCombat,
  saveCombat,
  publicCombatView,
  finalizeRunIfNeeded,
} from '../services/combatSession';
import { prisma } from '../prisma';

type AuthedSocket = Socket & { userId?: number };

export function setupSocket(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: [env.clientOrigin, 'http://localhost', 'http://localhost:80', 'http://127.0.0.1'],
      methods: ['GET', 'POST'],
    },
  });

  io.use((socket: AuthedSocket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      (socket.handshake.headers.authorization?.replace('Bearer ', '') as string | undefined);
    if (!token) return next(new Error('Unauthorized'));
    const payload = verifyToken(token);
    if (!payload) return next(new Error('Unauthorized'));
    socket.userId = payload.userId;
    next();
  });

  io.on('connection', (socket: AuthedSocket) => {
    socket.on('join_battle', async (payload: { run_id: string }, cb) => {
      try {
        const runId = payload?.run_id;
        if (!runId) throw new Error('run_id required');
        const run = await prisma.run.findFirst({
          where: { id: runId, userId: socket.userId },
        });
        if (!run) throw new Error('Run not found');
        const combat = await loadCombat(runId);
        if (!combat) throw new Error('Combat session expired');
        socket.join(runId);
        const view = publicCombatView(combat);
        socket.emit('battle_state', view);
        if (typeof cb === 'function') cb({ success: true, combat: view });
      } catch (e) {
        const message = e instanceof Error ? e.message : 'join failed';
        socket.emit('error_message', { error: message });
        if (typeof cb === 'function') cb({ success: false, error: message });
      }
    });

    socket.on(
      'play_card',
      async (payload: { run_id: string; user_card_id: number; target_id?: string }, cb) => {
        try {
          const combat = await loadCombat(payload.run_id);
          if (!combat || combat.userId !== socket.userId) throw new Error('Combat not found');
          const result = playCard(combat, payload.user_card_id);
          if (!result.ok) {
            socket.emit('card_played_result', { success: false, error: result.error });
            if (typeof cb === 'function') cb({ success: false, error: result.error });
            return;
          }
          await saveCombat(result.state);
          await finalizeRunIfNeeded(result.state);
          const view = publicCombatView(result.state);
          const response = {
            success: true,
            player_energy: result.state.playerEnergy,
            enemy_stress_inflicted: result.state.enemyStress,
            enemy_current_stress: result.state.enemyStress,
            combat_log: result.state.combatLog[result.state.combatLog.length - 1],
            combat: view,
          };
          io.to(payload.run_id).emit('card_played_result', response);
          io.to(payload.run_id).emit('battle_state', view);
          if (typeof cb === 'function') cb(response);
        } catch (e) {
          const message = e instanceof Error ? e.message : 'play failed';
          socket.emit('card_played_result', { success: false, error: message });
          if (typeof cb === 'function') cb({ success: false, error: message });
        }
      },
    );

    socket.on('end_turn', async (payload: { run_id: string }, cb) => {
      try {
        const combat = await loadCombat(payload.run_id);
        if (!combat || combat.userId !== socket.userId) throw new Error('Combat not found');
        const next = endPlayerTurn(combat);
        await saveCombat(next);
        await finalizeRunIfNeeded(next);
        const view = publicCombatView(next);
        io.to(payload.run_id).emit('battle_state', view);
        io.to(payload.run_id).emit('turn_ended', { success: true, combat: view });
        if (typeof cb === 'function') cb({ success: true, combat: view });
      } catch (e) {
        const message = e instanceof Error ? e.message : 'end turn failed';
        if (typeof cb === 'function') cb({ success: false, error: message });
      }
    });
  });

  return io;
}
