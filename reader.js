// Work in the rotated/cropped viewport's coordinates at scale 1.
export function paragraphs(items, viewport) {
  const lines=[]
  const unit=viewport?.scale * viewport?.userUnit || 1
  for(const item of items){
    if(!item.str?.trim()) continue
    const [,,a,b,u,v]=item.transform
    const [x,y]=viewport ? viewport.convertToViewportPoint(u,v) : [u,-v]
    const h=Math.max(1,Math.hypot(a,b)*unit)
    const end=x+item.width*unit
    const last=lines.at(-1)
    const gap=x-last?.end
    if(last && Math.abs(last.y-y)<.45*h && gap>=-h && gap<1.6*h){
      last.text+=(gap>h*.13&&!/[\u3400-\u9fff]$/u.test(last.text)?' ':'')+item.str
      last.end=Math.max(last.end,end)
      last.h=Math.max(last.h,h)
    }else lines.push({x,y,h,end,text:item.str})
  }
  const normal=lines.map(l=>l.h).sort((a,b)=>a-b)[Math.floor(lines.length/2)]
  const rows=[]
  let prev
  for(const l of lines){
    const {x,y,h,end}=l
    const text=l.text.trim().replace(/\s+/g,' ')
    const heading=h>normal*1.18 && text.length<180
    const tail=rows.at(-1)
    // Allow a first-line indent, but break at a new indent, list or column.
    if(prev && !heading && !tail.heading && tail.text.length+text.length<2500 &&
      y-prev.y>.58*h && y-prev.y<1.78*h && Math.abs(h-prev.h)<h*.18 &&
      x-prev.x<.75*h && prev.x-x<3*h && prev.end-prev.x>10*h &&
      !/^(?:[•▪●]|\(\d+\)\s)/.test(text) &&
      !(prev.end<end-3*h && /[.!?:。！？]$/.test(prev.text))){
      tail.text=/[a-z]-$/i.test(tail.text)&&/^[a-z]/.test(text) ? tail.text.slice(0,-1)+text :
        tail.text+(/[\u3400-\u9fff。，、：；！？]$/u.test(tail.text)?'':' ')+text
      tail.left=Math.min(tail.left,x)
      tail.right=Math.max(tail.right,end)
      tail.bottom=y+.33*h
    }else rows.push({text,heading,x,left:x,right:end,top:y-.96*h,bottom:y+.33*h,h})
    prev=l
  }
  const width=viewport?.width||Infinity, height=viewport?.height||Infinity
  for(const row of rows){
    row.left=Math.max(0,row.left)
    row.top=Math.max(0,row.top)
    row.right=Math.min(width,row.right)
    row.bottom=Math.min(height,row.bottom)
    // Keep static identifiers and running page numbers out of the translator.
    if(/^https?:\/\/\S+$/i.test(row.text)) row.link=true
    if(row.link||/^\d+\s+of\s+\d+$/i.test(row.text)) row.translation=row.text
  }
  // Clip adjacent boxes against one another. Overprinted glyphs can occupy
  // the same location in complex tables, so share that space once.
  const ordered=rows.slice().sort((a,b)=>a.top-b.top||a.left-b.left)
  for(let i=0;i<ordered.length;i++){
    const a=ordered[i]
    for(let j=i+1;j<ordered.length && ordered[j].top<a.bottom;j++){
      const b=ordered[j]
      if(b.left>=a.right||a.left>=b.right) continue
      if(b.top>a.top+a.h*.5) a.bottom=b.top
      else if(a.left<b.left) a.right=b.left
      else b.right=a.left
    }
  }
  return rows
}

