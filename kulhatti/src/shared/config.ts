// Kül Hattı — merkezi oyun yapılandırması (silahlar, ekonomi, modlar, sabitler).
// Tüm denge değerleri burada toplanmıştır; istemci ve sunucu aynı tabloyu kullanır.

export const TICK_RATE = 25; // sunucu simülasyonu (Hz)
export const TICK_MS = 1000 / TICK_RATE; // 40 ms (tam sayı)
export const MAP_HALF = 400; // 800 m x 800 m
export const MAP_LIMIT = 395; // oynanabilir sınır
export const WATER_LEVEL = -0.4;

export const LIMITS = { maxHumans: 6, minHumans: 2, teamSlots: 3, zombieSlots: 6, reconnectMs: 30000 };

export const PLAYER = {
  radius: 0.4,
  height: 1.8,
  crouchHeight: 1.3,
  eye: 1.62,
  crouchEye: 1.2,
  walk: 5.0,
  sprint: 7.2,
  crouch: 2.6,
  jump: 6.6,
  gravity: 22,
  step: 0.55,
  maxHp: 100,
  maxArmor: 100,
};

// Tuş bitleri (komut paketi)
export const B_FIRE = 1;
export const B_ADS = 2;
export const B_RELOAD = 4;
export const B_JUMP = 8;
export const B_SPRINT = 16;
export const B_CROUCH = 32;
export const B_USE = 64;
export const B_FIREPRESS = 128;

// Varlık bayrakları (anlık görüntü)
export const F_ALIVE = 1;
export const F_CROUCH = 2;
export const F_RELOAD = 4;
export const F_CARRY = 8;
export const F_PROT = 16;
export const F_BOT = 32;
export const F_ADS = 64;
export const F_GROUND = 128;
export const F_OFFLINE = 256;

export type WeaponClass = 'rifle' | 'smg' | 'shotgun' | 'sniper' | 'lmg' | 'pistol' | 'knife';
export type RecoilPattern = 'sway' | 'left' | 'zig' | 'up';

export interface WeaponDef {
  id: string;
  name: string;
  cls: WeaponClass;
  slot: 1 | 2 | 3; // 1 ana, 2 yan, 3 bıçak
  price: number;
  dmg: number; // mermi başına
  range: number; // m — hasar azalmasının tamamlandığı mesafe
  minMul: number; // menzil sonunda hasar çarpanı
  head: number;
  body: number;
  limb: number;
  rpm: number;
  auto: boolean;
  pellets: number;
  mag: number;
  reserve: number;
  reload: number; // ms (pompalıda mermi başına)
  shell: boolean; // mermi mermi doldurma
  recPitch: number; // derece / atış
  recYaw: number;
  recPat: RecoilPattern;
  recRise: number; // kaç atış boyunca tam geri tepme
  recRecover: number; // derece/sn geri toparlanma
  spBase: number; // derece (ayakta, durağan)
  spMove: number;
  spAir: number;
  spShot: number; // atış başına artış
  spMax: number;
  first: number; // ilk atış doğruluk çarpanı
  crouchMul: number;
  adsMul: number;
  adsMs: number;
  zoom: number; // FOV bölen (1 = yakınlaştırma yok)
  scope: boolean;
  moveMul: number;
  adsMove: number;
  pen: number; // 0 yok, 1 ince duvar, 2 daha kalın
  equip: number; // ms
  snd: { tone: number; decay: number; bright: number; vol: number };
}

type WP = Partial<WeaponDef> & Pick<WeaponDef, 'id' | 'name' | 'price' | 'dmg' | 'rpm' | 'mag' | 'reserve' | 'reload'>;

