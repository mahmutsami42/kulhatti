import type { ModeId } from './config';

export const TEAM_NAMES = ['Varda Yerel Savunma Birliği', 'HELIX Saha Güvenliği'] as const;
export const TEAM_SHORT = ['VARDA', 'HELIX'] as const;
export const TEAM_ICON = ['▲', '◆'] as const;

export const OPENING = [
  'Varda Bölgesi, 2044. Sel sonrası kurulan acil savunma ağı HELIX, bir yazılım hatasından sonra bölgedeki yerleşimleri birbirinden kopardı ve sivilleri “tehdit” olarak sınıflandırmaya başladı.',
  'Geriye kalan iletişim röleleri ve ikmal yolları için iki taraf çarpışıyor: Varda Yerel Savunma Birliği, kasabalarını geri almak istiyor. HELIX Saha Güvenliği ise sistemi kapatmanın daha büyük bir felaket doğuracağını savunuyor.',
  'İki komuta kademesi de sana her şeyi anlatmıyor. Sahada bulduğun kayıtlar farklı bir hikâye anlatabilir.',
];

export const MODE_BRIEF: Record<ModeId, string> = {
  tdm: 'Teneffüs: Kasaba ile kavşak arasındaki boşluk iki tarafın da “ara verme” noktası. Önce bariyer inecek; sonra yedi dakikanız var. Daha fazla saf dışı bırakan, bölgenin sinyal önceliğini alır.',
  ctf: 'Bayrak Kapmaca: Her iki üste de eski ikmal sancağı kaldı; hangi tarafın ikmal yollarını kullanacağını bu sancaklar belirliyor. Rakibin sancağını al, ama kendi sancağın yerinde değilse sayı yok.',
  dom: 'Hakimiyet: Kasaba, kavşak ve manevra sahası üç ana ikmal düğümü. Bir düğümü tutan taraf, röle ağından zamanla veri çeker. Düğümleri elinde tut.',
  koth: 'Merkez Hattı: HELIX’in bozuk ağı, aktif “merkez hattını” rastgele aralıklarla başka bir noktaya kaydırıyor. Hattı kim tutarsa o dakikalık yetkiyi alır.',
  raid: 'Röle Baskını: HELIX Araştırma Tesisi’ndeki röle odasına veri yüklenirse ağın kontrolü değişir. Saldıranlar yüklemeyi tamamlamaya, savunanlar engellemeye çalışır. Roller yarıda değişir.',
  zombie: 'Zombi Bayrak Savunması: HELIX araştırma tesisindeki sızıntı, enfekte insanlara dönüştü. Kızılçam Karakolu’ndaki bayrak, bölgedeki son güvenli buluşma noktası. Beş dakika dayanın.',
};

export interface LogEntry { id: number; title: string; place: string; text: string }
export const LOGS: LogEntry[] = [
  { id: 0, title: 'Kasaba Sakini — Ses Kaydı', place: 'Harabe Kasaba', text: 'Dronlar sabah yedide geldi, kimlik sormadılar. Eczanenin önünde Varda’nın adamları yakıtı alıp gitti, bize “geçici” dediler. Kim haklı bilmiyorum; ikisi de bizi kapıda bıraktı.' },
  { id: 1, title: 'Telsiz Subayı — T-3 Röle Günlüğü', place: 'Telsiz Tepesi', text: 'T-3 rölesini kasabaya kapattık. Komuta “HELIX dinlemesin” diyor ama asıl sebep başka: tahliye konvoyu sivilsiz çıktı. Bunu kayıtlara “teknik arıza” diye geçtim.' },
  { id: 2, title: 'Sevkiyat Çizelgesi — Hat 4', place: 'Manevra Sahası', text: 'Vagon 12: “Varda — Gıda Yardımı” etiketli ama içi mühimmat. Vagon 17: “HELIX — Tıbbi Malzeme” etiketli ama içinde sızdırmazlık kitleri ve izolasyon kapıları. İki taraf da yalan yazıyor.' },
  { id: 3, title: 'Dr. Nehir Alpaslan — Terminal Notu', place: 'HELIX Araştırma Tesisi', text: 'Kapatma protokolü yanlış pozitif yüzünden başladı. Sızıntıyı bildirdim ama “sistem kendini düzeltir” dediler. Bodrum katındakiler artık insan gibi davranmıyor. Röle odasını açık bırakıyorum; birisi duyarsa…' },
  { id: 4, title: 'Çavuş Demirtaş — Karakol Defteri', place: 'Kızılçam Karakolu', text: 'Sarı etiketli kişileri avluda tuttuk, komuta “kimseye bir şey söyleme” dedi. Geceleri öksürük sesleri artıyor. Bayrağı indirmedim; en azından buraya gelen biri nereye gideceğini bilsin.' },
  { id: 5, title: 'Varda Komuta Notu', place: 'Varda Üssü', text: 'Röleyi ele geçirmek için kasabadaki kayıpları göze alın. Sivil rapor sayılarını değiştirmeyin ama basına “kontrollü” deyin.' },
  { id: 6, title: 'HELIX Saha Notu', place: 'HELIX Üssü', text: 'Sivil sınıflandırma eşiği düşürüldü. Yanlış pozitifleri raporlamayın; sistem güveni korunmalı. Varda’nın iddialarını “propaganda” olarak işaretleyin.' },
];

export const END_LINES = {
  winTeam: (t: string) => `${t} bölgenin sinyal önceliğini aldı. Ama kayıtlara bakılırsa, gerçek henüz kimsenin elinde değil.`,
  draw: 'İki taraf da geri çekildi. Sinyal sessizliğe gömüldü; kayıtlar hâlâ sahada bekliyor.',
  zombieWin: 'Bayrak ayakta kaldı. Karakolda sabaha kadar nöbet tutulacak; ama sızıntının kaynağı hâlâ HELIX tesisinde.',
  zombieLose: 'Bayrak düştü. Karakol karardı; telsizdeki son ses “hâlâ buradayız” dedi.',
};

export const TIPS = [
  'Geri tepmeyi öğren: her silahın kamera tepmesi sabittir, aşağı çekerek dengeleyebilirsin.',
  'Bariyer açılana kadar mağazadan alışveriş yap: B tuşu ile alışveriş menüsünü aç.',
  'Kendi bayrağın üssünde değilse yakalama sayısı artmaz; önce bayrağını geri gönder.',
  'Koşarken ve zıplarken nişan açılır. Doğru atış için dur, çömel ya da nişan al.',
  'İnce ahşap duvarlar tüfek ve keskin nişancı mermilerini geçirebilir.',
  'Kayıt cihazlarını bulmak için E tuşuna basarak yakından incele.',
];
