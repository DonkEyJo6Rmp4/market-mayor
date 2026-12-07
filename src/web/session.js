import { createHash, randomBytes } from 'node:crypto';
import { AppError, requireRole } from '../domain/common.js';

const cookies = Object.freeze({ citizen: 'mm_citizen', vendor: 'mm_vendor' });
const duration = 8 * 60 * 60;

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function readToken(req, role) {
  for (const cookie of (req.headers.cookie ?? '').split(';')) {
    const [key, token] = cookie.trim().split('=');
    if (key === cookies[role] && /^[a-f0-9]{64}$/.test(token ?? '')) return token;
  }
  return null;
}

export function getSession(db, req, role, now) {
  const token = readToken(req, role);
  if (!token) return null;
  return db.get(
    `SELECT u.*, s.csrf FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND u.role = ? AND s.expires_at > ?`,
    tokenHash(token), role, now.getTime(),
  ) ?? null;
}

export function setDemoSession(db, req, res, account, now) {
  // 只允許四個固定的虛構帳戶。兩種 cookie 讓同一瀏覽器可開市民與頭家兩個分頁。
  const actor = db.get('SELECT * FROM users WHERE id = ?', account);
  if (!actor || !account.startsWith('demo-')) throw new AppError(422, '請選擇列表內的示範身分。');

  const token = randomBytes(32).toString('hex');
  const csrf = randomBytes(24).toString('hex');
  const previous = readToken(req, actor.role);
  db.transaction(() => {
    db.run('DELETE FROM sessions WHERE expires_at <= ?', now.getTime());
    if (previous) db.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash(previous));
    db.run('INSERT INTO sessions VALUES (?, ?, ?, ?)', tokenHash(token), actor.id, csrf, now.getTime() + duration * 1000);
  });
  let cookie = cookies[actor.role] + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + duration;
  if (req.socket.encrypted || req.headers.origin?.startsWith('https://')) cookie += '; Secure';
  res.setHeader('Set-Cookie', cookie);
  return actor;
}

export function verifyForm(actor, role, csrf) {
  requireRole(actor, role);
  if (actor.csrf !== csrf) throw new AppError(403, '表單已失效，請重新載入。');
}

export function nextPage(value, role) {
  // 僅允許明確的站內路由，不能用 Demo 登入重新導向到外部網站。
  if (role === 'vendor') {
    if (value === '/vendor/products') return value;
    if (value === '/demo/line?mode=vendor') return value;
    return '/vendor';
  }
  if (/^\/products\/[a-z-]+$/.test(value ?? '')) return value;
  if (['/market', '/stalls', '/reservations', '/profile', '/demo/line'].includes(value)) return value;
  return '/market';
}