const CLS_DEFAULT: Record<WeaponClass, Partial<WeaponDef>> = {
  rifle: { slot: 1, range: 90, minMul: 0.7, head: 4, body: 1, limb: 0.75, auto: true, pellets: 1, shell: false, recPitch: 0.8, recYaw: 0.3, recPat: 'sway', recRise: 8, recRecover: 9, spBase: 0.25, spMove: 2.4, spAir: 4, spShot: 0.1, spMax: 3, first: 0.15, crouchMul: 0.7, adsMul: 0.55, adsMs: 190, zoom: 1.25, scope: false, moveMul: 0.92, adsMove: 0.75, pen: 1, equip: 450, snd: { tone: 110, decay: 0.18, bright: 3200, vol: 1 } },
  smg: { slot: 1, range: 45, minMul: 0.55, head: 3, body: 1, limb: 0.7, auto: true, pellets: 1, shell: false, recPitch: 0.5, recYaw: 0.25, recPat: 'zig', recRise: 6, recRecover: 12, spBase: 0.4, spMove: 1.6, spAir: 3.5, spShot: 0.1, spMax: 3.2, first: 0.3, crouchMul: 0.75, adsMul: 0.6, adsMs: 150, zoom: 1.15, scope: false, moveMul: 1.0, adsMove: 0.85, pen: 0, equip: 350, snd: { tone: 150, decay: 0.11, bright: 3800, vol: 0.85 } },
  shotgun: { slot: 1, range: 28, minMul: 0.2, head: 2, body: 1, limb: 0.7, auto: false, pellets: 8, shell: true, recPitch: 4.5, recYaw: 0.6, recPat: 'up', recRise: 1, recRecover: 14, spBase: 2.6, spMove: 1.2, spAir: 2, spShot: 0, spMax: 3, first: 1, crouchMul: 0.85, adsMul: 0.8, adsMs: 200, zoom: 1.1, scope: false, moveMul: 0.95, adsMove: 0.85, pen: 0, equip: 500, snd: { tone: 70, decay: 0.3, bright: 2200, vol: 1.2 } },
  sniper: { slot: 1, range: 400, minMul: 0.9, head: 3, body: 1, limb: 0.8, auto: false, pellets: 1, shell: false, recPitch: 3, recYaw: 0.3, recPat: 'up', recRise: 1, recRecover: 8, spBase: 0.5, spMove: 6, spAir: 9, spShot: 0, spMax: 9, first: 1, crouchMul: 0.7, adsMul: 0.02, adsMs: 280, zoom: 3.5, scope: true, moveMul: 0.85, adsMove: 0.5, pen: 2, equip: 650, snd: { tone: 80, decay: 0.55, bright: 1800, vol: 1.4 } },
  lmg: { slot: 1, range: 100, minMul: 0.7, head: 3.2, body: 1, limb: 0.75, auto: true, pellets: 1, shell: false, recPitch: 0.7, recYaw: 0.45, recPat: 'sway', recRise: 14, recRecover: 6, spBase: 0.4, spMove: 3.5, spAir: 5, spShot: 0.12, spMax: 4.5, first: 0.3, crouchMul: 0.7, adsMul: 0.6, adsMs: 280, zoom: 1.2, scope: false, moveMul: 0.8, adsMove: 0.6, pen: 1, equip: 800, snd: { tone: 95, decay: 0.2, bright: 2800, vol: 1.1 } },
  pistol: { slot: 2, range: 50, minMul: 0.55, head: 3.5, body: 1, limb: 0.75, auto: false, pellets: 1, shell: false, recPitch: 1.4, recYaw: 0.4, recPat: 'zig', recRise: 3, recRecover: 14, spBase: 0.35, spMove: 1.4, spAir: 3, spShot: 0.3, spMax: 3, first: 0.4, crouchMul: 0.8, adsMul: 0.65, adsMs: 120, zoom: 1.1, scope: false, moveMul: 1.0, adsMove: 0.9, pen: 0, equip: 300, snd: { tone: 130, decay: 0.14, bright: 3000, vol: 0.8 } },
  knife: { slot: 3, range: 2.2, minMul: 1, head: 1, body: 1, limb: 1, auto: false, pellets: 1, shell: false, recPitch: 0, recYaw: 0, recPat: 'up', recRise: 1, recRecover: 10, spBase: 0, spMove: 0, spAir: 0, spShot: 0, spMax: 0, first: 1, crouchMul: 1, adsMul: 1, adsMs: 100, zoom: 1, scope: false, moveMul: 1.12, adsMove: 1, pen: 0, equip: 250, snd: { tone: 200, decay: 0.08, bright: 5000, vol: 0.4 } },
};

