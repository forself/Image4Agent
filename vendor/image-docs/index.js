/*! Model4Agent image documents | MIT. See NOTICES.zh-TW.md and NOTICES.en.md for third-party terms. */
const catalog={"print":{"name":"Model4Agent-Tesseract.zip","bytes":7403180,"sha256":"8f6641fd2e5e104f756858296ad2fed1a4a37d32befdb6bcb059b7905995e1a9","url":"https://github.com/forself/Model4Agent/releases/download/v1.8.0/Model4Agent-Tesseract.zip"},"handwriting":{"name":"Pdf4Agent-handwriting.zip","bytes":26958866,"sha256":"0e35f80b3d59dad928cb820ae46ab674538b6584a86ce699f4a4a249dbca47c9","url":"https://github.com/forself/Pdf4Agent/releases/download/v1.7.0/Pdf4Agent-handwriting.zip"},"glm":{"name":"Pdf4Agent-glm-ocr.zip","bytes":775849539,"sha256":"403b36f36d09d28d218ce54c01e5ae0da6dbaa516b5514c9ef02264b9da90a88","url":"https://github.com/forself/Pdf4Agent/releases/download/v1.8.0/Pdf4Agent-glm-ocr.zip"},"translation":{"name":"Pdf4Agent-translation.zip","bytes":154434082,"sha256":"34f58773ee4fc89c886fd32dd6e1eaeb87c6123ce2738a2c1680dc0be3dbcb82","url":"https://github.com/forself/Pdf4Agent/releases/download/v1.15.0/Pdf4Agent-translation.zip"}};
const printPins={"vendor/tesseract/tesseract-core-lstm.wasm":"220e2e87551edccb85519796a170469f8ab2a8055216789e3b8b1ada18b7bc2b","vendor/tesseract/tesseract-core-lstm.wasm.js":"48a3ee8e00924cb8c7f0cc0d099b1318fea120af56b3ee8fb3a70dd2311806c2","vendor/tesseract/tesseract-core-simd-lstm.wasm":"187d76742dfc0d8929f0b49a619f145bb6370730776c7bd0d3e20c6b2098808d","vendor/tesseract/tesseract-core-simd-lstm.wasm.js":"be3504705d7111d1d1f3f7f9dff326c26d334031ede36e31c4d3cf883027e982","vendor/tesseract/tesseract.esm.min.js":"da6267cfe5036ae718a59eece3b5744a4655b0b8faa9f16259362b783d74c9bb","vendor/tesseract/worker.min.js":"38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842","vendor/tesseract/lang/chi_tra.traineddata.gz":"e79a6f953b9ed3c42375ab85780affb9d9aeaf84bbb68e534904937fcdf38b6e","vendor/tesseract/lang/eng.traineddata.gz":"b130d16b69e3888bc099133991a50a5b50e1da0e3ff6ca31a5496fab0fb386c3","vendor/tesseract/lang/jpn.traineddata.gz":"0f17a5debe8c3a9e4d22df45ed6a1d86332af4fc29ad672de399e95b8aa80843"};
const workerSources={"pp":"/* PP-OCRv6 inference for horizontal handwritten text. Runs in a dedicated worker. */\nfunction pdf4AgentHandwritingWorker() {\n  'use strict';\n  let device, lost=false, stage='gpu-session';\n  async function bindGPU(ort) {\n    stage='gpu-adapter';\n    const adapter = await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});\n    if (!adapter || adapter.info?.isFallbackAdapter) throw Error('No hardware adapter');\n    const requiredFeatures = ['shader-f16','subgroups'].filter(k=>adapter.features.has(k));\n    const requiredLimits = {};\n    for(const k of ['maxBufferSize','maxStorageBufferBindingSize','maxComputeWorkgroupStorageSize',\n      'maxComputeWorkgroupsPerDimension','maxComputeInvocationsPerWorkgroup','maxStorageBuffersPerShaderStage',\n      'maxComputeWorkgroupSizeX','maxComputeWorkgroupSizeY','maxComputeWorkgroupSizeZ'])\n      requiredLimits[k]=adapter.limits[k];\n    stage='gpu-device';\n    device = await adapter.requestDevice({requiredFeatures,requiredLimits});\n    function fail(reason) {\n      if (!lost) { lost=true; self.postMessage({type:'error',reason}); }\n    }\n    device.lost.then(()=>fail('gpu-lost'));\n    device.addEventListener('uncapturederror',()=>fail('gpu-validation'));\n    stage='gpu-session';\n    ort.webgpu.device=device;\n  }\n\n  let detector, recognizer, characters, correction;\n  let pending = Promise.resolve();\n\n  async function initialize({ppGPU, runtime, models, reportProgress, smartCorrection, correctionData}) {\n    if (recognizer) throw Error('Handwriting models are already loaded');\n    const urls = [];\n    function blobUrl(bytes, type) {\n      const url = URL.createObjectURL(new Blob([bytes], {type}));\n      urls.push(url);\n      return url;\n    }\n    try {\n\n      self.ort.env.logLevel = 'error';\n      self.ort.env.wasm.numThreads = 1;\n      self.ort.env.wasm.proxy = false;\n      // Emscripten needs an explicit locateFile target when its ES module has a blob URL.\n      if (ppGPU) {\n        self.ort.env.wasm.wasmBinary=await ppGPU[1].arrayBuffer();\n        await bindGPU(self.ort.env);\n      } else self.ort.env.wasm.wasmBinary=runtime.wasmBinary;\n      const table = JSON.parse(new TextDecoder().decode(models.dictionary));\n      if (!Array.isArray(table) || table.length !== 18708 || table.some(c => typeof c !== 'string')) {\n        throw Error('Invalid handwriting character dictionary');\n      }\n      characters = ['', ...table, ' ']; // CTC blank and Paddle's additional space character.\n      const options = {executionProviders:ppGPU?[{name:'webgpu',storageBufferCacheMode:'simple'},'wasm']:['wasm'], graphOptimizationLevel:'all'};\n      if (reportProgress) self.postMessage({type:'progress', stage:'detector'});\n      detector = await self.ort.InferenceSession.create(models.detector, options);\n      if (reportProgress) self.postMessage({type:'progress', stage:'recognizer'});\n      recognizer = await self.ort.InferenceSession.create(models.recognizer, options);\n    } finally {\n      urls.forEach(url => URL.revokeObjectURL(url));\n    }\n  }\n\n  function scaledPixels(page, box, width, height) {\n    const canvas = new OffscreenCanvas(width, height);\n    const ctx = canvas.getContext('2d', {willReadFrequently:true});\n    ctx.fillStyle = '#fff';\n    ctx.fillRect(0, 0, width, height);\n    ctx.drawImage(page, box[0], box[1], box[2]-box[0], box[3]-box[1], 0, 0, width, height);\n    return ctx.getImageData(0, 0, width, height).data;\n  }\n\n  async function runModel(session, data, width, height) {\n    const input = new self.ort.Tensor('float32', data, [1, 3, height, width]);\n    try {\n      const result = await session.run({[session.inputNames[0]]:input});\n      const out=result[session.outputNames[0]];\n      if (device && !out.data.every(Number.isFinite)) {out.dispose();throw Error('Invalid GPU output');}\n      return out;\n    } finally { input.dispose(); }\n  }\n\n  // DB emits a probability map of shrunken text regions. Use eight-connected\n  // components, score the mask, then expand each horizontal rectangle using\n  // the detector's unclip ratio and map it back to original page pixels.\n  function boxesFromMap({data, dims}, pageWidth, pageHeight) {\n    const height = dims[2], width = dims[3], area = width*height;\n    if (dims.length !== 4 || dims[0] !== 1 || dims[1] !== 1 || area !== data.length) {\n      throw Error('Unexpected handwriting detector output');\n    }\n    const visited = new Uint8Array(area), queue = new Int32Array(area), boxes = [];\n    for (let start=0;start<area;start++) {\n      if (visited[start] || data[start] < 0.2) continue;\n      let length=1, read=0, minX=width, maxX=0, minY=height, maxY=0, score=0;\n      visited[start]=1; queue[0]=start;\n      while (read<length) {\n        const pos=queue[read++], x=pos%width, y=Math.floor(pos/width);\n        minX=Math.min(minX,x); maxX=Math.max(maxX,x); minY=Math.min(minY,y); maxY=Math.max(maxY,y);\n        score+=data[pos];\n        for (let yy=Math.max(0,y-1);yy<=Math.min(height-1,y+1);yy++) {\n          const end=yy*width+Math.min(width-1,x+1);\n          for(let next=yy*width+Math.max(0,x-1);next<=end;next++) {\n            if (!visited[next] && data[next]>=0.2) { visited[next]=1; queue[length++]=next; }\n          }\n        }\n      }\n      const bw=maxX-minX+1, bh=maxY-minY+1;\n      if (bw<3 || bh<3 || length<8 || score/length<0.4) continue;\n      const pad=1.4*bw*bh/(2*(bw+bh));\n      const left=Math.max(0,Math.floor((minX-pad)*pageWidth/width));\n      const top=Math.max(0,Math.floor((minY-pad)*pageHeight/height));\n      const right=Math.min(pageWidth,Math.ceil((maxX+1+pad)*pageWidth/width));\n      const bottom=Math.min(pageHeight,Math.ceil((maxY+1+pad)*pageHeight/height));\n      boxes.push([left,top,right,bottom]);\n    }\n    return boxes;\n  }\n\n  // Reading order for horizontal lines. Combine nearby word boxes only when\n  // their vertical centers align; keep wide column gaps separate.\n  function horizontalLines(boxes) {\n    boxes.sort((a,b)=>a[0]-b[0] || a[1]-b[1]);\n    const lines=[];\n    for(const box of boxes) {\n      const h=box[3]-box[1];\n      let best, nearest=Infinity;\n      for(const line of lines) {\n        const lineHeight=line[3]-line[1], minHeight=Math.min(h,lineHeight);\n        const centerGap=Math.abs((box[1]+box[3]-line[1]-line[3])/2);\n        const along=box[0]-line[2];\n        if(centerGap<=minHeight*0.45 && along<=minHeight && Math.abs(along)<nearest) {\n          best=line; nearest=Math.abs(along);\n        }\n      }\n      if(best) {\n        best[0]=Math.min(best[0],box[0]); best[1]=Math.min(best[1],box[1]);\n        best[2]=Math.max(best[2],box[2]); best[3]=Math.max(best[3],box[3]);\n      } else lines.push(box.slice());\n    }\n    return lines.sort((a,b)=>a[1]-b[1] || a[0]-b[0]);\n  }\n\n  async function detect(page) {\n    const ratio = Math.min(1280 / Math.max(page.width,page.height), 2);\n    const aligned = size => Math.max(32,Math.round(size*ratio/32)*32);\n    const width=aligned(page.width), height=aligned(page.height), area=width*height;\n    const pixels=scaledPixels(page,[0,0,page.width,page.height],width,height);\n    const data=new Float32Array(area*3), means=[0.485,0.456,0.406], stds=[0.229,0.224,0.225];\n    for(let c=0;c<3;c++) for(let i=0;i<area;i++) {\n      data[c*area+i]=(pixels[i*4+2-c]/255-means[c])/stds[c];\n    }\n    const result=await runModel(detector,data,width,height);\n    try { return horizontalLines(boxesFromMap(result,page.width,page.height)); }\n    finally { result.dispose(); }\n  }\n\n  async function recognize(page, box) {\n    const height=48;\n    const scaled=Math.min(3200,Math.max(1,Math.ceil(height*(box[2]-box[0])/(box[3]-box[1]))));\n    const width=Math.max(320,scaled), area=height*width;\n    const pixels=scaledPixels(page,box,scaled,height);\n    const data=new Float32Array(area*3); // Keep model padding at zero after normalization.\n    for(let c=0;c<3;c++) for(let y=0;y<height;y++) for(let x=0;x<scaled;x++) {\n      data[c*area+y*width+x]=pixels[4*(y*scaled+x)+2-c]/127.5-1;\n    }\n    const output=await runModel(recognizer,data,width,height);\n    try {\n      const [batch,steps,classes]=output.dims;\n      if(batch!==1 || classes!==characters.length) throw Error('Handwriting dictionary and model do not match');\n      const labels=output.data;\n      let previous=-1, text='', count=0, score=0;\n      const layers = correction ? [] : null;\n      for(let step=0;step<steps;step++) {\n        const row=step*classes;\n        let best=0;\n        for(let j=1;j<classes;j++) if(labels[row+j]>labels[row+best]) best=j;\n        if(best!==previous && best!==0) {\n          text+=characters[best]; count++; score+=labels[row+best];\n          if (correction) layers.push(correction.choices(labels, row, best));\n        }\n        previous=best;\n      }\n      const line = {text:text.trim(), box, confidence:count ? score/count : 0};\n      if (correction && line.text) {\n        const corrected = correction.decode(layers);\n        if (corrected !== line.text) {\n          line.originalText = line.text;\n          line.text = corrected;\n        }\n      }\n      return line;\n    } finally { output.dispose(); }\n  }\n\n  // Map all four corners of the detected box back to the pixel grid of the\n  // original PDF so text selections stay over the unchanged scan.\n  function originalBox(box, rotation) {\n    if (!rotation) return box;\n    const {cos,sin,w,h,rw,rh} = rotation;\n    const xs = [], ys = [];\n    for (const x of [box[0],box[2]]) for (const y of [box[1],box[3]]) {\n      xs.push(cos * (x - rw/2) + sin * (y - rh/2) + w/2);\n      ys.push(-sin * (x - rw/2) + cos * (y - rh/2) + h/2);\n    }\n    return [Math.max(0,Math.floor(Math.min(...xs))),Math.max(0,Math.floor(Math.min(...ys))),\n      Math.min(w,Math.ceil(Math.max(...xs))),Math.min(h,Math.ceil(Math.max(...ys)))];\n  }\n\n  async function readPage({rgba,width,height,scale}) {\n    if (!recognizer) throw Error('Handwriting models are not loaded');\n    if(!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width<1 || height<1 ||\n        width*height>16000000 || rgba.byteLength!==width*height*4) throw Error('Invalid handwriting page dimensions');\n    let canvas=new OffscreenCanvas(width,height);\n    const data=rgba instanceof Uint8ClampedArray?rgba:new Uint8ClampedArray(rgba);\n    canvas.getContext('2d').putImageData(new ImageData(data,width,height),0,0);\n    let rotation;\n    if (scale === 3) {\n      const prep = ppPreprocess(canvas,'both');\n      canvas = prep.canvas;\n      rotation = prep.rotation;\n    }\n    const boxes=await detect(canvas);\n    const lines=[];\n    for(const box of boxes) {\n      const line=await recognize(canvas,box);\n      if(line.text) {\n        line.box = originalBox(line.box,rotation);\n        if(line.box[2]>line.box[0] && line.box[3]>line.box[1]) lines.push(line);\n      }\n    }\n    return lines;\n  }\n\n  self.onmessage=({data})=>{\n    pending=pending.then(async()=>{\n      if(lost) throw Error('GPU device lost');\n      if(data.type==='init') { await initialize(data); self.postMessage({type:'ready'}); }\n      else if(data.type==='page') self.postMessage({type:'result',lines:await readPage(data)});\n      else throw Error('Unknown handwriting worker request');\n    }).catch(error=>self.postMessage({type:'error',reason:stage,\n      code:error?.code==='correctionUnavailable'?'correctionUnavailable':'handFailure'}));\n  };\n}\n\n\npdf4AgentHandwritingWorker();","glm":"/* Offline GLM-OCR transcription of horizontal text bands in a dedicated worker. */\nfunction pdf4AgentGlmWorker() {\n  'use strict';\n  let device, lost=false, stage='gpu-session';\n  async function bindGPU(ort) {\n    stage='gpu-adapter';\n    const adapter = await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});\n    if (!adapter || adapter.info?.isFallbackAdapter) throw Error('No hardware adapter');\n    const requiredFeatures = ['shader-f16','subgroups'].filter(k=>adapter.features.has(k));\n    const requiredLimits = {};\n    for(const k of ['maxBufferSize','maxStorageBufferBindingSize','maxComputeWorkgroupStorageSize',\n      'maxComputeWorkgroupsPerDimension','maxComputeInvocationsPerWorkgroup','maxStorageBuffersPerShaderStage',\n      'maxComputeWorkgroupSizeX','maxComputeWorkgroupSizeY','maxComputeWorkgroupSizeZ'])\n      requiredLimits[k]=adapter.limits[k];\n    stage='gpu-device';\n    device = await adapter.requestDevice({requiredFeatures,requiredLimits});\n    function fail(reason) {\n      if (!lost) { lost=true; self.postMessage({type:'error',reason}); }\n    }\n    device.lost.then(()=>fail('gpu-lost'));\n    device.addEventListener('uncapturederror',()=>fail('gpu-validation'));\n    stage='gpu-session';\n    ort.webgpu.device=device;\n  }\n\n  let model, processor, library, prompt;\n  function report(stage, loaded, total) {\n    self.postMessage({type:'stage', stage, ...(total ? {loaded,total} : {})});\n  }\n  function failed(code, message) {\n    const error = new Error(message); error.code=code; throw error;\n  }\n  async function initialize(files,gpu) {\n    if (model) throw Error('GLM-OCR is already loaded');\n    report('runtime');\n    const prefix = 'runtime/ort-wasm-simd-threaded.asyncify';\n    const urls=[];\n    function source(path, type) {\n      if (!files[path]) failed('PACK_INVALID','Missing local resource: '+path);\n      const url = URL.createObjectURL(new Blob([files[path]],{type})); urls.push(url); return url;\n    }\n    try {\n      library=imageDocsLibrary;\n      const env = library.env;\n      env.allowLocalModels=true; env.allowRemoteModels=false;\n      env.useBrowserCache=false; env.useWasmCache=false; env.useFSCache=false;\n      env.localModelPath='/';\n      env.fetch = async (request) => {\n        const key = String(request).replace(/^\\//,'');\n        const bytes = files[key];\n        if (!bytes) return new Response(null,{status:404});\n        return new Response(new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}}),\n          {headers:{'Content-Length':String(bytes.byteLength)}});\n      };\n      const ort = env.backends.onnx;\n      ort.wasm.numThreads=1; ort.wasm.proxy=false;\n      ort.wasm.wasmPaths={mjs:source(prefix+'.mjs','text/javascript'),wasm:source(prefix+'.wasm','application/wasm')};\n      ort.wasm.wasmBinary=files[prefix+'.wasm'];\n      if(gpu) await bindGPU(ort);\n      else {\n        const p='model/onnx/embed_tokens_q4.onnx';\n        const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',files[p]));\n        if(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!=='e65cf5c2a4c4cc11452e4559818853e9c3aed760b4043204ac27a1fe780a82cc'||files[p+'_data'].byteLength!==58441728)failed('PACK_INVALID','Unknown Q4 embedding layout');\n        // Equivalent Gather and affine Q4 unpacking with the verified external weights.\n        files[p]=Uint8Array.from(atob(/* Q4 */ 'CAo6xwkKJwoBUQoJaW5wdXRfaWRzEgJRMCIGR2F0aGVyKgsKBGF4aXMYAKABAgoZCgJRMBICUTEiBENhc3QqCQoCdG8YBqABAgoVCgJRMQoEYmFzZRIEUWxvdyIDTW9kChYKAlExCgRiYXNlEgVRaGlnaCIDRGl2ChsKBFFsb3cKBGF4ZXMSAlEyIglVbnNxdWVlemUKHAoFUWhpZ2gKBGF4ZXMSAlEzIglVbnNxdWVlemUKKgoCUTIKAlEzEgJRNCIGQ29uY2F0KhQKBGF4aXMY////////////AaABAgoZCgJRNAoGc2hhcGVREgJRNSIHUmVzaGFwZQoZCgJRNRICUUYiBENhc3QqCQoCdG8YAaABAgonCgFaCglpbnB1dF9pZHMSAlowIgZHYXRoZXIqCwoEYXhpcxgAoAECChkKAlowEgJaMSIEQ2FzdCoJCgJ0bxgGoAECChUKAloxCgRiYXNlEgRabG93IgNNb2QKFgoCWjEKBGJhc2USBVpoaWdoIgNEaXYKGwoEWmxvdwoEYXhlcxICWjIiCVVuc3F1ZWV6ZQocCgVaaGlnaAoEYXhlcxICWjMiCVVuc3F1ZWV6ZQoqCgJaMgoCWjMSAlo0IgZDb25jYXQqFAoEYXhpcxj///////////8BoAECChkKAlo0CgZzaGFwZVoSAlo1IgdSZXNoYXBlChkKAlo1EgJaRiIEQ2FzdCoJCgJ0bxgBoAECCicKAVMKCWlucHV0X2lkcxICUzAiBkdhdGhlcioLCgRheGlzGACgAQIKGQoCUzAKBGF4ZXMSAlNGIglVbnNxdWVlemUKFQoCUUYKAlpGEgZ2YWx1ZXMiA1N1YgoZCgZ2YWx1ZXMKAlNGEgZzY2FsZWQiA011bAosCgZzY2FsZWQKCnNoYXBlRmluYWwSDWlucHV0c19lbWJlZHMiB1Jlc2hhcGUSDWdsbV9xNF9nYXRoZXIqVgoFgNADgAYQAkIBUWolCghsb2NhdGlvbhIZZW1iZWRfdG9rZW5zX3E0Lm9ubnhfZGF0YWoLCgZvZmZzZXQSATBqEgoGbGVuZ3RoEgg0NTYxMzA1NnABKlwKBIDQAzAQAUIBU2olCghsb2NhdGlvbhIZZW1iZWRfdG9rZW5zX3E0Lm9ubnhfZGF0YWoSCgZvZmZzZXQSCDQ1NjEzMDU2ahIKBmxlbmd0aBIIMTE0MDMyNjRwASpbCgSA0AMYEAJCAVpqJQoIbG9jYXRpb24SGWVtYmVkX3Rva2Vuc19xNC5vbm54X2RhdGFqEgoGb2Zmc2V0Egg1NzAxNjMyMGoRCgZsZW5ndGgSBzE0MjU0MDhwASoXCgEBEAc6Cv///////////wFCBGF4ZXMqEwoBBBAHOgQAADAgQgZzaGFwZVEqEwoBBBAHOgQAADABQgZzaGFwZVoqFwoBAxAHOgQAAIAMQgpzaGFwZUZpbmFsKg4KAQEQBioBEEIEYmFzZVo0CglpbnB1dF9pZHMSJwolCAcSIQoMEgpiYXRjaF9zaXplChESD3NlcXVlbmNlX2xlbmd0aGI9Cg1pbnB1dHNfZW1iZWRzEiwKKggBEiYKDBIKYmF0Y2hfc2l6ZQoREg9zZXF1ZW5jZV9sZW5ndGgKAwiADEIECgAQFQ=='),b=>b.charCodeAt(0));\n      }\n      report('model');\n      const config=JSON.parse(new TextDecoder().decode(files['model/config.json']));\n      // Quantized graphs have one external weight file each.\n      model=await library.GlmOcrForConditionalGeneration.from_pretrained('model',{\n        config, dtype:'q4', device:gpu?'webgpu':'wasm', use_external_data_format:true, local_files_only:true\n      });\n      processor=await library.Glm46VProcessor.from_pretrained('model',{local_files_only:true});\n      prompt=processor.apply_chat_template([{role:'user',content:[{type:'image'},{type:'text',text:'Text Recognition:'}]}],{add_generation_prompt:true});\n    } finally {\n      urls.forEach(url=>URL.revokeObjectURL(url));\n      for(const key of Object.keys(files)) delete files[key];\n    }\n  }\n\n  // Horizontal projection separates text at whitespace. Record ink bounds in\n  // source pixels so the PDF overlay can retain the scan's original coordinates.\n  function textBands(pixels,width,height) {\n    const bins=new Uint32Array(256);\n    const luminance = offset => (77*pixels[offset]+150*pixels[offset+1]+29*pixels[offset+2])>>8;\n    for(let offset=0;offset<pixels.length;offset+=4) bins[luminance(offset)]++;\n    let weighted=0;\n    for(let value=0;value<256;value++) weighted+=value*bins[value];\n    let weight=0,sum=0,threshold=0,best=0;\n    const total=width*height;\n    for(let value=0;value<255;value++) {\n      weight+=bins[value];sum+=value*bins[value];\n      if(!weight || weight===total) continue;\n      const diff=sum/weight - (weighted-sum)/(total-weight);\n      const score=weight*(total-weight)*diff*diff;\n      if(score>best){best=score;threshold=value;}\n    }\n    if(!best) return [];\n    threshold=Math.min(210,threshold);\n    const bands=[];\n    let box, gap=0;\n    for(let y=0;y<height;y++) {\n      let left=width,right=-1,count=0;\n      for(let x=0;x<width;x++) if(luminance(4*(y*width+x))<=threshold){\n        left=Math.min(left,x);right=x;count++;\n      }\n      if(count>=2) {\n        if(!box || gap>Math.max(2,Math.min(8,Math.round((box[3]-box[1])*0.2)))) {\n          if(box) bands.push(box);\n          box=[left,y,right+1,y+1];\n        } else {box[0]=Math.min(left,box[0]);box[2]=Math.max(right+1,box[2]);box[3]=y+1;}\n        gap=0;\n      } else gap++;\n    }\n    if(box) bands.push(box);\n    return bands.filter(([x,y,r,b])=>r-x>=3 && b-y>=3);\n  }\n\n  async function recognize(canvas,box) {\n    const [x,y,right,bottom]=box;\n    const w=right-x,h=bottom-y;\n    // The vision processor independently rounds width and height to a grid.\n    // Fit the ink at three merged-patch heights and center it on an aligned\n    // white canvas. Long lines use the width budget to limit GPU work.\n    const vision = processor.image_processor;\n    const cell = vision.patch_size * vision.merge_size;\n    const margin = Math.max(3, Math.ceil(h * 0.2));\n    const scale = Math.min(3 * cell / h, 45 * cell / (w + 2 * margin), 8 * cell / (h + 2 * margin));\n    const rows = Math.max(1, Math.ceil((h + 2 * margin) * scale / cell));\n    const minCells = Math.ceil(vision.min_pixels / (cell * cell * vision.config.temporal_patch_size));\n    const cols = Math.max(1, Math.ceil((w + 2 * margin) * scale / cell), Math.ceil(minCells / rows));\n    const width = cols * cell, height = rows * cell;\n    const crop = new OffscreenCanvas(width,height), ctx = crop.getContext('2d',{willReadFrequently:true});\n    ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);\n    const inkWidth = w * scale, inkHeight = h * scale;\n    ctx.drawImage(canvas,x,y,w,h,(width - inkWidth)/2,(height - inkHeight)/2,inkWidth,inkHeight);\n    const rgba=ctx.getImageData(0,0,width,height).data;\n    const image=new library.RawImage(rgba,width,height,4).rgb();\n    const inputs=await processor(prompt,image);\n    let ids, generated;\n    try {\n      const maxTokens=Math.min(512,Math.max(96,Math.ceil(w/h*8)));\n      ids=await model.generate({...inputs,do_sample:false,max_new_tokens:maxTokens});\n      generated=ids.slice(null,[inputs.input_ids.dims.at(-1),null]);\n      if (generated.dims.at(-1) === maxTokens) failed('glmLimit','Line reached its token limit.');\n      return processor.batch_decode(generated,{skip_special_tokens:true})[0].trim();\n    } finally {\n      for(const value of [generated,ids,...Object.values(inputs)]) value?.dispose?.();\n    }\n  }\n\n  async function page({rgba,width,height}) {\n    if(!model || !Number.isSafeInteger(width)||!Number.isSafeInteger(height)||\n       width<=0||height<=0||width*height>16000000||rgba?.byteLength!==width*height*4)\n      failed('glmLimit','Invalid GLM-OCR page size');\n    const canvas=new OffscreenCanvas(width,height);\n    const image=rgba instanceof Uint8ClampedArray?rgba:new Uint8ClampedArray(rgba);\n    canvas.getContext('2d').putImageData(new ImageData(image,width,height),0,0);\n    const boxes=textBands(image,width,height),lines=[];\n    for(const [index,box] of boxes.entries()) {\n      report('recognize',index,boxes.length);\n      const text=await recognize(canvas,box);\n      if(text) lines.push({text,box});\n    }\n    if(boxes.length) report('recognize',boxes.length,boxes.length);\n    return lines;\n  }\n  let pending=Promise.resolve();\n  self.onmessage=({data})=>{\n    pending=pending.then(async()=>{\n      if(lost) throw Error('GPU device lost');\n      if(data.type==='init'){await initialize(data.files,data.gpu);self.postMessage({type:'ready'});}\n      else if(data.type==='page')self.postMessage({type:'result',lines:await page(data)});\n      else throw Error('Unknown GLM-OCR request');\n    }).catch(error=>{\n      const message=String(error.message||error);\n      const code=['PACK_INVALID','glmUnsupported','glmMemory','glmLimit'].includes(error?.code)?error.code:(/out of memory|allocat.*fail|memory limit|insufficient memory/i.test(message) ? 'glmMemory' : 'glmFailure');\n      self.postMessage({type:'error',code,reason:stage});\n    });\n  };\n}\n\npdf4AgentGlmWorker();","preprocess":"// Alternate pixel treatments for the PP study. All measurements use the\n// same detector/recognizer. The caller supplies only page pixels and flags.\nfunction ppPreprocess(canvas, treatment) {\n  let rotation = null, removed = 0;\n  const pixels = c => c.getContext('2d', {willReadFrequently:true}).getImageData(0, 0, c.width, c.height);\n  const ink = (data, i) => (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) < 1800;\n  function slope() {\n    const w = canvas.width, h = canvas.height;\n    const step = Math.max(1, Math.ceil(Math.max(w, h) / 400)), raster = pixels(canvas);\n    const points = [], sw = Math.ceil(w / step), sh = Math.ceil(h / step);\n    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {\n      if (ink(raster.data, (y * w + x) * 4)) points.push(x / step, y / step);\n    }\n    if (points.length < 80 || points.length > sw * sh * 0.9 || sw < 32) return 0;\n    const margin = Math.ceil(sw * 0.11) + 2;\n    function alignment(degrees) {\n      const tangent = Math.tan(degrees * Math.PI / 180);\n      const rows = new Float32Array(sh + 2 * margin);\n      for (let i = 0; i < points.length; i += 2) {\n        const pos = points[i+1] - tangent * (points[i] - sw / 2) + margin;\n        const lo = Math.floor(pos), fraction = pos - lo;\n        rows[lo] += 1 - fraction;\n        rows[lo+1] += fraction;\n      }\n      let score = 0;\n      for (let i = 2; i < rows.length; i++) score += (rows[i] - rows[i-2]) ** 2;\n      return score;\n    }\n    // Scoring changes two rows apart smooths projection-bin aliasing.\n    const original = alignment(0);\n    let best = original, tilt = 0;\n    for (let i = -12; i <= 12; i++) {\n      if (!i) continue;\n      const score = alignment(i / 2);\n      if (score > best) {best = score; tilt = i / 2;}\n    }\n    return Math.abs(tilt) >= 1 && best > original * 1.08 ? tilt : 0;\n  }\n  if (treatment === 'deskew' || treatment === 'both') {\n    const degrees = slope();\n    if (degrees) {\n      const r = -degrees * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);\n      const w = canvas.width, h = canvas.height;\n      const rw = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin)), rh = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos));\n      if (rw * rh <= 16e6) {\n        const dest = new OffscreenCanvas(rw, rh), ctx = dest.getContext('2d', {willReadFrequently:true});\n        ctx.fillStyle = 'white'; ctx.fillRect(0, 0, rw, rh);\n        ctx.translate(rw / 2, rh / 2); ctx.rotate(r); ctx.drawImage(canvas, -w / 2, -h / 2);\n        rotation = {degrees,w,h,rw,rh,cos,sin}; canvas = dest;\n      }\n    }\n  }\n  if (treatment === 'grid' || treatment === 'both') {\n    const w = canvas.width, h = canvas.height, image = pixels(canvas), data = image.data;\n    const mask = new Uint8Array(w * h), erase = new Uint8Array(w * h);\n    let inkCount = 0;\n    for (let i = 0; i < mask.length; i++) { mask[i] = Number(ink(data, i*4)); inkCount += mask[i]; }\n    function scan(n, count, stride, jump) {\n      const minLength = Math.max(32, Math.ceil(n * 0.52));\n      const maxBand = Math.max(2, Math.min(8, Math.ceil(n / 120)));\n      for (let row = 0; row < count; row++) {\n        let begin = -1, last = -1, coverage = 0;\n        for (let col = 0; col <= n + 1; col++) {\n          const index = row * jump + col * stride;\n          if (col < n && mask[index]) {\n            if (begin < 0) begin = col;\n            last = col; coverage++;\n          } else if (begin >= 0 && (col >= n || col - last >= 3)) {\n            const length = last - begin + 1;\n            if (length >= minLength && coverage >= length * 0.94) {\n              for (let k = begin; k <= last; k++) {\n                const p = row * jump + k * stride;\n                // Preserve crossings and thick ink. Remove thin ruling and\n                // include pale antialiased edge pixels next to the dark core.\n                let a = row, b = row;\n                while (a > 0 && row-a < maxBand && mask[p-(row-a+1)*jump]) a--;\n                while (b+1 < count && b-row < maxBand && mask[p+(b-row+1)*jump]) b++;\n                if (b-a+1 > maxBand) continue;\n                for (let z = Math.max(0,a-1); z <= Math.min(count-1,b+1); z++) erase[p+(z-row)*jump] = 1;\n              }\n            }\n            begin = -1; coverage = 0;\n          }\n        }\n      }\n    }\n    if (inkCount < w * h * 0.45) {\n      scan(w, h, 1, w); scan(h, w, w, 1);\n      for (let i=0;i<erase.length;i++) {\n        if (!erase[i]) continue;\n        const k=i*4;\n        if (data[k] !== 255 || data[k+1] !== 255 || data[k+2] !== 255) removed++;\n        data[k] = data[k+1] = data[k+2] = 255;\n      }\n      if (removed) canvas.getContext('2d').putImageData(image,0,0);\n    }\n  }\n  return {canvas, rotation, removed};\n}\n","translation":"/*! Model4Agent | MIT. Mozilla loader edits in bridge() are MPL-2.0.\n * See the engine notices and Pdf4Agent-translation.zip for license and source. */\n// A classic Worker on HTTP. For direct file use the portable bundle embeds\n// this same entry function in a blob Worker. Each Worker owns one direction.\n(() => {\n  function runTranslationWorker() {\n    'use strict';\n    // The pack is verified before decoding the loader. Only the pinned\n    // loader supports this adapter. The transformed script is checked again.\n    function bridge(source) {\n      return source.replace(\"rawInvoker = embind__requireFunction(invokerSignature, rawInvoker);\",\n        \"rawInvoker = embind__requireFunction(invokerSignature, rawInvoker);if(methodName==='translate')rawInvoker=WebAssembly.promising(rawInvoker);\")\n        .replace(\"return onDone(rv);\",\"return rv instanceof Promise ? rv.then(onDone) : onDone(rv);\")\n        .replace(\"const instance = new WebAssembly.Instance(module, info);\",\n          \"Module.bindMatMul(info.wasm_gemm);const instance = new WebAssembly.Instance(module, info);\");\n    }\n    function bindMatMul(gemm) {\n      const cpu=gemm.int8_multiply_and_add_bias;\n      gemm.int8_multiply_and_add_bias=new WebAssembly.Suspending((...args)=>runGpu(args,cpu));\n    }\n    async function prepareRuntime(bytes) {\n      if(!gpuRequested)return bytes;\n      status.reason='gpu-unavailable';\n      try{runGpu=await gpuGemm();}catch{}\n      if(!runGpu)return bytes;\n      const bridged=new TextEncoder().encode(bridge(new TextDecoder().decode(bytes))).buffer;\n      await verify(bridged,'d2bdef091df1cb7246d2a1f66c420aff923e4837197876011ccac8a0b1d00636');\n      status.reason='small-batch';\n      return bridged;\n    }\n    let gpuRequested=false;\n    const status={backend:'cpu',reason:'int8-cpu',dispatch:0};\n\n    // Large int8 products are delegated to a GPU via WebAssembly JSPI.\n    // A is unsigned row-major. B is signed and packed in 8-column, 16-element\n    // blocks. Keep scaling and bias in WASM memory with explicit f32 rounding.\n    async function gpuGemm() {\n      if(!navigator.gpu || !WebAssembly.promising || !WebAssembly.Suspending)return;\n      status.reason='gpu-adapter';\n      const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});\n      if(!adapter || adapter.info?.isFallbackAdapter){status.reason='gpu-unavailable';return;}\n      status.reason='gpu-device';\n      const device=await adapter.requestDevice();\n      status.reason='gpu-session';\n      const {queue}=device;\n      const code=`\n     @group(0) @binding(0) var<storage,read> a: array<u32>;\n     @group(0) @binding(1) var<storage,read> b: array<u32>;\n     @group(0) @binding(2) var<storage,read_write> y: array<i32>;\n     @group(0) @binding(3) var<uniform> shape: vec4u;\n     // Bergamot saturates each adjacent int8 pair at int16 bounds.\n     fn sat(x:vec4i,w:vec4i)->i32{let t=x*w;let p=clamp(t.xz+t.yw,vec2i(-32768),vec2i(32767));return p.x+p.y;} @compute @workgroup_size(8,8)\n     fn main(@builtin(global_invocation_id) id:vec3u){\n       let r=id.y*2u;let c=id.x*2u;\n       let m=shape.x;let k=shape.y/4u;let n=shape.z;\n       if(r>=m||c>=n){return;}\n       var acc=vec4i(0,0,0,0);\n       let base=(c/8u)*8u*k+(c%8u)*4u;\n       for(var i=0u;i<k;i+=4u){\n         for(var t=0u;t<4u;t++){\n           let x=vec4i(unpack4xU8(a[r*k+i+t]));let v=vec4i(unpack4xU8(a[min(r+1u,m-1u)*k+i+t]));let w=unpack4xI8(b[base+i*8u+t]);let z=unpack4xI8(b[base+i*8u+t+4u]);acc+=vec4i(sat(x,w),sat(x,z),sat(v,w),sat(v,z));     }\n       }\n       y[r*n+c]=acc.x;y[r*n+c+1u]=acc.y;\n       if(r+1u<m){y[(r+1u)*n+c]=acc.z;y[(r+1u)*n+c+1u]=acc.w;}\n     }`;\n      const pipeline=await device.createComputePipelineAsync({\n        layout:'auto', compute:{module:device.createShaderModule({code}),entryPoint:'main'}\n      });\n      const U=GPUBufferUsage;\n      const buffer=(size,usage)=>device.createBuffer({size,usage});\n      const a=buffer(1<<20,U.STORAGE|U.COPY_DST);\n      const b=buffer(1<<20,U.STORAGE|U.COPY_DST);\n      const y=buffer(4<<20,U.STORAGE|U.COPY_SRC);\n      const shape=buffer(16,U.UNIFORM|U.COPY_DST);\n      const stage=buffer(y.size,U.MAP_READ|U.COPY_DST);\n      const bind=device.createBindGroup({\n        layout:pipeline.getBindGroupLayout(0),\n        entries:[a,b,y,shape].map((buffer,binding)=>({binding,resource:{buffer}}))\n      });\n      let unavailable=false;\n      function disable(reason='gpu-run') {\n        unavailable=true;\n        status.backend='cpu';\n        if(!['gpu-lost','gpu-validation'].includes(status.reason))status.reason=reason;\n      }\n      device.lost.then(()=>disable('gpu-lost'));\n      device.addEventListener('uncapturederror',()=>disable('gpu-validation'));\n\n      return function run(args,original) {\n        const [aa,sa,za,bb,sb,zb,bias,mult,m,k,n,out]=args;\n        const bytes=m*n*4;\n        if(unavailable || !engine || m*k*n<15000000 || m*k>a.size || n*k>b.size ||\n           bytes>y.size || n%8!==0 || k%16!==0 || za!==0 || zb!==0 || mult!==1)\n          return original(...args);\n        const mem=engine.api.HEAP8.buffer;\n        return (async()=>{\n          let scope=false;\n          try {\n            device.pushErrorScope('validation');\n            scope=true;\n            queue.writeBuffer(a,0,mem,aa,m*k);\n            queue.writeBuffer(b,0,mem,bb,n*k);\n            queue.writeBuffer(shape,0,new Uint32Array([m,k,n,0]));\n            const cmd=device.createCommandEncoder(),pass=cmd.beginComputePass();\n            pass.setPipeline(pipeline);\n            pass.setBindGroup(0,bind);\n            pass.dispatchWorkgroups(Math.ceil(n/16),Math.ceil(m/16));\n            pass.end();\n            cmd.copyBufferToBuffer(y,0,stage,0,bytes);\n            queue.submit([cmd.finish()]);\n            scope=false;\n            const [err]=await Promise.all([device.popErrorScope(),stage.mapAsync(GPUMapMode.READ,0,bytes)]);\n            if(err || unavailable)throw Error();\n            const dot=new Int32Array(stage.getMappedRange(0,bytes));\n            const scale=Math.fround(mult/Math.fround(sa*sb));\n            const result=new Float32Array(mem,out,m*n);\n            const offset=new Float32Array(mem,bias,n);\n            for(let i=0,j=0;i<dot.length;i++) {\n              result[i]=Math.fround(dot[i]*scale)+offset[j];\n              if(++j===n)j=0;\n            }\n            status.dispatch++;\n            status.backend='webgpu';\n            status.reason='hybrid';\n          } catch {\n            disable();\n            return original(...args);\n          } finally {\n            if(scope)await device.popErrorScope().catch(()=>{});\n            if(stage.mapState==='mapped')stage.unmap();\n          }\n        })();\n      };\n    }\n    let runGpu;\n\n    let engine, initializing=false, failed=false;\n\n    function fail(message) {\n      if (failed) return;\n      failed=true;\n      // Never forward model diagnostics, exception text or document content.\n      self.postMessage({type:'error',message});\n    }\n\n    // The pack reader checks the selected model and vocabulary fingerprints.\n    // Recheck executable payloads at the point of use, before importing code.\n    async function verify(buffer,expected) {\n      if (!(buffer instanceof ArrayBuffer)) throw Error();\n      const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));\n      if (Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')!==expected) throw Error();\n    }\n\n    async function runtime({js,wasm}) {\n      await verify(js,'faff1ef6285b0d26f01787776fd49299dfb756ecb9688aa990c250e66797b47d');\n      await verify(wasm,'a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc');\n      self.loadBergamot=(await prepareRuntime(js))===js?imageDocsCPU:imageDocsGPU;\n      return new Promise((resolve,reject)=>{\n        const api=self.loadBergamot({\n          bindMatMul,wasmBinary:wasm, INITIAL_MEMORY:40*1024*1024,\n          print(){}, printErr(){}, onAbort(){reject(Error());},\n          onRuntimeInitialized(){queueMicrotask(()=>resolve(api));}\n        });\n      });\n    }\n\n    async function initialize(assets,direction) {\n      const pair=new Map([\n        ['en-zh-Hant',['en','zh-Hant']],['zh-Hant-en',['zh-Hant','en']],\n        ['en-ja',['en','ja']],['ja-en',['ja','en']]\n      ]).get(direction);\n      if (!pair) throw Error();\n      const vocabulary=direction==='ja-en'?['vocab']:['srcvocab','trgvocab'];\n      const api=await runtime(assets);\n      const vocab=new api.AlignedMemoryList();\n      const allocated=[];\n      const copy=(key,alignment=64)=>{\n        const bytes=assets[key];\n        if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength) throw Error();\n        const block=new api.AlignedMemory(bytes.byteLength,alignment);\n        allocated.push(block);\n        block.getByteArrayView().set(new Uint8Array(bytes));\n        return block;\n      };\n      try {\n        for(const key of vocabulary)vocab.push_back(copy(key));\n        // All four models have quantized weights with per-layer alpha values.\n        // Long source text is broken into additional sentences by the decoder.\n        const settings=[\n          'gemm-precision: int8shiftAlphaAll','cpu-threads: 0','workspace: 96',\n          'mini-batch-words: 512','max-length-break: 128','max-length-factor: 3.0',\n          'beam-size: 3','normalize: 1.0','alignment: soft',\n          'quiet: true','quiet-translation: true',''\n        ].join('\\n');\n        const model=new api.TranslationModel(...pair,settings,copy('model',256),copy('lex'),vocab,null);\n        const service=new api.BlockingService({cacheSize:0});\n        return {api,model,service};\n      } finally {\n        vocab.delete();\n        for(const memory of allocated)memory.delete();\n      }\n    }\n\n    async function translate(sentences) {\n      if(!Array.isArray(sentences) || sentences.length>64)throw Error();\n      const {api,model,service}=engine;\n      const input=new api.VectorString(), options=new api.VectorResponseOptions();\n      const output=sentences.slice(), positions=[];\n      let responses, length=0;\n      try {\n        for(const [i,text] of sentences.entries()){\n          if(typeof text!=='string' || text.includes('\\0') || (length+=text.length)>16384)throw Error();\n          if(!text.trim())continue;\n          positions.push(i);\n          input.push_back(text);\n          options.push_back({html:false,alignment:false,qualityScores:false});\n        }\n        if(!positions.length)return output;\n        responses=await service.translate(model,input,options);\n        if(responses.size()!==positions.length)throw Error();\n        for(const [j,i] of positions.entries()){\n          const response=responses.get(j);\n          try {\n            const value=response.getTranslatedText();\n            if(!response.size() || response.getOriginalText()!==sentences[i] ||\n               !value.trim() || value.includes('\\u0000'))throw Error();\n            for(let k=0;k<response.size();k++){\n              const source=response.getSourceSentence(k), target=response.getTranslatedSentence(k);\n              if(source.end>source.begin && target.end<=target.begin)throw Error();\n            }\n            output[i]=value;\n          } finally { response.delete(); }\n        }\n        return output;\n      } finally {\n        responses?.delete(); options.delete(); input.delete();\n      }\n    }\n\n    self.onmessage=async ({data})=>{\n      if(failed)return;\n      if(data?.type==='init' && !initializing && !engine){\n        initializing=true;gpuRequested=data.backend==='gpu';\n        try {\n          engine=await initialize(data.assets,data.direction);\n          if(!failed)self.postMessage({type:'ready'});\n        } catch { fail('init'); }\n        finally { initializing=false; }\n      } else if(data?.type==='translate' && engine) {\n        try { self.postMessage({type:'result',translations:await translate(data.sentences),status}); }\n        catch {\n          if(gpuRequested||!data.partial)return fail('translate');\n          // A failed sentence should not suppress neighbouring cells.\n          const translations=[];for(const sentence of data.sentences){\n            try{translations.push((await translate([sentence]))[0]);}catch{translations.push(null);}\n          }\n          self.postMessage({type:'result',translations,status});\n        }\n      } else fail('protocol');\n    };\n  }\n  if(typeof document==='undefined'){\n    runTranslationWorker();\n    if(self.name==='m4a-document')self.postMessage({type:'loaded'});\n  }\n  else if(location.protocol==='file:')globalThis.Pdf4AgentTranslationWorker=runTranslationWorker;\n})();\n"};
const bridgedDigest="d2bdef091df1cb7246d2a1f66c420aff923e4837197876011ccac8a0b1d00636";
const ns={};if(typeof document!=="undefined"){Object.assign(ns,{navigator,location});
/*! Model4Agent | MIT | Document assets. No model or document enters a retry. */
(() => {
  'use strict';
  if (typeof document === 'undefined' || ns.Model4AgentResources) return;
  const failure = reason => Object.assign(Error('Document engine unavailable'), {reason});
  function local(href) {
    const url = new URL(href, document.baseURI);
    if (!['http:','https:','file:'].includes(location.protocol) ||
        url.protocol !== location.protocol || url.origin !== location.origin ||
        url.host !== location.host || url.username || url.password) throw failure('gpu-origin');
    return url.href;
  }
  function wait(signal) {
    signal?.throwIfAborted();
    return new Promise((resolve,reject) => {
      const cancel = () => { clearTimeout(timer); reject(signal.reason); };
      const timer = setTimeout(() => { signal?.removeEventListener('abort',cancel); resolve(); },350);
      signal?.addEventListener('abort',cancel,{once:true});
    });
  }
  // Only an opaque script/worker load error gets one more request. Reuse the
  // exact URL and integrity pin, never synthetic cache-busting parameters.
  async function retry(start,signal,onRetry) {
    signal?.throwIfAborted();
    try { return await start(); }
    catch (e) {
      signal?.throwIfAborted();
      if (location.protocol==='file:' || e?.reason!=='gpu-resource') throw e;
      await wait(signal);
      signal?.throwIfAborted();
      onRetry?.();
      return start();
    }
  }
  function integrity(path) {
    const hash=ns.Pdf4AgentPins?.hashes?.[path];
    if (hash===undefined) return '';
    if (!/^[0-9a-f]{64}$/.test(hash)) throw failure('gpu-integrity');
    return 'sha256-'+btoa(hash.match(/../g).map(s=>String.fromCharCode(parseInt(s,16))).join(''));
  }
  // Read and release a script's export synchronously in its load event.
  async function script(path,href,signal,read,onRetry,pin=integrity(path)) {
    const url=local(href);
    return retry(()=>new Promise((resolve,reject)=>{
      const tag=document.createElement('script');
      const clean=()=>{
        clearTimeout(timer);
        tag.onload=tag.onerror=null;
        tag.remove();
        signal?.removeEventListener('abort',cancel);
      };
      const stop=error=>{
        clean();
        // Some engines finish an already-started script after remove().
        if(read)tag.onload=()=>{try{read(tag);}catch{}};
        reject(error);
      };
      const cancel=()=>stop(signal.reason);
      const timer=setTimeout(()=>stop(failure('gpu-resource-timeout')),45000);
      signal?.addEventListener('abort',cancel,{once:true});
      tag.onerror=()=>{clean();reject(failure('gpu-resource'));};
      tag.onload=()=>{
        clean();
        try {
          const value=read?read(tag):true;
          if(!value)throw Error();
          resolve(value);
        } catch {reject(failure('gpu-integrity'));}
      };
      if(pin && location.protocol!=='file:')tag.integrity=pin;
      try{tag.src=url;document.head.append(tag);}
      catch{clean();reject(failure('gpu-resource'));}
    }),signal,onRetry);
  }
  function scan(path,href,key,signal,onRetry) {
    return script(path,href,signal,()=>{
      const value=ns[key];
      delete ns[key];
      return value;
    },onRetry);
  }
  // HTTP entry policy forbids importing blob scripts from a blob worker.
  // Bootstrap a same-origin classic worker, then transfer models/pixels once.
  // A failed or cancelled bootstrap never receives any caller data.
  async function worker(href,signal,onRetry,correction=false) {
    const url=local(href);
    if(location.protocol==='file:')throw failure('gpu-origin');
    const name=correction?'m4a-document-correction':'m4a-document';
    return retry(()=>new Promise((resolve,reject)=>{
      let instance;
      try{instance=new Worker(url,{name});}
      catch{return reject(failure('gpu-worker'));}
      const finish=error=>{
        clearTimeout(timer);
        instance.onerror=instance.onmessageerror=instance.onmessage=null;
        signal?.removeEventListener('abort',cancel);
        if(error){instance.terminate();reject(error);}
        else resolve(instance);
      };
      const cancel=()=>finish(signal.reason);
      const timer=setTimeout(()=>finish(failure('gpu-resource-timeout')),45000);
      signal?.addEventListener('abort',cancel,{once:true});
      instance.onerror=event=>{event.preventDefault?.();finish(failure('gpu-resource'));};
      instance.onmessageerror=()=>finish(failure('gpu-worker'));
      instance.onmessage=({data})=>finish(data?.type==='loaded'?null:failure('gpu-worker'));
    }),signal,onRetry);
  }
  // These three scan models are WASM only. Avoid retaining progress
  // callbacks on a reusable worker, particularly across cancel and dispose.
  function scanRequest(worker,message,signal,progress,key) {
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const finish=(error,value)=>{
        clearTimeout(timer);
        worker.onerror=worker.onmessageerror=worker.onmessage=null;
        signal.removeEventListener('abort',cancel);
        if(error)reject(error);else resolve(value);
      };
      const cancel=()=>finish(signal.reason);
      const timer=setTimeout(()=>finish(failure('scan-timeout')),180000);
      signal.addEventListener('abort',cancel,{once:true});
      worker.onerror=worker.onmessageerror=()=>finish(failure('scan-worker'));
      worker.onmessage=({data})=>{
        if(data?.error)return finish(failure(data.reason==='scan-session'?'scan-session':'scan-run'));
        if(data?.progress){
          try{progress(data.progress);}catch(e){finish(e);}
        }else if(data && Object.hasOwn(data,key))finish(null,data[key]);
        else finish(failure('scan-worker'));
      };
      try{worker.postMessage(message,[message.rgba.buffer]);}
      catch{finish(failure('scan-worker'));}
    });
  }
  function scanned(notify,retried) {
    try {notify?.(Object.freeze({backend:'cpu',reason:'wasm-only',...(retried?{resourceRetried:true}:{})}));}
    catch {}
  }
  Object.defineProperty(ns,'Model4AgentResources',{
    value:Object.freeze({worker,script,scan,scanRequest,scanned}),configurable:false
  });
})();

