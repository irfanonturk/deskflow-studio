# DeskFlow Studio — Kullanım

DeskFlow Studio haftalık çalışma planını, odak sayacını ve görselli tekrar defterini bir araya getiren bir masaüstü uygulamasıdır. Arayüz ağırlıklı olarak Türkçedir.

## Başlatma

Kaynak koddan masaüstü sürümünü çalıştırmak için [README'deki kurulum adımlarını](README.md#run-locally) izleyin. Bu kaynak paketine eski kurulum dosyaları eklenmemiştir. Windows paketi oluşturmak için `npm run desktop:build` kullanılır; çıktılar `src-tauri/target/release/bundle/` altında oluşur.

`npm run dev` yalnızca arayüz önizlemesini açar. Tarayıcıdaki örnek veriler bellektedir; sayfa yenilendiğinde görevler kalıcı olarak korunmaz. Yerel veritabanı, telefon servisi ve masaüstü pencere işlemleri Tauri sürümünü gerektirir.

## Haftalık plan

1. Üst bardaki `+` düğmesinden veya gün sütunundaki bir saatten odak bloğu ekleyin.
2. Başlık, ders/konu, gün, başlangıç saati, süre, enerji seviyesi ve renk seçin.
3. Karttan odak oturumunu başlatabilir, görevi düzenleyebilir, tamamlayabilir veya arşivleyebilirsiniz.
4. Sol panelden bugünkü görevleri ve tekrarları takip edin. Tuval üzerinde yakınlaştırıp kaydırabilir, serbest taşıma modunda yerleşimi düzenleyebilirsiniz.

## Odak sayacı

Görev kartındaki oynat düğmesi ilgili görevle oturum başlatır. Duraklatma ve bitirme düğmeleriyle oturumu yönetin. Masaüstü sürümünde `Mini sayaç` ayrı bir küçük pencere, `Zen modu` tam ekran bir odak görünümü açar.

## Hata Defteri

Fotoğrafları görevlerle ilişkilendirin, inceleme durumlarını güncelleyin, tekrar planlarını takip edin ve tamamlanan kayıtları arşivleyin. Tarayıcı önizlemesindeki şekiller uygulamanın örnek çizimleridir; kişisel çalışma fotoğrafları paylaşım paketine dahil edilmez.

## Telefon bağlantısı

1. Bilgisayar ve telefonu güvendiğiniz aynı özel ağa bağlayın.
2. Masaüstü uygulamasındaki QR panelinden **Telefon erişimini aç** seçeneğini kullanın; ardından QR kodunu okutun.
3. Bağlantı çalışıyorsa telefon panelinden oturumu yönetin veya not/fotoğraf gönderin.

Uygulama başlangıçta yalnız kendi bilgisayarınızdan erişilen `127.0.0.1:8080` adresini dinler. Telefon erişimi varsayılan olarak kapalıdır; açtığınızda özel ağ adresinde ayrı bir dinleyici başlar. Kapatmak veya QR kodunu yenilemek eski eşleştirmeleri ve bağlantıları iptal eder. Bağlantı HTTP/WebSocket kullanır; şifrelenmiş değildir. Eşleştirme bağlantısını ve QR kodunu paylaşmayın, portu internete açmayın. Güvenlik duvarı ve ağdaki cihaz yalıtımı bağlantıyı engelleyebilir. Ayrıntılar [mimari notlarında](docs/ARCHITECTURE.md#current-limitations-and-hardening-work) açıklanmıştır.

Fotoğraf yüklemeleri JPEG, PNG veya WebP olmalı; dosya 10 MiB, görüntü 16 megapiksel sınırını aşmamalıdır. Eski SVG örnekleri veya yeni sınırlara uymayan görüntüler otomatik değiştirilmez; uygun biçimde yeniden oluşturulmaları gerekebilir.

## Rapor ve yazdırma

Haftalık raporda planlanan ve gerçekleşen süreleri inceleyin. Yazıcı düğmesiyle A4 görünümünü açın; sistemin yazdırma iletişim kutusundan yazıcıyı veya PDF kaydetmeyi seçin.

## Tercihler ve ambiyans

Ayarlar panelinden odak/mola sürelerini, hatırlatmaları ve ambiyans sesini düzenleyin. Üst bardan açık/koyu temayı değiştirebilirsiniz. Ambiyans sesleri uygulama içinde üretilir.

## Veriler ve yedekler

Windows'ta veriler normalde `%APPDATA%\com.deskflow.studio` altında bulunur. Veritabanı, görüntüler ve dışa aktarılan yedekler kişisel veri içerebilir; bunları GitHub'a eklemeyin.

Ayarlar içinden yedek dışa aktarabilirsiniz. Geri yükleme mevcut kayıtların yerine yedekteki kayıtları koyar. Önce mevcut verileri yedekleyin ve önemli bir yedeği kullanmadan önce ayrı, geçici verilerle geri yüklemeyi doğrulayın. Yedekler uygulama tarafından şifrelenmez. Yeni geri yükleme denetimi; bildirim dosyasını, veritabanını ve görüntüleri geçici bir klasörde doğrular. Geçersiz/eksik bir yedek mevcut kayıtlar değiştirilmeden reddedilir. Uygulamanın veri klasörünü doğrudan yedek olarak seçmeyin; uygulamadan dışa aktarılmış bağımsız yedeği kullanın.