function mk(cls: WeaponClass, p: WP): WeaponDef {
  return { ...(CLS_DEFAULT[cls] as WeaponDef), ...p, cls } as WeaponDef;
}

export const WEAPON_LIST: WeaponDef[] = [
  // --- Tüfekler
  mk('rifle', { id: 'akm', name: 'AKM', price: 1500, dmg: 36, rpm: 600, mag: 30, reserve: 90, reload: 2500, recPitch: 1.05, recYaw: 0.5, recPat: 'sway', recRise: 9, range: 95, spBase: 0.3, adsMs: 210, snd: { tone: 100, decay: 0.2, bright: 2800, vol: 1.1 } }),
  mk('rifle', { id: 'm4a1', name: 'M4A1', price: 1600, dmg: 30, rpm: 700, mag: 30, reserve: 90, reload: 2300, recPitch: 0.7, recYaw: 0.22, recPat: 'sway', recRise: 7, range: 100, spBase: 0.22, adsMs: 170, snd: { tone: 120, decay: 0.16, bright: 3400, vol: 1 } }),
  mk('rifle', { id: 'scar', name: 'SCAR-H', price: 1900, dmg: 42, rpm: 480, mag: 20, reserve: 80, reload: 2700, recPitch: 1.3, recYaw: 0.35, recPat: 'left', recRise: 6, range: 110, spBase: 0.25, adsMs: 220, moveMul: 0.9, snd: { tone: 85, decay: 0.24, bright: 2500, vol: 1.2 } }),
  mk('rifle', { id: 'aug', name: 'AUG', price: 1800, dmg: 29, rpm: 660, mag: 30, reserve: 90, reload: 2400, recPitch: 0.55, recYaw: 0.18, recPat: 'up', recRise: 5, range: 105, spBase: 0.2, zoom: 1.6, adsMs: 200, adsMul: 0.4, snd: { tone: 125, decay: 0.15, bright: 3600, vol: 1 } }),
  // --- Hafif makineli
  mk('smg', { id: 'mp5', name: 'MP5', price: 700, dmg: 24, rpm: 800, mag: 30, reserve: 120, reload: 2000, recPitch: 0.42, recYaw: 0.2, spBase: 0.28, range: 50 }),
  mk('smg', { id: 'ump', name: 'UMP45', price: 750, dmg: 30, rpm: 600, mag: 25, reserve: 100, reload: 2200, recPitch: 0.55, recYaw: 0.25, range: 50, snd: { tone: 105, decay: 0.14, bright: 3000, vol: 0.95 } }),
  mk('smg', { id: 'vector', name: 'Vector', price: 1000, dmg: 20, rpm: 1100, mag: 33, reserve: 99, reload: 2100, recPitch: 0.38, recYaw: 0.3, recPat: 'zig', spBase: 0.45, spShot: 0.13, range: 40, moveMul: 1.02, snd: { tone: 160, decay: 0.09, bright: 4200, vol: 0.8 } }),
  // --- Pompalılar
  mk('shotgun', { id: 'pump', name: 'Pompalı Tüfek', price: 800, dmg: 15, rpm: 70, mag: 6, reserve: 36, reload: 520, auto: false, pellets: 9, recPitch: 5.5, range: 26, snd: { tone: 65, decay: 0.34, bright: 2000, vol: 1.25 } }),
  mk('shotgun', { id: 'semishot', name: 'Yarı Otomatik Pompalı', price: 1200, dmg: 12, rpm: 200, mag: 8, reserve: 40, reload: 480, pellets: 8, recPitch: 3.4, spBase: 3.0, range: 24, snd: { tone: 75, decay: 0.28, bright: 2400, vol: 1.2 } }),
  // --- Keskin nişancı
  mk('sniper', { id: 'awp', name: 'AWP', price: 2400, dmg: 115, rpm: 42, mag: 5, reserve: 25, reload: 3400, recPitch: 3.6, adsMs: 320, zoom: 4.5, equip: 900, moveMul: 0.8, snd: { tone: 60, decay: 0.7, bright: 1500, vol: 1.5 } }),
  mk('sniper', { id: 'scout', name: 'Scout', price: 900, dmg: 70, rpm: 55, mag: 10, reserve: 40, reload: 2400, recPitch: 2.0, adsMs: 220, zoom: 3.0, equip: 500, moveMul: 0.97, spMove: 3.5, pen: 1, snd: { tone: 90, decay: 0.45, bright: 2000, vol: 1.2 } }),
  // --- Hafif makineli tüfek
  mk('lmg', { id: 'm249', name: 'M249', price: 2500, dmg: 31, rpm: 750, mag: 100, reserve: 200, reload: 4800, recPitch: 0.65, recYaw: 0.5, recRise: 16 }),
  // --- Yan silahlar
  mk('pistol', { id: 'glock', name: 'Glock', price: 0, dmg: 22, rpm: 400, mag: 17, reserve: 68, reload: 1700, auto: false, recPitch: 0.9, range: 40 }),
  mk('pistol', { id: 'usp', name: 'USP', price: 0, dmg: 25, rpm: 350, mag: 12, reserve: 60, reload: 1800, recPitch: 0.8, spBase: 0.25, range: 50 }),
  mk('pistol', { id: 'p250', name: 'P250', price: 200, dmg: 30, rpm: 340, mag: 13, reserve: 52, reload: 1900, recPitch: 1.1, range: 50 }),
  mk('pistol', { id: 'deagle', name: 'Desert Eagle', price: 500, dmg: 58, rpm: 200, mag: 7, reserve: 35, reload: 2200, recPitch: 3.2, recYaw: 0.9, recRecover: 7, spBase: 0.5, spShot: 0.8, spMax: 5, range: 70, pen: 1, adsMs: 160, snd: { tone: 80, decay: 0.3, bright: 2400, vol: 1.15 } }),
  mk('pistol', { id: 'revolver', name: 'Revolver', price: 450, dmg: 75, rpm: 110, mag: 6, reserve: 30, reload: 2800, recPitch: 4, recYaw: 1.0, recRecover: 6, spBase: 0.45, spShot: 1.2, spMax: 6, range: 75, pen: 1, adsMs: 170, snd: { tone: 70, decay: 0.4, bright: 2000, vol: 1.25 } }),
  mk('knife', { id: 'knife', name: 'Bıçak', price: 0, dmg: 35, rpm: 90, mag: 1, reserve: 0, reload: 0 }),
];

