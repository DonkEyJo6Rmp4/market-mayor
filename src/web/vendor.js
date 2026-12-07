import { orderCode, unitLabel } from '../domain/common.js';
import { orderStatuses, preparationTotals } from '../domain/reservations.js';
import { escape as e, formToken, hidden, layout, slotLabel, updated } from './html.js';

function orderAction(order, actor, action, label, style = 'primary') {
  return `<form action="/vendor/orders/${order.id}/${action}" method="post">
    ${formToken(actor)}<button class="button ${style}">${label}</button>
  </form>`;
}

function workCard(order, actor) {
  let controls = '';
  switch (order.status) {
    case 'pending':
      controls = orderAction(order, actor, 'accept', '確認接單') + orderAction(order, actor, 'reject', '婉拒', 'outline');
      break;
    case 'accepted':
      controls = orderAction(order, actor, 'prepare', '開始備料');
      break;
    case 'preparing':
      controls = orderAction(order, actor, 'ready', '備妥並通知市民');
      break;
    case 'ready':
      controls = `<form action="/vendor/orders/${order.id}/complete" method="post" class="fulfill"
        data-weight-form data-price="${order.price_twd}" data-base="${order.base_grams}">
        ${formToken(actor)}
        <div class="field-pair">
          <label>對照市民憑證<input name="code" maxlength="16" autocapitalize="characters" placeholder="取貨編號" required></label>
          <label>實際重量（g）<input name="actual" type="number" inputmode="numeric" min="1" max="20000" step="1" value="${order.grams}" required></label>
        </div>
        <p aria-live="polite">現場應收 <strong data-estimate>$${order.estimated_twd}</strong></p>
        <label class="check"><input type="checkbox" name="paid" value="yes" required>已和市民確認金額並收款</label>
        <button class="button primary">核銷取貨</button>
      </form>`;
      break;
    case 'completed':
      controls = `<p class="notice">實重 ${order.actual_grams}g ・ 已收 $${order.actual_twd}</p>`;
      break;
  }
  return `<article class="panel order" id="order-${order.id}">
    <div class="row"><h2>${orderCode(order.id)}</h2><span class="badge ${order.status}">${orderStatuses[order.status]}</span></div>
    <p class="meta">${slotLabel(order)}</p>
    <p><strong>${e(order.product_name)}</strong> ・ ${order.grams}g ・ ${e(order.preparation)}</p>
    <p>預估 $${order.estimated_twd} <span class="meta">（下單時 $${order.price_twd}／${unitLabel(order.base_grams)}）</span></p>
    <div class="actions">${controls}</div>
  </article>`;
}

export function vendorPage(stall, orders, actor, tab) {
  const groups = [
    ['new', '新預約', ['pending']],
    ['working', '備料', ['accepted', 'preparing']],
    ['pickup', '可取貨', ['ready']],
    ['history', '歷史', ['completed', 'rejected', 'cancelled']],
  ];
  const active = groups.find(([key]) => key === tab) ?? groups[0];
  const selected = orders.filter((order) => active[2].includes(order.status));
  const links = groups.map(([key, label, statuses]) => {
    let current = '';
    if (active[0] === key) current = ' aria-current="page"';
    const count = orders.filter((order) => statuses.includes(order.status)).length;
    return `<a href="/vendor?tab=${key}"${current}>${label} <small>${count}</small></a>`;
  }).join('');

  let summary = '';
  const totals = preparationTotals(orders);
  if (active[0] === 'working' && totals.length) {
    summary = `<section class="panel prep"><h2>備料彙總</h2><ul>${totals.map((group) =>
      `<li>${e(group.date)} ・ ${e(group.name)} ・ ${e(group.preparation)} <strong>${group.grams}g</strong>（${group.orders} 筆）</li>`).join('')}</ul></section>`;
  }

  let restLabel = '暫停接新單';
  let nextRestState = '1';
  if (stall.resting) {
    restLabel = '恢復接單';
    nextRestState = '0';
  }
  return layout('訂單管理', `<section class="page-head vendor-head">
    <div><p class="eyebrow">頭家工作台 ・ ${e(stall.name)}</p><h1>訂單管理</h1></div>
    <form method="post" action="/vendor/rest">${formToken(actor)}${hidden('resting', nextRestState)}
      <button class="button outline">${restLabel}</button></form>
  </section>
  <nav class="tabs work-tabs" aria-label="訂單進度">${links}</nav>${summary}
  <div class="stack">${selected.map((order) => workCard(order, actor)).join('') || '<p class="empty">這個階段還沒有預約。</p>'}</div>`, 'orders', true);
}

