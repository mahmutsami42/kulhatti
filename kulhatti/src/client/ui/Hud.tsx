'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react';
import { BUY, MODES, WEAPON_LIST, ZOMBIE_CFG, type WeaponClass } from '../../shared/config';
import { TEAM_ICON, TEAM_SHORT } from '../../shared/story';
import { buyItem, leaveRoom, sendChat } from '../session';
import { hud, ui } from '../store';
import { Engine } from '../engine/engine';
import { audio } from '../audio';

export const engineRef = { current: null as Engine | null };

export function GameView() {
  const ref = useRef<HTMLDivElement>(null);
  const init = ui.use().init;
  useEffect(() => {
    if (!init || !ref.current) return;
    const e = new Engine(ref.current, init);
    engineRef.current = e;
    e.load().catch((err) => { console.error(err); ui.set({ error: 'Oyun başlatılamadı (WebGL desteği gerekli): ' + (err?.message ?? err), screen: 'lobby' }); });
    return () => { e.dispose(); engineRef.current = null; };
  }, [init]);
  return <div className="game" ref={ref} />;
}

const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const teamCls = (t: number) => (t === 0 ? 't0' : t === 1 ? 't1' : '');

function ModePanel() {
  const h = hud.use();
  const o = h.obj as any, d = (x: number, z: number) => Math.round(Math.hypot(x - h.myPos.x, z - h.myPos.z));
  if (h.mode === 'ctf' && o.fl) {
    return (
      <div className="abs objpanel">
        {o.fl.map((f: any, t: number) => (
          <div className="chip" key={t}>
            <b className={teamCls(t)}>{TEAM_ICON[t]} {TEAM_SHORT[t]} BAYRAĞI</b>
            <span>{f.st === 0 ? 'Üssünde' : f.st === 1 ? 'Taşınıyor ⚑' : `YERDE — ${(f.ret / 1000).toFixed(1)} sn`}</span>
            <span className="pill">{f.st !== 0 ? `${d(f.x, f.z)} m` : `Üs: ${d(0, t === 0 ? 312 : -312)} m`}</span>
          </div>
        ))}
        <div className="chip"><b>Hedef</b><span>{o.target} yakalama</span><span className="pill">Kendi bayrağın üstteyken sayı alırsın</span></div>
      </div>
    );
  }
  if (h.mode === 'dom' && o.z) {
    return (
      <div className="abs objpanel">
        {o.z.map((z: any, i: number) => (
          <div className="chip" key={z.id}>
            <b className={teamCls(z.own)}>{String.fromCharCode(65 + i)} — {z.name}</b>
            <span>{z.own < 0 ? 'Tarafsız' : `${TEAM_ICON[z.own]} ${TEAM_SHORT[z.own]}`}{z.c ? ' · ÇEKİŞMELİ' : ''}</span>
            <div className="bar"><i style={{ width: `${Math.abs(z.p)}%`, background: z.p >= 0 ? 'var(--varda)' : 'var(--helix)' }} /></div>
            <span className="pill">{d(z.x, z.zz)} m</span>
          </div>
        ))}
        <div className="chip"><b>Limit</b><span>{o.limit} puan</span><span className="pill">2 sn’de bölge başı +1</span></div>
      </div>
    );
  }
  if (h.mode === 'koth' && o.z) {
    return (
      <div className="abs objpanel">
        <div className="chip"><b>★ AKTİF: {o.z.name}</b><span className={teamCls(o.own)}>{o.cont ? 'ÇEKİŞMELİ' : o.own < 0 ? 'Kimse tutmuyor' : `${TEAM_ICON[o.own]} ${TEAM_SHORT[o.own]} kontrol ediyor`}</span><span className="pill">{d(o.z.x, o.z.zz)} m</span></div>
        <div className="chip"><b>→ SONRAKİ: {o.nx.name}</b><span>{fmt(o.nextIn)} sonra</span></div>
      </div>
    );
  }
  if (h.mode === 'raid' && o.relay) {
    const att = o.att === h.team;
    return (
      <div className="abs objpanel">
        <div className="chip"><b>Raunt {o.round}/2</b><span className={teamCls(o.att)}>{TEAM_ICON[o.att]} {TEAM_SHORT[o.att]} saldırıyor</span><span className="pill">Raunt skoru {o.rounds[0]}-{o.rounds[1]}</span></div>
        <div className="chip" style={{ minWidth: 220 }}><b>{att ? 'SALDIRI: Röle odasına gir, veriyi yükle' : 'SAVUNMA: Röle odasını koru'}</b>
          <div className="bar"><i style={{ width: `${o.prog}%`, background: 'var(--warn)' }} /></div>
          <span className="pill">Yükleme %{Math.round(o.prog)}{o.stage ? ' · kontrol noktası kaydedildi' : ''} · {d(o.relay.x, o.relay.z)} m</span></div>
        <div className="chip"><b>Takviye</b><span>{fmt(o.wave)}</span><span className="pill">Dalga halinde doğuş</span></div>
      </div>
    );
  }
  if (h.mode === 'zombie' && o.fm) {
    return (
      <div className="abs objpanel">
        <div className="chip" style={{ minWidth: 200 }}><b>⚑ Bayrak Canı</b><div className="bar"><i style={{ width: `${(o.fh / o.fm) * 100}%`, background: o.fh < o.fm * 0.3 ? 'var(--bad)' : 'var(--good)' }} /></div><span className="pill">{o.fh}/{o.fm} · {d(o.fx, o.fz)} m</span></div>
        <div className="chip"><b>Dalga {Math.max(1, o.wave)}/{o.waves}</b><span>{o.boss ? '☠ DEV ENFEKTE' : `Kalan düşman: ${o.left}`}</span><span className="pill">{o.next >= 0 ? `Sonraki dalga: ${fmt(o.next)}` : o.wave >= o.waves ? 'Son dalga' : ''}</span></div>
        <div className="chip"><b>Mağaza</b><span style={{ color: o.shop ? 'var(--good)' : 'var(--bad)' }}>{o.shop ? 'AÇIK' : 'KAPALI'}</span></div>
      </div>
    );
  }
  return null;
}