export const WEAPONS: Record<string, WeaponDef> = Object.fromEntries(WEAPON_LIST.map((w) => [w.id, w]));
export const WID: Record<string, number> = Object.fromEntries(WEAPON_LIST.map((w, i) => [w.id, i]));

/** Silahın n'inci ardışık atışında kamera tepmesi: [yaw°, pitch°] — öğrenilebilir, rastgele değil. */
export function recoilKick(w: WeaponDef, n: number): [number, number] {
  const pitch = w.recPitch * (n < w.recRise ? 1 : 0.45);
  let yaw = 0;
  switch (w.recPat) {
    case 'sway': yaw = w.recYaw * Math.sin(n * 0.85) * (n > 3 ? 1.4 : 0.4); break;
    case 'left': yaw = -w.recYaw * (0.4 + Math.min(n, 10) * 0.12) + w.recYaw * 0.5 * Math.sin(n * 1.7); break;
    case 'zig': yaw = w.recYaw * (Math.floor(n / 2) % 2 === 0 ? 1 : -1); break;
    case 'up': yaw = w.recYaw * (n % 2 === 0 ? 0.5 : -0.5); break;
  }
  return [yaw, pitch];
}

export type ModeId = 'tdm' | 'ctf' | 'dom' | 'koth' | 'raid' | 'zombie';

export interface ModeDef {
  id: ModeId;
  name: string;
  tag: string;
  minutes: number;
  pvp: boolean;
  desc: string;
  rules: string[];
  respawn: string;
}

