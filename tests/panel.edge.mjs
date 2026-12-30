import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

// 미리보기와 같은 방식으로 패널을 불러오고 실제 Orca 대신 메모리에서만 설정을 변경한다.
const js=['store/board','components/theme','components/routes','views/panel'].map(name=>
  stripTypeScriptTypes(readFileSync('src/'+name+'.ts','utf8'))
    .replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')

function verifyWorkers(){
  const checks=[]
  const at=Date.now()
  const bots=['lead','fe','be'].map(id=>({id,name:id.toUpperCase(),paused:false,chatState:'done',liveRuns:[]}))
  const [lead,fe,be]=bots
  const runs=['fe','be'].map(id=>({kind:'worker',id:'ctx_'+id,role:id.toUpperCase(),
    runtime:{model:'shared-model',effort:'medium'}}))
  function assign(bot,items){
    bot.liveRuns=items
    bot.activeWorkers=items.map(r=>({dispatchId:r.id,label:'워커 '+r.id.slice(4)}))
  }
  assign(lead,runs)
  data={bots,at,sessions:null,workspaceId:'w',preferences:{groups:[],teams:[],leader:'lead'},
    bridge:{homes:[],events:[],pending:[]}}
  const check=(name,ids,working,owners,lines=0,total)=>{
    frame(performance.now())
    const tree=get('tree')
    const cards=[...tree.querySelectorAll('article')].map(c=>c.dataset.bot).sort().join()
    const rows=[...tree.querySelectorAll('[data-worker-id]')]
    const actual=rows.map(el=>el.closest('article').dataset.bot+'/'+el.dataset.workerId).sort().join()
    const models=rows.every(el=>{
      const card=el.closest('article')
      const run=bots.find(b=>b.id===card.dataset.bot).liveRuns.find(r=>r.id===el.dataset.workerId)
      return el.getClientRects().length && el.querySelector('small')?.textContent==='실행 · '+run?.runtime.model+' · 중간' &&
        el.textContent.split(run.runtime.model).length===2
    })
    const connectors=rows.every(el=>{
      const line=getComputedStyle(el,'::before')
      return !['none','normal'].includes(line.content) && parseFloat(line.width)>0 && parseFloat(line.borderBottomWidth)>0
    })
    const count=Number(get('totals').querySelector('.working strong').textContent)
    const workers=Number(get('workerCount').textContent)
    const paths=tree.querySelectorAll('svg path').length
    const ok=cards===ids && actual===owners && workers===(total??rows.length) && models && connectors && count===working && paths===lines
    checks.push({name,ok,cards,actual,count,workers,paths,models,connectors})
  }
  const toggle=()=>get('totals').querySelector('.working').click()
  const all='be,fe,lead',both='lead/ctx_be,lead/ctx_fe'
  filter='all'
  draw()
  check('총괄 한 명과 직속 워커 둘',all,1,both)
  const summary=document.querySelector('#tree .leader .model')
  checks.push({name:'같은 모델은 총괄 요약에 한 번만 표시',ok:summary.textContent==='shared-model · 중간'})
  lead.activeWorkers.push({...lead.activeWorkers[0]})
  draw()
  check('같은 배정 사본을 한 번만 표시',all,1,both)
  delete lead.activeWorkers
  draw()
  check('워커 목록 생략 시 모델에서 행을 추정하지 않음',all,1,'')
  assign(lead,runs)
  draw()
  toggle()
  check('실행 필터에서 역할명과 같은 봇 제외','lead',1,both)
  runs[1].runtime.model='other-model'
  lead.liveRuns=[...runs].reverse()
  draw()
  check('모델 순서 변경 후에도 배정별 모델 유지','lead',1,both)
  assign(lead,[runs[1]])
  draw()
  check('일부 종료 후 남은 직속 워커 유지','lead',1,'lead/ctx_be')
  toggle()
  check('필터 해제 후 남은 워커 중복 없음',all,1,'lead/ctx_be')
  assign(lead,[])
  draw()
  check('모든 직속 워커 종료',all,0,'')

  const events=[fe,be].map(({id})=>({from:'lead',to:id,status:'started',source:'inbox',requestId:'msg_'+id,at}))
  assign(fe,[runs[0]])
  assign(be,[runs[1]])
  data.bridge={homes:[],events,pending:events}
  draw()
  check('실제 배정은 수신 봇 둘과 개별 선',all,2,'be/ctx_be,fe/ctx_fe',2)
  toggle()
  check('실행 필터에서 지시자와 두 수신 봇 연결',all,2,'be/ctx_be,fe/ctx_fe',2)
  search.value='FE'
  search.dispatchEvent(new Event('input'))
  check('검색으로 한 봇만 보여도 전체 워커 수 유지','fe,lead',2,'fe/ctx_fe',1,2)
  search.value=''
  search.dispatchEvent(new Event('input'))
  check('검색 해제 후 두 선과 워커 복원',all,2,'be/ctx_be,fe/ctx_fe',2)
  assign(fe,[])
  data.bridge={homes:[],events:events.slice(1),pending:events.slice(1)}
  draw()
  check('필터 갱신 시 남은 수신자와 선 유지','be,lead',1,'be/ctx_be',1)
  toggle()
  check('실제 배정 필터 해제',all,1,'be/ctx_be',1)
  assign(be,[])
  data.bridge={homes:[],events:[],pending:[]}
  draw()
  check('모든 수신 업무 종료',all,0,'')
  return checks
}

function verifyAssignments(){
  const checks=[]
  const at=Date.now()
  const bots=['lead','target','other'].map(id=>({id,name:id,paused:false,chatState:id==='target'?'working':'done'}))
  const order={from:'lead',to:'target',status:'started',source:'inbox',requestId:'msg_test',at}
  data={bots,at,sessions:null,workspaceId:'w',preferences:{groups:[],teams:[],leader:'lead'},
    bridge:{homes:[],events:[order],pending:[order]}}
  const check=(name,expected,count)=>{
    frame(performance.now())
    const ids=[...document.querySelectorAll('#tree article')].map(el=>el.dataset.bot).sort()
    const dots=document.querySelectorAll('#tree svg circle').length
    const paths=document.querySelectorAll('#tree svg path').length
    const working=document.querySelector('#totals .working strong').textContent
    const ok=ids.join()===expected && dots===count && paths===count && working==='1'
    checks.push({name,ok,ids,dots,paths,working})
  }
  draw()
  check('필터 전 단일 배정선','lead,other,target',1)
  const toggle=()=>get('totals').querySelector('.working').click()
  toggle()
  check('실행 중 필터에서 종료된 지시자와 진행선 유지','lead,target',1)
  toggle()
  check('필터 해제 시 중복 없이 복원','lead,other,target',1)
  toggle()
  data.bridge.events=[]
  data.bridge.pending=[]
  draw()
  check('배정 없는 실행은 지시자와 선 제외','target',0)
  return checks
}

async function verify(assignmentsOnly,workersOnly){
  const assignments=assignmentsOnly?[]:verifyWorkers()
  if(!workersOnly) assignments.push(...verifyAssignments())
  if(assignmentsOnly || workersOnly){
    document.body.textContent=JSON.stringify(assignments)
    return
  }
  filter='all'
  if(!document.hasFocus()) await new Promise(resolve=>{
    window.addEventListener('focus',resolve,{once:true})
    setTimeout(resolve,1000)
  })
  if(!document.hasFocus()){
    document.body.textContent=JSON.stringify([{name:'검사 전 문서 포커스 없음',ok:false}])
    return
  }
  const checks=assignments
  const check=(name,ok,value)=>checks.push({name,ok,value})
  const at=Date.now()
  const settings={model:'gpt-6.3-astra',effort:'medium'}
  const liveRuns=['one','two'].map(id=>({kind:'worker',id,configured:settings}))
  data={bots:[{id:'lead',name:'lead',paused:false,liveRuns}],at,sessions:null,workspaceId:'w',preferences:{groups:[],teams:[],leader:'lead'}}
  draw()
  const model=()=>document.querySelector('#tree .model')
  const expectedModel='GPT-6.3-Astra · 중간'
  check('동일 워커 두 개와 빈 봇을 한 줄로 요약',model().textContent===expectedModel,model().textContent)
  check('출처는 툴팁과 접근성 이름에 유지',model().title.includes('위임 워커 설정') &&
    model().title==='위임 워커 설정 · '+expectedModel && model().getAttribute('aria-label')===model().title,model().title)
  liveRuns.push({kind:'worker',id:'three',runtime:settings})
  draw()
  check('같은 값의 실행과 설정 출처 보존',model().textContent===expectedModel &&
    model().title.includes('위임 워커 실행') && model().title.includes('위임 워커 설정'),model().title)
  liveRuns.push({kind:'chat',id:'home',home:true,runtime:{model:'x'.repeat(96),effort:'high'}})
  draw()
  const line=model()
  line.style.width='130px'
  check('좁은 카드에서 긴 실행명과 고유값 수 한 줄 유지',line.textContent==='x'.repeat(96)+' · 높음 +1' &&
    line.scrollWidth<=line.clientWidth && line.offsetHeight<=Math.ceil(parseFloat(getComputedStyle(line).lineHeight)) &&
    line.lastElementChild?.getBoundingClientRect().right<=line.getBoundingClientRect().right &&
    line.title.includes('홈 채팅 실행') && line.title.includes(expectedModel),line.textContent)
  liveRuns.push({kind:'worker',id:'four',runtime:{effort:'low'},configured:{model:'unused'}})
  draw()
  check('부분값은 다른 출처와 합치지 않고 한 번 집계',model().textContent.endsWith(' +2') &&
    model().title.includes('위임 워커 실행 · 낮음') && !model().title.includes('unused'),model().title)
  data.at-=13000
  draw()
  check('만료된 실행은 한 번만 미확인 표시',model().textContent==='미확인',model().textContent)
  const bots=['a','b','c'].map(id=>({id,name:id,paused:false,
    messages:[{kind:'홈 채팅 최근 답변',at,text:'가'.repeat(1800)}]}))
  const events=['b','c','c'].map((to,i)=>({from:'a',to,requestId:'msg_'+i,status:'started',source:'inbox',at}))
  data={bots,at,sessions:null,workspaceId:'w',preferences:{groups:[],teams:[],leader:'a'},bridge:{homes:[],events}}
  window.orca={plugin:{request:async(_,change)=>({...data.preferences,collapsed:change.collapsed?[change.id]:[]})}}
  const body=id=>get('messages-'+id)
  const toggle=()=>body('b').parentElement.querySelector('.toggle')
  draw()
  body('b').scrollTop=80
  body('c').scrollTop=40
  body('b').focus()
  bots[1].messages[0].text+='추가'
  draw()
  check('갱신 후 본문 포커스',document.activeElement===body('b'),document.activeElement.id)
  toggle().focus()
  toggle().click()
  await Promise.resolve()
  bots[1].messages[0].text+='새 답변'
  draw()
  check('접힌 동안 갱신',body('b').hidden && !body('c').hidden && body('b').textContent.includes('새 답변'))
  check('접기 버튼 포커스',document.activeElement===toggle(),document.activeElement.tagName)
  toggle().click()
  await Promise.resolve()
  const offsets=[body('b').scrollTop,body('c').scrollTop]
  check('펼친 후 읽던 위치',offsets[0]===80 && offsets[1]===40 && body('b').textContent.includes('새 답변'),offsets)
  const button=()=>get('totals').querySelector('.all')
  button().focus()
  bots[2].messages[0].text+='추가'
  draw()
  check('필터 포커스',document.activeElement===button(),document.activeElement.tagName)

  // 한 프레임씩 그려서 회신 만료 전후의 진행선과 화살촉을 비교한다.
  const lines=()=>{
    draw()
    frame(performance.now())
    return [...document.querySelectorAll('#tree svg g')].map(g=>{
      const path=g.querySelector('path')
      const end=path.getPointAtLength(path.getTotalLength())
      return {color:g.getAttribute('stroke'),side:path.getPointAtLength(path.getTotalLength()/2).x<get('tree').clientWidth/2,
        tip:end.x+','+end.y}
    })
  }
  const initial=lines()
  check('같은 목적지 화살촉 분리',initial.length===3 && new Set(initial.map(l=>l.tip)).size===3,initial)
  events.push({...events[0],from:'b',to:'a',status:'replied',at:Date.now()})
  const replying=lines()
  events.at(-1).at-=13000
  const remaining=lines()
  const stable=rows=>rows.map(l=>[l.color,l.side]).sort()
  const expected=stable(initial.filter(l=>replying.some(r=>r.tip===l.tip)))
  check('회신 만료 후 좌우와 색상',replying.length===3 && remaining.length===2 &&
    JSON.stringify(expected)===JSON.stringify(stable(remaining)),{expected,actual:stable(remaining)})
  // 왼쪽 레일이 오른쪽 카드로, 오른쪽 레일이 왼쪽 카드로 향하는 경우만 겹친다.
  events.splice(0,events.length,...['c','b'].map((to,i)=>({from:'a',to,requestId:'cross_'+i,status:'started',source:'inbox',at})))
  const cross=()=>{
    rendered=''
    lines()
    return [...get('tree').querySelectorAll('svg path')].map(p=>p.getAttribute('d').slice(1).split(' L').map(s=>s.split(',').map(Number)))
  }
  const before=document.body.style.width
  document.body.style.width='1360px'
  bots.push({id:'d',name:'DevOps',paused:false})
  for(const width of [1360,1220]){
    document.body.style.width=width+'px'
    const paths=cross()
    const ys=paths.map(p=>p.at(-2)[1])
    check('겹친 가로 구간 분리 '+width,paths.length===2 && Math.abs(ys[0]-ys[1])>=12 &&
      paths.every(p=>p.at(-1)[1]-p.at(-2)[1]>=16 && p.at(-1)[1]-p.at(-2)[1]<=28),ys)
    const group=get('tree').querySelector('.group')
    group.open=false
    group.ontoggle()
    check('접으면 연결 제거 '+width,cross().length===0)
    folded.clear()
  }
  events[0].to='b';events[1].to='c'
  const separate=cross()
  check('겹치지 않는 가로 구간은 같은 높이',separate.length===2 && separate[0].at(-2)[1]===separate[1].at(-2)[1])
  document.body.style.width=before
  document.body.textContent=JSON.stringify(checks)
}

// 실제 타이머를 Edge 가상 시간으로 실행하고 응답 순서만 검사에서 제어한다.
function mockBridge(){
  const requests=[]
  const views=new Map()
  return {requests,views,on(key,fn){if(key==='workspace.changed') this.change=workspaceId=>fn({context:{workspaceId}})},plugin:{
    on(key,fn){if(key==='monitor.invalidate') this.invalidate=fn},
    request(key,input){
      if(key==='monitor.view'){
        if(input.view) views.set(input.workspaceId,structuredClone(input.view))
        return Promise.resolve(structuredClone(views.get(input.workspaceId)??null))
      }
      if(key==='monitor.configure') return Promise.resolve({groups:[],teams:[],leader:'lead',collapsed:['lead']})
      if(key!=='monitor.snapshot') throw Error(key)
      return new Promise((resolve,reject)=>requests.push({resolve,reject,at:Date.now()}))
    }
  }}
}

async function verifyRefresh(){
  const checks=[]
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const requests=orca.requests
  const card=()=>document.querySelector('#tree article.leader')
  const check=(name,ok)=>checks.push({name,ok,count:requests.length,state:card()?.className,model:card()?.querySelector('.model').textContent})
  const answer=async (request,active)=>{
    const liveRuns=active?['a','b'].map(id=>({kind:'worker',id,runtime:{model:'gpt-6.3-astra',effort:'medium'}})):[]
    request.resolve({at:request.at,workspaceId:'w',sessions:null,preferences:{groups:[],teams:[],leader:'lead'},
      bots:[{id:'lead',name:'총괄',paused:false,chatState:'done',liveRuns}]})
    await wait(10)
  }
  const working=()=>{
    const model=card()?.querySelector('.model')
    if(!model || model.childElementCount!==1) return false
    const range=document.createRange()
    range.selectNodeContents(model.firstElementChild)
    const lines=new Set([...range.getClientRects()].map(rect=>rect.top))
    return card().classList.contains('working') && model.textContent==='GPT-6.3-Astra · 중간' &&
      lines.size===1 && model.offsetHeight>0 && model.scrollWidth<=model.clientWidth &&
      model.firstElementChild.scrollWidth<=model.firstElementChild.clientWidth
  }
  const done=()=>!!card()?.classList.contains('done') && card().querySelector('.model').textContent==='미확인'
  try {
    await wait(6100)
    await answer(requests[0],true)
    check('5초 주기를 넘긴 응답 반영과 동일 워커 한 줄 표시',requests.length===1 && working())
    get('refresh').click()
    const pending=requests.at(-1)
    for(let i=0;i<3;i++){orca.plugin.invalidate();await wait(250)}
    check('진행 중 연속 알림의 중복 요청 방지',requests.length===2)
    await answer(pending,false)
    check('종료 반영 후 한 번만 재조회',done() && requests.length===3)
    requests.at(-1).reject(Error('조회 실패'))
    await wait(20)
    check('조회 실패 시 상태 미확인 처리',!!card()?.classList.contains('unknown'))
    window.dispatchEvent(new Event('focus'))
    await wait(250)
    await answer(requests.at(-1),true)
    check('포커스 복귀로 오류 복구',requests.length===4 && working() && !get('notice').textContent)
    document.dispatchEvent(new Event('visibilitychange'))
    await wait(250)
    const old=requests.at(-1)
    check('표시 복귀 시 갱신',requests.length===5)
    window.dispatchEvent(new Event('pagehide'))
    window.dispatchEvent(new Event('pageshow'))
    await wait(250)
    await answer(requests.at(-1),false)
    await answer(old,true)
    check('페이지 복귀 후 이탈 전 응답 무시',requests.length===6 && done())
    get('refresh').click()
    const stale=requests.at(-1)
    await persist({id:'lead',collapsed:true})
    await answer(stale,true)
    check('저장 전 응답이 설정과 종료 상태를 덮어쓰지 않음',requests.length===7 && done() && data.preferences.collapsed?.includes('lead'))
    search.value='총괄'
    search.dispatchEvent(new Event('input'))
    get('totals').querySelector('.done').click()
    mapping.open=example.open=true
    card().querySelector('.toggle').click()
    card().querySelector('.options').click()
    await wait(20)
    check('종료 전 변경 저장',orca.views.get('w')?.detail && orca.views.get('w')?.collapsed.includes('lead'))
    Object.defineProperty(document,'hidden',{configurable:true,value:true})
    document.dispatchEvent(new Event('visibilitychange'))
    orca.plugin.invalidate()
    await wait(220)
    check('숨김 중 조회 중단',requests.length===7)
    Object.defineProperty(document,'hidden',{configurable:true,value:false})
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
    check('표시와 포커스 동시 복귀 시 조회 하나',requests.length===8)
    await answer(requests.at(-1),false)
    check('탭 복귀 시 상세와 검색 유지',detail.open && filter==='done' && search.value==='총괄')
    orca.change('other')
    requests.at(-1).resolve({at:Date.now(),workspaceId:'other',bots:[],sessions:null})
    await wait(20)
    check('다른 작업공간에 이전 상태가 남지 않음',!detail.open && !search.value && filter==='all' && !mapping.open && !selected)
    orca.change('w')
    await answer(requests.at(-1),false)
    check('원래 작업공간의 선택과 펼침 복원',detail.open && selected==='lead' && mapping.open && example.open &&
      search.value==='총괄' && filter==='done' && card()?.querySelector('.messages').hidden)
    get('cancel').click()
    await wait(10)
    check('명시적으로 닫은 상세는 다시 열지 않음',orca.views.get('w')?.detail===false)
  }catch(error){checks.push({name:String(error),ok:false})}
  document.body.textContent=JSON.stringify(checks)
}

// 이전 문서나 전역 변수를 재사용하지 않고 저장한 값만 새 Edge 프로세스에 넘긴다.
async function verifyRestart(saved){
  const checks=[]
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const check=(name,ok)=>checks.push({name,ok})
  if(saved) orca.views.set('w',saved)
  const bots=['lead','a','b','c','d','e'].map(id=>({id,name:'테스트 '+id,paused:false,chatState:'done',
    messages:[{kind:'홈 채팅 최근 답변',at:Date.now(),text:(saved?'최신':'이전')+'본문'.repeat(600)}]}))
  orca.requests[0].resolve({workspaceId:'w',bots,at:Date.now(),sessions:null,preferences:{leader:'lead',groups:['다른 팀'],teams:[{id:'e',team:'다른 팀'}]}})
  await wait(60)
  if(!saved){
    search.value='테스트'
    search.dispatchEvent(new Event('input'))
    get('totals').querySelector('.done').click()
    get('messages-b').parentElement.querySelector('.toggle').click()
    const group=document.querySelector('.group')
    group.open=false
    group.ontoggle()
    mapping.open=true
    editor.value='저장 금지 예제'
    get('messages-a').scrollTop=64
    get('messages-a').dispatchEvent(new Event('scroll'))
    window.scrollTo(0,120)
    get('messages-a').parentElement.querySelector('.options').click()
    await wait(180)
    const view=orca.views.get('w')
    check('저장에 본문과 매핑 제외',!!view && !/본문|저장 금지/.test(JSON.stringify(view)))
    checks[0].view=view
  }else{
    check('재시작 후 선택과 상세',detail.open && selected==='a' && !!document.querySelector('[data-bot="a"].selected'))
    check('재시작 후 검색과 필터',search.value==='테스트' && filter==='done')
    check('재시작 후 그룹과 카드 펼침',!document.querySelector('.group').open && get('messages-b').hidden && mapping.open)
    check('재시작 후 조직도 및 메시지 위치',scrollY===120 && get('messages-a').scrollTop===64)
    check('재시작 후 최신 본문만 조회',get('messages-a').textContent.includes('최신') && !editor.value)
    checks.push({name:'재시작 시 중복 요청 없음',ok:orca.requests.length===1,count:orca.requests.length})
  }
  document.body.textContent=JSON.stringify(checks)
}

function runPanel(root,refreshOnly,restart){
  const file=join(root,'panel.html')
  writeFileSync(file,'<!doctype html><meta charset="utf-8"><body><script type="module">let frame; const requestAnimationFrame=fn=>{frame=fn;return 1};\n'+
    (refreshOnly?'window.orca=('+mockBridge+')();\n'+js+'\nawait ('+(restart===undefined?verifyRefresh:verifyRestart)+')('+(restart?JSON.stringify(restart):'')+')':
      js+'\n'+verifyWorkers+'\n'+verifyAssignments+'\nawait ('+verify+')('+process.argv.includes('--assignments-only')+','+process.argv.includes('--workers-only')+')')+'</script>')
  const edge=join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe')
  const dom=execFileSync(edge,['--headless','--no-first-run','--disable-background-networking',
    '--user-data-dir='+join(root,'profile'),'--virtual-time-budget='+(refreshOnly&&restart===undefined?9000:1500),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:30000,windowsHide:true})
  const results=JSON.parse(dom.match(/<body[^>]*>(\[.*?\])<\/body>/s)?.[1]??'null')
  if(!results?.length) throw Error('패널 검사 결과 없음')
  return results
}

const root=mkdtempSync(join(tmpdir(),'monitor-edge-'))
try {
  const modes=process.argv.includes('--refresh-only')?[true]:process.argv.some(s=>['--assignments-only','--workers-only'].includes(s))?[false]:[false,true]
  const results=modes.flatMap(refreshOnly=>runPanel(root,refreshOnly))
  if(modes.includes(true)){
    const [first]=runPanel(root,true,null)
    if(!first.view) throw Error('재시작 직전 저장 누락')
    results.push(...runPanel(root,true,first.view))
    delete first.view
    results.push(first)
  }
  console.log(JSON.stringify(results))
  if(results.some(r=>!r.ok)) process.exitCode=1
} finally {
  rmSync(root,{recursive:true,force:true,maxRetries:5})
}
