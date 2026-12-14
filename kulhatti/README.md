# Kül Hattı

Varda Bölgesi’nde (2044) geçen, tarayıcıda oynanan, **oda kodlu çevrimiçi 3D taktik nişancı** oyunu. Bu depo; sunucu tarafı yetkili simülasyonu, botları, 6 oyun modunu, 800 m × 800 m haritayı ve Three.js istemcisini içeren **oynanabilir bir dikey dilimdir**. Ticari bir oyun (AAA) değildir; sınırlamalar aşağıda dürüstçe listelenmiştir.

> **Mimari notu (sapma):** Bu proje, çalışma ortamının zorunlu kıldığı **Next.js (App Router) + Node.js** altyapısı üzerinde kuruludur; Vite yerine Next.js kullanılır. Socket.IO sunucusu `src/instrumentation.ts` aracılığıyla **Next.js’in kendi HTTP sunucusuna (aynı porta)** bağlanır; ayrı bir oyun sunucusu veya ikinci port gerekmez. Fizik için Rapier yerine, istemci ile sunucunun paylaştığı **kendi AABB + yükseklik haritası çarpışma kodu** (`src/shared/sim.ts`) kullanılır.

## Gereksinimler

- **Node.js 20 veya üzeri** (Node 22 ile geliştirildi ve denendi)
- npm
- Masaüstü Chrome veya Edge, klavye ve fare

## Kurulum ve çalıştırma

```bash
npm install

# Geliştirme (0.0.0.0 üzerinde dinler; aynı Wi-Fi’deki cihazlar katılabilir)
npm run dev
# → http://localhost:3000

# Üretim
npm run build
npm run start          # PORT ortam değişkeniyle port seçilebilir: PORT=8080 npm run start

# Tür denetimi
npx tsc --noEmit

# Otomatik testler (Vitest)
npx vitest run
```

> Not: `package.json` betikleri şablondaki haliyle bırakılmıştır (`dev`, `build`, `start`, `typecheck`). Test için `npx vitest run` komutunu kullanın. Veritabanı bu oyun için gerekli değildir; `/api/health` uç noktası şablondan kalan bir sağlık kontrolüdür ve ayrıca oyun sunucusunun hazır olup olmadığını (`game.ready`) gösterir.

## Oda kurma ve katılma

1. Ana menüde takma adınızı yazın ve **“Özel Oda Kur”**a basın. 6 karakterlik bir **oda kodu** alırsınız.
2. Arkadaşlarınız aynı adreste menüye girip kodu yazarak **“Katıl”**a basar.
3. Lobide herkes **“Hazırım”** der; oda sahibi mod ve ayarları seçip **“Maçı Başlat”**a basar.
4. Maçı başlatmak için **en az 2 gerçek oyuncu** gerekir; odada **en fazla 6 gerçek oyuncu** olabilir. PvP’de her takım en fazla 3 savaşçıdan oluşur (3v3); boş yuvalar botlarla doldurulur (ayarlardan kapatılabilir). Zombi modunda tek takım 6 kişiye tamamlanır.
5. Maç bitince oda sahibi **“Tekrar Oyna”** veya **“Lobiye Dön”** seçer; sunucuyu yeniden başlatmak gerekmez.

### Tek bilgisayarda iki sekmeyle deneme

1. `npm run dev` (veya build + start) çalıştırın.
2. Bir sekmede `http://localhost:3000` → oda kurun, kodu not edin.
3. İkinci sekmede (tercihen gizli pencerede) aynı adrese gidip kodla katılın ve “Hazırım” deyin.
4. İlk sekmede “Maçı Başlat”a basın. İki oyuncu da aynı maçta olur. (Arka plandaki sekme tarayıcı tarafından yavaşlatılabilir; iki ayrı pencere kullanın.)

## Aynı Wi-Fi’deki başka bilgisayarlarla oynama (LAN)

1. Sunucuyu çalıştıran bilgisayarın yerel IP adresini bulun:
   - Windows: `ipconfig` → “IPv4 Address” (örn. `192.168.1.23`)
   - macOS/Linux: `ifconfig` veya `ip addr`
2. Diğer cihazlarda tarayıcıdan `http://192.168.1.23:3000` adresini açın (kendi IP’nizi yazın).
3. **Güvenlik duvarı:** Windows’ta “Windows Defender Güvenlik Duvarı” Node.js için izin isteyebilir → **Özel ağlar**a izin verin. Elle: Gelen kurallar → Yeni kural → Bağlantı noktası → TCP 3000 (kullandığınız port) → İzin ver.
4. **Okul / halka açık Wi-Fi uyarısı:** Birçok okul ağı “istemci yalıtımı” (AP isolation) uygular; cihazlar birbirini göremez. Bu durumda LAN bağlantısı **çalışmaz**; sunucuyu internetten erişilebilir bir makinede çalıştırmanız gerekir (aşağıya bakın) veya bir mobil erişim noktası (hotspot) kullanın.

