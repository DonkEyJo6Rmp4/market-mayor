import { demoStalls } from '../db/seed.js';
import { AppError } from './common.js';

const taipeiDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function findProduct(db, id) {
  const product = db.get(
    `SELECT p.*, s.name AS stall_name, s.location, s.resting, s.owner_id, s.category,
      (SELECT d.id FROM product_drafts d WHERE d.product_id = p.id AND d.status = 'published'
        AND d.photo IS NOT NULL ORDER BY d.published_at DESC, d.id DESC LIMIT 1) AS photo_id
      FROM products p JOIN stalls s ON s.id = p.stall_id WHERE p.id = ?`,
    id,
  );
  if (!product) throw new AppError(404, '找不到這個品項。');
  product.preparations = JSON.parse(product.preparations);
  return product;
}

export function findStall(db, id) {
  const stall = db.get('SELECT * FROM stalls WHERE id = ?', id);
  if (!stall) throw new AppError(404, '找不到這個攤位。');
  return stall;
}

export function searchCatalog(db, query) {
  const keyword = query.normalize('NFKC').trim().slice(0, 60);
  if (!keyword) return [];
  // 用 instr 做字面查詢，避免 % 或 _ 被當成萬用字元。
  return db.all(
    `SELECT p.*, s.name AS stall_name, s.category, s.resting
       FROM products p JOIN stalls s ON s.id = p.stall_id
      WHERE instr(p.name || ' ' || p.aliases || ' ' || s.name || ' ' || s.category, ?) > 0
      ORDER BY p.available DESC, p.name`,
    keyword,
  );
}

export function demoPickupSlots(stallId, now) {
  const template = demoStalls.find((stall) => stall.id === stallId);
  if (!template) return [];

  const slots = [];
  for (let offset = 0; offset < 3; offset += 1) {
    const values = taipeiDate.formatToParts(new Date(now.getTime() + offset * 86_400_000));
    const parts = Object.fromEntries(values.map(({ type, value }) => [type, value]));
    const day = [parts.year, parts.month, parts.day].join('-');
    for (const time of template.slots) {
      const starts = new Date(day + 'T' + time + ':00+08:00');
      const ends = new Date(starts.getTime() + 30 * 60_000);
      slots.push({ starts_at: starts.toISOString(), ends_at: ends.toISOString(), capacity: 3 });
    }
  }
  return slots;
}

export function pickupOptions(db, stallId, now) {
  const horizon = new Date(now.getTime() + 3 * 86_400_000);
  db.transaction(() => {
    // 依臺北日曆每天補時段。只補缺少的資料，重整不會重置名額。
    for (const slot of demoPickupSlots(stallId, now)) {
      db.run(
        `INSERT OR IGNORE INTO pickup_slots (stall_id, starts_at, ends_at, capacity) VALUES (?, ?, ?, ?)`,
        stallId, slot.starts_at, slot.ends_at, slot.capacity,
      );
    }
  });

  return db.all(
    `SELECT p.*, p.capacity - (
      SELECT count(*) FROM reservations r
      WHERE r.slot_id = p.id AND r.status NOT IN ('rejected', 'cancelled')
    ) AS remaining FROM pickup_slots p
      WHERE p.stall_id = ? AND p.starts_at > ? AND p.starts_at < ? ORDER BY p.starts_at`,
    stallId, now.toISOString(), horizon.toISOString(),
  );
}
