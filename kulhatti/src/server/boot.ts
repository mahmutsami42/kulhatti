// Next.js HTTP sunucusuna Socket.IO bağlar (aynı port; ayrı sunucu gerekmez).
import http from 'node:http';
import net from 'node:net';
import { Server } from 'socket.io';
import { GameServer } from './gameServer';

interface G { __kulHatti?: GameServer }

function findNextServer(port: number): http.Server | null {
  const handles: unknown[] = (process as unknown as { _getActiveHandles?: () => unknown[] })._getActiveHandles?.() ?? [];
  for (const h of handles) {
    if (h instanceof net.Server && h.listening) {
      const a = h.address();
      // PORT ortam değişkeni yoksa (ör. `next start -p 8080`) dinleyen ilk HTTP sunucusunu kabul et.
      if (a && typeof a === 'object' && (a.port === port || !process.env.PORT) && typeof (h as http.Server).listeners === 'function' && h.listeners('request').length > 0 && h.listeners('upgrade').length > 0) return h as http.Server;
    }
  }
  return null;
}

function attach(server: http.Server): GameServer {
  const upgradeOrig = server.listeners('upgrade').slice();
  const io = new Server(server, {
    path: '/socket.io',
    maxHttpBufferSize: 20_000,
    pingInterval: 10_000,
    pingTimeout: 12_000,
    destroyUpgrade: false,
    serveClient: false,
    cors: process.env.CORS_ORIGIN ? { origin: process.env.CORS_ORIGIN.split(',').map((s) => s.trim()) } : undefined,
    transports: ['websocket', 'polling'],
  });
  // Next.js kendi upgrade dinleyicisini kullanıyor; /socket.io yolunu Socket.IO'ya yönlendir, gerisini Next'e bırak.
  server.removeAllListeners('upgrade');
  server.on('upgrade', (req, socket, head) => {
    if (req.url && req.url.startsWith('/socket.io')) io.engine.handleUpgrade(req, socket as net.Socket, head);
    else for (const l of upgradeOrig) (l as (...a: unknown[]) => void).call(server, req, socket, head);
  });
  const gs = new GameServer(io);
  gs.start();
  return gs;
}

export function startGameServer() {
  const g = globalThis as G;
  if (g.__kulHatti) return;
  const port = Number(process.env.PORT || 3000);
  let tries = 0;
  const attempt = () => {
    if (g.__kulHatti) return;
    const srv = findNextServer(port);
    if (srv) { g.__kulHatti = attach(srv); console.log(`[kul-hatti] Oyun sunucusu Next.js portuna (${port}) bağlandı.`); return; }
    if (++tries < 40) { setTimeout(attempt, 250); return; }
    // yedek: ayrı bir HTTP sunucusu
    const gp = Number(process.env.GAME_PORT || port + 1);
    const own = http.createServer((_q, r) => { r.writeHead(200); r.end('Kül Hattı oyun sunucusu'); });
    own.listen(gp, '0.0.0.0', () => console.log(`[kul-hatti] Next.js sunucusu bulunamadı; oyun sunucusu :${gp} portunda.`));
    g.__kulHatti = attach(own);
  };
  attempt();
}