ns.Pdf4AgentGlmPackInfo = {
  "version": "1.0.0",
  "bytes": 775849539,
  "sha256": "403b36f36d09d28d218ce54c01e5ae0da6dbaa516b5514c9ef02264b9da90a88",
  "chunkBytes": 16777216,
  "chunkSHA256": [
    "a4ae488439fe0588b5834f0bfb4cc6c9886f65b24e40f258c06482c798c2cfa5",
    "ccadfc0c66905095069a086f8a826ceab46338dbb3244c9fada0f8fffc4cedb4",
    "a13d086b9c856291369d4d2bc673a168f0184bc69e41d4baa406ac858e931e78",
    "39c22c016c30b12a40e124199f44ad1013aeb0d6096c4e6f76765e4fcc03a13b",
    "f122da30a0a80dbd10e0a9082df0e59235a7b757ecdb44d97430932730bc8b0a",
    "62df71daeb274340f3ba68688935e3aae79a6b0eb1753ac53b9dc636f1729d74",
    "5ad75c0c7c4c1739a2efa3c13b086a94b87c1585b2c04c255a2ae685e5d23125",
    "ea852493d53226fd5900da970af61608584c28659b06160ad0b730e66a0d2ebe",
    "e0283de259ac7863efbc947d05db33f003d5270ca4cf6ac354bf8d5a4448bda8",
    "dfd130a15d11ab078ae467f883f6ab4f811862cb840ad00d0c54161d010e7a96",
    "b7f1594ac5e21bf333e90bc4361674806ed45ec3782c2ed518172dd60424df2a",
    "05a4b2cda28b0daf2e782bd26c055ae570ca06862b2bb9122f06adebed694d4f",
    "da7f01eff9ddd624f5d55327af5fd400b60553c1f6430107c096bc8a7277c393",
    "ae9161a28fd8bcfde8f36216f7db776c47a2ab61a7181b2f68261cf9672e1e10",
    "9fe8bf1428eccd218ee6c11ca2f3ebba98c679657be2cf8426b1245ef458840d",
    "c7663ed32d97c01d5d7bc51ccb5194330849160fc86046277db1521aeec2a22b",
    "e272c0219c6dfc0dbf568926f839688b1ef6baa5eb5a3b1217f8198e265bca13",
    "424eb0e59fa84beba0419c6380d82ccb8ed09ea529df4a4cae96a721a3bfd663",
    "b9162e09d0724eedb2840a36c967e7af693e25908bbd4e69e81c8f2487adffc6",
    "fad96473368ecad908394f151578bb3c97116af1b6c5a21f311a43a4a94f9158",
    "bfa598412dec581265dad507c6eb86d647f2c9a947918d65690247ccfb2379f2",
    "d80ec2b10b14c4e255fde70cde0ecf6eee014f1b5bd799590d3c33ea6a3bbe0e",
    "c1eca8ffafe5115405ea57e0a9bca3b0e2ea82952276592eb403fff1785e6f89",
    "38e98d867948276cbd20fed92cee625ffde8a634853bd2d43ac070a356d93a30",
    "ccfdc75c9fa46d396fba7b061dc709621af40c40f86da2b696aa095db0677b1f",
    "ef8457da791b8bd5b23162ae28626a6de4fffe74a03a2bf5dcd9332a8bd6f869",
    "094c852b2c46dbdcf92f2cc423710c71d906c7e65aace816160c783a41f8aec4",
    "beaa7a30303fd7b941f8ed1ee7370f3a72f56da2551d29f5c5a76b9f6eaf0f29",
    "d566f5032fd5d991686cf82702da7312003678fea300d18e31340efc651436a2",
    "46cf2083917ef717f4e979fc84a8eeef5c7786119db791504fc556a325996003",
    "7812a2f3a1ea8d98fa1fe3434da2ba04bc6407298bccabccb2d018a667251db9",
    "0b62efbaa9d7507043d29956f99909a4cf7d82a58b67285dacd621e2d588dc4f",
    "a1dcbbc32e86ae5ab926864c21dde85981db720401d9e5823c388321a9f0ff13",
    "026deb2a88ca6af4532614ebfb9d320b1b127f9ec1da487ae79937ce5453351f",
    "2d1abd652a649db7e04e6a9754380a3019a7ab18da7e974a08389a6748a59f6e",
    "6bf79650d6e94b9d607c9cbf97e67035ef65d6d20b06db226d83c4a234ca88ae",
    "7da00e4e5593012605b2d721a22a526a153e60753c732f486041255ac398424d",
    "758766aaf27d75ed5c08c90b1144b68e57b3e3b7257507cda5044e95e318e377",
    "371faa92b46a0b1ad9d549b3432ba400a359747337f872076d7eb69391fbac1b",
    "bd98da49906d5d24c1ed3d0bc4b7a4f1290d9c4f54839f7bee258aab521dba7a",
    "c3dfd6ba3ec569c2f08278e10b97ae04d242f1b875d21ffcbd0385fc4671fc46",
    "1b0b1503bc67d018021fc195c354af121418e24a3037cd63c57641b90d0ea87f",
    "e70c3fca70963db3cccfdad1cdf1341375232a3bdb0e89820d5717a3d34e7c6a",
    "0ed5a9a7e04fdb5341d28278f8452330076d0775bd018cfb393416651f88a7ee",
    "135e959a095409fae405819cef99326c17a86786f172dfc3b5a286c3221bbf15",
    "ce277e576342276b19c4e3651d0b6fb54e59961dca134af32a327c8e184d0227",
    "ac4709b12746951c5aed72669e8017bc378019f25364f5edfdf89408c34f8f82"
  ],
  "files": [
    {
      "path": "model/chat_template.jinja",
      "offset": 505094,
      "bytes": 4606,
      "sha256": "062e7ee4cc8defa88a5938b5d456dc60366ffd80647f918946ee747bf09ddc7c"
    },
    {
      "path": "model/config.json",
      "offset": 509747,
      "bytes": 2022,
      "sha256": "8bf81b89d42ae98917084dfeaca5a1dc20ac20d6145f088ec2aac8840c1e4b9f"
    },
    {
      "path": "model/generation_config.json",
      "offset": 511827,
      "bytes": 166,
      "sha256": "8da3eae088e11c06a32660d428ce0ac170fefb50e6439469515c82f031d6be45"
    },
    {
      "path": "model/onnx/decoder_model_merged_q4.onnx",
      "offset": 512062,
      "bytes": 313836,
      "sha256": "65ba95641621739e5ba7da0aeab0acb2684d379ba502351c9d5ba3b92c44d2ff"
    },
    {
      "path": "model/onnx/decoder_model_merged_q4.onnx_data",
      "offset": 825972,
      "bytes": 373217280,
      "sha256": "a0e1b1af9019761f493e93502010c5602a88a222ad5149c713e3d1f890a779c4"
    },
    {
      "path": "model/onnx/embed_tokens_q4.onnx",
      "offset": 374043313,
      "bytes": 854,
      "sha256": "e65cf5c2a4c4cc11452e4559818853e9c3aed760b4043204ac27a1fe780a82cc"
    },
    {
      "path": "model/onnx/embed_tokens_q4.onnx_data",
      "offset": 374044233,
      "bytes": 58441728,
      "sha256": "5b285463da8b2a61a4cf4638320b45350199f231cce71ae7762afa9dd2d8bf39"
    },
    {
      "path": "model/onnx/vision_encoder_q4.onnx",
      "offset": 432486024,
      "bytes": 424697,
      "sha256": "23da873106bb5c2ffe544a338df577f5d60b555d8135eeebde5baefae560dea3"
    },
    {
      "path": "model/onnx/vision_encoder_q4.onnx_data",
      "offset": 432910789,
      "bytes": 304547840,
      "sha256": "58be7ff915214b0816f4392edd992af45fa097676f85d458e9576caefac5adab"
    },
    {
      "path": "model/preprocessor_config.json",
      "offset": 737458689,
      "bytes": 366,
      "sha256": "0d4b3cf5190e6b5b53ac52b1880b111163888bfc975db396561ee78887942fe4"
    },
    {
      "path": "model/processor_config.json",
      "offset": 737459112,
      "bytes": 1495,
      "sha256": "8dd8262e7ac5495801a1e6b8d6c6035331b2381b930b23eb262fc46604527074"
    },
    {
      "path": "model/tokenizer.json",
      "offset": 737460657,
      "bytes": 5420559,
      "sha256": "c3e229a66a06267194e62055f70cf5580af83b3582f46928fefee8cb9618f499"
    },
    {
      "path": "model/tokenizer_config.json",
      "offset": 742881273,
      "bytes": 5855,
      "sha256": "49feefa948a21a9386864992b4b5fb7cabc9866a71e57edecb13009afe118fa5"
    },
    {
      "path": "runtime/ort-wasm-simd-threaded.asyncify.mjs",
      "offset": 742887201,
      "bytes": 53057,
      "sha256": "0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611"
    },
    {
      "path": "runtime/ort-wasm-simd-threaded.asyncify.wasm",
      "offset": 742940332,
      "bytes": 26861777,
      "sha256": "49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082"
    },
    {
      "path": "runtime/transformers.min.js",
      "offset": 769802166,
      "bytes": 587917,
      "sha256": "8b5a3171f8876bab2b1820a7d65eb87628e3d30bb5ea85b9dd398e76eb34decb"
    }
  ]
};

