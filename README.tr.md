# Codex Usage

Açık Codex sohbetinin kaç token kullandığını, aynı işin API üzerinden kaç dolara mal olacağını ve sohbetin haftalık kotandan ne kadar pay aldığını gör.

[Kurulum](#kurulum) · [Kullanım](#kullanım) · [Sayılar](#sayılar-ne-anlama-geliyor) · [Planlar](#planları-karşılaştır) · [Advanced](#advanced) · [Veriler](#veriler) · [English](README.md)

Mac uygulaması açık sohbeti otomatik takip eder. **Paylaş** düğmesinin yanındaki sayaca tıkla. **Credits** sekmesinde kredi ve dolar tahminini, **Compare** sekmesinde aynı işin farklı planlardaki karşılığını görebilirsin.

**Mac sayacını kurmak için agent’ına şu mesajı gönder**

```text
https://github.com/bthnmrgz/codex-usage adresindeki yüzen Codex Usage sayacını bu Mac’e kur. AGENTS.md dosyasını takip et, uygulamayı aç ve çalıştığını doğrula.
```

<p>
  <img src="docs/mac-credits.png" width="365" alt="Örnek sohbette 101.163 token, tahmini 5,13 kredi ve yaklaşık 0,21 dolar API karşılığı.">
  <img src="docs/mac-compare.png" width="365" alt="Aynı sohbetin haftalık kota payı Plus’ta yaklaşık %147,65, Pro 500’de %5,68.">
</p>

Örnekteki sohbetin tahmini tüketimi **5,13 kredi**. Aynı tokenları standart API tarifesiyle kullansaydın yaklaşık **0,21 dolar** öderdin. Uygulama bu karşılaştırmayı bilgisayarında yapar. API anahtarı gerekmez ve hesaplama ek ücret oluşturmaz.

<details>
<summary>Koyu temada ikinci bir örnek göster</summary>

<p>
  <img src="docs/mac-credits-dark.png" width="365" alt="Koyu temada daha kısa bir sohbetin 0,0072 dolarlık API tahmini.">
  <img src="docs/mac-compare-dark.png" width="365" alt="Koyu temada aynı kısa sohbetin dört plandaki tahmini haftalık payı.">
</p>

</details>

Tüm ekran görüntülerinde örnek veriler kullanıldı. Codex Usage, OpenAI’dan bağımsız bir projedir.

## Kurulum

**Mac uygulaması (0.21.1)** ve **Codex eklentisi (0.7.0)** birbirinden bağımsız çalışır. Yüzen sayaç ve ayrıntılı döküm için Mac uygulamasını, Codex içinde kısa bir özet için [eklentiyi](docs/plugin-credits.png) seçebilirsin.

[Kaynak kodu indir](https://github.com/bthnmrgz/codex-usage/archive/refs/heads/main.zip) veya depoyu klonla. Aşağıdaki komutları terminalde `package.json` dosyasının bulunduğu klasörde çalıştır.

### Mac uygulaması

macOS 14 veya üzeri, Codex masaüstü uygulaması, npm ile birlikte Node.js 22.13 veya üzeri ve macOS 14 ya da daha yeni bir SDK içeren Apple Command Line Tools gerekir. Node kurulu kalmalı. Yerel kurulum için Apple geliştirici hesabı veya sertifika gerekmez.

```sh
npm run install:mac
```

[Kurulum betiği](AGENTS.md) temiz bir kopyada gerekli paketleri yükler, uygulamayı Mac’inde derler, uygulamayı ve veri okuyucusunu kontrol eder, ardından `~/Applications/Codex Usage.app` dosyasını açar. Güncellemek için Codex Usage’ı kapatıp güncel kaynak kodun temiz bir kopyasında aynı komutu çalıştır. Yeniden derleme sonrasında macOS tekrar Erişilebilirlik izni isteyebilir.

**Mevcut Apple Development imzalı sürümü güncellerken** yerel kurulum adımını atla. Uygulamayı kapat ve aynı imza kimliğini kullan. Temiz bir kopyada önce `npm ci --ignore-scripts`, sonra `npm run build:mac -- --out "/uygulamanın/bulunduğu/klasör"` çalıştır. Örnek yolu mevcut `Codex Usage.app` dosyasını içeren klasörle değiştir ve uygulamayı oradan tekrar aç.

Uygulamayı sabit bir konumda tut. Erişilebilirlik izni varsa uygulama Paylaş düğmesinin yerini okur. İzin yoksa pencere boyutlarından tahmin eder. Sayacı sürükleyerek konumunu değiştirebilirsin.

Sayaca sağ tıklayıp **Codex ile aç** seçeneğini etkinleştirirsen uygulama Codex ile açılır, beklenmedik bir kapanmada yeniden başlar ve Codex kapandığında kapanır. Kendin çıkış yaparsan bir sonraki Codex oturumuna kadar kapalı kalır. Uygulamayı kaldırmadan önce otomatik açılışı devre dışı bırak.

### İsteğe bağlı Codex eklentisi

Node.js 22.13 veya üzeri ve yerel eklentileri destekleyen bir Codex kurulumu gerekir. Derlenmiş eklenti depoya dahildir.

```sh
codex plugin marketplace add "$PWD"
codex plugin add codex-usage@codex-usage-local
```

Codex’i yeniden aç. Desteklenen sürümlerde yan panelden **Codex Usage** seçeneğini veya [Usage.codexusage](Usage.codexusage) dosyasını açabilirsin. [Eklenti panelinde](docs/plugin-credits.png) girdi ve çıktı tokenlarını, krediyi, API karşılığını ve planlara göre haftalık payı görebilirsin.

## Kullanım

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-counter-dark.png">
  <img src="docs/dugme.png" width="128" alt="Sayaç, sohbetin toplam token sayısını ve haftalık kotadaki tahmini payını gösterir.">
</picture>

- Sayaca tıkla veya Codex öndeyken **⌥⌘P** tuşlarına bas. Tam sayıları ve kotanın yenilenme zamanını görmek için imleci sayacın üzerine getir.
- **Credits** sekmesinde token sayılarını ve tarifeyi görmek için model adının yanındaki [**Standard rates**](docs/mac-rates.png) yazısına tıkla. Girdi, dosya, komut ve çıktı ayrıntıları için **Advanced** düğmesini kullan.
- Tek bir sohbeti izlemek için sohbet başlığına tıkla. **Follow the active chat** seçeneği otomatik takibi yeniden başlatır. Uygulama yeniden açıldığında otomatik takip etkinleşir.
- **←** ve **→** tuşlarıyla görünen sekmeler arasında geçiş yap. **Esc** ile Advanced ekranından veya sohbet listesinden geri dön. Ana panelde **Esc** tuşuna basmak veya dışarı tıklamak paneli kapatır.
- Konum, tema ve otomatik açılış için sayaca sağ tıkla. Kullanım ekranları İngilizce, ayarlar Türkçe.

## Sayılar ne anlama geliyor?

| Gösterge | Anlamı |
| --- | --- |
| **Chat total** | Sohbetin başından beri biriken girdi ve model çıktısının toplamı. Önbellekteki tokenlar bir kez sayılır. Codex eski mesajları özetlese de sohbet toplamı korunur. |
| **Estimated credits** | [Codex kredisi](https://learn.chatgpt.com/docs/pricing#token-rates) bir kullanım birimidir. Üç satır yeni girdinin, önbellekten gelen içeriğin ve model yanıtlarının tahmini kredi paylarını gösterir. Kredi satın alma fiyatı plana göre değişebilir. |
| **API equivalent** | Aynı tokenların [standart API fiyatlarıyla](https://developers.openai.com/api/docs/pricing) tahmini dolar karşılığıdır. Abonelik faturandan ayrı bir karşılaştırmadır. |
| **Weekly share** | Seçili sohbetin bu hafta kotandan aldığı tahmini paydır. |

<details>
<summary>API tutarı nasıl hesaplanıyor?</summary>

[Örnekteki dökümde](docs/mac-rates.png) 21.050 yeni girdi, 79.990 önbellekten gelen girdi ve 123 çıktı tokenı var. Toplam 101.163 token ediyor. Önbellekten gelen girdi daha ucuzdur. Bu yüzden aynı toplam token sayısı farklı tutarlara karşılık gelebilir.

Hesap her isteğin modelini ve uzunluğunu ayrı değerlendirir. 272.000 girdi tokenı aşılırsa o isteğin tamamı uzun tarifeye girer. Kayıtlarda görülen [önbellek yazımlarında](https://developers.openai.com/api/docs/guides/prompt-caching) varsayılan 30 dakika esas alınır. Araç ücretleri ve hız farkları hariçtir. Kayıt veya fiyat eksikse dolar tahmini boş kalır. 19 Aralık 2026 tarifeleri uygulamada saklanır. Hesap için API çağrısı yapılmaz.

</details>

### Planları karşılaştır

Mac’te **Credits** sekmesinin yanındaki, eklentide haftalık payın altındaki **Compare** seçeneğini aç. Mac’te kullandığın planın yanında onay işareti görünür. Yukarıdaki örnekte sohbet, Plus planının haftalık kotasını **%47,65** aşardı.

Uygulama aynı hesapta kaydedilen haftalık kullanım artışını izler. Her sohbetin payını hesaplarken modeli ve token türünü dikkate alır. Örneğin kullanım altı puan artmışsa ve bu sohbet hesaplanan tüketimin yarısını oluşturuyorsa yaklaşık **%3** görürsün. Başka cihazlardaki eksik kayıtlar tahmini etkileyebilir.

Karşılaştırma, sohbetin kayıtlı modelini ve [ModelDial’ın Aralık 2026 verilerini](https://modeldial.com/en/subscriptions/codex?currency=USD&period=month&provider=OpenAI&view=catalog) kullanır. Bunlar resmî olmayan tahminlerdir. Aynı sohbetin kota payı, kapasitesi iki kat olan bir planda örneğin %6’dan %3’e düşer. Yeterli kayıt yoksa veya model ya da plan desteklenmiyorsa karşılaştırma gösterilmez.

## Advanced

Ayrıntılı döküm için **Advanced** düğmesine bas. Aşağıdaki bağlantılardan her sekmenin ekran görüntüsünü açabilirsin.

| Sekme | Ne gösteriyor? |
| --- | --- |
| [Input](docs/mac-haftalik.png) | [İşlemi](docs/mac-girdi.png) veya [sohbet turunu](docs/mac-turlar.png) açınca geçmiş dahil o adımda modele gönderilen girdiyi görürsün. |
| [Files](docs/mac-files.png) | Her dosyanın kaç kere okunduğunu ve kaydedilen metnin yaklaşık kaç token tuttuğunu gösterir. [Koyu tema](docs/mac-files-dark.png) |
| [Commands](docs/mac-commands.png) | Komutların kendisinin kaç token tuttuğunu gösterir. Komut parametreleri gizlenir. |
| [Outputs](docs/mac-outputs.png) | Çalıştırma numarasıyla komut ve sonucu eşleştirebilirsin. Birden çok dosyanın ortak çıktısı burada bir kez sayılır. |

Örnekte **#5** numaralı `cat` komutunun kendisi 10 token, döndürdüğü metin yaklaşık 1.170 token tutuyor. Çıktının içinde dosya içerikleri de var. Dosya ve çıktı sayılarını birbirine eklersen aynı metni iki kez sayarsın.

## Codex’e sor

Panelin altındaki **Explain usage ↗** düğmesi açık sohbete tek bir soru gönderir. Codex’ten en çok tokenı neyin tükettiğini iki kısa cümleyle açıklamasını ve bir tasarruf önerisi vermesini ister. Bu işlem normal bir sohbet mesajı gibi token kullanır.

Soruda toplam token sayıları ve varsa en yüksek girdi payına sahip işlem türü yer alır. Dosya adları, komutlar, çıktılar veya sohbet metinleri eklenmez.

Mac’te mesaj göndermek için **Sistem Ayarları → Gizlilik ve Güvenlik → Erişilebilirlik** altında **Codex Usage** izni gerekir. Tek Codex penceresi açık olmalı, yazı alanı boş olmalı ve önceki yanıt bitmiş olmalı. Sayacı farklı bir sohbete sabitlediysen önce o sohbeti Codex’te aç. Gönderim doğrulanamazsa taslağı kontrol et. Uygulama kendiliğinden yeniden göndermez.

Eklentide düğme yalnızca sohbet mesajı göndermeyi destekleyen sürümlerde görünür. Tarayıcı önizlemesinde yalnızca kullanım bilgileri gösterilir.

## Veriler

- Uygulama `$CODEX_HOME` klasöründen Codex ayarlarını, açık sohbet bilgisini ve yerel kullanım kayıtlarını okur. Varsayılan klasör `~/.codex`. Haftalık pay hesabında aynı hesaptaki diğer sohbetlerin kullanım kayıtları da dikkate alınır. Birden fazla pencere açıksa Codex’in en son bildirdiği yerel sohbet izlenir.
- Mac panelinde sohbet başlıkları, kısa tur açıklamaları ve dosya adları görünebilir. Komut ve çıktı dökümü yalnızca ilgili sekmelerden birini açtığında hesaplanır. Uygulama komutları yeniden çalıştırmaz ve proje dosyalarını açmaz.
- Eklenti yalnızca Codex’in bildirdiği sohbete ait kullanım bilgilerini arayüze iletir. Mesaj yalnızca **Explain usage** düğmesine bastığında gönderilir. Güncelleme eski sürümlerde kaydettiğin kişisel verileri silmez.
- Ekran görüntüsü paylaşmadan önce içeriğini kontrol et. Kişisel profilleri, sohbet kayıtlarını, imza dosyalarını ve yerel uygulama paketlerini depoya ekleme.

## Testler

Bağımlılıkları kurduktan sonra `npm run build` ile eklentiyi derle. `npm test` kullanım hesaplarını, `npm run test:codex` geçici profilde eklentiyi ve `npm run test:ui` tarayıcı arayüzünü sınar. Mac’te `npm run test:mac` ve `npm run test:auto-start` ile pencere davranışını ve otomatik açılışı test edebilirsin.

[Bağımlılık lisansları](plugins/codex-usage/dist/THIRD-PARTY-NOTICES.txt)
