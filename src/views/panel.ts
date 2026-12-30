import { labels, board, parseMap, leaderOf } from '../store/board'
import { theme } from '../components/theme'
import { chart } from '../components/routes'
import type { Snapshot, Mapping, PreferenceChange, PanelView } from '../types/model'

document.documentElement.lang = 'ko'
const style = document.createElement('style')
style.textContent = theme
document.head.append(style)
document.body.innerHTML = `
<header><h1>실시간 관제</h1><div class="row"><button id="refresh">새로고침</button>
<button id="settings" aria-label="설정" title="설정" aria-haspopup="dialog" aria-controls="settingsDialog">⚙︎</button></div></header>
<p id="origin" role="status"></p>
<details id="mapping"><summary>팀 · 배정 메타데이터</summary>
<p>현재 작업공간과 세션 ID, 시작 시각(ms), 배정 여부</p><pre id="sessions"></pre>
<p>봇별 team과 sessionId를 입력하세요. 직접 확인한 배정만 flows에 추가하세요. 패널 종료 시 매핑이 삭제됩니다.</p>
<details><summary>배정 입력 예시</summary><pre>{"from":"지시 봇 ID","to":"작업 봇 ID","taskId":"T-1","sessionId":"작업 세션 ID","since":123,"at":456,"direction":"order"}</pre>
<p>since는 작업 세션의 시작 시각, at은 배정을 확인한 시각(ms)입니다. 지시는 order, 회신은 reply이며 60초간 유효합니다. 현재 시각 <span id="clock"></span></p></details>
<textarea id="json" aria-label="매핑 JSON" spellcheck="false"></textarea>
<div class="row"><button id="template">명단으로 양식 만들기</button><button id="apply">검증 후 적용</button></div>
<p id="message" role="status"></p></details>
<nav id="totals" aria-label="상태 필터"></nav>
<main><section><div class="tools"><h2>팀 조직도</h2>
<span class="badge working">진행 워커 <b id="workerCount">0</b></span>
<input type="search" maxlength="256" aria-label="검색" placeholder="팀 · 봇 이름 · ID 검색"><small id="count"></small>
<button id="add">＋ 팀 추가</button><button id="fold">모두 접기</button></div>
<p id="notice" role="status"></p><div id="tree"></div><footer>실행 중인 봇은 한 번씩, 진행 워커는 전체 봇의 위임 작업별로 집계합니다. 업무 회신은 공식 메일 기준이며 미리보기 시각은 채팅의 마지막 활동입니다.</footer>
</section><aside><h2>활동 기록</h2><div id="log"></div></aside></main>
<dialog id="options"><form><h2 id="caption"></h2>
<label id="choose"><input type="checkbox" id="chief"> 총괄로 지정</label>
<label id="move">소속 팀 <select id="team"></select></label>
<label id="edit">팀 이름 <input id="name" maxlength="40"></label>
<div class="row"><button type="button" id="cancel">닫기</button><button id="save">저장</button></div>
<small id="problem" role="alert"></small></form></dialog>
<dialog id="settingsDialog" aria-labelledby="settingsTitle">
<div class="row"><h2 id="settingsTitle">Bot Monitor 설정</h2>
<button id="closeSettings" type="button" aria-label="닫기" title="닫기">
<svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4L14 14M14 4L4 14"/></svg>
</button></div>
<label for="themeMode">화면 테마</label>
<select id="themeMode"><option value="auto">자동 (시스템)</option><option value="light">Light</option><option value="dark" selected>Dark (기본)</option></select>
<small id="themeNotice" role="status"></small>
<h3>업데이트</h3>
<p>현재 버전 <b id="currentVersion"></b></p>
<label><input id="autoUpdate" type="checkbox" disabled> 자동 업데이트 확인</label>
<small>새 버전만 확인하며 자동으로 설치하지 않습니다.</small>
<p id="updateStatus" role="status"></p>
<small id="checkedAt"></small>
<button id="checkUpdate" disabled>지금 확인</button>
<div id="release" hidden>
<p id="releaseInfo"></p>
<label for="installCommand">Git 설치 명령 (복사 전용)</label>
<textarea id="installCommand" rows="4" readonly spellcheck="false"></textarea>
<button id="selectCommand">명령 전체 선택</button>
<small>선택 후 복사하세요. Git 설치 시 기존 폴더 설치의 local 키가 교체된다는 보장은 없습니다.</small>
</div></dialog>`