/* Verify each ZIP range before exposing any model or executable bytes to the worker. */
(function (global) {
  'use strict';
  async function read(pack, signal, t, resourceProgress) {
    const info = global.Pdf4AgentGlmPackInfo;
    const invalid = () => Error(t('glmIncorrect'));
    const size = pack?.size ?? pack?.byteLength;
    if (!info || size !== info.bytes || !Array.isArray(info.files) ||
        info.chunkSHA256?.length !== Math.ceil(size / info.chunkBytes)) throw invalid();
    const view = pack instanceof Blob ? null : pack instanceof ArrayBuffer ? new Uint8Array(pack)
      : ArrayBuffer.isView(pack) ? new Uint8Array(pack.buffer, pack.byteOffset, pack.byteLength) : null;
    if (!view && !(pack instanceof Blob)) throw invalid();
    const files = Object.create(null);
    const report = (phase, loaded) => resourceProgress(0.025 + 0.06 * loaded / size,
      phase, phase, undefined, {loaded, total:size, unit:'bytes'});
    report('glmRead', 0);
    for (let i = 0; i < info.chunkSHA256.length; i++) {
      signal?.throwIfAborted();
      const start = i * info.chunkBytes, end = Math.min(start + info.chunkBytes, size);
      const chunk = view ? view.slice(start, end) : new Uint8Array(await pack.slice(start, end).arrayBuffer());
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', chunk));
      const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
      if (hex !== info.chunkSHA256[i]) throw invalid();
      signal?.throwIfAborted();
      for (const {path, offset, bytes} of info.files) {
        const left = Math.max(start, offset), right = Math.min(end, offset + bytes);
        if (right <= left) continue;
        files[path] ||= new Uint8Array(bytes);
        files[path].set(chunk.subarray(left - start, right - start), left - offset);
      }
      report('glmVerify', end);
    }
    return files;
  }
  global.Pdf4AgentGlmPack = Object.freeze({read});
})(ns);

// Generated by scripts/handwriting-pack.mjs from the verified release ZIP.
ns.Pdf4AgentHandwritingPackInfo = {
  "version": "1.0.0",
  "sha256": "0e35f80b3d59dad928cb820ae46ab674538b6584a86ce699f4a4a249dbca47c9",
  "files": {
    "ortJS": "runtime/ort.wasm.min.js",
    "wasmLoader": "runtime/ort-wasm-simd-threaded.mjs",
    "wasmBinary": "runtime/ort-wasm-simd-threaded.wasm",
    "recognizer": "models/PP-OCRv6_small_rec.onnx",
    "detector": "models/PP-OCRv6_tiny_det.onnx",
    "dictionary": "models/character-dictionary.json"
  }
};

