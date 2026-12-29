// Render the static share card from the built app. Run node scripts/share-preview.mjs
// after npm run build when the landscape, logo, wording or theme changes.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const root=new URL('../',import.meta.url);
const browser=await chromium.launch({channel:'chrome',args:['--disable-gpu']});
try{
  const page=await browser.newPage({
    viewport:{width:1200,height:630},deviceScaleFactor:1,locale:'zh-TW',
    offline:true,serviceWorkers:'block',reducedMotion:'reduce'
  });
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
  await page.goto(new URL('index.html',root).href);
  await page.locator('html[data-ready=true]').waitFor();
  await page.locator('#see-original').click();
  await page.evaluate(async()=>{
    const artwork=document.querySelector('#preview');
    const logo=document.querySelector('#mark');
    const brand=document.querySelector('.brand h1');
    if(artwork.width!==1440||artwork.height!==900||!brand.contains(logo))throw Error('Expected the original sample and product mark');
    const style=(el,values)=>{Object.assign(el.style,values);return el};
    const line=(text,values)=>{
      const el=document.createElement('div');
      el.textContent=text;
      return style(el,values);
    };
    const card=style(document.createElement('main'),{
      display:'flex',position:'fixed',inset:'0',overflow:'hidden',zIndex:'100',
      color:'var(--cl-text)',background:'var(--cl-paper)'
    });
    // The card already displays the category in its own headline.
    brand.querySelector('[data-t="studio"]').remove();
    style(brand,{display:'flex',alignItems:'center',gap:'15px',fontSize:'48px',lineHeight:'1.1'});
    style(logo,{width:'58px',height:'58px'});
    const copy=style(document.createElement('section'),{
      display:'flex',flexDirection:'column',justifyContent:'center',
      paddingLeft:'66px',width:'548px',flexShrink:'0',whiteSpace:'nowrap'
    });
    copy.append(brand,
      line('離線圖片工具箱',{marginTop:'58px',fontSize:'58px',lineHeight:'1.3',fontWeight:'700'}),
      line('批次轉檔、繪圖與文字辨識',{marginTop:'18px',fontSize:'30px',fontWeight:'600',color:'var(--cl-primary-dark)'})
    );
    style(artwork,{width:'auto',minWidth:'0',height:'100%',objectFit:'cover',
      objectPosition:'60% center',borderRadius:'0',boxShadow:'none'});
    card.append(copy,artwork);
    document.body.append(card);
    await document.fonts.ready;
    if(copy.scrollWidth>copy.clientWidth||artwork.getBoundingClientRect().right!==innerWidth)throw Error('Unexpected share layout');
  });
  const image=await page.screenshot({type:'png'});
  assert.deepEqual(errors,[]);
  assert.equal(image.readUInt32BE(16),1200);
  assert.equal(image.readUInt32BE(20),630);
  await writeFile(new URL('assets/share.png',root),image);
  console.log('assets/share.png 1200 × 630',image.length,'bytes');
}finally{
  await browser.close();
}
