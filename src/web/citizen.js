import { estimatePrice, WEIGHT_UNITS } from '../../public/weights.js';
import { findStall, searchCatalog } from '../domain/catalog.js';
import { orderCode, unitLabel } from '../domain/common.js';
import { orderStatuses } from '../domain/reservations.js';
import { escape as e, formToken, hidden, layout, slotLabel, updated } from './html.js';

const categoryIllustrations = { 肉攤: '🥩', 菜攤: '🥬', 熟食: '🍢' };
const categoryClasses = { 肉攤: 'pork', 菜攤: 'produce', 熟食: 'deli' };

function publicStatus(item) {
  if (item.resting) return '<span class="badge muted">收攤休息</span>';
  if (item.available === 0) return '<span class="badge muted">已售完</span>';
  return '<span class="badge open">可預約</span>';
}

export function searchForm(query = '') {
  return `<form class="search" action="/search">
    <label class="sr-only" for="market-search">搜尋攤位或品項</label>
    <input id="market-search" name="q" type="search" value="${e(query)}" placeholder="搜尋五花肉、青江菜、滷豆干…" maxlength="60" required>
    <button class="button dark" type="submit">搜尋</button>
  </form>`;
}

function stallCard(stall) {
  return `<article class="stall-card">
    <div class="stall-art ${e(categoryClasses[stall.category])}">
      <span class="stall-category">${e(stall.category)}</span>
      <span class="food" aria-hidden="true">${categoryIllustrations[stall.category]}</span>
    </div>
    <div class="card-body">
      <div class="row"><h3><a href="/stalls/${e(stall.id)}">${e(stall.name)}</a></h3>${publicStatus(stall)}</div>
      <p class="meta">${e(stall.location)} ・ ${e(stall.hours)}</p>
      <p>${e(stall.description)}</p>
      <a class="text-link" href="/stalls/${e(stall.id)}">看今日品項</a>
    </div>
  </article>`;
}

export function marketPage(stalls, category, isHome) {
  const filtered = stalls.filter((stall) => !category || stall.category === category);
  const categories = [['', '全部'], ['肉攤', '肉攤'], ['菜攤', '菜攤'], ['熟食', '熟食']];
  let base = '/stalls';
  if (isHome) base = '/market';
  const tabs = categories.map(([key, title]) => {
    let selected = '';
    if (key === category) selected = ' aria-current="true"';
    return `<a${selected} href="${base}?category=${encodeURIComponent(key)}#stalls">${title}</a>`;
  }).join('');

  let top = `<div class="page-head"><p class="eyebrow">木柵市場</p><h1>逛攤位</h1>${searchForm()}</div>`;
  let section = 'stalls';
  if (isHome) {
    section = 'market';
    top = `<section class="hero">
      <div class="hero-text">
        <p class="eyebrow"><span class="dot"></span>木柵市場・課堂 Demo</p>
        <h1>今天，去市場買點什麼？</h1>
        <p>出門前看懂價格、挑好份量，約個方便的時間到攤取貨。</p>
        ${searchForm()}
      </div>
      <img class="hero-art" src="/brand/market-mayor.png" alt="菜籃仔和菜市長品牌標語" width="1180" height="565">
    </section>`;
  }

  return layout('逛木柵市場', `${top}
    <section id="stalls" class="section">
      <div class="section-head"><h2>市場攤位</h2><div class="tabs" aria-label="依類別篩選">${tabs}</div></div>
      <div class="grid stalls">${filtered.map(stallCard).join('')}</div>
    </section>
    <details class="map section">
      <summary>市場位置示意</summary>
      <p class="meta">這是 Demo 樓層示意。點選攤位可看品項與取貨位置。</p>
      <div class="map-grid">${stalls.map((stall) => `<a href="/stalls/${e(stall.id)}"><span>${e(stall.location)}</span><strong>${e(stall.name)}</strong></a>`).join('')}</div>
    </details>`, section);
}

export function productCard(product) {
  const cost = estimatePrice(product.portion_grams, product.price_twd, product.base_grams);
  return `<article class="product-card">
    <div class="row"><h3><a href="/products/${e(product.id)}">${e(product.name)}</a></h3>${publicStatus(product)}</div>
    <p class="meta">${e(product.stall_name ?? '')}</p>
    <p class="price">約 $${cost} <small>／一份 ${product.portion_grams}g</small></p>
    <p class="meta">頭家標價 $${product.price_twd}／${unitLabel(product.base_grams)} ・ ${updated(product.updated_at)} 更新</p>
    <a class="button outline" href="/products/${e(product.id)}">看份量與選項</a>
  </article>`;
}

