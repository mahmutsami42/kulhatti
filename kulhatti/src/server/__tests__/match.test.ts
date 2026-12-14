import { describe, expect, it } from 'vitest';
import { ECON, PHASE, SETTINGS_DEFAULT, TICK_MS, type ModeId } from '../../shared/config';
import { Match, type Combatant } from '../match';
import type { Seat } from '../rooms';

const settings = (mode: ModeId, over: Partial<typeof SETTINGS_DEFAULT> = {}) => ({ ...SETTINGS_DEFAULT, mode, botFill: false, ...over });
const seats2: Seat[] = [
  { memberId: 'a', name: 'Ali', team: 0, bot: false },
  { memberId: 'b', name: 'Burcu', team: 1, bot: false },
];
function mk(mode: ModeId, seats: Seat[] = seats2, over: Partial<typeof SETTINGS_DEFAULT> = {}) {
  const m = new Match(mode, settings(mode, over), seats, 5);
  m.begin();
  return m;
}
const ticks = (m: Match, n: number) => { for (let i = 0; i < n; i++) m.tick(); };
const toLive = (m: Match) => { let g = 0; while (m.phase === 'prep' && g++ < 5000) m.tick(); };
const place = (c: Combatant, x: number, z: number) => { c.ph.x = x; c.ph.z = z; c.ph.y = 3; c.protUntil = 0; };

describe('maç zamanlayıcıları ve puanlama', () => {
  it('Teneffüs tam 7 dakika sürer', () => {
    const m = mk('tdm');
    toLive(m);
    expect(m.phase).toBe('live');
    expect(m.phaseEnd - m.now).toBe(420000);
    expect(m.rules.timeLeft()).toBe(420000);
  });
  it('Teneffüs: en çok öldüren takım süre bitince kazanır', () => {
    const m = mk('tdm');
    toLive(m);
    const [a, b] = m.players;
    for (let i = 0; i < 2; i++) { b.protUntil = 0; b.alive = true; b.hp = 100; m.applyDamage(b, 999, a, 'akm', false, 0, 0); }
    expect(m.scores[0]).toBe(2);
    ticks(m, 420000 / TICK_MS + 2);
    expect(m.phase).toBe('over');
    expect(m.results?.winner).toBe(0);
  });
  it('Teneffüs: beraberlikte ani ölüm başlar, ilk öldüren kazanır', () => {
    const m = mk('tdm');
    toLive(m);
    ticks(m, 420000 / TICK_MS + 1);
    expect(m.overtime).toBe(true);
    expect(m.phase).toBe('live');
    const [a, b] = m.players;
    b.alive = true; b.protUntil = 0; m.applyDamage(b, 999, a, 'akm', false, 0, 0);
    expect(m.phase).toBe('over');
    expect(m.results?.winner).toBe(0);
  });
  it('Teneffüs: ani ölümde kimse öldürmezse berabere biter', () => {
    const m = mk('tdm');
    toLive(m);
    ticks(m, 420000 / TICK_MS + 1);
    ticks(m, PHASE.overtimeMs / TICK_MS + 2);
    expect(m.phase).toBe('over');
    expect(m.results?.winner).toBeNull();
  });
  it('bariyer hazırlıkta hareketi engeller ve sunucu açar', () => {
    const m = mk('tdm');
    const a = m.players[0];
    expect(m.barrierActive).toBe(true);
    place(a, 0, 176.5); a.protUntil = 1e9;
    for (let i = 0; i < 50; i++) m.pushCmds(a.pid, [{ s: i + 1, f: 1, r: 0, y: 0, p: 0, b: 0, w: 0, rt: 0 }]), m.tick();
    expect(a.ph.z).toBeGreaterThan(175.5);
    toLive(m);
    expect(m.barrierActive).toBe(false);
  });
});

describe('sunucu taraflı kredi ve silah doğrulaması', () => {
  it('geçerli öldürme 250, yardım 100 kredi verir; takım arkadaşı öldürmek vermez', () => {
    const seats: Seat[] = [...seats2, { memberId: 'c', name: 'Can', team: 0, bot: false }];
    const m = mk('tdm', seats);
    toLive(m);
    const [a, b, c] = m.players;
    const start = a.credits;
    b.protUntil = 0; m.applyDamage(b, 30, c, 'akm', false, 0, 0);
    m.applyDamage(b, 999, a, 'akm', false, 0, 0);
    expect(a.credits - start).toBe(ECON.kill);
    expect(c.credits - start).toBe(ECON.assist);
    expect(a.k).toBe(1); expect(c.a).toBe(1);
    c.protUntil = 0; const before = a.credits;
    m.applyDamage(c, 999, a, 'akm', false, 0, 0);
    expect(c.alive).toBe(true);
    expect(a.credits).toBe(before);
  });
  it('mağaza dışında alışveriş yapılamaz, yetersiz kredi reddedilir', () => {
    const m = mk('tdm');
    toLive(m);
    const a = m.players[0];
    place(a, 0, 0);
    expect(m.buy(a.pid, 'w:akm').ok).toBe(false);
    place(a, -14, 284);
    a.credits = 100;
    expect(m.buy(a.pid, 'w:awp').ok).toBe(false);
    a.credits = 5000;
    expect(m.buy(a.pid, 'w:akm').ok).toBe(true);
    expect(a.credits).toBe(3500);
    expect(m.buy(a.pid, 'w:akm').ok).toBe(false); // çift satın alma
  });
  it('şarjör boşalınca ateş edilemez, yeniden doldurma süre alır', () => {
    const m = mk('tdm');
    toLive(m);
    const a = m.players[0];
    const inv = a.inv[1]!;
    const start = inv.mag;
    for (let i = 0; i < 6; i++) { m.pushCmds(a.pid, [{ s: i + 1, f: 0, r: 0, y: 0, p: 0, b: 1 | 128, w: 0, rt: m.now }]); m.tick(); }
    expect(inv.mag).toBeLessThan(start);
    expect(inv.mag).toBeGreaterThan(start - 6); // atış hızı sınırı uygulanır
    inv.mag = 0;
    m.pushCmds(a.pid, [{ s: 100, f: 0, r: 0, y: 0, p: 0, b: 4, w: 0, rt: m.now }]); m.tick();
    expect(a.reloadEnd).toBeGreaterThan(m.now);
  });
});

