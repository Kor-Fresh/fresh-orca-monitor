import type { Bot, LiveRun, Mapping, Snapshot } from '../types/model'

export const labels = {
  working: '실행 중', waiting: '대기', blocked: '확인 필요', done: '종료',
  error: '오류', unknown: '미확인', paused: '중지'
}

export function parseMap(raw: string, data: Snapshot): Mapping {
  if (raw.length > 65536) throw Error()
  const m: Mapping = JSON.parse(raw)
  const keys = (obj: object, fields: string) => Object.keys(obj).every(k => fields.split(' ').includes(k))
  const id = (v: unknown) => typeof v === 'string' && /^[\w.:@-]{1,200}$/.test(v)
  if (!keys(m, 'workspaceId bots flows') || !data.workspaceId || m.workspaceId !== data.workspaceId ||
      !Array.isArray(m.bots) || !Array.isArray(m.flows)) throw Error()
  const ids = new Set<string>(), sessions = new Set<string>()
  for (const b of m.bots) {
    if (!keys(b, 'id team sessionId') || !data.bots?.some(r => r.id === b.id) ||
        ids.has(b.id) || typeof b.team !== 'string' || !b.team.trim() || b.team.length > 40 ||
        /[\u0000-\u001f]/.test(b.team)) throw Error()
    b.team = b.team.trim()
    ids.add(b.id)
    if (b.sessionId !== undefined) {
      if (!id(b.sessionId) || sessions.has(b.sessionId)) throw Error()
      sessions.add(b.sessionId)
    }
  }
  const targets = new Set<string>()
  for (const f of m.flows) {
    if (!keys(f, 'from to taskId sessionId since at direction') || !ids.has(f.from) ||
        f.from === f.to || !ids.has(f.to) || targets.has(f.to) || !id(f.taskId) || !id(f.sessionId) ||
        m.bots.find(b => b.id === f.to)?.sessionId !== f.sessionId ||
        !Number.isSafeInteger(f.since) || !Number.isSafeInteger(f.at) || f.since < 1 ||
        f.at < f.since || f.at > Date.now() || !['order','reply'].includes(f.direction)) throw Error()
    targets.add(f.to)
  }
  return m
}

const effortLabels = new Map([
  ['minimal','최소'], ['low','낮음'], ['medium','중간'], ['high','높음'], ['xhigh','매우 높음'], ['none','없음']
])

function modelValue(model?:string, effort?:string) {
  const name = model?.replace(/^gpt-(?=\d)/i,'GPT-').replace(/^GPT-([\d.]+)-([a-z])/,(_,version,first)=>'GPT-'+version+'-'+first.toUpperCase())
  const level = effort && (effortLabels.get(effort.toLowerCase()) ?? effort)
  return [name,level].filter(Boolean).join(' · ')
}

function runModel(run:LiveRun) {
  const runtime = modelValue(run.runtime?.model,run.runtime?.effort)
  return runtime ? {source:'실행',value:runtime} :
    {source:'설정',value:modelValue(run.configured?.model,run.configured?.effort)}
}

function modelRows(bot: Bot, running: boolean) {
  const rows: {source:string, value:string}[] = []
  function add(source:string, value:string) {
    if (value && !rows.some(row=>row.source===source && row.value===value)) rows.push({source,value})
  }
  // 부분 정보도 같은 실행과 출처 안에서만 표시한다.
  function addRun(run: LiveRun, label:string) {
    const {source,value} = runModel(run)
    add(label+' '+source,value)
  }
  const runs = running ? bot.liveRuns ?? [] : []
  const chats = runs.filter(r=>r.kind==='chat').sort((a,b)=>Number(!!b.home)-Number(!!a.home))
  for (const chat of chats) addRun(chat,chat.home?'홈 채팅':'추가 채팅')
  if (!rows.length && running) add('채팅 실행',modelValue(bot.runningModel,bot.runningEffort))
  const workers = runs.filter(r=>r.kind==='worker').sort((a,b)=>Number(!!b.runtime)-Number(!!a.runtime))
  for (const worker of workers) addRun(worker,'위임 워커')
  if (!rows.length) add('봇 설정',modelValue(bot.configuredModel,bot.configuredEffort))
  return rows
}