/*! Model4Agent | MIT | Local Tesseract, PP-OCR and GLM-OCR sessions. */
(function (global) {
  'use strict';
  const base = new URL('../', document.currentScript?.src || document.baseURI);
  const noop = () => {};
  // The assets retain the public names used by previously released packs.
  // Only pack files verified by the pinned digest reach the worker.
  const languages = new Set(['eng', 'chi_tra', 'jpn']);
  const pageLayouts = Object.freeze({ auto: '3', block: '6', line: '7' });
  function abortError(t) { return new DOMException(t('cancelled'), 'AbortError'); }
  function check(signal, t) { if (signal && signal.aborted) throw abortError(t); }
  async function abortable(promise, signal, t) {
    if (!signal) return promise;
    check(signal, t);
    let listener;
    try { return await Promise.race([promise, new Promise((_, reject) => { listener = () => reject(abortError(t)); signal.addEventListener('abort', listener, { once: true }); })]); }
    finally { if (listener) signal.removeEventListener('abort', listener); }
  }
  function prepare(assets,name,signal) {
    return assets.prepareOne ? assets.prepareOne(name,signal) : assets.prepare(name);
  }
  async function printWorker({Tesseract, language, signal, t, resourceProgress, onPage, asset, assets, ocrWorker}) {
    let workerLanguage = language;
    const modelName = {name:language + '.traineddata.gz'};
    if (assets) {
      resourceProgress(0.02, 'languageModel', 'languageModel', modelName);
      await abortable(prepare(assets,language,signal), signal, t);
      workerLanguage = [{code:language, data:assets.bytes('vendor/tesseract/lang/' + language + '.traineddata.gz')}];
    }
    check(signal, t);
    resourceProgress(0.03, 'runtime', 'core');
    const stages = {
      'loading tesseract core': ['runtime', 'core', 0.03, 0.02],
      'initializing tesseract': ['runtime', 'printRuntime', 0.05, 0.02],
      'loading language traineddata': ['languageModel', 'languageModel', 0.07, 0.03],
      'initializing api': ['engineInit', 'engineInit', 0.10, 0.02]
    };
    const initializing = Tesseract.createWorker(workerLanguage, Tesseract.OEM.LSTM_ONLY, {
      workerPath: ocrWorker?.() || asset('vendor/tesseract/worker.min.js'), corePath: asset('vendor/tesseract/'), langPath: asset('vendor/tesseract/lang'),
      workerBlobURL: false, gzip: true, cacheMethod: 'none', legacyCore: false, legacyLang: false,
      logger: item => {
        const value = Math.max(0, Math.min(1, Number(item.progress) || 0));
        if (item.status === 'recognizing text') {
          onPage(value);
        } else if (stages[item.status]) {
          const [phase, key, start, span] = stages[item.status];
          const model = phase === 'languageModel';
          resourceProgress(start + span * value, phase, key, model ? modelName : undefined,
            model ? {loaded:Math.round(value * 100), total:100, unit:'percent'} : undefined);
        }
      },
      errorHandler: () => {}
    });
    // createWorker only exposes its public terminate method after startup.
    // An aborted initialization is terminated as soon as that handle exists.
    initializing.then(value => { if (signal?.aborted) value.terminate().catch(() => {}); }, () => {});
    return abortable(initializing, signal, t);
  }

  function readPackFile(file, signal, report) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      const abort = () => reader.abort();
      reader.onprogress = event => report(event.loaded);
      reader.onloadend = () => {
        signal?.removeEventListener('abort', abort);
        if (signal?.aborted) reject(signal.reason);
        else if (reader.error) reject(reader.error);
        else resolve(reader.result);
      };
      signal?.addEventListener('abort', abort, {once:true});
      reader.readAsArrayBuffer(file);
    });
  }

  async function unpack(pack, t, signal, resourceProgress, zipLibrary) {
    const info = global.Pdf4AgentHandwritingPackInfo;
    const size = pack?.size ?? pack?.byteLength;
    if (!(size > 0 && size <= 64 * 1048576)) throw Error(t('packIncorrect'));
    const read = loaded => resourceProgress(0.025 + 0.02 * loaded / size, 'packRead', 'packRead',
      undefined, {loaded, total:size, unit:'bytes'});
    let bytes = pack;
    if (pack instanceof Blob) {
      read(0);
      bytes = await readPackFile(pack, signal, read);
    }
    read(bytes.byteLength);
    signal?.throwIfAborted();
    resourceProgress(0.045, 'packVerify', 'packVerify');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = Array.from(digest, item => item.toString(16).padStart(2, '0')).join('');
    if (hex !== info.sha256) throw Error(t('packIncorrect'));
    signal?.throwIfAborted();
    const paths = Object.entries(info.files), total = paths.length;
    const parts = {};
    const unpacked = (name, loaded) => resourceProgress(0.05 + 0.04 * loaded / total,
      'packUnpack', 'packUnpack', {name}, {loaded, total, unit:'items'});
    const zip = await zipLibrary.loadAsync(bytes);
    for (const [index, [key, path]] of paths.entries()) {
      signal?.throwIfAborted();
      const name = path.split('/').pop();
      unpacked(name, index);
      parts[key] = await zip.file(path).async('uint8array');
      if (index + 1 === total) unpacked(name, total);
    }
    const {ortJS, wasmLoader, wasmBinary, ...models} = parts;
    return {runtime:{ortJS, wasmLoader, wasmBinary}, models};
  }

  function request(worker, message, transfers, signal, t, onStage, errorKey, gpu) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      let timer;
      const finish = (callback, value) => {
        clearTimeout(timer);
        worker.removeEventListener('message', reply);
        worker.removeEventListener('error', failure);
        worker.removeEventListener('messageerror', failure);
        signal?.removeEventListener('abort', abort);
        callback(value);
      };
      const failed = reason => finish(reject, Object.assign(Error(t(errorKey)),{canRetry:true,reason}));
      const failure = () => failed('gpu-worker');
      // Reset this watchdog on each completed band or initialization stage.
      // CPU inference can take considerably longer on low-power devices.
      const watch = () => {
        clearTimeout(timer);
        if (gpu) timer = setTimeout(()=>failed('gpu-timeout'),180000);
      };
      const reply = ({data}) => {
        if (!data) return failure();
        if (data.type === 'progress' || data.type === 'stage') {
          watch();
          try { onStage?.(data.stage, data); }
          catch (e) { finish(reject, e); }
        }
        else if (data.type === 'error') {
          const key = data.code === 'PACK_INVALID' ? 'glmIncorrect'
            : ['glmUnsupported','glmMemory','glmLimit','correctionUnavailable'].includes(data.code) ? data.code : errorKey;
          const reason = ['gpu-adapter','gpu-device','gpu-session','gpu-lost','gpu-validation'].includes(data.reason)
            ? data.reason : 'gpu-init';
          finish(reject, Object.assign(Error(t(key)),{reason,canRetry:!['PACK_INVALID','glmLimit','correctionUnavailable'].includes(data.code)}));
        }
        else if (message.type === 'init' ? data.type === 'ready' :
          data.type === 'result' && Array.isArray(data.lines)) finish(resolve, data);
        else failure();
      };
      const abort = () => finish(reject, new DOMException(t('cancelled'), 'AbortError'));
      worker.addEventListener('message', reply);
      worker.addEventListener('error', failure);
      worker.addEventListener('messageerror', failure);
      signal?.addEventListener('abort', abort, {once:true});
      watch();
      try { worker.postMessage(message, transfers); } catch { failure(); }
    });
  }

  // Apply only explicitly supplied user rules. Match the immutable raw PP
  // spelling so that accepted terms do not cascade or jump between lines.
  function buildTermIndex(terms) {
    if (!terms?.length) return;
    const byInitial = new Map();
    for (const term of terms) {
      const spelling = Array.from(term.from);
      const key = spelling[0];
      if (!byInitial.has(key)) byInitial.set(key,[]);
      byInitial.get(key).push({...term,spelling});
    }
    return byInitial;
  }
  function personalizeLine(line, index) {
    const raw = line.originalText ?? line.text;
    const chars = Array.from(raw), output = Array.from(line.text);
    for (let i=0; i<chars.length; i++) {
      const rules = index.get(chars[i]);
      if (!rules) continue;
      let preferred, priority = 0, votes = 0, ambiguous = false;
      for (const {spelling,left,right,to,count} of rules) {
        if (left && left !== chars[i-1] || right && right !== chars[i+spelling.length] ||
            !spelling.every((c,j) => chars[i+j] === c)) continue;
        // Prefer longer and more contextual matches. Within that group
        // weigh alternatives by observed confirmations, keeping PP on ties.
        const score = spelling.length * 3 + Number(Boolean(left)) + Number(Boolean(right));
        if (score > priority || score === priority && count > votes) {
          preferred = to;
          priority = score;
          votes = count;
          ambiguous = false;
        } else if (score === priority && count === votes && preferred !== to) ambiguous = true;
      }
      if (preferred && !ambiguous) {
        const replacement = Array.from(preferred);
        replacement.forEach((c,j) => { output[i+j] = c; });
        i += replacement.length - 1;
      }
    }
    return {...line,originalText:raw,text:output.join('')};
  }

  // A session owns its worker. close() interrupts a pending request and
  // releases temporary URLs even when initialization or cancellation fails.
  function lifetime(parent, t, dispose) {
    check(parent, t);
    const controller = new AbortController();
    const signal = controller.signal;
    function close() {
      if (signal.aborted) return;
      parent?.removeEventListener('abort', close);
      controller.abort(abortError(t));
      dispose();
    }
    parent?.addEventListener('abort', close, {once:true});
    return {signal, close};
  }

  async function decodeAccelerator(parts) {
    try {
      const hashes = /* PARTS */ ["3826b4be5654b2c7c8b1f7f3b2dd6fb370ade1019e9be386b047d1f66b221568","ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec"];
      if (!Array.isArray(parts) || parts.length !== hashes.length) throw Error();
      return await Promise.all(parts.map(async (s, i) => {
        const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(s) : Uint8Array.from(atob(s),c=>c.charCodeAt(0));
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        const data = await new Response(stream).arrayBuffer();
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
        if (Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('') !== hashes[i]) throw Error();
        return new Blob([data],{type:i?'application/wasm':'text/javascript'});
      }));
    } catch {throw Object.assign(Error('Invalid acceleration resources'),{reason:'gpu-integrity'});}
  }
  // Share downloads, but cancelling one document must not cancel any other.
  const accelerators = new Map();
  async function accelerator(asset,signal,t,onRetry) {
    check(signal,t);
    const path='js/ocr-accelerator.js',url=new URL(asset(path),document.baseURI).href;
    let entry=accelerators.get(url);
    if (!entry) {
      entry={controller:new AbortController(),users:new Set()};
      const pin = /* SRI */ "sha256-14ogjjo6eGjhYTK//FkXlc8/60h8Q66k+1OntsCJ2sc=";
      entry.task=global.Model4AgentResources.script(path,url,entry.controller.signal,tag=>{
        const parts=tag.m4aParts;
        delete tag.m4aParts;
        return parts;
      },()=>{for(const notify of entry.users)notify();},pin)
        .then(decodeAccelerator).then(value=>{entry.ready=true;return value;});
      accelerators.set(url,entry);
    }
    entry.users.add(onRetry);
    try {return await abortable(entry.task,signal,t);}
    finally {
      entry.users.delete(onRetry);
      if (!entry.ready && !entry.users.size && accelerators.get(url)===entry) {
        accelerators.delete(url);
        entry.controller.abort();
      }
    }
  }
  async function hardware() {
    let timer;
    try {
      const adapter = await Promise.race([
        global.navigator.gpu?.requestAdapter({powerPreference:'high-performance'}),
        new Promise(resolve => { timer=setTimeout(()=>resolve('timeout'),10000); })
      ]);
      if(adapter==='timeout')return 'gpu-adapter-timeout';
      return adapter && !adapter.info?.isFallbackAdapter ? 'hardware' : 'unavailable';
    } catch {return 'gpu-adapter';}
    finally {clearTimeout(timer);}
  }
  function gpuFailure(e, signal) {
    return e?.canRetry && e.name !== 'AbortError' && !signal.aborted;
  }


  function create({
    backend = 'auto', onBackend = noop,
    asset = path => new URL(path, base).href,
    assets, ocrWorker, zip = global.JSZip, t = key => key
  } = {}) {
    if (!['auto','cpu','gpu','webgpu'].includes(backend)) throw Error(t('mode'));
    function notify(mode, device, reason, retried) {
      try { onBackend(Object.freeze({mode,backend:device,reason,...(retried?{resourceRetried:true}:{})})); }
      catch { /* An observer cannot abort or retain a worker. */ }
    }
    async function print({
      language = 'eng', layout = 'auto', signal: parent, resourceProgress = noop,
      onPage = noop, boxes = false
    } = {}) {
      if (!languages.has(language)) throw Error(t('language'));
      if (!boxes && !Object.hasOwn(pageLayouts, layout)) throw Error(t('layout'));
      let worker;
      const {signal,close} = lifetime(parent, t, () => worker?.terminate().catch(noop));
      try {
        const script = 'vendor/tesseract/tesseract.esm.min.js';
        if (assets) await abortable(prepare(assets,'ocr',signal), signal, t);
        check(signal, t);
        const {default:Tesseract} = await abortable(assets.module(script,signal),signal,t);
        check(signal, t);
        worker = await printWorker({Tesseract, language, signal, t, resourceProgress, onPage, asset, assets, ocrWorker});
        check(signal, t);
        // Automatic segmentation for CJK, sparse labels for unsegmented English cells.
        const mode = Object.hasOwn(pageLayouts,layout) ? pageLayouts[layout] : (language === 'eng' ? '11' : '3');
        await abortable(worker.setParameters({user_defined_dpi:boxes ? '216' : '150', tessedit_pageseg_mode:mode}), signal, t);
        check(signal, t);
        async function recognize(image, {pdfTitle} = {}) {
          check(signal, t);
          // Serialize before posting to the worker so cancellation during PNG
          // encoding cannot send a late request to a terminated worker.
          if (typeof image?.toBlob === 'function') {
            const png = await abortable(new Promise(resolve => image.toBlob(resolve)), signal, t);
            if (!png) throw Error(t('failed'));
            image = await abortable(png.arrayBuffer(), signal, t);
            check(signal, t);
          }
          const options = pdfTitle ? {pdfTitle,pdfTextOnly:false} : {};
          const output = boxes ? {blocks:true} : {pdf:!!pdfTitle,text:true};
          const result = await abortable(worker.recognize(image, options, output), signal, t);
          check(signal, t);
          return result.data;
        }
        notify('print','cpu','wasm-only');
        return Object.freeze({recognize, close,backend:'cpu'});
      } catch (error) {
        close();
        throw error;
      }
    }

    async function recognizeLines(image, {language,layout,signal,onProgress = noop} = {}) {
      if (!languages.has(language)) throw Error(t('language'));
      let session, done = false, fraction = 0;
      const report = value => {
        if (!done && !signal?.aborted) onProgress(fraction = Math.max(fraction, value));
      };
      try {
        session = await print({language, layout:layout ?? null, signal, boxes:true,
          resourceProgress:report, onPage:value => report(0.12 + 0.88 * value)});
        const data = await session.recognize(image);
        return data.blocks || [];
      } finally {
        done = true;
        session?.close();
      }
    }

    async function checkMode(mode) {
      if (!['handwriting','glm','print'].includes(mode)) throw Error(t('mode'));
    }

    async function handwriting(options={}) {
      const mode=options.mode || 'handwriting';
      const {signal,close}=lifetime(options.signal, t, () => current?.close());
      let current, gpu=false, busy=false, retried=false;
      const onRetry=()=>{retried=true;};
      async function start(reason) {
        current?.close();
        current=undefined;
        check(signal,t);
        current=await startHandwriting({...options,signal,gpu,onRetry});
        check(signal,t);
        notify(mode,gpu?'webgpu':'cpu',reason,retried);
      }
      try {
        // Small PP jobs often finish on CPU before WebGPU can compile its first shaders.
        // Provisional breakpoints from 4 small lines and a 20-line composite.
        const small=backend==='auto' && mode==='handwriting' &&
          options.pageCount>0 && options.pageCount<16 && options.documentPixels>0 && options.documentPixels<3000000;
        const selected=small?'short-job':backend==='cpu'?'requested':await abortable(hardware(),signal,t);
        gpu=selected==='hardware';
        try {await start(selected);}
        catch(e) {
          if (!gpu || !gpuFailure(e,signal)) throw e;
          gpu=false;
          await start(e.reason || 'gpu-init');
        }
      } catch(e) { close(); throw e; }
      async function recognize(image, params) {
        check(signal,t);
        if (busy) throw Error(t(mode==='glm'?'glmFailure':'handFailure'));
        busy=true;
        try {
          if (!gpu) return await current.recognize(image,params);
          const {data,width,height}=image;
          if (!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<=0||height<=0||
              width*height>16000000||data?.byteLength!==width*height*4)
            throw Error(t(mode==='glm'?'glmLimit':'handFailure'));
          // Keep a private copy because posting the page transfers its backing store.
          const retry={data:data.slice(),width,height};
          try { return await current.recognize(image,params); }
          catch(e) {
            if (!gpuFailure(e,signal)) throw e;
            gpu=false;
            try { await start('gpu-run'); }
            catch(error) { close(); throw error; }
            return await current.recognize(retry,params);
          }
        } finally { busy=false; }
      }
      return Object.freeze({recognize,close,get backend(){return gpu?'webgpu':'cpu';}});
    }


    async function startHandwriting({gpu,onRetry,
      mode='handwriting',pack,smartCorrection=true,personalTerms,signal:parent,resourceProgress=noop
    } = {}) {
      const glm = mode === 'glm', errorKey = glm ? 'glmFailure' : 'handFailure';
      if (mode !== 'handwriting' && !glm) throw Error(t('mode'));
      if (!pack) throw Error(t(glm ? 'glmMissing' : 'packMissing'));
      check(parent, t);
      await checkMode(mode);
      smartCorrection = !glm && smartCorrection !== false && smartCorrection !== 'false';
      const index = smartCorrection && buildTermIndex(personalTerms);
      let worker,workerURL;
      const {signal,close} = lifetime(parent, t, () => {
        worker?.terminate();
        if (workerURL) URL.revokeObjectURL(workerURL);
      });
      try {
        const parts = glm ? {files:await global.Pdf4AgentGlmPack.read(pack, signal, t, resourceProgress)}
          : await unpack(pack, t, signal, resourceProgress, zip);
        signal?.throwIfAborted();
        resourceProgress(0.09, glm ? 'glmRuntime' : 'runtime', glm ? 'glmRuntime' : 'handRuntime');
        let ppGPU;
        if (gpu && !glm) {
          try {ppGPU=await accelerator(asset,signal,t,onRetry);}
          catch(e) {
            check(signal,t);
            const reason=['gpu-origin','gpu-resource','gpu-resource-timeout','gpu-integrity'].includes(e?.reason)?e.reason:'gpu-resource';
            throw Object.assign(Error(t(errorKey)),{canRetry:true,reason});
          }
        }
        check(signal,t);
        try {
          workerURL=imageWorkerURL(glm,parts,ppGPU);
          worker=new Worker(workerURL);
          if(signal.aborted)worker.terminate();
          check(signal,t);
        } catch(e) {
          check(signal,t);
          // Both processors depend on this worker. Never redownload an
          // unavailable common worker as part of a CPU retry.
          throw Object.assign(Error(t(errorKey)),{reason:e?.reason || 'gpu-worker'});
        }
        const assets = glm ? Object.values(parts.files) : [...Object.values(parts.runtime), ...Object.values(parts.models)];
        const buffers = [...new Set(assets.map(data => data.buffer))];
        await request(worker, {type:'init', ...parts, gpu, ppGPU, smartCorrection, reportProgress:true}, buffers, signal, t, stage => {
          if (glm && stage === 'model') resourceProgress(0.10, 'glmModel', 'glmModel');
          if (stage === 'detector') resourceProgress(0.10, stage, stage);
          if (stage === 'recognizer') resourceProgress(0.11, stage, stage);
          if (stage === 'correction') resourceProgress(0.115, stage, stage);
        }, errorKey, gpu);
        check(signal, t);
        let busy = false;
        async function recognize({data:rgba,width,height}, {scale=3,onProgress} = {}) {
          check(signal, t);
          if (busy) throw Error(t(errorKey));
          busy = true;
          try {
            const {lines} = await request(worker, {type:'page',rgba,width,height,scale},
              [rgba.buffer], signal, t, glm ? onProgress : undefined, errorKey, gpu);
            check(signal, t);
            return index ? lines.map(line => personalizeLine(line,index)) : lines;
          } finally {
            busy = false;
          }
        }
        return Object.freeze({recognize,close});
      } catch (error) {
        close();
        throw error;
      }
    }
    return Object.freeze({print,recognizeLines,handwriting,checkMode});
  }
  global.Model4AgentOCR = Object.freeze({create,languages:Object.freeze([...languages])});
})(ns);

}
var printWrapper = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var stdin_exports = {};
  __export(stdin_exports, {
    default: () => tesseract_min
  });
  function getDefaultExportFromCjs(x) {
    return x && x.__esModule && Object.prototype.hasOwnProperty.call(x, "default") ? x["default"] : x;
  }
  var tesseract_min$1 = { exports: {} };
  /*! For license information please see tesseract.min.js.LICENSE.txt */
  (function(module, exports) {
    !(function(t, r) {
      module.exports = r();
    })(self, (() => (() => {
      var t = { 30: (t2, r2, e2) => {
        function n(t3) {
          return n = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, n(t3);
        }
        var o = (function(t3) {
          var r3, e3 = Object.prototype, o2 = e3.hasOwnProperty, i = Object.defineProperty || function(t4, r4, e4) {
            t4[r4] = e4.value;
          }, a = "function" == typeof Symbol ? Symbol : {}, c = a.iterator || "@@iterator", u = a.asyncIterator || "@@asyncIterator", f = a.toStringTag || "@@toStringTag";
          function s(t4, r4, e4) {
            return Object.defineProperty(t4, r4, { value: e4, enumerable: true, configurable: true, writable: true }), t4[r4];
          }
          try {
            s({}, "");
          } catch (t4) {
            s = function(t5, r4, e4) {
              return t5[r4] = e4;
            };
          }
          function l(t4, r4, e4, n2) {
            var o3 = r4 && r4.prototype instanceof m ? r4 : m, a2 = Object.create(o3.prototype), c2 = new N(n2 || []);
            return i(a2, "_invoke", { value: P(t4, e4, c2) }), a2;
          }
          function h(t4, r4, e4) {
            try {
              return { type: "normal", arg: t4.call(r4, e4) };
            } catch (t5) {
              return { type: "throw", arg: t5 };
            }
          }
          t3.wrap = l;
          var p = "suspendedStart", y = "suspendedYield", v = "executing", d = "completed", g = {};
          function m() {
          }
          function b() {
          }
          function w() {
          }
          var L = {};
          s(L, c, (function() {
            return this;
          }));
          var x = Object.getPrototypeOf, E = x && x(x(A([])));
          E && E !== e3 && o2.call(E, c) && (L = E);
          var O = w.prototype = m.prototype = Object.create(L);
          function S(t4) {
            ["next", "throw", "return"].forEach((function(r4) {
              s(t4, r4, (function(t5) {
                return this._invoke(r4, t5);
              }));
            }));
          }
          function j(t4, r4) {
            function e4(i2, a3, c2, u2) {
              var f2 = h(t4[i2], t4, a3);
              if ("throw" !== f2.type) {
                var s2 = f2.arg, l2 = s2.value;
                return l2 && "object" === n(l2) && o2.call(l2, "__await") ? r4.resolve(l2.__await).then((function(t5) {
                  e4("next", t5, c2, u2);
                }), (function(t5) {
                  e4("throw", t5, c2, u2);
                })) : r4.resolve(l2).then((function(t5) {
                  s2.value = t5, c2(s2);
                }), (function(t5) {
                  return e4("throw", t5, c2, u2);
                }));
              }
              u2(f2.arg);
            }
            var a2;
            i(this, "_invoke", { value: function(t5, n2) {
              function o3() {
                return new r4((function(r5, o4) {
                  e4(t5, n2, r5, o4);
                }));
              }
              return a2 = a2 ? a2.then(o3, o3) : o3();
            } });
          }
          function P(t4, r4, e4) {
            var n2 = p;
            return function(o3, i2) {
              if (n2 === v) throw new Error("Generator is already running");
              if (n2 === d) {
                if ("throw" === o3) throw i2;
                return G();
              }
              for (e4.method = o3, e4.arg = i2; ; ) {
                var a2 = e4.delegate;
                if (a2) {
                  var c2 = _(a2, e4);
                  if (c2) {
                    if (c2 === g) continue;
                    return c2;
                  }
                }
                if ("next" === e4.method) e4.sent = e4._sent = e4.arg;
                else if ("throw" === e4.method) {
                  if (n2 === p) throw n2 = d, e4.arg;
                  e4.dispatchException(e4.arg);
                } else "return" === e4.method && e4.abrupt("return", e4.arg);
                n2 = v;
                var u2 = h(t4, r4, e4);
                if ("normal" === u2.type) {
                  if (n2 = e4.done ? d : y, u2.arg === g) continue;
                  return { value: u2.arg, done: e4.done };
                }
                "throw" === u2.type && (n2 = d, e4.method = "throw", e4.arg = u2.arg);
              }
            };
          }
          function _(t4, e4) {
            var n2 = e4.method, o3 = t4.iterator[n2];
            if (o3 === r3) return e4.delegate = null, "throw" === n2 && t4.iterator.return && (e4.method = "return", e4.arg = r3, _(t4, e4), "throw" === e4.method) || "return" !== n2 && (e4.method = "throw", e4.arg = new TypeError("The iterator does not provide a '" + n2 + "' method")), g;
            var i2 = h(o3, t4.iterator, e4.arg);
            if ("throw" === i2.type) return e4.method = "throw", e4.arg = i2.arg, e4.delegate = null, g;
            var a2 = i2.arg;
            return a2 ? a2.done ? (e4[t4.resultName] = a2.value, e4.next = t4.nextLoc, "return" !== e4.method && (e4.method = "next", e4.arg = r3), e4.delegate = null, g) : a2 : (e4.method = "throw", e4.arg = new TypeError("iterator result is not an object"), e4.delegate = null, g);
          }
          function k(t4) {
            var r4 = { tryLoc: t4[0] };
            1 in t4 && (r4.catchLoc = t4[1]), 2 in t4 && (r4.finallyLoc = t4[2], r4.afterLoc = t4[3]), this.tryEntries.push(r4);
          }
          function T(t4) {
            var r4 = t4.completion || {};
            r4.type = "normal", delete r4.arg, t4.completion = r4;
          }
          function N(t4) {
            this.tryEntries = [{ tryLoc: "root" }], t4.forEach(k, this), this.reset(true);
          }
          function A(t4) {
            if (t4) {
              var e4 = t4[c];
              if (e4) return e4.call(t4);
              if ("function" == typeof t4.next) return t4;
              if (!isNaN(t4.length)) {
                var n2 = -1, i2 = function e5() {
                  for (; ++n2 < t4.length; ) if (o2.call(t4, n2)) return e5.value = t4[n2], e5.done = false, e5;
                  return e5.value = r3, e5.done = true, e5;
                };
                return i2.next = i2;
              }
            }
            return { next: G };
          }
          function G() {
            return { value: r3, done: true };
          }
          return b.prototype = w, i(O, "constructor", { value: w, configurable: true }), i(w, "constructor", { value: b, configurable: true }), b.displayName = s(w, f, "GeneratorFunction"), t3.isGeneratorFunction = function(t4) {
            var r4 = "function" == typeof t4 && t4.constructor;
            return !!r4 && (r4 === b || "GeneratorFunction" === (r4.displayName || r4.name));
          }, t3.mark = function(t4) {
            return Object.setPrototypeOf ? Object.setPrototypeOf(t4, w) : (t4.__proto__ = w, s(t4, f, "GeneratorFunction")), t4.prototype = Object.create(O), t4;
          }, t3.awrap = function(t4) {
            return { __await: t4 };
          }, S(j.prototype), s(j.prototype, u, (function() {
            return this;
          })), t3.AsyncIterator = j, t3.async = function(r4, e4, n2, o3, i2) {
            void 0 === i2 && (i2 = Promise);
            var a2 = new j(l(r4, e4, n2, o3), i2);
            return t3.isGeneratorFunction(e4) ? a2 : a2.next().then((function(t4) {
              return t4.done ? t4.value : a2.next();
            }));
          }, S(O), s(O, f, "Generator"), s(O, c, (function() {
            return this;
          })), s(O, "toString", (function() {
            return "[object Generator]";
          })), t3.keys = function(t4) {
            var r4 = Object(t4), e4 = [];
            for (var n2 in r4) e4.push(n2);
            return e4.reverse(), function t5() {
              for (; e4.length; ) {
                var n3 = e4.pop();
                if (n3 in r4) return t5.value = n3, t5.done = false, t5;
              }
              return t5.done = true, t5;
            };
          }, t3.values = A, N.prototype = { constructor: N, reset: function(t4) {
            if (this.prev = 0, this.next = 0, this.sent = this._sent = r3, this.done = false, this.delegate = null, this.method = "next", this.arg = r3, this.tryEntries.forEach(T), !t4) for (var e4 in this) "t" === e4.charAt(0) && o2.call(this, e4) && !isNaN(+e4.slice(1)) && (this[e4] = r3);
          }, stop: function() {
            this.done = true;
            var t4 = this.tryEntries[0].completion;
            if ("throw" === t4.type) throw t4.arg;
            return this.rval;
          }, dispatchException: function(t4) {
            if (this.done) throw t4;
            var e4 = this;
            function n2(n3, o3) {
              return c2.type = "throw", c2.arg = t4, e4.next = n3, o3 && (e4.method = "next", e4.arg = r3), !!o3;
            }
            for (var i2 = this.tryEntries.length - 1; i2 >= 0; --i2) {
              var a2 = this.tryEntries[i2], c2 = a2.completion;
              if ("root" === a2.tryLoc) return n2("end");
              if (a2.tryLoc <= this.prev) {
                var u2 = o2.call(a2, "catchLoc"), f2 = o2.call(a2, "finallyLoc");
                if (u2 && f2) {
                  if (this.prev < a2.catchLoc) return n2(a2.catchLoc, true);
                  if (this.prev < a2.finallyLoc) return n2(a2.finallyLoc);
                } else if (u2) {
                  if (this.prev < a2.catchLoc) return n2(a2.catchLoc, true);
                } else {
                  if (!f2) throw new Error("try statement without catch or finally");
                  if (this.prev < a2.finallyLoc) return n2(a2.finallyLoc);
                }
              }
            }
          }, abrupt: function(t4, r4) {
            for (var e4 = this.tryEntries.length - 1; e4 >= 0; --e4) {
              var n2 = this.tryEntries[e4];
              if (n2.tryLoc <= this.prev && o2.call(n2, "finallyLoc") && this.prev < n2.finallyLoc) {
                var i2 = n2;
                break;
              }
            }
            i2 && ("break" === t4 || "continue" === t4) && i2.tryLoc <= r4 && r4 <= i2.finallyLoc && (i2 = null);
            var a2 = i2 ? i2.completion : {};
            return a2.type = t4, a2.arg = r4, i2 ? (this.method = "next", this.next = i2.finallyLoc, g) : this.complete(a2);
          }, complete: function(t4, r4) {
            if ("throw" === t4.type) throw t4.arg;
            return "break" === t4.type || "continue" === t4.type ? this.next = t4.arg : "return" === t4.type ? (this.rval = this.arg = t4.arg, this.method = "return", this.next = "end") : "normal" === t4.type && r4 && (this.next = r4), g;
          }, finish: function(t4) {
            for (var r4 = this.tryEntries.length - 1; r4 >= 0; --r4) {
              var e4 = this.tryEntries[r4];
              if (e4.finallyLoc === t4) return this.complete(e4.completion, e4.afterLoc), T(e4), g;
            }
          }, catch: function(t4) {
            for (var r4 = this.tryEntries.length - 1; r4 >= 0; --r4) {
              var e4 = this.tryEntries[r4];
              if (e4.tryLoc === t4) {
                var n2 = e4.completion;
                if ("throw" === n2.type) {
                  var o3 = n2.arg;
                  T(e4);
                }
                return o3;
              }
            }
            throw new Error("illegal catch attempt");
          }, delegateYield: function(t4, e4, n2) {
            return this.delegate = { iterator: A(t4), resultName: e4, nextLoc: n2 }, "next" === this.method && (this.arg = r3), g;
          } }, t3;
        })("object" === n(t2 = e2.nmd(t2)) ? t2.exports : {});
        try {
          regeneratorRuntime = o;
        } catch (t3) {
          "object" === ("undefined" == typeof globalThis ? "undefined" : n(globalThis)) ? globalThis.regeneratorRuntime = o : Function("r", "regeneratorRuntime = r")(o);
        }
      }, 35: (t2, r2, e2) => {
        function n(t3) {
          return n = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, n(t3);
        }
        function o(t3, r3) {
          var e3 = Object.keys(t3);
          if (Object.getOwnPropertySymbols) {
            var n2 = Object.getOwnPropertySymbols(t3);
            r3 && (n2 = n2.filter((function(r4) {
              return Object.getOwnPropertyDescriptor(t3, r4).enumerable;
            }))), e3.push.apply(e3, n2);
          }
          return e3;
        }
        function i(t3, r3, e3) {
          return (r3 = (function(t4) {
            var r4 = (function(t5) {
              if ("object" != n(t5) || !t5) return t5;
              var r5 = t5[Symbol.toPrimitive];
              if (void 0 !== r5) {
                var e4 = r5.call(t5, "string");
                if ("object" != n(e4)) return e4;
                throw new TypeError("@@toPrimitive must return a primitive value.");
              }
              return String(t5);
            })(t4);
            return "symbol" == n(r4) ? r4 : r4 + "";
          })(r3)) in t3 ? Object.defineProperty(t3, r3, { value: e3, enumerable: true, configurable: true, writable: true }) : t3[r3] = e3, t3;
        }
        var a = "browser" === e2(938)("type") ? function(t3) {
          return new URL(t3, window.location.href).href;
        } : function(t3) {
          return t3;
        };
        t2.exports = function(t3) {
          var r3 = (function(t4) {
            for (var r4 = 1; r4 < arguments.length; r4++) {
              var e3 = null != arguments[r4] ? arguments[r4] : {};
              r4 % 2 ? o(Object(e3), true).forEach((function(r5) {
                i(t4, r5, e3[r5]);
              })) : Object.getOwnPropertyDescriptors ? Object.defineProperties(t4, Object.getOwnPropertyDescriptors(e3)) : o(Object(e3)).forEach((function(r5) {
                Object.defineProperty(t4, r5, Object.getOwnPropertyDescriptor(e3, r5));
              }));
            }
            return t4;
          })({}, t3);
          return ["corePath", "workerPath", "langPath"].forEach((function(e3) {
            t3[e3] && (r3[e3] = a(r3[e3]));
          })), r3;
        };
      }, 65: function(t2, r2) {
        var e2 = this, n = false;
        r2.logging = n, r2.setLogging = function(t3) {
          n = t3;
        }, r2.log = function() {
          for (var t3 = arguments.length, r3 = new Array(t3), o = 0; o < t3; o++) r3[o] = arguments[o];
          return n ? console.log.apply(e2, r3) : null;
        };
      }, 70: (t2) => {
        t2.exports = function(t3, r2) {
          return "".concat(t3, "-").concat(r2, "-").concat(Math.random().toString(16).slice(3, 8));
        };
      }, 130: (t2) => {
        function r2(t3) {
          return r2 = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, r2(t3);
        }
        function e2() {
          e2 = function() {
            return n2;
          };
          var t3, n2 = {}, o2 = Object.prototype, i2 = o2.hasOwnProperty, a2 = Object.defineProperty || function(t4, r3, e3) {
            t4[r3] = e3.value;
          }, c = "function" == typeof Symbol ? Symbol : {}, u = c.iterator || "@@iterator", f = c.asyncIterator || "@@asyncIterator", s = c.toStringTag || "@@toStringTag";
          function l(t4, r3, e3) {
            return Object.defineProperty(t4, r3, { value: e3, enumerable: true, configurable: true, writable: true }), t4[r3];
          }
          try {
            l({}, "");
          } catch (t4) {
            l = function(t5, r3, e3) {
              return t5[r3] = e3;
            };
          }
          function h(t4, r3, e3, n3) {
            var o3 = r3 && r3.prototype instanceof b ? r3 : b, i3 = Object.create(o3.prototype), c2 = new A(n3 || []);
            return a2(i3, "_invoke", { value: _(t4, e3, c2) }), i3;
          }
          function p(t4, r3, e3) {
            try {
              return { type: "normal", arg: t4.call(r3, e3) };
            } catch (t5) {
              return { type: "throw", arg: t5 };
            }
          }
          n2.wrap = h;
          var y = "suspendedStart", v = "suspendedYield", d = "executing", g = "completed", m = {};
          function b() {
          }
          function w() {
          }
          function L() {
          }
          var x = {};
          l(x, u, (function() {
            return this;
          }));
          var E = Object.getPrototypeOf, O = E && E(E(G([])));
          O && O !== o2 && i2.call(O, u) && (x = O);
          var S = L.prototype = b.prototype = Object.create(x);
          function j(t4) {
            ["next", "throw", "return"].forEach((function(r3) {
              l(t4, r3, (function(t5) {
                return this._invoke(r3, t5);
              }));
            }));
          }
          function P(t4, e3) {
            function n3(o4, a3, c2, u2) {
              var f2 = p(t4[o4], t4, a3);
              if ("throw" !== f2.type) {
                var s2 = f2.arg, l2 = s2.value;
                return l2 && "object" == r2(l2) && i2.call(l2, "__await") ? e3.resolve(l2.__await).then((function(t5) {
                  n3("next", t5, c2, u2);
                }), (function(t5) {
                  n3("throw", t5, c2, u2);
                })) : e3.resolve(l2).then((function(t5) {
                  s2.value = t5, c2(s2);
                }), (function(t5) {
                  return n3("throw", t5, c2, u2);
                }));
              }
              u2(f2.arg);
            }
            var o3;
            a2(this, "_invoke", { value: function(t5, r3) {
              function i3() {
                return new e3((function(e4, o4) {
                  n3(t5, r3, e4, o4);
                }));
              }
              return o3 = o3 ? o3.then(i3, i3) : i3();
            } });
          }
          function _(r3, e3, n3) {
            var o3 = y;
            return function(i3, a3) {
              if (o3 === d) throw Error("Generator is already running");
              if (o3 === g) {
                if ("throw" === i3) throw a3;
                return { value: t3, done: true };
              }
              for (n3.method = i3, n3.arg = a3; ; ) {
                var c2 = n3.delegate;
                if (c2) {
                  var u2 = k(c2, n3);
                  if (u2) {
                    if (u2 === m) continue;
                    return u2;
                  }
                }
                if ("next" === n3.method) n3.sent = n3._sent = n3.arg;
                else if ("throw" === n3.method) {
                  if (o3 === y) throw o3 = g, n3.arg;
                  n3.dispatchException(n3.arg);
                } else "return" === n3.method && n3.abrupt("return", n3.arg);
                o3 = d;
                var f2 = p(r3, e3, n3);
                if ("normal" === f2.type) {
                  if (o3 = n3.done ? g : v, f2.arg === m) continue;
                  return { value: f2.arg, done: n3.done };
                }
                "throw" === f2.type && (o3 = g, n3.method = "throw", n3.arg = f2.arg);
              }
            };
          }
          function k(r3, e3) {
            var n3 = e3.method, o3 = r3.iterator[n3];
            if (o3 === t3) return e3.delegate = null, "throw" === n3 && r3.iterator.return && (e3.method = "return", e3.arg = t3, k(r3, e3), "throw" === e3.method) || "return" !== n3 && (e3.method = "throw", e3.arg = new TypeError("The iterator does not provide a '" + n3 + "' method")), m;
            var i3 = p(o3, r3.iterator, e3.arg);
            if ("throw" === i3.type) return e3.method = "throw", e3.arg = i3.arg, e3.delegate = null, m;
            var a3 = i3.arg;
            return a3 ? a3.done ? (e3[r3.resultName] = a3.value, e3.next = r3.nextLoc, "return" !== e3.method && (e3.method = "next", e3.arg = t3), e3.delegate = null, m) : a3 : (e3.method = "throw", e3.arg = new TypeError("iterator result is not an object"), e3.delegate = null, m);
          }
          function T(t4) {
            var r3 = { tryLoc: t4[0] };
            1 in t4 && (r3.catchLoc = t4[1]), 2 in t4 && (r3.finallyLoc = t4[2], r3.afterLoc = t4[3]), this.tryEntries.push(r3);
          }
          function N(t4) {
            var r3 = t4.completion || {};
            r3.type = "normal", delete r3.arg, t4.completion = r3;
          }
          function A(t4) {
            this.tryEntries = [{ tryLoc: "root" }], t4.forEach(T, this), this.reset(true);
          }
          function G(e3) {
            if (e3 || "" === e3) {
              var n3 = e3[u];
              if (n3) return n3.call(e3);
              if ("function" == typeof e3.next) return e3;
              if (!isNaN(e3.length)) {
                var o3 = -1, a3 = function r3() {
                  for (; ++o3 < e3.length; ) if (i2.call(e3, o3)) return r3.value = e3[o3], r3.done = false, r3;
                  return r3.value = t3, r3.done = true, r3;
                };
                return a3.next = a3;
              }
            }
            throw new TypeError(r2(e3) + " is not iterable");
          }
          return w.prototype = L, a2(S, "constructor", { value: L, configurable: true }), a2(L, "constructor", { value: w, configurable: true }), w.displayName = l(L, s, "GeneratorFunction"), n2.isGeneratorFunction = function(t4) {
            var r3 = "function" == typeof t4 && t4.constructor;
            return !!r3 && (r3 === w || "GeneratorFunction" === (r3.displayName || r3.name));
          }, n2.mark = function(t4) {
            return Object.setPrototypeOf ? Object.setPrototypeOf(t4, L) : (t4.__proto__ = L, l(t4, s, "GeneratorFunction")), t4.prototype = Object.create(S), t4;
          }, n2.awrap = function(t4) {
            return { __await: t4 };
          }, j(P.prototype), l(P.prototype, f, (function() {
            return this;
          })), n2.AsyncIterator = P, n2.async = function(t4, r3, e3, o3, i3) {
            void 0 === i3 && (i3 = Promise);
            var a3 = new P(h(t4, r3, e3, o3), i3);
            return n2.isGeneratorFunction(r3) ? a3 : a3.next().then((function(t5) {
              return t5.done ? t5.value : a3.next();
            }));
          }, j(S), l(S, s, "Generator"), l(S, u, (function() {
            return this;
          })), l(S, "toString", (function() {
            return "[object Generator]";
          })), n2.keys = function(t4) {
            var r3 = Object(t4), e3 = [];
            for (var n3 in r3) e3.push(n3);
            return e3.reverse(), function t5() {
              for (; e3.length; ) {
                var n4 = e3.pop();
                if (n4 in r3) return t5.value = n4, t5.done = false, t5;
              }
              return t5.done = true, t5;
            };
          }, n2.values = G, A.prototype = { constructor: A, reset: function(r3) {
            if (this.prev = 0, this.next = 0, this.sent = this._sent = t3, this.done = false, this.delegate = null, this.method = "next", this.arg = t3, this.tryEntries.forEach(N), !r3) for (var e3 in this) "t" === e3.charAt(0) && i2.call(this, e3) && !isNaN(+e3.slice(1)) && (this[e3] = t3);
          }, stop: function() {
            this.done = true;
            var t4 = this.tryEntries[0].completion;
            if ("throw" === t4.type) throw t4.arg;
            return this.rval;
          }, dispatchException: function(r3) {
            if (this.done) throw r3;
            var e3 = this;
            function n3(n4, o4) {
              return c2.type = "throw", c2.arg = r3, e3.next = n4, o4 && (e3.method = "next", e3.arg = t3), !!o4;
            }
            for (var o3 = this.tryEntries.length - 1; o3 >= 0; --o3) {
              var a3 = this.tryEntries[o3], c2 = a3.completion;
              if ("root" === a3.tryLoc) return n3("end");
              if (a3.tryLoc <= this.prev) {
                var u2 = i2.call(a3, "catchLoc"), f2 = i2.call(a3, "finallyLoc");
                if (u2 && f2) {
                  if (this.prev < a3.catchLoc) return n3(a3.catchLoc, true);
                  if (this.prev < a3.finallyLoc) return n3(a3.finallyLoc);
                } else if (u2) {
                  if (this.prev < a3.catchLoc) return n3(a3.catchLoc, true);
                } else {
                  if (!f2) throw Error("try statement without catch or finally");
                  if (this.prev < a3.finallyLoc) return n3(a3.finallyLoc);
                }
              }
            }
          }, abrupt: function(t4, r3) {
            for (var e3 = this.tryEntries.length - 1; e3 >= 0; --e3) {
              var n3 = this.tryEntries[e3];
              if (n3.tryLoc <= this.prev && i2.call(n3, "finallyLoc") && this.prev < n3.finallyLoc) {
                var o3 = n3;
                break;
              }
            }
            o3 && ("break" === t4 || "continue" === t4) && o3.tryLoc <= r3 && r3 <= o3.finallyLoc && (o3 = null);
            var a3 = o3 ? o3.completion : {};
            return a3.type = t4, a3.arg = r3, o3 ? (this.method = "next", this.next = o3.finallyLoc, m) : this.complete(a3);
          }, complete: function(t4, r3) {
            if ("throw" === t4.type) throw t4.arg;
            return "break" === t4.type || "continue" === t4.type ? this.next = t4.arg : "return" === t4.type ? (this.rval = this.arg = t4.arg, this.method = "return", this.next = "end") : "normal" === t4.type && r3 && (this.next = r3), m;
          }, finish: function(t4) {
            for (var r3 = this.tryEntries.length - 1; r3 >= 0; --r3) {
              var e3 = this.tryEntries[r3];
              if (e3.finallyLoc === t4) return this.complete(e3.completion, e3.afterLoc), N(e3), m;
            }
          }, catch: function(t4) {
            for (var r3 = this.tryEntries.length - 1; r3 >= 0; --r3) {
              var e3 = this.tryEntries[r3];
              if (e3.tryLoc === t4) {
                var n3 = e3.completion;
                if ("throw" === n3.type) {
                  var o3 = n3.arg;
                  N(e3);
                }
                return o3;
              }
            }
            throw Error("illegal catch attempt");
          }, delegateYield: function(r3, e3, n3) {
            return this.delegate = { iterator: G(r3), resultName: e3, nextLoc: n3 }, "next" === this.method && (this.arg = t3), m;
          } }, n2;
        }
        function n(t3, r3, e3, n2, o2, i2, a2) {
          try {
            var c = t3[i2](a2), u = c.value;
          } catch (t4) {
            return void e3(t4);
          }
          c.done ? r3(u) : Promise.resolve(u).then(n2, o2);
        }
        function o(t3) {
          return function() {
            var r3 = this, e3 = arguments;
            return new Promise((function(o2, i2) {
              var a2 = t3.apply(r3, e3);
              function c(t4) {
                n(a2, o2, i2, c, u, "next", t4);
              }
              function u(t4) {
                n(a2, o2, i2, c, u, "throw", t4);
              }
              c(void 0);
            }));
          };
        }
        var i = function(t3) {
          return new Promise((function(r3, e3) {
            var n2 = new FileReader();
            n2.onload = function() {
              r3(n2.result);
            }, n2.onerror = function(t4) {
              var r4 = t4.target.error.code;
              e3(Error("File could not be read! Code=".concat(r4)));
            }, n2.readAsArrayBuffer(t3);
          }));
        }, a = (function() {
          var t3 = o(e2().mark((function t4(r3) {
            var n2, c, u;
            return e2().wrap((function(t5) {
              for (; ; ) switch (t5.prev = t5.next) {
                case 0:
                  if (n2 = r3, void 0 !== r3) {
                    t5.next = 3;
                    break;
                  }
                  return t5.abrupt("return", "undefined");
                case 3:
                  if ("string" != typeof r3) {
                    t5.next = 16;
                    break;
                  }
                  if (!/data:image\/([a-zA-Z]*);base64,([^"]*)/.test(r3)) {
                    t5.next = 8;
                    break;
                  }
                  n2 = atob(r3.split(",")[1]).split("").map((function(t6) {
                    return t6.charCodeAt(0);
                  })), t5.next = 14;
                  break;
                case 8:
                  return t5.next = 10, fetch(r3);
                case 10:
                  return c = t5.sent, t5.next = 13, c.arrayBuffer();
                case 13:
                  n2 = t5.sent;
                case 14:
                  t5.next = 43;
                  break;
                case 16:
                  if (!("undefined" != typeof HTMLElement && r3 instanceof HTMLElement)) {
                    t5.next = 30;
                    break;
                  }
                  if ("IMG" !== r3.tagName) {
                    t5.next = 21;
                    break;
                  }
                  return t5.next = 20, a(r3.src);
                case 20:
                  n2 = t5.sent;
                case 21:
                  if ("VIDEO" !== r3.tagName) {
                    t5.next = 25;
                    break;
                  }
                  return t5.next = 24, a(r3.poster);
                case 24:
                  n2 = t5.sent;
                case 25:
                  if ("CANVAS" !== r3.tagName) {
                    t5.next = 28;
                    break;
                  }
                  return t5.next = 28, new Promise((function(t6) {
                    r3.toBlob((function() {
                      var r4 = o(e2().mark((function r5(o2) {
                        return e2().wrap((function(r6) {
                          for (; ; ) switch (r6.prev = r6.next) {
                            case 0:
                              return r6.next = 2, i(o2);
                            case 2:
                              n2 = r6.sent, t6();
                            case 4:
                            case "end":
                              return r6.stop();
                          }
                        }), r5);
                      })));
                      return function(t7) {
                        return r4.apply(this, arguments);
                      };
                    })());
                  }));
                case 28:
                  t5.next = 43;
                  break;
                case 30:
                  if (!("undefined" != typeof OffscreenCanvas && r3 instanceof OffscreenCanvas)) {
                    t5.next = 39;
                    break;
                  }
                  return t5.next = 33, r3.convertToBlob();
                case 33:
                  return u = t5.sent, t5.next = 36, i(u);
                case 36:
                  n2 = t5.sent, t5.next = 43;
                  break;
                case 39:
                  if (!(r3 instanceof File || r3 instanceof Blob)) {
                    t5.next = 43;
                    break;
                  }
                  return t5.next = 42, i(r3);
                case 42:
                  n2 = t5.sent;
                case 43:
                  return t5.abrupt("return", new Uint8Array(n2));
                case 44:
                case "end":
                  return t5.stop();
              }
            }), t4);
          })));
          return function(r3) {
            return t3.apply(this, arguments);
          };
        })();
        t2.exports = a;
      }, 192: (t2) => {
        t2.exports = { AFR: "afr", AMH: "amh", ARA: "ara", ASM: "asm", AZE: "aze", AZE_CYRL: "aze_cyrl", BEL: "bel", BEN: "ben", BOD: "bod", BOS: "bos", BUL: "bul", CAT: "cat", CEB: "ceb", CES: "ces", CHI_SIM: "chi_sim", CHI_TRA: "chi_tra", CHR: "chr", CYM: "cym", DAN: "dan", DEU: "deu", DZO: "dzo", ELL: "ell", ENG: "eng", ENM: "enm", EPO: "epo", EST: "est", EUS: "eus", FAS: "fas", FIN: "fin", FRA: "fra", FRK: "frk", FRM: "frm", GLE: "gle", GLG: "glg", GRC: "grc", GUJ: "guj", HAT: "hat", HEB: "heb", HIN: "hin", HRV: "hrv", HUN: "hun", IKU: "iku", IND: "ind", ISL: "isl", ITA: "ita", ITA_OLD: "ita_old", JAV: "jav", JPN: "jpn", KAN: "kan", KAT: "kat", KAT_OLD: "kat_old", KAZ: "kaz", KHM: "khm", KIR: "kir", KOR: "kor", KUR: "kur", LAO: "lao", LAT: "lat", LAV: "lav", LIT: "lit", MAL: "mal", MAR: "mar", MKD: "mkd", MLT: "mlt", MSA: "msa", MYA: "mya", NEP: "nep", NLD: "nld", NOR: "nor", ORI: "ori", PAN: "pan", POL: "pol", POR: "por", PUS: "pus", RON: "ron", RUS: "rus", SAN: "san", SIN: "sin", SLK: "slk", SLV: "slv", SPA: "spa", SPA_OLD: "spa_old", SQI: "sqi", SRP: "srp", SRP_LATN: "srp_latn", SWA: "swa", SWE: "swe", SYR: "syr", TAM: "tam", TEL: "tel", TGK: "tgk", TGL: "tgl", THA: "tha", TIR: "tir", TUR: "tur", UIG: "uig", UKR: "ukr", URD: "urd", UZB: "uzb", UZB_CYRL: "uzb_cyrl", VIE: "vie", YID: "yid" };
      }, 286: (t2) => {
        t2.exports = { workerBlobURL: true, logger: function() {
        } };
      }, 318: (t2) => {
        t2.exports = function(t3) {
          var r2, e2 = t3.workerPath, n = t3.workerBlobURL;
          if (Blob && URL && n) {
            var o = new Blob(['importScripts("'.concat(e2, '");')], { type: "application/javascript" });
            r2 = new Worker(URL.createObjectURL(o));
          } else r2 = new Worker(e2);
          return r2;
        };
      }, 330: (t2) => {
        t2.exports = { rE: "6.0.1" };
      }, 364: function(t2, r2, e2) {
        function n(t3) {
          return n = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, n(t3);
        }
        var o = this;
        function i() {
          i = function() {
            return r3;
          };
          var t3, r3 = {}, e3 = Object.prototype, o2 = e3.hasOwnProperty, a2 = Object.defineProperty || function(t4, r4, e4) {
            t4[r4] = e4.value;
          }, c2 = "function" == typeof Symbol ? Symbol : {}, u2 = c2.iterator || "@@iterator", f2 = c2.asyncIterator || "@@asyncIterator", s2 = c2.toStringTag || "@@toStringTag";
          function l2(t4, r4, e4) {
            return Object.defineProperty(t4, r4, { value: e4, enumerable: true, configurable: true, writable: true }), t4[r4];
          }
          try {
            l2({}, "");
          } catch (t4) {
            l2 = function(t5, r4, e4) {
              return t5[r4] = e4;
            };
          }
          function h2(t4, r4, e4, n2) {
            var o3 = r4 && r4.prototype instanceof b ? r4 : b, i2 = Object.create(o3.prototype), c3 = new A(n2 || []);
            return a2(i2, "_invoke", { value: _(t4, e4, c3) }), i2;
          }
          function p(t4, r4, e4) {
            try {
              return { type: "normal", arg: t4.call(r4, e4) };
            } catch (t5) {
              return { type: "throw", arg: t5 };
            }
          }
          r3.wrap = h2;
          var y = "suspendedStart", v = "suspendedYield", d = "executing", g = "completed", m = {};
          function b() {
          }
          function w() {
          }
          function L() {
          }
          var x = {};
          l2(x, u2, (function() {
            return this;
          }));
          var E = Object.getPrototypeOf, O = E && E(E(G([])));
          O && O !== e3 && o2.call(O, u2) && (x = O);
          var S = L.prototype = b.prototype = Object.create(x);
          function j(t4) {
            ["next", "throw", "return"].forEach((function(r4) {
              l2(t4, r4, (function(t5) {
                return this._invoke(r4, t5);
              }));
            }));
          }
          function P(t4, r4) {
            function e4(i3, a3, c3, u3) {
              var f3 = p(t4[i3], t4, a3);
              if ("throw" !== f3.type) {
                var s3 = f3.arg, l3 = s3.value;
                return l3 && "object" == n(l3) && o2.call(l3, "__await") ? r4.resolve(l3.__await).then((function(t5) {
                  e4("next", t5, c3, u3);
                }), (function(t5) {
                  e4("throw", t5, c3, u3);
                })) : r4.resolve(l3).then((function(t5) {
                  s3.value = t5, c3(s3);
                }), (function(t5) {
                  return e4("throw", t5, c3, u3);
                }));
              }
              u3(f3.arg);
            }
            var i2;
            a2(this, "_invoke", { value: function(t5, n2) {
              function o3() {
                return new r4((function(r5, o4) {
                  e4(t5, n2, r5, o4);
                }));
              }
              return i2 = i2 ? i2.then(o3, o3) : o3();
            } });
          }
          function _(r4, e4, n2) {
            var o3 = y;
            return function(i2, a3) {
              if (o3 === d) throw Error("Generator is already running");
              if (o3 === g) {
                if ("throw" === i2) throw a3;
                return { value: t3, done: true };
              }
              for (n2.method = i2, n2.arg = a3; ; ) {
                var c3 = n2.delegate;
                if (c3) {
                  var u3 = k(c3, n2);
                  if (u3) {
                    if (u3 === m) continue;
                    return u3;
                  }
                }
                if ("next" === n2.method) n2.sent = n2._sent = n2.arg;
                else if ("throw" === n2.method) {
                  if (o3 === y) throw o3 = g, n2.arg;
                  n2.dispatchException(n2.arg);
                } else "return" === n2.method && n2.abrupt("return", n2.arg);
                o3 = d;
                var f3 = p(r4, e4, n2);
                if ("normal" === f3.type) {
                  if (o3 = n2.done ? g : v, f3.arg === m) continue;
                  return { value: f3.arg, done: n2.done };
                }
                "throw" === f3.type && (o3 = g, n2.method = "throw", n2.arg = f3.arg);
              }
            };
          }
          function k(r4, e4) {
            var n2 = e4.method, o3 = r4.iterator[n2];
            if (o3 === t3) return e4.delegate = null, "throw" === n2 && r4.iterator.return && (e4.method = "return", e4.arg = t3, k(r4, e4), "throw" === e4.method) || "return" !== n2 && (e4.method = "throw", e4.arg = new TypeError("The iterator does not provide a '" + n2 + "' method")), m;
            var i2 = p(o3, r4.iterator, e4.arg);
            if ("throw" === i2.type) return e4.method = "throw", e4.arg = i2.arg, e4.delegate = null, m;
            var a3 = i2.arg;
            return a3 ? a3.done ? (e4[r4.resultName] = a3.value, e4.next = r4.nextLoc, "return" !== e4.method && (e4.method = "next", e4.arg = t3), e4.delegate = null, m) : a3 : (e4.method = "throw", e4.arg = new TypeError("iterator result is not an object"), e4.delegate = null, m);
          }
          function T(t4) {
            var r4 = { tryLoc: t4[0] };
            1 in t4 && (r4.catchLoc = t4[1]), 2 in t4 && (r4.finallyLoc = t4[2], r4.afterLoc = t4[3]), this.tryEntries.push(r4);
          }
          function N(t4) {
            var r4 = t4.completion || {};
            r4.type = "normal", delete r4.arg, t4.completion = r4;
          }
          function A(t4) {
            this.tryEntries = [{ tryLoc: "root" }], t4.forEach(T, this), this.reset(true);
          }
          function G(r4) {
            if (r4 || "" === r4) {
              var e4 = r4[u2];
              if (e4) return e4.call(r4);
              if ("function" == typeof r4.next) return r4;
              if (!isNaN(r4.length)) {
                var i2 = -1, a3 = function e5() {
                  for (; ++i2 < r4.length; ) if (o2.call(r4, i2)) return e5.value = r4[i2], e5.done = false, e5;
                  return e5.value = t3, e5.done = true, e5;
                };
                return a3.next = a3;
              }
            }
            throw new TypeError(n(r4) + " is not iterable");
          }
          return w.prototype = L, a2(S, "constructor", { value: L, configurable: true }), a2(L, "constructor", { value: w, configurable: true }), w.displayName = l2(L, s2, "GeneratorFunction"), r3.isGeneratorFunction = function(t4) {
            var r4 = "function" == typeof t4 && t4.constructor;
            return !!r4 && (r4 === w || "GeneratorFunction" === (r4.displayName || r4.name));
          }, r3.mark = function(t4) {
            return Object.setPrototypeOf ? Object.setPrototypeOf(t4, L) : (t4.__proto__ = L, l2(t4, s2, "GeneratorFunction")), t4.prototype = Object.create(S), t4;
          }, r3.awrap = function(t4) {
            return { __await: t4 };
          }, j(P.prototype), l2(P.prototype, f2, (function() {
            return this;
          })), r3.AsyncIterator = P, r3.async = function(t4, e4, n2, o3, i2) {
            void 0 === i2 && (i2 = Promise);
            var a3 = new P(h2(t4, e4, n2, o3), i2);
            return r3.isGeneratorFunction(e4) ? a3 : a3.next().then((function(t5) {
              return t5.done ? t5.value : a3.next();
            }));
          }, j(S), l2(S, s2, "Generator"), l2(S, u2, (function() {
            return this;
          })), l2(S, "toString", (function() {
            return "[object Generator]";
          })), r3.keys = function(t4) {
            var r4 = Object(t4), e4 = [];
            for (var n2 in r4) e4.push(n2);
            return e4.reverse(), function t5() {
              for (; e4.length; ) {
                var n3 = e4.pop();
                if (n3 in r4) return t5.value = n3, t5.done = false, t5;
              }
              return t5.done = true, t5;
            };
          }, r3.values = G, A.prototype = { constructor: A, reset: function(r4) {
            if (this.prev = 0, this.next = 0, this.sent = this._sent = t3, this.done = false, this.delegate = null, this.method = "next", this.arg = t3, this.tryEntries.forEach(N), !r4) for (var e4 in this) "t" === e4.charAt(0) && o2.call(this, e4) && !isNaN(+e4.slice(1)) && (this[e4] = t3);
          }, stop: function() {
            this.done = true;
            var t4 = this.tryEntries[0].completion;
            if ("throw" === t4.type) throw t4.arg;
            return this.rval;
          }, dispatchException: function(r4) {
            if (this.done) throw r4;
            var e4 = this;
            function n2(n3, o3) {
              return c3.type = "throw", c3.arg = r4, e4.next = n3, o3 && (e4.method = "next", e4.arg = t3), !!o3;
            }
            for (var i2 = this.tryEntries.length - 1; i2 >= 0; --i2) {
              var a3 = this.tryEntries[i2], c3 = a3.completion;
              if ("root" === a3.tryLoc) return n2("end");
              if (a3.tryLoc <= this.prev) {
                var u3 = o2.call(a3, "catchLoc"), f3 = o2.call(a3, "finallyLoc");
                if (u3 && f3) {
                  if (this.prev < a3.catchLoc) return n2(a3.catchLoc, true);
                  if (this.prev < a3.finallyLoc) return n2(a3.finallyLoc);
                } else if (u3) {
                  if (this.prev < a3.catchLoc) return n2(a3.catchLoc, true);
                } else {
                  if (!f3) throw Error("try statement without catch or finally");
                  if (this.prev < a3.finallyLoc) return n2(a3.finallyLoc);
                }
              }
            }
          }, abrupt: function(t4, r4) {
            for (var e4 = this.tryEntries.length - 1; e4 >= 0; --e4) {
              var n2 = this.tryEntries[e4];
              if (n2.tryLoc <= this.prev && o2.call(n2, "finallyLoc") && this.prev < n2.finallyLoc) {
                var i2 = n2;
                break;
              }
            }
            i2 && ("break" === t4 || "continue" === t4) && i2.tryLoc <= r4 && r4 <= i2.finallyLoc && (i2 = null);
            var a3 = i2 ? i2.completion : {};
            return a3.type = t4, a3.arg = r4, i2 ? (this.method = "next", this.next = i2.finallyLoc, m) : this.complete(a3);
          }, complete: function(t4, r4) {
            if ("throw" === t4.type) throw t4.arg;
            return "break" === t4.type || "continue" === t4.type ? this.next = t4.arg : "return" === t4.type ? (this.rval = this.arg = t4.arg, this.method = "return", this.next = "end") : "normal" === t4.type && r4 && (this.next = r4), m;
          }, finish: function(t4) {
            for (var r4 = this.tryEntries.length - 1; r4 >= 0; --r4) {
              var e4 = this.tryEntries[r4];
              if (e4.finallyLoc === t4) return this.complete(e4.completion, e4.afterLoc), N(e4), m;
            }
          }, catch: function(t4) {
            for (var r4 = this.tryEntries.length - 1; r4 >= 0; --r4) {
              var e4 = this.tryEntries[r4];
              if (e4.tryLoc === t4) {
                var n2 = e4.completion;
                if ("throw" === n2.type) {
                  var o3 = n2.arg;
                  N(e4);
                }
                return o3;
              }
            }
            throw Error("illegal catch attempt");
          }, delegateYield: function(r4, e4, n2) {
            return this.delegate = { iterator: G(r4), resultName: e4, nextLoc: n2 }, "next" === this.method && (this.arg = t3), m;
          } }, r3;
        }
        function a(t3, r3) {
          (null == r3 || r3 > t3.length) && (r3 = t3.length);
          for (var e3 = 0, n2 = Array(r3); e3 < r3; e3++) n2[e3] = t3[e3];
          return n2;
        }
        function c(t3, r3, e3, n2, o2, i2, a2) {
          try {
            var c2 = t3[i2](a2), u2 = c2.value;
          } catch (t4) {
            return void e3(t4);
          }
          c2.done ? r3(u2) : Promise.resolve(u2).then(n2, o2);
        }
        function u(t3) {
          return function() {
            var r3 = this, e3 = arguments;
            return new Promise((function(n2, o2) {
              var i2 = t3.apply(r3, e3);
              function a2(t4) {
                c(i2, n2, o2, a2, u2, "next", t4);
              }
              function u2(t4) {
                c(i2, n2, o2, a2, u2, "throw", t4);
              }
              a2(void 0);
            }));
          };
        }
        var f = e2(910), s = e2(65).log, l = e2(70), h = 0;
        t2.exports = function() {
          var t3 = l("Scheduler", h), r3 = {}, e3 = {}, n2 = [];
          h += 1;
          var c2 = function() {
            return Object.keys(r3).length;
          }, p = function() {
            if (0 !== n2.length) {
              for (var t4 = Object.keys(r3), o2 = 0; o2 < t4.length; o2 += 1) if (void 0 === e3[t4[o2]]) {
                n2[0](r3[t4[o2]]);
                break;
              }
            }
          }, y = function(r4, c3) {
            return new Promise((function(l2, h2) {
              var y2 = f({ action: r4, payload: c3 });
              n2.push((function() {
                var t4 = u(i().mark((function t5(u2) {
                  return i().wrap((function(t6) {
                    for (; ; ) switch (t6.prev = t6.next) {
                      case 0:
                        return n2.shift(), e3[u2.id] = y2, t6.prev = 2, t6.t0 = l2, t6.next = 6, u2[r4].apply(o, [].concat((function(t7) {
                          if (Array.isArray(t7)) return a(t7);
                        })(i2 = c3) || (function(t7) {
                          if ("undefined" != typeof Symbol && null != t7[Symbol.iterator] || null != t7["@@iterator"]) return Array.from(t7);
                        })(i2) || (function(t7, r5) {
                          if (t7) {
                            if ("string" == typeof t7) return a(t7, r5);
                            var e4 = {}.toString.call(t7).slice(8, -1);
                            return "Object" === e4 && t7.constructor && (e4 = t7.constructor.name), "Map" === e4 || "Set" === e4 ? Array.from(t7) : "Arguments" === e4 || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(e4) ? a(t7, r5) : void 0;
                          }
                        })(i2) || (function() {
                          throw new TypeError("Invalid attempt to spread non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method.");
                        })(), [y2.id]));
                      case 6:
                        t6.t1 = t6.sent, (0, t6.t0)(t6.t1), t6.next = 13;
                        break;
                      case 10:
                        t6.prev = 10, t6.t2 = t6.catch(2), h2(t6.t2);
                      case 13:
                        return t6.prev = 13, delete e3[u2.id], p(), t6.finish(13);
                      case 17:
                      case "end":
                        return t6.stop();
                    }
                    var i2;
                  }), t5, null, [[2, 10, 13, 17]]);
                })));
                return function(r5) {
                  return t4.apply(this, arguments);
                };
              })()), s("[".concat(t3, "]: Add ").concat(y2.id, " to JobQueue")), s("[".concat(t3, "]: JobQueue length=").concat(n2.length)), p();
            }));
          }, v = (function() {
            var r4 = u(i().mark((function r5(e4) {
              var n3, o2, a2, u2 = arguments;
              return i().wrap((function(r6) {
                for (; ; ) switch (r6.prev = r6.next) {
                  case 0:
                    if (0 !== c2()) {
                      r6.next = 2;
                      break;
                    }
                    throw Error("[".concat(t3, "]: You need to have at least one worker before adding jobs"));
                  case 2:
                    for (n3 = u2.length, o2 = new Array(n3 > 1 ? n3 - 1 : 0), a2 = 1; a2 < n3; a2++) o2[a2 - 1] = u2[a2];
                    return r6.abrupt("return", y(e4, o2));
                  case 4:
                  case "end":
                    return r6.stop();
                }
              }), r5);
            })));
            return function(t4) {
              return r4.apply(this, arguments);
            };
          })(), d = (function() {
            var t4 = u(i().mark((function t5() {
              return i().wrap((function(t6) {
                for (; ; ) switch (t6.prev = t6.next) {
                  case 0:
                    Object.keys(r3).forEach((function() {
                      var t7 = u(i().mark((function t8(e4) {
                        return i().wrap((function(t9) {
                          for (; ; ) switch (t9.prev = t9.next) {
                            case 0:
                              return t9.next = 2, r3[e4].terminate();
                            case 2:
                            case "end":
                              return t9.stop();
                          }
                        }), t8);
                      })));
                      return function(r4) {
                        return t7.apply(this, arguments);
                      };
                    })()), n2 = [];
                  case 2:
                  case "end":
                    return t6.stop();
                }
              }), t5);
            })));
            return function() {
              return t4.apply(this, arguments);
            };
          })();
          return { addWorker: function(e4) {
            return r3[e4.id] = e4, s("[".concat(t3, "]: Add ").concat(e4.id)), s("[".concat(t3, "]: Number of workers=").concat(c2())), p(), e4.id;
          }, addJob: v, terminate: d, getQueueLen: function() {
            return n2.length;
          }, getNumWorkers: c2 };
        };
      }, 523: (t2, r2, e2) => {
        var n = e2(830), o = e2(318), i = e2(862), a = e2(727), c = e2(753), u = e2(130);
        t2.exports = { defaultOptions: n, spawnWorker: o, terminateWorker: i, onMessage: a, send: c, loadImage: u };
      }, 535: (t2, r2, e2) => {
        function n(t3) {
          return n = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, n(t3);
        }
        function o() {
          o = function() {
            return r3;
          };
          var t3, r3 = {}, e3 = Object.prototype, i2 = e3.hasOwnProperty, a2 = Object.defineProperty || function(t4, r4, e4) {
            t4[r4] = e4.value;
          }, c2 = "function" == typeof Symbol ? Symbol : {}, u2 = c2.iterator || "@@iterator", f2 = c2.asyncIterator || "@@asyncIterator", s = c2.toStringTag || "@@toStringTag";
          function l(t4, r4, e4) {
            return Object.defineProperty(t4, r4, { value: e4, enumerable: true, configurable: true, writable: true }), t4[r4];
          }
          try {
            l({}, "");
          } catch (t4) {
            l = function(t5, r4, e4) {
              return t5[r4] = e4;
            };
          }
          function h(t4, r4, e4, n2) {
            var o2 = r4 && r4.prototype instanceof b ? r4 : b, i3 = Object.create(o2.prototype), c3 = new A(n2 || []);
            return a2(i3, "_invoke", { value: _(t4, e4, c3) }), i3;
          }
          function p(t4, r4, e4) {
            try {
              return { type: "normal", arg: t4.call(r4, e4) };
            } catch (t5) {
              return { type: "throw", arg: t5 };
            }
          }
          r3.wrap = h;
          var y = "suspendedStart", v = "suspendedYield", d = "executing", g = "completed", m = {};
          function b() {
          }
          function w() {
          }
          function L() {
          }
          var x = {};
          l(x, u2, (function() {
            return this;
          }));
          var E = Object.getPrototypeOf, O = E && E(E(G([])));
          O && O !== e3 && i2.call(O, u2) && (x = O);
          var S = L.prototype = b.prototype = Object.create(x);
          function j(t4) {
            ["next", "throw", "return"].forEach((function(r4) {
              l(t4, r4, (function(t5) {
                return this._invoke(r4, t5);
              }));
            }));
          }
          function P(t4, r4) {
            function e4(o3, a3, c3, u3) {
              var f3 = p(t4[o3], t4, a3);
              if ("throw" !== f3.type) {
                var s2 = f3.arg, l2 = s2.value;
                return l2 && "object" == n(l2) && i2.call(l2, "__await") ? r4.resolve(l2.__await).then((function(t5) {
                  e4("next", t5, c3, u3);
                }), (function(t5) {
                  e4("throw", t5, c3, u3);
                })) : r4.resolve(l2).then((function(t5) {
                  s2.value = t5, c3(s2);
                }), (function(t5) {
                  return e4("throw", t5, c3, u3);
                }));
              }
              u3(f3.arg);
            }
            var o2;
            a2(this, "_invoke", { value: function(t5, n2) {
              function i3() {
                return new r4((function(r5, o3) {
                  e4(t5, n2, r5, o3);
                }));
              }
              return o2 = o2 ? o2.then(i3, i3) : i3();
            } });
          }
          function _(r4, e4, n2) {
            var o2 = y;
            return function(i3, a3) {
              if (o2 === d) throw Error("Generator is already running");
              if (o2 === g) {
                if ("throw" === i3) throw a3;
                return { value: t3, done: true };
              }
              for (n2.method = i3, n2.arg = a3; ; ) {
                var c3 = n2.delegate;
                if (c3) {
                  var u3 = k(c3, n2);
                  if (u3) {
                    if (u3 === m) continue;
                    return u3;
                  }
                }
                if ("next" === n2.method) n2.sent = n2._sent = n2.arg;
                else if ("throw" === n2.method) {
                  if (o2 === y) throw o2 = g, n2.arg;
                  n2.dispatchException(n2.arg);
                } else "return" === n2.method && n2.abrupt("return", n2.arg);
                o2 = d;
                var f3 = p(r4, e4, n2);
                if ("normal" === f3.type) {
                  if (o2 = n2.done ? g : v, f3.arg === m) continue;
                  return { value: f3.arg, done: n2.done };
                }
                "throw" === f3.type && (o2 = g, n2.method = "throw", n2.arg = f3.arg);
              }
            };
          }
          function k(r4, e4) {
            var n2 = e4.method, o2 = r4.iterator[n2];
            if (o2 === t3) return e4.delegate = null, "throw" === n2 && r4.iterator.return && (e4.method = "return", e4.arg = t3, k(r4, e4), "throw" === e4.method) || "return" !== n2 && (e4.method = "throw", e4.arg = new TypeError("The iterator does not provide a '" + n2 + "' method")), m;
            var i3 = p(o2, r4.iterator, e4.arg);
            if ("throw" === i3.type) return e4.method = "throw", e4.arg = i3.arg, e4.delegate = null, m;
            var a3 = i3.arg;
            return a3 ? a3.done ? (e4[r4.resultName] = a3.value, e4.next = r4.nextLoc, "return" !== e4.method && (e4.method = "next", e4.arg = t3), e4.delegate = null, m) : a3 : (e4.method = "throw", e4.arg = new TypeError("iterator result is not an object"), e4.delegate = null, m);
          }
          function T(t4) {
            var r4 = { tryLoc: t4[0] };
            1 in t4 && (r4.catchLoc = t4[1]), 2 in t4 && (r4.finallyLoc = t4[2], r4.afterLoc = t4[3]), this.tryEntries.push(r4);
          }
          function N(t4) {
            var r4 = t4.completion || {};
            r4.type = "normal", delete r4.arg, t4.completion = r4;
          }
          function A(t4) {
            this.tryEntries = [{ tryLoc: "root" }], t4.forEach(T, this), this.reset(true);
          }
          function G(r4) {
            if (r4 || "" === r4) {
              var e4 = r4[u2];
              if (e4) return e4.call(r4);
              if ("function" == typeof r4.next) return r4;
              if (!isNaN(r4.length)) {
                var o2 = -1, a3 = function e5() {
                  for (; ++o2 < r4.length; ) if (i2.call(r4, o2)) return e5.value = r4[o2], e5.done = false, e5;
                  return e5.value = t3, e5.done = true, e5;
                };
                return a3.next = a3;
              }
            }
            throw new TypeError(n(r4) + " is not iterable");
          }
          return w.prototype = L, a2(S, "constructor", { value: L, configurable: true }), a2(L, "constructor", { value: w, configurable: true }), w.displayName = l(L, s, "GeneratorFunction"), r3.isGeneratorFunction = function(t4) {
            var r4 = "function" == typeof t4 && t4.constructor;
            return !!r4 && (r4 === w || "GeneratorFunction" === (r4.displayName || r4.name));
          }, r3.mark = function(t4) {
            return Object.setPrototypeOf ? Object.setPrototypeOf(t4, L) : (t4.__proto__ = L, l(t4, s, "GeneratorFunction")), t4.prototype = Object.create(S), t4;
          }, r3.awrap = function(t4) {
            return { __await: t4 };
          }, j(P.prototype), l(P.prototype, f2, (function() {
            return this;
          })), r3.AsyncIterator = P, r3.async = function(t4, e4, n2, o2, i3) {
            void 0 === i3 && (i3 = Promise);
            var a3 = new P(h(t4, e4, n2, o2), i3);
            return r3.isGeneratorFunction(e4) ? a3 : a3.next().then((function(t5) {
              return t5.done ? t5.value : a3.next();
            }));
          }, j(S), l(S, s, "Generator"), l(S, u2, (function() {
            return this;
          })), l(S, "toString", (function() {
            return "[object Generator]";
          })), r3.keys = function(t4) {
            var r4 = Object(t4), e4 = [];
            for (var n2 in r4) e4.push(n2);
            return e4.reverse(), function t5() {
              for (; e4.length; ) {
                var n3 = e4.pop();
                if (n3 in r4) return t5.value = n3, t5.done = false, t5;
              }
              return t5.done = true, t5;
            };
          }, r3.values = G, A.prototype = { constructor: A, reset: function(r4) {
            if (this.prev = 0, this.next = 0, this.sent = this._sent = t3, this.done = false, this.delegate = null, this.method = "next", this.arg = t3, this.tryEntries.forEach(N), !r4) for (var e4 in this) "t" === e4.charAt(0) && i2.call(this, e4) && !isNaN(+e4.slice(1)) && (this[e4] = t3);
          }, stop: function() {
            this.done = true;
            var t4 = this.tryEntries[0].completion;
            if ("throw" === t4.type) throw t4.arg;
            return this.rval;
          }, dispatchException: function(r4) {
            if (this.done) throw r4;
            var e4 = this;
            function n2(n3, o3) {
              return c3.type = "throw", c3.arg = r4, e4.next = n3, o3 && (e4.method = "next", e4.arg = t3), !!o3;
            }
            for (var o2 = this.tryEntries.length - 1; o2 >= 0; --o2) {
              var a3 = this.tryEntries[o2], c3 = a3.completion;
              if ("root" === a3.tryLoc) return n2("end");
              if (a3.tryLoc <= this.prev) {
                var u3 = i2.call(a3, "catchLoc"), f3 = i2.call(a3, "finallyLoc");
                if (u3 && f3) {
                  if (this.prev < a3.catchLoc) return n2(a3.catchLoc, true);
                  if (this.prev < a3.finallyLoc) return n2(a3.finallyLoc);
                } else if (u3) {
                  if (this.prev < a3.catchLoc) return n2(a3.catchLoc, true);
                } else {
                  if (!f3) throw Error("try statement without catch or finally");
                  if (this.prev < a3.finallyLoc) return n2(a3.finallyLoc);
                }
              }
            }
          }, abrupt: function(t4, r4) {
            for (var e4 = this.tryEntries.length - 1; e4 >= 0; --e4) {
              var n2 = this.tryEntries[e4];
              if (n2.tryLoc <= this.prev && i2.call(n2, "finallyLoc") && this.prev < n2.finallyLoc) {
                var o2 = n2;
                break;
              }
            }
            o2 && ("break" === t4 || "continue" === t4) && o2.tryLoc <= r4 && r4 <= o2.finallyLoc && (o2 = null);
            var a3 = o2 ? o2.completion : {};
            return a3.type = t4, a3.arg = r4, o2 ? (this.method = "next", this.next = o2.finallyLoc, m) : this.complete(a3);
          }, complete: function(t4, r4) {
            if ("throw" === t4.type) throw t4.arg;
            return "break" === t4.type || "continue" === t4.type ? this.next = t4.arg : "return" === t4.type ? (this.rval = this.arg = t4.arg, this.method = "return", this.next = "end") : "normal" === t4.type && r4 && (this.next = r4), m;
          }, finish: function(t4) {
            for (var r4 = this.tryEntries.length - 1; r4 >= 0; --r4) {
              var e4 = this.tryEntries[r4];
              if (e4.finallyLoc === t4) return this.complete(e4.completion, e4.afterLoc), N(e4), m;
            }
          }, catch: function(t4) {
            for (var r4 = this.tryEntries.length - 1; r4 >= 0; --r4) {
              var e4 = this.tryEntries[r4];
              if (e4.tryLoc === t4) {
                var n2 = e4.completion;
                if ("throw" === n2.type) {
                  var o2 = n2.arg;
                  N(e4);
                }
                return o2;
              }
            }
            throw Error("illegal catch attempt");
          }, delegateYield: function(r4, e4, n2) {
            return this.delegate = { iterator: G(r4), resultName: e4, nextLoc: n2 }, "next" === this.method && (this.arg = t3), m;
          } }, r3;
        }
        function i(t3, r3, e3, n2, o2, i2, a2) {
          try {
            var c2 = t3[i2](a2), u2 = c2.value;
          } catch (t4) {
            return void e3(t4);
          }
          c2.done ? r3(u2) : Promise.resolve(u2).then(n2, o2);
        }
        function a(t3) {
          return function() {
            var r3 = this, e3 = arguments;
            return new Promise((function(n2, o2) {
              var a2 = t3.apply(r3, e3);
              function c2(t4) {
                i(a2, n2, o2, c2, u2, "next", t4);
              }
              function u2(t4) {
                i(a2, n2, o2, c2, u2, "throw", t4);
              }
              c2(void 0);
            }));
          };
        }
        var c = e2(603), u = (function() {
          var t3 = a(o().mark((function t4(r3, e3, n2) {
            var i2;
            return o().wrap((function(t5) {
              for (; ; ) switch (t5.prev = t5.next) {
                case 0:
                  return t5.next = 2, c(e3, 1, n2);
                case 2:
                  return i2 = t5.sent, t5.abrupt("return", i2.recognize(r3).finally(a(o().mark((function t6() {
                    return o().wrap((function(t7) {
                      for (; ; ) switch (t7.prev = t7.next) {
                        case 0:
                          return t7.next = 2, i2.terminate();
                        case 2:
                        case "end":
                          return t7.stop();
                      }
                    }), t6);
                  })))));
                case 4:
                case "end":
                  return t5.stop();
              }
            }), t4);
          })));
          return function(r3, e3, n2) {
            return t3.apply(this, arguments);
          };
        })(), f = (function() {
          var t3 = a(o().mark((function t4(r3, e3) {
            var n2;
            return o().wrap((function(t5) {
              for (; ; ) switch (t5.prev = t5.next) {
                case 0:
                  return t5.next = 2, c("osd", 0, e3);
                case 2:
                  return n2 = t5.sent, t5.abrupt("return", n2.detect(r3).finally(a(o().mark((function t6() {
                    return o().wrap((function(t7) {
                      for (; ; ) switch (t7.prev = t7.next) {
                        case 0:
                          return t7.next = 2, n2.terminate();
                        case 2:
                        case "end":
                          return t7.stop();
                      }
                    }), t6);
                  })))));
                case 4:
                case "end":
                  return t5.stop();
              }
            }), t4);
          })));
          return function(r3, e3) {
            return t3.apply(this, arguments);
          };
        })();
        t2.exports = { recognize: u, detect: f };
      }, 603: (t2, r2, e2) => {
        function n(t3) {
          return n = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, n(t3);
        }
        var o = ["logger", "errorHandler"];
        function i() {
          i = function() {
            return r3;
          };
          var t3, r3 = {}, e3 = Object.prototype, o2 = e3.hasOwnProperty, a2 = Object.defineProperty || function(t4, r4, e4) {
            t4[r4] = e4.value;
          }, c2 = "function" == typeof Symbol ? Symbol : {}, u2 = c2.iterator || "@@iterator", f2 = c2.asyncIterator || "@@asyncIterator", s2 = c2.toStringTag || "@@toStringTag";
          function l2(t4, r4, e4) {
            return Object.defineProperty(t4, r4, { value: e4, enumerable: true, configurable: true, writable: true }), t4[r4];
          }
          try {
            l2({}, "");
          } catch (t4) {
            l2 = function(t5, r4, e4) {
              return t5[r4] = e4;
            };
          }
          function h2(t4, r4, e4, n2) {
            var o3 = r4 && r4.prototype instanceof b2 ? r4 : b2, i2 = Object.create(o3.prototype), c3 = new A(n2 || []);
            return a2(i2, "_invoke", { value: _(t4, e4, c3) }), i2;
          }
          function p2(t4, r4, e4) {
            try {
              return { type: "normal", arg: t4.call(r4, e4) };
            } catch (t5) {
              return { type: "throw", arg: t5 };
            }
          }
          r3.wrap = h2;
          var y2 = "suspendedStart", v2 = "suspendedYield", d2 = "executing", g2 = "completed", m2 = {};
          function b2() {
          }
          function w2() {
          }
          function L2() {
          }
          var x2 = {};
          l2(x2, u2, (function() {
            return this;
          }));
          var E2 = Object.getPrototypeOf, O2 = E2 && E2(E2(G([])));
          O2 && O2 !== e3 && o2.call(O2, u2) && (x2 = O2);
          var S2 = L2.prototype = b2.prototype = Object.create(x2);
          function j(t4) {
            ["next", "throw", "return"].forEach((function(r4) {
              l2(t4, r4, (function(t5) {
                return this._invoke(r4, t5);
              }));
            }));
          }
          function P(t4, r4) {
            function e4(i3, a3, c3, u3) {
              var f3 = p2(t4[i3], t4, a3);
              if ("throw" !== f3.type) {
                var s3 = f3.arg, l3 = s3.value;
                return l3 && "object" == n(l3) && o2.call(l3, "__await") ? r4.resolve(l3.__await).then((function(t5) {
                  e4("next", t5, c3, u3);
                }), (function(t5) {
                  e4("throw", t5, c3, u3);
                })) : r4.resolve(l3).then((function(t5) {
                  s3.value = t5, c3(s3);
                }), (function(t5) {
                  return e4("throw", t5, c3, u3);
                }));
              }
              u3(f3.arg);
            }
            var i2;
            a2(this, "_invoke", { value: function(t5, n2) {
              function o3() {
                return new r4((function(r5, o4) {
                  e4(t5, n2, r5, o4);
                }));
              }
              return i2 = i2 ? i2.then(o3, o3) : o3();
            } });
          }
          function _(r4, e4, n2) {
            var o3 = y2;
            return function(i2, a3) {
              if (o3 === d2) throw Error("Generator is already running");
              if (o3 === g2) {
                if ("throw" === i2) throw a3;
                return { value: t3, done: true };
              }
              for (n2.method = i2, n2.arg = a3; ; ) {
                var c3 = n2.delegate;
                if (c3) {
                  var u3 = k(c3, n2);
                  if (u3) {
                    if (u3 === m2) continue;
                    return u3;
                  }
                }
                if ("next" === n2.method) n2.sent = n2._sent = n2.arg;
                else if ("throw" === n2.method) {
                  if (o3 === y2) throw o3 = g2, n2.arg;
                  n2.dispatchException(n2.arg);
                } else "return" === n2.method && n2.abrupt("return", n2.arg);
                o3 = d2;
                var f3 = p2(r4, e4, n2);
                if ("normal" === f3.type) {
                  if (o3 = n2.done ? g2 : v2, f3.arg === m2) continue;
                  return { value: f3.arg, done: n2.done };
                }
                "throw" === f3.type && (o3 = g2, n2.method = "throw", n2.arg = f3.arg);
              }
            };
          }
          function k(r4, e4) {
            var n2 = e4.method, o3 = r4.iterator[n2];
            if (o3 === t3) return e4.delegate = null, "throw" === n2 && r4.iterator.return && (e4.method = "return", e4.arg = t3, k(r4, e4), "throw" === e4.method) || "return" !== n2 && (e4.method = "throw", e4.arg = new TypeError("The iterator does not provide a '" + n2 + "' method")), m2;
            var i2 = p2(o3, r4.iterator, e4.arg);
            if ("throw" === i2.type) return e4.method = "throw", e4.arg = i2.arg, e4.delegate = null, m2;
            var a3 = i2.arg;
            return a3 ? a3.done ? (e4[r4.resultName] = a3.value, e4.next = r4.nextLoc, "return" !== e4.method && (e4.method = "next", e4.arg = t3), e4.delegate = null, m2) : a3 : (e4.method = "throw", e4.arg = new TypeError("iterator result is not an object"), e4.delegate = null, m2);
          }
          function T(t4) {
            var r4 = { tryLoc: t4[0] };
            1 in t4 && (r4.catchLoc = t4[1]), 2 in t4 && (r4.finallyLoc = t4[2], r4.afterLoc = t4[3]), this.tryEntries.push(r4);
          }
          function N(t4) {
            var r4 = t4.completion || {};
            r4.type = "normal", delete r4.arg, t4.completion = r4;
          }
          function A(t4) {
            this.tryEntries = [{ tryLoc: "root" }], t4.forEach(T, this), this.reset(true);
          }
          function G(r4) {
            if (r4 || "" === r4) {
              var e4 = r4[u2];
              if (e4) return e4.call(r4);
              if ("function" == typeof r4.next) return r4;
              if (!isNaN(r4.length)) {
                var i2 = -1, a3 = function e5() {
                  for (; ++i2 < r4.length; ) if (o2.call(r4, i2)) return e5.value = r4[i2], e5.done = false, e5;
                  return e5.value = t3, e5.done = true, e5;
                };
                return a3.next = a3;
              }
            }
            throw new TypeError(n(r4) + " is not iterable");
          }
          return w2.prototype = L2, a2(S2, "constructor", { value: L2, configurable: true }), a2(L2, "constructor", { value: w2, configurable: true }), w2.displayName = l2(L2, s2, "GeneratorFunction"), r3.isGeneratorFunction = function(t4) {
            var r4 = "function" == typeof t4 && t4.constructor;
            return !!r4 && (r4 === w2 || "GeneratorFunction" === (r4.displayName || r4.name));
          }, r3.mark = function(t4) {
            return Object.setPrototypeOf ? Object.setPrototypeOf(t4, L2) : (t4.__proto__ = L2, l2(t4, s2, "GeneratorFunction")), t4.prototype = Object.create(S2), t4;
          }, r3.awrap = function(t4) {
            return { __await: t4 };
          }, j(P.prototype), l2(P.prototype, f2, (function() {
            return this;
          })), r3.AsyncIterator = P, r3.async = function(t4, e4, n2, o3, i2) {
            void 0 === i2 && (i2 = Promise);
            var a3 = new P(h2(t4, e4, n2, o3), i2);
            return r3.isGeneratorFunction(e4) ? a3 : a3.next().then((function(t5) {
              return t5.done ? t5.value : a3.next();
            }));
          }, j(S2), l2(S2, s2, "Generator"), l2(S2, u2, (function() {
            return this;
          })), l2(S2, "toString", (function() {
            return "[object Generator]";
          })), r3.keys = function(t4) {
            var r4 = Object(t4), e4 = [];
            for (var n2 in r4) e4.push(n2);
            return e4.reverse(), function t5() {
              for (; e4.length; ) {
                var n3 = e4.pop();
                if (n3 in r4) return t5.value = n3, t5.done = false, t5;
              }
              return t5.done = true, t5;
            };
          }, r3.values = G, A.prototype = { constructor: A, reset: function(r4) {
            if (this.prev = 0, this.next = 0, this.sent = this._sent = t3, this.done = false, this.delegate = null, this.method = "next", this.arg = t3, this.tryEntries.forEach(N), !r4) for (var e4 in this) "t" === e4.charAt(0) && o2.call(this, e4) && !isNaN(+e4.slice(1)) && (this[e4] = t3);
          }, stop: function() {
            this.done = true;
            var t4 = this.tryEntries[0].completion;
            if ("throw" === t4.type) throw t4.arg;
            return this.rval;
          }, dispatchException: function(r4) {
            if (this.done) throw r4;
            var e4 = this;
            function n2(n3, o3) {
              return c3.type = "throw", c3.arg = r4, e4.next = n3, o3 && (e4.method = "next", e4.arg = t3), !!o3;
            }
            for (var i2 = this.tryEntries.length - 1; i2 >= 0; --i2) {
              var a3 = this.tryEntries[i2], c3 = a3.completion;
              if ("root" === a3.tryLoc) return n2("end");
              if (a3.tryLoc <= this.prev) {
                var u3 = o2.call(a3, "catchLoc"), f3 = o2.call(a3, "finallyLoc");
                if (u3 && f3) {
                  if (this.prev < a3.catchLoc) return n2(a3.catchLoc, true);
                  if (this.prev < a3.finallyLoc) return n2(a3.finallyLoc);
                } else if (u3) {
                  if (this.prev < a3.catchLoc) return n2(a3.catchLoc, true);
                } else {
                  if (!f3) throw Error("try statement without catch or finally");
                  if (this.prev < a3.finallyLoc) return n2(a3.finallyLoc);
                }
              }
            }
          }, abrupt: function(t4, r4) {
            for (var e4 = this.tryEntries.length - 1; e4 >= 0; --e4) {
              var n2 = this.tryEntries[e4];
              if (n2.tryLoc <= this.prev && o2.call(n2, "finallyLoc") && this.prev < n2.finallyLoc) {
                var i2 = n2;
                break;
              }
            }
            i2 && ("break" === t4 || "continue" === t4) && i2.tryLoc <= r4 && r4 <= i2.finallyLoc && (i2 = null);
            var a3 = i2 ? i2.completion : {};
            return a3.type = t4, a3.arg = r4, i2 ? (this.method = "next", this.next = i2.finallyLoc, m2) : this.complete(a3);
          }, complete: function(t4, r4) {
            if ("throw" === t4.type) throw t4.arg;
            return "break" === t4.type || "continue" === t4.type ? this.next = t4.arg : "return" === t4.type ? (this.rval = this.arg = t4.arg, this.method = "return", this.next = "end") : "normal" === t4.type && r4 && (this.next = r4), m2;
          }, finish: function(t4) {
            for (var r4 = this.tryEntries.length - 1; r4 >= 0; --r4) {
              var e4 = this.tryEntries[r4];
              if (e4.finallyLoc === t4) return this.complete(e4.completion, e4.afterLoc), N(e4), m2;
            }
          }, catch: function(t4) {
            for (var r4 = this.tryEntries.length - 1; r4 >= 0; --r4) {
              var e4 = this.tryEntries[r4];
              if (e4.tryLoc === t4) {
                var n2 = e4.completion;
                if ("throw" === n2.type) {
                  var o3 = n2.arg;
                  N(e4);
                }
                return o3;
              }
            }
            throw Error("illegal catch attempt");
          }, delegateYield: function(r4, e4, n2) {
            return this.delegate = { iterator: G(r4), resultName: e4, nextLoc: n2 }, "next" === this.method && (this.arg = t3), m2;
          } }, r3;
        }
        function a(t3, r3) {
          (null == r3 || r3 > t3.length) && (r3 = t3.length);
          for (var e3 = 0, n2 = Array(r3); e3 < r3; e3++) n2[e3] = t3[e3];
          return n2;
        }
        function c(t3, r3) {
          var e3 = Object.keys(t3);
          if (Object.getOwnPropertySymbols) {
            var n2 = Object.getOwnPropertySymbols(t3);
            r3 && (n2 = n2.filter((function(r4) {
              return Object.getOwnPropertyDescriptor(t3, r4).enumerable;
            }))), e3.push.apply(e3, n2);
          }
          return e3;
        }
        function u(t3) {
          for (var r3 = 1; r3 < arguments.length; r3++) {
            var e3 = null != arguments[r3] ? arguments[r3] : {};
            r3 % 2 ? c(Object(e3), true).forEach((function(r4) {
              f(t3, r4, e3[r4]);
            })) : Object.getOwnPropertyDescriptors ? Object.defineProperties(t3, Object.getOwnPropertyDescriptors(e3)) : c(Object(e3)).forEach((function(r4) {
              Object.defineProperty(t3, r4, Object.getOwnPropertyDescriptor(e3, r4));
            }));
          }
          return t3;
        }
        function f(t3, r3, e3) {
          return (r3 = (function(t4) {
            var r4 = (function(t5) {
              if ("object" != n(t5) || !t5) return t5;
              var r5 = t5[Symbol.toPrimitive];
              if (void 0 !== r5) {
                var e4 = r5.call(t5, "string");
                if ("object" != n(e4)) return e4;
                throw new TypeError("@@toPrimitive must return a primitive value.");
              }
              return String(t5);
            })(t4);
            return "symbol" == n(r4) ? r4 : r4 + "";
          })(r3)) in t3 ? Object.defineProperty(t3, r3, { value: e3, enumerable: true, configurable: true, writable: true }) : t3[r3] = e3, t3;
        }
        function s(t3, r3) {
          if (null == t3) return {};
          var e3, n2, o2 = (function(t4, r4) {
            if (null == t4) return {};
            var e4 = {};
            for (var n3 in t4) if ({}.hasOwnProperty.call(t4, n3)) {
              if (-1 !== r4.indexOf(n3)) continue;
              e4[n3] = t4[n3];
            }
            return e4;
          })(t3, r3);
          if (Object.getOwnPropertySymbols) {
            var i2 = Object.getOwnPropertySymbols(t3);
            for (n2 = 0; n2 < i2.length; n2++) e3 = i2[n2], -1 === r3.indexOf(e3) && {}.propertyIsEnumerable.call(t3, e3) && (o2[e3] = t3[e3]);
          }
          return o2;
        }
        function l(t3, r3, e3, n2, o2, i2, a2) {
          try {
            var c2 = t3[i2](a2), u2 = c2.value;
          } catch (t4) {
            return void e3(t4);
          }
          c2.done ? r3(u2) : Promise.resolve(u2).then(n2, o2);
        }
        function h(t3) {
          return function() {
            var r3 = this, e3 = arguments;
            return new Promise((function(n2, o2) {
              var i2 = t3.apply(r3, e3);
              function a2(t4) {
                l(i2, n2, o2, a2, c2, "next", t4);
              }
              function c2(t4) {
                l(i2, n2, o2, a2, c2, "throw", t4);
              }
              a2(void 0);
            }));
          };
        }
        var p = e2(35), y = e2(910), v = e2(65).log, d = e2(70), g = e2(972), m = e2(523), b = m.defaultOptions, w = m.spawnWorker, L = m.terminateWorker, x = m.onMessage, E = m.loadImage, O = m.send, S = 0;
        t2.exports = h(i().mark((function t3() {
          var r3, e3, n2, c2, f2, l2, m2, j, P, _, k, T, N, A, G, I, F, R, D, M, C, U, Y, B, H, K, W, z, J, V, Z, Q, q, X, $ = arguments;
          return i().wrap((function(t4) {
            for (; ; ) switch (t4.prev = t4.next) {
              case 0:
                return r3 = $.length > 0 && void 0 !== $[0] ? $[0] : "eng", e3 = $.length > 1 && void 0 !== $[1] ? $[1] : g.LSTM_ONLY, n2 = $.length > 2 && void 0 !== $[2] ? $[2] : {}, c2 = $.length > 3 && void 0 !== $[3] ? $[3] : {}, f2 = d("Worker", S), l2 = p(u(u({}, b), n2)), m2 = l2.logger, j = l2.errorHandler, P = s(l2, o), _ = {}, k = "string" == typeof r3 ? r3.split("+") : r3, T = e3, N = c2, A = [g.DEFAULT, g.LSTM_ONLY].includes(e3) && !P.legacyCore, F = new Promise((function(t5, r4) {
                  I = t5, G = r4;
                })), R = function(t5) {
                  G(t5.message);
                }, (D = w(P)).onerror = R, S += 1, M = function(t5) {
                  var r4 = t5.id, e4 = t5.action, n3 = t5.payload;
                  return new Promise((function(t6, o2) {
                    v("[".concat(f2, "]: Start ").concat(r4, ", action=").concat(e4));
                    var i2 = "".concat(e4, "-").concat(r4);
                    _[i2] = { resolve: t6, reject: o2 }, O(D, { workerId: f2, jobId: r4, action: e4, payload: n3 });
                  }));
                }, C = function() {
                  return console.warn("`load` is depreciated and should be removed from code (workers now come pre-loaded)");
                }, U = function(t5) {
                  return M(y({ id: t5, action: "load", payload: { options: { lstmOnly: A, corePath: P.corePath, logging: P.logging } } }));
                }, Y = function(t5, r4, e4) {
                  return M(y({ id: e4, action: "FS", payload: { method: "writeFile", args: [t5, r4] } }));
                }, B = function(t5, r4) {
                  return M(y({ id: r4, action: "FS", payload: { method: "readFile", args: [t5, { encoding: "utf8" }] } }));
                }, H = function(t5, r4) {
                  return M(y({ id: r4, action: "FS", payload: { method: "unlink", args: [t5] } }));
                }, K = function(t5, r4, e4) {
                  return M(y({ id: e4, action: "FS", payload: { method: t5, args: r4 } }));
                }, W = function(t5, r4) {
                  return M(y({ id: r4, action: "loadLanguage", payload: { langs: t5, options: { langPath: P.langPath, dataPath: P.dataPath, cachePath: P.cachePath, cacheMethod: P.cacheMethod, gzip: P.gzip, lstmOnly: [g.DEFAULT, g.LSTM_ONLY].includes(T) && !P.legacyLang } } }));
                }, z = function(t5, r4, e4, n3) {
                  return M(y({ id: n3, action: "initialize", payload: { langs: t5, oem: r4, config: e4 } }));
                }, J = function() {
                  var t5 = arguments.length > 0 && void 0 !== arguments[0] ? arguments[0] : "eng", r4 = arguments.length > 1 ? arguments[1] : void 0, e4 = arguments.length > 2 ? arguments[2] : void 0, n3 = arguments.length > 3 ? arguments[3] : void 0;
                  if (A && [g.TESSERACT_ONLY, g.TESSERACT_LSTM_COMBINED].includes(r4)) throw Error("Legacy model requested but code missing.");
                  var o2 = r4 || T;
                  T = o2;
                  var i2 = e4 || N;
                  N = i2;
                  var c3, u2 = ("string" == typeof t5 ? t5.split("+") : t5).filter((function(t6) {
                    return !k.includes(t6);
                  }));
                  return k.push.apply(k, (function(t6) {
                    if (Array.isArray(t6)) return a(t6);
                  })(c3 = u2) || (function(t6) {
                    if ("undefined" != typeof Symbol && null != t6[Symbol.iterator] || null != t6["@@iterator"]) return Array.from(t6);
                  })(c3) || (function(t6, r5) {
                    if (t6) {
                      if ("string" == typeof t6) return a(t6, r5);
                      var e5 = {}.toString.call(t6).slice(8, -1);
                      return "Object" === e5 && t6.constructor && (e5 = t6.constructor.name), "Map" === e5 || "Set" === e5 ? Array.from(t6) : "Arguments" === e5 || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(e5) ? a(t6, r5) : void 0;
                    }
                  })(c3) || (function() {
                    throw new TypeError("Invalid attempt to spread non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method.");
                  })()), u2.length > 0 ? W(u2, n3).then((function() {
                    return z(t5, o2, i2, n3);
                  })) : z(t5, o2, i2, n3);
                }, V = function() {
                  return M(y({ id: arguments.length > 1 ? arguments[1] : void 0, action: "setParameters", payload: { params: arguments.length > 0 && void 0 !== arguments[0] ? arguments[0] : {} } }));
                }, Z = (function() {
                  var t5 = h(i().mark((function t6(r4) {
                    var e4, n3, o2, a2 = arguments;
                    return i().wrap((function(t7) {
                      for (; ; ) switch (t7.prev = t7.next) {
                        case 0:
                          return e4 = a2.length > 1 && void 0 !== a2[1] ? a2[1] : {}, n3 = a2.length > 2 && void 0 !== a2[2] ? a2[2] : { text: true }, o2 = a2.length > 3 ? a2[3] : void 0, t7.t0 = M, t7.t1 = y, t7.t2 = o2, t7.next = 8, E(r4);
                        case 8:
                          return t7.t3 = t7.sent, t7.t4 = e4, t7.t5 = n3, t7.t6 = { image: t7.t3, options: t7.t4, output: t7.t5 }, t7.t7 = { id: t7.t2, action: "recognize", payload: t7.t6 }, t7.t8 = (0, t7.t1)(t7.t7), t7.abrupt("return", (0, t7.t0)(t7.t8));
                        case 15:
                        case "end":
                          return t7.stop();
                      }
                    }), t6);
                  })));
                  return function(r4) {
                    return t5.apply(this, arguments);
                  };
                })(), Q = (function() {
                  var t5 = h(i().mark((function t6(r4, e4) {
                    return i().wrap((function(t7) {
                      for (; ; ) switch (t7.prev = t7.next) {
                        case 0:
                          if (!A) {
                            t7.next = 2;
                            break;
                          }
                          throw Error("`worker.detect` requires Legacy model, which was not loaded.");
                        case 2:
                          return t7.t0 = M, t7.t1 = y, t7.t2 = e4, t7.next = 7, E(r4);
                        case 7:
                          return t7.t3 = t7.sent, t7.t4 = { image: t7.t3 }, t7.t5 = { id: t7.t2, action: "detect", payload: t7.t4 }, t7.t6 = (0, t7.t1)(t7.t5), t7.abrupt("return", (0, t7.t0)(t7.t6));
                        case 12:
                        case "end":
                          return t7.stop();
                      }
                    }), t6);
                  })));
                  return function(r4, e4) {
                    return t5.apply(this, arguments);
                  };
                })(), q = (function() {
                  var t5 = h(i().mark((function t6() {
                    return i().wrap((function(t7) {
                      for (; ; ) switch (t7.prev = t7.next) {
                        case 0:
                          return null !== D && (L(D), D = null), t7.abrupt("return", Promise.resolve());
                        case 2:
                        case "end":
                          return t7.stop();
                      }
                    }), t6);
                  })));
                  return function() {
                    return t5.apply(this, arguments);
                  };
                })(), x(D, (function(t5) {
                  var r4 = t5.workerId, e4 = t5.jobId, n3 = t5.status, o2 = t5.action, i2 = t5.data, a2 = "".concat(o2, "-").concat(e4);
                  if ("resolve" === n3) v("[".concat(r4, "]: Complete ").concat(e4)), _[a2].resolve({ jobId: e4, data: i2 }), delete _[a2];
                  else if ("reject" === n3) {
                    if (_[a2].reject(i2), delete _[a2], "load" === o2 && G(i2), !j) throw Error(i2);
                    j(i2);
                  } else "progress" === n3 && m2(u(u({}, i2), {}, { userJobId: e4 }));
                })), X = { id: f2, worker: D, load: C, writeText: Y, readText: B, removeFile: H, FS: K, reinitialize: J, setParameters: V, recognize: Z, detect: Q, terminate: q }, U().then((function() {
                  return W(r3);
                })).then((function() {
                  return z(r3, e3, c2);
                })).then((function() {
                  return I(X);
                })).catch((function() {
                })), t4.abrupt("return", F);
              case 34:
              case "end":
                return t4.stop();
            }
          }), t3);
        })));
      }, 727: (t2) => {
        t2.exports = function(t3, r2) {
          t3.onmessage = function(t4) {
            var e2 = t4.data;
            r2(e2);
          };
        };
      }, 753: (t2) => {
        function r2(t3) {
          return r2 = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, r2(t3);
        }
        function e2() {
          e2 = function() {
            return n2;
          };
          var t3, n2 = {}, o = Object.prototype, i = o.hasOwnProperty, a = Object.defineProperty || function(t4, r3, e3) {
            t4[r3] = e3.value;
          }, c = "function" == typeof Symbol ? Symbol : {}, u = c.iterator || "@@iterator", f = c.asyncIterator || "@@asyncIterator", s = c.toStringTag || "@@toStringTag";
          function l(t4, r3, e3) {
            return Object.defineProperty(t4, r3, { value: e3, enumerable: true, configurable: true, writable: true }), t4[r3];
          }
          try {
            l({}, "");
          } catch (t4) {
            l = function(t5, r3, e3) {
              return t5[r3] = e3;
            };
          }
          function h(t4, r3, e3, n3) {
            var o2 = r3 && r3.prototype instanceof b ? r3 : b, i2 = Object.create(o2.prototype), c2 = new A(n3 || []);
            return a(i2, "_invoke", { value: _(t4, e3, c2) }), i2;
          }
          function p(t4, r3, e3) {
            try {
              return { type: "normal", arg: t4.call(r3, e3) };
            } catch (t5) {
              return { type: "throw", arg: t5 };
            }
          }
          n2.wrap = h;
          var y = "suspendedStart", v = "suspendedYield", d = "executing", g = "completed", m = {};
          function b() {
          }
          function w() {
          }
          function L() {
          }
          var x = {};
          l(x, u, (function() {
            return this;
          }));
          var E = Object.getPrototypeOf, O = E && E(E(G([])));
          O && O !== o && i.call(O, u) && (x = O);
          var S = L.prototype = b.prototype = Object.create(x);
          function j(t4) {
            ["next", "throw", "return"].forEach((function(r3) {
              l(t4, r3, (function(t5) {
                return this._invoke(r3, t5);
              }));
            }));
          }
          function P(t4, e3) {
            function n3(o3, a2, c2, u2) {
              var f2 = p(t4[o3], t4, a2);
              if ("throw" !== f2.type) {
                var s2 = f2.arg, l2 = s2.value;
                return l2 && "object" == r2(l2) && i.call(l2, "__await") ? e3.resolve(l2.__await).then((function(t5) {
                  n3("next", t5, c2, u2);
                }), (function(t5) {
                  n3("throw", t5, c2, u2);
                })) : e3.resolve(l2).then((function(t5) {
                  s2.value = t5, c2(s2);
                }), (function(t5) {
                  return n3("throw", t5, c2, u2);
                }));
              }
              u2(f2.arg);
            }
            var o2;
            a(this, "_invoke", { value: function(t5, r3) {
              function i2() {
                return new e3((function(e4, o3) {
                  n3(t5, r3, e4, o3);
                }));
              }
              return o2 = o2 ? o2.then(i2, i2) : i2();
            } });
          }
          function _(r3, e3, n3) {
            var o2 = y;
            return function(i2, a2) {
              if (o2 === d) throw Error("Generator is already running");
              if (o2 === g) {
                if ("throw" === i2) throw a2;
                return { value: t3, done: true };
              }
              for (n3.method = i2, n3.arg = a2; ; ) {
                var c2 = n3.delegate;
                if (c2) {
                  var u2 = k(c2, n3);
                  if (u2) {
                    if (u2 === m) continue;
                    return u2;
                  }
                }
                if ("next" === n3.method) n3.sent = n3._sent = n3.arg;
                else if ("throw" === n3.method) {
                  if (o2 === y) throw o2 = g, n3.arg;
                  n3.dispatchException(n3.arg);
                } else "return" === n3.method && n3.abrupt("return", n3.arg);
                o2 = d;
                var f2 = p(r3, e3, n3);
                if ("normal" === f2.type) {
                  if (o2 = n3.done ? g : v, f2.arg === m) continue;
                  return { value: f2.arg, done: n3.done };
                }
                "throw" === f2.type && (o2 = g, n3.method = "throw", n3.arg = f2.arg);
              }
            };
          }
          function k(r3, e3) {
            var n3 = e3.method, o2 = r3.iterator[n3];
            if (o2 === t3) return e3.delegate = null, "throw" === n3 && r3.iterator.return && (e3.method = "return", e3.arg = t3, k(r3, e3), "throw" === e3.method) || "return" !== n3 && (e3.method = "throw", e3.arg = new TypeError("The iterator does not provide a '" + n3 + "' method")), m;
            var i2 = p(o2, r3.iterator, e3.arg);
            if ("throw" === i2.type) return e3.method = "throw", e3.arg = i2.arg, e3.delegate = null, m;
            var a2 = i2.arg;
            return a2 ? a2.done ? (e3[r3.resultName] = a2.value, e3.next = r3.nextLoc, "return" !== e3.method && (e3.method = "next", e3.arg = t3), e3.delegate = null, m) : a2 : (e3.method = "throw", e3.arg = new TypeError("iterator result is not an object"), e3.delegate = null, m);
          }
          function T(t4) {
            var r3 = { tryLoc: t4[0] };
            1 in t4 && (r3.catchLoc = t4[1]), 2 in t4 && (r3.finallyLoc = t4[2], r3.afterLoc = t4[3]), this.tryEntries.push(r3);
          }
          function N(t4) {
            var r3 = t4.completion || {};
            r3.type = "normal", delete r3.arg, t4.completion = r3;
          }
          function A(t4) {
            this.tryEntries = [{ tryLoc: "root" }], t4.forEach(T, this), this.reset(true);
          }
          function G(e3) {
            if (e3 || "" === e3) {
              var n3 = e3[u];
              if (n3) return n3.call(e3);
              if ("function" == typeof e3.next) return e3;
              if (!isNaN(e3.length)) {
                var o2 = -1, a2 = function r3() {
                  for (; ++o2 < e3.length; ) if (i.call(e3, o2)) return r3.value = e3[o2], r3.done = false, r3;
                  return r3.value = t3, r3.done = true, r3;
                };
                return a2.next = a2;
              }
            }
            throw new TypeError(r2(e3) + " is not iterable");
          }
          return w.prototype = L, a(S, "constructor", { value: L, configurable: true }), a(L, "constructor", { value: w, configurable: true }), w.displayName = l(L, s, "GeneratorFunction"), n2.isGeneratorFunction = function(t4) {
            var r3 = "function" == typeof t4 && t4.constructor;
            return !!r3 && (r3 === w || "GeneratorFunction" === (r3.displayName || r3.name));
          }, n2.mark = function(t4) {
            return Object.setPrototypeOf ? Object.setPrototypeOf(t4, L) : (t4.__proto__ = L, l(t4, s, "GeneratorFunction")), t4.prototype = Object.create(S), t4;
          }, n2.awrap = function(t4) {
            return { __await: t4 };
          }, j(P.prototype), l(P.prototype, f, (function() {
            return this;
          })), n2.AsyncIterator = P, n2.async = function(t4, r3, e3, o2, i2) {
            void 0 === i2 && (i2 = Promise);
            var a2 = new P(h(t4, r3, e3, o2), i2);
            return n2.isGeneratorFunction(r3) ? a2 : a2.next().then((function(t5) {
              return t5.done ? t5.value : a2.next();
            }));
          }, j(S), l(S, s, "Generator"), l(S, u, (function() {
            return this;
          })), l(S, "toString", (function() {
            return "[object Generator]";
          })), n2.keys = function(t4) {
            var r3 = Object(t4), e3 = [];
            for (var n3 in r3) e3.push(n3);
            return e3.reverse(), function t5() {
              for (; e3.length; ) {
                var n4 = e3.pop();
                if (n4 in r3) return t5.value = n4, t5.done = false, t5;
              }
              return t5.done = true, t5;
            };
          }, n2.values = G, A.prototype = { constructor: A, reset: function(r3) {
            if (this.prev = 0, this.next = 0, this.sent = this._sent = t3, this.done = false, this.delegate = null, this.method = "next", this.arg = t3, this.tryEntries.forEach(N), !r3) for (var e3 in this) "t" === e3.charAt(0) && i.call(this, e3) && !isNaN(+e3.slice(1)) && (this[e3] = t3);
          }, stop: function() {
            this.done = true;
            var t4 = this.tryEntries[0].completion;
            if ("throw" === t4.type) throw t4.arg;
            return this.rval;
          }, dispatchException: function(r3) {
            if (this.done) throw r3;
            var e3 = this;
            function n3(n4, o3) {
              return c2.type = "throw", c2.arg = r3, e3.next = n4, o3 && (e3.method = "next", e3.arg = t3), !!o3;
            }
            for (var o2 = this.tryEntries.length - 1; o2 >= 0; --o2) {
              var a2 = this.tryEntries[o2], c2 = a2.completion;
              if ("root" === a2.tryLoc) return n3("end");
              if (a2.tryLoc <= this.prev) {
                var u2 = i.call(a2, "catchLoc"), f2 = i.call(a2, "finallyLoc");
                if (u2 && f2) {
                  if (this.prev < a2.catchLoc) return n3(a2.catchLoc, true);
                  if (this.prev < a2.finallyLoc) return n3(a2.finallyLoc);
                } else if (u2) {
                  if (this.prev < a2.catchLoc) return n3(a2.catchLoc, true);
                } else {
                  if (!f2) throw Error("try statement without catch or finally");
                  if (this.prev < a2.finallyLoc) return n3(a2.finallyLoc);
                }
              }
            }
          }, abrupt: function(t4, r3) {
            for (var e3 = this.tryEntries.length - 1; e3 >= 0; --e3) {
              var n3 = this.tryEntries[e3];
              if (n3.tryLoc <= this.prev && i.call(n3, "finallyLoc") && this.prev < n3.finallyLoc) {
                var o2 = n3;
                break;
              }
            }
            o2 && ("break" === t4 || "continue" === t4) && o2.tryLoc <= r3 && r3 <= o2.finallyLoc && (o2 = null);
            var a2 = o2 ? o2.completion : {};
            return a2.type = t4, a2.arg = r3, o2 ? (this.method = "next", this.next = o2.finallyLoc, m) : this.complete(a2);
          }, complete: function(t4, r3) {
            if ("throw" === t4.type) throw t4.arg;
            return "break" === t4.type || "continue" === t4.type ? this.next = t4.arg : "return" === t4.type ? (this.rval = this.arg = t4.arg, this.method = "return", this.next = "end") : "normal" === t4.type && r3 && (this.next = r3), m;
          }, finish: function(t4) {
            for (var r3 = this.tryEntries.length - 1; r3 >= 0; --r3) {
              var e3 = this.tryEntries[r3];
              if (e3.finallyLoc === t4) return this.complete(e3.completion, e3.afterLoc), N(e3), m;
            }
          }, catch: function(t4) {
            for (var r3 = this.tryEntries.length - 1; r3 >= 0; --r3) {
              var e3 = this.tryEntries[r3];
              if (e3.tryLoc === t4) {
                var n3 = e3.completion;
                if ("throw" === n3.type) {
                  var o2 = n3.arg;
                  N(e3);
                }
                return o2;
              }
            }
            throw Error("illegal catch attempt");
          }, delegateYield: function(r3, e3, n3) {
            return this.delegate = { iterator: G(r3), resultName: e3, nextLoc: n3 }, "next" === this.method && (this.arg = t3), m;
          } }, n2;
        }
        function n(t3, r3, e3, n2, o, i, a) {
          try {
            var c = t3[i](a), u = c.value;
          } catch (t4) {
            return void e3(t4);
          }
          c.done ? r3(u) : Promise.resolve(u).then(n2, o);
        }
        t2.exports = (function() {
          var t3, r3 = (t3 = e2().mark((function t4(r4, n2) {
            return e2().wrap((function(t5) {
              for (; ; ) switch (t5.prev = t5.next) {
                case 0:
                  r4.postMessage(n2);
                case 1:
                case "end":
                  return t5.stop();
              }
            }), t4);
          })), function() {
            var r4 = this, e3 = arguments;
            return new Promise((function(o, i) {
              var a = t3.apply(r4, e3);
              function c(t4) {
                n(a, o, i, c, u, "next", t4);
              }
              function u(t4) {
                n(a, o, i, c, u, "throw", t4);
              }
              c(void 0);
            }));
          });
          return function(t4, e3) {
            return r3.apply(this, arguments);
          };
        })();
      }, 830: (t2, r2, e2) => {
        function n(t3) {
          return n = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, n(t3);
        }
        function o(t3, r3) {
          var e3 = Object.keys(t3);
          if (Object.getOwnPropertySymbols) {
            var n2 = Object.getOwnPropertySymbols(t3);
            r3 && (n2 = n2.filter((function(r4) {
              return Object.getOwnPropertyDescriptor(t3, r4).enumerable;
            }))), e3.push.apply(e3, n2);
          }
          return e3;
        }
        function i(t3) {
          for (var r3 = 1; r3 < arguments.length; r3++) {
            var e3 = null != arguments[r3] ? arguments[r3] : {};
            r3 % 2 ? o(Object(e3), true).forEach((function(r4) {
              a(t3, r4, e3[r4]);
            })) : Object.getOwnPropertyDescriptors ? Object.defineProperties(t3, Object.getOwnPropertyDescriptors(e3)) : o(Object(e3)).forEach((function(r4) {
              Object.defineProperty(t3, r4, Object.getOwnPropertyDescriptor(e3, r4));
            }));
          }
          return t3;
        }
        function a(t3, r3, e3) {
          return (r3 = (function(t4) {
            var r4 = (function(t5) {
              if ("object" != n(t5) || !t5) return t5;
              var r5 = t5[Symbol.toPrimitive];
              if (void 0 !== r5) {
                var e4 = r5.call(t5, "string");
                if ("object" != n(e4)) return e4;
                throw new TypeError("@@toPrimitive must return a primitive value.");
              }
              return String(t5);
            })(t4);
            return "symbol" == n(r4) ? r4 : r4 + "";
          })(r3)) in t3 ? Object.defineProperty(t3, r3, { value: e3, enumerable: true, configurable: true, writable: true }) : t3[r3] = e3, t3;
        }
        var c = e2(330).rE, u = e2(286);
        t2.exports = i(i({}, u), {}, { workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@v".concat(c, "/dist/worker.min.js") });
      }, 862: (t2) => {
        t2.exports = function(t3) {
          t3.terminate();
        };
      }, 877: (t2, r2, e2) => {
        function n(t3) {
          return n = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, n(t3);
        }
        function o(t3, r3) {
          var e3 = Object.keys(t3);
          if (Object.getOwnPropertySymbols) {
            var n2 = Object.getOwnPropertySymbols(t3);
            r3 && (n2 = n2.filter((function(r4) {
              return Object.getOwnPropertyDescriptor(t3, r4).enumerable;
            }))), e3.push.apply(e3, n2);
          }
          return e3;
        }
        function i(t3, r3, e3) {
          return (r3 = (function(t4) {
            var r4 = (function(t5) {
              if ("object" != n(t5) || !t5) return t5;
              var r5 = t5[Symbol.toPrimitive];
              if (void 0 !== r5) {
                var e4 = r5.call(t5, "string");
                if ("object" != n(e4)) return e4;
                throw new TypeError("@@toPrimitive must return a primitive value.");
              }
              return String(t5);
            })(t4);
            return "symbol" == n(r4) ? r4 : r4 + "";
          })(r3)) in t3 ? Object.defineProperty(t3, r3, { value: e3, enumerable: true, configurable: true, writable: true }) : t3[r3] = e3, t3;
        }
        e2(30);
        var a = e2(364), c = e2(603), u = e2(535), f = e2(192), s = e2(972), l = e2(971), h = e2(65).setLogging;
        t2.exports = (function(t3) {
          for (var r3 = 1; r3 < arguments.length; r3++) {
            var e3 = null != arguments[r3] ? arguments[r3] : {};
            r3 % 2 ? o(Object(e3), true).forEach((function(r4) {
              i(t3, r4, e3[r4]);
            })) : Object.getOwnPropertyDescriptors ? Object.defineProperties(t3, Object.getOwnPropertyDescriptors(e3)) : o(Object(e3)).forEach((function(r4) {
              Object.defineProperty(t3, r4, Object.getOwnPropertyDescriptor(e3, r4));
            }));
          }
          return t3;
        })({ languages: f, OEM: s, PSM: l, createScheduler: a, createWorker: c, setLogging: h }, u);
      }, 910: (t2, r2, e2) => {
        var n = e2(70), o = 0;
        t2.exports = function(t3) {
          var r3 = t3.id, e3 = t3.action, i = t3.payload, a = void 0 === i ? {} : i, c = r3;
          return void 0 === c && (c = n("Job", o), o += 1), { id: c, action: e3, payload: a };
        };
      }, 938: (t2) => {
        function r2(t3) {
          return r2 = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(t4) {
            return typeof t4;
          } : function(t4) {
            return t4 && "function" == typeof Symbol && t4.constructor === Symbol && t4 !== Symbol.prototype ? "symbol" : typeof t4;
          }, r2(t3);
        }
        t2.exports = function(t3) {
          var e2 = {};
          return "undefined" != typeof WorkerGlobalScope ? e2.type = "webworker" : "object" === ("undefined" == typeof document ? "undefined" : r2(document)) ? e2.type = "browser" : "object" === ("undefined" == typeof process ? "undefined" : r2(process)) && (e2.type = "node"), void 0 === t3 ? e2 : e2[t3];
        };
      }, 971: (t2) => {
        t2.exports = { OSD_ONLY: "0", AUTO_OSD: "1", AUTO_ONLY: "2", AUTO: "3", SINGLE_COLUMN: "4", SINGLE_BLOCK_VERT_TEXT: "5", SINGLE_BLOCK: "6", SINGLE_LINE: "7", SINGLE_WORD: "8", CIRCLE_WORD: "9", SINGLE_CHAR: "10", SPARSE_TEXT: "11", SPARSE_TEXT_OSD: "12", RAW_LINE: "13" };
      }, 972: (t2) => {
        t2.exports = { TESSERACT_ONLY: 0, LSTM_ONLY: 1, TESSERACT_LSTM_COMBINED: 2, DEFAULT: 3 };
      } }, r = {};
      function e(n) {
        var o = r[n];
        if (void 0 !== o) return o.exports;
        var i = r[n] = { id: n, loaded: false, exports: {} };
        return t[n].call(i.exports, i, i.exports, e), i.loaded = true, i.exports;
      }
      return e.nmd = (t2) => (t2.paths = [], t2.children || (t2.children = []), t2), e(877);
    })()));
  })(tesseract_min$1);
  var tesseract_minExports = tesseract_min$1.exports;
  var tesseract_min = /* @__PURE__ */ getDefaultExportFromCjs(tesseract_minExports);
  return __toCommonJS(stdin_exports);
})();

// Generated by scripts/translation-pack.mjs.
const pack = {
  "filename": "Pdf4Agent-translation.zip",
  "size": 154434082,
  "sha256": "34f58773ee4fc89c886fd32dd6e1eaeb87c6123ce2738a2c1680dc0be3dbcb82",
  "manifest": "6471321304edbb154b4ffb485158ed1e3e77c52be008acbe73236a6ee3445b59",
  "chunk": 4194304,
  "hashes": [
    "5385fa5b0ff5c4841581d45a15bf7158ab47b45db2b869c5dad57b17da57fe46",
    "0e9d9beb1b03f778ecfd95af61d09030f1db312bb8bb80f7f475f3f667667c7f",
    "02be9477b4c64012419df31f475a91089f0817b700e69aeb5f99cd632a5d0a79",
    "e3c502e8242c516a1ac071f9e296304dbbad408b3d52fb92f316f30af2fec9e6",
    "40d2589ba903bcceecf3360b7e3b62ecb7c1424cd7fb3638488dc95adc96ba5b",
    "518894005f39d6c810a0076e75428daf8441e23c9145e1dda7d7e8ab62ca2c01",
    "804250ec40a2f78f44fb4e25b9a48002ee6ea8ef9d65b2b3f3ae4b47c5654ac7",
    "cdc966be928d8a97a7b0605cf5796b4742288e2d80093a45615ea4764adf696d",
    "72a0ed3e993a47c09a69ff77fee6e787d324989d07b252b507654764ab45008a",
    "bc3668205ccda7fdf03e54e578c94e232c1e9102168de4ec4a1c0783558c65d5",
    "a4614de45c5b9ae462b1d1a29a407693972471f3f80e59dae81d1d93ee474d04",
    "9f6eb4b47cb2aabf963e221d254a2a9adedb99f5e9eb53dad7c3ce45cdbbfab7",
    "61a8bf4b17cccac4efcd4c25c5c31bae9206c969066ea7fd9894b58a8811a9ef",
    "427f145d7fe9ab9a76d901a7ee79f6244ec0667f1490563057a5d63819f41406",
    "23ca959837f2a10166f15a1191e1537dbe4979d4992b4d516baa4fcfb1b7d22c",
    "d2ac764b24d1c2a833967a5a2522215f546edd933933876d3cd558647de7ca43",
    "2c6ef0b79ff8118566590c6ad0bf463bbc676b27fb9a9ec10c6389da4ab14bab",
    "498872c8ef1bd74dcf9cfa1a8f0f636a143cecac83e7ebd29ce9a0d33dabb929",
    "dedea0aa083b251568d7001154ed5848c0ba94472e5e157a9bb7f6e0f45ea9fc",
    "f9d6b70cec32c19869b0f61e52fff6abc5af9be1c385b3a3867113b45cb69c42",
    "5f3118520907481cb78ecb4165e6faf3ede358ccb624e82cbd6aca98624be449",
    "99a80a8671403b731da3ff1f5cebb81e7ca1d5165faa20b76a1e4b58b619a2bf",
    "d216f8811dda9e7fe88dd6c23b0d86c935d23c0b0f51af6c302c1aa65b543428",
    "84171f1b965b6aa7ce020bb04c8b73f4a72704ad4f7361de3ffb770a039235d7",
    "f80e25c03a78c9ae434c4a0c113b205332c25e96989bc80ca42174d7b86947d5",
    "433a7e18f62c8a9097a2c977bf1957d0a09fc11f47f9cad004824a616dd9c86b",
    "fcb6cb9cabe6643b6e0a8f3841986fe7fbdcf3515b7c42dbc5ef55e5134eb96e",
    "66df78b5715876256f1649cfef520e2a48e5f50b1a97a76d81c292a10139ba4f",
    "e96f86858fbae5af600c3804d7d3f8ad8387891225192c5e2f21f38d0ff7f827",
    "00a820ad3b0814766bf00faf29872cc4affc3d82b48743a787eb8b1d01f0bd92",
    "85a3dcd50a7a6135a981416ff4b45148c545ef1d2e7cfa558fe108708c884a70",
    "0e24c76af88ed3650e9bf1f3357c5bd694c367b0094b47e67120a4eeb8695cfc",
    "133cc23bf726e6e479b48885c224a8e509f5d69f0b934602a78ae429f6d89006",
    "e49d500845bff8ad9747a8340303695549eefa1d4d6f7205527a0bf15073b4ce",
    "921e6ce413ed96fd152807c4e7c5da5eaa6bb5eda0c7713af8c4f73b9abe545b",
    "cd6d74181d2666c499d674141665e9f797ede093fcd2459c03413a8de9f0e0ca",
    "ef79d06e586edef4ed5c0ca35d47fed5d63de917b57b6f226df1700710f535cb"
  ],
  "entries": [
    {
      "group": "zh-Hant-en",
      "type": "model",
      "offset": 70,
      "packed": 33647350,
      "compressedSha256": "f12a0b0df1e471fe8d75f6d885f83963b176e34147bb381bd7896acb48dcc2d0",
      "bytes": 43849787,
      "sha256": "0aee91790894458f5d367551f6edcd4c9cb97852c34f221bcbf9f4701ebcf0cd"
    },
    {
      "group": "zh-Hant-en",
      "type": "trgvocab",
      "offset": 33647478,
      "packed": 408362,
      "compressedSha256": "104a31a8f86ef6c6e9e30a9e9893917063ad1a6f4d7223f89e017e50f0186aa2",
      "bytes": 812572,
      "sha256": "7bf002db37c10d3b114cc5588d7fdcb16c57d0fd1e2c34354c22cc9f0b6c3c29"
    },
    {
      "group": "zh-Hant-en",
      "type": "lex",
      "offset": 34055903,
      "packed": 3267633,
      "compressedSha256": "dd25577be28d24979f345ba18202a6e71383625afc0d27c9a1c7d93b482651ac",
      "bytes": 6385944,
      "sha256": "aa7daf6cfc85c0cd2c10e2944d66f6da55497c9c6408789f3adfded4074c2fb1"
    },
    {
      "group": "zh-Hant-en",
      "type": "srcvocab",
      "offset": 37323594,
      "packed": 423296,
      "compressedSha256": "b28ea2abd8d0a17122c4ef43725ce3fe30f18e92e67a24e293650aa12afc2af8",
      "bytes": 769669,
      "sha256": "5cc6a76611dbf86219f109141533606b15ecb34eee83673bb86b2c16b14734db"
    },
    {
      "group": "en-zh-Hant",
      "type": "trgvocab",
      "offset": 37746948,
      "packed": 416564,
      "compressedSha256": "db19cb2c7afd3385c3bf276994d396543c33c45fb716d06f87cd793306ee7815",
      "bytes": 751671,
      "sha256": "22b91a4436d70b91ab8777c677252ab5fae2bc284d71f977df5206c110e3444c"
    },
    {
      "group": "en-zh-Hant",
      "type": "model",
      "offset": 38163582,
      "packed": 33286630,
      "compressedSha256": "a360922ba0e55d6bcfaa4502e55bd6f6807d381bdec67723f3f742b30359108d",
      "bytes": 43849787,
      "sha256": "559ab90d723a58c1f1e2ab7cc12137bc667af5ba3e325e3eb30b5cdc930db520"
    },
    {
      "group": "en-zh-Hant",
      "type": "srcvocab",
      "offset": 71450270,
      "packed": 405201,
      "compressedSha256": "6c3ebf9e0753d2b7cae7abec76ca7d2a442be5d5be8ce287f5b94e127cbffcda",
      "bytes": 803694,
      "sha256": "2266df70492162a249ab1c0154f929bd6098b246544c666c1a0d5a24dde7d2ea"
    },
    {
      "group": "en-zh-Hant",
      "type": "lex",
      "offset": 71855534,
      "packed": 2289743,
      "compressedSha256": "3b43c2d78cf68b666a1b0d0394f438a4d9fec8f9e4e14c6453c80f9870b88361",
      "bytes": 4057188,
      "sha256": "d891404d1436a7334df12539fe30a26f9e9f2b80bd42fdb8b5f8849e8a1e942b"
    },
    {
      "group": "en-ja",
      "type": "srcvocab",
      "offset": 74145330,
      "packed": 405230,
      "compressedSha256": "ed73e3378fff0b7ba01f0501f5f1c79dc5cf63c06a8781c8d012d76b4c9fbdbb",
      "bytes": 796275,
      "sha256": "970c98d174fc01e0339fbabbf45af36a4be3f26f819ec1a5ea1189f71e091889"
    },
    {
      "group": "en-ja",
      "type": "model",
      "offset": 74550625,
      "packed": 33049691,
      "compressedSha256": "4ce277fd7493e36ce89d63fbb0cfc957214f5e9fc4a9669abd90d96a6e4bdaab",
      "bytes": 43849787,
      "sha256": "59ae659f9bb63e4f81f474fe3c03d3f4499434b5f9e779fab7c12a45f31fd562"
    },
    {
      "group": "en-ja",
      "type": "trgvocab",
      "offset": 107600369,
      "packed": 431626,
      "compressedSha256": "68abee604b62758817370f80e9228347a8bbe4812b9e31a00dd285d92e83ea73",
      "bytes": 827144,
      "sha256": "3b3d9f8f3a034d98d0a476f1794fa79c01e4e98a967ceb6777a66ba2d03ec1e1"
    },
    {
      "group": "en-ja",
      "type": "lex",
      "offset": 108032053,
      "packed": 2340591,
      "compressedSha256": "53a8a26ef7e2460c0a91ced2058a6c4671856a67c34187ed83e9959c0f7cd1f2",
      "bytes": 4128360,
      "sha256": "edfb7eb47b98a2689b804ab3614c31b24f1257aa54b1154da3d85e1ae8152d9f"
    },
    {
      "group": "ja-en",
      "type": "lex",
      "offset": 110372702,
      "packed": 4817400,
      "compressedSha256": "7ac426ca25d923f156cb6955e0ad782c40614bb5f18171d5b327acb375f5477b",
      "bytes": 9348172,
      "sha256": "525f412f0d210536c2933c78ae395fa0bf2b5ee6cc5dda61ebc2e79410ebaee4"
    },
    {
      "group": "ja-en",
      "type": "model",
      "offset": 115190167,
      "packed": 32564310,
      "compressedSha256": "41d7c2257f5e9a341be26f29abf2d471aa0cdf8d9e6ba6f59b698d6c998f4e85",
      "bytes": 43977787,
      "sha256": "3a603e20bfe1be86071913f9e23ab5129075bc0a8490151020ac4821e4f17302"
    },
    {
      "group": "ja-en",
      "type": "vocab",
      "offset": 147754527,
      "packed": 746360,
      "compressedSha256": "84dca749b1e6de13243c8e69f2f5a8a545ddfd10b650d4b11ddd7a24f8e137b1",
      "bytes": 1443222,
      "sha256": "5cb217758bae05877bb3f0c2f612e4e7c1e4cb03c10db11f4a47098d7ae62919"
    },
    {
      "group": "runtime",
      "type": "wasm",
      "offset": 148500949,
      "packed": 1784682,
      "compressedSha256": "f46cd73ea5c8540b9c8ca2c201757073810f5330b5abdf804da3d2dc6edb2c7f",
      "bytes": 4960506,
      "sha256": "a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc"
    },
    {
      "group": "runtime",
      "type": "js",
      "offset": 150285691,
      "packed": 22322,
      "compressedSha256": "e976ee8c59639d7094659e529cbc279712b66792cf6c692aa598362418a125c2",
      "bytes": 100187,
      "sha256": "faff1ef6285b0d26f01787776fd49299dfb756ecb9688aa990c250e66797b47d"
    },
    {
      "group": "font",
      "type": "font",
      "offset": 150308070,
      "packed": 3884314,
      "compressedSha256": "0123025d69d0486b90d22ad4692c21e0fa789f574f3c7da72d9821fca39d10aa",
      "bytes": 4533028,
      "sha256": "dff723ba59d57d136764a04b9b2d03205544f7cd785a711442d6d2d085ac5073"
    }
  ]
};

export const languages=['zh-Hant','en','ja'];
export const pivoted=(a,b)=>a!=='en'&&b!=='en'&&a!==b;

async function digest(bytes){
  const result=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(result,b=>b.toString(16).padStart(2,'0')).join('');
}
const verified=new WeakSet();
export async function verifyPack(blob,{signal,onProgress=()=>{}}={}){
  signal?.throwIfAborted();
  if(!(blob instanceof Blob)||blob.size!==pack.size)throw Error('pack');
  if(verified.has(blob)){onProgress(1);return;}
  // Check the entire archive in small slices, including the license files.
  // Each chosen member is verified again after decompression.
  for(let i=0;i<pack.hashes.length;i++){
    signal?.throwIfAborted();
    const bytes=await blob.slice(i*pack.chunk,(i+1)*pack.chunk).arrayBuffer();
    if(await digest(bytes)!==pack.hashes[i])throw Error('pack');
    onProgress((i+1)/pack.hashes.length);
  }
  signal?.throwIfAborted();
  verified.add(blob);
}
async function member(blob,entry,signal){
  signal?.throwIfAborted();
  const part=await blob.slice(entry.offset,entry.offset+entry.packed).arrayBuffer();
  if(await digest(part)!==entry.compressedSha256)throw Error('pack');
  signal?.throwIfAborted();
  const stream=new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const data=await new Response(stream).arrayBuffer();
  if(data.byteLength!==entry.bytes||await digest(data)!==entry.sha256)throw Error('pack');
  signal?.throwIfAborted();
  return data;
}
function request(worker,message,signal,notify){
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const finish=(error,result)=>{
      worker.onmessage=worker.onerror=worker.onmessageerror=null;
      clearTimeout(timer);signal?.removeEventListener('abort',abort);
      if(error)reject(error);else resolve(result);
    };
    const failed=(reason='gpu-worker')=>finish(Object.assign(Error('engine'),{reason}));
    const abort=()=>finish(signal.reason);
    const timer=setTimeout(()=>failed('gpu-timeout'),180000);
    signal?.addEventListener('abort',abort,{once:true});
    worker.onerror=worker.onmessageerror=()=>failed();
    worker.onmessage=({data})=>{
      if(message.type==='init' && data?.type==='ready')return finish();
      if(message.type==='translate' && data?.type==='result' && Array.isArray(data.translations)
          && data.translations.length===message.sentences.length && data.translations.every(x=>(message.partial&&x===null)||(typeof x==='string'&&x.trim()))) {
        notify?.(data.status);
        return finish(null,data.translations);
      }
      failed(message.type==='init'?'gpu-session':'gpu-run');
    };
    try{worker.postMessage(message,Object.values(message.assets||{}));}
    catch{failed();}
  });
}

