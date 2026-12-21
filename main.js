import {sheets} from './sheets.js'
import {readPdf,detect,translate,output,hciContext} from './reader.js'
const $=id=>document.getElementById(id)
const icons={
  add:'M12 3v18M3 12h18',search:'M17 17l5 5M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  plus:'M17 17l5 5M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0M7 11h8m-4-4v8',
  minus:'M17 17l5 5M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0M7 11h8',
  history:'M10 21H4V3h10l5 5v2M13 3v6h6M22 17a5 5 0 1 1-10 0 5 5 0 1 1 10 0M17 14v3l2 1',
  list:'M3 5h18M3 12h18M3 19h18',raise:'m7 14 5-5 5 5',lower:'m7 10 5 5 5-5',
  first:'M7 16l5-5 5 5M7 7h10',last:'M7 8l5 5 5-5M7 17h10',
  picture:'M4 3h16v18H4zM7 6h10v10H7zM7 13l3-3 7 5M14 9h.2',
  outline:'M4 4h5v5H4zM4 14h5v5H4zM14 5h6m-6 4h5m-5 6h6m-6 4h5',
  full:'M4 10V4h6M14 4h6v6m0 4v6h-6m-4 0H4v-6M4 20l6-6m4-4 6-6',

  panel:'M3 4h18v16H3zM9 4v16',home:'M3 10l9-7 9 7v11h-6v-7H9v7H3z',
  translate:'M2 5h13M8 2v3m4 0q-2 9-9 12m2-9q1 4 6 7m0 6 5-12 5 12m-8-4h6',
  book:'M12 6Q7 3 2 4v15q5-1 10 2 5-3 10-2V4q-5-1-10 2v15',
  arrow:'M3 12h17m-6-6 6 6-6 6',refresh:'M3 4v6h6m12 10v-6h-6M3 10a9 9 0 0 1 17-2M21 14a9 9 0 0 1-17 2',
  laptop:'M4 16V4h16v12M2 16h20l-1 4H3z',
  up:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  down:'M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5',
  check:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 7-7',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3',
  doc:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12 12 14m0 3v.1',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  cols:'M3 4h18v16H3zM12 4v16',
  prev:'m15 6-6 6 6 6',next:'m9 6 6 6-6 6',close:'M6 6l12 12M6 18 18 6',
  swap:'M3 8h17l-4-4M21 16H4l4 4'
}
document.querySelectorAll('[data-icon]').forEach(el=>{
  el.innerHTML='<svg aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" viewBox="0 0 24 24"><path d="'+icons[el.dataset.icon]+'"/></svg>'
})
const text=(id,str)=>{$(id).textContent=str}
const make=(tag,str,cls='')=>{
  const n=document.createElement(tag)
  n.textContent=str
  n.className=cls
  return n
}
let doc,page=0,active,timer,pending,reading,view="home"
const other=lang=>lang==='zh'?'en':'zh'
const lang=l=>l==='en'?'英语':'简体中文'
const current=()=>doc.pages[page]
function message(str){
  clearTimeout(timer)
  text('toast',str)
  $('toast').hidden=false
  timer=setTimeout(()=>$('toast').hidden=true,2800)
}
function dialog(title,body,actions){
  text('title',title)
  text('details',body)
  $('choices').replaceChildren(...actions.map(([label,handler],i)=>{
    const b=make('button',label,i?'border':'primary')
    b.onclick=()=>{$('dialog').close();handler()}
    return b
  }))
  $('dialog').showModal()
}
$('close').onclick=()=>$('dialog').close()
function notify(label='',action='',handler,error=false){
  $('notice').hidden=!label
  $('notice').classList.toggle('error',error)
  $('notice').firstElementChild.textContent=label
  $('noticeAction').hidden=!action
  text('noticeAction',action)
  $('noticeAction').onclick=handler||null
}
let viewer,zoom=100,mode='both'
const levels=[40,50,60,75,90,100,110,125,150,175,200,250,300,400]
$('size').replaceChildren(...levels.map(n=>new Option(n===100?'自动缩放':n+'%',n)))
function scale(value){
  zoom=value
  $('size').value=value
  $('minus').disabled=value===levels[0]
  $('plus').disabled=value===levels.at(-1)
  viewer?.change(mode,zoom/100)
}
$('size').onchange=e=>scale(+e.target.value)
$('minus').onclick=()=>scale(levels[levels.indexOf(zoom)-1])
$('plus').onclick=()=>scale(levels[levels.indexOf(zoom)+1])
function closeMenus(){
  for(const b of document.querySelectorAll('[data-popup]')){
    $(b.dataset.popup).hidden=true
    b.setAttribute('aria-expanded',false)
  }
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-popup]')
  const opening=btn && $(btn.dataset.popup).hidden
  closeMenus()
  if(opening){
    $(btn.dataset.popup).hidden=false
    btn.setAttribute('aria-expanded',true)
  }
})
function setMode(value){
  mode=value
  for(const b of document.querySelectorAll('button[data-mode]')){
    b.setAttribute('aria-pressed',b.dataset.mode===mode)
    if(b.dataset.mode===mode)text('modeLabel',b.textContent)
  }
  viewer?.change(mode,zoom/100)
}
document.querySelectorAll('button[data-mode]').forEach(b=>b.onclick=()=>setMode(b.dataset.mode))
function copyState(){
  $('copySource').disabled=!current().length
  $('copyTarget').disabled=!!doc.original||!current().length||current().some(r=>!r.translation)
}
function pageChanged(i){
  doc.page=page=i
  if(document.activeElement!==$('page'))$('page').value=page+1
  $('prev').disabled=$('first').disabled=page===0
  $('next').disabled=$('last').disabled=page===doc.pages.length-1
  copyState()
}
function render(){
  viewer?.close()
  viewer=null
  const name=doc.filename||doc.name+'.pdf'
  text('name',name)
  $('name').title=name
  text('from',lang(doc.src))
  text('to',lang(other(doc.src)))
  text('menuDirection',lang(doc.src)+' → '+lang(other(doc.src))+' · 切换方向')
  text('total',doc.pages.length)
  $('page').max=doc.pages.length
  pageChanged(doc.page||0)
  setMode(mode)
  viewer=sheets(doc,pageChanged,message)
  if(mode!=='both'||zoom!==100)viewer.change(mode,zoom/100)
}
function jump(n){
  const i=Math.max(0,Math.min(doc.pages.length-1,Math.trunc(n||1)-1))
  viewer.jump(i)
  pageChanged(i)
}
const pageInput=$('page')
let editingPage=false
pageInput.onfocus=()=>pageInput.select()
pageInput.oninput=()=>{editingPage=true}
pageInput.onblur=()=>{
  if(editingPage)jump(pageInput.valueAsNumber)
  editingPage=false
  pageInput.value=page+1
}
pageInput.onkeydown=e=>{
  if(e.key==='Enter'||e.key==='Escape'){
    e.preventDefault()
    editingPage=e.key==='Enter'
    pageInput.blur()
  }
}
$('first').onclick=()=>jump(1)
$('prev').onclick=()=>jump(page)
$('next').onclick=()=>jump(page+2)
$('last').onclick=()=>jump(doc.pages.length)
$('menuDirection').onclick=()=>$('direction').click()
$('fullscreen').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }catch{message('当前浏览器不支持全屏。')}
}
function hidePanel(){
  viewer?.clearThumbs()
  $('readerPanel').hidden=true
  $('panelBody').replaceChildren()
}
async function panel(key){
  const hide=!$('readerPanel').hidden && $('readerPanel').dataset.open===key
  hidePanel()
  if(hide)return
  $('searchBox').hidden=true
  $('readerPanel').dataset.open=key
  $('readerPanel').hidden=false
  text('panelName',$(key).title)
  const body=$('panelBody')
  function entry(label,i,handler=()=>jump(i+1)){
    const b=make('button',label)
    b.onclick=()=>{hidePanel();handler()}
    if(i===page)b.setAttribute('aria-current','true')
    body.append(b)
    return b
  }
  if(key==='history'){
    for(const d of recent)entry(d.name+' · 第 '+(d.page+1)+' 页',d===doc?page:-1,()=>{if(d!==doc)setDoc(d)})
  }else if(key==='thumbs'){
    doc.pages.forEach((p,i)=>{
      const b=entry('第 '+(i+1)+' 页',i)
      b.className='mini'
      const holder=make('span','')
      holder.style.aspectRatio=p.width+'/'+p.height
      b.prepend(holder)
      viewer.thumbnail(holder,i)
    })
  }else{
    const pdf=doc.pages.pdf
    const outline=await pdf.getOutline().catch(()=>null)
    if(doc.pages.pdf!==pdf || $('readerPanel').dataset.open!==key || $('readerPanel').hidden)return
    if(outline?.length){
      function add(items,depth){
        for(const item of items){
          const b=entry(item.title,-1,async()=>{
            try{
              const dest=typeof item.dest==='string'?await pdf.getDestination(item.dest):item.dest
              const index=typeof dest[0]==='number'?dest[0]:await pdf.getPageIndex(dest[0])
              if(viewer && doc.pages.pdf===pdf)jump(index+1)
            }catch{message('无法定位该书签。')}
          })
          b.style.paddingLeft=8+Math.min(depth,5)*12+'px'
          add(item.items||[],depth+1)
        }
      }
      add(outline,0)
    }else doc.pages.forEach((p,i)=>entry((i+1)+'  '+(p.find(r=>r.heading)?.text||p[0]?.text||'无文字').slice(0,50),i))
  }
  body.querySelector('[aria-current]')?.scrollIntoView({block:'center'})
}
for(const key of ['thumbs','outline','history'])$(key).onclick=()=>panel(key)
$('panelClose').onclick=hidePanel
let selected=-1
function search(delta){
  const q=$('query').value.trim().toLowerCase()
  const results=[]
  if(q)doc.pages.forEach((p,i)=>p.forEach(r=>{
    if([r.text,r.translation].some(t=>t?.toLowerCase().includes(q)))results.push({i,r})
  }))
  if(!results.length){text('matches',q?'无结果':'');viewer.jump(page);return}
  selected=delta?(selected+delta+results.length)%results.length:0
  const {i,r}=results[selected]
  text('matches',(selected+1)+'/'+results.length)
  viewer.jump(i,r)
}
$('find').onclick=()=>{hidePanel();$('searchBox').hidden=false;$('query').select();$('query').focus()}
$('query').oninput=()=>{if($('query').value.trim())search(0);else text('matches','')}
$('query').onkeydown=e=>{if(e.key==='Enter')search(e.shiftKey?-1:1)}
$('findPrev').onclick=()=>search(-1)
$('findNext').onclick=()=>search(1)
$('findClose').onclick=()=>{$('searchBox').hidden=true;$('paper').querySelectorAll('.found').forEach(n=>n.classList.remove('found'))}
document.addEventListener('keydown',e=>{
  if(view!=='reader'||$('dialog').open)return
  if((e.metaKey||e.ctrlKey)&&e.key==='f'){e.preventDefault();$('find').click();return}
  if(e.key==='Escape'){closeMenus();hidePanel();$('findClose').click();return}
  if(e.target.matches('input,select')||e.metaKey||e.ctrlKey)return
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault()
    jump(e.key==='ArrowLeft'?page:page+2)
  }
})
function stop(){
  active?.abort()
  active=null
}
const recent=[]
const narrow=matchMedia('(max-width:800px)')
function drawer(open){
  $('workspace').classList.toggle('expanded',open)
  $('scrim').hidden=!open||!narrow.matches
  document.querySelector('.stage').inert=open&&narrow.matches
  $('menu').setAttribute('aria-expanded',open)
}
narrow.onchange=()=>drawer(!narrow.matches)
narrow.onchange()
$('menu').onclick=()=>{drawer(true);$('fold').focus()}
$('fold').onclick=$('scrim').onclick=()=>{drawer(false);$('menu').focus()}
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!$('dialog').open&&!$('scrim').hidden) $('fold').click()
})
function show(next){
  if(view==='reader'){
    hidePanel()
    closeMenus()
    $('searchBox').hidden=true
    $('query').value=''
    text('matches','')
    viewer?.close()
    viewer=null
    if(next!=='reader'&&document.fullscreenElement)document.exitFullscreen().catch(()=>{})
  }
  if(pending?.pages && pending.pages!==doc?.pages)pending.pages.release()

  stop()
  reading?.abort()
  reading=null
  pending=null
  if(narrow.matches) drawer(false)
  view=next
  $('workspace').hidden=next==='reader'
  for(const name of ['home','confirm','reader']) $(name).hidden=name!==next
  $('crumb').hidden=next!=='confirm'
  $('compact').hidden=next!=='home'
  $('homeNav').classList.toggle('selected',next==='home')
  $('toolPdf').classList.toggle('selected',next==='confirm')
  document.title=next==='home'?'译页 Yipage · PDF 中英对照阅读':(next==='confirm'?'确认翻译':doc.name)+' · 译页 Yipage'
  window.scrollTo(0,0)
}
function setDoc(next){
  doc=next
  show('reader')
  page=doc.page||0
  scale(100)
  setMode(doc.original?'src':'both')
  notify()
  render()
  const i=recent.indexOf(doc)
  if(i>=0) recent.splice(i,1)
  recent.unshift(doc)
  if(recent.length>6)recent.pop().pages.release()
  $('recent').replaceChildren(...recent.map(d=>{
    const b=make('button',d.name)
    b.title=d.name
    b.onclick=()=>setDoc(d)
    return b
  }))
  text('footerPolicy','PDF 与译文仅在当前标签页中处理')
  text('kind',doc.sample?'双语示例':doc.original?'只读原文':'浏览器翻译')
  for(const b of document.querySelectorAll('button[data-mode]'))b.disabled=!!doc.original && b.dataset.mode!=='src'
  $('direction').disabled=$('menuDirection').disabled=$('export').disabled=!!doc.original
  const remaining=doc.pages.some(p=>p.some(r=>!r.translation))
  text('status',doc.sample?'对照示例':doc.original?'只读原文':remaining?'已暂停':'翻译完成')
  if(remaining && !doc.original)notify('翻译进度已保留。','继续翻译',run)
}
function pair(src){
  return {sourceLanguage:src,targetLanguage:other(src)}
}
async function run(){
  stop()
  const controller=active=new AbortController()
  const all=doc.pages.flat()
  const hci=doc.src==='en' &&
    hciContext(all.slice(0,100).map(r=>r.text).join(' '))
  let done=all.filter(r=>r.translation).length
  const progress=()=>{
    text('status','翻译中 '+done+'/'+all.length)
    notify('正在本机翻译 · 已完成 '+done+' / '+all.length+' 段','暂停',()=>{
      stop()
      text('status','已暂停')
      notify('进度已保留，当前页面关闭后将清空。','继续翻译',run)
    })
  }
  let translator
  const preparing=label=>notify(label,'取消',()=>{
    stop()
    text('status','已暂停')
    notify('已取消准备，原文仍可阅读。','继续翻译',run)
  })
  preparing('正在准备浏览器翻译…')
  try{
    // Create directly in the click handler to retain transient activation.
    translator=await Translator.create({...pair(doc.src),signal:controller.signal,
      monitor(m){
        m.addEventListener('downloadprogress',e=>{
          if(active===controller)preparing('正在下载语言包 · '+Math.round(e.loaded*100)+'%')
        })
      }
    })
    if(controller!==active)return
    progress()
    const queue=new Map()
    doc.pages.forEach((p,i)=>{
      const missing=p.filter(r=>!r.translation).reverse()
      if(missing.length)queue.set(i,missing)
    })
    while(queue.size){
      let i=page
      if(!queue.has(i)){
        i=queue.keys().next().value
        for(const index of queue.keys()){
          if(Math.abs(index-page)<Math.abs(i-page)||index===page+1)i=index
        }
      }
      const r=queue.get(i).pop()
      if(!queue.get(i).length)queue.delete(i)
      const timeout=setTimeout(()=>controller.abort(),90000)
      let result
      try{result=await translate(r.text,doc.src,controller.signal,translator,hci)}
      finally{clearTimeout(timeout)}
      if(controller!==active) return
      r.translation=result
      done++
      viewer.refresh(i,r)
      if(i===page)copyState()
      progress()
    }
    active=null
    text('status','翻译完成')
    const blank=doc.pages.filter(p=>!p.length).length
    notify(blank?'已跳过 '+blank+' 页无文字内容，扫描页可先进行 OCR 识别。':'')
  }catch{
    if(controller!==active) return
    active=null
    text('status','翻译中断')
    notify('浏览器翻译中断，已完成 '+done+' / '+all.length+' 段。请检查语言包和可用空间。','重试',run,true)
  }finally{
    translator?.destroy()
  }
}
let backTo=null
function choose(original){
  if(!pending || (!original && $('local').disabled))return
  pending.original=original
  $('local').setAttribute('aria-pressed',!original)
  $('original').setAttribute('aria-pressed',original)
  $('start').firstChild.nodeValue=original?'打开原文':'开始翻译'
  text('policy',original?(pending.reason||'文件仅在本机打开。'):
    '翻译在设备上运行，文件和正文不会上传。首次使用可能需联网下载语言包。')
}
async function checkPair(){
  const current=pending, token=current.check=Symbol()
  $('local').disabled=true
  $('start').disabled=true
  text('availability','正在检查支持情况')
  current.reason='正在检查浏览器翻译能力。'
  choose(true)
  let state='unavailable'
  try{
    if(globalThis.isSecureContext && typeof globalThis.Translator?.create==='function')
      state=await Translator.availability(pair(current.src))
  }catch{}
  if(current!==pending || current.check!==token)return
  const labels={available:'本机已就绪',downloadable:'首次使用需下载语言包',downloading:'正在下载语言包'}
  const ready=Object.hasOwn(labels,state)
  $('local').disabled=!ready
  text('availability',ready?labels[state]:'当前方向不可用')
  current.reason=ready?'':'当前浏览器不支持此方向的本地翻译。可用新版桌面 Chrome 打开 HTTPS 页面，或直接阅读原文。'
  choose(!ready || !!current.preferOriginal)
  $('start').disabled=false
}
function direction(src){
  pending.src=src
  checkPair()
  text('source',lang(src))
  text('target',lang(other(src)))
  $('flip').setAttribute('aria-label',lang(src)+'译为'+lang(other(src))+'，点击切换方向')
}
$('flip').onclick=()=>direction(other(pending.src))
$('original').onclick=()=>{pending.preferOriginal=true;choose(true)}
$('local').onclick=()=>{pending.preferOriginal=false;choose(false)}
const home=()=>{backTo=null;show('home')}
document.querySelectorAll('[data-home]').forEach(b=>b.onclick=home)
$('cancel').onclick=()=>backTo?setDoc(backTo):home()
$('retry').onclick=()=>upload(pending.file)
$('start').onclick=()=>{
  if(!pending?.pages)return
  const {pages,src,original,file}=pending
  const name=file.name.replace(/\.pdf$/i,'')||'未命名文档'
  setDoc({name,filename:file.name,pages,src,original})
  if(!original)run()
}
async function upload(file){
  if(!file||$('dialog').open)return
  if(view!=='confirm')backTo=view==='reader'?doc:null
  show('confirm')
  const task=reading=new AbortController()
  pending={file}
  const size=file.size>=1048576?(file.size/1048576).toFixed(1)+' MB':Math.ceil(file.size/1024)+' KB'
  const meta=s=>text('meta',size+' · '+s)
  text('fileName',file.name)
  $('fileName').title=file.name
  meta('正在读取…')
  $('issue').hidden=$('options').hidden=$('start').disabled=true
  try{
    const pages=await readPdf(file,(n,total)=>{if(task===reading)meta('正在读取 '+n+' / '+total+' 页')},task.signal,true)
    if(task!==reading){pages.release();return}
    pending.pages=pages
    direction(detect(pages))
    text('guess','识别为'+lang(pending.src))
    meta(pages.length+' 页 · '+pages.flat().length+' 段')
    $('options').hidden=false
  }catch(e){
    if(task!==reading)return
    meta('读取失败')
    $('issue').hidden=false
    text('reason',e.message||'请检查 PDF 是否完整。')
  }
}
$('file').onchange=()=>{upload($('file').files[0]);$('file').value=''}
document.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>$('file').click())
document.addEventListener('dragover',e=>{
  e.preventDefault()
  if(e.dataTransfer.types.includes('Files')&&!$('dialog').open)$('drop').hidden=false
})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').hidden=true})
document.addEventListener('drop',e=>{e.preventDefault();$('drop').hidden=true;upload(e.dataTransfer.files[0])})
$('direction').onclick=()=>{
  if(doc.sample){
    openSample(other(doc.src),doc)
  }else dialog('更换翻译方向','将按新的原文语言重新翻译整份 PDF，现有译文将被替换。',
    [[lang(other(doc.src))+' → '+lang(doc.src),()=>{
      doc.src=other(doc.src)
      doc.pages.flat().forEach(r=>delete r.translation)
      render()
      run()
    }]])
}
function download(url,name){
  const a=document.createElement('a')
  a.href=url
  a.download=name
  document.body.append(a)
  a.click()
  a.remove()
}
function save(html){
  const blob=new Blob([output(doc,html)],{type:html?'text/html;charset=utf-8':'text/plain;charset=utf-8'})
  const url=URL.createObjectURL(blob)
  download(url,doc.name+'-译页-Yipage-中英对照.'+(html?'html':'txt'))
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
$('export').onclick=()=>dialog('导出双语文档',
  (doc.pages.flat().some(r=>!r.translation)?'尚未完成的段落会标记为「尚未翻译」。\n':'')+
  '双栏网页可离线阅读，打开后也可通过浏览器打印另存为 PDF。纯文本按段落交替排列。',[
  ['下载双栏网页 · HTML',()=>save(true)],['下载对照文本 · TXT',()=>save(false)]])
async function copy(key){
  const body=current().map(r=>r[key]).join('\n\n')
  try{await navigator.clipboard.writeText(body);message('已复制本页'+(key==='text'?'原文':'译文'))}
  catch{dialog("请手动复制",body,[["关闭",()=>{}]])}
}
$('copySource').onclick=()=>copy('text')
$('copyTarget').onclick=()=>copy('translation')
$('sample').onclick=()=>download('./sample.pdf','First Light in the Valley.pdf')
$('help').onclick=()=>dialog('使用译页 Yipage','点击「打开 PDF」或直接拖入文件，确认翻译方向后即可阅读。用左右方向键翻页，在菜单中复制本页原文或译文。\n\n支持 100 MB 以内的文字版 PDF。扫描件请先识别文字，加密文件请先解锁。复杂分栏、表格和专业术语建议对照原文核实。\n\nPDF 和正文留在本机。翻译需要支持内置翻译的浏览器及对应语言包，首次使用可能需要下载。若不可用，可只读原文或阅读预先配好的双语示例。最近阅读仅保留本标签页内的 6 份文档，刷新或关闭前请导出。',[['下载英文示例 PDF',()=>$('sample').click()],['下载中文示例 PDF',()=>download('./sample-zh.pdf','山谷初晓.pdf')]])
$('guide').onclick=()=>$('help').click()
async function openSample(src,existing){
  const task=reading=new AbortController()
  try{
    const [pairs,blob]=await Promise.all(['./sample.json',src==='en'?'./sample.pdf':'./sample-zh.pdf'].map(async(url,i)=>{
      const response=await fetch(url,{signal:task.signal})
      return i?response.blob():response.json()
    }))
    const pages=await readPdf(new File([blob],'sample.pdf'),()=>{},task.signal,true)
    if(task!==reading){pages.release();return}
    const index=src==='en'?0:1
    pages.forEach((p,i)=>p.forEach((r,j)=>r.translation=pairs[i][j][1-index]))
    existing?.pages.release()
    setDoc(Object.assign(existing||{},{name:pairs[0][0][index],src,sample:true,pages}))
  }catch{if(task===reading)message('示例读取失败，请重试。')}
}
document.querySelectorAll('[data-sample]').forEach(b=>b.onclick=()=>{
  const existing=recent.find(d=>d.sample)
  if(existing)return setDoc(existing)
  show('home')
  openSample('en')
})
home()
