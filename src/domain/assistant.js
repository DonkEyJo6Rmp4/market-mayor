import { estimatePrice } from '../../public/weights.js';
import { unitLabel } from './common.js';

export function marketAnswer(db, question) {
  const products = db.all(
    `SELECT p.*, s.name AS stall_name, s.location, s.resting FROM products p JOIN stalls s ON s.id = p.stall_id
      ORDER BY length(p.name) DESC`,
  );
  return answerFromProducts(products, question);
}

export function answerFromProducts(products, question) {
  const message = question.normalize('NFKC').trim().slice(0, 160);
  for (const product of products) {
    if (!message.includes(product.name)) continue;
    const price = estimatePrice(product.portion_grams, product.price_twd, product.base_grams);
    const info = product.stall_name + '・' + product.location + '。頭家標價 $' +
      product.price_twd + '／' + unitLabel(product.base_grams) + '，' + product.portion_grams + 'g 約 $' + price + '。';
    if (!product.available || product.resting) return info + '目前暫停預約。';
    return info + '可以點下方「攤位資訊」，再挑份量和取貨時間。';
  }
  if (/台斤|公斤|公克/.test(message)) {
    return '一台斤是 600g，一公斤是 1,000g。你可以在品項頁切換單位，看看想買的份量大約多少錢。';
  }
  return '籃仔目前能查 Demo 品項的價格和份量。試試「五花肉多少錢？」或點下方「攤位資訊」。';
}
