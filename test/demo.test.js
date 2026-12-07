import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { estimatePrice, fromGrams, toGrams } from '../public/weights.js';
import { openDatabase } from '../src/db/database.js';
import { createApp } from '../src/web/app.js';

const date = new Date('2026-12-07T01:00:00Z');

function harness(t, filename = ':memory:') {
  const db = openDatabase(filename, date);
  t.after(() => db.close());
  const app = createApp(db, { clock: () => date });

  function client() {
    let cookie = '';
    // 直接走正式請求處理器，讓測試可在禁止開 TCP 監聽埠的環境執行。
    async function request(path, form, extraHeaders = {}) {
      let body = null;
      let contentType = '';
      if (form instanceof FormData) {
        const multipart = new Response(form);
        body = Buffer.from(await multipart.arrayBuffer());
        contentType = multipart.headers.get('content-type');
      } else if (form) {
        body = Buffer.from(new URLSearchParams(form).toString());
        contentType = 'application/x-www-form-urlencoded';
      }
      const req = Readable.from(body ? [body] : []);
      Object.assign(req, {
        url: path,
        method: body ? 'POST' : 'GET',
        socket: {},
        headers: { host: 'localhost:3100', cookie, 'content-type': contentType, ...extraHeaders },
      });
      const result = { status: 0, headers: {}, text: '' };
      const res = {
        setHeader(key, value) { result.headers[key.toLowerCase()] = value; },
        writeHead(status, headers) {
          result.status = status;
          for (const [key, value] of Object.entries(headers)) this.setHeader(key, value);
        },
        end(value = '') { result.text = Buffer.from(value).toString('utf8'); },
      };
      await app(req, res);
      if (result.headers['set-cookie']) cookie = result.headers['set-cookie'].split(';')[0];
      return result;
    }

    async function login(account, next) {
      const response = await request('/demo/session', { account, next });
      assert.equal(response.status, 303);
      const page = await request(response.headers.location);
      assert.equal(page.status, 200);
      const csrf = /name="csrf" value="([^"]+)"/.exec(page.text)?.[1];
      return { csrf, page: page.text };
    }
    return { request, login };
  }
  return { db, client };
}

function bookingForm(actor, changes = {}) {
  return {
    csrf: actor.csrf,
    product: 'pork-belly',
    revision: '1',
    preparation: '切塊',
    amount: '0.5',
    unit: 'catty',
    slot: /<option value="(\d+)"/.exec(actor.page)[1],
    submission: randomUUID(),
    ...changes,
  };
}

test('克、台斤、公斤來回換算，三種計價基準都用相同四捨五入規則', () => {
  for (const grams of [1, 100, 299, 300, 601, 19999]) {
    for (const unit of ['g', 'catty', 'kg']) {
      assert.equal(toGrams(fromGrams(grams, unit), unit), grams);
    }
  }
  assert.equal(toGrams('0.5', 'catty'), toGrams('0.3', 'kg'));
  assert.equal(estimatePrice(300, 180, 600), 90);
  assert.equal(estimatePrice(250, 60, 1000), 15);
  assert.equal(estimatePrice(150, 35, 100), 53);
  assert.equal(toGrams('1e3', 'g'), null);
  assert.equal(toGrams('1', 'constructor'), null);
});

test('兩端從 LINE 入口進站後共用預約、備料、收件匣與市場章', async (t) => {
  const { db, client } = harness(t);
  const citizen = client();
  const head = client();
  const otherHead = client();
  const entry = await citizen.request('/demo/line');
  assert.match(entry.text, /LINE Rich Menu 模擬/);
  assert.match(entry.text, /href="\/reservations"/);
  assert.match((await citizen.request('/market')).text, /阿泉豬肉攤[\s\S]*青禾蔬菜攤[\s\S]*巷仔口滷味/);
  assert.match((await citizen.request('/search?q=三層肉')).text, /五花肉/);
  assert.match((await citizen.request('/demo/line', { question: '五花肉多少錢？' })).text, /300g 約 \$90/);

  const consumer = await citizen.login('demo-citizen', '/products/pork-belly');
  const vendor = await head.login('demo-pork', '/vendor/products');
  const otherVendor = await otherHead.login('demo-produce', '/vendor/products');
  const booking = bookingForm(consumer);
  const noSession = await client().request('/reservations', booking);
  assert.equal(noSession.status, 401);
  assert.equal((await citizen.request('/reservations', { ...booking, csrf: 'invalid' })).status, 403);

  const created = await citizen.request('/reservations', booking);
  assert.equal(created.status, 303);
  assert.equal((await citizen.request('/reservations', booking)).headers.location, created.headers.location);
  assert.match((await citizen.request('/reservations')).text, /待頭家確認/);
  assert.match((await head.request('/demo/line?mode=vendor')).text, /新預約 A001/);
  assert.match((await head.request('/vendor')).text, /五花肉.*300g.*切塊/);
  assert.doesNotMatch((await otherHead.request('/vendor')).text, /A001/);
  assert.equal((await otherHead.request('/vendor/orders/1/accept', { csrf: otherVendor.csrf })).status, 403);
  assert.equal((await head.request('/vendor/orders/1/ready', { csrf: vendor.csrf })).status, 409);

  for (const action of ['accept', 'prepare', 'ready']) {
    const result = await head.request('/vendor/orders/1/' + action, { csrf: vendor.csrf });
    assert.equal(result.status, 303);
    if (action === 'prepare') assert.match((await head.request('/vendor?tab=working')).text, /備料彙總[\s\S]*300g/);
  }
  assert.match((await citizen.request('/demo/line')).text, /A001・可取貨/);
  assert.match((await citizen.request('/reservations')).text, /到攤出示取貨憑證[\s\S]*<strong>A001<\/strong>/);
  const incorrect = await head.request('/vendor/orders/1/complete', { csrf: vendor.csrf, code: 'A002', actual: '320', paid: 'yes' });
  assert.equal(incorrect.status, 422);
  const pickup = { csrf: vendor.csrf, code: 'A001', actual: '320', paid: 'yes' };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    assert.equal((await head.request('/vendor/orders/1/complete', pickup)).status, 303);
  }
  assert.match((await citizen.request('/reservations')).text, /現場付款 \$96/);
  assert.match((await citizen.request('/profile')).text, /已解鎖 1／3 個攤位 ・ 到攤取貨 1 次/);
  assert.equal(db.get('SELECT count(*) AS total FROM reservation_events WHERE status = ?', 'completed').total, 1);
});