describe('Bayrak Kapmaca', () => {
  const flagsOf = (m: Match) => (m.rules as unknown as { flags: { st: number; carrier: number; retAt: number; x: number; z: number }[] }).flags;
  it('bayrak alınır, taşıyıcı ölünce düşer ve tam 5 saniye sonra geri döner', () => {
    const m = mk('ctf');
    toLive(m);
    const [a, b] = m.players;
    place(a, 0, -312);
    m.rules.onInteract(a);
    expect(flagsOf(m)[1].st).toBe(1);
    expect(a.carrying).toBe(1);
    place(a, 10, -100);
    b.alive = true; place(b, 10, -102);
    a.protUntil = 0; m.applyDamage(a, 999, b, 'akm', false, 0, 0);
    expect(flagsOf(m)[1].st).toBe(2);
    ticks(m, 5000 / TICK_MS - 1);
    expect(flagsOf(m)[1].st).toBe(2);
    ticks(m, 1);
    expect(flagsOf(m)[1].st).toBe(0);
  });
  it('sahibi düşen bayrağı E ile erken geri gönderir ve ödül alır', () => {
    const m = mk('ctf');
    toLive(m);
    const [a, b] = m.players;
    place(a, 0, -312); m.rules.onInteract(a);
    place(a, 5, -50); a.alive = true; b.alive = true; place(b, 5, -52);
    m.applyDamage(a, 999, b, 'akm', false, 0, 0);
    place(b, 5, -50); const cr = b.credits;
    m.rules.onInteract(b);
    expect(flagsOf(m)[1].st).toBe(0);
    expect(b.credits - cr).toBe(ECON.flagReturn);
  });
  it('yakalama yalnızca kendi bayrak üstteyken sayılır ve 900 kredi verir', () => {
    const m = mk('ctf');
    toLive(m);
    const [a, b] = m.players;
    place(b, 0, 312); m.rules.onInteract(b); // b, Varda bayrağını (takım 0) alır
    place(a, 0, -312); m.rules.onInteract(a); // a, HELIX bayrağını alır
    place(a, 0, 312); const cr = a.credits;
    ticks(m, 3);
    expect(m.scores[0]).toBe(0); // kendi bayrağı üssünde değil
    expect(a.carrying).toBe(1);
    place(b, 0, -312);
    ticks(m, 3); // b kendi bayrağını (HELIX) taşıyor olamaz; b yakalama için HELIX üssünde ve HELIX bayrağı a'da
    b.protUntil = 0; a.protUntil = 0;
    // varda bayrağını geri ver: b'yi öldür
    m.applyDamage(b, 999, a, 'akm', false, 0, 0);
    ticks(m, 5000 / TICK_MS + 1);
    expect(flagsOf(m)[0].st).toBe(0);
    place(a, 0, 312);
    ticks(m, 3);
    expect(m.scores[0]).toBe(1);
    expect(a.credits - cr).toBeGreaterThanOrEqual(ECON.capture);
  });
  it('hedef yakalamaya ulaşan takım maçı kazanır', () => {
    const m = mk('ctf', seats2, { ctfTarget: 1 });
    toLive(m);
    const [a] = m.players;
    place(a, 0, -312); m.rules.onInteract(a);
    place(a, 0, 312); ticks(m, 3);
    expect(m.phase).toBe('over');
    expect(m.results?.winner).toBe(0);
  });
});

