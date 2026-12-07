import { enableWeightForms } from '../../public/interactions.js';
import { AppError } from '../domain/common.js';
import { layout } from '../web/html.js';
import { demoActor, newDemo } from './demo.js';
import { demoSubmit, demoView, loginDestination } from './routes.js';
import { demoTransaction, openDemoStorage } from './storage.js';

// URL 用 hash 記住頁面。重新整理時 GitHub Pages 仍會載入同一個 index.html。
const namespace = window.location.pathname.replace(/index\.html$/, '').replace(/\/?$/, '/');
const sessionKey = 'market-mayor-identity:' + namespace;
let accounts = {};
try {
  accounts = JSON.parse(sessionStorage.getItem(sessionKey) ?? '{}') ?? {};
} catch {
  // 內建瀏覽器若限制 sessionStorage，仍可在這個分頁完成操作。
}

let db;
let live;
let chat = '';
let writing = false;
let renderCounter = 0;
let photos = [];

function actors(state) {
  return { citizen: demoActor(state, accounts.citizen), vendor: demoActor(state, accounts.vendor) };
}

function locationRoute() {
  const route = window.location.hash.slice(1);
  if (route.startsWith('/') && !route.startsWith('//')) return route;
  return '/demo/line';
}

function showError(error) {
  let text = '無法儲存或讀取示範資料。請確認瀏覽器允許此網站儲存資料，再重新整理。';
  if (error instanceof AppError) text = error.message;
  const notice = document.querySelector('#pages-error');
  notice.hidden = false;
  notice.textContent = text;
  notice.focus();
}

function addDemoControls(root) {
  // 這些控制僅出現在 Pages 版。測試者可快速切換角色並重開一輪。
  root.insertAdjacentHTML('afterbegin', `
    <aside class="pages-demo">
      <div><strong>公開操作測試版</strong><p>預約與照片保存在這個瀏覽器。同一裝置切換身分即可測試雙端流程。</p></div>
      <div class="actions"><a href="#/demo/line">市民入口</a><a href="#/demo/line?mode=vendor">頭家入口</a>
        <button class="chip" type="button" data-demo-refresh>更新畫面</button>
        <button class="chip" type="button" data-demo-reset>重設示範資料</button></div>
    </aside>
    <p id="pages-error" class="notice pages-error" role="alert" tabindex="-1" hidden></p>`);
}

function mount(html, state, route, scroll) {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.title = parsed.title;
  for (const old of photos) URL.revokeObjectURL(old);
  photos = [];
  for (const anchor of parsed.querySelectorAll('a[href^="/"]')) {
    anchor.setAttribute('href', '#' + anchor.getAttribute('href'));
  }
  for (const image of parsed.querySelectorAll('img[src^="/brand/"]')) {
    image.setAttribute('src', './public' + image.getAttribute('src'));
  }
  for (const image of parsed.querySelectorAll('img[src^="/media/"]')) {
    const id = Number(image.getAttribute('src').slice('/media/'.length));
    const draft = state.drafts.find((item) => item.id === id);
    if (!draft?.photo) {
      image.remove();
      continue;
    }
    const url = URL.createObjectURL(new Blob([draft.photo.bytes], { type: draft.photo.type }));
    photos.push(url);
    image.setAttribute('src', url);
  }

  document.body.replaceChildren(...parsed.body.childNodes);
  addDemoControls(document.querySelector('#main'));
  enableWeightForms();
  if (scroll) {
    const target = route.split('#')[1];
    const section = document.getElementById(target ?? '');
    if (section) section.scrollIntoView();
    else window.scrollTo(0, 0);
  }
}