export async function readPdf(file, report, signal, retain=false) {
  if (!file || !/\.pdf$/i.test(file.name)) throw Error("请选择 PDF 文件。")
  if (file.size>100*1024*1024) throw Error("文件超过 100 MB，请拆分后再试。")
  const data=new Uint8Array(await file.arrayBuffer())
  if(!new TextDecoder().decode(data.subarray(0,1024)).includes('%PDF-')) throw Error("文件不是有效的 PDF，请检查文件。")
  const pdf=await import('./vendor/pdf.min.js')
  pdf.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.min.js',import.meta.url).href
  function resources(folder) {
    const path=new URL('./vendor/'+folder+'/',import.meta.url)
    return path.protocol==='file:' ? decodeURIComponent(path.pathname) : path.href
  }
  signal?.throwIfAborted()
  const job=pdf.getDocument({
    data,isEvalSupported:false,useWasm:false,
    cMapUrl:resources('cmaps'),cMapPacked:true,
    standardFontDataUrl:resources('standard_fonts')
  })
  const cancel=()=>job.destroy().catch(()=>{})
  signal?.addEventListener("abort",cancel,{once:true})
  const pages=[]
  let keep=false
  try {
    const doc=await job.promise
    for(let i=1;i<=doc.numPages;i++){
      signal?.throwIfAborted()
      report(i,doc.numPages)
      const page=await doc.getPage(i)
      const content=await page.getTextContent()
      const viewport=page.getViewport({scale:1})
      const rows=paragraphs(content.items,viewport)
      rows.width=viewport.width
      rows.height=viewport.height
      pages.push(rows)
      page.cleanup()
    }
    if(retain && pages.some(p=>p.length)){
      pages.pdf=doc
      pages.release=cancel
      keep=true
    }
  } catch(e) {
    throw Error(e.name==='PasswordException' ? '这是加密 PDF。请先在本机解锁，再上传未加密副本。' : '无法解析 PDF，请检查文件是否损坏或尝试重新导出。')
  } finally { signal?.removeEventListener("abort",cancel); if(!keep&&!signal?.aborted) await job.destroy() }
  if (!pages.some(p=>p.length)) throw Error('没有检测到可复制的文字。扫描件或图片 PDF 请先进行 OCR 文字识别。')
  return pages
}

export function detect(pages) {
  const text=pages.flat().slice(0,70).map(r=>r.text).join('')
  return (text.match(/\p{Script=Han}/gu)||[]).length*2 > (text.match(/[a-z]/ig)||[]).length ? 'zh' : 'en'
}

const interaction=/\bhuman[\s‐‑–—-]+computer interaction\b/i
const hciTopic=/\b(?:interaction design|user interfaces?|user experience|user agency|human agency|sense of agency|human[–-]AI interaction|usability heuristics?)\b/i
const generative=/\bgenerative (?:AI|systems?|models?|tools?)\b/i
export function hciContext(text){
  return interaction.test(text) || /\bHCI\b/.test(text) ||
    (hciTopic.test(text) && generative.test(text))
}

function terminology(text,result,hci){
  if(interaction.test(text))result=result.replace(/人(?:类)?(?:与|和|[-–])计算机(?:的)?(?:相互作用|交互)/g,'人机交互')
  if(!hci && !hciContext(text) && !(generative.test(text) && /\b(?:agency|heuristics?)\b/i.test(text)))return result
  if(!/\b(?:genes?|genetics?|genomics?|DNA|hereditary|genotype)\b/i.test(text)){
    if(/\bgenerative AI\b/i.test(text))result=result.replace(/基因\s*AI\b/g,'生成式 AI')
    if(/\bgenerative systems?\b/i.test(text))result=result.replace(/(?:基因|遗传)(?:的)?系统/g,'生成式系统')
  }
  if(/\bheuristics?\b/i.test(text) && !/\b(?:thermodynamics?|thermal|physics|hypertension|hibernation|thrust)\b/i.test(text)){
    result=result.replace(/热力学|推力学|休眠学|休眠论|高血压/g,'启发式原则')
  }
  // An agency can also be an organization. Skip mixed passages and
  // references to actual agencies rather than relabeling their names.
  if(/\bagency\b/i.test(text) && !/\b(?:agencies|organi[sz]ations?|institutions?|government(?:al)?|federal|funding|research agency|design agency|advertising|regulatory|news|travel|employment|space agency|national|public agency|agency for|an agency|agents?|proxies|company|companies|creative agency|marketing|consulting|intelligence agency|agency staff|agency employees|agency clients|agency workers|agency director|agency personnel)\b/i.test(text)){
    if(/\bsense of agency\b/i.test(text))result=result.replace(/(?:代理|机构)(?:意识|感)/g,'能动感')
    const abstract=/\b(?:users?['’]?s?|humans?|designers?['’]?s?|creators?['’]?s?|artists?['’]?s?|personal|individual|shared|collective|perceived|their|our|my|own|more|less|of|support|preserve|retain|exercise|enhance|increase|reduce|maintain|provide|lose|gain|have|give|control and) agency\b/i.test(text)
    if(!abstract && !/^\s*agency\s*[.,:;!?]?\s*$/i.test(text) &&
       !/\b(?:autonomy|control|authorship|creativity|co-creation|generative|heuristics?|interaction|empowerment|collaboration|interfaces?)\b/i.test(text))return result
    const matches=result.match(/机构|代理(?!人|商|服务器)/g)||[]
    if(matches.length===(text.match(/\bagency\b/gi)||[]).length)
      result=result.replace(/机构|代理(?!人|商|服务器)/g,'能动性')
  }
  return result
}

