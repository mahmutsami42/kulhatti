import { describe, expect, it } from 'vitest';
import { RoomManager, Room, balanceTeams, botCounts, normalizeCode, sanitizeChat, sanitizeName } from '../rooms';

describe('oda kodu ve katılım', () => {
  it('altı karakterlik oda kodu üretir ve aynı koda ikinci oyuncu katılabilir', () => {
    const rm = new RoomManager();
    const { room } = rm.create('Ayşe', 's1');
    expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    const j = rm.join(room.code.toLowerCase(), 'Mehmet', 's2');
    expect(j.ok).toBe(true);
    expect(room.members.size).toBe(2);
  });
  it('geçersiz ve olmayan kodları reddeder', () => {
    const rm = new RoomManager();
    expect(rm.join('abc', 'Ali', 's').ok).toBe(false);
    const r = rm.join('ZZZZZZ', 'Ali', 's');
    expect(r.ok).toBe(false);
    expect(normalizeCode('a1b2c')).toBeNull();
  });
  it('en fazla 6 gerçek oyuncuya izin verir', () => {
    const rm = new RoomManager();
    const { room } = rm.create('Oyuncu1', 's1');
    for (let i = 2; i <= 6; i++) expect(rm.join(room.code, 'Oyuncu' + i, 's' + i).ok).toBe(true);
    const seventh = rm.join(room.code, 'Oyuncu7', 's7');
    expect(seventh.ok).toBe(false);
    expect(room.members.size).toBe(6);
  });
  it('maç sürerken yeni oyuncu katılamaz', () => {
    const rm = new RoomManager();
    const { room } = rm.create('Host', 's1');
    room.phase = 'match';
    expect(rm.join(room.code, 'Gec', 's2').ok).toBe(false);
  });
  it('takma ad ve sohbet metnini temizler (HTML/script engellenir)', () => {
    expect(sanitizeName('<script>alert(1)</script>')).not.toMatch(/[<>()\/]/);
    expect(sanitizeName('<script>alert(1)</script>').length).toBeLessThanOrEqual(16);
    expect(sanitizeName('a')).toBe('');
    expect(sanitizeName('Çağlar Şen')).toBe('Çağlar Şen');
    expect(sanitizeChat('<img src=x onerror=alert(1)> merhaba')).not.toMatch(/[<>]/);
    expect(sanitizeChat('x'.repeat(500)).length).toBeLessThanOrEqual(140);
  });
});

describe('takım dengeleme ve bot doldurma', () => {
  it('3 gerçek oyuncu 2-1 dağılır ve botlar yuvaları 3v3 yapar', () => {
    const rm = new RoomManager();
    const { room } = rm.create('A', 's1');
    rm.join(room.code, 'B', 's2'); rm.join(room.code, 'C', 's3');
    const hp = room.humansPerTeam();
    expect(Math.abs(hp[0] - hp[1])).toBeLessThanOrEqual(1);
    expect(hp[0] + hp[1]).toBe(3);
    const bc = botCounts(hp, 'tdm', true);
    expect(hp[0] + bc[0]).toBe(3);
    expect(hp[1] + bc[1]).toBe(3);
    const seats = room.buildSeats();
    expect(seats.length).toBe(6);
    expect(seats.filter((s) => s.team === 0).length).toBe(3);
  });
  it('6 gerçek oyuncu 3v3 dolar, bot gerekmez', () => {
    const rm = new RoomManager();
    const { room } = rm.create('P1', 's1');
    for (let i = 2; i <= 6; i++) rm.join(room.code, 'P' + i, 's' + i);
    expect(room.humansPerTeam()).toEqual([3, 3]);
    expect(room.buildSeats().filter((s) => s.bot).length).toBe(0);
  });
  it('bot doldurma kapalıysa bot eklenmez', () => {
    expect(botCounts([1, 1], 'tdm', false)).toEqual([0, 0]);
  });
  it('zombi modunda herkes aynı takımda ve altı kişiye tamamlanır', () => {
    const rm = new RoomManager();
    const { room } = rm.create('A', 's1'); rm.join(room.code, 'B', 's2');
    expect(room.applySettings(room.hostId, { mode: 'zombie' })).toBeNull();
    const seats = room.buildSeats();
    expect(seats.length).toBe(6);
    expect(seats.every((s) => s.team === 0)).toBe(true);
    expect(seats.filter((s) => !s.bot).length).toBe(2);
  });
  it('dengesiz takımları düzeltir', () => {
    const ms = [0, 1, 2, 3].map((i) => ({ team: 0 as 0 | 1, joinedAt: i }));
    balanceTeams(ms, true);
    expect(ms.filter((m) => m.team === 0).length).toBe(2);
  });
  it('en az 2 gerçek oyuncu olmadan başlatılamaz; hazır olmayan varsa başlatılamaz', () => {
    const room = new Room('ABCDEF');
    room.addMember('Tek', 's1');
    expect(room.canStart().ok).toBe(false);
    room.addMember('Iki', 's2');
    expect(room.canStart().ok).toBe(false);
    const other = [...room.members.values()].find((m) => m.id !== room.hostId)!;
    room.setReady(other.id, true);
    expect(room.canStart().ok).toBe(true);
  });
  it('yalnızca oda sahibi ayar değiştirebilir', () => {
    const room = new Room('ABCDEF');
    room.addMember('Host', 's1'); const g = room.addMember('Misafir', 's2');
    if (!g.ok) throw new Error('x');
    expect(room.applySettings(g.member.id, { mode: 'ctf' })).not.toBeNull();
    expect(room.applySettings(room.hostId, { mode: 'ctf', ctfTarget: 99 })).toBeNull();
    expect(room.settings.ctfTarget).toBe(5);
  });
  it('lobi durumu oda kodu, ev sahibi ve yuvaları içerir', () => {
    const rm = new RoomManager();
    const { room } = rm.create('Host', 's1');
    const st = room.lobbyState();
    expect(st.code).toBe(room.code);
    expect(st.teams.length).toBe(2);
    expect(st.teams[0].length).toBe(3);
    expect(st.canStart).toBe(false);
  });
});