## İnternet üzerinden oynama (dağıtım)

- Node.js çalıştırabilen bir sunucuya (VPS, Render, Railway, Fly.io vb. — **sürekli çalışan Node süreci** gerekir; sunucusuz/serverless platformlar WebSocket’i kalıcı tutamaz) projeyi kopyalayın.
- `npm ci && npm run build && PORT=3000 npm run start`
- **HTTPS ve WebSocket:** Genelde bir ters vekil (Nginx, Caddy, platformun kendi TLS’i) kullanılır. WebSocket yükseltmesine izin verilmelidir. Nginx örneği:
  ```nginx
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 120s;
  }
  ```
  Sayfa `https://` ile açılırsa Socket.IO otomatik olarak `wss://` kullanır.
- Oyun sayfası ve Node sunucusu **aynı alan adındaysa** ek ayar gerekmez. Farklı alan adlarındaysa `.env.example` içindeki `NEXT_PUBLIC_GAME_SERVER_URL` (derleme zamanı) ve `CORS_ORIGIN` (sunucu) değerlerini ayarlayın.
- Oyun durumu bellektedir: tek süreçle çalıştırın (birden fazla örnek odaları paylaşmaz).

## Kontroller

| Tuş | Eylem |
|---|---|
| W A S D | Hareket |
| Fare | Bakış |
| Sol tık / Sağ tık | Ateş / Nişan (dürbün) |
| Shift / Boşluk / Ctrl veya C | Koş / Zıpla / Çömel |
| R | Şarjör değiştir |
| E | Etkileşim (bayrak, bayrak onarımı, kayıt cihazı) |
| B | Mağaza (yalnızca mağaza alanında) |
| 1 · 2 · 3 / fare tekerleği | Silah değiştir |
| Tab | Skor tablosu |
| Enter | Takım sohbeti |
| Esc | Fareyi bırak / duraklat menüsü |

İlk maçta fare kilidinin ne işe yaradığını açıklayan Türkçe bir uyarı gösterilir. Tuş atamaları şu an sabittir (tuş ayarlama ekranı **yoktur**).

## Oyun modları

| Mod | Süre | Özet |
|---|---|---|
| **Teneffüs** (Takım Ölüm Maçı) | tam 7 dk | Her geçerli öldürme +1; eşitlikte 45 sn’lik ani ölüm, kimse öldürmezse beraberlik |
| **Bayrak Kapmaca** | 8 dk / ilk 3 yakalama | Kendi bayrağın üssündeyken sayı; düşen bayrak **tam 5 sn** sonra geri döner, sahibi E ile erken geri gönderebilir |
| **Hakimiyet** | 10 dk / 400 puan | 3 bölge, sunucu doğrulamalı ele geçirme, bölge başı 2 sn’de +1 |
| **Merkez Hattı** | 8 dk | Tek aktif bölge, her 90 sn’de değişir, sonraki bölge/geri sayım gösterilir |
| **Röle Baskını** | 2 × 3 dk | Saldıran takım röle odasında 20 sn’lik yükleme yapar; yarıda roller değişir; **limitli (dalga halinde, 12 sn) doğuş** |
| **Zombi Bayrak Savunması** | tam 5 dk | 8 dalga, 3 enfekte türü + son dalgada dev enfekte; bayrak canı sıfırlanırsa anında yenilgi |

Tüm PvP modları **hazırlık bariyeri** ile başlar (sunucu açar); zombi modunda aynı mantıkla karakol kapıları kapalıdır.

## Ağ ve hile koruması (özet)

- Sunucu **yetkilidir**: 25 Hz sabit tick; istemci yalnızca girdi gönderir (yön tuşları, bakış açısı, tuş bitleri, silah seçimi). Pozisyon, hız, ateş hızı, şarjör, yeniden doldurma, isabet, hasar, kredi, bayrak/bölge etkileşimi, mağaza menzili ve maç sonucu **sunucuda** hesaplanır.
- İstemci kendi hareketini **tahmin eder** ve sunucu anlık görüntüsüyle **uzlaştırır** (client-side prediction + reconciliation); uzak oyuncular enterpolasyonla çizilir.
- İsabet doğrulaması sunucudadır (hitscan + bina/arazi/bariyer engelleme + ince ahşap duvar penetrasyonu). İsabet için sınırlı (≤ 320 ms) gecikme telafisi yapılır.
- **Görünürlük filtresi:** düşman konumları yalnızca bir takım arkadaşının görüş hattı varsa istemciye gönderilir (duvar hilesi riskini azaltır).
- Socket.IO: tüm yükler doğrulanır/sınırlandırılır (maks. 20 KB), olay başına hız sınırı, oda kodu doğrulaması, takma ad/sohbet temizliği (HTML/script engellenir), odalar `socket.io` odalarıyla yalıtılmıştır.
- Bağlantı kopması: maçta oyuncunun yuvası **30 sn** korunur (bu sürede yapay zekâ kontrol eder), dönerse kaldığı yerden devam eder; dönmezse yuva bota devredilir.
- Bu önlemler temel korumalardır; **“hile yapılamaz” iddiası yoktur.**

