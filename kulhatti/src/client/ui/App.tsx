'use client';
import { useEffect, useRef, useState } from 'react';
import { DIFFICULTY, MODES, MODE_IDS, type ModeId } from '../../shared/config';
import { LOGS, MODE_BRIEF, OPENING, TEAM_ICON, TEAM_NAMES, TEAM_SHORT, TIPS } from '../../shared/story';
import type { Slot } from '../../shared/types';
import { audio } from '../audio';
import { backToLobby, createRoom, getSocket, joinRoom, leaveRoom, sendChat, setReady, startMatch, swapTeam, updateSettings } from '../session';
import { DEFAULT_SETTINGS, hud, loadSettings, saveSettings, ui, type Settings } from '../store';
import { BuyMenu, ChatInput, GameView, Hud, LogModal, PauseOverlay } from './Hud';

const tc = (t: number) => (t === 0 ? 't0' : 't1');

function applySettings(p: Partial<Settings>) {
  const s = { ...ui.get().settings, ...p };
  ui.set({ settings: s }); saveSettings(s); audio.setVolumes(s); audio.tts = s.tts;
}

function Menu() {
  const u = ui.use();
  const [name, setName] = useState(u.name);
  const [code, setCode] = useState('');
  const go = (fn: () => Promise<boolean>) => { audio.init(); try { localStorage.setItem('kh_name', name); } catch { /* yok say */ } ui.set({ name }); void fn(); };
  return (
    <div className="screen bgfx">
      <div className="col" style={{ width: 'min(94vw, 980px)', alignItems: 'stretch' }}>
        <div style={{ textAlign: 'center', marginBottom: 8 }}>
          <h1 className="title">KÜL HATTI</h1>
          <div className="sub">Varda Bölgesi · 2044 · Çevrimiçi Taktik FPS</div>
        </div>
        <div className="grid2">
          <div className="panel col">
            <h3 style={{ margin: 0 }}>Savaşa Katıl</h3>
            <label className="muted">Takma adın</label>
            <input className="input" maxLength={16} placeholder="Örn. Kartal" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn primary" disabled={u.busy || name.trim().length < 2} onClick={() => go(() => createRoom(name))}>＋ Özel Oda Kur</button>
            <div className="row">
              <input className="input" style={{ letterSpacing: '.3em', textTransform: 'uppercase', fontFamily: 'monospace' }} maxLength={6} placeholder="ODA KODU" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
              <button className="btn cyan" disabled={u.busy || name.trim().length < 2 || code.trim().length < 6} onClick={() => go(() => joinRoom(code, name))}>Katıl</button>
            </div>
            <div className="err">{u.error}</div>
            <div className="muted" style={{ fontSize: 13 }}>{u.connected ? '● Sunucuya bağlı' : '○ Sunucuya bağlanılıyor…'} · Bir maç için en az 2 gerçek oyuncu gerekir (en fazla 6).</div>
          </div>
          <div className="panel col">
            <h3 style={{ margin: 0 }}>Görev Özeti</h3>
            <p style={{ margin: 0, lineHeight: 1.55, fontSize: 15 }}>{OPENING[0]}</p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.5, fontSize: 14 }}>{OPENING[2]}</p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button className="btn small" onClick={() => ui.set({ showStory: true })}>📼 Hikâye ve Kayıtlar</button>
              <button className="btn small" onClick={() => ui.set({ showHelp: true })}>🎮 Nasıl Oynanır</button>
              <button className="btn small" onClick={() => ui.set({ showSettings: true })}>⚙ Ayarlar</button>
            </div>
            <div className="row" style={{ gap: 14, marginTop: 4 }}>
              <span className="t0"><b>{TEAM_ICON[0]} {TEAM_NAMES[0]}</b></span><span className="muted">vs</span><span className="t1"><b>{TEAM_ICON[1]} {TEAM_NAMES[1]}</b></span>
            </div>
          </div>
        </div>
        <div className="muted" style={{ textAlign: 'center', fontSize: 12 }}>Chrome veya Edge önerilir · Klavye ve fare gerekir</div>
      </div>
    </div>
  );
}

