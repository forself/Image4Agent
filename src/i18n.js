import {Locale} from 'bricks';
Locale.register('zh-TW','studio',{
  studio:'圖片工具箱',private:'僅在本機處理',guide:'使用說明',skip:'跳至圖片工具箱',notices:'元件與授權',
  add:'加入圖片',drop:'或拖放、貼上圖片',release:'放開即可加入圖片',crop:'裁切',turn:'右轉 90°',revert:'還原此圖',
  original:'原圖',output:'輸出預覽',demo:'範例圖片',demoName:'山湖日出.png',file:'第 {i} / {n} 張',
  total:'圖片清單（{n}）',useAll:'套用裁切與旋轉到全部',clear:'清空',remove:'移除 {name}',select:'選取 {name}',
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
