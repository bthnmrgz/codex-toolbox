# Codex Toolbox

Açık Codex sohbetinin toplam token sayısını, tahmini kredi tüketimini ve haftalık kotadan ne kadar pay aldığını gösterir.

Mac uygulaması sayacı **Paylaş** düğmesinin yanına yerleştirir. Sohbet değiştirdiğinde sayaç kendiliğinden güncellenir. İsteğe bağlı Codex eklentisi aynı sohbetin özetini gösterir.

[Kurulum](#kurulum) · [Veriler](#veriler) · [English](README.md)

<p>
  <img src="docs/mac-haftalik.png" width="365" alt="Sohbet toplamı, tahmini haftalık pay ve işlem türlerine göre girdi dağılımı">
  <img src="docs/mac-credits.png" width="365" alt="Önbellekli ve önbelleksiz girdi ile çıktının tahmini kredi karşılığı">
</p>

Görsellerde örnek veriler kullanıldı. Codex Toolbox, OpenAI’dan bağımsız bir projedir.

## Kullanım

- Sayaca tıkla veya Codex öndeyken **⌥⌘P** tuşlarına bas. Tam sayıları ve kotanın yenilenme zamanını görmek için imleci sayacın üzerine getir.
- **←** ve **→** tuşlarıyla sekme değiştir. **Esc** ile geri dön veya paneli kapat. Dışarı tıklamak da paneli kapatır.
- Tek bir sohbeti izlemek için sol üstteki konuşma simgesine tıkla. **Follow the active chat** seçeneği otomatik takibi yeniden başlatır. Uygulama yeniden açıldığında otomatik takip etkinleşir.
- Konum, tema ve otomatik açılış için sayaca sağ tıkla. Kullanım ekranları İngilizce, ayarlar Türkçe.

## Codex’e sor

Panelin altındaki **Explain usage ↗** düğmesi açık sohbete tek bir soru gönderir. Codex’ten en çok tokenı neyin tükettiğini iki kısa cümleyle açıklamasını ve bir tasarruf önerisi vermesini ister. Bu işlem normal bir sohbet mesajı gibi token kullanır.

Soruda toplam token sayıları ve varsa en yüksek girdi payına sahip işlem türü yer alır. Dosya adları, komutlar, çıktılar veya sohbet metinleri eklenmez.

Mac’te mesaj göndermek için **Sistem Ayarları → Gizlilik ve Güvenlik → Erişilebilirlik** altında **Codex Toolbox** izni gerekir. Tek Codex penceresi açık olmalı, yazı alanı boş olmalı ve önceki yanıt bitmiş olmalı. Sayacı farklı bir sohbete sabitlediysen önce o sohbeti Codex’te aç. Gönderim doğrulanamazsa taslağı kontrol et. Uygulama kendiliğinden yeniden göndermez.

Eklentide düğme yalnızca sohbet mesajı göndermeyi destekleyen sürümlerde görünür. Tarayıcı önizlemesinde yalnızca kullanım bilgileri gösterilir.

## Sayılar ne anlama geliyor?

**Chat total** sohbetin başından beri biriken girdi ve model çıktısının toplamıdır. Codex eski mesajları özetlediğinde son isteğin boyutu küçülebilir. Sohbet toplamı korunur. Önbellekten gelen tokenlar girdiye zaten dahildir.

**Weekly share** bu sohbetin haftalık kotandan aldığı tahmini paydır. Uygulama aynı hesapta ve aynı kota döneminde kaydedilen kullanımı model ve token türüne göre karşılaştırır. Örneğin toplam kullanım 6 puan artmışsa ve bu sohbet hesaplanan tüketimin yarısını oluşturuyorsa yaklaşık **%3** görürsün. Başka cihazlardaki eksik kayıtlar tahmini etkileyebilir. Yeterli veri yoksa yüzde gösterilmez.

| Sekme | Ne gösteriyor? |
| --- | --- |
| [Input](docs/mac-girdi.png) | Girdi toplamı ve önbellek dağılımı. İşlemi veya [sohbet turunu](docs/mac-turlar.png) açınca geçmiş dahil o adımda modele iletilen girdiyi görürsün. |
| [Credits](docs/mac-credits.png) | Önbelleksiz girdi, önbellekli girdi ve çıktının tahmini kredi karşılığı. Uygulamada kayıtlı standart hız tarifesi kullanılır. Plan, hız ve fiyat değişiklikleri gerçek tutarı etkileyebilir. |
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
open "macos/build/Codex Toolbox.app"
```

Uygulamayı sabit bir konumda tut. Erişilebilirlik izni varsa uygulama Paylaş düğmesinin yerini okur. İzin yoksa pencere boyutlarından tahmin eder. Sayacı sürükleyerek konumunu değiştirebilirsin.

Sayaca sağ tıklayıp **Codex ile aç** seçeneğini etkinleştirirsen uygulama Codex ile açılır, beklenmedik bir kapanmada yeniden başlar ve Codex kapandığında kapanır. Kendin çıkış yaparsan bir sonraki Codex oturumuna kadar kapalı kalır. Uygulamayı kaldırmadan önce otomatik açılışı devre dışı bırak.

### İsteğe bağlı Codex eklentisi

Node.js 22.13 veya üzeri ve yerel eklentileri destekleyen bir Codex kurulumu gerekir. Derlenmiş eklenti depoya dahildir.

```sh
codex plugin marketplace add "$PWD"
codex plugin add codex-toolbox@codex-toolbox-local
```

Codex’i yeniden aç. Desteklenen sürümlerde yan panelden **Codex Toolbox** seçeneğini veya [Usage.codextoolbox](Usage.codextoolbox) dosyasını açabilirsin. Eklentide token, kredi ve kota özeti bulunur. Yüzen sayaç ve ayrıntılı işlem dökümü Mac uygulamasındadır.

## Veriler

- Uygulama `$CODEX_HOME` klasöründen Codex ayarlarını, açık sohbet bilgisini ve yerel kullanım kayıtlarını okur. Varsayılan klasör `~/.codex`. Haftalık pay hesabında aynı hesaptaki diğer sohbetlerin kullanım kayıtları da dikkate alınır. Birden fazla pencere açıksa Codex’in en son bildirdiği yerel sohbet izlenir.
- Mac panelinde sohbet başlıkları, kısa tur açıklamaları ve dosya adları görünebilir. Komut ve çıktı dökümü yalnızca ilgili sekmelerden birini açtığında hesaplanır. Uygulama komutları yeniden çalıştırmaz ve proje dosyalarını açmaz.
- Eklenti yalnızca Codex’in bildirdiği sohbete ait kullanım bilgilerini arayüze iletir. Mesaj yalnızca **Explain usage** düğmesine bastığında gönderilir. Güncelleme eski sürümlerde kaydettiğin kişisel verileri silmez.
- Ekran görüntüsü paylaşmadan önce içeriğini kontrol et. Kişisel profilleri, sohbet kayıtlarını, imza dosyalarını ve yerel uygulama paketlerini depoya ekleme.

## Testler

Bağımlılıkları kurduktan sonra `npm run build` ile eklentiyi derle. `npm test` kullanım hesaplarını, `npm run test:codex` geçici profilde eklentiyi ve `npm run test:ui` tarayıcı arayüzünü sınar. Mac’te `npm run test:mac` ve `npm run test:auto-start` ile pencere davranışını ve otomatik açılışı test edebilirsin.

[Bağımlılık lisansları](plugins/codex-toolbox/dist/THIRD-PARTY-NOTICES.txt)
