-- Randevu ürünü veritabanı şeması (yeniden çalıştırılabilir).
--
-- Kiracıya ait tablolar (services, staff, tenant_profiles, appointments, audit_events)
-- satır düzeyinde güvenlik (RLS) ile korunur: bir sorgu yalnızca `app.tenant_id` oturum
-- değişkeninin gösterdiği kiracının satırlarını görebilir ve yazabilir.
-- Değişken ayarlanmamışsa hiçbir satır dönmez (fail-closed).
--
-- Üretimde uygulama, tablo sahibi OLMAYAN bir rolle bağlanmalıdır; sahip ve
-- süper kullanıcılar RLS'i atlayabilir. FORCE ile tablo sahibi de kapsanır.

CREATE TABLE IF NOT EXISTS tenants (
  id text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL,
  plan text NOT NULL CHECK (plan IN ('starter', 'pro', 'enterprise')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Randevu sektörü. Anahtarlar src/lib/sectors.ts ile aynı olmalıdır.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS sector text;
-- Her uygulamada yeniden kurulur: yeni sektör eklendiğinde mevcut veritabanı da güncellenir.
DO $$ BEGIN
  ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_sector_check;
  ALTER TABLE tenants ADD CONSTRAINT tenants_sector_check
    CHECK (sector IS NULL OR sector IN ('guzellik-salonu', 'kuafor', 'danisman', 'fizyoterapist', 'fotografci', 'dugun-salonu', 'organizasyon', 'sac-makyaj', 'guzellik-salonu', 'kuafor', 'danisman', 'fizyoterapist'));
-- Not: eski dört sektör (güzellik, kuaför, danışman, fizyoterapist) ürün listesinden çıkarıldı; mevcut kayıtlar silinmeden kısıt geçerli kalır.
END $$;

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memberships (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'staff')),
  PRIMARY KEY (tenant_id, user_id)
);

-- Oturum tokeni düz metin saklanmaz; yalnızca SHA-256 özeti tutulur.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