async function render({ scroll = true } = {}) {
  const ticket = ++renderCounter;
  const now = new Date();
  const route = locationRoute();
  try {
    const state = await demoTransaction(db, now);
    if (ticket !== renderCounter) return;
    const result = demoView(state, new URL(route, window.location.origin), actors(state), now, chat);
    if (result.redirect) {
      history.replaceState(null, '', '#' + result.redirect);
      return render();
    }
    mount(result.html, state, route, scroll);
  } catch (error) {
    if (ticket !== renderCounter) return;
    if (error instanceof AppError && error.status === 404) {
      mount(layout('找不到頁面', '<div class="page-head"><h1>找不到頁面</h1><a href="/market">回市場</a></div>'),
        { drafts: [] }, route, scroll);
    }
    showError(error);
  }
}

function navigate(route) {
  if (locationRoute() !== route) history.pushState(null, '', '#' + route);
  return render();
}

async function submit(event) {
  const form = event.target;
  const path = form.getAttribute('action');
  if (!path?.startsWith('/')) return;
  event.preventDefault();
  if (writing || !db) return;
  writing = true;
  try {
    const data = new FormData(form);
    if (event.submitter?.name) data.append(event.submitter.name, event.submitter.value);
    const fields = Object.fromEntries([...data].filter(([, value]) => typeof value === 'string'));
    const now = new Date();
    if (form.method === 'get') {
      await navigate(path + '?' + new URLSearchParams(fields));
    } else if (path === '/demo/session') {
      const state = await demoTransaction(db, now);
      const actor = demoActor(state, fields.account);
      if (!actor) throw new AppError(422, '請選擇列表內的示範身分。');
      accounts[actor.role] = actor.id;
      try {
        sessionStorage.setItem(sessionKey, JSON.stringify(accounts));
      } catch {
        // 使用記憶體的身分繼續操作。
      }
      await navigate(loginDestination(fields.next ?? '', actor.role));
    } else if (path === '/demo/line') {
      chat = (fields.question ?? '').trim().slice(0, 120);
      await render({ scroll: false });
    } else {
      let photo;
      const file = data.get('photo');
      if (file instanceof File && file.size) {
        if (file.size > 2_000_000) throw new AppError(422, '請使用 2 MB 以下的圖片。');
        photo = { bytes: new Uint8Array(await file.arrayBuffer()), type: file.type };
      }
      const next = await demoTransaction(db, now, (state) => demoSubmit(state, path, actors(state), fields, photo, now));
      live?.postMessage('changed');
      await navigate(next);
    }
  } catch (error) {
    showError(error);
  } finally {
    writing = false;
  }
}

document.addEventListener('submit', submit);
document.addEventListener('click', async (event) => {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest('a[href="#main"]')) {
    event.preventDefault();
    const main = document.getElementById('main');
    main.tabIndex = -1;
    main.focus();
  }
  if (event.target.closest('[data-demo-refresh]') && !writing) await render({ scroll: false });
  if (!event.target.closest('[data-demo-reset]') || writing) return;
  if (!window.confirm('要清除這個瀏覽器的示範預約、印章、草稿與照片嗎？')) return;
  writing = true;
  try {
    const now = new Date();
    await demoTransaction(db, now, (state) => Object.assign(state, newDemo(now)));
    chat = '';
    live?.postMessage('changed');
    await navigate('/demo/line');
  } catch (error) {
    showError(error);
  } finally {
    writing = false;
  }
});
window.addEventListener('hashchange', () => { if (db) void render(); });

try {
  db = await openDemoStorage(window.indexedDB, namespace);
  // 首次進站即建立資料，初始標價的更新時間在重新整理後仍保持一致。
  await demoTransaction(db, new Date(), () => {});
  if ('BroadcastChannel' in window) {
    live = new BroadcastChannel(sessionKey);
    live.onmessage = () => {
      const path = locationRoute().split('?')[0].split('#')[0];
      // 只更新進度畫面，保留其他分頁正在填寫的預約或商品表單。
      const editing = document.activeElement?.matches('input, select, textarea');
      if (!editing && !writing && ['/reservations', '/vendor', '/profile'].includes(path)) void render({ scroll: false });
    };
  }
  await render();
} catch (error) {
  showError(error);
}
