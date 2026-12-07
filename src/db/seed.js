// 攤名、位置、營業時間與價格皆為課堂示範資料。
export const demoStalls = [
  {
    id: 'pork',
    vendor: 'demo-pork',
    name: '阿泉豬肉攤',
    category: '肉攤',
    location: '室內 2F・28 號',
    hours: '07:00–12:30',
    description: '家常菜用的五花肉、梅花肉，預約可先選切法。',
    slots: ['09:30', '10:30', '11:30'],
    products: [
      ['pork-belly', '五花肉', '肥瘦相間，適合紅燒或做控肉。', '三層肉 豬五花', 180, 600, 300, ['原塊', '切塊', '切片']],
      ['pork-shoulder', '梅花肉', '肉質帶油花，適合煎烤或快炒。', '豬肩肉', 210, 600, 200, ['原塊', '切片', '切絲']],
    ],
  },
  {
    id: 'produce',
    vendor: 'demo-produce',
    name: '青禾蔬菜攤',
    category: '菜攤',
    location: '室內 1F・12 號',
    hours: '07:00–12:00',
    description: '按份選購家常青菜，買剛好一餐的量。',
    slots: ['09:00', '10:00', '11:00'],
    products: [
      ['bok-choy', '青江菜', '清炒或煮湯。一份約兩人配菜的量。', '小白菜', 60, 1000, 250, ['不處理']],
      ['cabbage', '高麗菜', '爽脆甘甜，適合清炒或加進湯裡。', '甘藍', 70, 1000, 300, ['不處理', '切半']],
    ],
  },
  {
    id: 'deli',
    vendor: 'demo-deli',
    name: '巷仔口滷味',
    category: '熟食',
    location: '外圍・07 號',
    hours: '08:30–13:00',
    description: '滷豆干、甜不辣，盛好一份就能帶回家加菜。',
    slots: ['10:00', '11:00', '12:00'],
    products: [
      ['tofu', '滷豆干', '滷汁入味，可請頭家先切成小塊。', '豆乾 豆干', 35, 100, 150, ['不處理', '切塊']],
      ['fish-cake', '滷甜不辣', '方便加菜的家常熟食。', '甜不辣', 40, 100, 150, ['不處理', '切片']],
    ],
  },
];

export function seed(db, now) {
  db.run('INSERT INTO users VALUES (?, ?, ?)', 'demo-citizen', '市民小禾', 'citizen');
  for (const stall of demoStalls) {
    db.run('INSERT INTO users VALUES (?, ?, ?)', stall.vendor, stall.name + '頭家', 'vendor');
    db.run(
      'INSERT INTO stalls (id, owner_id, name, category, location, hours, description) VALUES (?, ?, ?, ?, ?, ?, ?)',
      stall.id, stall.vendor, stall.name, stall.category, stall.location, stall.hours, stall.description,
    );

    for (const product of stall.products) {
      const [id, name, description, aliases, price, base, portion, preparations] = product;
      db.run(
        `INSERT INTO products
          (id, stall_id, name, description, aliases, price_twd, base_grams, portion_grams, preparations, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, stall.id, name, description, aliases, price, base, portion, JSON.stringify(preparations), now.toISOString(),
      );
    }
  }
}
