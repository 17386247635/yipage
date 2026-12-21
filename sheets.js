import {OPS} from './vendor/pdf.min.js'

const byId=id=>document.getElementById(id)
const px=n=>n+'px'
const glyphs=new Set([OPS.showText,OPS.showSpacedText,OPS.nextLineShowText,OPS.nextLineSetSpacingShowText])
function element(cls,parent,tag='div'){
  const node=document.createElement(tag)
  node.className=cls
  parent.append(node)
  return node
}

// Layout in enlarged PDF units, so rounding and minimum font sizes on
// small screens don't change the line breaks when zooming.
const units=3
function box(node,r){
  Object.assign(node.style,{
    left:px(r.left*units),top:px(r.top*units),
    width:px(Math.max(0,r.right-r.left)*units),height:px(Math.max(0,r.bottom-r.top)*units)
  })
}
function typeset(node,r){
  const body=node.firstElementChild
  body.replaceChildren()
  body.style.transform=''
  node.classList.toggle('waiting',!r.translation)
  if(!r.translation) return
  const parts=r.translation.split(/(\[[\d\s,，–-]+\])/g)
  parts.forEach((s,i)=>{
    if(i%2) element('citation',body,'span').textContent=s
    else body.append(s)
  })
  const indent=Math.max(0,r.x-r.left)
  body.style.textIndent=px(indent*units)
  const size=r.h*units*(r.heading||r.link?1:1.06)
  body.style.fontSize=px(size)
  node.title=r.translation
  // Every block keeps the original bounds, including short lines in tables.
  const fits=()=>body.offsetHeight<=node.clientHeight && body.scrollWidth<=node.clientWidth
  if(!fits()){
    let lo=0,hi=size
    for(let j=0;j<8;j++){
      const mid=(lo+hi)/2
      body.style.fontSize=px(mid)
      if(fits()) lo=mid
      else hi=mid
    }
    body.style.fontSize=px(lo)
    if(!fits()){
      const scale=Math.min(node.clientHeight/body.offsetHeight,node.clientWidth/body.scrollWidth)
      body.style.transform='scale('+scale+')'
    }
  }
}

