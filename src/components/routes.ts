import type { board } from '../store/board'
type Row = ReturnType<typeof board>[number]
type Anchor = { x:number, y:number }

// 좌우 여백과 행 사이 공간만 사용해 다른 카드의 내부를 지나지 않는다.
export function route(a:Anchor,b:Anchor,width:number,index:number,count:number,reverse:boolean) {
  const side = index%2===0 ? -1 : 1
  const rank = Math.floor(index/2)
  const lane = 9+rank*14/Math.max(1,Math.ceil(count/2)-1)
  const rail = side<0?lane:width-lane
  const x = a.x+side*Math.min(44,12+rank*12)
  const points = [
    [x,a.y],[x,a.y+lane+4],[rail,a.y+lane+4],
    [rail,b.y-lane-4],[b.x,b.y-lane-4],[b.x,b.y]
  ]
  return reverse ? points.reverse() : points
}

export function chart(tree:HTMLElement) {
  let rows:Row[] = []
  let animation = 0
  let redraw = 0
  const pulses = new Map<string,number>()
  const slots = new Map<string,number>()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const palette = ['light-dark(#00755c,#55e5bd)','light-dark(#255cbb,#8ab6ff)',
    'light-dark(#9a5100,#ffbe73)','light-dark(#773cb0,#d8a7ff)','light-dark(#b0305b,#f89fb1)']
  function paint() {
    cancelAnimationFrame(animation)
    const svg = tree.querySelector('svg')
    if (!svg) return
    const bounds = svg.getBoundingClientRect()
    const anchors = new Map<string,DOMRect>()
    tree.querySelectorAll('article').forEach(el=>{
      const rect = el.getBoundingClientRect()
      if (rect.width && rect.height && el.checkVisibility()) anchors.set(el.dataset.bot!,rect)
    })
    const motions:{path:SVGPathElement,dot:SVGCircleElement,length:number,stamp?:number}[] = []
    svg.replaceChildren()
    const links = rows.flatMap(c=>c.connections).sort((a,b)=>a.key.localeCompare(b.key))
    const output:string[] = []
    // 회신이 끝나도 남은 요청의 선과 색은 같은 자리를 유지한다.
    const keys = new Set(links.map(c=>c.key))
    for (const key of slots.keys()) if (!keys.has(key)) slots.delete(key)
    const used = new Set(slots.values())
    let next = 0
    for (const c of links) {
      if (slots.has(c.key)) continue
      while (used.has(next)) next++
      slots.set(c.key,next++)
    }
    const count = Math.max(0,...slots.values())+1
    const paths=links.flatMap(c=>{
      const i = slots.get(c.key)!
      const source = anchors.get(c.from), target = anchors.get(c.to)
      if (!source || !target) return []
      const reverse = c.reverse
      // 접힌 카드 옆의 긴 카드를 가로지르지 않도록 같은 행 아래에서 꺾는다.
      const bottom = Math.max(...Array.from(anchors.values()).filter(r=>Math.abs(r.top-source.top)<1).map(r=>r.bottom))
      const offset = (i%2===0?-1:1)*Math.min(target.width/3,6+12*Math.floor(i/2))
      const points = route({x:source.left+source.width/2-bounds.left,y:bottom-bounds.top},
        {x:target.left+target.width/2-bounds.left+offset,y:target.top-bounds.top},bounds.width,i,count,reverse)
      // 역방향 회신도 같은 목적지 쪽 가로선을 기준으로 비교한다.
      const a=points[reverse?1:3], b=points[reverse?2:4]
      const left=Math.min(a[0],b[0]), right=Math.max(a[0],b[0])
      if (bottom>source.bottom) {
        const point=[(reverse?points.at(-1)!:points[0])[0],source.bottom-bounds.top]
        if (reverse) points.push(point)
        else points.unshift(point)
      }
      return [{c,i,reverse,points,a,b,left,right,top:target.top-bounds.top}]
    })
    // 같은 행에서 실제로 겹치는 두 구간만 중심선에서 ±6px 옮긴다.
    paths.forEach(({a,b,left,right,top},index)=>{
      const crossing=paths.findIndex((p,j)=>j>index && Math.abs(p.top-top)<1 &&
        p.left<right && left<p.right && Math.abs(p.a[1]-a[1])<1)
      if (crossing>=0) {
        const other=paths[crossing]
        a[1]=b[1]=top-16
        other.a[1]=other.b[1]=top-28
      }
    })
    paths.forEach(({c,i,reverse,points})=>{
      const color = c.moving || c.pulse ? palette[i%palette.length] : '#899cb8'
      const [x,y] = points.at(-1)!
      const tail = y+(reverse?10:-10)
      const stamp = pulses.get(c.key)
      const animate = !reduced.matches && (c.moving || (c.pulse && stamp!==undefined && performance.now()-stamp<2400))
      output.push(`<g stroke="${color}" fill="${color}"><path d="M${points.join(' L')}" fill="none" stroke-linejoin="round" stroke-width="2" ${c.moving?'':'stroke-dasharray="5 4"'}/>
        <polygon points="${x},${y} ${x-5},${tail} ${x+5},${tail}"/>
        ${animate?'<circle r="5" stroke="#0d1420" stroke-width="1.5"/>':''}</g>`)
    })
    svg.innerHTML = output.join('')
    let k=0
    for (const c of links) {
      if (!anchors.has(c.from) || !anchors.has(c.to)) continue
      const group = svg.children[k++]
      const dot = group.querySelector('circle')
      if (!dot) continue
      const path = group.querySelector('path')!
      motions.push({path,dot,length:path.getTotalLength(),stamp:c.pulse?pulses.get(c.key):undefined})
    }
    function tick(t:number) {
      let running = false
      for (const m of motions) {
        const ratio = m.stamp===undefined ? (t%2600)/2600 : Math.max(0,(t-m.stamp)/2400)
        if (ratio>=1) { m.dot.remove(); continue }
        const p = m.path.getPointAtLength(ratio*m.length)
        m.dot.setAttribute('cx',String(p.x))
        m.dot.setAttribute('cy',String(p.y))
        running = true
      }
      if (running) animation = requestAnimationFrame(tick)
    }
    tick(performance.now())
  }
  function schedule() {
    cancelAnimationFrame(redraw)
    redraw = requestAnimationFrame(paint)
  }
  const observer = new ResizeObserver(schedule)
  reduced.addEventListener('change',schedule)
  tree.addEventListener('toggle',schedule,true)
  return (cards:Row[])=>{
    rows = cards
    for (const c of rows.flatMap(r=>r.connections)) {
      if (c.pulse && !pulses.has(c.key)) pulses.set(c.key,performance.now())
    }
    observer.disconnect()
    observer.observe(tree)
    tree.querySelectorAll('article').forEach(el=>observer.observe(el))
    schedule()
  }
}