export function stallPage(db, id) {
  const stall = findStall(db, id);
  const products = db.all('SELECT * FROM products WHERE stall_id = ? ORDER BY rowid', id);
  for (const product of products) product.resting = stall.resting;
  return renderStallPage(stall, products);
}

export function renderStallPage(stall, products) {
  return layout(stall.name, `
    <a class="back" href="/stalls">‹ 全部攤位</a>
    <section class="stall-intro">
      <div><p class="eyebrow">${e(stall.category)}・${e(stall.location)}</p><h1>${e(stall.name)}</h1>
        <p>${e(stall.description)}</p><p class="meta">${e(stall.hours)} ・ ${publicStatus(stall)}</p>
      </div>
      <div class="intro-food ${e(categoryClasses[stall.category])}" aria-hidden="true">${categoryIllustrations[stall.category]}</div>
    </section>
    <section class="section"><div class="section-head"><h2>今日品項</h2></div>
    <div class="grid products">${products.map(productCard).join('')}</div></section>
    <details class="map section"><summary>怎麼預約與取貨？</summary>
      <p>選好份量與處理方式，送出後等頭家確認。收到可取貨通知，再到 ${e(stall.location)} 出示憑證，秤重後現場付款。</p>
    </details>`, 'stalls');
}

export function searchPage(db, query) {
  const results = searchCatalog(db, query);
  return renderSearchPage(results, query);
}

export function renderSearchPage(results, query) {
  let content = '<div class="empty">找不到相符的攤位或品項。可以換個名稱，或<a href="/demo/line">問籃仔</a>。</div>';
  if (results.length) content = '<div class="grid products">' + results.map(productCard).join('') + '</div>';
  return layout('搜尋攤位或品項', `<section class="page-head"><h1>搜尋攤位或品項</h1>${searchForm(query)}</section>${content}`, 'stalls');
}

function weightChoices(product) {
  const portions = [...new Set([product.portion_grams, 300, 600, 1000])].sort((a, b) => a - b);
  return portions.map((grams) => `<button type="button" class="chip" data-grams="${grams}">${grams}g</button>`).join('');
}

export function productPage(product, slots, actor) {
  const options = slots.map((slot) => {
    let disabled = '';
    let remaining = ' ・ 剩 ' + slot.remaining + ' 個';
    if (slot.remaining <= 0) {
      disabled = ' disabled';
      remaining = ' ・ 額滿';
    }
    return `<option value="${slot.id}"${disabled}>${slotLabel(slot)}${remaining}</option>`;
  }).join('');
  const preparations = product.preparations.map((option) => `<option>${e(option)}</option>`).join('');
  const quantity = product.portion_grams;
  const initialPrice = estimatePrice(quantity, product.price_twd, product.base_grams);
  const unitOptions = Object.entries(WEIGHT_UNITS).map(([key, unit]) => `<option value="${key}">${unit.label}</option>`).join('');
  let action = '<button class="button primary" type="submit">送出預約</button>';
  let token = '';
  if (actor) token = formToken(actor);
  if (!actor) action = `<a class="button primary" href="/demo/line?next=/products/${e(product.id)}">使用市民 Demo 身分預約</a>`;
  if (!product.available || product.resting || !slots.some((slot) => slot.remaining > 0)) {
    action = '<p class="notice">這個品項目前沒有可預約的時段。</p>';
  }

  let artwork = `<div class="product-art ${e(categoryClasses[product.category])}"><span aria-hidden="true">${categoryIllustrations[product.category]}</span><small>品項示意</small></div>`;
  if (product.photo_id) artwork = `<img class="product-photo" src="/media/${product.photo_id}" alt="${e(product.name)}的 Demo 商品照片">`;

  return layout(product.name, `
    <a class="back" href="/stalls/${e(product.stall_id)}">‹ ${e(product.stall_name)}</a>
    <div class="product-layout">
      <section>${artwork}<p class="eyebrow">${e(product.stall_name)}・${e(product.location)}</p>
        <h1>${e(product.name)}</h1><p>${e(product.description)}</p>
        <p class="price">$${product.price_twd} <small>／${unitLabel(product.base_grams)}</small></p>
        <p class="meta">頭家標價 ・ ${updated(product.updated_at)} 更新</p>
      </section>
      <form class="panel weight-form" action="/reservations" method="post" data-weight-form
        data-price="${product.price_twd}" data-base="${product.base_grams}">
        ${token}${hidden('product', product.id)}${hidden('revision', product.revision)}${hidden('submission', globalThis.crypto.randomUUID())}
        <h2>挑份量與取貨時間</h2>
        <fieldset><legend>想買多少？</legend>
          <div class="chips">${weightChoices(product)}</div>
          <div class="field-pair">
            <label>重量<input type="number" inputmode="decimal" name="amount" min="0.001" step="any" value="${quantity}" required></label>
            <label>重量單位<select name="unit">${unitOptions}</select></label>
          </div>
          <p class="meta">1 台斤 = 600g ・ 1 公斤 = 1,000g</p>
        </fieldset>
        <div class="quote" aria-live="polite">
          <span>預估金額 <small data-weight-summary>${quantity}g</small></span>
          <strong data-estimate>約 $${initialPrice}</strong>
        </div>
        <details class="rates"><summary>換成每 100g、台斤、公斤看價格</summary>
          <ul class="rate-list">${[[100, '100g'], [600, '台斤'], [1000, '公斤']].map(([grams, label]) =>
            `<li>約 $${estimatePrice(grams, product.price_twd, product.base_grams)}／${label}</li>`).join('')}</ul>
        </details>
        <label>處理方式<select name="preparation">${preparations}</select></label>
        <label>取貨時段<select name="slot" required><option value="">請選時段</option>${options}</select></label>
        <p class="meta">到攤秤重後現場付款。頭家會先與你確認實際重量與金額。</p>
        ${action}
      </form>
    </div>`, 'stalls');
}