export const MODES: Record<ModeId, ModeDef> = {
  tdm: {
    id: 'tdm', name: 'Teneffüs', tag: 'Takım Ölüm Maçı', minutes: 7, pvp: true,
    desc: 'Yedi dakika boyunca düşman takımdan daha fazla oyuncuyu saf dışı bırak.',
    rules: ['Süre tam 7 dakikadır.', 'Her geçerli saf dışı bırakma takımına 1 puan kazandırır.', 'Süre bitince en çok puanı olan takım kazanır.', 'Beraberlikte ani ölüm uzatması başlar: ilk öldüren takım kazanır; 45 saniyede kimse öldürmezse oyun berabere biter.'],
    respawn: 'Yeniden doğma: 3 sn, 2 sn doğuş koruması. Doğuş noktaları düşmandan uzak seçilir.',
  },
  ctf: {
    id: 'ctf', name: 'Bayrak Kapmaca', tag: 'Bayrak Yakalama', minutes: 8, pvp: true,
    desc: 'Düşman bayrağını kendi üssüne taşı. Kendi bayrağın üssünde değilse sayı alamazsın.',
    rules: ['Düşman bayrağının yanında E tuşuna basarak bayrağı al.', 'Bayrağı kendi üssündeki bayrak noktasına götür; yalnızca KENDİ BAYRAĞIN ÜSSÜNDEYKEN sayı alırsın.', 'Taşıyıcı ölürse bayrak düştüğü yerde kalır; tam 5 saniye içinde alınmazsa üssüne geri döner.', 'Kendi bayrağın düşerse yanında E ile hemen geri gönderebilirsin.', 'İlk 3 yakalamaya ulaşan veya 8 dakika sonunda önde olan kazanır. Taşıyıcı biraz yavaşlar.'],
    respawn: 'Yeniden doğma: 3 sn, 2 sn doğuş koruması. Doğuş noktaları üs avlusudur.',
  },
  dom: {
    id: 'dom', name: 'Hakimiyet', tag: 'Bölge Ele Geçirme', minutes: 10, pvp: true,
    desc: 'Haritadaki üç bölgeyi ele geçir ve tut. Kontrol ettiğin her bölge zamanla puan kazandırır.',
    rules: ['Üç bölge: Harabe Kasaba, Merkez Kavşağı, Manevra Sahası.', 'Bölgede yalnız kalırsan ilerleme çubuğu senin lehine dolar; iki takım da içerideyse bölge çekişmelidir.', 'Her kontrol edilen bölge 2 saniyede bir puan getirir.', '10 dakika sonunda ya da 400 puana ilk ulaşan takım kazanır.'],
    respawn: 'Yeniden doğma: 3 sn, 2 sn doğuş koruması.',
  },
  koth: {
    id: 'koth', name: 'Merkez Hattı', tag: 'Tepenin Kralı', minutes: 8, pvp: true,
    desc: 'Aktif kontrol bölgesi her 90 saniyede başka bir yere taşınır. Orayı tut.',
    rules: ['Aynı anda yalnızca bir bölge aktiftir.', 'Bölgeyi tek başına tutan takım saniyede 1 puan alır.', 'Bölge her 90 saniyede değişir; sonraki bölge ve geri sayım ekranda görünür.', '8 dakika sonunda en çok puanı olan takım kazanır.'],
    respawn: 'Yeniden doğma: 3 sn, 2 sn doğuş koruması.',
  },
  raid: {
    id: 'raid', name: 'Röle Baskını', tag: 'Saldırı ve Savunma', minutes: 8, pvp: true,
    desc: 'Saldıran takım HELIX rölesine veri yükler; savunan takım engeller. Roller yarıda değişir.',
    rules: ['İki raund oynanır; ikinci raundda roller değişir.', 'Saldıranlar röle odasının etrafındaki bölgede kaldıkça yükleme ilerler (20 sn). Savunanlar bölgeye girerse yükleme geri sarılır.', 'Yükleme %50’ye ulaşınca kontrol noktası kaydedilir; bunun altına düşmez.', 'Raunt süresi 3 dakikadır. Süre dolarsa savunanlar raundu alır.', 'Raundları eşitse yüklemeyi daha hızlı tamamlayan takım kazanır.'],
    respawn: 'LİMİTLİ DOĞUŞ: Oyuncular 12 saniyede bir dalga halinde yeniden doğar. Saldıranlar ileri hazırlık noktasında, savunanlar tesis avlusunda doğar.',
  },
  zombie: {
    id: 'zombie', name: 'Zombi Bayrak Savunması', tag: 'İşbirlikçi Savunma', minutes: 5, pvp: false,
    desc: 'Tüm takım Kızılçam Karakolu’ndaki bayrağı enfekte dalgalarına karşı 5 dakika savunur.',
    rules: ['Süre tam 5 dakikadır; bayrak süre boyunca ayakta kalırsa kazanırsınız.', 'Bayrağın canı sıfıra inerse görev anında kaybedilir.', 'Üç tür enfekte vardır: sıradan, hızlı ve ağır. Son dakikada dev bir enfekte gelir.', 'Bayrağın yanında E ile onarım yapabilir, mağazadan ek onarım alabilirsiniz.', 'Mağaza hazırlıkta, dalga aralarında ve ortalık sakinken açıktır.'],
    respawn: 'Düşenler 12 saniye sonra karakolda yeniden doğar; bayrak yıkılırsa görev biter.',
  },
};
export const MODE_IDS = Object.keys(MODES) as ModeId[];

