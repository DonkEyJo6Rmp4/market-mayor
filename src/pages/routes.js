import { answerFromProducts } from '../domain/assistant.js';
import { AppError, requireRole } from '../domain/common.js';
import { marketPage, productPage, profilePage, renderSearchPage, renderStallPage, reservationPage } from '../web/citizen.js';
import { linePage } from '../web/line.js';
import { vendorPage, vendorProductsPage } from '../web/vendor.js';
import {
  addDraft, book, demoDrafts, demoOrders, demoProduct, demoSlots, demoStall, demoStamps,
  progressOrder, publicProduct, resolveDraft,
} from './demo.js';

const orderTabs = { accept: 'working', prepare: 'working', ready: 'pickup', complete: 'history', reject: 'history' };

export function loginDestination(candidate, role) {
  if (role === 'vendor') {
    if (candidate === '/vendor/products') return candidate;
    if (candidate === '/demo/line?mode=vendor') return candidate;
    return '/vendor';
  }
  if (/^\/products\/[a-z-]+$/.test(candidate)) return candidate;
  if (['/stalls', '/market', '/reservations', '/profile', '/demo/line'].includes(candidate)) return candidate;
  return '/market';
}

export function demoView(state, url, { citizen, vendor }, now, chat = '') {
  const path = url.pathname;
  const q = url.searchParams;
  if (path === '/' || path === '/demo/line') {
    let mode = 'citizen';
    let actor = citizen;
    if (q.get('mode') === 'vendor') {
      mode = 'vendor';
      actor = vendor;
    }
    const notifications = state.notifications.filter((item) => item.user_id === actor?.id).slice(-20).reverse();
    let question = '';
    let answer = '';
    if (mode === 'citizen' && chat) {
      question = chat;
      const products = state.products.map((product) => publicProduct(state, product));
      answer = answerFromProducts(products, question);
    }
    return { html: linePage({
      mode, actor, stalls: state.stalls, notifications, next: loginDestination(q.get('next') ?? '', mode), question, answer,
    }) };
  }
  if (path === '/market' || path === '/stalls') {
    let category = q.get('category');
    if (!['肉攤', '菜攤', '熟食'].includes(category)) category = '';
    return { html: marketPage(state.stalls, category, path === '/market') };
  }
  if (path === '/search') {
    const query = (q.get('q') ?? '').normalize('NFKC').trim().slice(0, 60);
    let results = [];
    if (query) {
      results = state.products.map((product) => publicProduct(state, product))
        .filter((item) => [item.name, item.aliases, item.stall_name, item.category].join(' ').includes(query))
        .sort((a, b) => b.available - a.available || a.name.localeCompare(b.name, 'zh-TW'));
    }
    return { html: renderSearchPage(results, query) };
  }

  const stall = /^\/stalls\/([a-z-]+)$/.exec(path);
  if (stall) {
    const value = demoStall(state, stall[1]);
    const products = state.products.filter((item) => item.stall_id === value.id).map((item) => publicProduct(state, item));
    return { html: renderStallPage(value, products) };
  }

  const item = /^\/products\/([a-z-]+)$/.exec(path);
  if (item) {
    const product = demoProduct(state, item[1]);
    return { html: productPage(product, demoSlots(state, product.stall_id, now), citizen) };
  }
  if (path === '/reservations' || path === '/profile') {
    if (!citizen) return { redirect: '/demo/line?next=' + path };
    if (path === '/reservations') {
      return { html: reservationPage(demoOrders(state, citizen), citizen, q.get('created')) };
    }
    const { stamps, count } = demoStamps(state, citizen);
    return { html: profilePage(stamps, count, state.stalls.length) };
  }
  if (path === '/vendor' || path === '/vendor/products') {
    if (!vendor) return { redirect: '/demo/line?mode=vendor&next=' + path };
    const stall = state.stalls.find((item) => item.owner_id === vendor.id);
    if (path === '/vendor') {
      return { html: vendorPage(stall, demoOrders(state, vendor), vendor, q.get('tab')) };
    }
    const products = state.products.filter((item) => item.stall_id === stall.id);
    const selected = products.find((item) => item.id === q.get('product')) ?? products[0];
    return { html: vendorProductsPage(stall, products, demoDrafts(state, vendor), vendor, selected, q.has('published')) };
  }
  throw new AppError(404, '找不到這個頁面。');
}

export function demoSubmit(state, path, { citizen, vendor }, fields, photo, now) {
  if (path === '/reservations') {
    const id = book(state, citizen, fields, now);
    return '/reservations?created=' + id + '#order-' + id;
  }
  const cancel = /^\/reservations\/(\d+)\/cancel$/.exec(path);
  if (cancel) {
    progressOrder(state, citizen, Number(cancel[1]), 'cancel', fields, now);
    return '/reservations';
  }
  const order = /^\/vendor\/orders\/(\d+)\/(accept|reject|prepare|ready|complete)$/.exec(path);
  if (order) {
    progressOrder(state, vendor, Number(order[1]), order[2], fields, now);
    return '/vendor?tab=' + orderTabs[order[2]] + '#order-' + order[1];
  }
  if (path === '/vendor/rest') {
    requireRole(vendor, 'vendor');
    if (!['0', '1'].includes(fields.resting)) throw new AppError(422, '請確認攤位接單狀態。');
    const stall = state.stalls.find((item) => item.owner_id === vendor.id);
    stall.resting = Number(fields.resting);
    return '/vendor';
  }
  if (path === '/vendor/drafts') {
    addDraft(state, vendor, fields, photo, now);
    return '/vendor/products?product=' + encodeURIComponent(fields.product);
  }
  const draft = /^\/vendor\/drafts\/(\d+)\/(publish|discard)$/.exec(path);
  if (draft) {
    resolveDraft(state, vendor, Number(draft[1]), draft[2], now);
    if (draft[2] === 'publish') return '/vendor/products?published=1';
    return '/vendor/products';
  }
  throw new AppError(404, '找不到這個操作。');
}
