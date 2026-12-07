import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { demoActor, demoSlots, newDemo } from '../src/pages/demo.js';
import { demoSubmit, demoView } from '../src/pages/routes.js';

const now = new Date('2026-12-07T01:00:00Z');
const route = (path) => new URL(path, 'https://example.invalid');

test('Pages 版兩個身分共用同一筆預約、草稿、通知及市場章', () => {
  const state = newDemo(now);
  const citizen = demoActor(state, 'demo-citizen');
  const vendor = demoActor(state, 'demo-pork');
  const both = { citizen, vendor };
  const view = (path) => demoView(state, route(path), both, now).html;
  const submit = (path, fields = {}, photo) => demoSubmit(state, path, both, fields, photo, now);

  assert.match(view('/'), /LINE Rich Menu 模擬/);
  assert.equal(demoView(state, route('/vendor/products'), { citizen }, now).redirect,
    '/demo/line?mode=vendor&next=/vendor/products');
  assert.match(view('/search?q=三層肉'), /五花肉/);
  const slot = demoSlots(state, 'pork', now)[0];
  const reservation = {
    product: 'pork-belly', amount: '0.5', unit: 'catty', revision: '1',
    slot: slot.id, preparation: '切塊', submission: randomUUID(),
  };
  assert.equal(submit('/reservations', reservation), '/reservations?created=1#order-1');
  assert.equal(submit('/reservations', reservation), '/reservations?created=1#order-1');
  assert.match(view('/vendor'), /A001/);
  assert.match(view('/demo/line?mode=vendor'), /新預約 A001/);
  const other = demoActor(state, 'demo-produce');
  assert.throws(() => demoSubmit(state, '/vendor/orders/1/accept', { citizen, vendor: other }, {}, null, now),
    { status: 403 });

  const edit = { product: 'pork-belly', revision: '1', note: '五花肉 220 元/台斤' };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=', 'base64');
  submit('/vendor/drafts', edit, { bytes: Uint8Array.from(png), type: 'image/png' });
  assert.match(view('/vendor/products'), /待確認的商品照片/);
  assert.doesNotMatch(view('/products/pork-belly'), /\/media\//);
  submit('/vendor/drafts/1/publish');
  assert.match(view('/products/pork-belly'), /\$220 <small>.*\/media\/1|\/media\/1[\s\S]*\$220 <small>/);
  assert.throws(() => submit('/reservations', { ...reservation, submission: randomUUID() }), { status: 409 });
  assert.match(view('/reservations'), /預估 \$90/);

  submit('/vendor/orders/1/accept');
  submit('/vendor/orders/1/prepare');
  assert.match(view('/vendor?tab=working'), /備料彙總[\s\S]*300g/);
  submit('/vendor/orders/1/ready');
  assert.match(view('/demo/line'), /A001・可取貨/);
  assert.match(view('/reservations'), /到攤出示取貨憑證[\s\S]*A001/);
  assert.throws(() => submit('/vendor/orders/1/complete', { code: 'A002', actual: '320', paid: 'yes' }),
    { status: 422 });
  const pickup = { code: 'A001', actual: '320', paid: 'yes' };
  submit('/vendor/orders/1/complete', pickup);
  submit('/vendor/orders/1/complete', pickup);
  assert.match(view('/reservations'), /現場付款 \$96/);
  assert.match(view('/profile'), /已解鎖 1／3 個攤位 ・ 到攤取貨 1 次/);
});

test('Pages 版時段額滿後可釋放名額，且另一個測試情境從乾淨資料開始', () => {
  const state = newDemo(now);
  const actors = { citizen: demoActor(state, 'demo-citizen') };
  const slot = demoSlots(state, 'produce', now)[0];
  const reserve = () => demoSubmit(state, '/reservations', actors, {
    product: 'bok-choy', amount: '0.25', unit: 'kg', revision: '1',
    slot: slot.id, preparation: '不處理', submission: randomUUID(),
  }, null, now);
  for (let i = 0; i < slot.capacity; i += 1) reserve();
  assert.throws(reserve, { status: 409 });
  demoSubmit(state, '/reservations/1/cancel', actors, {}, null, now);
  assert.match(reserve(), /created=4/);
  assert.equal(newDemo(now).orders.length, 0);
});
