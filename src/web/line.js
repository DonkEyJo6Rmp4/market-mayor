import { escape as e, hidden, layout, updated } from './html.js';

export const richMenus = Object.freeze({
  citizen: [['市場資訊', '/market'], ['攤位資訊', '/stalls'], ['預約取貨', '/reservations'], ['我的市場章', '/profile']],
  vendor: [['我的攤位', '/vendor'], ['更新品項價格', '/vendor/products'], ['訂單管理', '/vendor'], ['示範收件匣', '/demo/line?mode=vendor']],
});

export function linePage({ mode, actor, stalls, notifications, next, question = '', answer = '' }) {
  const vendor = mode === 'vendor';
  let title = '市民入口';
  let citizenCurrent = ' aria-current="page"';
  let vendorCurrent = '';
  let accounts = [{ id: 'demo-citizen', name: '以市民小禾進入' }];
  let welcome = '來逛市場吧！可以先問籃仔商品價格和份量，再從下面的選單開啟網站。';
  if (vendor) {
    title = '頭家入口';
    citizenCurrent = '';
    vendorCurrent = ' aria-current="page"';
    accounts = stalls.map((stall) => ({ id: stall.owner_id, name: stall.name }));
    welcome = '頭家好！請從下面的選單開啟網站查看訂單或更新品項。';
  }
  const buttons = accounts.map((account) => `<button class="button outline" name="account" value="${e(account.id)}">${e(account.name)}</button>`).join('');
  const menu = richMenus[mode].map(([label, href]) => `<a href="${href}">${label}</a>`).join('');
  let accountStatus = '';
  if (actor) accountStatus = `<p class="meta">目前身分：${e(actor.name)}</p>`;
  let exchange = '';
  if (answer) exchange = `<p class="bubble mine">${e(question)}</p><p class="bubble">${e(answer)}</p>`;
  let ask = '';
  if (!vendor) {
    ask = `<form class="search" action="/demo/line" method="post">
      ${hidden('next', next)}<label for="line-question" class="sr-only">想問籃仔什麼？</label>
      <input id="line-question" name="question" maxlength="120" placeholder="例如：五花肉多少錢？" required>
      <button class="button dark">送出</button>
    </form>`;
  }
  const inbox = notifications.map((item) => {
    let target = '/reservations';
    if (vendor) {
      target = '/vendor';
      if (item.status === 'cancelled') target += '?tab=history';
    }
    return `<li><a href="${target}#order-${item.reservation_id}">${e(item.message)}</a><small>${updated(item.created_at)}</small></li>`;
  }).join('');
  return layout('LINE 示範入口', `<div class="line-wrap">
    <section class="page-head"><p class="eyebrow">LINE Rich Menu 模擬</p><h1>${title}</h1>
      <div class="tabs"><a href="/demo/line"${citizenCurrent}>市民</a>
      <a href="/demo/line?mode=vendor"${vendorCurrent}>頭家</a></div>
    </section>
    <section class="chat">
      <div class="chat-head"><img src="/brand/stamp.png" alt=""><strong>菜籃仔</strong><span>Demo</span></div>
      <div class="bubbles"><p class="bubble">${welcome}</p>${exchange}</div>
      ${ask}
      <nav class="rich" aria-label="LINE 圖文選單">${menu}</nav>
    </section>
    <section class="panel stack line-accounts"><h2>示範身分</h2>${accountStatus}
      <form action="/demo/session" method="post" class="actions">${hidden('next', next)}${buttons}</form>
    </section>
    <section class="panel stack line-accounts"><h2>示範收件匣</h2>
      <ul class="inbox">${inbox || '<li>目前沒有新通知。</li>'}</ul>
    </section>
  </div>`, 'line', vendor);
}