## Silahlar ve ekonomi

`src/shared/config.ts` tüm denge değerlerini tek yerde toplar: AKM, M4A1, SCAR-H, AUG; MP5, UMP45, Vector; pompalı ve yarı otomatik pompalı; AWP, Scout; M249; Glock, USP, P250, Desert Eagle, Revolver; bıçak. Her silahın hasar/menzil düşüşü, baş/gövde/uzuv çarpanı, atış hızı, şarjör/yedek, yeniden doldurma, **sabit (öğrenilebilir) geri tepme deseni**, dağılım, ADS süresi, hareket cezası, penetrasyon, fiyat ve ses profili vardır. Krediler yalnızca maç içindir, maç bitince sıfırlanır ve gerçek parayla ilgisi yoktur.

## Harita

800 m × 800 m, deterministik (aynı tohum): iki karşılıklı üs, Harabe Kasaba (içine girilebilen, merdivenli binalar), Çam Ormanı, Manevra Sahası (demiryolu), HELIX Araştırma Tesisi, Kuru Dere (6 geçit: ana köprü, iki demiryolu köprüsü, iki boru köprüsü; ayrıca yürünebilir sığ su), Telsiz Tepesi (röle), Merkez Kavşağı ve Kızılçam Karakolu (zombi savunma alanı). Üç ana rota: doğrudan merkez yolu, ormanlık yan yol, nehir/demiryolu hattı. Harita sınırı yaklaşınca kırmızı bir duvar ve uyarı ile belirtilir. 7 adet bulunabilir kayıt cihazı (hikâye) vardır.

## Varlıklar ve lisanslar

**Hiçbir harici model, doku veya ses dosyası kullanılmaz.** Her şey kodla üretilir:
- Dokular: tarayıcıda `canvas` ile üretilen prosedürel dokular.
- Modeller: Three.js ilkellerinden üretilen prosedürel silah, oyuncu, zombi ve bina geometrisi.
- Sesler: WebAudio ile sentezlenen silah, yeniden doldurma, adım, zombi, bariyer ve müzik sesleri.
- Yazı tipi: sistem yazı tipleri.
- Kullanılan açık kaynak kütüphaneler: Next.js, React, Three.js, Socket.IO, Vitest (MIT lisanslı).

## Uygulananlar

Oda kodlu çok oyunculu lobi, hazır olma, ev sahibi ayarları, takım dengeleme, bot doldurma, yetkili sunucu simülasyonu, tahmin/uzlaştırma, 6 oyun modu, bariyer başlangıcı, ekonomi ve mağaza, 17 silah + bıçak, bot yapay zekâsı (görüş hattı/açı/menzil algısı, zorluk seviyeleri, moda özel hedefler), zombi dalgaları (3 tür + dev), mini harita, skor tablosu, öldürme akışı, takım sohbeti, altyazılı telsiz mesajları, ayarlar (hassasiyet, FOV, 3 ses seviyesi, 3 grafik kalitesi, render çözünürlüğü), prosedürel ses ve görsel efektler, Türkçe arayüz.

## Bilinen sınırlamalar (dürüst liste)

- **Tarayıcıda uçtan uca elle oynama testi bu geliştirme ortamında yapılamadı** (başsız Chromium sistem kütüphanesi eksikti). Sunucu mantığı otomatik testlerle, Socket.IO akışı gerçek WebSocket istemcileriyle denendi; **grafik/giriş/HUD tarafı gerçek tarayıcıda kapsamlı biçimde sınanmadı** ve hata içerebilir.
- Görseller prosedüreldir; modeller kutu/ilkel tabanlıdır (geçici görsel seviyesi). Ağaçlar/kayalar için çarpışma kutuları görselden biraz farklı olabilir.
- Bot yol bulma 8 m’lik ızgara üzerindedir; botlar dar iç mekânlarda (özellikle Röle Baskını’nın tesis içi koridorlarında) takılabilir veya içeri giremeyebilir.
- Oyuncular birbirine çarpmaz (oyuncu-oyuncu çarpışması yok); el bombası yoktur; “yere yıkılma/canlandırma” yoktur (adil yeniden doğuş kuralları kullanılır).
- Tuş atamaları değiştirilemez. Grafik kalitesi/render çözünürlüğü bir sonraki maç yüklenişinde uygulanır.
- Kayıt cihazlarının “bulundu” durumu yalnızca tarayıcıda (localStorage) tutulur.
- Gecikme telafisi basit tutulmuştur; yüksek gecikmede (>300 ms) isabet kaçabilir.
- Sunucu tek süreçlidir ve durum bellektedir; ölçeklenmez. Kalıcı hesap/skor yoktur.
- Mobil/dokunmatik cihazlar desteklenmez.
