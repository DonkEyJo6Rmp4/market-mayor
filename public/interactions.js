import { estimatePrice, fromGrams, toGrams } from './weights.js';

// 使用者切換單位時保留最後一個有效的克重。手動輸入新數字才重新決定重量。
export function enableWeightForms(root = document) {
  for (const form of root.querySelectorAll('[data-weight-form]')) connectWeightForm(form);
}

function connectWeightForm(form) {
  const amount = form.elements.namedItem('amount') ?? form.elements.namedItem('actual');
  const unit = form.elements.namedItem('unit');
  const estimate = form.querySelector('[data-estimate]');
  const summary = form.querySelector('[data-weight-summary]');
  let grams = toGrams(amount.value, unit?.value ?? 'g');

  function paint() {
    let priceText = '請確認重量';
    let weightText = '';
    if (grams !== null) {
      const cost = estimatePrice(grams, Number(form.dataset.price), Number(form.dataset.base));
      priceText = '$' + cost;
      if (unit) priceText = '約 ' + priceText;
      weightText = grams + 'g';
    }
    estimate.textContent = priceText;
    if (summary) summary.textContent = weightText;
  }

  amount.addEventListener('input', () => {
    grams = toGrams(amount.value, unit?.value ?? 'g');
    paint();
  });
  unit?.addEventListener('change', () => {
    if (grams !== null) amount.value = String(fromGrams(grams, unit.value));
    paint();
  });
  for (const button of form.querySelectorAll('[data-grams]')) {
    button.addEventListener('click', () => {
      grams = Number(button.dataset.grams);
      amount.value = String(fromGrams(grams, unit.value));
      paint();
    });
  }
}

if (typeof document !== 'undefined') enableWeightForms();
