// Offline colour, detail and aspect-ratio sample. Pigments belong to the artwork.
const ink = {
  paper:'#fff6db', haze:'#f2dfbb', cloud:'#f0cba0', snow:'#fffbe8', ice:'#c2dedb',
  vermilion:'#e3472b', sunset:'#fb7641', shade:'#a02f23', flax:'#ffc174',
  silver:'#a5c2bc', fog:'#87b2b2', lake:'#62a6ac', jade:'#39828c',
  blue:'#377094', cobalt:'#20517a', deep:'#163e60', forest:'#155365',
  pine:'#0e3648', black:'#092331'
};

export function landscape(canvas) {
  const width = canvas.width = 1440, height = canvas.height = 900;
  const c = canvas.getContext('2d', {willReadFrequently:true});
  let seed = 1789;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  const wash = (a, b, ...colors) => {
    const g = c.createLinearGradient(0, a, 0, b);
    colors.forEach((name, i) => g.addColorStop(i / (colors.length - 1), ink[name]));
    return g;
  };
  const fill = (color, path) => {
    c.fillStyle = ink[color] || color;
    c.fill(typeof path === 'string' ? new Path2D(path) : path);
  };
  const box = (color, x, y, w, h) => {
    c.fillStyle = ink[color] || color;
    c.fillRect(x, y, w, h);
  };
  const line = (color, d, size = 1) => {
    c.strokeStyle = ink[color];
    c.lineWidth = size;
    c.stroke(new Path2D(d));
  };
  const ellipse = (color, x, y, rx, ry) => {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    c.fillStyle = ink[color] || color;
    c.fill();
  };

  // Broad washes, sun and long, wind-swept clouds.
  box(wash(0, 550, 'haze', 'paper', 'cloud'), 0, 0, width, height);
  ellipse(wash(76, 373, 'vermilion', 'sunset'), 951, 209, 150, 150);
  fill('paper', 'M-20 202 Q84 190 147 194 Q148 182 190 184 Q214 163 271 182 Q303 180 303 191 L402 196 Q211 212 -20 208 M324 208 L465 207 L405 211Z');
  fill('paper', 'M821 283 Q932 273 1012 275 Q1020 265 1051 266 Q1067 250 1102 258 Q1120 226 1178 245 Q1193 232 1220 241 Q1270 186 1357 220 Q1377 202 1450 213 V288 Q1126 279 821 283');
  fill('paper', 'M870 296 L1245 287 L1270 300 L1092 302 L1107 309 L982 306 L1040 302Z');
  for (const [x,y,s] of [[1161,128,1.2],[1200,154,.82],[1233,112,.65],[1131,173,.53],[1275,132,.4]]) {
    c.save(); c.translate(x,y); c.scale(s,s); c.rotate(-.18);
    fill('deep','M-22 -8Q-8 -9 0 -1Q8 -12 22 -10Q6 -6 0 4Q-8 -4 -22 -8');
    c.restore();
  }

  // Snow is cut away along the ravines, leaving fine slivers of rock.
  const fuji = new Path2D('M-30 500 Q148 443 249 381 L298 351 L305 349 L387 295 L430 261 L464 232 L486 214 L515 184 L523 185 L534 180 L555 182 L563 180 L579 185 L599 205 L614 216 L648 245 L661 251 L708 285 L763 317 L780 321 L835 350 L918 385 L1014 423 L1126 454 L1320 511 L1320 569 L-30 569Z');
  fill(wash(200, 545, 'deep','cobalt','fog'), fuji);
  c.save(); c.clip(fuji);
  fill(wash(205,499,'blue','lake','silver'), 'M560 176L591 240L580 236L611 281L591 274L620 318L612 316L695 405L679 402L826 506L1360 561L1260 152Z');
  fill(wash(242,486,'cobalt','jade','fog'), 'M514 230L502 267L473 307L495 295L452 350L466 345L320 449L147 511L270 425L338 377L279 401L439 288Z');
  fill('ice','M221 381L514 157L664 178L665 267L588 224L602 248L568 219L580 246L555 226L554 248L579 301L550 263L535 241L531 282L521 270L497 309L512 257L485 281L503 241L464 265L439 274L421 292L429 275L392 308L397 296L317 348L319 343Z');
  fill('snow','M392 294L516 151L609 157L781 279L870 365L792 334L745 311L667 271L708 305L744 329L699 304L607 244L650 289L625 275L663 327L610 278L619 297L581 247L557 208L537 233L530 225L505 257L525 211L496 240L502 223L463 254L471 239Z');
  fill('cobalt', 'M524 189L537 184L548 186L559 184L574 188L540 189L520 206Z M398 291L481 234L441 274L446 262Z M541 219L543 201L545 210L567 198L551 210Z');
  c.globalAlpha=.45;
  fill('blue','M538 247L537 321L478 401L491 396L402 455L529 325L525 290ZM556 282L582 336L565 326L611 432L558 352L570 360Z M492 325L382 416L389 407L299 449Z');
  fill('deep','M506 306L448 381L450 370L356 425L487 334Z M529 354L516 417L503 439L505 423Z M571 251L605 321L592 317L667 404L618 358L628 378Z');
  // Radial, tapering dry-brush marks.
  for (let i=0; i<220; i++) {
    const dx = rand()*2-1, x = 550 + dx * (46 + rand()*246), y = 184 + Math.abs(x-550)*.7 + rand()*95;
    const dy = 5 + rand()*54, vx = (x-550) / (y-148) * dy * 1.48;
    c.globalAlpha = .15 + rand()*.5;
    fill(y < 275 ? (dx<0 ? 'deep' : 'snow') : (rand()<.28 ? 'ice' : 'cobalt'),
      'M'+x+' '+y+'l'+(vx*.52)+' '+(dy*.56)+' '+(vx*.48)+' '+(dy*.44)+' '+(-vx+rand()*5)+' '+(-dy));
  }
  c.restore();
  c.globalAlpha=.76;
  fill('paper','M42 337L184 331Q214 312 242 327Q282 308 319 328L439 329L384 336L237 337L274 344L55 344Z M708 380L781 378Q798 369 836 373Q869 352 913 370Q936 361 953 371L1041 375L939 378L946 383Z');
  c.globalAlpha=1;

  // Each headland has its own broken tree line and a soft foothill wash.
  function ridge(points, color, base, rough, trees = 0) {
    const p = new Path2D();
    p.moveTo(points[0][0], base);
    let drift = 0;
    for(let j=1; j<points.length; j++) {
      const [x0,y0] = points[j-1], [x1,y1] = points[j];
      for(let x=x0; x<x1; x+=2) {
        drift = drift*.84 + (rand()-.5)*rough;
        const y = y0 + (x-x0)/(x1-x0)*(y1-y0) + drift;
        p.lineTo(x, y);
        if (trees && rand()<.65) p.lineTo(x+.4, y-trees*rand());
      }
    }
    p.lineTo(points.at(-1)[0], base);
    fill(color,p);
  }
  ridge([[-4,362],[109,389],[140,385],[298,431],[351,430],[507,466],[558,458],[696,481],[799,460],[869,467],[1082,388],[1172,373],[1280,322],[1344,339],[1444,302]],wash(344,534,'fog','silver','haze'),534,3);
  ridge([[-4,399],[132,433],[205,421],[325,462],[451,472],[567,503],[701,498],[731,489],[839,493],[1010,430],[1171,416],[1347,372],[1444,398]],wash(405,558,'jade','silver'),551,3,4);
  ridge([[-4,432],[65,461],[115,465],[141,449],[253,484],[361,502],[426,495],[533,524],[643,542],[720,552]],wash(438,551,'forest','lake'),554,2,5);
  ridge([[722,551],[864,524],[938,503],[1024,501],[1127,465],[1170,474],[1350,416],[1444,398]],wash(414,550,'forest','lake'),551,2,6);
  box(wash(550,900,'haze','silver','jade','forest'),0,550,width,350);

  // A rippled reflection of the mountain, cut into offset horizontal strips.
  c.globalAlpha = .26;
  for(let y=551; y<856; y+=5) {
    const d=y-550, x=545+(rand()-.5)*d*.36, span=(856-y)*1.48;
    box('blue',x-span,y,span*2,rand()*6+2);
    if(d>196)box('ice',x-span*.66,y,span*1.41,2);
  }
  c.globalAlpha = 1;
  for(let i=0;i<560;i++) {
    const v=rand(), x=rand()*1510-50, y=551+v*350;
    c.globalAlpha = .16+rand()*.66;
    ellipse(rand()<.42?'paper':'jade',x,y,(2+rand()*37)*(1+v),.32+v*rand()*1.25);
  }
  for(let i=0;i<155;i++) {
    const v=rand(), x=951+(rand()+rand()-1)*(65+v*84), y=550+v*260;
    c.globalAlpha = .95-v*.47;
    ellipse(rand()<.43?'paper':rand()<.65?'flax':'sunset', x,y,2+rand()*39,.6+rand()*1.4);
  }
  c.globalAlpha = 1;
  ridge([[-4,466],[74,488],[144,522],[227,526],[310,559],[385,567],[422,581]],'forest',583,2,11);
  ridge([[1048,578],[1121,562],[1178,540],[1246,544],[1357,486],[1444,475]],'forest',580,2,12);
  ridge([[1170,600],[1298,583],[1351,560],[1443,544]],'pine',603,2,14);
  for(const [x,y,w] of [[0,583,436],[1440,580,-402],[1440,603,-281]]) {
    for(let i=0;i<43;i++){
      const k = rand();
      c.globalAlpha = k*.64;
      box('pine',x+w*(1-k),y+rand()*50*k, w*(rand()*.32+.07),1+rand()*3);
    }
  }
  c.globalAlpha = 1;

  // Fishing boat, vermilion sail and a broken reflection.
  fill('black', 'M645 699Q724 704 815 692L790 707Q730 713 674 711Z');
  line('flax','M662 703Q729 706 801 699',2);
  line('pine','M756 704L750 523',3);
  line('pine','M797 697L751 539L655 699');
  fill('shade','M745 535Q707 584 673 675L750 686Z');
  fill(wash(532,688,'sunset','vermilion'), 'M745 535Q699 590 670 674L748 677Q729 604 745 535');
  fill('snow','M757 553L788 677L760 682Z');
  line('shade', 'M728 560L741 565M711 588L738 591M696 615L738 618M682 644L741 647',1.5);
  fill('vermilion','M751 524L720 529L751 533Z');
  for(let i=0;i<79;i++) {
    const t=rand(), y=711+127*t;
    c.globalAlpha = 1-t*.9;
    ellipse(t<.11?'pine':rand()<.7?'vermilion':'sunset',731+(rand()-.5)*(96-39*t),y,rand()*31,1.6);
  }
  c.globalAlpha=1;

  // Wind-trained pines. Uneven tiers of short needles suggest carved edges.
  function pine(x, y, scale, color) {
    c.save(); c.translate(x,y); c.scale(scale,Math.abs(scale));
    fill(color,'M-19 0Q6 -89 -1 -182Q-4 -219 32 -282L60 -362Q39 -286 27 -257Q-4 -206 10 -161Q9 -61 19 0Z');
    for(const [bx,by,tx,ty,w] of [
      [4,-126,-90,-186,62],[5,-150,108,-208,92],[5,-201,-46,-254,73],
      [14,-220,96,-266,45],[34,-282,-5,-309,54],[40,-299,115,-312,71],[49,-333,65,-356,65]
    ]) {
      const direction = Math.sign(tx-bx);
      fill(color, 'M'+(bx-4*direction)+' '+(by+5)+' Q'+(tx-direction*3)+' '+(by-3)+' '+tx+' '+(ty-20)+
        ' Q'+(tx-direction*12)+' '+(by-13)+' '+bx+' '+(by-6));
      line(color, 'M'+(bx+(tx-bx)*.52)+' '+(by-8)+'l'+(-direction*6)+' '+(ty-by-3),3);
      const p = new Path2D();
      for(let i=0;i<27;i++) {
        const k=rand()*2-1;
        const a=tx+w*k,b=ty+rand()*17-21*(1-k*k),r=5+rand()*15;
        p.moveTo(a-r,b);
        for(let j=-r;j<=r;j+=1.8) p.lineTo(a+j,b-((r-Math.abs(j))*.48+rand()*9));
        p.quadraticCurveTo(a,b+13,a-r,b);
      }
      fill(color,p);
    }
    c.restore();
  }
  ridge([[-4,691],[85,720],[198,796],[227,795],[383,876],[516,902]],'pine',902,5,12);
  pine(180,850,.75,'pine');
  pine(89,856,1.27,'black');
  pine(320,898,-.38,'black');
  ridge([[-4,786],[87,792],[158,832],[220,828],[386,886],[478,902]],'black',904,6,9);
  ridge([[1030,901],[1163,863],[1190,841],[1295,830],[1392,756],[1443,753]],'pine',904,5,7);
  pine(1412,863,-.78,'pine');
  pine(1342,889,-.51,'black');
  ridge([[1166,902],[1260,877],[1304,834],[1409,829],[1443,782]],'black',904,5,14);

  // A single seeded pass gives repeatable paper tooth on every surface.
  const sheet=c.getImageData(0,0,width,height), p=sheet.data;
  let grainSeed = seed | 0;
  for(let i=0;i<p.length;i+=4) {
    grainSeed=Math.imul(grainSeed,1664525)+1013904223|0;
    const grain=(grainSeed>>27)*.42;
    p[i]+=grain; p[i+1]+=grain; p[i+2]+=grain;
  }
  c.putImageData(sheet,0,0);
  return canvas;
}