// Never join text across a page or explicit line break. Split long sentences
// at a word boundary when possible, without breaking a Unicode code point.
function units(text,locale){
  const parts=[],max=locale==='en'?450:136;
  const segmenter=Intl.Segmenter?new Intl.Segmenter(locale,{granularity:'sentence'}):null;
  function piece(str){
    const value=str.trim(),start=str.indexOf(value);
    if(!value || !/\p{L}/u.test(value)){parts.push({literal:str});return;}
    if(start>0)parts.push({literal:str.slice(0,start)});
    parts.push({text:value});
    const rest=str.slice(start+value.length);
    if(rest)parts.push({literal:rest});
  }
  for(const line of text.replace(/\r\n?/g,'\n').split(/(\n+)/)){
    if(!line.trim()){parts.push({literal:line});continue;}
    for(const {segment} of segmenter?.segment(line)||[{segment:line}]){
      let rest=segment;
      while(rest.length>max){
        const last=Math.max(rest.lastIndexOf(' ',max-1),rest.lastIndexOf('，',max-1),rest.lastIndexOf('、',max-1));
        let cut=last>max/2?last+1:max;
        if(/[\uD800-\uDBFF]/.test(rest[cut-1]))cut--;
        piece(rest.slice(0,cut));rest=rest.slice(cut);
      }
      piece(rest);
    }
  }
  return parts;
}
async function stage(blob,input,from,to,{signal,report,partial,backend,notify}){
  const direction=from+'-'+to;
  report(0,'loading');
  const entries=pack.entries.filter(e=>e.group===direction||e.group==='runtime');
  const assets={};
  for(const [i,e] of entries.entries()){
    assets[e.type]=await member(blob,e,signal);
    report(.12*(i+1)/entries.length,'loading');
  }
  let retried=false;
  const worker=await translationWorker(assets.js,backend==='gpu',signal);
  try{
    await request(worker,{type:'init',direction,assets,backend},signal);
    const pages=input.map(text=>units(text??'',from));
    const work=pages.flat().filter(s=>s.text);
    report(.18,'translating');
    for(let i=0;i<work.length;i+=6){
      const group=work.slice(i,i+6);
      const values=await request(worker,{type:'translate',partial,sentences:group.map(u=>u.text)},signal,state=>notify(state,retried));
      group.forEach((s,j)=>s.result=values[j]?.trim()??null);
      report(.18+.82*(i+group.length)/work.length,'translating');
    }
    return pages.map((parts,index)=>input[index]===null||parts.some(part=>part.result===null)?null:parts.map((s,i)=>{
      const separator=to==='en' && s.result && parts[i-1]?.result?' ':'';
      return separator+(s.result??s.literal);
    }).join(''));
  }finally{worker.terminate();}
}