-- Hizmetler (süre ve fiyat). Randevu alınırken müşteri buradan seçer.
CREATE TABLE IF NOT EXISTS services (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  price_tl numeric(12, 2) NOT NULL DEFAULT 0 CHECK (price_tl >= 0),
  duration_min integer NOT NULL DEFAULT 60 CHECK (duration_min > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Personel. Randevular personele atanır; atanmazsa boş olan ilk personel seçilir.
-- user_id: personel kaydının bağlı olduğu kullanıcı hesabı (kişisel kapsam için).
CREATE TABLE IF NOT EXISTS staff (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  role text NOT NULL DEFAULT '' CHECK (char_length(role) <= 80),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE staff ADD COLUMN IF NOT EXISTS user_id text REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS tenant_profiles (
  tenant_id text PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  description text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  published boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- İşletmenin çalışma saatleri (dakika cinsinden gün içi; 540 = 09:00, 1200 = 20:00).
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS opens_min integer NOT NULL DEFAULT 540;
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS closes_min integer NOT NULL DEFAULT 1200;
-- Gün bazlı çalışma saatleri: 7 elemanlı dizi (0 = Pazar). Eleman null ise o gün kapalı. Boşsa opens/closes geçerlidir.
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS day_hours jsonb;
-- İsteğe bağlı özellikler (anahtar -> açık/kapalı). Boş ise tüm varsayılanlar geçerlidir.
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS modules jsonb;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_profiles_hours_check') THEN
    ALTER TABLE tenant_profiles ADD CONSTRAINT tenant_profiles_hours_check
      CHECK (opens_min >= 0 AND closes_min <= 1440 AND closes_min > opens_min);
  END IF;
END $$;

-- Randevular. Hizmet ve personel adı/süresi kayıtta kopyalanır; hizmet veya personel
-- silinse de geçmiş randevu korunur.
CREATE TABLE IF NOT EXISTS appointments (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  service_id text REFERENCES services(id) ON DELETE SET NULL,
  service_name text NOT NULL,
  staff_id text REFERENCES staff(id) ON DELETE SET NULL,
  customer_name text NOT NULL CHECK (char_length(customer_name) BETWEEN 2 AND 120),
  customer_phone text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'onaylandi' CHECK (status IN ('onaylandi', 'iptal')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS appointments_tenant_time ON appointments (tenant_id, starts_at);
-- Durumlar: onaylandi (aktif), tamamlandi, gelmedi, iptal. Eski veritabanlarında kısıt yeniden kurulur.
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;
ALTER TABLE appointments ADD CONSTRAINT appointments_status_check CHECK (status IN ('onaylandi', 'tamamlandi', 'gelmedi', 'iptal'));

-- Sektör sayfaları için ortak liste (kiracıya bağlı değil; profil kaydında senkronize edilir).
CREATE TABLE IF NOT EXISTS booking_listings (
  tenant_id text PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  sector text NOT NULL,
  name text NOT NULL,
  city text NOT NULL,
  description text NOT NULL DEFAULT '',
  published boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_listings_sector ON booking_listings (sector, published);

-- Müşteri notları (işletmenin kendi notları; kiracı bazlı, müşteri anahtarı telefon).
CREATE TABLE IF NOT EXISTS customer_notes (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_phone text NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, customer_phone)
);
ALTER TABLE customer_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_notes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON customer_notes;
CREATE POLICY tenant_isolation ON customer_notes
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Müşteri profilleri: ad, e-posta, doğum tarihi, cinsiyet ve profil fotoğrafı (küçük bir data URL).
CREATE TABLE IF NOT EXISTS customer_profiles (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_phone text NOT NULL,
  name text NOT NULL DEFAULT '' CHECK (char_length(name) <= 120),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 254),
  birth_date date,
  gender text NOT NULL DEFAULT '' CHECK (gender IN ('', 'kadin', 'erkek', 'belirtilmemis')),
  photo text CHECK (photo IS NULL OR char_length(photo) <= 200000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, customer_phone)
);
ALTER TABLE customer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON customer_profiles;
CREATE POLICY tenant_isolation ON customer_profiles
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Ürünler (kasada gelir kalemi olarak satılabilir).
CREATE TABLE IF NOT EXISTS products (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  price_tl numeric(12, 2) NOT NULL DEFAULT 0 CHECK (price_tl >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON products;
CREATE POLICY tenant_isolation ON products
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Kasa: gelir ve gider kayıtları (yalnızca sahip görür). Randevu tamamlandığında hizmet bedeli gelir olarak yazılır.
CREATE TABLE IF NOT EXISTS ledger_entries (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('gelir', 'gider')),
  category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  amount_tl numeric(12, 2) NOT NULL CHECK (amount_tl > 0),
  method text NOT NULL DEFAULT 'nakit' CHECK (method IN ('nakit', 'kart', 'havale')),
  staff_id text REFERENCES staff(id) ON DELETE SET NULL,
  appointment_id text REFERENCES appointments(id) ON DELETE SET NULL,
  customer_phone text,
  receipt_no text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS customer_phone text;
-- Bir randevunun geliri yalnızca bir kez yazılır.
DROP INDEX IF EXISTS ledger_income_per_appointment;
CREATE UNIQUE INDEX IF NOT EXISTS ledger_income_per_appointment ON ledger_entries (appointment_id) WHERE kind = 'gelir';
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON ledger_entries;
CREATE POLICY tenant_isolation ON ledger_entries
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Personel maaş ve prim planları (kişi başına bir plan).
CREATE TABLE IF NOT EXISTS payroll_plans (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  monthly_salary_tl numeric(12, 2) NOT NULL DEFAULT 0 CHECK (monthly_salary_tl >= 0),
  prim_percent numeric(5, 2) NOT NULL DEFAULT 0 CHECK (prim_percent >= 0 AND prim_percent <= 100),
  payment_day integer NOT NULL DEFAULT 1 CHECK (payment_day BETWEEN 1 AND 28),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, staff_id)
);
-- Her plan ve dönem için bir kez üretilen ödeme (tekrar üretimi engeller).
CREATE TABLE IF NOT EXISTS payroll_runs (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
  kind text NOT NULL CHECK (kind IN ('maas', 'prim')),
  amount_tl numeric(12, 2) NOT NULL DEFAULT 0,
  ledger_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, staff_id, period, kind)
);
-- Hakediş ödemeleri: personele bir dönem için elle yapılan ödemeler (kasaya gider olarak da yazılır).
CREATE TABLE IF NOT EXISTS staff_payouts (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
  amount_tl numeric(12, 2) NOT NULL CHECK (amount_tl > 0),
  method text NOT NULL DEFAULT 'havale' CHECK (method IN ('nakit', 'kart', 'havale')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  ledger_id text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_payouts_staff ON staff_payouts (staff_id, period);
ALTER TABLE staff_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_payouts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON staff_payouts;
CREATE POLICY tenant_isolation ON staff_payouts USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON staff_payouts TO organiza_app;
  END IF;
END $$;
ALTER TABLE payroll_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON payroll_plans;
CREATE POLICY tenant_isolation ON payroll_plans USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_runs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON payroll_runs;
CREATE POLICY tenant_isolation ON payroll_runs USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- İşletme profili görselleri ve yorumları (kiracıya özel).
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS logo text;
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS cover text;
-- Herkese açık sayfada hizmet listesi ve fiyatların görünürlüğü (varsayılan: açık).
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS show_services boolean NOT NULL DEFAULT true;
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS show_prices boolean NOT NULL DEFAULT true;
-- Logo ve kapak kırpma ayarı (yakınlaştırma ve odak noktası). Boşsa varsayılan.
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS logo_fit jsonb;
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS cover_fit jsonb;
-- Firmanın Instagram kullanıcı adı (yalnız ad; @ ve adres olmadan).
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS instagram text NOT NULL DEFAULT '' CHECK (instagram ~ '^[A-Za-z0-9._]{0,30}$');
CREATE TABLE IF NOT EXISTS profile_photos (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  data text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS reviews (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_name text NOT NULL DEFAULT '',
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'shown', 'hidden')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE reviews DROP CONSTRAINT IF EXISTS reviews_status_check;
ALTER TABLE reviews ADD CONSTRAINT reviews_status_check CHECK (status IN ('pending', 'shown', 'hidden'));
ALTER TABLE profile_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_photos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON profile_photos;
CREATE POLICY tenant_isolation ON profile_photos USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON reviews;
CREATE POLICY tenant_isolation ON reviews USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Hatırlatma kuyruğu. Sağlayıcı yoksa mesaj işletme tarafından wa.me bağlantısıyla gönderilir.
-- Her randevu için en fazla bir hatırlatma (appointment_id benzersiz).
CREATE TABLE IF NOT EXISTS reminder_messages (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  appointment_id text NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  to_phone text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
ALTER TABLE reminder_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminder_messages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON reminder_messages;
CREATE POLICY tenant_isolation ON reminder_messages
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Giriş denemesi sayacı (anahtar: e-posta ve IP'nin özetleri; düz metin yok)
CREATE TABLE IF NOT EXISTS login_attempts (
  key text PRIMARY KEY,
  failures integer NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz
);

-- Parola sıfırlama jetonları: yalnızca özet saklanır, tek kullanımlık, kısa ömürlü
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

-- Gönderilmiş e-postalar (sistem düzeyi; kiracıya bağlı değil)
CREATE TABLE IF NOT EXISTS email_outbox (
  id text PRIMARY KEY,
  to_address text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Kiracıya ait denetim kaydı: yalnızca eklenir, uygulama güncelleme/silme yapmaz
CREATE TABLE IF NOT EXISTS audit_events (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id),
  actor_user_id text,
  action text NOT NULL,
  target text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Kiracı izolasyonu (RLS)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['services', 'staff', 'tenant_profiles', 'appointments', 'audit_events']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))', t);
  END LOOP;
END $$;

-- Denetim kaydı yalnızca eklenebilir. Tetikleyici, tablo sahibi ve süper kullanıcı dahil
-- her güncelleme ve silmeyi reddeder (REVOKE yalnızca uygulama rolünü kapsar).
CREATE OR REPLACE FUNCTION forbid_audit_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$;
DROP TRIGGER IF EXISTS audit_events_append_only ON audit_events;
CREATE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

-- Supabase: varsayılan olarak anon ve authenticated API rolleri public tablolara
-- tam yetkiyle erişebilir. Bu uygulama kendi kimliğini kullanır; API rolleri hiçbir tabloyu görmemeli.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
  END IF;
END $$;

-- Kiracı dışı tablolar (kullanıcılar, oturumlar, üyelikler, ...): RLS açık; yalnızca
-- uygulama rolü (organiza_app) erişebilir. Rol yoksa politika oluşturulmaz (yerel kurulum).
DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    FOREACH t IN ARRAY ARRAY['tenants', 'users', 'memberships', 'sessions', 'login_attempts', 'password_resets', 'email_outbox', 'booking_listings']
    LOOP
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('DROP POLICY IF EXISTS app_only ON %I', t);
      EXECUTE format('CREATE POLICY app_only ON %I TO organiza_app USING (true) WITH CHECK (true)', t);
    END LOOP;
  END IF;
END $$;

-- Uygulama rolüne yetkiler (rol varsa). Yeni tablo eklendiğinde bu blok yeniden çalıştırılır.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT USAGE ON SCHEMA public TO organiza_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO organiza_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO organiza_app;
  END IF;
END $$;

-- Fotoğraf teslim ve seçimi (fotoğrafçı modülü). Müşteri, işletmenin verdiği tokenli linkle hesapsız seçer.
CREATE TABLE IF NOT EXISTS delivery_sessions (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  client_name text NOT NULL DEFAULT '' CHECK (char_length(client_name) <= 120),
  token text NOT NULL UNIQUE,
  photo_limit integer NOT NULL DEFAULT 10 CHECK (photo_limit BETWEEN 1 AND 200),
  expires_at timestamptz NOT NULL,
  closed boolean NOT NULL DEFAULT false,
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS delivery_photos (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_id text NOT NULL REFERENCES delivery_sessions(id) ON DELETE CASCADE,
  data text NOT NULL CHECK (char_length(data) <= 600000),
  selected boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delivery_photos_session ON delivery_photos (session_id, created_at);
-- Müşterinin kare bazında favorisi ve notu (rötuş isteği vb.); seçim sınırına sayılmaz.
ALTER TABLE delivery_photos ADD COLUMN IF NOT EXISTS favorite boolean NOT NULL DEFAULT false;
ALTER TABLE delivery_photos ADD COLUMN IF NOT EXISTS client_note text NOT NULL DEFAULT '' CHECK (char_length(client_note) <= 300);
ALTER TABLE delivery_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON delivery_sessions;
CREATE POLICY tenant_isolation ON delivery_sessions USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE delivery_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_photos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON delivery_photos;
CREATE POLICY tenant_isolation ON delivery_photos USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON delivery_sessions, delivery_photos TO organiza_app;
  END IF;
END $$;

-- Düğün salonu: gün ve seans bazlı rezervasyon (gündüz / gece). Bir gün ve seans için tek aktif kayıt.
CREATE TABLE IF NOT EXISTS venue_sessions (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_date date NOT NULL,
  slot text NOT NULL CHECK (slot IN ('gunduz', 'gece')),
  couple_name text NOT NULL CHECK (char_length(couple_name) BETWEEN 2 AND 120),
  phone text NOT NULL DEFAULT '',
  guest_count integer CHECK (guest_count IS NULL OR guest_count BETWEEN 1 AND 5000),
  price_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (price_tl >= 0),
  deposit_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_tl >= 0),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  status text NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'iptal')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS venue_sessions_active_slot ON venue_sessions (tenant_id, session_date, slot) WHERE status = 'aktif';
CREATE TABLE IF NOT EXISTS venue_inquiries (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  phone text NOT NULL CHECK (char_length(phone) BETWEEN 7 AND 30),
  event_date date,
  guest_count integer CHECK (guest_count IS NULL OR guest_count BETWEEN 1 AND 5000),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 1000),
  status text NOT NULL DEFAULT 'yeni' CHECK (status IN ('yeni', 'teklif_verildi', 'kapandi')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE venue_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON venue_sessions;
CREATE POLICY tenant_isolation ON venue_sessions USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE venue_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_inquiries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON venue_inquiries;
CREATE POLICY tenant_isolation ON venue_inquiries USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON venue_sessions, venue_inquiries TO organiza_app;
  END IF;
END $$;

-- Düğün salonu kaporası: her seans için defterde en fazla bir kapora geliri.
ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS venue_session_id text REFERENCES venue_sessions(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ledger_deposit_per_session ON ledger_entries (venue_session_id) WHERE venue_session_id IS NOT NULL;
-- Olanaklar (işletme profili): kısa etiket listesi.
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS amenities jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Düğün salonu: birden fazla salon, tedarikçiler ve paylaşım linkleri.
CREATE TABLE IF NOT EXISTS venue_halls (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  capacity integer CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 5000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS hall_id text REFERENCES venue_halls(id) ON DELETE SET NULL;
DROP INDEX IF EXISTS venue_sessions_active_slot;
CREATE UNIQUE INDEX IF NOT EXISTS venue_sessions_active_slot ON venue_sessions (tenant_id, COALESCE(hall_id, ''), session_date, slot) WHERE status = 'aktif';
CREATE TABLE IF NOT EXISTS venue_suppliers (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  category text NOT NULL DEFAULT 'diger' CHECK (category IN ('muzik', 'fotograf', 'cicek', 'yemek', 'susleme', 'diger')),
  phone text NOT NULL DEFAULT '',
  cost_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (cost_tl >= 0),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS venue_share_links (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 120),
  token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN RETURN; END IF;
  GRANT SELECT, INSERT, UPDATE, DELETE ON venue_halls, venue_suppliers, venue_share_links TO organiza_app;
END $$;
ALTER TABLE venue_halls ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_halls FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON venue_halls;
CREATE POLICY tenant_isolation ON venue_halls USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE venue_suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_suppliers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON venue_suppliers;
CREATE POLICY tenant_isolation ON venue_suppliers USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE venue_share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE venue_share_links FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON venue_share_links;
CREATE POLICY tenant_isolation ON venue_share_links USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

-- Düğün salonu hizmetleri: kişi sayısı ve menü seçeneği (süre yerine). Diğer sektörlerde boş kalır.
ALTER TABLE services ADD COLUMN IF NOT EXISTS guest_count integer CHECK (guest_count IS NULL OR guest_count BETWEEN 1 AND 5000);
ALTER TABLE services ADD COLUMN IF NOT EXISTS menu text;
DO $$ BEGIN
  ALTER TABLE services DROP CONSTRAINT IF EXISTS services_menu_check;
  ALTER TABLE services ADD CONSTRAINT services_menu_check CHECK (menu IS NULL OR menu IN ('yemeksiz', 'etli', 'tavuklu', 'balikli', 'vejetaryen', 'karisik'));
END $$;

-- Organizasyon firması: etkinlik projeleri, ekip ataması, görevler ve bütçe giderleri.
CREATE TABLE IF NOT EXISTS org_events (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  client_name text NOT NULL DEFAULT '' CHECK (char_length(client_name) <= 120),
  client_phone text NOT NULL DEFAULT '',
  event_date date NOT NULL,
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 200),
  guest_count integer CHECK (guest_count IS NULL OR guest_count BETWEEN 1 AND 50000),
  budget_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (budget_tl >= 0),
  status text NOT NULL DEFAULT 'taslak' CHECK (status IN ('taslak', 'onaylandi', 'tamamlandi', 'iptal')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS org_events_date ON org_events (tenant_id, event_date);
CREATE TABLE IF NOT EXISTS org_event_staff (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_id text NOT NULL REFERENCES org_events(id) ON DELETE CASCADE,
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, staff_id)
);
CREATE TABLE IF NOT EXISTS org_tasks (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_id text NOT NULL REFERENCES org_events(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  due_date date,
  done boolean NOT NULL DEFAULT false,
  assignee_id text REFERENCES staff(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS org_costs (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  event_id text NOT NULL REFERENCES org_events(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  category text NOT NULL DEFAULT 'diger' CHECK (category IN ('tedarikci', 'ekipman', 'ulasim', 'yemek', 'diger')),
  amount_tl numeric(12,2) NOT NULL CHECK (amount_tl >= 0),
  paid boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['org_events', 'org_event_staff', 'org_tasks', 'org_costs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON org_events, org_event_staff, org_tasks, org_costs TO organiza_app;
  END IF;
END $$;

-- Saç ve makyaj: gelin dosyaları (düğün tarihi, deneme, paket ve durum).
CREATE TABLE IF NOT EXISTS bridal_files (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bride_name text NOT NULL CHECK (char_length(bride_name) BETWEEN 2 AND 120),
  phone text NOT NULL DEFAULT '',
  wedding_date date,
  trial_date date,
  package text NOT NULL DEFAULT '' CHECK (char_length(package) <= 120),
  status text NOT NULL DEFAULT 'planlandi' CHECK (status IN ('planlandi', 'deneme_yapildi', 'gelin_gunu', 'tamamlandi', 'iptal')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE bridal_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridal_files FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON bridal_files;
CREATE POLICY tenant_isolation ON bridal_files USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON bridal_files TO organiza_app;
  END IF;
END $$;

-- Ana sayfa: öne çıkan firmalar (operatör tarafından işaretlenir; sahip panelinden değiştirilemez).
ALTER TABLE booking_listings ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false;

-- Platform yönetimi: yönetici ve devre dışı kullanıcılar.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled boolean NOT NULL DEFAULT false;
-- Paketler: ad, fiyat, dahil modüller. Kiracının planı (tenants.plan) paket kimliğidir.
CREATE TABLE IF NOT EXISTS packages (
  id text PRIMARY KEY CHECK (id IN ('starter', 'pro', 'enterprise')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  price_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (price_tl >= 0),
  modules jsonb NOT NULL DEFAULT '[]'::jsonb,
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0
);
-- Global modül açma/kapama (yalnız platform yöneticisi değiştirir). Kayıt yoksa açık kabul edilir.
CREATE TABLE IF NOT EXISTS module_flags (key text PRIMARY KEY, enabled boolean NOT NULL DEFAULT true);
-- Site içeriği ve ayarları (anahtar -> değer). Anahtarlar: home, header, footer, theme.
CREATE TABLE IF NOT EXISTS site_settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO packages (id, name, price_tl, modules, active, sort) VALUES
  ('starter', 'Başlangıç', 0, '["stats","ledger","products","payroll","notes","reminders","preview","venue_calendar","venue_inquiries","venue_suppliers","venue_share","org_events","org_tasks","org_budget","photo_delivery","bridal_files"]', true, 1),
  ('pro', 'Profesyonel', 0, '["stats","ledger","products","payroll","notes","reminders","preview","venue_calendar","venue_inquiries","venue_suppliers","venue_share","org_events","org_tasks","org_budget","photo_delivery","bridal_files"]', true, 2),
  ('enterprise', 'Kurumsal', 0, '["stats","ledger","products","payroll","notes","reminders","preview","venue_calendar","venue_inquiries","venue_suppliers","venue_share","org_events","org_tasks","org_budget","photo_delivery","bridal_files"]', true, 3)
ON CONFLICT (id) DO NOTHING;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON packages, module_flags, site_settings TO organiza_app;
  END IF;
END $$;

-- Randevu ekleri: hizmetle birlikte satılan ürünler, randevu notu ve alınan ödemeler.
-- Hizmet bedeli randevu anında kaydedilir; kalan bakiye = hizmet + ürünler - ödemeler.
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS service_price_tl numeric(12,2) CHECK (service_price_tl IS NULL OR service_price_tl >= 0);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500);
CREATE TABLE IF NOT EXISTS appointment_items (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  appointment_id text NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  product_id text REFERENCES products(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  qty integer NOT NULL CHECK (qty BETWEEN 1 AND 99),
  unit_price_tl numeric(12,2) NOT NULL CHECK (unit_price_tl >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appointment_items_appt ON appointment_items (appointment_id);
ALTER TABLE appointment_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON appointment_items;
CREATE POLICY tenant_isolation ON appointment_items USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE TABLE IF NOT EXISTS appointment_payments (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  appointment_id text NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  amount_tl numeric(12,2) NOT NULL CHECK (amount_tl > 0),
  method text NOT NULL CHECK (method IN ('nakit', 'kart', 'havale')),
  ledger_entry_id text REFERENCES ledger_entries(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appointment_payments_appt ON appointment_payments (appointment_id);
ALTER TABLE appointment_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_payments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON appointment_payments;
CREATE POLICY tenant_isolation ON appointment_payments USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON appointment_items, appointment_payments TO organiza_app;
  END IF;
END $$;

-- Müşteri hesabı: randevusuz satışlar (ürün/hizmet), satış ödemeleri. Ödenmeyen kısım müşterinin bakiyesidir.
CREATE TABLE IF NOT EXISTS customer_sales (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_phone text NOT NULL,
  staff_id text REFERENCES staff(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_sales_phone ON customer_sales (tenant_id, customer_phone);
CREATE TABLE IF NOT EXISTS customer_sale_items (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sale_id text NOT NULL REFERENCES customer_sales(id) ON DELETE CASCADE,
  product_id text REFERENCES products(id) ON DELETE SET NULL,
  service_id text REFERENCES services(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  qty integer NOT NULL CHECK (qty BETWEEN 1 AND 99),
  unit_price_tl numeric(12,2) NOT NULL CHECK (unit_price_tl >= 0)
);
CREATE INDEX IF NOT EXISTS customer_sale_items_sale ON customer_sale_items (sale_id);
CREATE TABLE IF NOT EXISTS sale_payments (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sale_id text NOT NULL REFERENCES customer_sales(id) ON DELETE CASCADE,
  amount_tl numeric(12,2) NOT NULL CHECK (amount_tl > 0),
  method text NOT NULL CHECK (method IN ('nakit', 'kart', 'havale')),
  ledger_entry_id text REFERENCES ledger_entries(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sale_payments_sale ON sale_payments (sale_id);

-- Sözleşmeler: işletmenin şablonları ve müşteriye özel, düzenlenebilir sözleşme metinleri.
CREATE TABLE IF NOT EXISTS contract_templates (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 20000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS customer_contracts (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_phone text NOT NULL,
  template_id text REFERENCES contract_templates(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 20000),
  status text NOT NULL DEFAULT 'taslak' CHECK (status IN ('taslak', 'imzalandi', 'iptal')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_contracts_phone ON customer_contracts (tenant_id, customer_phone);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customer_sales', 'customer_sale_items', 'sale_payments', 'contract_templates', 'customer_contracts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO organiza_app', t);
    END IF;
  END LOOP;
END $$;

-- Takvim aboneliği (iCal): kullanıcıya özel, gizli bağlantı. Sahip tüm randevuları, üye yalnızca kendi randevularını görür.
CREATE TABLE IF NOT EXISTS calendar_feeds (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE CHECK (char_length(token) >= 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_fetched_at timestamptz,
  PRIMARY KEY (tenant_id, user_id)
);
ALTER TABLE calendar_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_feeds FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON calendar_feeds;
CREATE POLICY tenant_isolation ON calendar_feeds USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_feeds TO organiza_app;
  END IF;
END $$;

-- Stüdyo notları: işletme içi kısa yapılacaklar / hatırlatmalar (randevu sayfasında). Tüm üyeler görür ve yönetir.
CREATE TABLE IF NOT EXISTS studio_notes (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 500),
  done boolean NOT NULL DEFAULT false,
  created_by text REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS studio_notes_tenant ON studio_notes (tenant_id, done, created_at DESC);
ALTER TABLE studio_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_notes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON studio_notes;
CREATE POLICY tenant_isolation ON studio_notes USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON studio_notes TO organiza_app;
  END IF;
END $$;

-- Hizmet paketi ayrıntıları (Stitch "Hizmetler & Paket Yönetimi"): kapsam maddeleri, tahmini maliyet, etiket, satışta mı.
-- Satışta olmayan hizmet müşteri sayfasında ve yeni randevuda görünmez; geçmiş kayıtlar korunur.
ALTER TABLE services ADD COLUMN IF NOT EXISTS features text NOT NULL DEFAULT '' CHECK (char_length(features) <= 1500);
ALTER TABLE services ADD COLUMN IF NOT EXISTS cost_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (cost_tl >= 0);
ALTER TABLE services ADD COLUMN IF NOT EXISTS tag text NOT NULL DEFAULT '' CHECK (char_length(tag) <= 30);
ALTER TABLE services ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

-- Albüm tasarımı (fotoğrafçı): yüksek çözünürlüklü dosyalar R2'de; açılımlar ve cilt seçimi JSON olarak tutulur.
-- Müşteri önizlemesi paylaşım anahtarıyla açılır (oturum gerekmez); müşteri onaylar veya değişiklik ister.
CREATE TABLE IF NOT EXISTS albums (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  client_name text NOT NULL DEFAULT '' CHECK (char_length(client_name) <= 120),
  size text NOT NULL DEFAULT '30x60' CHECK (size IN ('30x30', '30x40', '35x35', '30x60', '35x65')),
  binding jsonb NOT NULL DEFAULT '{}'::jsonb,
  spreads jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'taslak' CHECK (status IN ('taslak', 'musteride', 'degisiklik', 'onaylandi', 'baskida', 'teslim')),
  share_token text NOT NULL UNIQUE,
  client_note text NOT NULL DEFAULT '' CHECK (char_length(client_note) <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS album_assets (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  album_id text NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE,
  thumb_key text,
  filename text NOT NULL CHECK (char_length(filename) BETWEEN 1 AND 200),
  mime text NOT NULL,
  bytes bigint NOT NULL CHECK (bytes > 0),
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS album_assets_album ON album_assets (album_id);
-- Albüm müşteri kaydına bağlanır (telefon); teslim galerisinden aktarılan fotoğraf kaynağıyla tutulur (tekrar aktarımı önler).
ALTER TABLE albums ADD COLUMN IF NOT EXISTS client_phone text NOT NULL DEFAULT '' CHECK (char_length(client_phone) <= 20);
ALTER TABLE album_assets ADD COLUMN IF NOT EXISTS source_ref text;
CREATE UNIQUE INDEX IF NOT EXISTS album_assets_source ON album_assets (album_id, source_ref) WHERE source_ref IS NOT NULL;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['albums', 'album_assets'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO organiza_app', t);
    END IF;
  END LOOP;
END $$;
-- Paketlere albüm modülünü ekle (yoksa).
UPDATE packages SET modules = modules || '["albums"]'::jsonb WHERE NOT modules ? 'albums';

-- ================= Platform yönetimi (admin) =================
-- Oturum açılış zamanı (yönetimde "son giriş").
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
-- Yönetici işlem kaydı: kim, ne zaman, neyi değiştirdi (önceki ve sonraki değer). Yalnız eklenir.
CREATE TABLE IF NOT EXISTS admin_audit (
  id text PRIMARY KEY,
  actor_id text,
  actor_email text NOT NULL DEFAULT '',
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL DEFAULT '',
  target_label text NOT NULL DEFAULT '',
  before jsonb,
  after jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS admin_audit_time ON admin_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_target ON admin_audit (target_type, target_id);

-- Firma onayı: mevcut firmalar onaylı sayılır, yeni açılanlar onay bekler.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved';
ALTER TABLE tenants ALTER COLUMN approval_status SET DEFAULT 'pending';
ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_approval_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_approval_check CHECK (approval_status IN ('pending', 'approved', 'rejected', 'suspended'));
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS approval_note text NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS approved_at timestamptz;
-- Abonelik: paket (plan), başlangıç, bitiş ve durum.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS plan_started_at date;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS plan_ends_at date;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS plan_status text NOT NULL DEFAULT 'active';
ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_plan_status_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_plan_status_check CHECK (plan_status IN ('trial', 'active', 'past_due', 'cancelled'));
-- Paket komisyon oranı (abonelik ödemesi üzerinden, yüzde).
ALTER TABLE packages ADD COLUMN IF NOT EXISTS commission_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_pct BETWEEN 0 AND 100);

-- Kategoriler (sektör) görünüm ayarları: ad, açıklama, sıra ve aktiflik. Anahtarlar kodda tanımlıdır.
CREATE TABLE IF NOT EXISTS sector_settings (
  key text PRIMARY KEY,
  label text NOT NULL CHECK (char_length(label) BETWEEN 2 AND 60),
  intro text NOT NULL DEFAULT '' CHECK (char_length(intro) <= 300),
  listing_noun text NOT NULL DEFAULT '' CHECK (char_length(listing_noun) <= 60),
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Kampanyalar: abonelik ödemesinde kullanılan promosyon kodları.
CREATE TABLE IF NOT EXISTS campaigns (
  id text PRIMARY KEY,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{3,30}$'),
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'amount')),
  discount_value numeric(12,2) NOT NULL CHECK (discount_value > 0),
  packages jsonb NOT NULL DEFAULT '[]'::jsonb,
  starts_on date,
  ends_on date,
  usage_limit integer CHECK (usage_limit IS NULL OR usage_limit > 0),
  active boolean NOT NULL DEFAULT true,
  show_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Platform tahsilatları (elle kayıt): firma, paket, dönem, tutar, indirim, komisyon.
CREATE TABLE IF NOT EXISTS platform_payments (
  id text PRIMARY KEY,
  tenant_id text REFERENCES tenants(id) ON DELETE SET NULL,
  tenant_name text NOT NULL,
  package_id text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  list_tl numeric(12,2) NOT NULL CHECK (list_tl >= 0),
  discount_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_tl >= 0),
  amount_tl numeric(12,2) NOT NULL CHECK (amount_tl >= 0),
  campaign_id text REFERENCES campaigns(id) ON DELETE SET NULL,
  campaign_code text NOT NULL DEFAULT '',
  commission_pct numeric(5,2) NOT NULL DEFAULT 0,
  commission_tl numeric(12,2) NOT NULL DEFAULT 0,
  method text NOT NULL CHECK (method IN ('havale', 'kart', 'nakit', 'diger')),
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'refunded')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  paid_on date NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_payments_paid ON platform_payments (paid_on DESC);

-- Sistem duyuruları: işletme panellerinde bant olarak görünür.
CREATE TABLE IF NOT EXISTS announcements (
  id text PRIMARY KEY,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 1000),
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'success')),
  audience text NOT NULL DEFAULT 'all',
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- İçerik sayfaları (/sayfa/<adres>).
CREATE TABLE IF NOT EXISTS cms_pages (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 50000),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  published boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Destek talepleri: işletme açar, yönetici yanıtlar.
CREATE TABLE IF NOT EXISTS support_tickets (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id text,
  user_email text NOT NULL DEFAULT '',
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 150),
  category text NOT NULL DEFAULT 'genel' CHECK (category IN ('genel', 'teknik', 'odeme', 'oneri')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('dusuk', 'normal', 'yuksek')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'waiting', 'closed')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS support_messages (
  id text PRIMARY KEY,
  ticket_id text NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  from_admin boolean NOT NULL DEFAULT false,
  author_email text NOT NULL DEFAULT '',
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_messages_ticket ON support_messages (ticket_id, created_at);

-- Kiracı verisine yönetici erişimi: app.admin = 'on' olan işlemde (yalnız sunucu kodu ayarlar) tüm kiracılar görülebilir.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['support_tickets', 'support_messages'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['support_tickets', 'support_messages', 'appointments', 'reviews', 'tenant_profiles', 'services'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS platform_admin ON %I', t);
    EXECUTE format('CREATE POLICY platform_admin ON %I USING (current_setting(''app.admin'', true) = ''on'') WITH CHECK (current_setting(''app.admin'', true) = ''on'')', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON admin_audit, sector_settings, campaigns, platform_payments, announcements, cms_pages, support_tickets, support_messages TO organiza_app;
  END IF;
END $$;

-- ===== Müşteri etkinlik bilgileri, taksit planı, personel yetkileri ve paket alanları (2026-12-02) =====
-- Müşteri: düğün / etkinlik tarihi, mekân ve etiketler.
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS event_date date;
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS venue text NOT NULL DEFAULT '' CHECK (char_length(venue) <= 160);
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 12);

-- Taksit planı: dilimler vade sırasıyla müşterinin kasaya giren ödemelerinden otomatik düşülür.
CREATE TABLE IF NOT EXISTS customer_installments (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_phone text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  due_date date NOT NULL,
  amount_tl numeric(12, 2) NOT NULL CHECK (amount_tl > 0 AND amount_tl <= 100000000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_installments_phone ON customer_installments (tenant_id, customer_phone, due_date);

-- Personel: takvim rengi ve yetki anahtarları (sahip belirler).
-- view_all: diğer personelin randevularını yalnızca görür. finance: kasa ve raporlara erişir, kayıt ekler.
-- hide_phones: müşteri telefonları bu personele maskeli gösterilir.
ALTER TABLE staff ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT '' CHECK (color = '' OR color ~ '^#[0-9A-Fa-f]{6}$');
ALTER TABLE staff ADD COLUMN IF NOT EXISTS view_all boolean NOT NULL DEFAULT false;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS finance boolean NOT NULL DEFAULT false;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS hide_phones boolean NOT NULL DEFAULT false;

-- Paket / hizmet: tür, süre tipi, kapora, KDV ve teslim edilecek ürünler.
ALTER TABLE services ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'paket' CHECK (kind IN ('paket', 'hizmet'));
ALTER TABLE services ADD COLUMN IF NOT EXISTS duration_type text NOT NULL DEFAULT 'saatlik' CHECK (duration_type IN ('tam', 'yarim', 'saatlik'));
ALTER TABLE services ADD COLUMN IF NOT EXISTS deposit_tl numeric(12, 2) NOT NULL DEFAULT 0 CHECK (deposit_tl >= 0);
ALTER TABLE services ADD COLUMN IF NOT EXISTS vat_rate smallint NOT NULL DEFAULT 20 CHECK (vat_rate IN (0, 1, 10, 20));
ALTER TABLE services ADD COLUMN IF NOT EXISTS vat_included boolean NOT NULL DEFAULT true;
ALTER TABLE services ADD COLUMN IF NOT EXISTS deliverables jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(deliverables) = 'array' AND jsonb_array_length(deliverables) <= 20);

DO $$
BEGIN
  EXECUTE 'ALTER TABLE customer_installments ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE customer_installments FORCE ROW LEVEL SECURITY';
  EXECUTE 'DROP POLICY IF EXISTS tenant_isolation ON customer_installments';
  EXECUTE 'CREATE POLICY tenant_isolation ON customer_installments USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))';
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON customer_installments TO organiza_app;
  END IF;
END $$;

-- Stüdyo tahsilat hesabı (IBAN): müşteri finans ekranında ve ödeme hatırlatmasında gösterilir (2026-12-02).
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS pay_iban text NOT NULL DEFAULT '' CHECK (pay_iban = '' OR pay_iban ~ '^TR[0-9]{24}$');
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS pay_holder text NOT NULL DEFAULT '' CHECK (char_length(pay_holder) <= 120);
ALTER TABLE tenant_profiles ADD COLUMN IF NOT EXISTS pay_bank text NOT NULL DEFAULT '' CHECK (char_length(pay_bank) <= 60);

-- Personel profil fotoğrafı (256 px JPEG/PNG/WebP data URL) ve çevrimiçi durumu için kullanıcının son görülme zamanı (2026-12-02).
ALTER TABLE staff ADD COLUMN IF NOT EXISTS photo text CHECK (photo IS NULL OR char_length(photo) <= 200000);
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

-- Personel iletişim bilgileri ve sahibin oluşturduğu panel girişi (2026-12-02).
-- must_change_password: sahibin verdiği geçici şifreyle giriş yapan kullanıcıya şifre değiştirme uyarısı gösterilir.
ALTER TABLE staff ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 20);
ALTER TABLE staff ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 254);
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

-- Düğün salonu: rezervasyon ve sözleşme, paket ve menü kataloğu, ödeme seçenekleri (2026-12-03).
-- Aşama: teklif tarihi kilitlemez; ön rezervasyon, kesin ve tamamlandı kilitler. İptal ayrı (status).
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'kesin' CHECK (stage IN ('teklif', 'on_rezervasyon', 'kesin', 'tamamlandi'));
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS contract_no text;
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS event_type text NOT NULL DEFAULT 'dugun' CHECK (event_type IN ('dugun', 'nisan', 'kina', 'soz', 'sunnet', 'kurumsal', 'diger'));
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS seating text NOT NULL DEFAULT '' CHECK (seating IN ('', 'yuvarlak', 'uzun', 'tiyatro', 'kokteyl'));
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS customer_phone text;
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS package_id text;
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS package_name text NOT NULL DEFAULT '';
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS hall_fee_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (hall_fee_tl >= 0);
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS pp_price_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (pp_price_tl >= 0);
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS extras_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (extras_tl >= 0);
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS list_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (list_tl >= 0);
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS discount_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_tl >= 0);
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS payment_option text NOT NULL DEFAULT 'kaporali' CHECK (payment_option IN ('pesin', 'kaporali'));
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS pesin_discount_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (pesin_discount_tl >= 0);
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS priced boolean NOT NULL DEFAULT false;
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX IF NOT EXISTS venue_sessions_contract_no ON venue_sessions (tenant_id, contract_no) WHERE contract_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS venue_sessions_customer ON venue_sessions (tenant_id, customer_phone);
DROP INDEX IF EXISTS venue_sessions_active_slot;
CREATE UNIQUE INDEX IF NOT EXISTS venue_sessions_locked_slot ON venue_sessions (tenant_id, COALESCE(hall_id, ''), session_date, slot) WHERE status = 'aktif' AND stage <> 'teklif';

-- Kapora dışında da tahsilat: seansa bağlı birden fazla defter kaydı olabilir; kapora (kategori 'Kapora') seans başına tektir.
DROP INDEX IF EXISTS ledger_deposit_per_session;
CREATE UNIQUE INDEX IF NOT EXISTS ledger_deposit_per_session_v2 ON ledger_entries (venue_session_id) WHERE venue_session_id IS NOT NULL AND category = 'Kapora';

CREATE TABLE IF NOT EXISTS venue_menu_items (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (char_length(category) BETWEEN 1 AND 60),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  extra_pp_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (extra_pp_tl >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS venue_packages (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  hall_fee_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (hall_fee_tl >= 0),
  pp_price_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (pp_price_tl >= 0),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS venue_package_items (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  package_id text NOT NULL REFERENCES venue_packages(id) ON DELETE CASCADE,
  item_id text NOT NULL REFERENCES venue_menu_items(id) ON DELETE CASCADE,
  PRIMARY KEY (package_id, item_id)
);
-- Rezervasyondaki menü: paketten gelen (paket), paket kalemi yerine seçilen (ikame, fiyat değişmez) ve ek (ekleme, kişi başı ek ücret).
CREATE TABLE IF NOT EXISTS venue_session_items (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_id text NOT NULL REFERENCES venue_sessions(id) ON DELETE CASCADE,
  item_id text REFERENCES venue_menu_items(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT '',
  name text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('paket', 'ikame', 'ekleme')),
  replaces_name text NOT NULL DEFAULT '',
  extra_pp_tl numeric(12,2) NOT NULL DEFAULT 0 CHECK (extra_pp_tl >= 0)
);
CREATE INDEX IF NOT EXISTS venue_session_items_session ON venue_session_items (session_id);
ALTER TABLE venue_session_items ADD COLUMN IF NOT EXISTS replaces_item_id text;
CREATE TABLE IF NOT EXISTS venue_session_extras (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_id text NOT NULL REFERENCES venue_sessions(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  amount_tl numeric(12,2) NOT NULL CHECK (amount_tl >= 0)
);
CREATE INDEX IF NOT EXISTS venue_session_extras_session ON venue_session_extras (session_id);
CREATE TABLE IF NOT EXISTS venue_settings (
  tenant_id text PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  pesin_pct numeric(5,2) NOT NULL DEFAULT 10 CHECK (pesin_pct BETWEEN 0 AND 50),
  deposit_pct numeric(5,2) NOT NULL DEFAULT 30 CHECK (deposit_pct BETWEEN 0 AND 100)
);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['venue_menu_items', 'venue_packages', 'venue_package_items', 'venue_session_items', 'venue_session_extras', 'venue_settings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO organiza_app', t);
    END IF;
  END LOOP;
END $$;

-- Seanslı takvime eklenen çiftler müşteri kaydına aktarılır (geçerli cep telefonu olanlar; var olan kayıtlara dokunulmaz)
-- ve kapora kayıtları müşteriye bağlanır. RLS nedeniyle her işletme için kiracı ayarı yapılarak çalışır; tekrar çalışması zararsızdır.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.tenant_id', t, true);
    INSERT INTO customer_profiles (tenant_id, customer_phone, name, event_date, venue)
    SELECT DISTINCT ON (ph) t, ph, left(couple_name, 120), session_date, left(COALESCE(hall, ''), 160)
    FROM (
      SELECT s.couple_name, s.session_date, h.name AS hall,
             CASE WHEN regexp_replace(s.phone, '\D', '', 'g') LIKE '0%' THEN '90' || substr(regexp_replace(s.phone, '\D', '', 'g'), 2)
                  ELSE regexp_replace(s.phone, '\D', '', 'g') END AS ph
      FROM venue_sessions s LEFT JOIN venue_halls h ON h.id = s.hall_id
      WHERE s.tenant_id = t AND s.status = 'aktif'
    ) x
    WHERE ph ~ '^905[0-9]{9}$'
    ORDER BY ph, session_date
    ON CONFLICT (tenant_id, customer_phone) DO NOTHING;
    UPDATE venue_sessions s SET customer_phone = x.ph
    FROM (
      SELECT id, CASE WHEN regexp_replace(phone, '\D', '', 'g') LIKE '0%' THEN '90' || substr(regexp_replace(phone, '\D', '', 'g'), 2)
                      ELSE regexp_replace(phone, '\D', '', 'g') END AS ph
      FROM venue_sessions WHERE tenant_id = t AND customer_phone IS NULL
    ) x
    WHERE s.id = x.id AND x.ph ~ '^905[0-9]{9}$';
    UPDATE ledger_entries l SET customer_phone = x.ph
    FROM (
      SELECT id, CASE WHEN regexp_replace(phone, '\D', '', 'g') LIKE '0%' THEN '90' || substr(regexp_replace(phone, '\D', '', 'g'), 2)
                      ELSE regexp_replace(phone, '\D', '', 'g') END AS ph
      FROM venue_sessions WHERE tenant_id = t
    ) x
    WHERE l.tenant_id = t AND l.venue_session_id = x.id AND l.customer_phone IS NULL AND x.ph ~ '^905[0-9]{9}$';
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END $$;

-- Düğün salonu sözleşme yönetimi (2026-12-03). Mevcut contract_templates / customer_contracts genişletilir;
-- diğer sektörlerin basit sözleşmeleri (kind = 'basit') aynen çalışır.
-- Şablon: yapılandırılmış düzen (jsonb) ve değişmez sürümler. Sözleşme: şablon sürümüne ve rezervasyona bağlı,
-- oluşturulduğu andaki verilerin değişmez anlık görüntüsü (snapshot) ve içerik özeti (sha256) ile saklanır.
ALTER TABLE contract_templates ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'basit' CHECK (kind IN ('basit', 'salon'));
ALTER TABLE contract_templates ADD COLUMN IF NOT EXISTS event_type text;
ALTER TABLE contract_templates ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'aktif' CHECK (status IN ('taslak', 'aktif', 'arsiv'));
ALTER TABLE contract_templates ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;
ALTER TABLE contract_templates ADD COLUMN IF NOT EXISTS layout jsonb;
ALTER TABLE contract_templates ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS contract_template_versions (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  template_id text NOT NULL REFERENCES contract_templates(id) ON DELETE CASCADE,
  version integer NOT NULL,
  title text NOT NULL,
  layout jsonb NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, version)
);
CREATE TABLE IF NOT EXISTS contract_clauses (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 60),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE customer_contracts DROP CONSTRAINT IF EXISTS customer_contracts_status_check;
ALTER TABLE customer_contracts ADD CONSTRAINT customer_contracts_status_check CHECK (status IN ('taslak', 'imza_bekliyor', 'kismen_imzalandi', 'imzalandi', 'iptal', 'tamamlandi'));
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'basit' CHECK (kind IN ('basit', 'salon'));
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS contract_no text;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS reservation_id text REFERENCES venue_sessions(id) ON DELETE SET NULL;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS template_version_id text REFERENCES contract_template_versions(id) ON DELETE SET NULL;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS template_version integer;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS template_title text NOT NULL DEFAULT '';
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS snapshot jsonb;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS content_hash text;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS sign_method text NOT NULL DEFAULT 'islak' CHECK (sign_method IN ('dijital', 'islak'));
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS revision_of text REFERENCES customer_contracts(id) ON DELETE SET NULL;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS revision_no integer NOT NULL DEFAULT 1;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS superseded_by text;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS sign_token_hash text;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS sign_expires_at timestamptz;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS signed_at timestamptz;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS cancel_reason text NOT NULL DEFAULT '';
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS completed_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS customer_contracts_sign_token ON customer_contracts (sign_token_hash) WHERE sign_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS customer_contracts_reservation ON customer_contracts (tenant_id, reservation_id);
CREATE TABLE IF NOT EXISTS contract_signatures (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contract_id text NOT NULL REFERENCES customer_contracts(id) ON DELETE CASCADE,
  party text NOT NULL CHECK (party IN ('musteri', 'isletme')),
  signer_name text NOT NULL CHECK (char_length(signer_name) BETWEEN 2 AND 120),
  image text NOT NULL CHECK (char_length(image) <= 300000),
  method text NOT NULL DEFAULT 'cizim' CHECK (method IN ('cizim')),
  consent text NOT NULL,
  ip text,
  user_agent text,
  content_hash text NOT NULL,
  signed_by_user text,
  signed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, party)
);
CREATE TABLE IF NOT EXISTS contract_documents (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contract_id text NOT NULL REFERENCES customer_contracts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('imzali_pdf', 'islak_tarama')),
  file_name text NOT NULL,
  mime text NOT NULL CHECK (mime IN ('application/pdf', 'image/jpeg', 'image/png')),
  bytes bytea NOT NULL,
  size integer NOT NULL CHECK (size > 0 AND size <= 4500000),
  sha256 text NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contract_documents_contract ON contract_documents (contract_id);
CREATE TABLE IF NOT EXISTS contract_events (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contract_id text NOT NULL REFERENCES customer_contracts(id) ON DELETE CASCADE,
  action text NOT NULL,
  actor text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contract_events_contract ON contract_events (contract_id, created_at);
CREATE TABLE IF NOT EXISTS contract_settings (
  tenant_id text PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  logo text CHECK (logo IS NULL OR char_length(logo) <= 400000),
  header_text text NOT NULL DEFAULT '' CHECK (char_length(header_text) <= 300),
  footer_text text NOT NULL DEFAULT '' CHECK (char_length(footer_text) <= 300),
  page_numbers boolean NOT NULL DEFAULT true,
  link_days integer NOT NULL DEFAULT 7 CHECK (link_days BETWEEN 1 AND 60),
  default_sign_method text NOT NULL DEFAULT 'dijital' CHECK (default_sign_method IN ('dijital', 'islak')),
  day_start time NOT NULL DEFAULT '12:00',
  day_end time NOT NULL DEFAULT '17:00',
  night_start time NOT NULL DEFAULT '19:00',
  night_end time NOT NULL DEFAULT '23:59'
);
-- Müşteri: sözleşme için T.C. kimlik numarası ve adres (panelde maskeli gösterilir).
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS tc_no text CHECK (tc_no IS NULL OR tc_no ~ '^[1-9][0-9]{10}$');
ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '' CHECK (char_length(address) <= 300);
-- Rezervasyon: etkinlik saatleri (boşsa ayarlardaki seans saatleri kullanılır).
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS start_time time;
ALTER TABLE venue_sessions ADD COLUMN IF NOT EXISTS end_time time;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['contract_template_versions', 'contract_clauses', 'contract_signatures', 'contract_documents', 'contract_events', 'contract_settings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO organiza_app', t);
    END IF;
  END LOOP;
END $$;
UPDATE packages SET modules = modules || '["venue_contracts"]'::jsonb WHERE NOT modules ? 'venue_contracts';
-- Sözleşme belge türü: sözleşme (rezervasyon başına tek açık), teklif, protokol / ek, beyan.
ALTER TABLE customer_contracts ADD COLUMN IF NOT EXISTS doc_type text NOT NULL DEFAULT 'sozlesme' CHECK (doc_type IN ('sozlesme', 'teklif', 'protokol', 'beyan'));
-- Örnek sözleşme şablonları her işletmeye bir kez eklenir (sonradan arşivlenen ya da yeniden adlandırılanlar geri gelmez).
ALTER TABLE contract_settings ADD COLUMN IF NOT EXISTS samples_seeded boolean NOT NULL DEFAULT false;
-- Firma kaydı: yetkili adı ve ilçe (il, mevcut "city" alanında; ikisi de Türkiye listesinden seçilir).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS owner_name text NOT NULL DEFAULT '' CHECK (char_length(owner_name) <= 120);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS district text NOT NULL DEFAULT '' CHECK (char_length(district) <= 60);
-- Ön yüz düzenleyicide yüklenen site görselleri (ana sayfa arka planı, kategori kapakları). Herkese açık sunulur; yalnız yönetici yükler.
CREATE TABLE IF NOT EXISTS site_images (
  id text PRIMARY KEY,
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  data bytea NOT NULL,
  bytes integer NOT NULL CHECK (bytes > 0 AND bytes <= 3145728),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'organiza_app') THEN
    GRANT SELECT, INSERT ON site_images TO organiza_app;
  END IF;
END $$;
