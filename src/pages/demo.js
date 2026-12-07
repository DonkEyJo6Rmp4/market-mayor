import { estimatePrice, toGrams } from '../../public/weights.js';
import { demoStalls } from '../db/seed.js';
import { demoPickupSlots } from '../domain/catalog.js';
import { AppError, orderCode, requireRole } from '../domain/common.js';
import { draftChanges } from '../domain/drafts.js';
import { orderActions, orderStatuses, pickupPayment } from '../domain/reservations.js';

// Pages 沒有伺服器。每位測試者從同一份虛構 Seed 開始，兩個角色讀寫同一份瀏覽器資料。
export function newDemo(now) {
  const stalls = [];
  const products = [];
  for (const template of demoStalls) {
    const { id, vendor, name, category, location, hours, description } = template;
    stalls.push({ id, owner_id: vendor, name, category, location, hours, description, resting: 0 });
    for (const item of template.products) {
      const [id, name, description, aliases, price, base, portion, preparations] = item;
      products.push({
        id, name, description, aliases, preparations, stall_id: template.id, price_twd: price,
        base_grams: base, portion_grams: portion, available: 1, revision: 1, updated_at: now.toISOString(),
      });
    }
  }
  return { stalls, products, orders: [], drafts: [], notifications: [] };
}

export function demoActor(state, id) {
  if (id === 'demo-citizen') return { id, role: 'citizen', name: '市民小禾' };
  const stall = state.stalls.find((item) => item.owner_id === id);
  if (!stall) return null;
  return { id, role: 'vendor', name: stall.name + '頭家' };
}

export function demoStall(state, id) {
  const stall = state.stalls.find((item) => item.id === id);
  if (!stall) throw new AppError(404, '找不到這個攤位。');
  return stall;
}

export function publicProduct(state, product) {
  const stall = demoStall(state, product.stall_id);
  const photo = state.drafts.filter((draft) => draft.product_id === product.id && draft.status === 'published' && draft.photo)
    .sort((a, b) => b.published_at.localeCompare(a.published_at) || b.id - a.id)[0];
  return {
    ...product, stall_name: stall.name, category: stall.category, resting: stall.resting,
    location: stall.location, owner_id: stall.owner_id, photo_id: photo?.id,
  };
}

export function demoProduct(state, id) {
  const product = state.products.find((item) => item.id === id);
  if (!product) throw new AppError(404, '找不到這個品項。');
  return publicProduct(state, product);
}

export function demoSlots(state, stallId, now) {
  return demoPickupSlots(stallId, now)
    .filter((slot) => slot.starts_at > now.toISOString())
    .map((slot) => {
      const id = stallId + ':' + slot.starts_at;
      const used = state.orders.filter((order) => order.slot_id === id && !['cancelled', 'rejected'].includes(order.status)).length;
      return { ...slot, id, remaining: slot.capacity - used };
    });
}

export function demoOrders(state, actor) {
  if (actor.role === 'vendor') {
    return state.orders.filter((order) => order.owner_id === actor.id)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id - b.id);
  }
  return state.orders.filter((order) => order.citizen_id === actor.id).reverse();
}

function notify(state, recipient, order, message, now) {
  state.notifications.push({
    user_id: recipient, reservation_id: order.id, status: order.status,
    message, created_at: now.toISOString(),
  });
}

export function book(state, actor, form, now) {
  requireRole(actor, 'citizen');
  const grams = toGrams(form.amount, form.unit);
  if (!grams || !/^[a-f0-9-]{36}$/.test(form.submission ?? '')) throw new AppError(422, '請確認預約重量。');
  const existing = state.orders.find((order) => order.citizen_id === actor.id && order.submission_key === form.submission);
  if (existing) return existing.id;

  const product = demoProduct(state, form.product);
  if (!product.available || product.resting) throw new AppError(409, '這個品項目前暫停預約。');
  if (product.revision !== Number(form.revision)) throw new AppError(409, '頭家已更新品項，請重新確認價格。');
  if (!product.preparations.includes(form.preparation)) throw new AppError(422, '請選擇可提供的處理方式。');
  const slot = demoSlots(state, product.stall_id, now).find((item) => item.id === form.slot);
  if (!slot || slot.remaining <= 0) throw new AppError(409, '時段已截止或額滿，請另選時段。');

  const order = {
    id: state.orders.length + 1,
    citizen_id: actor.id,
    submission_key: form.submission,
    product_id: product.id,
    product_name: product.name,
    stall_id: product.stall_id,
    stall_name: product.stall_name,
    owner_id: product.owner_id,
    location: product.location,
    slot_id: slot.id,
    starts_at: slot.starts_at,
    ends_at: slot.ends_at,
    status: 'pending',
    grams,
    preparation: form.preparation,
    price_twd: product.price_twd,
    base_grams: product.base_grams,
    estimated_twd: estimatePrice(grams, product.price_twd, product.base_grams),
  };
  state.orders.push(order);
  notify(state, order.owner_id, order, '新預約 ' + orderCode(order.id) + ' 等您確認。', now);
  return order.id;
}