export async function translateUnits(pages,{source,target,translationPack,signal,onProgress=()=>{},backend='auto',onBackend},partial=false){
  if(!languages.includes(source)||!languages.includes(target)||target===source)throw Error('language');
  if(!['auto','cpu','gpu','webgpu'].includes(backend))throw Error('mode');
  const input=pages.map(p=>p.source.replace(/\0/g,''));
  if(!input.some(t=>t.trim()))throw Error('empty');
  if(pages.length>(partial?25000:200)||input.reduce((n,t)=>n+t.length,0)>500000)throw Error('limit');
  await verifyPack(translationPack,{signal,onProgress:f=>onProgress(.08*f,'verify')});
  const route=pivoted(source,target)?[source,'en',target]:[source,target];
  let current=input,pivot;
  for(let i=0;i<route.length-1;i++){
    const from=route[i],to=route[i+1];

    // For these int8 packs, transferring the matrices back to WASM dominates
    // end-to-end time. Only explicitly selected WebGPU uses the JSPI bridge.
    const prefer=backend==='gpu'||backend==='webgpu';
    let highWater=0;
    const reasons=['int8-cpu','hybrid','small-batch','gpu-unavailable','gpu-adapter','gpu-device','gpu-validation','gpu-lost',
      'gpu-session','gpu-run','gpu-timeout','gpu-worker'];
    let resourceRetried=false;
    const run=(device,retry)=>stage(translationPack,current,from,to,{signal,partial,backend:device,
      report:(f,phase)=>{
        highWater=Math.max(highWater,f);
        onProgress(.08+.92*(i+highWater)/(route.length-1),phase,{from,to,step:i+1,steps:route.length-1});
      },
      notify:(state,retried)=>{
        resourceRetried ||= retried;
        const reason=retry || (backend==='cpu'?'requested':reasons.includes(state?.reason)?state.reason:'int8-cpu');
        const detail=Object.freeze({backend:state?.backend==='webgpu'?'webgpu':'cpu',requested:prefer?'gpu':backend==='cpu'?'cpu':'auto',
          reason,...(resourceRetried?{resourceRetried:true}:{}),
          dispatch:Number.isSafeInteger(state?.dispatch)?state.dispatch:0,from,to});
        try{onBackend?.(detail);}catch{}
      }});
    try{current=await run(prefer?'gpu':'cpu');}
    catch(error){
      signal?.throwIfAborted();
      if(!prefer||error?.message!=='engine')throw error;
      current=await run('cpu',reasons.includes(error.reason)?error.reason:'gpu-run');
    }
    if(i===0&&route.length===3)pivot=current;
  }
  signal?.throwIfAborted();
  onProgress(1,'done');
  return pages.map(({page,source,ocr},i)=>({page,source,ocr:!!ocr,...(pivot?{pivot:pivot[i]}:{}),translation:current[i]}));
}

