import {Locale} from 'bricks';
Locale.register('zh-TW','studio',{
  artwork:'完整 100%',photos:'均衡 65%',docs:'柔和 35%',strength:'增強比例',ai:'影像工作室',cutout:'去背換底',enhance:'放大與降噪',compare:'原圖 ↔ 結果',restore:'還原來源',brush:'筆刷大小',soft:'邊緣柔化',edge:'收縮／擴張',tolerance:'容差',
  trim:'裁掉透明空白',browse:'檢視',erase:'擦除',recover:'保留',clearBrush:'重畫',chooseBg:'選擇底圖',bg:'背景',transparent:'透明背景',solid:'單色背景',blur:'模糊背景',photo:'圖片背景',pickColor:'移除的顏色',key:'顏色去背',model:'AI 去背',denoise:'降噪修復',twice:'放大 2×',four:'放大 4×',mild:'輕度',normal:'中度',strong:'強力',area:'只預覽局部，點圖選中心',
  local:'原圖 {w} × {h} px',waiting:'選擇並載入模型 ZIP，或使用顏色去背。',missing:'請先載入所選的模型 ZIP。',applyAI:'套用此圖',batchAI:'套用全部',aiRun:'產生預覽',applyAsk:'依目前設定處理清單內的每一張圖片？',applyDetail:'手動筆刷只套用在目前這張。處理完成後會保留各圖的原始檔供還原。',partial:'局部試算只供比較，取消勾選後可處理整張。',changed:'試算完成，可比較原圖和結果。',maskHint:'選擇擦除或保留後，在圖上拖曳。重畫會復原所有筆畫。',needBg:'請先選擇一張背景圖片。',emptyCut:'沒有可見的像素，請先調整遮罩。',overAI:'超過上限，請先裁切或改用較小倍率。放大與降噪上限為 1,600 萬像素。',failed:'圖片運算失敗，請縮小圖片再試。',aiBusy:'正在處理 {i} / {n}',large:'100% 顯示所選模型的完整結果。調低比例可保留更多原圖細節，模型不會改變。大圖與 4 倍放大可能需要數分鐘，建議先試算局部並核對文字與紋理。',order:'先套用裁切與旋轉，再處理影像。回主畫面設定調色、尺寸與匯出。透明背景請使用 PNG 或 WebP。',step5:'在影像工作室選用途、模型及運算模式。「自動」依模型與裝置選擇。「優先 WebGPU」會嘗試用顯示卡，失敗時改用 CPU。「僅 CPU」不載入顯示卡引擎。下載後保留完整模型 ZIP，按「載入模型 ZIP」選檔，產生預覽後套用。切換模型或運算模式會清除未套用的預覽與筆刷。更換模式後請重新載入模型。',studio:'圖片工具箱',private:'僅在本機處理',guide:'使用說明',skip:'跳至主要內容',notices:'元件與授權',
  add:'加入圖片',drop:'或拖放、貼上圖片',release:'放開即可加入圖片',crop:'裁切',turn:'右轉 90°',revert:'還原此圖',
  wipe:'滑動比較',divider:'原圖與輸出分界',outLabel:'輸出',preview:'檢視圖片', zoomIn:'放大檢視',zoomOut:'縮小檢視',
  actual:'100%',fitView:'符合畫面',expandView:'全螢幕檢視',closeView:'離開全螢幕',readOriginal:'正在讀取原圖…',
  hidePanel:'收合輸出設定',showPanel:'展開輸出設定',panelWidth:'調整輸出欄寬',thisOutput:'這張',
  original:'原圖',output:'輸出預覽',demo:'範例圖片',demoName:'山湖日出.png',file:'第 {i} / {n} 張',
  total:'圖片清單（{n}）',useAll:'套用裁切與旋轉到全部',clear:'清空',remove:'移除 {name}',select:'選取 {name}',
  advanced:'進階工具',tools:'工具',options:'設定',collapse:'收合',single:'單張',saveSingle:'下載單張圖片',saveFormat:'下載 {format}',archive:'全部 ZIP',paint:'繪圖',ocr:'文字辨識',tone:'調色',cut:'去背',
  settings:'輸出設定',reset:'重設',format:'檔案格式',quality:'壓縮品質',smaller:'檔案較小',clearer:'畫質較高',
  jpeg:'適合照片，透明區域會填白。',png:'無損編碼，保留透明背景。',webp:'適合網頁，支援透明背景。',
  resize:'圖片尺寸',same:'維持原尺寸',byWidth:'指定寬度，等比例縮放',byHeight:'指定高度，等比例縮放',fit:'限制最大寬高，等比例縮放',exact:'指定寬高，自由縮放',
  width:'寬度 (px)',height:'高度 (px)',allow:'允許放大較小的圖片',distort:'強制使用指定寬高，可能改變圖片比例。',shared:'格式、品質與尺寸會套用至所有圖片。',
  result:'這張圖片的輸出',pending:'處理中…',less:'減少 {n}%',more:'增加 {n}%',sameSize:'大小相近',err:'無法預覽',download:'下載圖片',saveOne:'只下載這張',saveAll:'下載全部 ZIP（{n}）',
  openError:'無法加入部分圖片',limit:'每次最多保留 100 張、合計 512 MiB。其餘圖片未加入。',noExport:'匯出失敗',previewError:'讀取預覽失敗，請重新加入圖片。',tooBig:'結果合計超過 512 MiB，請分批匯出。',working:'正在加入圖片',packing:'正在封裝 {n} 張圖片…',building:'正在製作 ZIP',progress:'第 {i} / {n} 張　{name}',cancel:'取消',close:'關閉',ok:'確定',complete:'已建立 {name}',stopped:'已取消',notReady:'正在更新預覽',enterSize:'請輸入 1 至 16,384 的整數。',done:'已套用至全部圖片',
  askClear:'清空圖片清單？',lose:'將移除所有圖片與這次的編輯設定。原始檔案不受影響。',askAll:'要套用至所有圖片嗎？',overwrite:'將以目前圖片的裁切位置、比例範圍與旋轉角度，取代其他圖片的個別編輯。不同寬高比的圖片可能需要微調。',confirm:'套用',
  free:'自由',cropHelp:'拖曳框內移動，拖曳四角調整大小，也可輸入像素。方向鍵可微調位置。',left:'左 (px)',top:'上 (px)',cw:'寬 (px)',ch:'高 (px)',full:'重設範圍',rect:'裁切範圍，寬 {w}，高 {h}',
  step1:'選擇「加入圖片」，或直接拖放、貼上圖片。第一張成功加入的圖片會取代範例。',step2:'在清單選取一張圖片，裁切或旋轉後可將變更套用至全部。選擇「原圖」可對照編輯前後。',step3:'設定共用的輸出格式、壓縮品質及尺寸。PNG 只提供無損編碼。預覽顯示實際輸出檔案的大小。',step4:'下載單張或打包全部圖片。重新編碼會捨棄原始拍攝資訊。關閉頁面前請下載需要的結果。',
  limits:'支援靜態 JPG、PNG、WebP。每張上限 64 MiB、長邊 16,384 像素、3,200 萬像素。最多 100 張，輸入與輸出各限 512 MiB。',safety:'圖片只在此分頁處理，不上傳或寫入網站儲存空間。離線使用時，請完整解壓縮並開啟 index.html。'
});
Locale.setLang('zh-TW');
export const t=(key,values)=>Locale.t('studio.'+key,values);
