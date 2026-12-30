import { isDeepStrictEqual } from 'node:util'
import { modelSettings, previews, query, readBots, redact } from './roster.mjs'

function unique(rows,key,same) {
  const map = new Map()
  for (const row of rows) {
    const id = key(row)
    if (!id || (map.has(id) && same?.(map.get(id),row))) continue
    map.set(id,map.has(id)?null:row)
  }
  return map
}

// 같은 배정의 동일한 사본만 합치고 소유권이나 상태가 충돌하면 제외한다.
function dispatches(rows) {
  return [...unique(rows,w=>w.dispatchId,isDeepStrictEqual).values()].filter(Boolean)
}

const observed = new Map()

function workerModels(settings) {
  const runtime = modelSettings(settings?.runtime)
  const configured = modelSettings(settings?.configured)
  if (runtime || configured) return {...(runtime && {runtime}),...(configured && {configured})}
}

// 살아 있는 터미널과 진행 중인 배정은 다르다. 현재 소유자와 실제 배정을 모두 확인한다.
export async function readWorkers(run=query) {
  const list = await run(['orchestration','worker-list','--terminal-state','active','--full']).catch(()=>null)
  if (!list?.ok || !Array.isArray(list.result?.workers)) return []
  const queue = dispatches(list.result.workers).filter(w=>{
    const p = w?.projection
    return w && /^ctx_[\w-]+$/.test(w.dispatchId) && /^task_[\w-]+$/.test(w.taskId) && /^run_[\w-]+$/.test(w.runId) &&
      w.terminalState==='active' && w.workerState==='ready' && w.dispatchStatus==='dispatched' &&
      w.resource?.ownerDispatchId===w.dispatchId && w.resource.ownershipState==='owned' &&
      p?.dispatchId===w.dispatchId && p.taskId===w.taskId && p.runId===w.runId &&
      p.outcome==='in_progress' && p.stage?.activity==='working' && p.liveness?.verdict==='live'
  })
  const links = []
  async function next() {
    while (queue.length) {
      const w = queue.shift()
      const detail = await run(['orchestration','dispatch-show','--task',w.taskId]).catch(()=>null)
      const d = detail?.ok && detail.result?.dispatch
      if (!d || d.id!==w.dispatchId || d.task_id!==w.taskId || d.run_id!==w.runId ||
          d.status!=='dispatched' || d.completed_at!==null || d.capability_revoked_at!==null ||
          !w.agentTerminalHandle || d.assignee_handle!==w.agentTerminalHandle ||
          !d.creator_orca_session_id || !d.assignee_orca_session_id ||
          d.creator_orca_session_id===d.assignee_orca_session_id) continue
      const link = {dispatchId:d.id,creatorSessionId:d.creator_orca_session_id,assigneeSessionId:d.assignee_orca_session_id}
      if (typeof d.for_message_id==='string' && /^msg_[\w-]+$/.test(d.for_message_id)) {
        link.requestId = d.for_message_id
        link.runId = d.run_id
      }
      // 재사용된 터미널이나 종료된 배정의 설정이 현재 실행에 붙지 않게 한다.
      const info = await run(['orchestration','worker-show','--dispatch',d.id]).catch(()=>null)
      const current = info?.ok && info.result
      if (current?.dispatchId===d.id && current.taskId===w.taskId && current.runId===w.runId &&
          current.terminal===w.agentTerminalHandle && current.state==='ready' &&
          current.terminalState==='active' && current.activity==='working' && current.liveness==='live') {
        const settings = workerModels(current.settings ?? current.workerSettings)
        if (settings) link.workerSettings = settings
      }
      links.push(link)
    }
  }
  await Promise.all(Array.from({length:4},next))
  return links.sort((a,b)=>a.dispatchId.localeCompare(b.dispatchId))
}