export function sheets(doc,onPage,onError){
  const paper=byId('paper'), rows=byId('rows')
  // Keep the gutter in the native scroller so wheels and trackpads work
  // over the thumb as well as over either sheet. The anchor takes no space.
  const anchor=element('gutterAnchor',paper)
  paper.prepend(anchor)
  const track=element('gutterTrack',anchor), thumb=element('gutterThumb',track)
  anchor.hidden=true
  anchor.setAttribute('aria-hidden','true')
  let drag,travel=0,range=0
  function syncThumb(){
    if(anchor.hidden)return
    const h=paper.clientHeight
    range=paper.scrollHeight-h
    track.hidden=range<=0
    if(track.hidden)return
    const length=Math.min(h,Math.max(32,h*h/paper.scrollHeight))
    travel=h-length
    track.style.height=px(h)
    thumb.style.height=px(length)
    thumb.style.transform='translateY('+px(travel*Math.max(0,Math.min(1,paper.scrollTop/range)))+')'
  }
  function move(e){
    if(drag?.id!==e.pointerId || !travel)return
    paper.scrollTop=(e.clientY-drag.origin)*range/travel
    syncThumb()
  }
  track.onpointerdown=e=>{
    if(e.button!==0 || !travel)return
    e.preventDefault()
    paper.focus({preventScroll:true})
    const rect=thumb.getBoundingClientRect()
    const grab=e.clientY>=rect.top && e.clientY<=rect.bottom?e.clientY-rect.top:rect.height/2
    drag={id:e.pointerId,origin:track.getBoundingClientRect().top+grab}
    track.setPointerCapture(e.pointerId)
    move(e)
  }
  track.onpointermove=move
  track.onlostpointercapture=()=>{drag=null}
  const mounted=new Map(), drawings=new Map()
  let mode='both', zoom=1, current=doc.page||0, fraction=0, frame, hit
  const spreads=doc.pages.map((p,i)=>{
    const spread=element('spread',rows,'section')
    spread.dataset.page=i+1
    spread.setAttribute('aria-label','第 '+(i+1)+' 页')
    for(const side of ['src','dest']){
      const sheet=element('sheet '+side,spread)
      sheet.style.aspectRatio=p.width+'/'+p.height
      sheet.setAttribute('aria-label',side==='src'?'原文':'译文')
    }
    return spread
  })
  function clear(canvas){
    drawings.get(canvas)?.cancel()
    drawings.delete(canvas)
    canvas.width=canvas.height=0
    canvas.remove()
  }
  async function draw(target,i,background=false,thumbnail=false){
    const canvas=element('pdfCanvas',target,'canvas')
    drawings.set(canvas,null)
    try{
      const page=await doc.pages.pdf.getPage(i+1)
      if(!drawings.has(canvas))return
      const p=doc.pages[i]
      const size=thumbnail?180:target.getBoundingClientRect().width*Math.min(2.5,Math.max(1.5,devicePixelRatio))
      const scale=Math.min(size/p.width,Math.sqrt(4800000/(p.width*p.height)),8192/Math.max(p.width,p.height))
      const viewport=page.getViewport({scale})
      const options={canvas,viewport}
      canvas.width=Math.ceil(viewport.width)
      canvas.height=Math.ceil(viewport.height)
      if(background && p.length){
        const {fnArray}=await page.getOperatorList()
        if(!drawings.has(canvas))return
        options.operationsFilter=n=>!glyphs.has(fnArray[n])
      }
      const task=page.render(options)
      drawings.set(canvas,task)
      await task.promise
      canvas.dataset.ready='true'
    }catch(e){
      if(drawings.has(canvas)&&e.name!=='RenderingCancelledException'){
        clear(canvas)
        onError('第 '+(i+1)+' 页绘制失败，请重新打开文档。')
      }
    }
  }
  function release(i){
    const spread=spreads[i]
    spread.querySelectorAll('canvas').forEach(clear)
    for(const sheet of spread.children)sheet.replaceChildren()
    mounted.delete(i)
    doc.pages.pdf.getPage(i+1).then(p=>p.cleanup()).catch(()=>{})
  }
  function mount(i){
    const p=doc.pages[i],spread=spreads[i]
    const [src,dest]=spread.children
    const blocks=new Map()
    mounted.set(i,blocks)
    for(const sheet of [src,dest]){
      const original=sheet===src
      if(mode!=='both' && !sheet.classList.contains(mode))continue
      draw(sheet,i,!original)
      const layer=element('pdfText',sheet)
      layer.lang=original?doc.src:doc.src==='zh'?'en':'zh'
      layer.style.width=px(p.width*units)
      layer.style.height=px(p.height*units)
      layer.style.transform='scale('+sheet.getBoundingClientRect().width/(p.width*units)+')'
      for(const r of p){
        const block=element('pdfBlock',layer)
        box(block,r)
        block.classList.toggle('found',r===hit)
        if(original){
          block.setAttribute('aria-label',r.text)
          continue
        }
        if(r.heading)block.classList.add('pdfTitle')
        if(r.link)block.classList.add('citation')
        element('translation',block)
        blocks.set(r,block)
        typeset(block,r)
      }
    }
  }
  function update(){
    syncThumb()
    const top=paper.scrollTop
    let lo=0,hi=spreads.length
    while(lo+1<hi){
      const mid=(lo+hi)>>1
      if(spreads[mid].offsetTop<=top+2)lo=mid
      else hi=mid
    }
    const first=spreads[lo]
    fraction=(top-first.offsetTop)/first.offsetHeight
    if(current!==lo){current=lo;onPage(lo)}
    let last=lo
    while(last+1<spreads.length && spreads[last+1].offsetTop<top+paper.clientHeight+160) last++
    const start=lo>0 && top-first.offsetTop<160?lo-1:lo
    for(const i of mounted.keys())if(i<start||i>last)release(i)
    for(let i=lo;i<=last;i++)if(!mounted.has(i))mount(i)
    if(!mounted.has(start))mount(start)
  }
  function layout(){
    if(!paper.clientWidth)return
    for(const i of mounted.keys())release(i)
    if(pinnedTop!==null)releaseJump()
    paper.dataset.mode=mode
    const gutter=mode==='both' && zoom===1 && matchMedia('(min-width:801px) and (pointer:fine)').matches
    paper.classList.toggle('centerScroll',gutter)
    anchor.hidden=!gutter
    const compact=paper.clientWidth<620
    const edge=compact?7:gutter?17.5:16, gap=compact?10:30
    const available=paper.clientWidth-2*edge
    const width=(mode==='both'?(available-gap)/2:Math.min(980,available))*zoom
    rows.style.setProperty('--sheet',px(width))
    rows.style.setProperty('--gap',px(gap))
    rows.style.paddingInline=px(edge)
    const last=spreads.at(-1)
    rows.style.paddingBottom=px(Math.max(12,paper.clientHeight-last.offsetHeight))
    paper.scrollTop=spreads[current].offsetTop+fraction*spreads[current].offsetHeight
    if(zoom<=1)paper.scrollLeft=0
    update()
  }
  // A compositor can still deliver scroll offsets after an instant jump.
  // Extend the guard only while offsets drift, never on our own scroll events.
  let pinnedTop=null,quietTimer,lastWheel=0,lastDelta=0
  function releaseJump(){
    clearTimeout(quietTimer)
    pinnedTop=null
  }
  function waitForQuiet(){
    clearTimeout(quietTimer)
    quietTimer=setTimeout(releaseJump,140)
  }
  function wheel(e){
    const now=performance.now()
    const delta=e.deltaY
    // Only a rapid, shrinking pixel delta in the same direction suggests
    // trackpad momentum. A fresh wheel notch or reversed input takes over.
    const tail=e.deltaMode===0 && now-lastWheel<85 && delta*lastDelta>0 &&
      Math.abs(delta)<Math.abs(lastDelta)
    lastWheel=now
    lastDelta=delta
    if(pinnedTop!==null && tail && e.cancelable){
      e.preventDefault()
      waitForQuiet()
    }else if(!tail)releaseJump()
  }
  function scrolled(){
    if(pinnedTop!==null && Math.abs(paper.scrollTop-pinnedTop)>.5){
      paper.scrollTo({top:pinnedTop,behavior:'instant'})
      waitForQuiet()
      return
    }
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(update)
  }
  paper.addEventListener('wheel',wheel,{passive:false})
  paper.addEventListener('pointerdown',releaseJump,true)
  paper.addEventListener('keydown',releaseJump)
  function jump(i,r){
    releaseJump()
    if(hit)paper.querySelectorAll('.found').forEach(n=>n.classList.remove('found'))
    hit=r
    const spread=spreads[i]
    const offset=r ? Math.max(0,spread.offsetHeight*r.top/doc.pages[i].height-paper.clientHeight*.25):0
    cancelAnimationFrame(frame)
    const top=spread.offsetTop+offset
    paper.scrollTo({top,behavior:'instant'})
    if(!r){
      pinnedTop=Math.min(top,paper.scrollHeight-paper.clientHeight)
      waitForQuiet()
    }
    update()
    if(r){
      const idx=doc.pages[i].indexOf(r)
      for(const layer of spread.querySelectorAll('.pdfText'))layer.children[idx].classList.add('found')
      const found=spread.querySelector('.found')
      if(found)found.scrollIntoView({block:'nearest',inline:'nearest'})
    }
  }
  const observer=new ResizeObserver(layout)
  observer.observe(paper)
  paper.onscroll=scrolled
  const thumbs=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      const canvas=target.querySelector('canvas')
      if(isIntersecting && !canvas && target.isConnected)draw(target,+target.dataset.index,false,true)
      else if(!isIntersecting && canvas)clear(canvas)
    }
  },{root:byId('panelBody')})
  layout()
  return {
    jump,
    change(next,value){releaseJump();mode=next;zoom=value;layout()},
    thumbnail(target,i){target.dataset.index=i;thumbs.observe(target)},
    clearThumbs(){thumbs.disconnect();byId('panelBody').querySelectorAll('canvas').forEach(clear)},
    refresh(i,r){
      const block=mounted.get(i)?.get(r)
      if(block)typeset(block,r)
    },
    close(){
      observer.disconnect()
      this.clearThumbs()
      releaseJump()
      paper.removeEventListener('wheel',wheel)
      paper.removeEventListener('pointerdown',releaseJump,true)
      paper.removeEventListener('keydown',releaseJump)
      paper.onscroll=null
      anchor.remove()
      paper.classList.remove('centerScroll')
      cancelAnimationFrame(frame)
      for(const i of mounted.keys())release(i)
      rows.replaceChildren()
    }
  }
}
