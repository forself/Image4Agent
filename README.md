# Image4Agent

[線上使用](https://bricks4agent.japaneast.cloudapp.azure.com/Image4Agent/) · [離線 ZIP](https://github.com/forself/Image4Agent/releases/latest/download/Image4Agent.zip) · [SHA-256](https://github.com/forself/Image4Agent/releases/latest/download/Image4Agent.zip.sha256) · [Bricks4Agent 工具箱](https://bricks4agent.japaneast.cloudapp.azure.com/)

可離線使用的繁體中文圖片工具箱。使用 Bricks4Agent 元件，圖片經由瀏覽器本機解碼、編輯及匯出。介面不需要帳號、API 金鑰、外部圖庫或圖片伺服器。

## 開始使用

1. 完整解壓縮 `Image4Agent.zip`，保留 `assets` 子目錄。用新版 Chrome 或 Edge 開啟 [index.html](index.html)，不需安裝 Node.js。行動裝置若只用檔案管理器預覽 HTML，可能無法讀取同資料夾的腳本，請以支援本機網頁的瀏覽器開啟。
2. 可先用內建的「山湖日出」範例試做。按「加入圖片」多選圖片，或將圖片拖曳、貼上到網頁。第一批成功加入的圖片會自動取代範例。
3. 在圖片清單中選取一張，按「裁切」或「右轉 90°」。裁切支援自由比例、1:1、4:3、16:9、3:4。可拖曳角落、移動選區、輸入左上角與寬高像素。聚焦裁切框後，按方向鍵移 1 像素，搭配 Shift 移 10 像素。按「套用」完成。
4. 各圖保留自己的裁切與旋轉。「套用裁切與旋轉到全部」需確認，會使用同一組相對位置與寬高百分比及旋轉角度。不同長寬比的原圖可能需要個別微調。「還原此圖」只還原目前圖片的裁切與旋轉。
5. 選擇共用輸出設定，切換「原圖」與「輸出預覽」比較。畫布會配合螢幕縮放，尺寸與檔案大小來自實際編碼的結果。若檔案變大會顯示增加量。「重設」只還原共用輸出設定。
6. 可下載選取的圖片，或將全部圖片打包為 `Image4Agent-images.zip`。輸出檔名加上 `-edited`，遇到重名自動加編號。批次處理可取消。清空圖片或關閉分頁前請先下載所需結果。

## 格式與尺寸

| 輸出 | 畫質 | 透明區域 |
| --- | --- | --- |
| JPG | 1–100，預設 85 | 以白色填滿 |
| PNG | 無損重新編碼 | 保留 |
| WebP | 1–100，預設 85 | 保留 |

長寬以瀏覽器套用 EXIF 方向後為準。先裁切、旋轉，再調整尺寸及編碼。縮放時只取樣裁切範圍內的像素。可維持編輯後尺寸、指定寬或高、等比限制在最大寬高以內，或直接指定兩邊長度。等比模式預設不放大原圖，可勾選允許放大。自由縮放會嚴格採用指定尺寸，可能造成變形。尺寸欄請輸入正整數，輸入錯誤時須先修正才能匯出。

僅處理靜態 JPG、PNG、WebP。排除動畫 WebP 與 APNG。每張輸入上限 64 MiB，來源及輸出皆限制單邊 16,384 像素、總面積 3,200 萬像素。每批最多 100 張，輸入及編碼後檔案各限合計 512 MiB。實際可處理的大小取決於瀏覽器與裝置記憶體。遇到記憶體不足請分批處理。

## 資料與授權

沒有上傳、分析追蹤、遠端字型或持久化儲存。程式以內容安全政策限制網路連線。圖片重新編碼後不保留來源檔案的完整 EXIF 或原有色彩描述檔，請自行保存原檔。匯出產物仍包含沿用的檔名及可見的圖片內容。

原創程式與示範圖使用 [MIT](LICENSE)。元件、圖示、字型和建置工具見[中英文授權通知及原文](NOTICE.txt)。[Bricks4Agent](https://github.com/forself/Bricks4Agent/blob/4bedb0b9cd8443a9666b8565d7e87f34af1d1be8/LICENSE) 自有元件採 MIT，圖示與字型另依 Apache 2.0、OFL 1.1 授權。各份原文亦獨立保存於離線包的 `licenses/` 目錄。

## 開發與驗證

下列步驟只用於從原始碼重建或執行自動測試。離線 ZIP 已包含建置完成的網頁。

- 原始碼目錄與 Bricks4Agent 並列，固定提交 `4bedb0b9cd8443a9666b8565d7e87f34af1d1be8`。請使用 Node.js 22 以上及本機 Chrome、Edge。
- `npm ci` 安裝開發工具，`npm run build` 從元件庫公開入口產生瀏覽器程式與主題。瀏覽器只需讀取 HTML、一份 JS 及一份 CSS。
- `npm run verify` 對照 [bricks.lock.json](bricks.lock.json) 的元件與檔案清單，重建核對雜湊並檢查原始碼的元件與樣式規則。
- `npm run pack` 先驗證建置產物，再輸出 `dist/Image4Agent.zip` 及同名 SHA-256 檔，獨立解壓核對內容及 CRC。
- `npm run audit:licenses` 核對授權原文、元件、字型與雙語歸屬。通過測試後以 `npm run release:files` 同步可公開的下載檔。公開網站的入口參考 `scripts/web.mjs`，額外使用 SRI 與 CSP 驗證指令碼，避免影響直接開檔的離線版。
- `npm test` 重跑打包、瀏覽器編解碼、ZIP 互通、觸控、鍵盤及四組視窗的本機 HTTP 與離線 ZIP 操作測試。畫面截圖與載入數據輸出至 `output/playwright/`。

## English

Extract the complete ZIP and open `index.html` in a recent Chrome or Edge browser. No server, Node.js or internet connection is required at runtime. Try the built-in image, then choose, drop or paste static JPEG, PNG or WebP files. The first successful import replaces the sample.

Crop and rotate each image independently, or copy the relative crop and rotation to all files. Format, quality and dimensions apply to the entire batch. JPEG flattens transparency onto white. Download one image or a UTF-8 ZIP. Re-encoding does not preserve original metadata. The app does not upload or persist your files. Download results before closing the tab.

Limits are 100 images per batch, 64 MiB per input, 16,384 pixels per side, 32 megapixels per image and 512 MiB combined at each of input and output. Device limits may be lower. See [NOTICE.txt](NOTICE.txt) for third-party attributions and license texts.