export function Hud() {
  const h = hud.use();
  const u = ui.use();
  const t = performance.now();
  const gap = 4 + h.spread * 7;
  const showCross = !h.scoped && h.alive;
  const hit = t - h.hitT < 220;
  const prep = h.phase === 'prep';
  const pvp = MODES[h.mode].pvp;
  return (
    <div className="hud">
      {h.scoped && <div className="abs scope" />}
      {showCross && (
        <div className="abs cross" style={{ opacity: h.ads > 0.6 && !pvpSniper(h.wcls) ? 0.6 : 1 }}>
          <i style={{ left: -1, top: -gap - 9, width: 2, height: 9 }} /><i style={{ left: -1, top: gap, width: 2, height: 9 }} />
          <i style={{ top: -1, left: -gap - 9, height: 2, width: 9 }} /><i style={{ top: -1, left: gap, height: 2, width: 9 }} />
        </div>
      )}
      {hit && (
        <div className="abs hitm">
          {[45, 135, 225, 315].map((a) => <i key={a} style={{ transform: `rotate(${a}deg) translateX(7px)`, background: h.hitKill ? '#ff3030' : h.hitHead ? '#ffd060' : '#fff', opacity: 1 - (t - h.hitT) / 260 }} />)}
        </div>
      )}
      <div className="abs hurt">{h.hurt.map((q, i) => <i key={i} style={{ transform: `rotate(${q.a}rad)`, opacity: Math.max(0, 1 - (t - q.t) / 1400) }} />)}</div>
      {h.hp < 30 && h.alive && <div className="abs vig" style={{ opacity: 0.5 + 0.3 * Math.sin(t / 220) }} />}

      <div className="abs timer">
        <div className="scores">
          {pvp ? (<><span className="sc t0">{TEAM_ICON[0]} {h.scores[0]}</span><span className="big">{h.phase === 'prep' ? 'HAZIRLIK' : fmt(h.tl)}</span><span className="sc t1">{h.scores[1]} {TEAM_ICON[1]}</span></>) : (<span className="big">{h.phase === 'prep' ? 'HAZIRLIK' : fmt(h.tl)}</span>)}
        </div>
        {h.ot && <div style={{ color: 'var(--bad)', fontWeight: 800 }}>ANİ ÖLÜM UZATMASI</div>}
      </div>
      <ModePanel />

      {prep && (
        <div className="abs banner"><div className="b1">{h.mode === 'zombie' ? 'KAPILAR AÇILANA KADAR' : 'BARİYER KALKANA KADAR'}</div><div className="b2">{Math.ceil(h.tl / 1000)}</div>
          <div className="muted" style={{ fontSize: 16 }}>B tuşu ile mağazayı kullanın · {MODES[h.mode].name}</div></div>
      )}
      {!h.alive && h.phase !== 'over' && (
        <div className="abs banner" style={{ top: '34%' }}><div className="b1">SAF DIŞI KALDINIZ</div><div className="b2" style={{ fontSize: 48 }}>{h.respawn > 0 ? `Yeniden doğuş: ${Math.ceil(h.respawn / 1000)} sn` : 'Yeniden doğuyorsunuz…'}</div></div>
      )}
      {h.prot && h.alive && <div className="abs warn" style={{ top: '70%', color: 'var(--good)', fontSize: 16 }}>◈ Doğuş koruması</div>}
      {h.boundary && <div className="abs warn">⚠ Harita sınırına yaklaşıyorsunuz</div>}
      {h.prompt && <div className="abs prompt">{h.prompt}</div>}

      <div className="abs feed">{h.feed.map((f) => <div key={f.id} className={f.me ? 'me' : ''}><b className={teamCls(f.kt)}>{TEAM_ICON[f.kt] ?? '☣'} {f.killer}</b> <span className="muted">[{f.text}{f.head ? ' ⌖' : ''}]</span> <b className={teamCls(f.vt)}>{TEAM_ICON[f.vt] ?? ''} {f.victim}</b></div>)}</div>
      <div className="abs toasts">{h.toasts.map((q) => <div key={q.id} className={q.kind}>{q.text}</div>)}</div>
      <div className="abs gains">{h.gains.map((q) => <div key={q.id}>{q.text}</div>)}</div>
      {h.sub && <div className="abs subs">📻 {h.sub.text}</div>}

      <canvas id="minimap" className="abs minimapbox" width={200} height={200} />
      <div className="abs vitals">
        <div className="stat"><div className="l">CAN</div><div className="v" style={{ color: h.hp < 30 ? 'var(--bad)' : '#fff' }}>♥ {h.hp}</div></div>
        <div className="stat"><div className="l">ZIRH</div><div className="v">⛨ {h.armor}</div></div>
      </div>
      <div className="abs credits">⛁ {h.credits} kr</div>
      <div className="abs ammo">
        <div className="muted" style={{ fontSize: 14 }}>{h.wname}{h.reload > 0 ? ' — ŞARJÖR DEĞİŞTİRİLİYOR' : ''}</div>
        {h.wcls !== 'knife' ? <div className="v">{h.mag}<span className="res"> / {h.res}</span></div> : <div className="v">—</div>}
        {h.reload > 0 && <div className="bar" style={{ width: 160, marginLeft: 'auto' }}><i style={{ width: `${h.reload * 100}%`, background: 'var(--warn)' }} /></div>}
        <div className="slots">{h.slotNames.map((n, i) => <span key={i} className={h.slot === i + 1 ? 'on' : ''}>{i + 1} {n ?? '—'}</span>)}</div>
      </div>
      <div className="abs" style={{ right: 12, top: 'auto', bottom: 2, fontSize: 11, color: '#999' }}>{h.fps} FPS · {h.ping} ms</div>
      <ChatLines />
      {u.showBoard && <Scoreboard />}
    </div>
  );
}
const pvpSniper = (c: string) => c === 'sniper';

