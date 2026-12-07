// 瀏覽器與後端共用計價。各介面只換顯示單位，訂單一律以整數克儲存。
export const WEIGHT_UNITS = Object.freeze({
  g: Object.freeze({ grams: 1, label: '公克' }),
  catty: Object.freeze({ grams: 600, label: '台斤' }),
  kg: Object.freeze({ grams: 1000, label: '公斤' }),
});

export function toGrams(amount, unit) {
  if (!Object.hasOwn(WEIGHT_UNITS, unit)) return null;
  if (!/^(?:\d+(?:\.\d{1,6})?|\.\d{1,6})$/.test(String(amount).trim())) return null;

  const weight = Math.round(Number(amount) * WEIGHT_UNITS[unit].grams);
  if (weight < 1 || weight > 20_000) return null;
  return weight;
}

export function fromGrams(grams, unit) {
  const value = grams / WEIGHT_UNITS[unit].grams;
  // 六位小數足夠顯示循環小數換算，反算仍能得回同一個整數克。
  return Number(value.toFixed(6));
}

export function estimatePrice(grams, priceTwd, baseGrams) {
  return Math.round(grams * priceTwd / baseGrams);
}
