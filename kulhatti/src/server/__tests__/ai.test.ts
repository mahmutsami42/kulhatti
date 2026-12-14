import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULT, type ModeId } from '../../shared/config';
import { Match } from '../match';
import type { Seat } from '../rooms';
import { getNav } from '../nav';
import { getWorld } from '../../shared/world';

const st = (mode: ModeId) => ({ ...SETTINGS_DEFAULT, mode, botFill: true });

describe('yapay zekâ davranışı', () => {
  it('zombiler karakol kapılarından geçip bayrağa saldırır', () => {
    const seats: Seat[] = [{ memberId: 'a', name: 'Ali', team: 0, bot: false }, { memberId: null, name: 'Bot 1', team: 0, bot: true }];
    const m = new Match('zombie', st('zombie'), seats, 3);
    m.begin();
    while (m.phase === 'prep') m.tick();
    const z = m.rules as unknown as { flagHp: number; flagMax: number };
    const hp0 = z.flagHp;
    let minHp = hp0;
    for (let i = 0; i < 25 * 120; i++) {
      for (const p of m.players) { p.hp = 100; if (!p.alive) p.respawnAt = 0; }
      m.tick();
      minHp = Math.min(minHp, z.flagHp);
      if (z.flagHp < hp0 - 100) break;
    }
    expect(minHp).toBeLessThan(hp0);
  });

  it('botlar harita boyunca yol bulup düşman bayrağını alır (CTF)', () => {
    const seats: Seat[] = [
      { memberId: null, name: 'Bot 1', team: 0, bot: true }, { memberId: null, name: 'Bot 2', team: 0, bot: true }, { memberId: null, name: 'Bot 3', team: 0, bot: true },
      { memberId: null, name: 'Bot 4', team: 1, bot: true }, { memberId: null, name: 'Bot 5', team: 1, bot: true }, { memberId: null, name: 'Bot 6', team: 1, bot: true },
    ];
    const m = new Match('ctf', { ...st('ctf'), difficulty: 'zor' }, seats, 11);
    m.begin();
    while (m.phase === 'prep') m.tick();
    const flags = (m.rules as unknown as { flags: { st: number }[] }).flags;
    let touched = false, reachedBase = false;
    for (let i = 0; i < 25 * 300 && !touched; i++) {
      m.tick();
      touched = flags.some((f) => f.st !== 0) || m.scores[0] + m.scores[1] > 0;
      if (i % 25 === 0 && m.players.some((p) => p.alive && Math.hypot(p.ph.x, p.ph.z - (p.team === 0 ? -312 : 312)) < 40)) reachedBase = true;
      if (reachedBase) break;
    }
    expect(touched || reachedBase).toBe(true);
  });

  it('yol bulma: üs ile merkez ve tesis arasında yol vardır', () => {
    const nav = getNav(getWorld());
    const p1 = nav.path(0, 250, 0, 0);
    expect(p1.length).toBeGreaterThan(2);
    const p2 = nav.path(0, 250, 325, 7);
    expect(p2.length).toBeGreaterThan(5);
    const p3 = nav.path(-300, 270, -230, 270); // karakol dışından bayrağa
    expect(p3.length).toBeGreaterThan(1);
  });
});