function ChatLines() {
  const u = ui.use();
  const now = Date.now();
  const lines = u.chat.filter((m) => u.chatOpen || now - m.t < 9000).slice(-6);
  return <div className="abs chatbox">{lines.map((m, i) => <div className="ln" key={i}><b className={m.scope === 'sys' ? '' : teamCls(m.team)}>{m.scope === 'sys' ? '⚙ ' : m.scope === 'team' ? '[Takım] ' : ''}{m.from}:</b> {m.text}</div>)}</div>;
}

export function Scoreboard() {
  const u = ui.use(); const h = hud.use();
  const rows = u.board; const pvp = MODES[h.mode].pvp;
  const groups = pvp ? [0, 1] : [0];
  return (
    <div className="overlay" style={{ background: 'rgba(4,6,8,.55)', pointerEvents: 'none' }}>
      <div className="panel" style={{ width: 'min(94vw, 860px)' }}>
        <h3 style={{ margin: '0 0 8px' }}>Skor Tablosu — {MODES[h.mode].name}</h3>
        {groups.map((g) => (
          <div key={g} style={{ marginBottom: 12 }}>
            <div className={`teamhead ${teamCls(g)}`}>{pvp ? `${TEAM_ICON[g]} ${TEAM_SHORT[g]} — ${h.scores[g]}` : 'Takım — Varda Yerel Savunma Birliği'}</div>
            <table className="sb"><thead><tr><th>Oyuncu</th><th>Öldürme</th><th>Yardım</th><th>Ölüm</th><th>Yakalama</th><th>Hedef</th><th>Kredi</th></tr></thead>
              <tbody>{rows.filter((r) => !pvp || r.tm === g).map((r) => <tr key={r.id} className={r.id === h.pid ? 'me' : ''}><td>{r.bot ? '🤖 ' : ''}{r.name}{r.off ? ' (çevrimdışı)' : ''}</td><td>{r.k}</td><td>{r.a}</td><td>{r.d}</td><td>{r.caps}</td><td>{r.obj}</td><td>{r.cr}</td></tr>)}</tbody></table>
          </div>
        ))}
        <div className="muted">Tab tuşunu bırakınca kapanır.</div>
      </div>
    </div>
  );
}

