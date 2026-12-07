import { AppError } from '../domain/common.js';

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// 任何商品資料、網址查詢字串及表單內容進入 HTML 前都必須跳脫。
export function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

export function hidden(name, value) {
  return `<input type="hidden" name="${escape(name)}" value="${escape(value)}">`;
}

export function formToken(actor) {
  return hidden('csrf', actor.csrf);
}

const stampDate = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});
const slotDate = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'short',
});
const slotTime = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false,
});

export function updated(date) {
  return stampDate.format(new Date(date));
}

export function slotLabel(slot) {
  const start = new Date(slot.starts_at);
  return slotDate.format(start) + ' ' + slotTime.format(start) + '–' + slotTime.format(new Date(slot.ends_at));
}

export function layout(title, body, section = '', vendor = false) {
  let links = [['/market', '市場', 'market'], ['/stalls', '攤位', 'stalls'], ['/reservations', '預約', 'reservations'], ['/profile', '市場章', 'profile']];
  if (vendor) links = [['/vendor', '訂單', 'orders'], ['/vendor/products', '品項', 'products'], ['/demo/line?mode=vendor', 'LINE 示範', 'line']];
  const nav = links.map(([href, label, id]) => {
    let current = '';
    if (id === section) current = ' aria-current="page"';
    return `<a href="${href}"${current}>${label}</a>`;
  }).join('');

  let assistant = '<a class="ask" href="/demo/line">問<span>籃仔</span></a>';
  if (vendor || section === 'line') assistant = '';

  return `<!doctype html>
<html lang="zh-Hant-TW">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#f5e8cc">
  <title>${escape(title)}｜菜市長</title>
  <link rel="icon" href="/brand/stamp.png">
  <link rel="stylesheet" href="/styles.css">
  <script type="module" src="/interactions.js"></script>
</head>
<body>
  <a class="skip" href="#main">跳到主要內容</a>
  <header class="topbar">
    <div class="wrap topbar-inner">
      <a class="brand" href="/market"><img src="/brand/logo.png" alt="菜市長 MARKET MAYOR"></a>
      <nav aria-label="主要導覽">${nav}</nav>
      <a class="demo-link" href="/demo/line">Demo 入口</a>
    </div>
  </header>
  <main id="main" class="wrap">${body}</main>
  ${assistant}
  <footer><div class="wrap"><strong>菜市長，為市民也為頭家。</strong><span>課堂 Demo・攤位、價格及時段皆為示範資料</span></div></footer>
</body>
</html>`;
}

export function sendHtml(res, status, content) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(content);
}

export function redirect(res, location) {
  res.writeHead(303, { Location: location });
  res.end();
}

export async function readForm(req) {
  // 僅讀取兩種瀏覽器表單格式，先限制整份內容，再解析照片。
  const type = req.headers['content-type'] ?? '';
  const isUpload = type.startsWith('multipart/form-data;');
  if (!isUpload && !type.startsWith('application/x-www-form-urlencoded')) {
    throw new AppError(415, '這個動作需要網頁表單。');
  }
  let limit = 12_000;
  if (isUpload) limit = 2_010_000;
  if (Number(req.headers['content-length']) > limit) throw new AppError(413, '表單或圖片太大。');

  // Origin 核對限制跨站表單。每個登入後的異動還會核對工作階段的 CSRF 值。
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new AppError(403, '請從菜市長網站內操作。');
  if (req.headers.origin) {
    let origin;
    try {
      origin = new URL(req.headers.origin);
    } catch {
      throw new AppError(403, '無法驗證表單來源。');
    }
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.headers.host) {
      throw new AppError(403, '請從菜市長網站內操作。');
    }
  }

  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) {
      req.resume();
      throw new AppError(413, '表單或圖片太大。');
    }
    chunks.push(chunk);
  }

  let entries;
  try {
    const body = Buffer.concat(chunks);
    if (isUpload) entries = await new Response(body, { headers: { 'content-type': type } }).formData();
    else entries = new URLSearchParams(body.toString('utf8'));
  } catch {
    throw new AppError(400, '無法讀取表單內容。');
  }

  let photo;
  const fields = Object.create(null);
  for (const [key, value] of entries) {
    if (typeof value === 'string') fields[key] = value;
    else if (key === 'photo' && value.size) photo = { bytes: Buffer.from(await value.arrayBuffer()), type: value.type };
  }
  return { fields, photo };
}
