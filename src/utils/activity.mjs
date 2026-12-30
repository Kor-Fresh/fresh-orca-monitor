import { modelId, previews, query, readBots, redact } from './roster.mjs'

function unique(rows,key) {
  const map = new Map()
  for (const row of rows) {
    const id = key(row)
    if (id) map.set(id,map.has(id)?null:row)
  }
  return map
}

const observed = new Map()

export async function readActivity(bots,receipts=[]) {
  const inbox = query(['orchestration','inbox','--full','--limit','300']).catch(()=>null)
  const agents = query(['agent','list']).catch(()=>null)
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
  const mail = await inbox, list = await agents
  return activity(bots,confirmed,chats,list?.ok?list.result.agents:[],mail?.ok?mail.result.messages:null,Date.now(),observed,receipts)
}

export function activity(bots,confirmed,chats,agents,mail,now=Date.now(),turns=new Map(),receipts=[]) {
  const before = unique(bots,b=>b.name), after = unique(confirmed,b=>b.name)
  const sessions = unique(agents,a=>a.orcaSessionId)
  const all = []
  for (const bot of bots) {
    delete bot.runningModel
    delete bot.chatState
    delete bot.messages
    if (before.get(bot.name)!==bot || after.get(bot.name)?.id!==bot.id || !chats.has(bot.id)) continue
    bot.messages = []
    for (const chat of chats.get(bot.id)) {
      if (chat.closed!==false || !/^[\w:-]{1,128}$/.test(chat.id) || chat.id.startsWith('bot-group-member-') ||
          (chat.botId && chat.botId!==bot.id)) continue
      all.push({bot,chat,session:sessions.get(chat.id)})
    }
  }
  const handles = unique(all,r=>'orca_session_id:'+r.chat.id)
  for (const row of handles.values()) {
    if (!row) continue
    const {bot,chat,session} = row
    for (const preview of previews({ok:true,result:{bot:bot.name,chats:[chat]}},bot))
      bot.messages.push({...preview,kind:preview.kind.replace('최근 답변','최근 답변 미리보기')})
    if (!chat.home || all.filter(r=>r.bot===bot && r.chat.home).length!==1) continue
    if (session?.state==='working' && chat.lastTurn?.state==='open' &&
        Number.isSafeInteger(chat.lastTurn.at) && chat.lastTurn.at>0 && chat.lastTurn.at<=now) {
      const model = modelId(chat.lastTurn.model) ?? modelId(session.model)
      if (model) bot.runningModel = model
    }
    if (['working','waiting','blocked','error','done'].includes(session?.state))
      bot.chatState = session.state==='done' && chat.lastTurn?.outcome==='failure'?'error':session.state
  }

  // 주소가 Run인 메일은 같은 요청에 대한 공식 회신의 발신 세션으로만 연결한다.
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
  for (const {sender,m,at,answer} of requests.values()) {
    // 첫 연락으로 아직 Run의 회신 이력이 없다면 발송 시 확인한 홈 대상을 사용한다.
    const receipt = receipts.find(e=>e.source==='receipt' && e.requestId===m.id && e.from===sender.bot.id)
    const home = receipt && all.filter(r=>r.bot.id===receipt.to && r.chat.home &&
      (!receipt.chatId || receipt.chatId===r.chat.id))
    const target = handles.get(m.to_handle) ?? (runs.has(m.to_handle)?runs.get(m.to_handle):
      /^run:run_[\w-]+$/.test(m.to_handle) && home?.length===1?handles.get('orca_session_id:'+home[0].chat.id):null)
    if (!target || target.bot===sender.bot || (answer && answer.sender!==target) ||
        (receipt && (target.bot.id!==receipt.to || (receipt.chatId && target.chat.id!==receipt.chatId)))) continue
    const from = sender.bot.id, to = target.bot.id
    const order = {source:'inbox',from,to,requestId:m.id,status:'ordered',at}
    const delivered = Date.parse(m.delivered_at)
    const turn = target.chat.lastTurn
    const working = target.session?.state==='working'
    const handled = m.read===1 && delivered>=at && delivered<=now
    const current = handled && Number.isSafeInteger(turn?.at) && turn.at>=delivered && turn.at<=now
    const settled = current && turn.state==='settled'
    const seen = turns.get(m.id) ?? {chatId:target.chat.id}
    turns.set(m.id,seen)
    if (seen.chatId!==target.chat.id) continue
    if (m.read===0) {
      seen.unread = true
      if (turn?.state==='open') seen.prior = turn.at
    }
    if (!seen.end && settled && (!seen.start || turn.at>=seen.start))
      seen.end = {outcome:seen.start?turn.outcome:undefined,at:turn.at}
    if (seen.start && turn?.state==='open' && seen.start!==turn.at) seen.changed = true
    // 초 경계는 실제 미열람 전환 또는 발송 증표가 있을 때에만 한 초 더 허용한다.
    const delay = turn?.at-delivered
    const matches = current && turn.state==='open' && seen.prior!==turn.at && !seen.end && !seen.changed &&
      (seen.start===turn.at || delay<1000 || (delay<2000 && (seen.unread || receipt?.chatId)))
    candidates.push({target,order,seen,answer,delivered,handled,working,matches})
  }
  const uniqueTurns = unique(candidates.filter(c=>c.matches),c=>c.target.chat.id)
  for (const candidate of candidates) {
    const {target,order,seen,answer,delivered,handled,working,matches} = candidate
    const {from,to} = order
    events.push(order)
    const open = matches && working && (seen.start || uniqueTurns.get(target.chat.id)===candidate)
    if (open) seen.start = target.chat.lastTurn.at
    const started = {...order,status:'started',at:delivered}
    // 첫 회신이 접수 알림일 수 있다. 같은 실행이 계속되는 동안 종료로 단정하지 않는다.
    if (!seen.changed && seen.end && ['failure','cancelled','interrupted','stopped'].includes(seen.end.outcome)) {
      events.push({...order,status:seen.end.outcome==='failure'?'error':'stopped',at:seen.end.at})
    } else if (answer && !open) {
      events.push({...order,from:to,to:from,status:'replied',at:answer.at})
    } else if (open) {
      events.push(started)
      pending.push(started)
    } else if (handled) {
      events.push({...order,status:'waiting',at:delivered})
    }
  }
  return {live:Array.isArray(mail),events,pending}
}