test('最後一個名額只能用一次，取消會釋放容量', async (t) => {
  const { db, client } = harness(t);
  const citizen = client();
  const actor = await citizen.login('demo-citizen', '/products/pork-belly');
  const form = bookingForm(actor);
  db.run('UPDATE pickup_slots SET capacity = 1 WHERE id = ?', Number(form.slot));
  const attempts = await Promise.all([
    citizen.request('/reservations', form),
    citizen.request('/reservations', { ...form, submission: randomUUID() }),
  ]);
  assert.deepEqual(attempts.map((result) => result.status).sort(), [303, 409]);
  assert.equal((await citizen.request('/reservations/1/cancel', { csrf: actor.csrf })).status, 303);
  assert.equal((await citizen.request('/reservations', { ...form, submission: randomUUID() })).status, 303);
});

test('頭家文字與照片草稿經確認才公開，舊單保持原價，舊草稿無法蓋掉新版本', async (t) => {
  const { db, client } = harness(t);
  const citizen = client();
  const vendor = client();
  const actor = await citizen.login('demo-citizen', '/products/pork-belly');
  const head = await vendor.login('demo-pork', '/vendor/products');
  assert.equal((await citizen.request('/reservations', bookingForm(actor))).status, 303);
  const edit = { csrf: head.csrf, product: 'pork-belly', revision: '1', price: '200', base: '600', available: '1' };
  const create = await vendor.request('/vendor/drafts', { ...edit, note: '五花肉 200 元/台斤' });
  assert.equal(create.status, 303);

  const imageForm = new FormData();
  for (const [key, value] of Object.entries({ ...edit, price: '220' })) imageForm.append(key, value);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=', 'base64');
  imageForm.append('photo', new Blob([png], { type: 'image/png' }), 'demo.png');
  assert.equal((await vendor.request('/vendor/drafts', imageForm)).status, 303);
  assert.equal((await citizen.request('/media/2')).status, 404);
  assert.equal((await vendor.request('/media/2')).headers['content-type'], 'image/png');
  assert.match((await citizen.request('/products/pork-belly')).text, /\$180 <small>/);

  assert.equal((await vendor.request('/vendor/drafts/2/publish', { csrf: head.csrf })).status, 303);
  assert.equal((await vendor.request('/vendor/drafts/1/publish', { csrf: head.csrf })).status, 409);
  assert.match((await citizen.request('/products/pork-belly')).text, /\$220 <small>/);
  assert.equal((await citizen.request('/media/2')).status, 200);
  assert.equal((await citizen.request('/reservations', bookingForm(actor))).status, 409);
  assert.equal(db.get('SELECT estimated_twd FROM reservations WHERE id = 1').estimated_twd, 90);
});

test('重啟仍保留已寫入的資料，且網頁只提供允許的公開資源', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'market-mayor-test-'));
  try {
    const path = join(directory, 'market.sqlite');
    const first = openDatabase(path, date);
    first.run('UPDATE stalls SET resting = 1 WHERE id = ?', 'pork');
    first.close();
    const second = openDatabase(path, date);
    try {
      assert.equal(second.get('SELECT resting FROM stalls WHERE id = ?', 'pork').resting, 1);
    } finally {
      second.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('拒絕未列入的靜態檔案與跨站表單', async (t) => {
  const visitor = harness(t).client();
  for (const path of ['/.env', '/.data/market.sqlite', '/src/db/schema.sql', '/research/file.pdf']) {
    assert.equal((await visitor.request(path)).status, 404);
  }
  assert.equal((await visitor.request('/styles.css')).status, 200);
  assert.equal((await visitor.request('/demo/session', { account: 'demo-pork' }, {
    origin: 'http://different.example',
  })).status, 403);
});
