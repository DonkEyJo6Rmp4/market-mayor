import { findProduct } from './catalog.js';
import { AppError, requireRole } from './common.js';

function priceBasis(value) {
  if (value === '台斤') return 600;
  if (value === '公斤') return 1000;
  return 100;
}

function validatedPhoto(photo, type) {
  if (!photo) return;
  // Uint8Array 可同時處理 Node.js Buffer 與瀏覽器檔案。
  const jpeg = [0xff, 0xd8, 0xff].every((byte, index) => photo[index] === byte);
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => photo[index] === byte);
  const webp = String.fromCharCode(...photo.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...photo.subarray(8, 12)) === 'WEBP';

  if (photo.length <= 2_000_000) {
    if (type === 'image/jpeg' && jpeg) return;
    if (type === 'image/png' && png) return;
    if (type === 'image/webp' && webp) return;
  }
  throw new AppError(422, '請使用 2 MB 以下的 JPG、PNG 或 WebP。');
}

export function draftChanges(product, actor, form, photo) {
  requireRole(actor, 'vendor');
  if (product.owner_id !== actor.id) throw new AppError(403, '只能更新自己的攤位。');
  if (product.revision !== Number(form.revision)) {
    throw new AppError(409, '品項已更新，請重新載入後再建立草稿。');
  }

  let price = Number(form.price);
  let base = Number(form.base);
  let available = form.available === '1';
  let source = 'form';

  if (form.note?.trim()) {
    // 只理解明確的改價或售完短句。資料解析成功後仍必須由頭家發布。
    const note = form.note.normalize('NFKC').trim();
    const change = /^(.+?)\s+(?:改成\s*)?(\d+)\s*(?:元)?\s*\/\s*(100g|台斤|公斤)$/i.exec(note);
    const soldOut = /^(.+?)\s*賣完了$/.exec(note);
    if (change?.[1] === product.name) {
      price = Number(change[2]);
      base = priceBasis(change[3]);
      available = Boolean(product.available);
    } else if (soldOut?.[1] === product.name) {
      price = product.price_twd;
      base = product.base_grams;
      available = false;
    } else {
      throw new AppError(422, '請用所選品名輸入，例如「' + product.name + ' 180 元/台斤」或「' + product.name + ' 賣完了」。');
    }
    source = 'text';
  }
  if (!Number.isSafeInteger(price) || price < 1 || price > 99_999 || ![100, 600, 1000].includes(base)) {
    throw new AppError(422, '請填入有效的整數價格和計價單位。');
  }
  if (photo) {
    validatedPhoto(photo.bytes, photo.type);
    source = 'photo';
  }
  return { price, base, available: Number(available), source };
}

export function saveDraft(db, actor, form, photo, date) {
  requireRole(actor, 'vendor');
  const product = findProduct(db, form.product ?? '');
  const { price, base, available, source } = draftChanges(product, actor, form, photo);

  return db.run(
    `INSERT INTO product_drafts
      (product_id, vendor_id, based_on_revision, price_twd, base_grams, available, source, photo, photo_type, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    product.id, actor.id, product.revision, price, base, available, source,
    photo?.bytes ?? null, photo?.type ?? null, date.toISOString(),
  ).lastInsertRowid;
}

export function updateDraft(db, actor, id, action, date) {
  requireRole(actor, 'vendor');
  if (!['publish', 'discard'].includes(action)) throw new AppError(422, '無法辨識草稿操作。');

  db.transaction(() => {
    const draft = db.get('SELECT * FROM product_drafts WHERE id = ?', id);
    if (!draft) throw new AppError(404, '找不到這份草稿。');
    const product = findProduct(db, draft.product_id);
    if (draft.vendor_id !== actor.id || product.owner_id !== actor.id) {
      throw new AppError(403, '只能處理自己的攤位草稿。');
    }
    let next = 'discarded';
    if (action === 'publish') next = 'published';
    if (draft.status === next) return;
    if (draft.status !== 'pending') throw new AppError(409, '這份草稿已處理。');

    if (action === 'discard') {
      db.run("UPDATE product_drafts SET status = 'discarded', photo = NULL, photo_type = NULL WHERE id = ?", id);
      return;
    }
    if (draft.based_on_revision !== product.revision) {
      throw new AppError(409, '商品已有新版，請依最新價格重新建立草稿。');
    }
    const now = date.toISOString();
    db.run(
      'UPDATE products SET price_twd = ?, base_grams = ?, available = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
      draft.price_twd, draft.base_grams, draft.available, now, product.id,
    );
    db.run("UPDATE product_drafts SET status = 'published', published_at = ? WHERE id = ?", now, id);
  });
}