export function vendorProductsPage(stall, products, drafts, actor, selected, published) {
  const tabs = products.map((product) => {
    let current = '';
    if (selected.id === product.id) current = ' aria-current="page"';
    return `<a href="/vendor/products?product=${e(product.id)}"${current}>${e(product.name)}</a>`;
  }).join('');
  const bases = [100, 600, 1000].map((grams) => {
    let attribute = '';
    if (selected.base_grams === grams) attribute = ' selected';
    return `<option value="${grams}"${attribute}>${unitLabel(grams)}</option>`;
  }).join('');

  const sourceLabels = { text: '文字草稿', photo: '照片＋人工填寫', form: '表單草稿' };
  const queue = drafts.map((draft) => {
    let photo = '';
    if (draft.has_photo) photo = `<img class="draft-photo" src="/media/${draft.id}" alt="待確認的商品照片">`;
    let proposed = '供應中';
    if (!draft.available) proposed = '已售完';
    let current = '供應中';
    if (!draft.current_available) current = '已售完';
    return `<article class="panel"><h3>${e(draft.name)}</h3>
      <p class="meta">${sourceLabels[draft.source]} ・ ${updated(draft.created_at)}</p>${photo}
      <dl class="changes"><dt>目前公開</dt><dd>$${draft.current_price}／${unitLabel(draft.current_base)} ・ ${current}</dd>
      <dt>準備發布</dt><dd><strong>$${draft.price_twd}／${unitLabel(draft.base_grams)} ・ ${proposed}</strong></dd></dl>
      <div class="actions">
        <form method="post" action="/vendor/drafts/${draft.id}/publish">${formToken(actor)}<button class="button primary">確認發布</button></form>
        <form method="post" action="/vendor/drafts/${draft.id}/discard">${formToken(actor)}<button class="button outline">捨棄草稿</button></form>
      </div>
    </article>`;
  }).join('');
  let message = '';
  if (published) message = '<p class="notice" role="status">品項已發布，市民現在看得到更新內容。</p>';
  let availableSelected = '';
  let soldOutSelected = ' selected';
  if (selected.available) {
    availableSelected = ' selected';
    soldOutSelected = '';
  }

  return layout('更新品項', `<section class="page-head"><p class="eyebrow">頭家工作台 ・ ${e(stall.name)}</p><h1>更新品項</h1></section>
    ${message}<nav class="tabs work-tabs" aria-label="選擇品項">${tabs}</nav>
    <div class="product-layout">
      <form method="post" action="/vendor/drafts" enctype="multipart/form-data" class="panel stack">
        ${formToken(actor)}${hidden('product', selected.id)}${hidden('revision', selected.revision)}
        <h2>${e(selected.name)}</h2>
        <div class="field-pair">
          <label>標價（元）<input type="number" name="price" min="1" max="99999" step="1" value="${selected.price_twd}" required></label>
          <label>計價單位<select name="base">${bases}</select></label>
        </div>
        <label>供應狀態<select name="available">
          <option value="1"${availableSelected}>供應中</option>
          <option value="0"${soldOutSelected}>已售完</option>
        </select></label>
        <label>或用短句改價／改售完<input name="note" maxlength="120" placeholder="${e(selected.name)} 180 元/台斤"></label>
        <label>商品照片（選填，最大 2 MB）<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>
        <p class="meta">照片由頭家上傳，價格與供應狀態請自行核對。</p>
        <button class="button primary">儲存待確認草稿</button>
      </form>
      <section class="stack"><h2>待確認草稿</h2>${queue || '<p class="empty">草稿會在這裡等待確認發布。</p>'}</section>
    </div>`, 'products', true);
}
