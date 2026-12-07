-- 市民與頭家的示範身分由資料庫決定，網頁表單不具備授權效果。
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('citizen', 'vendor'))
) STRICT;

CREATE TABLE stalls (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  location TEXT NOT NULL,
  hours TEXT NOT NULL,
  description TEXT NOT NULL,
  resting INTEGER NOT NULL DEFAULT 0 CHECK (resting IN (0, 1))
) STRICT;

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  stall_id TEXT NOT NULL REFERENCES stalls(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  aliases TEXT NOT NULL,
  price_twd INTEGER NOT NULL CHECK (price_twd > 0),
  base_grams INTEGER NOT NULL CHECK (base_grams IN (100, 600, 1000)),
  portion_grams INTEGER NOT NULL CHECK (portion_grams > 0),
  preparations TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  csrf TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE TABLE pickup_slots (
  id INTEGER PRIMARY KEY,
  stall_id TEXT NOT NULL REFERENCES stalls(id),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  UNIQUE (stall_id, starts_at)
) STRICT;

-- 保留當時的單價、單位、份量與切法。之後改價不會改到已送出的預約。
CREATE TABLE reservations (
  id INTEGER PRIMARY KEY,
  citizen_id TEXT NOT NULL REFERENCES users(id),
  stall_id TEXT NOT NULL REFERENCES stalls(id),
  slot_id INTEGER NOT NULL REFERENCES pickup_slots(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  submission_key TEXT NOT NULL,
  product_name TEXT NOT NULL,
  grams INTEGER NOT NULL CHECK (grams > 0),
  preparation TEXT NOT NULL,
  price_twd INTEGER NOT NULL,
  base_grams INTEGER NOT NULL,
  estimated_twd INTEGER NOT NULL,
  actual_grams INTEGER,
  actual_twd INTEGER,
  status TEXT NOT NULL CHECK (
    status IN ('pending', 'accepted', 'preparing', 'ready', 'completed', 'rejected', 'cancelled')
  ),
  created_at TEXT NOT NULL,
  UNIQUE (citizen_id, submission_key)
) STRICT;
CREATE INDEX reservations_slot_status ON reservations(slot_id, status);
CREATE INDEX reservations_citizen ON reservations(citizen_id, id);
CREATE INDEX reservations_stall ON reservations(stall_id, id);

CREATE TABLE reservation_events (
  id INTEGER PRIMARY KEY,
  reservation_id INTEGER NOT NULL REFERENCES reservations(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE visits (
  reservation_id INTEGER PRIMARY KEY REFERENCES reservations(id),
  citizen_id TEXT NOT NULL REFERENCES users(id),
  stall_id TEXT NOT NULL REFERENCES stalls(id),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE stamps (
  citizen_id TEXT NOT NULL REFERENCES users(id),
  stall_id TEXT NOT NULL REFERENCES stalls(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (citizen_id, stall_id)
) STRICT;

-- Demo 收件匣從同一筆狀態交易產生。未來可由背景工作轉寄到 LINE。
CREATE TABLE notifications (
  user_id TEXT NOT NULL REFERENCES users(id),
  reservation_id INTEGER NOT NULL REFERENCES reservations(id),
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, reservation_id, status)
) STRICT;

CREATE TABLE product_drafts (
  id INTEGER PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  vendor_id TEXT NOT NULL REFERENCES users(id),
  based_on_revision INTEGER NOT NULL,
  price_twd INTEGER NOT NULL,
  base_grams INTEGER NOT NULL,
  available INTEGER NOT NULL CHECK (available IN (0, 1)),
  source TEXT NOT NULL CHECK (source IN ('form', 'text', 'photo')),
  photo BLOB,
  photo_type TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'discarded')),
  created_at TEXT NOT NULL,
  published_at TEXT
) STRICT;
CREATE INDEX drafts_product_status ON product_drafts(product_id, status, id);
