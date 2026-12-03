// Düğün salonu hazır belge şablonları (veritabanı bağımlılığı yok). Metinler genel taslaktır; işletme kendi hukuk
// danışmanıyla gözden geçirip düzenlemelidir. Değişkenler {{...}} sözleşme oluşturulurken gerçek verilerle dolar.
import { CLAUSE_LIBRARY, newBlockId, type Block, type DocType, type Layout } from "./contract-layout";

export interface Preset { key: string; title: string; docType: DocType; eventType: string | null; group: string; desc: string; build: () => Layout }

const C = (title: string, text: string): Block => ({ id: newBlockId(), type: "clause", title, text });
const L = (title: string): Block => { const c = CLAUSE_LIBRARY.find((x) => x.title === title)!; return C(c.title, c.body); };
const T = (text: string): Block => ({ id: newBlockId(), type: "text", text });
const H = (text: string): Block => ({ id: newBlockId(), type: "heading", text });
const B = (type: Block["type"], title?: string): Block => ({ id: newBlockId(), type, ...(title ? { title } : {}) });
const lay = (title: string, docType: DocType, blocks: Block[], description = "Belge No: {{sozlesme_numarasi}} · Tarih: {{sozlesme_tarihi}}"): Layout =>
  ({ title, description, showLogo: true, showBusiness: true, blocks, docType });

// Organizasyon sözleşmeleri için ortak gövde; türe özel maddeler araya eklenir.
function eventContract(title: string, special: Block[]): Layout {
  return lay(title, "sozlesme", [
    B("parties", "Taraflar"), B("event_table", "Organizasyon bilgileri"),
    L("Sözleşmenin konusu"), B("menu_table", "Menü ve hizmetler"), B("payment_table", "Ücret ve ödeme planı"),
    L("Ücret ve ödeme"), L("Kapora"), L("İptal ve iade"), L("Erteleme"), L("Davetli sayısı ve menü"), L("Saat ve kullanım"),
    ...special,
    L("Dış hizmetler"), L("Hasar ve sorumluluk"), L("Mücbir sebepler"), L("Kişisel verilerin korunması"), L("Uyuşmazlıkların çözümü"), L("Yürürlük"),
    B("signatures"),
  ], "Sözleşme No: {{sozlesme_numarasi}} · Düzenlenme tarihi: {{sozlesme_tarihi}}");
}