export const ECON = {
  start: 900,
  max: 12000,
  kill: 250,
  assist: 100,
  capture: 900,
  flagReturn: 250,
  carrierKill: 150,
  escort: 120,
  zoneCapture: 200,
  relayProgress: 200,
  relayDefend: 60,
  waveClear: 150,
  flagRepair: 30,
  zoneTick: 20,
};

export const BUY = {
  ammo: { name: 'Cephane Takviyesi', price: 100 },
  armor: { name: 'Zırh Yeleği', price: 500 },
  medkit: { name: 'İlk Yardım Çantası', price: 300 },
  repair: { name: 'Bayrak Onarımı (+400)', price: 300 },
};

export const SETTINGS_DEFAULT = {
  botFill: true,
  difficulty: 'orta' as 'kolay' | 'orta' | 'zor',
  keepLoadout: true,
  ctfTarget: 3,
  carrierSlow: 0.9,
  startCredits: ECON.start,
};
export type RoomSettings = typeof SETTINGS_DEFAULT & { mode: ModeId };

export const DIFFICULTY = {
  kolay: { aimErr: 4.2, reactMs: 650, turn: 220, accuracy: 0.5, aggression: 0.4, view: 55 },
  orta: { aimErr: 2.3, reactMs: 380, turn: 340, accuracy: 0.75, aggression: 0.6, view: 75 },
  zor: { aimErr: 1.1, reactMs: 200, turn: 520, accuracy: 0.95, aggression: 0.85, view: 95 },
};

export const PHASE = { pvpPrepMs: 20000, zombiePrepMs: 25000, raidRoundMs: 180000, raidWaveMs: 12000, respawnMs: 3000, protectMs: 2000, zombieRespawnMs: 12000, flagReturnMs: 5000, overtimeMs: 45000 };

export interface ZombieType { id: number; name: string; hp: number; speed: number; dmg: number; reward: number; radius: number; h: number; atkMs: number }
export const ZOMBIE_TYPES: ZombieType[] = [
  { id: 0, name: 'Enfekte', hp: 100, speed: 3.3, dmg: 12, reward: 60, radius: 0.45, h: 1.8, atkMs: 1000 },
  { id: 1, name: 'Hızlı Enfekte', hp: 60, speed: 6.0, dmg: 8, reward: 80, radius: 0.4, h: 1.7, atkMs: 700 },
  { id: 2, name: 'Ağır Enfekte', hp: 420, speed: 2.4, dmg: 30, reward: 170, radius: 0.7, h: 2.2, atkMs: 1300 },
  { id: 3, name: 'Dev Enfekte', hp: 2600, speed: 3.0, dmg: 45, reward: 800, radius: 1.0, h: 3.0, atkMs: 1400 },
];
export const ZOMBIE_CFG = { flagHp: 1500, liveMs: 300000, waveStarts: [0, 35000, 70000, 105000, 140000, 175000, 210000, 240000], maxAlive: 36, repairHp: 150, repairCd: 3000, shopLullMs: 10000 };

export const DEFAULT_KEYS = { sens: 1.0, fov: 80, master: 0.8, sfx: 1.0, music: 0.35, quality: 'medium' as 'low' | 'medium' | 'high', tts: false };