export async function japaneseFont(translationPack,signal){
  await verifyPack(translationPack,{signal});
  return new Uint8Array(await member(translationPack,pack.entries.find(e=>e.type==='font'),signal));
}

function bridge(source) {
      return source.replace("rawInvoker = embind__requireFunction(invokerSignature, rawInvoker);",
        "rawInvoker = embind__requireFunction(invokerSignature, rawInvoker);if(methodName==='translate')rawInvoker=WebAssembly.promising(rawInvoker);")
        .replace("return onDone(rv);","return rv instanceof Promise ? rv.then(onDone) : onDone(rv);")
        .replace("const instance = new WebAssembly.Instance(module, info);",
          "Module.bindMatMul(info.wasm_gemm);const instance = new WebAssembly.Instance(module, info);");
    }

// Model4Agent | MIT. Workers receive reviewed code only after ZIP verification.
// Mozilla's loader and the bridge changes are covered by MPL-2.0. See notices.
const decoder=new TextDecoder('utf-8',{fatal:true});
function localWorker(parts){
  return URL.createObjectURL(new Blob(parts,{type:'text/javascript'}));
}
function exact(code,marker,replacement){
  const parts=code.split(marker);
  if(parts.length!==2)throw Error('engine');
  return parts.join(replacement);
}
function ortBootstrap(bytes){
  // The post-export pthread bootstrap includes Node-only top-level await.
  // The browser engines explicitly run with numThreads=1.
  const parts=decoder.decode(bytes).split('export default ortWasmThreaded;');
  if(parts.length!==2)throw Error('engine');
  const code=parts[0].replaceAll('import.meta.url','self.location.href');
  return 'const imageDocsORT=(()=>{\n'+code+'\nreturn options=>ortWasmThreaded({...options,locateFile:()=>self.location.href});})();\n';
}
function embeddedRuntime(bytes){
  const code=decoder.decode(bytes).replaceAll('import.meta.url','self.location.href').replaceAll('typeof import.meta','typeof self');
  return exact(code,/\(await import\((?:\/\*webpackIgnore:true\*\/)?[$\w]+\)\)\.default/,'imageDocsORT');
}
function transformers(bytes){
  const code=embeddedRuntime(bytes);
  const split=code.lastIndexOf('export{');
  if(split<0)throw Error('engine');
  const names=new Map(code.slice(split+7).replace(/\};\s*$/,'').split(',').map(s=>{
    const [variable,name]=s.trim().split(/\s+as\s+/);
    return [name||variable,variable];
  }));
  const exports=['env','RawImage','GlmOcrForConditionalGeneration','Glm46VProcessor'].map(name=>{
    const local=names.get(name);
    if(!local||!/^[$\w]+$/.test(local))throw Error('engine');
    return name+':'+local;
  });
  return 'const imageDocsLibrary=(()=>{\n'+code.slice(0,split)+'\nreturn {'+exports.join(',')+'};})();\n';
}
function imageWorkerURL(glm,parts,ppGPU){
  // Link authenticated runtimes into the initial worker. No blob script
  // import, module fetch or unsafe-eval is required by the application CSP.
  if(glm){
    const files=parts.files;
    return localWorker([ortBootstrap(files['runtime/ort-wasm-simd-threaded.asyncify.mjs']),
      transformers(files['runtime/transformers.min.js']),workerSources.glm]);
  }
  const {runtime}=parts;
  const prefix=ppGPU?[ppGPU[0]]:[ortBootstrap(runtime.wasmLoader),embeddedRuntime(runtime.ortJS)];
  return localWorker([...prefix,'\n;',workerSources.preprocess,'\n;',workerSources.pp]);
}
async function translationWorker(js,preferGPU,signal){
  signal?.throwIfAborted();
  const pin=pack.entries.find(e=>e.group==='runtime'&&e.type==='js');
  if(!pin||await digest(js)!==pin.sha256)throw Error('pack');
  const original=decoder.decode(js);
  const sources=['const imageDocsCPU=(()=>{\n',original,'\nreturn loadBergamot;})();\n'];
  if(preferGPU){
    const modified=bridge(original);
    if(await digest(new TextEncoder().encode(modified))!==bridgedDigest)throw Error('engine');
    sources.push('const imageDocsGPU=(()=>{\n',modified,'\nreturn loadBergamot;})();\n');
  }
  signal?.throwIfAborted();
  const url=localWorker([...sources,workerSources.translation]);
  try {return new Worker(url);} finally {URL.revokeObjectURL(url);}
}
function printWorkerURL(loader,worker,wasm){
  const chunks=[];
  if(wasm.toBase64)chunks.push(wasm.toBase64());
  else for(let i=0;i<wasm.length;i+=24576)chunks.push(btoa(String.fromCharCode(...wasm.subarray(i,i+24576))));
  return localWorker([loader,'\n;(()=>{\nconst base64="',...chunks,'";\n',
    'const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(base64):Uint8Array.from(atob(base64),c=>c.charCodeAt(0));',
    'const core=self.TesseractCore;self.TesseractCore=opts=>core({...opts,wasmBinary:bytes});',
    'self.addEventListener("message",({data})=>{if(data.action==="initialize"&&Array.isArray(data.payload.langs))',
    'data.payload.langs=data.payload.langs.map(v=>typeof v==="string"?v:v.code).join("+")});})();\n',worker]);
}