export function BuyMenu() {
  const h = hud.use();
  const [msg, setMsg] = useState('');
  const buy = async (item: string) => { const r = await buyItem(item); setMsg(r.msg ?? (r.ok ? 'Satın alındı.' : 'Satın alma başarısız.')); audio.chime(r.ok ? 'good' : 'bad'); };
  const close = () => { ui.set({ showBuy: false }); engineRef.current?.lock(); };
  const groups: [string, WeaponClass[]][] = [['Tüfekler', ['rifle']], ['Hafif Makineliler', ['smg']], ['Pompalılar', ['shotgun']], ['Keskin Nişancı', ['sniper']], ['Ağır Silah', ['lmg']], ['Yan Silahlar', ['pistol']]];
  const canAct = h.canBuy;
  return (
    <div className="overlay" onKeyDown={(e) => e.stopPropagation()}>
      <div className="panel" style={{ width: 'min(96vw, 980px)', maxHeight: '90vh', overflow: 'auto' }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Mağaza</h2><div style={{ color: 'var(--warn)', fontSize: 22 }}>⛁ {h.credits} kredi</div><button className="btn small" onClick={close}>Kapat (B)</button></div>
        {!canAct && <div className="err">{h.shop ? 'Mağaza şu an kapalı (düşmanlar yakında ya da maç dışı).' : 'Mağaza alanından uzaksınız.'}</div>}
        <div className="muted" style={{ margin: '4px 0 10px' }}>{msg || 'Krediler yalnızca bu maça aittir; gerçek paraya bağlı değildir.'}</div>
        <div className="grid2" style={{ gridTemplateColumns: '1fr' }}>
          <div>
            <div className="buy" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
              <button className="buyitem" disabled={!canAct || h.credits < BUY.ammo.price} onClick={() => buy('ammo')}><b>{BUY.ammo.name}</b><div className="pill">Tüm yedek mermiler dolar</div><div style={{ color: 'var(--warn)' }}>⛁ {BUY.ammo.price}</div></button>
              <button className="buyitem" disabled={!canAct || h.credits < BUY.armor.price || h.armor >= 100} onClick={() => buy('armor')}><b>{BUY.armor.name}</b><div className="pill">Hasarın bir kısmını emer</div><div style={{ color: 'var(--warn)' }}>⛁ {BUY.armor.price}</div></button>
              <button className="buyitem" disabled={!canAct || h.credits < BUY.medkit.price || h.hp >= 100} onClick={() => buy('medkit')}><b>{BUY.medkit.name}</b><div className="pill">+50 can</div><div style={{ color: 'var(--warn)' }}>⛁ {BUY.medkit.price}</div></button>
              {h.mode === 'zombie' && <button className="buyitem" disabled={!canAct || h.credits < BUY.repair.price} onClick={() => buy('repair')}><b>{BUY.repair.name}</b><div className="pill">Bayrak canını artırır</div><div style={{ color: 'var(--warn)' }}>⛁ {BUY.repair.price}</div></button>}
            </div>
          </div>
          {groups.map(([title, cls]) => (
            <div key={title}><div className="teamhead">{title}</div>
              <div className="buy">{WEAPON_LIST.filter((w) => cls.includes(w.cls)).map((w) => {
                const price = w.price === 0 ? 100 : w.price, owned = h.slotNames.includes(w.name);
                return (
                  <button key={w.id} className={`buyitem ${owned ? 'owned' : ''}`} disabled={!canAct || owned || h.credits < price} onClick={() => buy('w:' + w.id)}>
                    <b>{w.name}</b> {owned && <span className="tag">Sende</span>}
                    <div className="pill">Hasar {w.dmg}{w.pellets > 1 ? `×${w.pellets}` : ''} · {w.rpm} atış/dk · {w.mag}/{w.reserve}</div>
                    <div className="pill">Menzil {w.range} m · Başlık ×{w.head}</div>
                    <div style={{ color: 'var(--warn)' }}>⛁ {price}</div>
                  </button>
                );
              })}</div></div>
          ))}
        </div>
        {h.mode === 'zombie' && <div className="muted" style={{ marginTop: 8 }}>Zombi modunda mağaza hazırlıkta, dalga aralarında ve düşman kalmadığında açıktır. Bayrak onarımı için ayrıca bayrağın yanında E’ye basabilirsiniz (+{ZOMBIE_CFG.repairHp}).</div>}
      </div>
    </div>
  );
}

export function ChatInput() {
  const [text, setText] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const close = () => { ui.set({ chatOpen: false }); setTimeout(() => engineRef.current?.lock(), 0); };
  return (
    <div style={{ position: 'fixed', left: 14, bottom: 190, width: 380, zIndex: 40 }}>
      <input ref={ref} className="input" maxLength={140} placeholder="Takıma mesaj yaz… (Enter gönder, Esc iptal)" value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { if (text.trim()) void sendChat(text); close(); } else if (e.key === 'Escape') close(); }} />
    </div>
  );
}