export function reservationPage(orders, actor, focus) {
  const list = orders.map((order) => {
    let extra = '';
    if (order.status === 'pending') {
      extra = `<form method="post" action="/reservations/${order.id}/cancel">${formToken(actor)}<button class="button outline">取消這筆預約</button></form>`;
    }
    if (order.status === 'ready') {
      extra = `<div class="ticket"><span>到攤出示取貨憑證</span><strong>${orderCode(order.id)}</strong><span>${e(order.location)}・現場付款</span></div>`;
    }
    if (order.status === 'completed') {
      extra = `<p class="notice">擱來喔！實重 ${order.actual_grams}g，現場付款 $${order.actual_twd}。<a href="/profile">查看市場章</a></p>`;
    }
    return `<article class="panel order" id="order-${order.id}">
      <div class="row"><h2>${e(order.stall_name)}</h2><span class="badge ${order.status}">${orderStatuses[order.status]}</span></div>
      <p class="meta">${orderCode(order.id)} ・ ${slotLabel(order)}</p>
      <p><strong>${e(order.product_name)}</strong> ・ ${order.grams}g ・ ${e(order.preparation)}</p>
      <p>預估 $${order.estimated_twd} <span class="meta">（下單時 $${order.price_twd}／${unitLabel(order.base_grams)}）</span></p>
      ${extra}
    </article>`;
  }).join('');
  let message = '';
  if (orders.some((order) => String(order.id) === focus)) message = '<p class="notice" role="status">預約已送出，請在這裡查看頭家回覆。</p>';
  return layout('我的預約', `<div class="page-head"><p class="eyebrow">市民服務</p><h1>我的預約</h1>
    <p>頭家備妥後，你可以在這裡出示取貨憑證。</p></div>${message}
    <div class="stack">${list || '<div class="empty">目前沒有預約。<a href="/stalls">先逛逛攤位</a></div>'}</div>`, 'reservations');
}

export function profilePage(stamps, visits, total) {
  return layout('市場章', `<div class="page-head"><p class="eyebrow">市民服務</p><h1>我的市場章</h1>
    <p>已解鎖 ${stamps.length}／${total} 個攤位 ・ 到攤取貨 ${visits} 次</p></div>
    <div class="grid stamps">${stamps.map((stamp) => `<article class="panel stamp">
      <img src="/brand/stamp.png" alt="已解鎖市場章"><h2>${e(stamp.name)}</h2>
      <p class="meta">${updated(stamp.created_at)} 解鎖</p></article>`).join('') ||
      '<p class="empty">第一次到攤取貨，就會解鎖這一攤的市場章。</p>'}</div>`, 'profile');
}