export const PRESETS: Preset[] = [
  // ---------- Sözleşmeler ----------
  { key: "dugun", title: "Düğün Sözleşmesi", docType: "sozlesme", eventType: "dugun", group: "Organizasyon sözleşmeleri", desc: "Taraflar, organizasyon, menü, ödeme planı ve standart maddeler.",
    build: () => eventContract("Düğün Sözleşmesi", [
      C("Gelin odası ve hazırlık", "Gelin odası organizasyon günü başlangıç saatinden 2 saat önce Hizmet alanın kullanımına açılır. Odada bırakılan kişisel eşyaların korunmasından Hizmet alan sorumludur."),
      C("Pasta, içecek ve ikramlar", "Pasta ve kokteyl ikramları sözleşmedeki pakette belirtilen kapsamdadır. Paket dışındaki ikramlar ek ücrete tabidir ve organizasyondan en az 15 gün önce yazılı olarak bildirilir."),
    ]) },
  { key: "nisan", title: "Nişan Sözleşmesi", docType: "sozlesme", eventType: "nisan", group: "Organizasyon sözleşmeleri", desc: "Nişan organizasyonu için sözleşme.",
    build: () => eventContract("Nişan Sözleşmesi", [
      C("Nişan masası ve süsleme", "Nişan masası, tepsi ve standart süsleme pakete dahildir. Özel süsleme talepleri organizasyondan en az 10 gün önce bildirilir ve ayrıca ücretlendirilir."),
    ]) },
  { key: "kina", title: "Kına Gecesi Sözleşmesi", docType: "sozlesme", eventType: "kina", group: "Organizasyon sözleşmeleri", desc: "Kına gecesi; kına malzemeleri, mum ve ateş kullanımı.",
    build: () => eventContract("Kına Gecesi Sözleşmesi", [
      C("Kına malzemeleri ve kostümler", "Kına tepsisi, kına ve standart kostümler pakette belirtildiği ölçüde Hizmet veren tarafından sağlanır. Kostümlerde oluşan hasar veya kayıp Hizmet alan tarafından karşılanır."),
      C("Mum, meşale ve ateş kullanımı", "Kapalı alanda mum ve meşale yalnızca Hizmet verenin gösterdiği alanlarda ve personel gözetiminde kullanılabilir. Havai fişek, maytap ve benzeri piroteknik ürünler Hizmet verenin yazılı izni olmadan kullanılamaz."),
    ]) },
  { key: "soz", title: "Söz Sözleşmesi", docType: "sozlesme", eventType: "soz", group: "Organizasyon sözleşmeleri", desc: "Söz organizasyonu için kısa kapsamlı sözleşme.",
    build: () => eventContract("Söz Sözleşmesi", []) },
  { key: "sunnet", title: "Sünnet Organizasyonu Sözleşmesi", docType: "sozlesme", eventType: "sunnet", group: "Organizasyon sözleşmeleri", desc: "Çocuk güvenliği, animasyon ve oyun alanı maddeleriyle.",
    build: () => eventContract("Sünnet Organizasyonu Sözleşmesi", [
      C("Çocukların gözetimi", "Organizasyon süresince davetli çocukların gözetimi velilerine aittir. Hizmet veren tarafından sağlanan animasyon ve oyun alanı hizmetleri velinin gözetim yükümlülüğünü ortadan kaldırmaz."),
      C("Animasyon ve oyun ekipmanı", "Pakette yer alan animasyon, şişme oyun alanı ve benzeri ekipmanlar Hizmet verenin belirlediği güvenlik kurallarına uygun olarak kullanılır. Kurallara aykırı kullanımdan doğan zararlardan Hizmet veren sorumlu tutulamaz."),
    ]) },
  { key: "kurumsal", title: "Kurumsal Etkinlik Sözleşmesi", docType: "sozlesme", eventType: "kurumsal", group: "Organizasyon sözleşmeleri", desc: "Şirket etkinlikleri: fatura, KDV ve teknik ekipman.",
    build: () => lay("Kurumsal Etkinlik Sözleşmesi", "sozlesme", [
      B("parties", "Taraflar"), B("event_table", "Etkinlik bilgileri"),
      C("Sözleşmenin konusu", "İşbu sözleşme, {{musteri_adi}} (Müşteri) adına {{organizasyon_tarihi}} tarihinde {{isletme_adi}} – {{salon_adi}} mekânında düzenlenecek kurumsal etkinliğe ilişkin hizmetlerin kapsamını ve bedelini düzenler."),
      B("menu_table", "İkram ve hizmetler"), B("payment_table", "Ücret ve ödeme planı"),
      C("Fatura ve vergiler", "Hizmet bedeline aksi belirtilmedikçe KDV dahil değildir. Fatura, Müşterinin bildirdiği unvan, vergi dairesi ve vergi numarasıyla düzenlenir. Fatura bilgilerinin doğruluğundan Müşteri sorumludur."),
      C("Ödeme", "Toplam bedel {{toplam_tutar}} olup sözleşme imzasında {{kapora}} ön ödeme alınır. Kalan tutar fatura tarihinden itibaren en geç 7 gün içinde, {{son_odeme_tarihi}} tarihini geçmemek üzere ödenir."),
      C("Teknik ekipman", "Ses, ışık, projeksiyon ve sahne ekipmanı pakette belirtilen kapsamdadır. Müşterinin kendi ekipmanını kullanması Hizmet verenin teknik ekibinin onayına tabidir."),
      C("Katılımcı sayısı", "Garanti edilen katılımcı sayısı {{davetli_sayisi}} kişidir. Kesin sayı etkinlikten en az 7 gün önce bildirilir; bildirilen sayının altında kalınması hâlinde garanti sayısı üzerinden ücretlendirme yapılır."),
      L("İptal ve iade"), L("Hasar ve sorumluluk"), L("Mücbir sebepler"),
      C("Gizlilik", "Taraflar, sözleşme kapsamında öğrendikleri ticari bilgileri gizli tutmayı ve üçüncü kişilerle paylaşmamayı kabul eder."),
      L("Kişisel verilerin korunması"), L("Uyuşmazlıkların çözümü"), L("Yürürlük"), B("signatures"),
    ]) },
  { key: "diger", title: "Özel Organizasyon Sözleşmesi", docType: "sozlesme", eventType: "diger", group: "Organizasyon sözleşmeleri", desc: "Doğum günü, mezuniyet ve diğer özel günler.",
    build: () => eventContract("Özel Organizasyon Sözleşmesi", []) },

  // ---------- Teklif ----------
  { key: "teklif", title: "Fiyat Teklifi", docType: "teklif", eventType: null, group: "Teklif", desc: "Müşteriye gönderilen, süreli ve bağlayıcı olmayan fiyat teklifi; kabulde imzalanır.",
    build: () => lay("Fiyat Teklifi", "teklif", [
      T("Sayın {{musteri_adi}},\n\n{{organizasyon_tarihi}} tarihli {{organizasyon_turu}} organizasyonunuz için {{isletme_adi}} olarak hazırladığımız fiyat teklifimizi bilgilerinize sunarız."),
      B("event_table", "Organizasyon bilgileri"), B("menu_table", "Menü ve hizmet kapsamı"), B("offer_table", "Fiyat ve ödeme seçenekleri"),
      C("Teklifin geçerliliği", "Bu teklif {{teklif_gecerlilik_tarihi}} tarihine kadar geçerlidir. Teklif, organizasyon tarihini sizin adınıza tutmaz; tarih ön ödeme alınana kadar diğer müşterilere de açıktır. Aynı tarih için başka bir talep gelmesi hâlinde size haber verilir."),
      C("Fiyatlar", "Fiyatlar {{davetli_sayisi}} kişi üzerinden hesaplanmıştır. Kişi sayısı, menü veya hizmet kapsamındaki değişiklikler fiyata yansıtılır. Peşin ödemede indirimli fiyat ({{pesin_fiyat}}), kaporalı ödemede {{kaporali_fiyat}} geçerlidir."),
      C("Kabul ve rezervasyon", "Teklifin kabulü, aşağıdaki imza ile birlikte {{on_odeme_tutari}} ön ödemenin yapılmasıyla gerçekleşir. Kabulün ardından taraflar arasında ayrıntılı organizasyon sözleşmesi imzalanır."),
      C("Bağlayıcılık", "Bu belge bir fiyat teklifidir; ön ödeme alınıp organizasyon sözleşmesi imzalanana kadar tarafları sözleşme hükümleriyle bağlamaz."),
      T("Sorularınız için bize {{isletme_telefonu}} numarasından ulaşabilirsiniz.\n\nSaygılarımızla,\n{{isletme_adi}}"),
      H("Teklif kabulü"), T("Yukarıdaki teklifi okudum ve kabul ediyorum."), B("signatures"),
    ], "Teklif No: {{sozlesme_numarasi}} · Tarih: {{sozlesme_tarihi}} · Geçerlilik: {{teklif_gecerlilik_tarihi}}") },

  // ---------- Protokol / ek ----------
  { key: "opsiyon", title: "Ön Rezervasyon (Opsiyon) Sözleşmesi", docType: "protokol", eventType: null, group: "Protokol ve ekler", desc: "Kapora karşılığı tarihin belirli bir süre tutulması.",
    build: () => lay("Ön Rezervasyon (Opsiyon) Sözleşmesi", "protokol", [
      B("parties", "Taraflar"), B("event_table", "Tutulan tarih"),
      C("Konu", "Hizmet veren, {{organizasyon_tarihi}} tarihli {{organizasyon_saati}} seansını {{salon_adi}} için Hizmet alan adına ön rezervasyon (opsiyon) olarak tutar."),
      C("Opsiyon bedeli", "Opsiyon karşılığında {{kapora}} ön ödeme alınmıştır. Bu tutar, organizasyon sözleşmesi imzalandığında toplam bedelden düşülür."),
      C("Opsiyon süresi", "Opsiyon, bu belgenin tarihinden itibaren 15 gün geçerlidir. Bu süre içinde organizasyon sözleşmesi imzalanmazsa Hizmet veren tarihi başka müşterilere açabilir; bu durumda opsiyon bedeli iade edilmez."),
      C("Fiyat", "Opsiyon süresi içinde sözleşme imzalanması hâlinde fiyat {{toplam_tutar}} olarak sabit tutulur."),
      L("Kişisel verilerin korunması"), B("signatures"),
    ]) },
  { key: "ek_protokol", title: "Ek Protokol (Sözleşme Değişikliği)", docType: "protokol", eventType: null, group: "Protokol ve ekler", desc: "Kişi sayısı, menü veya hizmet değişikliği; asıl sözleşmenin eki.",
    build: () => lay("Ek Protokol", "protokol", [
      T("İşbu ek protokol, taraflar arasında imzalanan {{sozlesme_numarasi}} numaralı organizasyon sözleşmesinin ayrılmaz parçasıdır."),
      B("parties", "Taraflar"), B("event_table", "Güncel organizasyon bilgileri"), B("menu_table", "Güncel menü ve hizmetler"), B("payment_table", "Güncel ücret ve ödeme planı"),
      C("Yapılan değişiklikler", "Taraflar aşağıdaki değişiklikler üzerinde anlaşmıştır:\n........................................................................................................\n........................................................................................................"),
      C("Bedel", "Değişiklikler sonrası güncel toplam bedel {{toplam_tutar}}, ödenen tutar {{odenmis_tutar}} ve kalan bakiye {{kalan_bakiye}} olarak belirlenmiştir."),
      C("Diğer hükümler", "Bu protokolde değiştirilmeyen tüm hükümler asıl sözleşmede yazıldığı şekliyle geçerliliğini korur."),
      B("signatures"),
    ]) },
  { key: "tarih_degisikligi", title: "Tarih Değişikliği Protokolü", docType: "protokol", eventType: null, group: "Protokol ve ekler", desc: "Organizasyonun yeni tarihe ertelenmesi ve fiyat farkı.",
    build: () => lay("Tarih Değişikliği Protokolü", "protokol", [
      T("İşbu protokol, taraflar arasındaki organizasyon sözleşmesinin tarih değişikliğine ilişkin ekidir."),
      B("parties", "Taraflar"),
      C("Eski tarih", "Organizasyonun önceki tarihi: ......................................"),
      C("Yeni tarih", "Organizasyon, Hizmet alanın talebi üzerine {{organizasyon_tarihi}} tarihine, {{organizasyon_saati}} seansına ve {{salon_adi}} mekânına alınmıştır."),
      C("Ödemeler ve fiyat farkı", "Bugüne kadar yapılan {{odenmis_tutar}} tutarındaki ödemeler yeni tarihe aktarılmıştır. Yeni tarihteki toplam bedel {{toplam_tutar}}, kalan bakiye {{kalan_bakiye}}’dir."),
      C("Tekrar erteleme", "Yeni tarih için ikinci bir erteleme hakkı tanınmaz; yeni tarihte yapılacak iptaller sözleşmedeki iptal hükümlerine tabidir."),
      B("signatures"),
    ]) },
  { key: "iptal", title: "İptal ve İade Protokolü", docType: "protokol", eventType: null, group: "Protokol ve ekler", desc: "Sözleşmenin karşılıklı sona erdirilmesi ve iade tutarı.",
    build: () => lay("İptal ve İade Protokolü", "protokol", [
      B("parties", "Taraflar"), B("event_table", "İptal edilen organizasyon"),
      C("İptal", "Taraflar, {{sozlesme_numarasi}} numaralı sözleşmeye konu {{organizasyon_tarihi}} tarihli organizasyonun iptali konusunda anlaşmıştır."),
      C("Ödenen tutar ve iade", "Hizmet alan tarafından bugüne kadar {{odenmis_tutar}} ödenmiştir. Sözleşmedeki iptal hükümleri uyarınca iade edilecek tutar ...................... TL olup ...................... tarihine kadar Hizmet alanın bildireceği hesaba ödenir."),
      C("İbra", "İade tutarının ödenmesiyle taraflar, sözleşmeden doğan karşılıklı tüm hak ve alacakları bakımından birbirlerini ibra eder."),
      B("signatures"),
    ]) },
  { key: "odeme_taahhut", title: "Ödeme Planı Taahhütnamesi", docType: "protokol", eventType: null, group: "Protokol ve ekler", desc: "Kalan bakiyenin taksitlerle ödenmesi taahhüdü.",
    build: () => lay("Ödeme Planı Taahhütnamesi", "protokol", [
      B("parties", "Taraflar"),
      T("Aşağıda imzası bulunan {{musteri_adi}}, {{organizasyon_tarihi}} tarihli organizasyona ilişkin kalan {{kalan_bakiye}} tutarındaki borcunu aşağıdaki ödeme planına göre ödemeyi taahhüt eder."),
      B("payment_table", "Ödeme planı"),
      C("Gecikme", "Taksitlerden birinin vadesinde ödenmemesi hâlinde Hizmet veren kalan tüm taksitleri muaccel kılma ve organizasyon öncesinde tamamının ödenmesini isteme hakkına sahiptir."),
      C("Son ödeme", "Tüm ödemeler en geç {{son_odeme_tarihi}} tarihine kadar tamamlanır."),
      B("signatures"),
    ]) },

  // ---------- Beyan / onay ----------
  { key: "kurallar", title: "Salon Kullanım Kuralları ve Sorumluluk Beyanı", docType: "beyan", eventType: null, group: "Beyan ve onay metinleri", desc: "Davetli davranışı, piroteknik, dekor, kayıp eşya ve teslim kuralları.",
    build: () => lay("Salon Kullanım Kuralları ve Sorumluluk Beyanı", "beyan", [
      T("{{organizasyon_tarihi}} tarihinde {{salon_adi}} mekânında yapılacak organizasyon için aşağıdaki kuralları okuduğumu ve davetlilerimin de bu kurallara uymasını sağlayacağımı beyan ederim."),
      C("Giriş ve çıkış saatleri", "Salon {{organizasyon_saati}} saatleri arasında kullanılır. Dekor kurulumu ve söküm için verilen süreler dışında salonda çalışma yapılamaz."),
      C("Piroteknik ve ateş", "Havai fişek, meşale, maytap, konfeti topu ve benzeri ürünler yalnızca Hizmet verenin yazılı onayıyla ve gösterdiği alanlarda kullanılabilir."),
      C("Dekor ve duvarlar", "Duvarlara, tavana ve demirbaşlara çivi, bant veya yapıştırıcı uygulanamaz. Dekor malzemeleri Hizmet verenin onayladığı şekilde yerleştirilir."),
      C("Alkol ve yaş sınırı", "İşletmenin izin verdiği durumlarda alkollü içecek servisi yalnızca 18 yaşını doldurmuş kişilere yapılır. Dışarıdan alkollü içecek getirilemez."),
      C("Kayıp ve unutulan eşyalar", "Organizasyondan sonra salonda unutulan eşyalar 15 gün saklanır; bu sürenin sonunda talep edilmeyen eşyalardan Hizmet veren sorumlu değildir."),
      C("Hasar", "Davetlilerin salona, demirbaşlara ve ekipmana verdiği zararlar tespit edildiği tarihteki bedel üzerinden Hizmet alan tarafından ödenir."),
      B("signatures"),
    ]) },
  { key: "kvkk", title: "KVKK Aydınlatma Metni ve Açık Rıza", docType: "beyan", eventType: null, group: "Beyan ve onay metinleri", desc: "Kişisel veri işleme aydınlatması; fotoğraf/video ve iletişim izni.",
    build: () => lay("Kişisel Verilerin İşlenmesine İlişkin Aydınlatma Metni ve Açık Rıza Beyanı", "beyan", [
      H("Aydınlatma metni"),
      T("Veri sorumlusu {{isletme_adi}} ({{isletme_adresi}}) olarak, 6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında sizi bilgilendirmek isteriz."),
      C("İşlenen veriler", "Kimlik (ad soyad, T.C. kimlik numarası), iletişim (telefon, e-posta, adres), organizasyon bilgileri, ödeme bilgileri ve organizasyon sırasında çekilen fotoğraf ve görüntüler."),
      C("İşleme amaçları", "Sözleşmenin kurulması ve ifası, ödeme ve faturalandırma, organizasyonun planlanması, yasal yükümlülüklerin yerine getirilmesi ve sizinle iletişim."),
      C("Hukuki sebepler", "Verileriniz Kanun’un 5. maddesindeki sözleşmenin kurulması ve ifası, hukuki yükümlülük ve meşru menfaat sebeplerine dayanılarak; açık rızanızı gerektiren durumlarda ise aşağıdaki onayınıza dayanılarak işlenir."),
      C("Aktarım", "Verileriniz yalnızca yasal yükümlülükler kapsamında yetkili kamu kurumlarına ve hizmetin gerektirdiği ölçüde iş ortaklarımıza (ör. muhasebe, ödeme hizmeti) aktarılır."),
      C("Haklarınız", "Kanun’un 11. maddesi uyarınca verilerinizin işlenip işlenmediğini öğrenme, düzeltilmesini veya silinmesini isteme ve itiraz etme haklarına sahipsiniz. Başvurularınızı {{isletme_telefonu}} numarası veya işletme adresi üzerinden iletebilirsiniz."),
      H("Açık rıza beyanı"),
      T("☐ Organizasyonumda çekilen fotoğraf ve videoların işletmenin tanıtım amaçlı sosyal medya hesaplarında ve web sitesinde kullanılmasına onay veriyorum.\n☐ Kampanya ve duyurular hakkında telefon, SMS ve e-posta ile bilgilendirilmeyi kabul ediyorum.\n\n(Onay vermek istediğiniz seçeneği işaretleyiniz. Onay vermemeniz hizmet almanızı engellemez.)"),
      B("signatures"),
    ]) },
];

export const presetGroups = () => [...new Set(PRESETS.map((p) => p.group))];
export const findPreset = (key: unknown) => PRESETS.find((p) => p.key === key) ?? null;
// Eski adla uyumluluk: Düğün şablonu.
export const defaultPresetLayout = () => PRESETS[0].build();
