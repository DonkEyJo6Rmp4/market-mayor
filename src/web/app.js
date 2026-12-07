import { readFile } from 'node:fs/promises';
import { findProduct, pickupOptions } from '../domain/catalog.js';
import { changeOrder, listOrders, submitReservation } from '../domain/reservations.js';
import { saveDraft, updateDraft } from '../domain/drafts.js';
import { marketAnswer } from '../domain/assistant.js';
import { AppError } from '../domain/common.js';
import { marketPage, productPage, profilePage, reservationPage, searchPage, stallPage } from './citizen.js';
import { vendorPage, vendorProductsPage } from './vendor.js';
import { linePage } from './line.js';
import { getSession, nextPage, setDemoSession, verifyForm } from './session.js';
import { escape as e, layout, readForm, redirect, sendHtml } from './html.js';

const staticFiles = new Map([
  ['/styles.css', 'text/css; charset=utf-8'],
  ['/interactions.js', 'text/javascript; charset=utf-8'],
  ['/weights.js', 'text/javascript; charset=utf-8'],
  ['/brand/logo.png', 'image/png'],
  ['/brand/market-mayor.png', 'image/png'],
  ['/brand/stamp.png', 'image/png'],
]);

function listStalls(db) {
  return db.all('SELECT * FROM stalls ORDER BY rowid');
}

function getLineScreen(db, mode, actor, next, question, answer) {
  let notifications = [];
  if (actor) {
    notifications = db.all(
      'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, reservation_id DESC, rowid DESC LIMIT 20',
      actor.id,
    );
  }
  return linePage({ mode, actor, stalls: listStalls(db), notifications, next, question, answer });
}

function sendImage(db, res, id, vendor) {
  // 只有已發布照片可公開讀取。未發布的照片仍需是該攤位的頭家。
  const photo = db.get(
    `SELECT d.photo, d.photo_type, d.status, d.vendor_id, s.owner_id FROM product_drafts d
      JOIN products p ON p.id = d.product_id JOIN stalls s ON s.id = p.stall_id
      WHERE d.id = ? AND d.photo IS NOT NULL`,
    id,
  );
  if (!photo) throw new AppError(404, '找不到照片。');
  if (photo.status !== 'published' && (photo.vendor_id !== vendor?.id || photo.owner_id !== vendor?.id)) {
    throw new AppError(404, '找不到照片。');
  }
  res.writeHead(200, { 'Content-Type': photo.photo_type });
  res.end(photo.photo);
}

function showVendor(db, res, url, vendor) {
  const stall = db.get('SELECT * FROM stalls WHERE owner_id = ?', vendor.id);
  if (!stall) throw new AppError(403, '沒有可管理的攤位。');
  if (url.pathname === '/vendor') {
    return sendHtml(res, 200, vendorPage(stall, listOrders(db, vendor), vendor, url.searchParams.get('tab')));
  }
  const products = db.all('SELECT * FROM products WHERE stall_id = ? ORDER BY rowid', stall.id);
  const selected = products.find((product) => product.id === url.searchParams.get('product')) ?? products[0];
  const drafts = db.all(
    `SELECT d.id, d.price_twd, d.base_grams, d.available, d.source, d.created_at, d.photo IS NOT NULL AS has_photo,
        p.name, p.price_twd AS current_price, p.base_grams AS current_base, p.available AS current_available
      FROM product_drafts d JOIN products p ON p.id = d.product_id
      WHERE p.stall_id = ? AND d.vendor_id = ? AND d.status = 'pending' ORDER BY d.id DESC`,
    stall.id, vendor.id,
  );
  return sendHtml(res, 200, vendorProductsPage(stall, products, drafts, vendor, selected, url.searchParams.has('published')));
}

async function getPage(db, res, url, citizen, vendor, now) {
  const path = url.pathname;
  if (staticFiles.has(path)) {
    // 明確列出所有公開資源。研究文件、設定檔與資料庫都不在這個清單。
    const bytes = await readFile(new URL('../../public' + path, import.meta.url));
    res.writeHead(200, { 'Content-Type': staticFiles.get(path), 'Cache-Control': 'public, max-age=300' });
    return res.end(bytes);
  }
  if (path === '/') return redirect(res, '/market');
  if (path === '/market' || path === '/stalls') {
    let category = url.searchParams.get('category') ?? '';
    if (!['肉攤', '菜攤', '熟食'].includes(category)) category = '';
    return sendHtml(res, 200, marketPage(listStalls(db), category, path === '/market'));
  }
  if (path === '/search') return sendHtml(res, 200, searchPage(db, (url.searchParams.get('q') ?? '').slice(0, 60)));

  const stall = /^\/stalls\/([a-z-]+)$/.exec(path);
  if (stall) return sendHtml(res, 200, stallPage(db, stall[1]));

  const item = /^\/products\/([a-z-]+)$/.exec(path);
  if (item) {
    const product = findProduct(db, item[1]);
    const slots = pickupOptions(db, product.stall_id, now);
    return sendHtml(res, 200, productPage(product, slots, citizen));
  }

  const media = /^\/media\/(\d{1,12})$/.exec(path);
  if (media) return sendImage(db, res, Number(media[1]), vendor);

  if (path === '/demo/line') {
    let mode = 'citizen';
    let actor = citizen;
    if (url.searchParams.get('mode') === 'vendor') {
      mode = 'vendor';
      actor = vendor;
    }
    const next = nextPage(url.searchParams.get('next'), mode);
    return sendHtml(res, 200, getLineScreen(db, mode, actor, next));
  }

  if (path === '/reservations' || path === '/profile') {
    if (!citizen) return redirect(res, '/demo/line?next=' + path);
    if (path === '/reservations') {
      return sendHtml(res, 200, reservationPage(listOrders(db, citizen), citizen, url.searchParams.get('created')));
    }
    const stamps = db.all(
      'SELECT s.name, t.created_at FROM stamps t JOIN stalls s ON s.id = t.stall_id WHERE t.citizen_id = ?',
      citizen.id,
    );
    const visits = db.get('SELECT count(*) AS total FROM visits WHERE citizen_id = ?', citizen.id).total;
    const total = db.get('SELECT count(*) AS total FROM stalls').total;
    return sendHtml(res, 200, profilePage(stamps, visits, total));
  }

  if (path === '/vendor' || path === '/vendor/products') {
    if (!vendor) return redirect(res, '/demo/line?mode=vendor&next=' + path);
    return showVendor(db, res, url, vendor);
  }
  throw new AppError(404, '找不到這個頁面。');
}

