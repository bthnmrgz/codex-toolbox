# Codex Usage

Açık Codex sohbetinin toplam token sayısını, tahmini kredi tüketimini ve haftalık kotadan ne kadar pay aldığını gösterir.

Mac uygulaması sayacı **Paylaş** düğmesinin yanına yerleştirir. Sohbet değiştirdiğinde sayaç kendiliğinden güncellenir. Panel **Credits** sekmesiyle açılır. Yanındaki **Compare** sekmesinde planları karşılaştırabilirsin. İsteğe bağlı Codex eklentisi aynı sohbetin özetini gösterir.

[Kurulum](#kurulum) · [Planları karşılaştır](#planları-karşılaştır) · [Veriler](#veriler) · [English](README.md)

<p>
  <img src="docs/mac-credits.png" width="365" alt="Yeni içerik, yeniden kullanılan içerik ve model yanıtları için tahmini kredi tüketimi">
  <img src="docs/mac-compare.png" width="365" alt="Aynı örnek sohbetin Plus, Pro 100, Pro 200 ve Pro 500 haftalık kotalarındaki payları">
</p>

Görsellerde örnek veriler kullanıldı. Codex Usage, OpenAI’dan bağımsız bir projedir.

## Kullanım

- Sayaca tıkla veya Codex öndeyken **⌥⌘P** tuşlarına bas. Tam sayıları ve kotanın yenilenme zamanını görmek için imleci sayacın üzerine getir.
- **Credits** sekmesinde token sayılarını ve tarifeyi görmek için model adının yanındaki **Standard rates** yazısına tıkla. Girdi, dosya, komut ve çıktı ayrıntıları için **Advanced** düğmesini kullan.
- Tek bir sohbeti izlemek için sohbet başlığına tıkla. **Follow the active chat** seçeneği otomatik takibi yeniden başlatır. Uygulama yeniden açıldığında otomatik takip etkinleşir.
- **←** ve **→** tuşlarıyla görünen sekmeler arasında geçiş yap. **Esc** ile Advanced ekranından veya sohbet listesinden geri dön. Ana panelde **Esc** tuşuna basmak veya dışarı tıklamak paneli kapatır.
- Konum, tema ve otomatik açılış için sayaca sağ tıkla. Kullanım ekranları İngilizce, ayarlar Türkçe.

## Planları karşılaştır

Mac’te **Credits** sekmesinin yanındaki, eklentide haftalık payın altındaki **Compare** seçeneğini aç. Aynı sohbetin bu hafta Plus, Pro 100, Pro 200 ve Pro 500 kotalarının yüzde kaçını kullanacağını görürsün. Mevcut planın işaretlidir. Mac’te tahmini kredi tutarı üstte görünmeye devam eder. **%125** görüyorsan bu iş haftalık kotayı dörtte bir oranında aşardı. Compare sohbete mesaj göndermez.

Hesap bu sohbetin mevcut kota dönemindeki tahmini payından başlar. Örneğin sohbet planında %6 kullanmışsa, aynı modelde iki kat kapasite sunan bir planda yaklaşık %3 kullanırdı.

[OpenAI’ın plan tablosunda](https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers) kesin haftalık oranlar bulunmuyor. Karşılaştırma için [ModelDial’ın Aralık 2026 verilerini](https://modeldial.com/en/subscriptions/codex?currency=USD&period=month&provider=OpenAI&view=catalog) uygulamaya ekledik. Bunlar bağımsız ölçüm ve tahminlerdir. Hesap, önceki mesajlarda farklı modeller kullanılmış olsa bile sohbetin kayıtlı modelini esas alır. Hız ve kota değişiklikleri sonucu etkileyebilir. Yeterli kayıt yoksa veya model ya da plan desteklenmiyorsa karşılaştırma gösterilmez.

## Codex’e sor

Panelin altındaki **Explain usage ↗** düğmesi açık sohbete tek bir soru gönderir. Codex’ten en çok tokenı neyin tükettiğini iki kısa cümleyle açıklamasını ve bir tasarruf önerisi vermesini ister. Bu işlem normal bir sohbet mesajı gibi token kullanır.

Soruda toplam token sayıları ve varsa en yüksek girdi payına sahip işlem türü yer alır. Dosya adları, komutlar, çıktılar veya sohbet metinleri eklenmez.

Mac’te mesaj göndermek için **Sistem Ayarları → Gizlilik ve Güvenlik → Erişilebilirlik** altında **Codex Usage** izni gerekir. Tek Codex penceresi açık olmalı, yazı alanı boş olmalı ve önceki yanıt bitmiş olmalı. Sayacı farklı bir sohbete sabitlediysen önce o sohbeti Codex’te aç. Gönderim doğrulanamazsa taslağı kontrol et. Uygulama kendiliğinden yeniden göndermez.

Eklentide düğme yalnızca sohbet mesajı göndermeyi destekleyen sürümlerde görünür. Tarayıcı önizlemesinde yalnızca kullanım bilgileri gösterilir.

## Sayılar ne anlama geliyor?

**Estimated credits** sohbetin tahmini [Codex kredi](https://learn.chatgpt.com/docs/pricing#token-rates) tüketimidir. Kredi, Codex’in kullanım birimidir. Satın alma fiyatı plana göre değişebilir. Üç satır yeni içeriğin, önbellekten gelen içeriğin ve model yanıtlarının kredi paylarını gösterir.

**API equivalent** aynı tokenların [standart API fiyatlarıyla](https://developers.openai.com/api/docs/pricing) tahmini dolar karşılığıdır. Bu karşılaştırma ek ücret oluşturmaz. Örneğin GPT-6.3 Astra’da 20.000 yeni girdi, 100.000 önbellek ve 1.000 çıktı tokenı tek istekte 6 kredi ve yaklaşık 0,24 dolar eder.

Hesap her isteğin modelini ve uzunluğunu ayrı değerlendirir. 272.000 girdi tokenı aşılırsa o isteğin tamamı uzun tarifeye girer. Kayıtlarda görülen [önbellek yazımlarında](https://developers.openai.com/api/docs/guides/prompt-caching) varsayılan 30 dakika esas alınır. Araç ücretleri ve hız farkları hariçtir. Kayıt veya fiyat eksikse dolar tahmini boş kalır. 19 Aralık 2026 tarifeleri uygulamada saklanır. Hesap için API çağrısı yapılmaz.

**Chat total** sohbetin başından beri biriken girdi ve model çıktısının toplamıdır. Codex eski mesajları özetlediğinde son isteğin boyutu küçülebilir. Sohbet toplamı korunur. Önbellekten gelen tokenlar girdiye zaten dahildir.

**Weekly share** bu sohbetin haftalık kotandan aldığı tahmini paydır. Uygulama aynı hesapta ve aynı kota döneminde kaydedilen kullanımı model ve token türüne göre karşılaştırır. Örneğin toplam kullanım 6 puan artmışsa ve bu sohbet hesaplanan tüketimin yarısını oluşturuyorsa yaklaşık **%3** görürsün. Başka cihazlardaki eksik kayıtlar tahmini etkileyebilir. Yeterli veri yoksa yüzde gösterilmez.

| Advanced sekmeleri | Ne gösteriyor? |
| --- | --- |
| [Input](docs/mac-girdi.png) | Girdi toplamı ve önbellek dağılımı. İşlemi veya [sohbet turunu](docs/mac-turlar.png) açınca geçmiş dahil o adımda modele iletilen girdiyi görürsün. |
| [Files](docs/mac-files.png) | Her dosyanın kaç kere okunduğu ve kaydedilen metnin tahmini token sayısı. Birden fazla dosyanın ortak çıktısı **Shared** olarak işaretlenir. |
| [Commands](docs/mac-commands.png) | Çalıştırılan komutların tahmini token sayısı. Komut parametreleri gizlenir. |
| [Outputs](docs/mac-outputs.png) | Komut sonuçlarının tahmini token sayısı. Çalıştırma numarasıyla komutu ve sonucunu eşleştirebilirsin. |

Dosya metinleri komut sonuçlarına dahildir. Aynı sonuç sonraki isteklerde tekrar modele gidebilir. Bu yüzden sekmelerdeki sayıları toplamak sohbet toplamını vermez.

## Kurulum

Kaynak kodu indir ve terminalde `package.json` dosyasının bulunduğu klasörü aç. Mac uygulaması ve eklenti birbirinden bağımsız çalışır.

### Mac uygulaması

macOS 14 veya üzeri, Codex masaüstü uygulaması, Node.js 22.13 veya üzeri, güncel bir Xcode araç seti ve Anahtar Zinciri’nde Apple Development imzası gerekir. Derlemeden sonra Node kurulu kalmalı.

```sh
npm ci --ignore-scripts
npm run build:mac
open "macos/build/Codex Usage.app"
```

Uygulamayı sabit bir konumda tut. Erişilebilirlik izni varsa uygulama Paylaş düğmesinin yerini okur. İzin yoksa pencere boyutlarından tahmin eder. Sayacı sürükleyerek konumunu değiştirebilirsin.

Sayaca sağ tıklayıp **Codex ile aç** seçeneğini etkinleştirirsen uygulama Codex ile açılır, beklenmedik bir kapanmada yeniden başlar ve Codex kapandığında kapanır. Kendin çıkış yaparsan bir sonraki Codex oturumuna kadar kapalı kalır. Uygulamayı kaldırmadan önce otomatik açılışı devre dışı bırak.

### İsteğe bağlı Codex eklentisi

Node.js 22.13 veya üzeri ve yerel eklentileri destekleyen bir Codex kurulumu gerekir. Derlenmiş eklenti depoya dahildir.

```sh
codex plugin marketplace add "$PWD"
codex plugin add codex-usage@codex-usage-local
```

Codex’i yeniden aç. Desteklenen sürümlerde yan panelden **Codex Usage** seçeneğini veya [Usage.codexusage](Usage.codexusage) dosyasını açabilirsin. Eklenti token, kredi ve kota özetini gösterir. **Compare** ile planları karşılaştırabilirsin. Yüzen sayaç ve ayrıntılı işlem dökümü Mac uygulamasındadır.

## Veriler

- Uygulama `$CODEX_HOME` klasöründen Codex ayarlarını, açık sohbet bilgisini ve yerel kullanım kayıtlarını okur. Varsayılan klasör `~/.codex`. Haftalık pay hesabında aynı hesaptaki diğer sohbetlerin kullanım kayıtları da dikkate alınır. Birden fazla pencere açıksa Codex’in en son bildirdiği yerel sohbet izlenir.
- Mac panelinde sohbet başlıkları, kısa tur açıklamaları ve dosya adları görünebilir. Komut ve çıktı dökümü yalnızca ilgili sekmelerden birini açtığında hesaplanır. Uygulama komutları yeniden çalıştırmaz ve proje dosyalarını açmaz.
- Eklenti yalnızca Codex’in bildirdiği sohbete ait kullanım bilgilerini arayüze iletir. Mesaj yalnızca **Explain usage** düğmesine bastığında gönderilir. Güncelleme eski sürümlerde kaydettiğin kişisel verileri silmez.
- Ekran görüntüsü paylaşmadan önce içeriğini kontrol et. Kişisel profilleri, sohbet kayıtlarını, imza dosyalarını ve yerel uygulama paketlerini depoya ekleme.

## Testler

Bağımlılıkları kurduktan sonra `npm run build` ile eklentiyi derle. `npm test` kullanım hesaplarını, `npm run test:codex` geçici profilde eklentiyi ve `npm run test:ui` tarayıcı arayüzünü sınar. Mac’te `npm run test:mac` ve `npm run test:auto-start` ile pencere davranışını ve otomatik açılışı test edebilirsin.

[Bağımlılık lisansları](plugins/codex-usage/dist/THIRD-PARTY-NOTICES.txt)