export function progressOrder(state, actor, id, action, form, now) {
  const transition = orderActions.get(action);
  if (!transition) throw new AppError(422, '無法辨識訂單操作。');
  const order = state.orders.find((item) => item.id === id);
  if (!order) throw new AppError(404, '找不到這筆預約。');
  let owner = order.owner_id;
  if (action === 'cancel') {
    requireRole(actor, 'citizen');
    owner = order.citizen_id;
  } else {
    requireRole(actor, 'vendor');
  }
  if (actor.id !== owner) throw new AppError(403, '你沒有這筆預約的管理權限。');
  if (order.status === transition.to) return;
  if (order.status !== transition.from) throw new AppError(409, '預約狀態已變更，請查看最新進度。');
  if (action === 'complete') {
    const payment = pickupPayment(order, form);
    order.actual_grams = payment.grams;
    order.actual_twd = payment.amount;
    order.completed_at = now.toISOString();
  }
  order.status = transition.to;
  if (['accept', 'reject', 'ready', 'complete'].includes(action)) {
    notify(state, order.citizen_id, order, orderCode(id) + '・' + orderStatuses[order.status], now);
  }
  if (action === 'cancel') notify(state, order.owner_id, order, orderCode(id) + '・市民已取消。', now);
}

export function demoDrafts(state, actor) {
  return state.drafts.filter((draft) => draft.vendor_id === actor.id && draft.status === 'pending').reverse().map((draft) => {
    const product = demoProduct(state, draft.product_id);
    return {
      ...draft, name: product.name, current_price: product.price_twd,
      current_base: product.base_grams, current_available: product.available, has_photo: Boolean(draft.photo),
    };
  });
}

export function addDraft(state, actor, form, photo, now) {
  const product = demoProduct(state, form.product);
  const proposal = draftChanges(product, actor, form, photo);
  state.drafts.push({
    id: state.drafts.length + 1, product_id: product.id, status: 'pending', based_on_revision: product.revision,
    vendor_id: actor.id, price_twd: proposal.price, base_grams: proposal.base, available: proposal.available,
    source: proposal.source, photo, created_at: now.toISOString(),
  });
}

export function resolveDraft(state, actor, id, action, now) {
  requireRole(actor, 'vendor');
  const draft = state.drafts.find((item) => item.id === id);
  if (!draft) throw new AppError(404, '找不到這份草稿。');
  if (draft.vendor_id !== actor.id) throw new AppError(403, '只能處理自己的攤位草稿。');
  let status = 'discarded';
  if (action === 'publish') status = 'published';
  if (draft.status === status) return;
  if (draft.status !== 'pending') throw new AppError(409, '這份草稿已處理。');
  if (status === 'published') {
    const product = state.products.find((item) => item.id === draft.product_id);
    if (draft.based_on_revision !== product.revision) throw new AppError(409, '商品已有新版，請重新建立草稿。');
    product.price_twd = draft.price_twd;
    product.base_grams = draft.base_grams;
    product.available = draft.available;
    product.revision += 1;
    product.updated_at = now.toISOString();
    draft.published_at = now.toISOString();
  } else {
    draft.photo = null;
  }
  draft.status = status;
}

export function demoStamps(state, actor) {
  const visits = demoOrders(state, actor).filter((order) => order.status === 'completed');
  const unique = new Map();
  for (const visit of [...visits].reverse()) {
    if (!unique.has(visit.stall_id)) {
      unique.set(visit.stall_id, { name: visit.stall_name, created_at: visit.completed_at });
    }
  }
  return { stamps: [...unique.values()], count: visits.length };
}