const actionTabs = { accept: 'working', reject: 'history', prepare: 'working', ready: 'pickup', complete: 'history' };

async function postForm(db, req, res, url, citizen, vendor, now) {
  const path = url.pathname;
  const { fields, photo } = await readForm(req);

  if (path === '/demo/session') {
    const actor = setDemoSession(db, req, res, fields.account ?? '', now);
    return redirect(res, nextPage(fields.next, actor.role));
  }
  if (path === '/demo/line') {
    const question = (fields.question ?? '').trim().slice(0, 120);
    const answer = marketAnswer(db, question);
    return sendHtml(res, 200, getLineScreen(db, 'citizen', citizen, nextPage(fields.next, 'citizen'), question, answer));
  }
  if (path === '/reservations') {
    verifyForm(citizen, 'citizen', fields.csrf);
    const id = submitReservation(db, citizen, fields, now);
    return redirect(res, '/reservations?created=' + id + '#order-' + id);
  }
  const cancel = /^\/reservations\/(\d{1,12})\/cancel$/.exec(path);
  if (cancel) {
    verifyForm(citizen, 'citizen', fields.csrf);
    changeOrder(db, citizen, Number(cancel[1]), 'cancel', fields, now);
    return redirect(res, '/reservations');
  }

  const order = /^\/vendor\/orders\/(\d{1,12})\/(accept|reject|prepare|ready|complete)$/.exec(path);
  if (order) {
    verifyForm(vendor, 'vendor', fields.csrf);
    changeOrder(db, vendor, Number(order[1]), order[2], fields, now);
    return redirect(res, '/vendor?tab=' + actionTabs[order[2]] + '#order-' + order[1]);
  }
  if (path === '/vendor/rest') {
    verifyForm(vendor, 'vendor', fields.csrf);
    if (!['0', '1'].includes(fields.resting)) throw new AppError(422, '請確認攤位接單狀態。');
    db.run('UPDATE stalls SET resting = ? WHERE owner_id = ?', Number(fields.resting), vendor.id);
    return redirect(res, '/vendor');
  }
  if (path === '/vendor/drafts') {
    verifyForm(vendor, 'vendor', fields.csrf);
    saveDraft(db, vendor, fields, photo, now);
    return redirect(res, '/vendor/products?product=' + encodeURIComponent(fields.product));
  }
  const draft = /^\/vendor\/drafts\/(\d{1,12})\/(publish|discard)$/.exec(path);
  if (draft) {
    verifyForm(vendor, 'vendor', fields.csrf);
    updateDraft(db, vendor, Number(draft[1]), draft[2], now);
    if (draft[2] === 'publish') return redirect(res, '/vendor/products?published=1');
    return redirect(res, '/vendor/products');
  }
  throw new AppError(404, '找不到這個操作。');
}

export function createApp(db, { clock = () => new Date() } = {}) {
  return async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'");

    let path = '';
    try {
      // 用固定的解析基底，路由不信任使用者提供的 Host 或絕對 URL。
      const url = new URL(req.url, 'http://localhost');
      path = url.pathname;
      const now = clock();
      const citizen = getSession(db, req, 'citizen', now);
      const vendor = getSession(db, req, 'vendor', now);
      if (req.method === 'GET') return await getPage(db, res, url, citizen, vendor, now);
      if (req.method === 'POST') return await postForm(db, req, res, url, citizen, vendor, now);
      res.setHeader('Allow', 'GET, POST');
      throw new AppError(405, '這個頁面不支援該方法。');
    } catch (error) {
      let status = 500;
      let message = '現在無法完成這個動作，請稍後再試。';
      if (error instanceof AppError) {
        status = error.status;
        message = error.message;
      } else {
        console.error('無法處理請求', error.code ?? error.name);
      }
      let href = '/market';
      let isVendor = false;
      if (path.startsWith('/vendor')) {
        href = '/vendor';
        isVendor = true;
        if (path.includes('draft')) href = '/vendor/products';
      }
      return sendHtml(res, status, layout('操作提示', `<div class="page-head"><h1>${e(message)}</h1>
        <a class="button outline" href="${href}">回到操作頁</a></div>`, '', isVendor));
    }
  };
}