export function PauseOverlay() {
  const u = ui.use();
  const [intro, setIntro] = useState(false);
  useEffect(() => { try { setIntro(!localStorage.getItem('kh_intro')); } catch { setIntro(true); } }, []);
  return (
    <div className="overlay">
      <div className="panel col" style={{ width: 'min(92vw, 560px)', textAlign: 'center' }}>
        <h2 style={{ margin: 0 }}>{intro && !u.seenIntro ? 'Fare Kilidi Hakkında' : 'Duraklatıldı'}</h2>
        {intro && !u.seenIntro && <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>Oyun fareyi tarayıcıya <b>kilitler</b>: imleç gizlenir ve fare doğrudan bakış yönünü kontrol eder. Kilidi açmak için <b>Esc</b> tuşuna basın. Sohbet için <b>Enter</b>, mağaza için <b>B</b> kullanın; bu sırada kilit otomatik açılır.</p>}
        <p className="muted" style={{ margin: 0 }}>Çok oyunculu maç sunucuda devam eder; menüde beklemek sizi savunmasız bırakır.</p>
        <button className="btn primary" onClick={() => engineRef.current?.lock()}>▶ Oyuna Devam Et (tıkla)</button>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn" onClick={() => ui.set({ showSettings: true })}>Ayarlar</button>
          <button className="btn" onClick={() => ui.set({ showHelp: true })}>Kontroller</button>
          <button className="btn danger" onClick={() => { void leaveRoom(); }}>Odadan Ayrıl</button>
        </div>
      </div>
    </div>
  );
}

export function LogModal() {
  const u = ui.use(); const l = u.log; if (!l) return null;
  const close = () => { ui.set({ log: null }); engineRef.current?.lock(); };
  return (
    <div className="modal" onClick={close}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <div className="tag" style={{ color: 'var(--warn)' }}>📼 KAYIT {l.id + 1}/7 — {l.place}</div>
        <h2 style={{ margin: '8px 0' }}>{l.title}</h2>
        <p style={{ lineHeight: 1.6, fontSize: 17 }}>{l.text}</p>
        <button className="btn primary" onClick={close}>Kapat</button>
      </div>
    </div>
  );
}
