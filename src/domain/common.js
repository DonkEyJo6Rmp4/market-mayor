export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireRole(actor, role) {
  if (!actor) throw new AppError(401, '請先選擇示範身分。');
  if (actor.role !== role) throw new AppError(403, '這個身分無法執行這項操作。');
}

export function orderCode(id) {
  return 'A' + String(id).padStart(3, '0');
}

export function unitLabel(grams) {
  if (grams === 100) return '100g';
  if (grams === 600) return '台斤';
  return '公斤';
}