export function board(data: Snapshot, mapping: Mapping | null, now: number, openedAt = 0) {
  const map = mapping?.workspaceId === data.workspaceId ? mapping : null
  const fresh = now >= data.at && now - data.at < 12000
  const homes = data.bridge?.homes ?? []
  const events = data.bridge?.events ?? []
  function sessionFor(id: string) {
    const manual = map?.bots.find(b => b.id === id)?.sessionId
    const home = homes.find(h=>h.botId===id)?.homeId
    const sessionId = manual ?? home
    if (!fresh || !data.workspaceId || !sessionId || (home && manual && home !== manual) ||
        (!manual && !data.bots?.some(b=>b.id===id && b.home)) ||
        homes.some(h=>h.botId!==id && h.homeId===sessionId) ||
        map?.bots.some(b=>b.id!==id && b.sessionId===sessionId)) return
    const matches = data.sessions?.filter(s => s.id === sessionId)
    return matches?.length === 1 ? matches[0] : undefined
  }
  return (data.bots ?? []).map(bot => {
    const binding = map?.bots.find(b => b.id === bot.id)
    const session = sessionFor(bot.id)
    const chatState = fresh ? bot.chatState : undefined
    // 모델이나 역할이 같아도 소유 봇 안에서 배정 ID별로 표시한다.
    const activeWorkers = fresh && !bot.paused ? bot.activeWorkers ?? [] : []
    const models = new Map(bot.liveRuns?.filter(r=>r.kind==='worker').map(r=>[r.id,r]))
    const distinct = new Map(activeWorkers.map(w=>[w.dispatchId,w]))
    const workers = Array.from(distinct.values(),worker=>{
      const run = models.get(worker.dispatchId)
      return {...worker,model:run && runModel(run)}
    })
    const working = session?.state==='working' || chatState==='working' || (fresh && !!bot.liveRuns?.length) || workers.length>0
    const state: keyof typeof labels = bot.paused ? 'paused' : working ? 'working' : chatState ?? session?.state ?? 'unknown'
    const automatic = !!session && !binding?.sessionId
    const related = events.filter(e=>(e.status==='replied'?e.from:e.to)===bot.id)
    const latest = new Map(related.map(e=>[e.requestId,e]))
    const pending = data.bridge?.pending?.filter(e=>e.to===bot.id) ?? [...latest.values()].filter(e=>e.source)
    const active = pending.filter(e=>(e.source==='signal'||e.source==='inbox') && (e.status==='started' || e.status==='progress'))
    const waiting = pending.filter(e=>e.source==='inbox' && e.status==='waiting').at(-1)
    const dispatch = active.at(-1) ?? waiting ?? related.at(-1) ?? pending.at(-1)
    const manual = map?.flows.find(f=>f.to===bot.id)
    const flow = dispatch ? {
      from: dispatch.status==='replied'?dispatch.to:dispatch.from,
      direction: dispatch.status==='replied'?'reply':'order',
      taskId: dispatch.requestId, at: dispatch.at
    } : manual
    const source = data.bots?.find(b => b.id === flow?.from)
    const started = related.find(e=>e.requestId===dispatch?.requestId && e.status==='started')
    // 다른 채팅이나 위임 실행은 매핑된 세션의 착수 근거로 쓰지 않는다.
    const sdkActive = source && !source.paused && !bot.paused &&
      sessionFor(source.id)?.state==='working' && session?.state==='working'
    const since = Math.max(openedAt,data.workerSince??0)
    // 원장에서 검증한 명시적 배정은 SDK 관측이나 활동 기록과 별개로 종결 신호까지 유지한다.
    const assignment = active.length>0
    const checked = dispatch?.source!=='inbox' && sdkActive && session && started && session.since<=started.at &&
      started.at>=since && now-started.at<60000
    const returns = [...latest.values()].filter(e=>e.status==='replied' && e.at>=since &&
      now>=e.at && now-e.at<12000 && (e.source==='inbox' || e.source==='signal' || (checked && e.requestId===dispatch?.requestId)))
    const pulse = returns.length>0
    const moving = assignment || (dispatch ? !!(checked && dispatch.status==='started') :
      !!(sdkActive && manual && now>=manual.at && now-manual.at<60000 && session?.assigned &&
        session.since===manual.since && session.id===manual.sessionId &&
        manual.direction==='order'))
    const connections = [...active,...returns].map(e=>({
      from:e.status==='replied'?e.to:e.from, to:bot.id, key:e.requestId,
      reverse:e.status==='replied', pulse:e.status==='replied', moving:e.status!=='replied'
    }))
    if (!connections.length && flow && (moving || (dispatch && dispatch.at>=since && (dispatch.source==='inbox'?dispatch.status==='ordered':now-dispatch.at<60000)))) {
      connections.push({from:flow.from,to:bot.id,key:flow.taskId,reverse:flow.direction==='reply',pulse:false,moving})
    }
    const saved = data.preferences?.teams.find(t=>t.id===bot.id)
    const team = (bot.folder ?? saved?.team ?? binding?.team) || '미분류'
    const position = saved ? data.preferences!.teams.indexOf(saved) : Number.MAX_SAFE_INTEGER
    const teamSource = bot.folder?'Orca 폴더':saved?'저장한 팀':binding?'패널 매핑':'폴더 미확인'
    return { ...bot, workers, modelRows:modelRows(bot,state==='working'), team, position, teamSource, state, automatic, dispatch, source, flow, moving, assignment, connections, activeCount:active.length, pulse }
  }).sort((a,b) => a.team.localeCompare(b.team,'ko',{numeric:true}) ||
    a.position-b.position || a.name.localeCompare(b.name,'ko',{numeric:true}) || a.id.localeCompare(b.id))
}

export function leaderOf(cards:ReturnType<typeof board>,selected?:string|null) {
  if (selected===null) return {}
  const saved = cards.find(c=>c.id===selected)
  if (saved) return {leader:saved}
  const candidates = cards.filter(c=>c.name==='총괄')
  return {candidate:candidates.length===1?candidates[0]:undefined}
}
