# Image4Agent

[線上使用](https://bricks4agent.japaneast.cloudapp.azure.com/Image4Agent/) · [離線 ZIP](https://github.com/forself/Image4Agent/releases/latest/download/Image4Agent.zip) · [SHA-256](https://github.com/forself/Image4Agent/releases/latest/download/Image4Agent.zip.sha256) · [Bricks4Agent 工具箱](https://bricks4agent.japaneast.cloudapp.azure.com/)

可離線使用的繁體中文圖片工具箱。使用 Bricks4Agent 元件，圖片經由瀏覽器本機解碼、編輯及匯出。介面不需要帳號、API 金鑰、外部圖庫或圖片伺服器。

## 0.8.0 影像檢視與比較

- 在「滑動比較」中拖動分界線。左側為匯入時的原圖，右側為實際編碼的結果。分界線可用左右鍵微調、Page Up / Page Down 大幅移動，Home / End 顯示完整的其中一側。
- 比較會把原圖的裁切、旋轉、去背裁邊和尺寸對齊到輸出。繪圖中若移動圖層或改變構圖，會按畫布範圍比較。要看匯入的完整未裁切圖片，選「原圖」。
- 可用滑鼠滾輪、雙指或放大縮小按鈕，放大後拖曳平移。連點兩下切換 100% 與符合畫面。畫布有焦點時可按 + / −、方向鍵、1 及 0。100% 代表一個圖片像素對應一個 CSS 像素。右下角可將預覽展開至整個瀏覽器視窗，再按關閉或 Esc 返回。
- 電腦版可拖曳左、右欄間的分隔線，或用方向鍵調整。雙擊或按 Enter 重設。點箭頭收合輸出欄，下載按鈕會移到上方。一般模式僅在手動調整後儲存欄寬數字。儲存受限時仍可在分頁內調整。使用 [#private](index.html#private) 會略過欄寬偏好讀寫。
- 加入圖片後，主要動作改為下載單張或全部 ZIP。行動版底部會標出目前這張的輸出像素、容量和變化比例。工作室產生可套用的完整預覽時會突出「套用此圖」，處理中則突出取消。

## 鍵盤與預覽

- 先按 Tab，再按 Enter 直接前往主要內容。下一次 Tab 會選取「加入圖片」。跳轉保留網址中的 `#private`，敏感模式下繼續停用草稿自動儲存。
- 在預覽上方核對檔名與像素尺寸。切換原圖與輸出預覽時，尺寸跟著目前畫面更新。
- 使用鍵盤操作手機版底列時，會依畫面順序先選到單張下載，再選到全部 ZIP。下載後在底列上方確認檔名。桌機版會在工作區底部的授權連結旁顯示檔名。

## 手機與平板

- 由預覽下方直接繪圖、辨識文字、調色或去背。「工具」依繪圖與文字、修補與增強、調整與批次處理分組。
- 點底列「設定」修改輸出格式、品質與尺寸。再點一次、按收合或 Esc 返回，設定會保留。旋轉裝置也會沿用同一組設定。
- 直接按「下載」取得目前圖片。多張時選「單張」或「全部 ZIP」。處理中及尺寸錯誤時無法下載，避免匯出上一個版本。
- 分享預覽為專案內建山湖圖，不含使用者檔案。用 `node scripts/share-preview.mjs` 可重製，載入工具箱時不會下載此圖。

## 首次使用與離線開啟

完整解壓 [Image4Agent.zip](https://github.com/forself/Image4Agent/releases/latest/download/Image4Agent.zip)，保留所有子目錄，直接開啟 `index.html` 即可使用。首次開啟圖片工具箱只讀取 HTML、一份樣式及一份啟動程式。無須安裝軟體或啟動伺服器。

| 功能 | 何時讀取 |
| --- | --- |
| 轉檔、壓縮、批次下載及裁切 | 首頁就緒即可使用 |
| 繪圖、圖層及編輯器 | 首次進入工作區才讀取 `assets/drawing.js`，包含 `#draw` 直接入口 |
| 圖片 OCR、翻譯 | 實際執行辨識或翻譯才讀取 `assets/documents.js` 和選定的本機模型包 |
| 去背、放大及降噪 | 首次開啟相關工具才讀取 `assets/vision.js`。智慧修補或自動標記主體也會共用。手動快速修補不需載入 |
| WebGPU | 嘗試加速時另載入對應的引擎，無支援時保留 CPU 回退 |

以上三個功能程式隨離線 ZIP 提供。同一頁重開工具會沿用已載入的程式。若顯示載入失敗，請檢查網路或完整解壓的資料夾，修復後再按原按鈕即可重試。模型權重仍為選用的獨立下載包。

## 全螢幕繪圖工作區

點首頁「新增繪圖」或開啟[獨立繪圖入口](https://bricks4agent.japaneast.cloudapp.azure.com/Image4Agent/#draw)，立即開始一張 1200 × 800 透明畫布。解壓後可直接開啟 index.html，或在本機檔案網址末尾加上 #draw。要變更空白尺寸，請先到「專案」設定寬高並按「建立空白畫布」。新繪圖按「加入清單」會保留現有圖片。要編輯清單中的圖片，選擇「繪圖與圖層」，完成後按「套用圖片」。

- **工具與視角**　電腦左側可切換常用工具，右側設定屬性及圖層。手機的常用工具在下方，其他項目在「繪圖」頁，面板可收合。單指繪製，雙指平移、縮放、旋轉檢視。滑鼠滾輪縮放，中鍵拖曳或選擇「平移」。按「符合畫面」回正。視角不會改變匯出結果。
- **筆刷**　選圓頭、水彩、油畫、噴槍或粉筆，調整筆觸平滑、大小、透明度及感壓。筆壓取決於裝置和瀏覽器。手寫筆進入時暫停手指繪製，亦可勾選「僅用手寫筆繪圖」防誤觸，此時仍可用雙指操作視角。
- **向量繪圖**　用鋼筆點選節點，拖曳拉出貝茲曲線。按起點閉合，或按「完成路徑」。節點工具可移動錨點與控制柄、點線段插入節點、刪除節點及切換尖角或平滑。
- **SVG**　在「繪圖」頁的「路徑與節點」區匯入或匯出。支援基本圖形、線段、路徑、文字、群組變換及內嵌 PNG。匯入會放在目前畫布中央，大圖等比縮小。上限 64 MiB、256 層，每條路徑最多 4096 個節點。拒絕腳本、外部引用與不支援的進階定義。匯出保留可表達的向量物件，點陣、遮罩、剪裁和相依特效可轉為內嵌 PNG。請另存 .i4a 保留所有可編輯圖層。
- **選區**　矩形框選、自由套索或魔術棒選取連續色塊，再套用羽化、反向或取消選取。可限制筆刷、橡皮擦和填色範圍。魔術棒使用填色容差，OCR 使用外接矩形。
- **圖層效果**　在「圖層」新增漸層或展開「圖層效果」，調整線性或放射狀漸層、外框、投影與不透明度。上層勾「剪裁至下方圖層」後，僅在下層的可見範圍顯示。調整圖層用於調色。

以上功能均在瀏覽器內執行，無需模型、雲端連線或另裝軟體。大畫布、多個遮罩與效果會增加記憶體用量，建議定期另存專案。

### Drawing workspace

Use **新增繪圖** or open index.html#draw to start on a transparent canvas. Drawing adds a separate item to the queue. The desktop workspace has a left tool rail and a collapsible inspector. Touch users can pinch, pan and rotate the view with two fingers. Pressure and palm rejection depend on browser and stylus support. Choose from five brush tips, stabilize strokes, edit cubic Bézier nodes, feather a lasso or wand selection, or apply clipping, gradients, outlines and shadows. SVG import supports a safe subset. Export embeds raster images for masks and effects. Save .i4a for editable projects. No online resources or AI packs are required for drawing.

## 圖層編輯器

匯入圖片後開啟圖層編輯器，桌機用滑鼠或手寫筆，手機可在畫布上直接操作。套用後可沿用原有批次處理與匯出工具。如需下次接續編輯，請先下載專案。

1. **繪圖與圖層**　新增圖片、文字、形狀、調整圖層或透明繪圖層，可調整順序、群組、遮罩、混合模式與透明度。支援筆刷、仿製印章、馬賽克、局部模糊、格線、復原與重做。專案最多 256 層，大圖在行動裝置會耗用較多記憶體。
2. **辨識與翻譯**　可辨識整張、框選或批次。點選辨識框校對相應行，複製或匯出 TXT、JSON。保留行數即可轉成可編輯文字層，或修補並置換原文。中英、日英可雙向翻譯，中日互譯經英文中介。翻譯後請校對專有名詞與分行。
3. **物件移除**　先塗抹或以 U²-NetP、BiRefNet Lite 512 標記主體，再手動擦除或補選。快速修補免模型，智慧修補使用 Model4Agent Inpaint，依周圍紋理推測背景，無法還原被遮住的真實內容。修補結果可單獨隱藏。
4. **專案**　下載 .i4a 保留圖層。密碼留空會存成明文，填寫密碼後以 AES-GCM 加密，開啟前需輸入相同密碼。單檔上限 256 MiB。自動儲存預設關閉，啟用後共用此瀏覽器的一份草稿，可回到專案頁復原或刪除。建議先設定密碼再啟用。瀏覽器清除資料或變更檔案路徑後，草稿可能無法使用。敏感模式停用草稿與外部模型連結，不會刪除先前草稿。

### 模型按需下載

模型由 [Model4Agent](https://github.com/forself/Model4Agent/releases/tag/v1.8.0) 驗證並在本機執行。使用前下載所需 ZIP，直接選取原封裝，無須解壓或上傳。已下載 Pdf4Agent 的相同包可直接沿用。自動模式依模型、工作量及裝置選擇運算方式。支援 WebGPU 的引擎失敗時自動回 CPU，印刷 OCR 及量化翻譯預設使用 CPU。取消或驗證失敗不會繞過檢查。

- [印刷文字 Tesseract](https://github.com/forself/Model4Agent/releases/download/v1.8.0/Model4Agent-Tesseract.zip) 支援英、繁中及日文。
- [PP 手寫](https://github.com/forself/Pdf4Agent/releases/download/v1.7.0/Pdf4Agent-handwriting.zip) 適合先試繁中手寫。[GLM-OCR](https://github.com/forself/Pdf4Agent/releases/download/v1.8.0/Pdf4Agent-glm-ocr.zip) 約 740 MiB，下載和推論耗時較長，對記憶體要求較高。
- [中英日翻譯](https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/Pdf4Agent-translation.zip) 與 [Inpaint 智慧修補](https://github.com/forself/Model4Agent/releases/download/v1.8.0/Model4Agent-inpaint-1.8.0.zip) 可各自選用。

### Offline layer editor

Import an image and open the editor. Draw, group, mask or transform layers. Select a local model ZIP to recognize a region, review lines, translate between Traditional Chinese, English and Japanese, or create editable text layers. Chinese and Japanese use English as a pivot. Refine a brush or segmentation mask and fill it on a separate layer. Reconstructed details are estimates. Save a layered .i4a project with an optional password. Browser drafts are opt-in and disabled in sensitive mode. Keep an exported backup. No image upload or local server is required.

## 開始使用

1. 完整解壓縮 `Image4Agent.zip`，保留 `assets`、`vision` 與 `licenses` 等子目錄。用新版 Chrome 或 Edge 開啟 [index.html](index.html)，不需安裝 Node.js。行動裝置若只用檔案管理器預覽 HTML，可能無法讀取同資料夾的腳本，請以支援本機網頁的瀏覽器開啟。
2. 可先用內建的「山湖日出」範例試做。按「加入圖片」多選圖片，或將圖片拖曳、貼上到網頁。第一批成功加入的圖片會自動取代範例。
3. 在圖片清單中選取一張，按「裁切」或「右轉 90°」。裁切支援自由比例、1:1、4:3、16:9、3:4。可拖曳角落、移動選區、輸入左上角與寬高像素。聚焦裁切框後，按方向鍵移 1 像素，搭配 Shift 移 10 像素。按「套用」完成。
4. 各圖保留自己的裁切與旋轉。「套用裁切與旋轉到全部」需確認，會使用同一組相對位置與寬高百分比及旋轉角度。不同長寬比的原圖可能需要個別微調。「還原此圖」只還原目前圖片的裁切與旋轉。
5. 選擇共用輸出設定，切換「原圖」與「輸出預覽」比較。畫布會配合螢幕縮放，尺寸與檔案大小來自實際編碼的結果。若檔案變大會顯示增加量。「重設」只還原共用輸出設定。
6. 可下載選取的圖片，或將全部圖片打包為 `Image4Agent-images.zip`。輸出檔名加上 `-edited`，遇到重名自動加編號。批次處理可取消。清空圖片或關閉分頁前請先下載所需結果。

## 批次與進階工具

- 「調色與浮水印」可調整曝光、色溫、亮度、對比、飽和度及水平或垂直翻轉。文字或圖片浮水印可指定位置、大小、透明度與平鋪。
- 「容量、命名與 EXIF」可限制單張 JPG 或 WebP 大小。程式降低品質但保留指定尺寸，無法達標時會提示。PNG 請先關閉容量限制。命名以 `{name}` 或 `{n}` 為基礎，可加入 `{date}`（本機檔案修改日期）、前後綴與補零流水號。EXIF 頁可檢視部分拍攝欄位及是否含 GPS 標記。重新編碼不保留原 EXIF。
- 「拼接」可將多張輸出預覽水平、垂直或格狀排列，指定底色與間距。「分割」可均分、手動調整分割線或尋找貫穿圖片的白色與透明間隔。結果另存為 PNG 或多張 PNG 的 ZIP，最多 100 片。請先檢查自動偵測的線條。

## 影像工作室

1. 「去背換底」可直接用顏色去背，或選人像、物件模型。「人像去背」、「物件去背」及「放大與降噪」都可再選模型。請先選用途和型號，確認大小及說明。只需下載所需的模型包，**保留完整 ZIP**，在工作室按「載入模型 ZIP」。同一份檔案可在 [Model4Agent](https://bricks4agent.japaneast.cloudapp.azure.com/Model4Agent/#images) 試跑。各分頁在記憶體內獨立選檔。下載進度由瀏覽器顯示，選檔後有雜湊驗證與推論進度。取消推論後需重新載入模型。
2. 物件去背預設使用 **U²-NetP**，適合手機、快速預覽或批次處理。若背景和目標物難以分開，請改選 **BiRefNet Lite 512** 省記憶體版，載入它的 ZIP 再按「產生預覽」。這個版本用 512 × 512 推論，將遮罩還原到輸入圖片尺寸，比 U²-NetP 需要更多時間與記憶體。建議先試一張，裝置資源有限時可換回 U²-NetP。切換後舊的預覽會清除。
3. 先裁切、旋轉，再按「產生預覽」。可拖曳滑桿比較結果，使用擦除、保留、邊緣柔化與收縮／擴張修整遮罩，或替換為單色、模糊及自選背景。透明背景若原本選 JPG，套用時會切換成 PNG。筆刷僅修改目前這張，批次處理會分別建立遮罩。
4. waifu2x CUnet 偏重插畫，4× 由兩次 2× 完成。Swin-UNet Photo 使用照片專用權重，能原生放大 2× 或 4×。兩款都可選三級降噪。「完整、均衡、柔和」指定增強比例（100%、65%、35%），其餘保留原圖，可再用滑桿調整。切換模型後請載入對應的 ZIP 並重新預覽。先勾選局部試算並點圖定位，取消勾選後再產生整張預覽。請核對文字和細節，推論可能產生失真。大圖可能需要數分鐘，放大與降噪的成品上限為 1,600 萬像素。記憶體有限時請先裁切。
5. 選「套用此圖」或「套用全部」後才會變更清單。可按「還原來源」回到開啟的檔案，原檔始終不受影響。主畫面的共用尺寸、調色、浮水印及壓縮設定會再套用至處理結果。需要完整放大倍率時請選「維持原尺寸」。

### 選擇運算模式

在影像工作室先選模型和運算模式，再按「載入模型 ZIP」。推論後可查看實際引擎、載入與推論耗時，以及改用 CPU 的原因。切換模式會卸載模型並清除未套用的預覽和筆刷，請重新選取模型 ZIP。

- **自動（預設）**　依裝置和模型選擇引擎。MODNet 預設走 CPU。裝置回報記憶體不超過 4 GiB 時，BiRefNet Lite 512、PP-Matting、Swin-UNet Photo 也優先使用 CPU。
- **優先 WebGPU**　嘗試使用顯示卡。部分運算仍可能由 CPU 執行。WebGPU 不支援、啟動失敗、連線中斷、逾時或運算失敗時，會使用已驗證的原始 ZIP 改用 CPU 重試。取消操作或模型驗證失敗不會重試。
- **僅 CPU**　直接使用模型 ZIP 隨附的 WebAssembly 引擎。若整個工作階段只使用 CPU，就不需要讀取額外的顯示卡引擎。

七款影像模型共用相同的加速器。若同源 HTTP(S) 加速器腳本載入中斷，程式會等待 350 毫秒再以原網址及原 SRI 重試一次。兩次都失敗便切回 CPU。瀏覽器不會區分網路中斷、CSP 或 SRI 阻擋。開啟本機檔案、取消、逾時或內容雜湊驗證失敗都不會重試下載。面板會顯示重試狀態和切回 CPU 的階段。

首次嘗試加速時會從同站或解壓縮目錄按需讀取 `vision/accelerator.js`。引擎初始化和著色器編譯可能使單張處理較慢。WebGPU 通常需要更多記憶體，輸出像素也可能略有差異。BiRefNet Lite 512 遇到不支援半精度的顯示卡時會暫時轉為單精度，原始 ZIP 不變。裝置資源有限時先選「僅 CPU」並試做小圖。若作業系統直接關閉分頁，頁面無法自動重試。

### 模型下載

| 影像模型 | 主要用途 | 獨立 ZIP | 權重授權 |
| --- | --- | ---: | --- |
| MODNet INT8 | 輕量人像去背 | [21.0 MiB](https://github.com/forself/Model4Agent/releases/download/v1.3.0/Model4Agent-modnet-1.3.0.zip) | Apache-2.0 |
| PP-MattingV2 | 人像去背，優先考量速度 | [48.8 MiB](https://github.com/forself/Model4Agent/releases/download/v1.4.0/Model4Agent-ppmatting-v2-1.4.0.zip) | Apache-2.0 |
| PP-Matting | 人像去背，優先考量邊緣細節 | [108.5 MiB](https://github.com/forself/Model4Agent/releases/download/v1.4.0/Model4Agent-ppmatting-1.4.0.zip) | Apache-2.0 |
| U²-NetP | 物件去背，輕量預設 | [19.0 MiB](https://github.com/forself/Model4Agent/releases/download/v1.3.0/Model4Agent-u2netp-1.3.0.zip) | Apache-2.0 |
| BiRefNet Lite 512 | 物件去背，省記憶體版 | [104.5 MiB](https://github.com/forself/Model4Agent/releases/download/v1.5.0/Model4Agent-birefnet-lite-512-1.5.0.zip) | MIT |
| waifu2x CUnet | 插畫 2×、兩次 2× 放大與三級降噪 | [34.4 MiB](https://github.com/forself/Model4Agent/releases/download/v1.3.0/Model4Agent-waifu2x-1.3.0.zip) | MIT |
| Swin-UNet Photo | 照片原生 2×、4× 放大與三級降噪 | [104.8 MiB](https://github.com/forself/Model4Agent/releases/download/v1.4.0/Model4Agent-swin-photo-1.4.0.zip) | MIT |

原有七款 1.3.0、1.4.0 和 1.5.0 模型 ZIP 均可沿用，不需重新下載。PP-MattingV2 下載較小，PP-Matting 需要較多時間與記憶體。建議核對頭髮、衣物、配件及細小文字。以上容量含執行引擎與授權文件。影像包需要支援 WebAssembly SIMD、Web Crypto 和 Worker 的瀏覽器。使用 [index.html#private](index.html#private) 開啟時會隱藏模型下載連結。一般編輯不需要模型包。

## 格式與尺寸

| 輸出 | 畫質 | 透明區域 |
| --- | --- | --- |
| JPG | 1–100，預設 85 | 以白色填滿 |
| PNG | 無損重新編碼 | 保留 |
| WebP | 1–100，預設 85 | 保留 |

長寬以瀏覽器套用 EXIF 方向後為準。先裁切、旋轉，再調整尺寸及編碼。縮放時只取樣裁切範圍內的像素。可維持編輯後尺寸、指定寬或高、等比限制在最大寬高以內，或直接指定兩邊長度。等比模式預設不放大原圖，可勾選允許放大。自由縮放會嚴格採用指定尺寸，可能造成變形。尺寸欄請輸入正整數，輸入錯誤時須先修正才能匯出。

僅處理靜態 JPG、PNG、WebP。排除動畫 WebP 與 APNG。每張輸入上限 64 MiB，來源及輸出皆限制單邊 16,384 像素、總面積 3,200 萬像素。每批最多 100 張，輸入及編碼後檔案各限合計 512 MiB。實際可處理的大小取決於瀏覽器與裝置記憶體。遇到記憶體不足請分批處理。

## 資料與授權

不會自動上傳圖片、追蹤操作或使用遠端字型。只有主動啟用專案自動儲存時才會將草稿寫入此瀏覽器。程式以內容安全政策限制網路連線。圖片重新編碼後不保留來源檔案的完整 EXIF 或原有色彩描述檔，請自行保存原檔。匯出產物仍包含沿用的檔名及可見的圖片內容。

原創程式與示範圖使用 [MIT](LICENSE)。元件、圖示、字型和建置工具見[中英文授權通知及原文](NOTICE.txt)。[Bricks4Agent](https://github.com/forself/Bricks4Agent/blob/2bef9ef7704204e2c35806ceb61dc7a335a6a668/LICENSE) 自有元件採 MIT，圖示與字型另依 Apache 2.0、OFL 1.1 授權。Model4Agent 1.8.0 加速器含 ONNX Runtime Web 1.31.1（MIT）。BiRefNet 的運算圖調整保留原作者的 MIT 聲明。各份原文及相依通知亦獨立保存於離線包的 `licenses/` 目錄。

## 開發與驗證

下列步驟只用於從原始碼重建或執行自動測試。離線 ZIP 已包含建置完成的網頁。

- 原始碼目錄與 Bricks4Agent 並列，固定提交 `2bef9ef7704204e2c35806ceb61dc7a335a6a668`。請使用 Node.js 22 以上及本機 Chrome、Edge。
- `npm ci` 安裝開發工具，`npm run build` 從元件庫公開入口產生瀏覽器程式與主題。首頁啟動只需讀取 HTML、一份 JS 及一份 CSS。加速引擎獨立封裝，按需載入。
- `npm run test:viewport` 驗證比較分界、透明像素、旋轉、縮放、觸控、欄寬偏好、敏感模式、輸出與操作狀態。另可執行 `node tests/viewport.mjs --root 解壓後的資料夾 --parallel`。
- `npm run verify` 對照 [bricks.lock.json](bricks.lock.json) 的元件與檔案清單，重建核對雜湊並檢查原始碼的元件與樣式規則。
- `npm run pack` 先驗證建置產物，再輸出 `dist/Image4Agent.zip` 及同名 SHA-256 檔，獨立解壓核對內容及 CRC。
- `npm run audit:licenses` 核對授權原文、元件、字型與雙語歸屬。通過測試後以 `npm run release:files` 同步可公開的下載檔。公開網站的入口參考 `scripts/web.mjs`，額外使用 SRI 與 CSP 驗證指令碼，避免影響直接開檔的離線版。
- `npm run vendor:vision` 從相鄰的 Model4Agent 1.8.0 更新共用面板、影像程式、加速器和授權文件。來源提交與 SHA-256 記錄於 [sources.json](vendor/model4agent/sources.json)。一般建置直接驗證已納入版本管理的副本。執行 `node scripts/vendor-vision.mjs --upstream` 可以逐檔比對來源。
- `npm run test:web` 重新產生正式站檔案並測試完整性政策。`npm run test:tools` 包含進階工具、拼接分割和影像測試，需先在相鄰 Model4Agent 建立七個影像包。
- 更新文字引擎時從 Model4Agent 執行 `node image-docs/build.mjs --out ../Image4Agent/vendor/image-docs --accelerator ../Image4Agent/vision/ocr-accelerator.js` 及 `node inpaint/build.mjs --check --vendor`。本專案以 `node tests/layers.mjs`、`node tests/editor-ui.mjs`、`node tests/editor-docs.mjs`、`node tests/editor-repair.mjs` 檢查圖層與模型流程。整合測試需要相鄰的模型 ZIP。
- `npm run test:demand` 檢查首次載入、按需載入、重複開啟、缺檔復原及受控的完整性驗證失敗。
- `npm run test:resources` 會在本機測試七個模型的斷線重試與 CPU 回退，須在相鄰 Model4Agent 保留七份模型 ZIP，且測試機須支援硬體 WebGPU。
- `npm run test:modes` 使用 U²-NetP 實測預設自動、僅 CPU 和優先 WebGPU 三種模式、卸載與預覽失效。可加 `-- --cpu-device` 在停用 GPU 的瀏覽器中核對 CPU 重試結果，或加 `-- --require-gpu` 確認支援的測試機實際使用 WebGPU。支援 `--sri-local`、`--url` 與 `--root`。
- `npm run test:objects` 使用兩個物件模型 ZIP，在 1366、768、390 像素寬的視窗測試推論、模型切換、透明 PNG 匯出與還原。可在 `--` 後加 `--photo <本機測試圖>`（最長邊至多 1120 像素，主體和背景須清楚），以及 `--root <離線解壓目錄>`、`--sri-local` 或 `--url <正式站 HTTPS 網址>` 其中一項。平板及手機採瀏覽器觸控模擬。
- 繪圖核心檢查使用 `node tests/brush.mjs`、`node tests/vector.mjs`、`node tests/effects.mjs`。介面矩陣使用 `tests/drawing-ui.mjs`、`tests/brush-ui.mjs`、`tests/vector-ui.mjs`、`tests/effects-ui.mjs`，可指定 `--root` 為解壓目錄，或 `--url` 指向 HTTPS 正式站。行動裝置測試使用瀏覽器模擬觸控與手寫筆事件。
- `npm test` 重跑打包、瀏覽器編解碼、ZIP 互通、觸控、鍵盤及四組視窗的本機 HTTP 與離線 ZIP 操作測試。畫面截圖與載入數據輸出至 `output/playwright/`。

## English

Press Tab, Enter, then Tab to skip the header and focus Add images. The skip link preserves the private-mode URL fragment. The preview toolbar shows the active file and the pixel dimensions for the original or output view.

On narrow screens the bottom bar keeps download, tools and settings in reach. Select a single image or the full ZIP for a batch. Tap a panel's button again or press Escape to collapse it without losing changes. Drawing, OCR, color and cutout shortcuts sit below the preview. Link previews use the bundled landscape illustration, never a user's image.

The offline archive includes the complete app. Open `index.html` after extraction. The home page loads only HTML, CSS and the startup script. Drawing loads when the editor opens. OCR and translation load on first execution. The image AI tools share a separate module. The browser reuses these scripts until the page closes or reloads. If a file is missing, restore the extracted folder and retry. Optional AI model packs are separate.

Use the advanced controls to cap JPEG/WebP output size, adjust color, flip, watermark and rename in batches, inspect EXIF, join images or split a sheet into PNGs. For local image inference, download a model ZIP from the table above and load it **without extracting** in Image4Agent. Only the application ZIP needs extraction. Compare the preview, refine the mask, then apply and export. Choose MODNet, PP-MattingV2 or PP-Matting for portraits. For objects, start with the lightweight U²-NetP default. To try a different mask, select BiRefNet Lite 512 and load its separate ZIP. This memory-efficient variant runs at 512 × 512 and returns a full-size mask. It still requires more time and memory than U²-NetP. Test one image before processing a batch. CUnet enlarges 4× in two passes, while Swin-UNet Photo supports native 2× and 4×. Both offer three levels of denoising. The 100%, 65% and 35% controls blend the model output with the source. Choose a different model in the selector and load its ZIP to switch engines. All seven existing v1.3.0, v1.4.0 and v1.5.0 model ZIPs still work. Check small text, faces and borders for artifacts. Each pack includes its own runtime and license texts.

**Automatic acceleration** is the default in the image studio. Model4Agent chooses WebGPU or CPU by model and device. Auto keeps MODNet on CPU. It also keeps BiRefNet Lite 512, PP-Matting and Swin-UNet Photo on CPU on devices that report 4 GiB of memory or less. Prefer WebGPU (優先 WebGPU) tries GPU inference. Some operations still run on CPU. CPU only (僅 CPU) uses the verified ZIP runtime. Changing mode unloads the model and clears unapplied previews and brush edits.

All seven vision models use the same accelerator. A same-origin HTTP(S) script load error triggers one retry after 350 ms with the same URL, SRI and CSP. File URLs, timeouts, failed payload checks and cancellations never trigger a second request. The controls show whether a second request was made.

The panel shows the actual engine, timing and fallback reason. If WebGPU is unavailable, fails, times out or loses its device, the verified CPU engine takes over. Invalid model ZIPs and canceled operations do not trigger a retry. Keep the tab open. If the operating system terminates the tab, the app cannot retry. The accelerator loads on demand from `vision/accelerator.js`, bundled with Model4Agent 1.8.0 and ONNX Runtime Web 1.31.1 (MIT). Startup can take longer and GPU inference may use more memory. BiRefNet Lite 512 uses a temporary FP32 conversion on devices without shader-f16. Review the result for changes in edges or fine details.

Extract the complete ZIP, keeping `assets`, `vision` and `licenses`, and open `index.html` in a recent Chrome or Edge browser. No server, Node.js or internet connection is required at runtime. Try the built-in image, then choose, drop or paste static JPEG, PNG or WebP files. The first successful import replaces the sample.

Crop and rotate each image independently, or copy the relative crop and rotation to all files. Format, quality and dimensions apply to the entire batch. JPEG flattens transparency onto white. Download one image or a UTF-8 ZIP. Re-encoding does not preserve original metadata. The app does not upload or persist your files. Download results before closing the tab.

Limits are 100 images per batch, 64 MiB per input, 16,384 pixels per side, 32 megapixels per image and 512 MiB combined at each of input and output. Device limits may be lower. See [NOTICE.txt](NOTICE.txt) for third-party attributions and license texts.