export async function readActivity(bots,receipts=[]) {
  const inbox = query(['orchestration','inbox','--full','--limit','300']).catch(()=>null)
  const agents = query(['agent','list']).catch(()=>null)
  const workers = readWorkers().catch(()=>[])
  const chats = new Map()
  const queue = bots.slice()
  async function next() {
    while (queue.length) {
      const bot = queue.shift()
      if (!/^[a-z0-9][\w:-]{0,127}$/i.test(bot.id)) continue
      const result = await query(['bot','chats','--bot',bot.id]).catch(()=>null)
      if (result?.ok && result.result?.bot===bot.name && Array.isArray(result.result.chats))
        chats.set(bot.id,result.result.chats)
    }
  }
  await Promise.all(Array.from({length:4},next))
  const confirmed = await readBots()
  const [mail,list,links] = await Promise.all([inbox,agents,workers])
  return activity(bots,confirmed,chats,list?.ok?list.result.agents:[],mail?.ok?mail.result.messages:null,Date.now(),observed,receipts,links)
}

/** @returns {Required<Omit<import('../types/model').Bridge,'homes'>>} */
export function activity(bots,confirmed,chats,agents,mail,now=Date.now(),turns=new Map(),receipts=[],workers=[]) {
  const before = unique(bots,b=>b.name), after = unique(confirmed,b=>b.name)
  const sessions = unique(agents,a=>a.orcaSessionId)
  const all = []
  for (const bot of bots) {
    delete bot.runningModel
    delete bot.runningEffort
    delete bot.chatState
    delete bot.liveRuns
    delete bot.activeWorkers
    delete bot.messages
    if (before.get(bot.name)!==bot || after.get(bot.name)?.id!==bot.id || !chats.has(bot.id)) continue
    bot.messages = []
    for (const chat of chats.get(bot.id)) {
      if (chat.closed!==false || typeof chat.id!=='string' || !/^[\w:-]{1,128}$/.test(chat.id) || chat.id.startsWith('bot-group-member-') ||
          (chat.botId && chat.botId!==bot.id)) continue
      all.push({bot,chat,session:sessions.get(chat.id)})
    }
  }
  const handles = unique(all,r=>'orca_session_id:'+r.chat.id)
  const isWorking = session=>session?.state==='working' &&
    (session.mainAgentState==null || session.mainAgentState==='working')
  for (const row of handles.values()) {
    if (!row) continue
    const {bot,chat,session} = row
    for (const preview of previews({ok:true,result:{bot:bot.name,chats:[chat]}},bot))
      bot.messages.push({...preview,kind:preview.kind.replace('최근 답변','최근 답변 미리보기')})
    if (isWorking(session) && chat.lastTurn?.state==='open' &&
        Number.isSafeInteger(chat.lastTurn.at) && chat.lastTurn.at>0 && chat.lastTurn.at<=now) {
      bot.liveRuns ??= []
      const runtime = modelSettings(chat.lastTurn) ?? modelSettings(session)
      bot.liveRuns.push({kind:'chat',id:chat.id,home:chat.home===true,...(runtime && {runtime})})
    }
    if (!chat.home || all.filter(r=>r.bot===bot && r.chat.home).length!==1) continue
    if (['waiting','blocked','error','done'].includes(session?.state))
      bot.chatState = session.state==='done' && chat.lastTurn?.outcome==='failure'?'error':session.state
  }
  // 소유 채팅이 종료되어도 해당 세션이 직접 시작한 워커는 별도로 실행될 수 있다.
  const links = dispatches(workers)
  const assignees = unique(links,w=>w.assigneeSessionId)
  const delegated = new Map()
  for (const link of links) {
    if (typeof link.dispatchId!=='string' || !/^ctx_[\w-]+$/.test(link.dispatchId) ||
        assignees.get(link.assigneeSessionId)!==link ||
        handles.has('orca_session_id:'+link.assigneeSessionId) ||
        !isWorking(sessions.get(link.assigneeSessionId))) continue
    const owner = handles.get('orca_session_id:'+link.creatorSessionId)
    if (!owner) continue
    owner.bot.liveRuns ??= []
    owner.bot.liveRuns.push({kind:'worker',id:link.dispatchId,...workerModels(link.workerSettings)})
    // 자유 입력인 작업 지시와 진행 메모 대신 공식 배정 식별자만 표시한다.
    owner.bot.activeWorkers ??= []
    owner.bot.activeWorkers.push({dispatchId:link.dispatchId,label:'워커 '+link.dispatchId.slice(4).slice(-6)})
    if (!/^msg_[\w-]+$/.test(link.requestId) || !/^run_[\w-]+$/.test(link.runId)) continue
    const prior = delegated.get(link.requestId)
    if (prior === undefined) delegated.set(link.requestId,{owner,runId:link.runId})
    else if (prior?.owner!==owner || prior.runId!==link.runId) delegated.set(link.requestId,null)
  }
  for (const bot of bots) {
    if (!bot.liveRuns?.length) continue
    bot.chatState = 'working'
    // 위임 워커는 독립된 모델을 쓰므로 봇의 실행 모델 후보에서 제외한다.
    const direct = bot.liveRuns.filter(r=>r.kind==='chat' && r.runtime)
    const selected = (direct.find(r=>r.home) ?? direct[0])?.runtime
    if (selected?.model) bot.runningModel = selected.model
    if (selected?.effort) bot.runningEffort = selected.effort
  }

  // Run 주소는 검증된 회신 또는 원본 요청 ID가 일치하는 위임으로만 자동 연결한다.
  const runs = new Map(), requests = new Map()
  function bind(address,row) {
    if (!/^run:run_[\w-]+$/.test(address)) return
    runs.set(address,runs.has(address) && runs.get(address)!==row?null:row)
  }
  const rows = Array.isArray(mail)?mail.slice().sort((a,b)=>a.sequence-b.sequence):[]
  const seenIds = new Set()
  for (const m of rows) {
    const sender = handles.get(m.from_handle)
    const at = Date.parse(m.created_at)
    if (!sender || !/^msg_[\w-]+$/.test(m.id) || !(at>0 && at<=now)) continue
    if (seenIds.has(m.id)) continue
    seenIds.add(m.id)
    let payload
    try { payload = typeof m.payload==='string'?JSON.parse(m.payload):m.payload } catch { continue }
    if (['question','handoff'].includes(m.type) && payload?.botRequest?.from===sender.bot.name) {
      requests.set(m.id,{sender,m,at})
      continue
    }
    const request = requests.get(m.thread_id)
    if (!request || m.type!=='status' || at<request.at || sender.bot===request.sender.bot ||
        payload?.requestId!==m.thread_id || payload?.botAnswer?.from!==sender.bot.name ||
        (m.to_handle!==request.m.from_handle && !m.to_handle?.startsWith('run:')) ||
        (request.m.to_handle!==m.from_handle && !request.m.to_handle?.startsWith('run:'))) continue
    bind(request.m.to_handle,sender)
    bind(m.to_handle,request.sender)
    request.answer = {sender,at}
    const text = redact(m.body)
    if (text) sender.bot.messages.push({at,text,kind:'업무 회신 미리보기'})
  }
  for (const bot of bots) {
    if (bot.messages) bot.messages = bot.messages.sort((a,b)=>b.at-a.at)
      .filter((m,i,list)=>list.findIndex(other=>other.text===m.text)===i).slice(0,3)
  }
  const events = [], pending = []
  if (Array.isArray(mail)) {
    const present = new Set(rows.map(m=>m.id))
    for (const id of turns.keys()) if (!present.has(id)) turns.delete(id)
  }
  const candidates = []
  for (const {m} of requests.values()) {
    const link = delegated.get(m.id)
    if (link && m.to_handle==='run:'+link.runId && (!m.run_id || m.run_id===link.runId))
      bind(m.to_handle,link.owner)
  }
  for (const {sender,m,at,answer} of requests.values()) {
    // 첫 연락으로 아직 Run의 회신 이력이 없다면 발송 시 확인한 홈 대상을 사용한다.
    const receipt = receipts.find(e=>e.source==='receipt' && e.requestId===m.id && e.from===sender.bot.id)
    const home = receipt && all.filter(r=>r.bot.id===receipt.to && r.chat.home &&
      (!receipt.chatId || receipt.chatId===r.chat.id))
    const previous = turns.get(m.id)
    const pinned = previous && previous.address===m.to_handle && handles.get('orca_session_id:'+previous.chatId)
    const fallback = /^run:run_[\w-]+$/.test(m.to_handle) && home?.length===1
      ? handles.get('orca_session_id:'+home[0].chat.id) : null
    const target = handles.get(m.to_handle) ?? (runs.has(m.to_handle)?runs.get(m.to_handle):pinned || fallback)
    if (!target || target.bot===sender.bot || (answer && answer.sender!==target) ||
        (receipt && (target.bot.id!==receipt.to || (receipt.chatId && target.chat.id!==receipt.chatId)))) continue
    const from = sender.bot.id, to = target.bot.id
    const order = {source:'inbox',from,to,requestId:m.id,status:'ordered',at}
    const delivered = Date.parse(m.delivered_at)
    const turn = target.chat.lastTurn
    const working = isWorking(target.session)
    const handled = m.read===1 && delivered>=at && delivered<=now
    const current = handled && Number.isSafeInteger(turn?.at) && turn.at>=delivered && turn.at<=now
    const settled = current && turn.state==='settled'
    const seen = previous ?? {chatId:target.chat.id,address:m.to_handle}
    turns.set(m.id,seen)
    if (seen.chatId!==target.chat.id || seen.address!==m.to_handle) continue
    if (answer) seen.replied = answer.at
    const link = delegated.get(m.id)
    const assigned = handled && link?.owner===target && (!m.run_id || m.run_id===link.runId) &&
      (m.to_handle==='run:'+link.runId || m.to_handle==='orca_session_id:'+target.chat.id)
    if (m.read===0 && turn?.state==='open') seen.prior = turn.at
    if (!seen.end && settled && (!seen.start || turn.at>=seen.start))
      seen.end = {outcome:seen.start?turn.outcome:undefined,at:turn.at}
    if (seen.start && turn?.state==='open' && seen.start!==turn.at) seen.changed = true
    // 최초 연결만 한 조회 주기로 제한한다. 동일 실행은 수신 후 경과 시간과 무관하게 유지한다.
    const delay = turn?.at-delivered
    const matches = current && turn.state==='open' && seen.prior!==turn.at && !seen.end && !seen.changed &&
      !seen.replied && (seen.start===turn.at || (!seen.delegated && delay<5000))
    if (assigned) seen.delegated = true
    candidates.push({target,order,seen,assigned,delivered,handled,working,matches})
  }
  const uniqueTurns = unique(candidates.filter(c=>c.matches),c=>c.target.chat.id)
  for (const candidate of candidates) {
    const {target,order,seen,assigned,delivered,handled,working,matches} = candidate
    const {from,to} = order
    events.push(order)
    const open = matches && working && (seen.start || uniqueTurns.get(target.chat.id)===candidate)
    if (open) seen.start = target.chat.lastTurn.at
    const started = {...order,status:'started',at:delivered}
    // 공식 회신은 같은 채팅이나 위임 워커가 아직 실행 중이어도 해당 요청을 종결한다.
    if (seen.replied) {
      events.push({...order,from:to,to:from,status:'replied',at:seen.replied})
    } else if (!assigned && !seen.changed && seen.end && ['failure','cancelled','interrupted','stopped'].includes(seen.end.outcome)) {
      events.push({...order,status:seen.end.outcome==='failure'?'error':'stopped',at:seen.end.at})
    } else if (assigned || open) {
      events.push(started)
      pending.push(started)
    } else if (handled) {
      events.push({...order,status:'waiting',at:delivered})
    }
  }
  return {live:Array.isArray(mail),events,pending}
}