// Public API. This file is linked with the audited engine sources by build.mjs.
export const packs=Object.freeze(Object.fromEntries(Object.entries(catalog).map(([id,value])=>[id,Object.freeze(value)])));
const allowedErrors=['pack','engine','mode','language','limit','empty'];
function fail(e,signal){
  if(signal?.aborted||e?.name==='AbortError')throw new DOMException('Cancelled','AbortError');
  if(['glmIncorrect','packIncorrect','PACK_INVALID'].includes(e?.message))throw Error('pack');
  if(e?.message==='glmLimit')throw Error('limit');
  throw Error(allowedErrors.includes(e?.message)?e.message:'engine');
}
function progress(signal,onProgress){
  let high=0;
  return (fraction,stage)=>{
    signal?.throwIfAborted();
    high=Math.max(high,Math.min(1,Number(fraction)||0));
    try {onProgress?.(high,stage);}catch{}
    signal?.throwIfAborted();
  };
}
function requirePack(mode,file){
  if(!(file instanceof Blob)||file.size!==packs[mode].bytes)throw Error('pack');
}
function resultLine(text,box,confidence,width,height){
  if(typeof text!=='string'||!text.trim()||!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite))return null;
  const [x0,y0,x1,y1]=box.map((v,i)=>Math.min(i%2?height:width,Math.max(0,Math.round(v))));
  if(x1<=x0||y1<=y0)return null;
  return {text:text.trim(),box:[x0,y0,x1,y1],confidence:Number.isFinite(confidence)?Math.max(0,Math.min(1,confidence)):null};
}
async function printAssets(zip,file,language,signal,report){
  report(.01,'verify');
  const buf=await file.arrayBuffer();
  if(await digest(buf)!==packs.print.sha256)throw Error('pack');
  report(.05,'unpack');
  const z=await zip.loadAsync(buf);
  const prefix='vendor/tesseract/';
  const base=prefix+'tesseract-core-lstm.wasm';
  const keys=[base,base+'.js',prefix+'worker.min.js',prefix+'lang/'+language+'.traineddata.gz'];
  const parts=new Map();
  for(const key of keys){
    signal?.throwIfAborted();
    const bytes=await z.file(key).async('uint8array');
    if(await digest(bytes)!==printPins[key])throw Error('pack');
    parts.set(key,bytes);
  }
  report(.12,'worker');
  const url=printWorkerURL(parts.get(base+'.js'),parts.get(prefix+'worker.min.js'),parts.get(base));
  return {url,assets:{prepare:async()=>{},bytes:key=>parts.get(key),module:async()=>({default:printWrapper.default})}};
}
export function createImageDocs({zip,accelerator='vision/ocr-accelerator.js'}={}){
  const asset=path=>new URL(path==='js/ocr-accelerator.js'?accelerator:path,document.baseURI).href;
  async function ocr(canvas,{mode='print',language='eng',layout='auto',pack,backend='auto',signal,onProgress,onBackend}={}){
    let session,printed;
    try {
      const report=progress(signal,onProgress);
      report(0,'verify');
      if(!['print','handwriting','glm'].includes(mode)||!['cpu','auto','gpu','webgpu'].includes(backend))throw Error('mode');
      if(!ns.Model4AgentOCR.languages.includes(language))throw Error('language');
      const {width,height}=canvas;
      if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>16000000)throw Error('limit');
      requirePack(mode,pack);
      const settings={backend,asset,zip,onBackend};
      let lines=[];
      if(mode==='print'){
        printed=await printAssets(zip,pack,language,signal,report);
        session=await ns.Model4AgentOCR.create({...settings,assets:printed.assets,ocrWorker:()=>printed.url})
          .print({language,layout,signal,boxes:true,resourceProgress:(n,phase)=>report(.12+n,phase),onPage:f=>report(.25+.74*f,'recognize')});
        report(.25,'recognize');
        const result=await session.recognize(canvas);
        for(const block of result.blocks||[])for(const p of block.paragraphs||[])for(const line of p.lines||[]){
          const b=line.bbox;
          lines.push(resultLine(line.text,[b.x0,b.y0,b.x1,b.y1],line.confidence/100,width,height));
        }
      }else{
        session=await ns.Model4AgentOCR.create(settings).handwriting({mode,pack,signal,pageCount:1,
          documentPixels:width*height,smartCorrection:false,resourceProgress:(f,phase)=>report(.02+f,phase)});
        report(.25,'recognize');
        const image=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,width,height);
        lines=(await session.recognize(image,{scale:1,onProgress:(_stage,detail)=>{
          if(detail?.total)report(.25+.74*detail.loaded/detail.total,'recognize');
        }})).map(l=>resultLine(l.text,l.box,l.confidence,width,height));
      }
      report(1,'done');
      return lines.filter(Boolean);
    }catch(e){fail(e,signal);}
    finally{session?.close();if(printed)URL.revokeObjectURL(printed.url);}
  }
  async function translate(strings,{source,target,pack,backend='auto',signal,onProgress,onBackend}={}){
    try {
      const report=progress(signal,onProgress);
      report(0,'verify');
      if(!Array.isArray(strings)||!strings.every(t=>typeof t==='string'))throw Error('empty');
      requirePack('translation',pack);
      const rows=await translateUnits(strings.map((source,i)=>({page:i+1,source})),
        {source,target,backend,signal,onProgress:report,onBackend,translationPack:pack});
      return rows.map(r=>r.translation);
    }catch(e){fail(e,signal);}
  }
  return Object.freeze({ocr,translate,packs});
}
