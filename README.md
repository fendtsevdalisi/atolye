# Atölye: el hareketleriyle 3B tasarım

> **English:** Atölye ("workshop") turns hand gestures into 3D parts. Your webcam tracks your hand, you draw a shape in the air and it becomes a solid with live millimetre dimensions; pinch to rotate, use two hands to scale. Built with TypeScript, three.js and MediaPipe Hands. Everything runs locally and no camera data leaves your computer. The interface is in Turkish.

![Atölye ekranı](docs/ekran.png)

Kamera elini izler, şekiller anında oluşur. Hiçbir hareket internete veya yapay zekâya gitmez; her şey bu bilgisayarda, ekran kartında çalışır. (Kullanılan MediaPipe kitaplığının Google'a giden kendi kullanım istatistiği kaydı olabilir; uygulama kamera görüntüsünü hiçbir yere yollamaz.)

## Başlatma
[Node.js](https://nodejs.org) kurulu olmalı.

```
npm install
npm run dev
```
Sonra `http://localhost:5180` adresini aç ve kamera izni ver. Windows'ta `npm install` sonrası `Atolye.cmd` dosyasına çift tıklamak da yeter.

## Döndür / büyüt aracı (H)
| Hareket | Sonuç |
|---|---|
| Tek elle kıstır, sürükle | Ortam (bakış) döner |
| İşaret açık + başparmak ayrık (L), kısa süre sabit tut, sonra parmakları ayır / yaklaştır | Ortam küçülür / büyür. Elini açınca biter |
| Şeklin üstünde 2 kısa kıstırma | Seçer (boşlukta: seçimi kaldırır) |
| Şeklin üstünde 3 kısa kıstırma | Kilitler / kilidi açar |
| İki elle kıstır: eller yan yana / alt alta / çapraz | Seçili şeklin eni / boyu / üç boyutu birden büyür |
| Ortamı döndürüp şekli yandan gör, ellerini kalınlık yönünde aç | Yalnız kalınlık büyür |
| İki eli birlikte çevir | Şekil döner (45° katlarına oturur) |
| 0 tuşu | Görünümü sıfırlar |

## El komutları
| Hareket | Sonuç |
|---|---|
| ☝️ İşaret parmağıyla havada daire çiz, sonra elini aç | Daire (disk) oluşur, çapı mm olarak yazar |
| 🤏 Tek elle kıstır (başparmak + işaret) ve oynat | Şekli döndürür |
| 🤏🤏 İki elle kıstır, ellerini aç / kapa | Büyütür / küçültür, ölçü canlı değişir (1 mm adım) |
| **Ç** | Çizim aracı (açılışta seçili): yalnız çizer, kıstırma bir şey yapmaz |
| **H** | Döndür / büyüt aracı: çizim kapalı |
| Ctrl+Z · Delete · C · Y | Geri al · seçiliyi sil · kamera değiştir · yardımı gizle |
| **D** | Örnek tasarımı açar: delikli flanş, burç ve mil (`?tasarim=ornek`). Kendi tasarımını `src/core/designs.ts` içine ekleyebilirsin |

Ekran 300 mm yüksekliği gösterir; ızgara kareleri 10 mm, kalın çizgiler 100 mm'dir.

## Öğretme kipi (T)
Hiçbir adım kendiliğinden geçmez, süre sınırı yoktur.

| Tuş | İş |
|---|---|
| Boşluk / Enter / → | sonraki adım (boşsa adım atlanır) |
| R / Delete | bu adımda çizdiklerini sil, baştan yap |
| ← | önceki adım |
| Esc | o ana kadarkileri kaydet ve çık |

Öğretme sürerken kamera görüntüsü de `kayitlar/video-*` dosyasına saniye saniye yazılır
(yalnız bu bilgisayarda). El algılanmayan anlar sonradan videodan incelenir.

## Klasörler
- `src/core/` — saf hesap: süzgeç, el takibi, duruş, hareket makinesi, daire tanıma. Ekrana/kameraya bağlı değil, tamamı testli.
- `src/app/` — kamera, 3B sahne, çizim katmanı.
- `tests/` — otomatik testler.
- `public/` — el modeli ve MediaPipe dosyaları (yerel, internetsiz çalışır).

## Denetim
```
npm run check      # tip denetimi + tüm testler
npm run build      # üretim derlemesi
```
`http://localhost:5180/?sim=1` — kamerasız deneme kipi: sanal el daire çizer (Ø120 mm), 54° döndürür, ×1,5 büyütür (Ø180 mm).

## Durum
Geliştirme sürüyor. El algılama loş ışıkta zayıflar; kıstırma hareketi her elde aynı güvenilirlikte değil.

Üçüncü taraf dosyaların lisansları: [UCUNCU-TARAF.md](UCUNCU-TARAF.md)