describe('Hakimiyet, Merkez Hattı, Röle Baskını', () => {
  it('Hakimiyet: bölgede yalnız kalan takım bölgeyi alır ve puan kazanır', () => {
    const m = mk('dom');
    toLive(m);
    const [a, b] = m.players;
    place(a, 0, 0); place(b, 0, 300);
    ticks(m, 8 * 25 + 5);
    const z = (m.rules.obj().z as { own: number }[])[1];
    expect(z.own).toBe(0);
    ticks(m, 100);
    expect(m.scores[0]).toBeGreaterThan(0);
  });
  it('Hakimiyet: iki takım içerideyse bölge çekişmelidir', () => {
    const m = mk('dom');
    toLive(m);
    const [a, b] = m.players;
    place(a, 0, 0); place(b, 2, 2);
    ticks(m, 300);
    const z = (m.rules.obj().z as { own: number; c: boolean }[])[1];
    expect(z.own).toBe(-1); expect(z.c).toBe(true);
  });
  it('Merkez Hattı: aktif bölgeyi tutan saniyede 1 puan alır ve bölge 90 sn’de değişir', () => {
    const m = mk('koth');
    toLive(m);
    const [a] = m.players;
    const z0 = m.rules.obj().z as { x: number; zz: number };
    place(a, z0.x, z0.zz);
    ticks(m, 25 * 10);
    expect(m.scores[0]).toBeGreaterThanOrEqual(9);
    ticks(m, 25 * 81);
    const z1 = m.rules.obj().z as { name: string };
    expect(z1.name).not.toBe((z0 as unknown as { name: string }).name);
  });
  it('Röle Baskını: yükleme tamamlanınca raunt biter, roller değişir', () => {
    const m = mk('raid');
    toLive(m);
    const obj0 = m.rules.obj() as { att: number; round: number };
    expect(obj0.att).toBe(0);
    const [a] = m.players;
    place(a, 325, 2);
    ticks(m, 21 * 25);
    const o = m.rules.obj() as { att: number; round: number; rounds: number[] };
    expect(o.round).toBe(2);
    expect(o.att).toBe(1);
    expect(o.rounds[0]).toBe(1);
    expect(m.phase).toBe('prep');
  });
  it('Röle Baskını: süre dolarsa savunma raundu alır ve maç iki raundun sonunda biter', () => {
    const m = mk('raid');
    toLive(m);
    ticks(m, PHASE.raidRoundMs / TICK_MS + 2);
    expect((m.rules.obj() as { rounds: number[] }).rounds[1]).toBe(1);
    toLive(m);
    ticks(m, PHASE.raidRoundMs / TICK_MS + 2);
    expect(m.phase).toBe('over');
  });
});

describe('Zombi Bayrak Savunması', () => {
  const zr = (m: Match) => m.rules as unknown as { flagHp: number; flagMax: number; waveI: number };
  it('bayrak canı sıfıra inerse görev hemen kaybedilir', () => {
    const m = mk('zombie');
    toLive(m);
    zr(m).flagHp = 1;
    ticks(m, 1);
    zr(m).flagHp = 0;
    ticks(m, 1);
    expect(m.phase).toBe('over');
    expect(m.results?.winner).toBeNull();
    expect(m.results?.headline).toContain('BAŞARISIZ');
  });
  it('tam 5 dakika dayanılırsa kazanılır; dalgalar kademeli artar, son dalgada dev enfekte gelir', () => {
    const m = mk('zombie');
    toLive(m);
    expect(m.phaseEnd - m.now).toBe(300000);
    const sizes: number[] = [];
    let lastWave = -1;
    for (let i = 0; i < 300000 / TICK_MS - 1; i++) {
      zr(m).flagHp = zr(m).flagMax;
      for (const p of m.players) { p.hp = 100; }
      m.tick();
      const w = zr(m).waveI;
      if (w !== lastWave) { lastWave = w; sizes.push((m.rules as unknown as { queue: number[] }).queue.length); }
    }
    expect(m.phase).toBe('live');
    m.tick();
    expect(m.phase).toBe('over');
    expect(m.results?.winner).toBe(0);
    expect(sizes.length).toBe(8);
    expect(sizes[7]).toBeGreaterThan(sizes[0]);
    expect((m.rules as unknown as { boss: boolean }).boss).toBe(true);
  });
  it('zombi öldürmek türe göre kredi verir', () => {
    const m = mk('zombie');
    toLive(m);
    ticks(m, 20);
    const a = m.players[0];
    const z = m.zombies[0];
    expect(z).toBeDefined();
    const cr = a.credits;
    m.damageZombie(z, 9999, a);
    expect(a.credits).toBeGreaterThan(cr);
  });
});

describe('botlar', () => {
  it('botlar komut üretir, hareket eder ve maç sorunsuz sürer', () => {
    const seats: Seat[] = [
      { memberId: 'a', name: 'Ali', team: 0, bot: false }, { memberId: null, name: 'Bot 1', team: 0, bot: true }, { memberId: null, name: 'Bot 2', team: 0, bot: true },
      { memberId: 'b', name: 'Burcu', team: 1, bot: false }, { memberId: null, name: 'Bot 3', team: 1, bot: true }, { memberId: null, name: 'Bot 4', team: 1, bot: true },
    ];
    const m = mk('ctf', seats);
    toLive(m);
    const bots = m.players.filter((p) => p.bot);
    const start = bots.map((b) => [b.ph.x, b.ph.z]);
    ticks(m, 25 * 30);
    const moved = bots.filter((b, i) => Math.hypot(b.ph.x - start[i][0], b.ph.z - start[i][1]) > 5);
    expect(moved.length).toBeGreaterThanOrEqual(3);
  });
});