const get = (key: string) => document.getElementById(key)!
const search = document.querySelector('input')!
const editor = get('json') as HTMLTextAreaElement
const settingsDialog = get('settingsDialog') as HTMLDialogElement
const themeMode = get('themeMode') as HTMLSelectElement
const themeKey = 'fresh-orca-monitor.theme'
try {
  const saved = localStorage.getItem(themeKey)
  if (saved==='auto' || saved==='light' || saved==='dark') themeMode.value = saved
} catch {
  get('themeNotice').textContent = '저장한 테마를 읽지 못했습니다.'
}
document.documentElement.dataset.theme = themeMode.value
themeMode.onchange = () => {
  document.documentElement.dataset.theme = themeMode.value
  try {
    localStorage.setItem(themeKey,themeMode.value)
    get('themeNotice').textContent = ''
  } catch {
    get('themeNotice').textContent = '테마를 저장하지 못해 이 창에만 적용했습니다.'
  }
}

const autoUpdate = get('autoUpdate') as HTMLInputElement
const checkUpdate = get('checkUpdate') as HTMLButtonElement
const command = get('installCommand') as HTMLTextAreaElement
const updateLabels = {
  unconfigured:'업데이트 출처가 설정되지 않았습니다.', disabled:'자동 확인이 꺼져 있습니다.',
  idle:'확인 대기 중', checking:'새 버전을 확인하는 중입니다.', current:'최신 버전입니다.',
  available:'새 버전이 있습니다. 설치하지 않았습니다.', approval:'설치에 사용자 승인이 필요합니다.',
  error:'업데이트 확인에 실패했습니다.'
}
let updateRequest = 0
function clearRelease() {
  get('release').hidden = true
  get('releaseInfo').textContent = ''
  command.value = ''
}
async function updates(action:'read'|'enable'|'disable'|'check') {
  if (!settingsDialog.open) return
  const request = ++updateRequest
  if (action!=='read' || !get('currentVersion').textContent) {
    autoUpdate.disabled = action==='read' || action==='disable'
    checkUpdate.disabled = true
    clearRelease()
    get('updateStatus').textContent = action==='check' || action==='enable'?updateLabels.checking:'설정을 확인하는 중입니다.'
  }
  try {
    const state = await orca.plugin.request('monitor.updates',{action})
    if (request!==updateRequest) return
    const status = state.configured ? state.status : 'unconfigured'
    autoUpdate.checked = state.enabled
    autoUpdate.disabled = status==='unconfigured'
    checkUpdate.disabled = autoUpdate.disabled || !state.enabled || status==='disabled' || status==='checking'
    get('currentVersion').textContent = state.current || '미확인'
    get('checkedAt').textContent = state.checkedAt?'마지막 확인 '+new Date(state.checkedAt).toLocaleString('ko-KR'):''
    const available = status==='available' || status==='approval'
    get('updateStatus').textContent = updateLabels[status]+(available && state.latest?' · '+state.latest:'')
    if (available && state.commit && state.releaseUrl && state.installCommand) {
      get('releaseInfo').textContent = state.releaseUrl+' · '+state.commit
      if (command.value!==state.installCommand) command.value = state.installCommand
      get('release').hidden = false
    } else clearRelease()
  } catch {
    if (request!==updateRequest) return
    clearRelease()
    autoUpdate.disabled = checkUpdate.disabled = true
    if (action==='enable' || action==='disable') autoUpdate.checked = action==='disable'
    get('updateStatus').textContent = updateLabels.error+' 설정을 다시 열어 주세요.'
  }
}
get('settings').onclick = () => {
  settingsDialog.showModal()
  updates('read')
}
get('closeSettings').onclick = () => settingsDialog.close()
settingsDialog.onclose = () => {
  updateRequest++
  autoUpdate.checked = false
  clearRelease()
  get('currentVersion').textContent = get('checkedAt').textContent = ''
  get('settings').focus()
}
autoUpdate.onchange = () => updates(autoUpdate.checked?'enable':'disable')
checkUpdate.onclick = () => updates('check')
get('selectCommand').onclick = () => { command.focus(); command.select() }
const escapeText = (s: string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const time = () => new Date().toTimeString().slice(0,8)
const empty = (): Snapshot => ({ workspaceId:'', sessions:null, bots:null, at:0 })
let data = empty()
let map: Mapping | null = null
let generation = 0
let filter = 'all'
const folded = new Set<string>()
const offsets = new Map<string,number>()
const previous = new Map<string,string>()
let rendered = ''
let lastWorkspace = ''
const openedAt = Date.now()
const renderRoutes = chart(get('tree'))
let dragging = ''
let selected = ''
let collapsed: Set<string> | undefined
let restored = false
let restoredAt = -Infinity
let scrollTimer = 0
let savedView = ''
const detail = get('options') as HTMLDialogElement
const mapping = get('mapping') as HTMLDetailsElement
const example = mapping.querySelector('details')!

function saveView() {
  clearTimeout(scrollTimer)
  scrollTimer=0
  if (!restored || !lastWorkspace || typeof orca==='undefined') return
  const view:PanelView = {
    version:1, query:search.value, filter, folded:[...folded], collapsed:[...collapsed??[]],
    selected, detail:detail.open && !get('choose').hidden, mapping:mapping.open, example:example.open,
    x:scrollX, y:scrollY, log:get('log').scrollTop, offsets:[...offsets]
  }
  const key=JSON.stringify(view)
  if (key===savedView) return
  savedView=key
  const workspaceId=lastWorkspace
  void orca.plugin.request('monitor.view',{workspaceId,view}).catch(()=>{
    if (workspaceId===lastWorkspace && savedView===key) {
      savedView=''
      get('notice').textContent='화면 위치를 저장하지 못했습니다.'
    }
  })
}

function restoreView(view:PanelView|null) {
  collapsed=new Set(view?.collapsed??data.preferences?.collapsed)
  if (view) {
    get('tree').replaceChildren()
    search.value=view.query
    filter=view.filter
    view.folded.forEach(t=>folded.add(t))
    view.offsets.forEach(([id,y])=>offsets.set(id,y))
    mapping.open=view.mapping
    example.open=view.example
    selected=view.selected
  }
  rendered=''
  draw()
  if (view) {
    const bot=board(data,map,Date.now(),openedAt).find(c=>c.id===selected)
    if (view.detail && bot) options(bot)
    get('log').scrollTop=view.log
    window.scrollTo(view.x,view.y)
  }
  restored=true
  restoredAt=performance.now()
}
type Card = ReturnType<typeof board>[number]

const phases = { waiting:'수신 · 회신 대기', ordered:'지시 전달', started:'작업 시작', progress:'진행 확인', replied:'회신', stopped:'중지', error:'오류' }
const recorded = new Set<string>()
function describe(c: Card) {
  if (c.assignment) return '배정 진행 중 · '+c.activeCount+'건'
  if (c.dispatch) return phases[c.dispatch.status] + (c.moving || c.dispatch.status==='replied'?'':' · 선 정지')
  if (!c.flow) return '배정 미확인'
  if (!c.moving) return '연결 정지'
  return c.flow.direction === 'reply' ? '회신' : '지시'
}

function record(cards: Card[]) {
  for (const id of previous.keys()) {
    if (!cards.some(c => c.id === id)) previous.delete(id)
  }
  for (const c of cards) {
    const key = [c.state,c.flow?.taskId,c.source?.id,describe(c)].join('|')
    if (previous.get(c.id) === key) continue
    const action = previous.has(c.id) ? '상태 변경' : '최초 확인'
    previous.set(c.id,key)
    const log = get('log')
    log.insertAdjacentHTML('afterbegin', `<p class="${c.state}"><time>${time()}</time><b class="historyDetail">${escapeText(c.name)}</b>
      <small>${action} · ${labels[c.state]} · ${describe(c)}<br>${escapeText(c.id)}</small></p>`)
    if (log.childElementCount > 80) log.lastElementChild!.remove()
  }
}

function workerList(c:Card) {
  if (!c.workers.length) return ''
  const labels = c.workers.map(w=>w.label)
  return `<ul class="workers" aria-label="진행 워커">${c.workers.map(({dispatchId,label,model})=>{
    const id = escapeText(dispatchId).replaceAll('"','&quot;')
    const name = labels.indexOf(label)===labels.lastIndexOf(label) ? label : label+' · '+dispatchId
    return `<li data-worker-id="${id}" title="${id}"><b>${escapeText(name)}</b> · 진행 중
      ${model?.value?`<small>${model.source} · ${escapeText(model.value)}</small>`:''}</li>`
  }).join('')}</ul>`
}

function card(c: Card, leader=false) {
  const values = new Set(c.modelRows.map(row=>row.value))
  const details = c.modelRows.map(row=>row.source+' · '+row.value).join('\n') || '미확인'
  const modelLabel = escapeText(details).replaceAll('"','&quot;')
  const expanded = !(collapsed?.has(c.id)??data.preferences?.collapsed?.includes(c.id))
  const at = c.dispatch ? new Date(c.dispatch.at).toTimeString().slice(0,8) : ''
  const label = c.dispatch?.status==='replied' ? '회신 '+at : describe(c)
  return `<article class="${c.state} ${leader?'leader':''} ${c.moving?'inflight':''}" data-bot="${c.id}">
    <div class="row"><b>${escapeText(c.name)}</b>
    <button class="options" aria-label="${escapeText(c.name).replaceAll('"','&quot;')} 설정">⋯</button>
    <span class="badge">${labels[c.state]}</span></div>
    ${leader?'<small>'+(data.preferences?.leader===c.id?'총괄':'총괄 후보')+' · '+escapeText(c.team)+'</small>':''}
    <small>${c.moving?'<b>'+label+'</b>':label}</small>
    <div class="model" role="group" title="${modelLabel}" aria-label="${modelLabel}"><span>${escapeText(c.modelRows[0]?.value ?? '미확인')}</span>${values.size>1?`<span> +${values.size-1}</span>`:''}</div>
    ${workerList(c)}
    <button class="toggle" type="button" aria-controls="messages-${c.id}" aria-expanded="${expanded}" aria-label="${escapeText(c.name).replaceAll('"','&quot;')} 메시지 ${expanded?'접기':'펼치기'}">메시지 ${expanded?'접기 ▴':'펼치기 ▾'}</button>
    <div class="messages" id="messages-${c.id}" ${expanded?'':'hidden'} tabindex="0" role="region" aria-label="${escapeText(c.name).replaceAll('"','&quot;')} 최근 업무 메시지">${c.messages?.map(m=>
      "<p><small>"+escapeText(m.kind.replace("최근 답변","미리보기"))+" · "+new Date(m.at).toLocaleString("ko-KR")+"</small>"+escapeText(m.text)+"</p>"
    ).join("") || (c.messages?"최근 답변 없음":"답변 조회 불가")}</div></article>`
}

function draw() {
  const now = Date.now()
  const cards = board(data,map,now,openedAt)
  const status =
    `봇 CLI ${data.bots ? data.bots.length+'개':'미확인'} · SDK ${data.sessions && now-data.at<12000 ? '세션 ID '+data.sessions.length+'개':'미확인'} · ${map?'사용자 매핑 · ':''}자동 대조 ${cards.filter(c=>c.automatic).length}/${data.bridge?.homes.length??0} · 배정 진행 ${cards.reduce((n,c)=>n+c.activeCount,0)}개 · Orca 메일 ${data.bridge?.live?'연결':'미확인'} · 이벤트 ${data.bridge?.events.length??'미확인'}`
  if (get('origin').textContent !== status) get('origin').textContent = status
  const query = search.value.trim().toLowerCase()
  const signature = JSON.stringify([cards,query,filter,status,data.bridge?.events,data.preferences])
  if (dragging) return
  if (rendered === signature) return
  rendered = signature
  get('workerCount').textContent = String(cards.reduce((n,c)=>n+c.workers.length,0))
  record(cards)
  for (const e of data.bridge?.events ?? []) {
    const key = e.requestId+'|'+e.status+'|'+e.at
    if (recorded.has(key)) continue
    recorded.add(key)
    const name = (id:string) => escapeText(data.bots?.find(b=>b.id===id)?.name ?? id)
    const log = get('log')
    log.insertAdjacentHTML('afterbegin', `<p><time>${new Date(e.at).toTimeString().slice(0,8)}</time>
      <b>${phases[e.status]}</b><small>${name(e.from)} → ${name(e.to)}<br>${e.source==='inbox'?'Orca 메일':e.source==='receipt'?'CLI 발송 결과':e.source==='signal'?'명시 신호':'수동 입력'} · ${escapeText(e.requestId)}</small></p>`)
    if (log.childElementCount > 80) log.lastElementChild!.remove()
  }
  const focusedFilter = get('totals').querySelector('button:focus')?.className
  get('totals').innerHTML = Object.entries({all:'전체 봇',...labels,working:'실행 중 봇'}).map(([state,label]) =>
    `<button class="${state}" aria-pressed="${filter === state}">${label}<strong>${cards.filter(c=>state==='all'||c.state===state).length}</strong></button>`).join('')
  if (focusedFilter) get('totals').querySelector<HTMLElement>('.'+focusedFilter)?.focus({preventScroll:true})
  get('totals').querySelectorAll('button').forEach(b => b.onclick = () => {
    filter = b.className === filter ? 'all' : b.className
    draw()
    saveView()
  })
  const matches = cards.filter(c => (filter === 'all' || filter === c.state) &&
    [c.team,c.name,c.id].some(s => s.toLowerCase().includes(query)))
  // 실행을 마친 지시자도 진행 중인 배정의 출발점으로만 표시한다.
  const senders = new Set(filter==='working' ? matches.flatMap(c=>c.assignment
    ? c.connections.filter(link=>link.moving).map(link=>link.from) : []) : [])
  const visible = senders.size ? cards.filter(c=>matches.includes(c) || senders.has(c.id)) : matches
  const extra = visible.length-matches.length
  get('count').textContent = matches.length+' / '+cards.length+(extra?' · 지시자 '+extra+'명 별도 표시':'')
  const {leader,candidate} = leaderOf(cards,data.preferences?.leader)
  const head = leader ?? candidate
  const rest = visible.filter(c=>c!==head)
  const teams = [...new Set([...(data.preferences?.groups??[]),...rest.map(c=>c.team),'미분류'])]
    .filter(t=>!(query || filter!=='all') || rest.some(c=>c.team===t))
    .sort((a,b)=>Number(a==='미분류')-Number(b==='미분류'))
  const tree = get('tree')
  const top = head && (visible.includes(head) || (filter==='all' && rest.some(c=>c.source?.id===head.id))) ? card(head,true) : ''
  const focused = tree.querySelector<HTMLElement>('.toggle:focus,.messages:focus')
  const botId = focused?.parentElement?.dataset.bot
  tree.querySelectorAll<HTMLElement>('.messages').forEach(el=>{
    if (el.clientHeight) offsets.set(el.parentElement!.dataset.bot!,el.scrollTop)
  })
  for (const id of offsets.keys()) if (!previous.has(id)) offsets.delete(id)
  tree.innerHTML = '<svg aria-hidden="true"></svg>' + (top + teams.map(team => {
    const rows = rest.filter(c=>c.team===team)
    const custom = data.preferences?.groups.includes(team)
    const tools = custom?'<button class="rename">이름 변경</button><button class="remove">삭제</button>':''
    return `<details class="group" ${folded.has(team)?'':'open'}><summary>${escapeText(team)} <small>${rows.length} · ${custom?'저장한 팀':rows[0]?.teamSource??'미분류'}</small>${tools}</summary>
       <div class="grid">${rows.map(c=>card(c)).join('') || '<small class="drop">여기로 봇을 옮기세요</small>'}</div></details>`
  }).join('') || `<p>${!data.bots?'봇 명단을 확인할 수 없습니다.':cards.length?'검색 조건에 맞는 봇이 없습니다.':'등록된 봇이 없습니다.'}</p>`)
  const groups = Array.from(tree.querySelectorAll<HTMLDetailsElement>('.group'))
  tree.querySelectorAll<HTMLElement>('.messages').forEach(el=>{
    el.scrollTop=offsets.get(el.parentElement!.dataset.bot!)??0
  })
  bindLayout(tree,groups,teams,cards)
  tree.querySelectorAll('article').forEach(el=>el.classList.toggle('selected',el.dataset.bot===selected))
  if (focused && botId) tree.querySelector<HTMLElement>('[data-bot="'+botId+'"] .'+focused.className)?.focus({preventScroll:true})
  renderRoutes(cards)
  const foldTitle = () => get('fold').textContent = groups.some(g=>g.open)?'모두 접기':'모두 펼치기'
  groups.forEach((g,i) => g.ontoggle = () => {
    if (!g.isConnected) return
    if (g.open) folded.delete(teams[i])
    else folded.add(teams[i])
    foldTitle()
    saveView()
  })
  get('fold').onclick = () => {
    const open = !groups.some(g=>g.open)
    groups.forEach(g=>g.open=open)
  }
  foldTitle()
}

function clearBoard() {
  restored=false
  savedView=selected=dragging=''
  collapsed=undefined
  clearTimeout(scrollTimer)
  scrollTimer=0
  offsets.clear()
  detail.close()
  settingsDialog.close()
  mapping.open=example.open=false
  get('tree').replaceChildren()
  get('notice').textContent=''
  window.scrollTo(0,0)
  map = null
  previous.clear()
  recorded.clear()
  folded.clear()
  search.value = editor.value = get('log').textContent = get('message').textContent = ''
  filter = 'all'
  rendered = ''
}

const listFailure = '명단 조회 실패 · 마지막 배정 유지'
function applySnapshot(snapshot:Snapshot) {
  if (snapshot.workspaceId !== lastWorkspace) {
    clearBoard()
    data = empty()
    lastWorkspace = snapshot.workspaceId
  }
  if (!snapshot.bots && data.bots) {
    data.sessions = null
    data.at = 0
    get('notice').textContent = listFailure
  } else {
    if (get('notice').textContent===listFailure) get('notice').textContent = ''
    if (!snapshot.preferences && data.preferences) snapshot.preferences = data.preferences
    data = snapshot
  }
  get('sessions').textContent = JSON.stringify({workspaceId:data.workspaceId,sessions:data.sessions}, null,2)
  draw()
}

let reading = false
let pending = false
let suspended = false
let hidden = false
let session = 0
let timer = 0
let readUpdates = false
let workspace: string | undefined
async function refresh() {
  if (typeof orca==='undefined' || suspended || hidden) return
  if (reading) {
    pending = true
    return
  }
  clearTimeout(timer)
  timer = 0
  reading = true
  const current = session
  const revision = generation
  const plugin = orca.plugin
  try {
    if (readUpdates) {
      readUpdates = false
      void updates('read')
    }
    let snapshot: Snapshot
    try {
      snapshot = await plugin.request('monitor.snapshot')
    } catch {
      snapshot = {...empty(),workspaceId:lastWorkspace}
    }
    if (current!==session || revision!==generation || typeof orca==='undefined' || orca.plugin!==plugin) return
    if (workspace!==undefined && snapshot.workspaceId!==workspace) return
    if (snapshot.workerSince && data.workerSince && snapshot.workerSince<data.workerSince) return
    if (snapshot.workspaceId && snapshot.bots && (!restored || lastWorkspace!==snapshot.workspaceId)) {
      const view=await plugin.request('monitor.view',{workspaceId:snapshot.workspaceId}).catch(()=>null)
      if (current!==session || revision!==generation || (workspace!==undefined && snapshot.workspaceId!==workspace)) return
      applySnapshot(snapshot)
      restoreView(view)
    } else applySnapshot(snapshot)
  } finally {
    // 이전 패널의 응답이 복귀 후 시작한 조회를 해제하지 않도록 한다.
    if (current===session) {
      reading = false
      if (pending) {
        pending = false
        void refresh()
      }
    }
  }
}

get('template').onclick = () => {
  editor.value = JSON.stringify({workspaceId:data.workspaceId,
    bots:data.bots?.map(({id})=>({id,team:'미분류'})),flows:[]},null,2)
}
get('apply').onclick = () => {
  try {
    map = parseMap(editor.value,data)
    get('message').textContent = '적용됨 · 세션과 실행 조건이 일치하지 않으면 연결 정지'
  } catch {
    map = null
    get('message').textContent = '매핑을 해제했습니다. 작업공간, 필드, 중복 ID와 시각을 확인하세요.'
  }
  draw()
}
get('refresh').onclick = refresh
search.oninput = () => { draw(); saveView() }
mapping.ontoggle=example.ontoggle=()=>saveView()
detail.onclose=()=>saveView()
document.addEventListener('scroll',event=>{
  if (!restored || suspended) return
  const el=event.target
  if (el instanceof HTMLElement && el.matches('.messages') && el.clientHeight) offsets.set(el.parentElement!.dataset.bot!,el.scrollTop)
  else if (el!==document && el!==get('log')) return
  if (!scrollTimer) {
    saveView()
    scrollTimer=window.setTimeout(saveView,100)
  }
},true)
if (typeof orca !== 'undefined') {
  orca.on?.('workspace.changed',({context})=>{
    const next = context?.workspaceId ?? ''
    const previousWorkspace = workspace ?? lastWorkspace
    workspace = next
    if (!previousWorkspace || next===previousWorkspace) return
    generation++
    applySnapshot({...empty(),workspaceId:next})
    refresh()
  })
  orca.plugin.on('monitor.invalidate', () => {
    if (suspended || hidden) return
    readUpdates = settingsDialog.open
    if (reading) pending = true
    else if (!timer) timer = window.setTimeout(refresh,180)
  })
  window.addEventListener('pagehide',()=>{
    saveView()
    suspended = true
    session++
    updateRequest++
    clearTimeout(timer)
    timer = 0
    reading = pending = false
  })
  window.addEventListener('pageshow',()=>{
    if (!suspended) return
    suspended = false
    if (workspace!==undefined && workspace!==lastWorkspace) applySnapshot({...empty(),workspaceId:workspace})
    refresh()
  })
  // 사이드바의 숨김은 문서 가시성 이벤트 없이 프레임 크기만 바뀔 수도 있다.
  const visibility = () => {
    const next=document.hidden || !document.documentElement.clientWidth
    if (next && !hidden) {
      saveView()
      clearTimeout(timer)
      timer=0
    }
    hidden=next
    if (!hidden && !reading) refresh()
  }
  // 새 프레임이 첫 조회 직후 포커스를 받더라도 동일한 조회를 반복하지 않는다.
  window.addEventListener('blur',()=>{restoredAt=-Infinity})
  window.addEventListener('focus',()=>{
    if (hidden || !data.at || performance.now()-restoredAt>500) visibility()
  })
  document.addEventListener('visibilitychange',visibility)
  new ResizeObserver(()=>{if (hidden!==(!document.documentElement.clientWidth || document.hidden)) visibility()}).observe(document.documentElement)
  visibility()
  // 주기 호출은 건너뛰고 변경 알림과 수동 요청만 후속 한 번으로 합친다.
  setInterval(()=>{
    if (!hidden && !reading) refresh()
  },5000)
}
setInterval(() => {
  if (suspended || document.hidden || !document.documentElement.clientWidth) return
  get('clock').textContent = String(Date.now())
  draw()
},500)
draw()

async function persist(change:PreferenceChange) {
  if (typeof orca==='undefined' || suspended) return
  const current = session
  const owner = lastWorkspace
  const plugin = orca.plugin
  const prefs = await plugin.request('monitor.configure',change)
  if (current!==session || owner!==lastWorkspace || typeof orca==='undefined' || orca.plugin!==plugin) return
  generation++
  data.preferences = prefs
  get('notice').textContent = '이 기기에 저장했습니다.'
  draw()
}

function options(c?:Card,group='',remove=false) {
  const dialog = get('options') as HTMLDialogElement
  const team = get('team') as HTMLSelectElement
  const name = get('name') as HTMLInputElement
  const chief = get('chief') as HTMLInputElement
  get('problem').textContent = ''
  get('caption').textContent = c?.name ?? (remove?group+' 삭제 · 봇은 미분류로 이동':group?'팀 이름 변경':'팀 추가')
  get('choose').hidden = get('move').hidden = !c
  get('edit').hidden = !!c || remove
  get('save').textContent = remove?'삭제':'저장'
  name.value = group
  const assigned = !!c && data.preferences?.leader===c.id
  chief.checked = assigned
  team.replaceChildren(new Option('미분류',''))
  for (const g of data.preferences?.groups??[]) team.add(new Option(g,g))
  team.value = data.preferences?.teams.find(t=>t.id===c?.id)?.team ?? ''
  const initial = team.value
  get('cancel').onclick = ()=>{dialog.close();saveView()}
  dialog.querySelector('form')!.onsubmit = async event=>{
    event.preventDefault()
    const save = get('save') as HTMLButtonElement
    save.disabled = true
    try {
      if (c) {
        if (initial!==team.value && assigned!==chief.checked) await persist({id:c.id,team:team.value,leader:chief.checked})
        else if (initial!==team.value) await persist({id:c.id,team:team.value})
        else if (assigned!==chief.checked) await persist({id:c.id,leader:chief.checked})
      } else {
        if (!remove && !name.value.trim()) throw Error()
        await persist({group,name:remove?'':name.value.trim()})
      }
      dialog.close()
      saveView()
    } catch {
      get('problem').textContent = '저장 실패 · 팀 이름 중복과 저장 권한을 확인하세요.'
    } finally { save.disabled=false }
  }
  dialog.showModal()
  if (c) { selected=c.id; saveView() }
  if (!c && !remove) name.focus()
}

function bindLayout(tree:HTMLElement,groups:HTMLDetailsElement[],teams:string[],cards:Card[]) {
  get('add').onclick = ()=>options()
  function clearHighlight() {
    tree.querySelectorAll('.target,.before,.after').forEach(el=>el.classList.remove('target','before','after'))
  }
  tree.querySelectorAll('article').forEach(el=>{
    const c = cards.find(row=>row.id===el.dataset.bot)!
    const button = el.querySelector<HTMLButtonElement>('.options')!
    const toggle = el.querySelector<HTMLButtonElement>('.toggle')!
    el.onpointerdown = e=>{el.draggable=!(e.target as Element).closest('button,.messages,.model')}
    toggle.onclick = async e=>{
      e.stopPropagation()
      if (collapsed) {
        if (collapsed.has(c.id)) collapsed.delete(c.id)
        else collapsed.add(c.id)
        rendered=''
        draw()
        saveView()
        return
      }
      toggle.setAttribute('aria-busy','true')
      if (toggle.dataset.saving) return
      toggle.dataset.saving='1'
      try {
        await persist({id:c.id,collapsed:toggle.getAttribute('aria-expanded')==='true'})
      } catch {
        get('notice').textContent='메시지 표시 설정을 저장하지 못했습니다.'
      } finally {
        toggle.removeAttribute('aria-busy')
        delete toggle.dataset.saving
      }
    }
    el.tabIndex = 0
    el.onclick=()=>{
      selected=c.id
      tree.querySelectorAll('article').forEach(row=>row.classList.toggle('selected',row===el))
      saveView()
    }
    button.onclick = ()=>options(c)
    el.oncontextmenu = e=>{e.preventDefault();options(c)}
    el.onkeydown = e=>{
      if (e.key==='ContextMenu' || (e.shiftKey && e.key==='F10')) {e.preventDefault();options(c)}
    }
    el.draggable = true
    el.ondragstart = e=>{
      dragging = c.id
      e.dataTransfer!.effectAllowed='move'
      e.dataTransfer!.setData('text/plain',c.id)
    }
    el.ondragend = ()=>{dragging='';clearHighlight();draw()}
  })
  groups.forEach((g,i)=>{
    const group = teams[i]
    const custom = data.preferences?.groups.includes(group)
    if (custom) {
      g.querySelector<HTMLButtonElement>('.rename')!.onclick = e=>{e.preventDefault();options(undefined,group)}
      g.querySelector<HTMLButtonElement>('.remove')!.onclick = e=>{e.preventDefault();options(undefined,group,true)}
    }
    if (!custom && group!=='미분류') return
    const team = custom ? group : ''
    function target(e:DragEvent) {
      const el = (e.target as Element).closest('article')
      if (!el) return {}
      const box = el.getBoundingClientRect()
      const after = e.clientX>box.left+box.width/2
      return {el,after,before:(after?(el.nextElementSibling as HTMLElement|null):el)?.dataset.bot}
    }
    g.ondragover = e=>{
      if (!dragging) return
      e.preventDefault()
      clearHighlight()
      g.classList.add('target')
      const {el,after}=target(e)
      if (el) el.classList.add(after?'after':'before')
    }
    g.ondragleave = e=>{if(!g.contains(e.relatedTarget as Node|null)) clearHighlight()}
    g.ondrop = e=>{
      if (!dragging) return
      e.preventDefault()
      clearHighlight()
      const id=dragging
      dragging=''
      const {el,before}=target(e)
      if (el?.dataset.bot===id || before===id) return
      persist(before?{id,team,before}:{id,team}).catch(()=>{
        get('notice').textContent='이동을 저장하지 못했습니다. 기존 배치를 유지합니다.'
      })
    }
  })
}
