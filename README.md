# 菜市長 MARKET MAYOR

木柵市場課堂 Demo。市民和頭家從 LINE 模擬選單進入同一個網站，使用同一個資料庫完成預約取貨、備料、核銷與品項更新。可用性測試及正式 LINE 串接為後續工作。

## 啟動

需要 Node.js 24 以上。SQLite、HTTP 伺服器和測試工具都使用 Node.js 內建模組，無需安裝套件。請先進入含有 `package.json` 的專案根目錄。

```sh
npm start
```

啟動後開啟 [本機 LINE 示範入口](http://127.0.0.1:3100/demo/line)。開發時可以執行 `npm run dev`，修改伺服器程式後會自動重新啟動。

第一次啟動會在 `.data/market.sqlite` 建立示範資料。每份 Demo 資料庫包含一個共用市民帳戶與三個頭家帳戶。要開一場全新的 Demo，可用新的資料庫路徑保留原本紀錄，例如 `MM_DB_PATH=.data/class-demo.sqlite npm start`。可複製 `.env.example` 為 `.env` 調整位址、連接埠及資料庫路徑。

## 課堂示範

| 路徑 | 操作 |
| --- | --- |
| `/demo/line` | 市民入口。試問「五花肉多少錢」，點「攤位資訊」開網站，選擇市民 Demo 身分預約 |
| `/demo/line?mode=vendor` | 頭家入口。在另一視窗選阿泉豬肉攤，從「訂單管理」接單、開始備料、備妥 |
| `/reservations` | 市民重整查看可取貨憑證，向頭家出示預約編號 |
| `/vendor?tab=pickup` | 頭家核對編號、填實重、確認已收款，再完成核銷 |
| `/profile` | 市民查看市場章以及到攤次數 |
| `/vendor/products` | 頭家填表、用短句改價或附照片存草稿，核對舊值與新值後發布 |

價格與攤位是虛構資料。可在品項頁把同一份量切換成公克、台斤或公斤。一台斤等於 600g，一公斤等於 1,000g。

| 攤位 | 商品與標價範例 | 一份估價 |
| --- | --- | --- |
| 阿泉豬肉攤 | 五花肉 NT$180／台斤 | 300g 約 NT$90 |
| 青禾蔬菜攤 | 青江菜 NT$60／公斤 | 250g 約 NT$15 |
| 巷仔口滷味 | 滷豆干 NT$35／100g | 150g 約 NT$53 |

頭家文字草稿可試「五花肉 200 元/台斤」或「五花肉 賣完了」。照片可用 JPG、PNG、WebP，最大 2 MB。在草稿發布前只有所屬頭家可以看到照片。

## 目錄

| 路徑 | 用途 |
| --- | --- |
| `src/server.js` | 讀取本機設定並啟動伺服器 |
| `src/web/` | 請求路由、工作階段、表單及雙端頁面 |
| `src/domain/` | 目錄查詢、預約、頭家草稿、規則對話 |
| `src/db/` | 資料表、交易、三攤 Seed 資料 |
| `public/` | CSS、互動、雙端共用重量函式、已選用的品牌圖 |
| `test/` | 以網站路由與 SQLite 驗證兩個獨立身分的流程 |
| [實作計畫](docs/PLAN.md) | 研究依據、Demo 決策及完成範圍 |

## LINE 與資料範圍

本機 Rich Menu、通知、角色與菜籃仔回覆使用 Demo 模式。若要從實際 LINE 開網站，需先有組員可從手機連入的 HTTPS 測試網址，再把官方帳號的選單設定為 URI 動作。市民可接 `/market`、`/stalls`、`/reservations`、`/profile`；頭家可接 `/vendor`、`/vendor/products`。LINE 選單網址本身沒有身分權限。這版仍須選擇虛構 Demo 身分，正式身分驗證、推播與 OA 選單分配未串接。[LINE Rich Menu](https://developers.line.biz/en/docs/messaging-api/rich-menus-overview/) · [URI 動作](https://developers.line.biz/en/docs/messaging-api/actions/)。

請用虛構姓名及示意資料操作，並在隔離的課堂環境測試。SQLite 檔存有示範訂單、工作階段與上傳圖片，受 `.gitignore` 排除。正式應用須將 Demo 登入替換成已驗證的 LINE 身分與頭家綁定。研究報告留在上層專案，也列入上層的忽略規則。

## 驗證

```sh
npm test
```

測試覆蓋雙端訂單、時段容量、重量換算、改價快照、照片草稿權限、重複核銷與資料持久化。執行環境不允許開 TCP 監聽埠時，測試會直接執行正式網站的請求處理器。實際手機瀏覽器與 LINE 內建瀏覽器可依上面的路徑驗收。
