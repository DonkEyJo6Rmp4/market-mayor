import { estimatePrice, toGrams } from '../../public/weights.js';
import { findProduct } from './catalog.js';
import { AppError, orderCode, requireRole } from './common.js';

export const orderStatuses = Object.freeze({
  pending: '待頭家確認',
  accepted: '已接單',
  preparing: '備料中',
  ready: '可取貨',
  completed: '已取貨',
  rejected: '頭家未接單',
  cancelled: '已取消',
});

export const orderActions = new Map([
  ['accept', { from: 'pending', to: 'accepted' }],
  ['reject', { from: 'pending', to: 'rejected' }],
  ['prepare', { from: 'accepted', to: 'preparing' }],
  ['ready', { from: 'preparing', to: 'ready' }],
  ['complete', { from: 'ready', to: 'completed' }],
  ['cancel', { from: 'pending', to: 'cancelled' }],
]);

export function pickupPayment(order, form) {
  const grams = toGrams(form.actual, 'g');
  if (!grams || form.code?.trim().toUpperCase() !== orderCode(order.id) || form.paid !== 'yes') {
    throw new AppError(422, '核銷前請核對取貨編號、實重及現場付款。');
  }
  // 實付採下單當時的計價基準。商品改價後仍使用訂單快照。
  return { grams, amount: estimatePrice(grams, order.price_twd, order.base_grams) };
}

const orderDetails = `SELECT r.*, s.name AS stall_name, s.location, s.owner_id, p.starts_at, p.ends_at
  FROM reservations r JOIN stalls s ON s.id = r.stall_id JOIN pickup_slots p ON p.id = r.slot_id`;

export function listOrders(db, actor) {
  if (actor.role === 'citizen') {
    return db.all(orderDetails + ' WHERE r.citizen_id = ? ORDER BY r.id DESC', actor.id);
  }
  requireRole(actor, 'vendor');
  return db.all(orderDetails + ' WHERE s.owner_id = ? ORDER BY p.starts_at, r.id', actor.id);
}

function recordStatus(db, id, actor, status, now) {
  db.run(
    'INSERT INTO reservation_events (reservation_id, actor_id, status, created_at) VALUES (?, ?, ?, ?)',
    id, actor.id, status, now,
  );
}

function notify(db, userId, orderId, status, message, now) {
  db.run(
    'INSERT INTO notifications (user_id, reservation_id, status, message, created_at) VALUES (?, ?, ?, ?, ?)',
    userId, orderId, status, message, now,
  );
}

export function submitReservation(db, actor, form, date) {
  requireRole(actor, 'citizen');
  const key = form.submission;
  const grams = toGrams(form.amount, form.unit);
  const slotId = Number(form.slot);
  if (!/^[a-f0-9-]{36}$/.test(key ?? '') || !grams || !Number.isSafeInteger(slotId) || slotId < 1) {
    throw new AppError(422, '請確認重量與取貨時段。');
  }

  return db.transaction(() => {
    const existing = db.get(
      'SELECT id FROM reservations WHERE citizen_id = ? AND submission_key = ?', actor.id, key,
    );
    // 雙擊送出或瀏覽器重送表單時，直接回傳原先建立的預約。
    if (existing) return existing.id;

    const product = findProduct(db, form.product ?? '');
    if (!product.available || product.resting) throw new AppError(409, '這個品項目前暫停預約。');
    if (product.revision !== Number(form.revision)) {
      throw new AppError(409, '頭家剛更新品項，請返回品項頁重新確認價格。');
    }
    if (!product.preparations.includes(form.preparation)) throw new AppError(422, '請選擇可提供的處理方式。');

    const now = date.toISOString();
    const slot = db.get('SELECT * FROM pickup_slots WHERE id = ? AND stall_id = ?', slotId, product.stall_id);
    if (!slot || slot.starts_at <= now) throw new AppError(409, '這個時段已截止，請另選時段。');

    const { count } = db.get(
      "SELECT count(*) AS count FROM reservations WHERE slot_id = ? AND status NOT IN ('rejected', 'cancelled')",
      slot.id,
    );
    if (count >= slot.capacity) throw new AppError(409, '這個時段已額滿，請另選時段。');

    const { lastInsertRowid: id } = db.run(
      `INSERT INTO reservations (citizen_id, stall_id, slot_id, product_id, submission_key, product_name,
        grams, preparation, price_twd, base_grams, estimated_twd, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      actor.id, product.stall_id, slot.id, product.id, key, product.name, grams, form.preparation,
      product.price_twd, product.base_grams, estimatePrice(grams, product.price_twd, product.base_grams), now,
    );
    recordStatus(db, id, actor, 'pending', now);
    notify(db, product.owner_id, id, 'pending', '新預約 ' + orderCode(id) + ' 等您確認。', now);
    return id;
  });
}

export function changeOrder(db, actor, id, action, form, date) {
  const transition = orderActions.get(action);
  if (!transition) throw new AppError(422, '無法辨識訂單操作。');
  const citizenAction = action === 'cancel';
  if (citizenAction) requireRole(actor, 'citizen');
  else requireRole(actor, 'vendor');

  db.transaction(() => {
    const order = db.get(orderDetails + ' WHERE r.id = ?', id);
    if (!order) throw new AppError(404, '找不到這筆預約。');

    let owner = order.owner_id;
    if (citizenAction) owner = order.citizen_id;
    if (actor.id !== owner) throw new AppError(403, '你沒有這筆預約的管理權限。');
    if (order.status === transition.to) return;
    if (order.status !== transition.from) throw new AppError(409, '預約狀態已變更，請查看最新進度。');

    let actualGrams = null;
    let actualTwd = null;
    if (action === 'complete') {
      const payment = pickupPayment(order, form);
      actualGrams = payment.grams;
      actualTwd = payment.amount;
    }

    const now = date.toISOString();
    db.run('UPDATE reservations SET status = ?, actual_grams = ?, actual_twd = ? WHERE id = ?',
      transition.to, actualGrams, actualTwd, id);
    recordStatus(db, id, actor, transition.to, now);

    if (action === 'complete') {
      db.run('INSERT INTO visits VALUES (?, ?, ?, ?)', id, order.citizen_id, order.stall_id, now);
      db.run('INSERT OR IGNORE INTO stamps VALUES (?, ?, ?)', order.citizen_id, order.stall_id, now);
    }
    if (['accept', 'reject', 'ready', 'complete'].includes(action)) {
      notify(db, order.citizen_id, id, transition.to, orderCode(id) + '・' + orderStatuses[transition.to], now);
    }
    if (citizenAction) notify(db, order.owner_id, id, transition.to, orderCode(id) + '・市民已取消。', now);
  });
}

export function preparationTotals(orders) {
  const groups = new Map();
  for (const order of orders) {
    if (order.status !== 'accepted' && order.status !== 'preparing') continue;
    const date = new Date(new Date(order.starts_at).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
    const key = JSON.stringify([date, order.product_id, order.preparation]);
    if (!groups.has(key)) {
      groups.set(key, { date, name: order.product_name, preparation: order.preparation, grams: 0, orders: 0 });
    }
    const group = groups.get(key);
    group.grams += order.grams;
    group.orders += 1;
  }
  return [...groups.values()];
}