function SlotView({ s }: { s: Slot }) {
  return (
    <div className={`slot ${s.kind}`}>
      <span style={{ fontSize: 20 }}>{s.kind === 'human' ? '👤' : s.kind === 'bot' ? '🤖' : '＋'}</span>
      <div style={{ flex: 1 }}>
        <b>{s.name}</b> {s.host && <span className="tag" style={{ color: 'var(--warn)' }}>★ Oda sahibi</span>}
        {s.kind === 'bot' && <span className="pill"> · yapay zekâ</span>}
        {s.kind === 'human' && s.connected === false && <span className="tag" style={{ color: 'var(--bad)' }}>bağlantı yok</span>}
      </div>
      {s.kind === 'human' && <span className="tag" style={{ color: s.ready ? 'var(--good)' : 'var(--dim)' }}>{s.ready ? '✓ Hazır' : '… Bekliyor'}</span>}
    </div>
  );
}

function Lobby() {
  const u = ui.use(); const l = u.lobby;
  const [msg, setMsg] = useState(''); const [chat, setChat] = useState(''); const [err, setErr] = useState('');
  const chatRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, [u.chat.length]);
  if (!l) return <div className="screen bgfx"><div className="muted">Lobi yükleniyor…</div></div>;
  const host = l.hostId === u.youId, mode = MODES[l.settings.mode];
  const me = l.teams.flat().find((s) => s.id === u.youId);
  const set = (p: Partial<typeof l.settings>) => { void updateSettings(p).then((r) => setErr(r.err ?? '')); };
  const copy = () => { void navigator.clipboard?.writeText(l.code); setMsg('Oda kodu kopyalandı.'); setTimeout(() => setMsg(''), 1800); };
  return (
    <div className="screen bgfx" style={{ alignItems: 'flex-start' }}>
      <div className="col" style={{ width: 'min(96vw, 1180px)', padding: '18px 0' }}>
        <div className="panel row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div><div className="muted" style={{ fontSize: 12, letterSpacing: '.2em' }}>ODA KODU — ARKADAŞLARINLA PAYLAŞ</div><div className="row"><span className="code">{l.code}</span><button className="btn small" onClick={copy}>Kopyala</button><span className="pill">{msg}</span></div></div>
          <div className="muted">Oyuncular: <b style={{ color: '#fff' }}>{l.humans}/{l.maxHumans}</b> · Maç için en az 2 gerçek oyuncu</div>
          <button className="btn danger" onClick={() => { void leaveRoom(); }}>Odadan Ayrıl</button>
        </div>
        <div className="grid2" style={{ gridTemplateColumns: '1.25fr 1fr' }}>
          <div className="col">
            <div className="panel col">
              <div className="row" style={{ flexWrap: 'wrap' }}>{MODE_IDS.map((m: ModeId) => <button key={m} className={`modetab ${l.settings.mode === m ? 'on' : ''}`} disabled={!host} onClick={() => set({ mode: m })}>{MODES[m].name}</button>)}</div>
              {!host && <div className="pill">Modu yalnızca oda sahibi seçebilir.</div>}
              <h3 style={{ margin: '4px 0 0' }}>{mode.name} <span className="muted" style={{ fontWeight: 400, fontSize: 14 }}>— {mode.tag} · {mode.minutes} dk</span></h3>
              <div style={{ lineHeight: 1.5 }}>{mode.desc}</div>
              <ul style={{ margin: '0 0 0 18px', padding: 0, lineHeight: 1.55, fontSize: 14 }}>{mode.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
              <div className="tag" style={{ borderColor: 'var(--warn)', color: 'var(--warn)', whiteSpace: 'normal', borderRadius: 8 }}>⟳ {mode.respawn}</div>
              <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>{MODE_BRIEF[l.settings.mode]}</div>
            </div>
            <div className="panel col">
              <b>Maç Ayarları {host ? '' : '(yalnızca görüntüleme)'}</b>
              <div className="row" style={{ flexWrap: 'wrap', gap: 16 }}>
                <label className="row"><input type="checkbox" disabled={!host} checked={l.settings.botFill} onChange={(e) => set({ botFill: e.target.checked })} /> Boş yuvaları botlarla doldur</label>
                <label className="row"><input type="checkbox" disabled={!host} checked={l.settings.keepLoadout} onChange={(e) => set({ keepLoadout: e.target.checked })} /> Satın alınan silah yeniden doğuşta korunur</label>
                <label className="row">Bot zorluğu
                  <select className="input" style={{ width: 'auto', padding: '6px' }} disabled={!host} value={l.settings.difficulty} onChange={(e) => set({ difficulty: e.target.value as 'kolay' | 'orta' | 'zor' })}>{Object.keys(DIFFICULTY).map((d) => <option key={d} value={d}>{d[0].toUpperCase() + d.slice(1)}</option>)}</select></label>
                {l.settings.mode === 'ctf' && <>
                  <label className="row">Yakalama hedefi
                    <select className="input" style={{ width: 'auto', padding: '6px' }} disabled={!host} value={l.settings.ctfTarget} onChange={(e) => set({ ctfTarget: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
                  <label className="row">Taşıyıcı hızı
                    <select className="input" style={{ width: 'auto', padding: '6px' }} disabled={!host} value={l.settings.carrierSlow} onChange={(e) => set({ carrierSlow: Number(e.target.value) })}><option value={1}>Normal</option><option value={0.9}>%10 yavaş</option><option value={0.8}>%20 yavaş</option></select></label>
                  <span className="tag">Kural: yalnızca kendi bayrağın üssündeyken sayı alırsın</span></>}
              </div>
              <div className="err">{err}</div>
            </div>
          </div>
          <div className="col">
            <div className="panel col">
              {l.teams.map((slots, t) => (
                <div key={t}>
                  <div className={`teamhead ${l.settings.mode === 'zombie' ? '' : tc(t)}`}>{l.settings.mode === 'zombie' ? '☣ Savunma Takımı (işbirlikçi)' : `${TEAM_ICON[t]} ${TEAM_NAMES[t]}`}</div>
                  <div className="col" style={{ gap: 6 }}>{slots.map((s, i) => <SlotView key={i} s={s} />)}</div>
                </div>
              ))}
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {MODES[l.settings.mode].pvp && <button className="btn small" onClick={() => { void swapTeam().then((r) => setErr(r.err ?? '')); }}>⇄ Takım Değiştir</button>}
                {host ? (
                  <button className="btn primary" disabled={!l.canStart} onClick={() => { audio.init(); void startMatch().then((r) => setErr(r.err ?? '')); }}>▶ Maçı Başlat</button>
                ) : (
                  <button className={`btn ${me?.ready ? '' : 'cyan'}`} onClick={() => { audio.init(); void setReady(!me?.ready); }}>{me?.ready ? '✓ Hazırsın (iptal)' : 'Hazırım'}</button>
                )}
              </div>
              {!l.canStart && host && <div className="err">{l.reason}</div>}
              {!host && <div className="pill">Maçı oda sahibi başlatır. Hazır olduğunda “Hazırım” düğmesine bas.</div>}
              {u.error && <div className="err">{u.error}</div>}
            </div>
            <div className="panel col">
              <b>Sohbet</b>
              <div className="chat" ref={chatRef}>{u.chat.map((m, i) => <div key={i}><b>{m.from}:</b> {m.text}</div>)}</div>
              <input className="input" maxLength={140} placeholder="Mesaj yaz ve Enter’a bas…" value={chat} onChange={(e) => setChat(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && chat.trim()) { void sendChat(chat); setChat(''); } }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Loading() {
  const u = ui.use(); const i = u.init;
  const tip = useRef(TIPS[Math.floor(Math.random() * TIPS.length)]);
  if (!i) return null;
  return (
    <div className="screen bgfx" style={{ zIndex: 60 }}>
      <div className="panel col" style={{ width: 'min(94vw, 760px)' }}>
        <div className="sub" style={{ margin: 0 }}>Görev yükleniyor — {MODES[i.mode].name}</div>
        <h2 style={{ margin: 0 }}>Varda Bölgesi, 2044</h2>
        {OPENING.map((p, k) => <p key={k} style={{ margin: 0, lineHeight: 1.55 }}>{p}</p>)}
        <p style={{ margin: 0, lineHeight: 1.55, color: 'var(--warn)' }}>{MODE_BRIEF[i.mode]}</p>
        <div className={`tag ${tc(i.team)}`} style={{ alignSelf: 'flex-start' }}>Takımın: {i.mode === 'zombie' ? 'Savunma' : `${TEAM_ICON[i.team]} ${TEAM_NAMES[i.team]}`}</div>
        <div className="bar"><i style={{ width: `${u.loadPct}%`, background: 'var(--varda)' }} /></div>
        <div className="muted" style={{ fontSize: 14 }}>{u.loadPct < 100 ? `Harita oluşturuluyor… %${u.loadPct}` : 'Diğer oyuncular bekleniyor…'} · İpucu: {tip.current}</div>
      </div>
    </div>
  );
}

function Results() {
  const u = ui.use(); const r = u.results, l = u.lobby;
  if (!r) return null;
  const my = u.init?.team ?? 0, host = l?.hostId === u.youId;
  const pvp = !r.coop;
  const outcome = r.coop ? (r.winner === 0 ? 'ZAFER' : 'YENİLGİ') : r.winner === null ? 'BERABERLİK' : r.winner === my ? 'ZAFER' : 'YENİLGİ';
  const col = outcome === 'ZAFER' ? 'var(--good)' : outcome === 'YENİLGİ' ? 'var(--bad)' : 'var(--warn)';
  const m = Math.floor(r.durationMs / 60000), s = Math.floor((r.durationMs % 60000) / 1000);
  return (
    <div className="screen bgfx" style={{ alignItems: 'flex-start' }}>
      <div className="col" style={{ width: 'min(96vw, 960px)', padding: '20px 0' }}>
        <div className="panel" style={{ textAlign: 'center' }}>
          <div className="sub" style={{ margin: 0 }}>{MODES[r.mode].name} — Maç Sonucu · süre {m}:{String(s).padStart(2, '0')}</div>
          <div style={{ fontSize: 64, fontWeight: 900, color: col, lineHeight: 1.1 }}>{outcome}</div>
          <h2 style={{ margin: '4px 0' }}>{r.headline}</h2>
          {pvp && <div style={{ fontSize: 30, fontWeight: 800 }}><span className="t0">{TEAM_ICON[0]} {TEAM_SHORT[0]} {r.scores[0]}</span> <span className="muted">—</span> <span className="t1">{r.scores[1]} {TEAM_SHORT[1]} {TEAM_ICON[1]}</span></div>}
          <p className="muted" style={{ maxWidth: 680, margin: '8px auto', lineHeight: 1.5 }}>{r.detail}</p>
        </div>
        <div className="panel">
          {(pvp ? [0, 1] : [0]).map((g) => (
            <div key={g} style={{ marginBottom: 10 }}>
              <div className={`teamhead ${pvp ? tc(g) : ''}`}>{pvp ? `${TEAM_ICON[g]} ${TEAM_NAMES[g]}` : '☣ Savunma Takımı'}</div>
              <table className="sb"><thead><tr><th>Oyuncu</th><th>Öldürme</th><th>Yardım</th><th>Ölüm</th><th>Yakalama</th><th>Hedef eylemi</th><th>Kazanılan kredi</th></tr></thead>
                <tbody>{r.rows.filter((x) => !pvp || x.team === g).sort((a, b) => b.k - a.k).map((x) => <tr key={x.pid} className={x.pid === u.init?.pid ? 'me' : ''}><td>{x.bot ? '🤖 ' : ''}{x.name}</td><td>{x.k}</td><td>{x.a}</td><td>{x.d}</td><td>{x.caps}</td><td>{x.obj}</td><td>{x.cr}</td></tr>)}</tbody></table>
            </div>
          ))}
        </div>
        <div className="panel row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
          {host ? (<>
            <button className="btn primary" disabled={!l?.canStart} onClick={() => { void startMatch(); }}>↻ Tekrar Oyna (aynı ayarlar)</button>
            <button className="btn" onClick={() => { void backToLobby(); }}>Lobiye Dön</button>
          </>) : <span className="muted">Oda sahibinin tekrar oynamasını ya da lobiye dönmesini bekleyin…</span>}
          <button className="btn danger" onClick={() => { void leaveRoom(); }}>Odadan Ayrıl</button>
        </div>
        {host && !l?.canStart && <div className="err" style={{ textAlign: 'center' }}>{l?.reason}</div>}
      </div>
    </div>
  );
}

function SettingsModal() {
  const u = ui.use(); const s = u.settings;
  const sl = (label: string, key: keyof Settings, min: number, max: number, step: number, fmt: (v: number) => string) => (
    <label className="col" style={{ gap: 2 }}><div className="row" style={{ justifyContent: 'space-between' }}><span>{label}</span><b>{fmt(s[key] as number)}</b></div>
      <input className="slider" type="range" min={min} max={max} step={step} value={s[key] as number} onChange={(e) => applySettings({ [key]: Number(e.target.value) } as Partial<Settings>)} /></label>
  );
  return (
    <div className="modal" onClick={() => ui.set({ showSettings: false })}>
      <div className="panel col" onClick={(e) => e.stopPropagation()}>
        <h2 style={{ margin: 0 }}>Ayarlar</h2>
        {sl('Fare hassasiyeti', 'sens', 0.2, 3, 0.05, (v) => v.toFixed(2))}
        {sl('Görüş alanı (FOV)', 'fov', 60, 110, 1, (v) => `${v}°`)}
        {sl('Ana ses', 'master', 0, 1, 0.01, (v) => `%${Math.round(v * 100)}`)}
        {sl('Efekt sesi', 'sfx', 0, 1, 0.01, (v) => `%${Math.round(v * 100)}`)}
        {sl('Müzik sesi', 'music', 0, 1, 0.01, (v) => `%${Math.round(v * 100)}`)}
        <label className="row" style={{ justifyContent: 'space-between' }}>Grafik kalitesi
          <select className="input" style={{ width: 'auto' }} value={s.quality} onChange={(e) => applySettings({ quality: e.target.value as Settings['quality'] })}><option value="low">Düşük (entegre ekran kartı)</option><option value="medium">Orta</option><option value="high">Yüksek</option></select></label>
        {sl('Render çözünürlüğü', 'scale', 0.5, 1.25, 0.05, (v) => `%${Math.round(v * 100)}`)}
        <label className="row"><input type="checkbox" checked={s.tts} onChange={(e) => applySettings({ tts: e.target.checked })} /> Telsiz mesajlarını sesli oku (tarayıcının Türkçe sesi varsa)</label>
        <div className="muted" style={{ fontSize: 13 }}>Grafik kalitesi ve render çözünürlüğü bir sonraki maçın yüklenişinde uygulanır. Diğer ayarlar anında geçerlidir.</div>
        <div className="row"><button className="btn" onClick={() => applySettings({ ...DEFAULT_SETTINGS })}>Varsayılanlar</button><button className="btn primary" onClick={() => ui.set({ showSettings: false })}>Tamam</button></div>
      </div>
    </div>
  );
}

function HelpModal() {
  const rows: [string, string][] = [['W A S D', 'Hareket'], ['Fare', 'Etrafa bak'], ['Sol tık', 'Ateş et'], ['Sağ tık', 'Nişan al (dürbün)'], ['Shift', 'Koş'], ['Boşluk', 'Zıpla'], ['Ctrl / C', 'Çömel'], ['R', 'Şarjör değiştir'], ['E', 'Etkileşim: bayrak, onarım, kayıt'], ['B', 'Mağaza (üssünde / güvenli alanda)'], ['1 · 2 · 3 / Fare tekerleği', 'Silah değiştir'], ['Tab', 'Skor tablosu'], ['Enter', 'Takım sohbeti'], ['Esc', 'Fareyi bırak / duraklat menüsü']];
  return (
    <div className="modal" onClick={() => ui.set({ showHelp: false })}>
      <div className="panel col" onClick={(e) => e.stopPropagation()}>
        <h2 style={{ margin: 0 }}>Nasıl Oynanır?</h2>
        <table className="sb"><tbody>{rows.map(([k, v]) => <tr key={k}><td><b>{k}</b></td><td>{v}</td></tr>)}</tbody></table>
        <ul style={{ margin: '0 0 0 18px', lineHeight: 1.6, fontSize: 14 }}>
          <li>Önce bir oda kurun, kodu arkadaşınızla paylaşın. Maç için en az 2 gerçek oyuncu gerekir (en fazla 6).</li>
          <li>Maç başında bariyer sizi kendi hazırlık alanınızda tutar; bu sürede mağazadan alışveriş yapın.</li>
          <li>Krediler yalnızca maç içindir. Öldürme, yardım ve hedef eylemleri kredi kazandırır.</li>
          <li>Geri tepme sabittir: ateş ederken fareyi aşağı çekerek öğrenebilirsiniz.</li>
        </ul>
        <button className="btn primary" onClick={() => ui.set({ showHelp: false })}>Kapat</button>
      </div>
    </div>
  );
}

function StoryModal() {
  const u = ui.use();
  return (
    <div className="modal" onClick={() => ui.set({ showStory: false })}>
      <div className="panel col" onClick={(e) => e.stopPropagation()}>
        <h2 style={{ margin: 0 }}>Hikâye ve Kayıtlar</h2>
        {OPENING.map((p, i) => <p key={i} style={{ margin: 0, lineHeight: 1.55 }}>{p}</p>)}
        <h3 style={{ margin: '8px 0 0' }}>Bulunan Kayıtlar ({u.logsFound.length}/{LOGS.length})</h3>
        {LOGS.map((l) => u.logsFound.includes(l.id)
          ? <div key={l.id} className="slot" style={{ display: 'block' }}><b>{l.title}</b> <span className="pill">— {l.place}</span><div style={{ marginTop: 4, lineHeight: 1.5 }}>{l.text}</div></div>
          : <div key={l.id} className="slot empty">🔒 Kayıt {l.id + 1} — henüz bulunmadı (harita üzerinde sarı kayıt cihazlarını ara)</div>)}
        <button className="btn primary" onClick={() => ui.set({ showStory: false })}>Kapat</button>
      </div>
    </div>
  );
}

export default function App() {
  const u = ui.use();
  useEffect(() => {
    const s = loadSettings();
    let name = ''; try { name = localStorage.getItem('kh_name') ?? ''; } catch { /* yok say */ }
    let intro = false; try { intro = !!localStorage.getItem('kh_intro'); } catch { /* yok say */ }
    ui.set({ settings: s, name, seenIntro: intro });
    audio.setVolumes(s); audio.tts = s.tts;
    getSocket();
    void hud;
  }, []);
  const inGame = u.screen === 'game' || u.screen === 'loading';
  const pause = u.screen === 'game' && !u.locked && !u.chatOpen && !u.showBuy && !u.log && !u.showSettings && !u.showHelp;
  return (
    <>
      {u.screen === 'menu' && <Menu />}
      {u.screen === 'lobby' && <Lobby />}
      {u.screen === 'results' && <Results />}
      {inGame && <GameView />}
      {u.screen === 'game' && <Hud />}
      {u.screen === 'loading' && <Loading />}
      {u.screen === 'game' && u.chatOpen && <ChatInput />}
      {u.screen === 'game' && u.showBuy && <BuyMenu />}
      {u.screen === 'game' && <LogModal />}
      {pause && <PauseOverlay />}
      {u.showSettings && <SettingsModal />}
      {u.showHelp && <HelpModal />}
      {u.showStory && <StoryModal />}
    </>
  );
}