function repeated(value){
  const compact=value.replace(/\s+/gu,'')
  return /(\p{L})\1{9,}/u.test(compact) || /(\p{L}.{1,11}?)\1{7,}/u.test(compact)
}
const fallback=text=>'〔本机译文异常，已保留原文〕'+text

async function requestTranslation(text,translator,signal){
  signal?.throwIfAborted()
  const translation=await translator.translate(text,{signal})
  return translation.replaceAll('▁',' ').replace(/\s+/g,' ').trim()
}

// Retry pathological repetitions once using shorter clauses.
function retryParts(text){
  const parts=[]
  for(let part of text.split(/(?<=[。！？；，、])|(?<=[.!?;,:])\s+|\n+/u)){
    part=part.trim()
    while(part.length>120){
      const space=part.lastIndexOf(' ',120)
      const cut=space>=60?space:120
      parts.push(part.slice(0,cut))
      part=part.slice(cut).trim()
    }
    if(part)parts.push(part)
  }
  if(parts.length===1 && text.length>24){
    const mid=Math.floor(text.length/2)
    const space=text.indexOf(' ',mid)
    const cut=space>0 && space<text.length-1?space:mid
    return [text.slice(0,cut),text.slice(cut).trim()]
  }
  return parts
}

export async function translate(text,src,signal,translator,hci=false) {
  if(!/\p{L}/u.test(text)) return text
  let result=await requestTranslation(text,translator,signal)
  if(!result) throw Error("译文为空")
  if(repeated(result)){
    const clean=[]
    for(const part of retryParts(text)){
      const retry=/\p{L}/u.test(part)?await requestTranslation(part,translator,signal):part
      if(!retry || repeated(retry))return fallback(text)
      clean.push(retry)
    }
    result=clean.join(src==='en'?'':' ')
    if(!result || repeated(result))return fallback(text)
  }
  if(src==='en')result=terminology(text,result,hci)
  if(repeated(result))return fallback(text)
  return src==='en' ? result.replace(/(?<=\p{Script=Han})\.(?=\s|$)/gu,'。')
    .replace(/(?<=\p{Script=Han}),\s*/gu,'，').replace(/(?<=[。！？])\s+/g,'') : result
}

export function output(doc,html) {
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const target=r=>r.translation && r.translation!==r.text && repeated(r.translation)
    ? fallback(r.text) : r.translation||'〔尚未翻译〕'
  const empty='本页无可提取的文字'
  if(!html) return '\ufeff'+doc.name+' · 译页 Yipage\n\n'+doc.pages.map((p,i)=>'第 '+(i+1)+' 页\n\n'+
    (p.map(r=>r.text+'\n'+target(r)).join('\n\n')||empty)).join('\n\n')
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+
    escape(doc.name)+' · 译页 Yipage</title><style>body{max-width:1050px;margin:4% auto;padding:0 4%;font:17px/1.8 Georgia,serif;color:#253a36;overflow-wrap:anywhere}h2{font:16px sans-serif;color:#14675c}section{break-before:page}section:first-of-type{break-before:auto}article{display:grid;grid-template-columns:1fr 1fr;gap:5%;padding:1em 0;break-inside:avoid;border-top:1px solid #ddd}@media(max-width:620px){article{display:block}article div+div{color:#14675c}}</style><h1>'+
    escape(doc.name)+'</h1><small>译页 Yipage</small>'+doc.pages.map((p,i)=>'<section><h2>第 '+(i+1)+' 页</h2>'+
      (p.map(r=>'<article><div>'+escape(r.text)+'</div><div>'+escape(target(r))+'</div></article>').join('')||empty)+'</section>').join('')+'</html>'
}
