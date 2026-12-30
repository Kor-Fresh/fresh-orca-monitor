import type { Mapping, Snapshot } from '../types/model'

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
    const state: keyof typeof labels = bot.paused ? 'paused' : (fresh?bot.chatState:undefined) ?? session?.state ?? 'unknown'
    const automatic = !!session && !binding?.sessionId
    const related = events.filter(e=>(e.status==='replied'?e.from:e.to)===bot.id)
    const latest = new Map(related.map(e=>[e.requestId,e]))
    const pending = data.bridge?.pending?.filter(e=>e.to===bot.id) ?? [...latest.values()].filter(e=>e.source)
    const active = pending.filter(e=>(e.source==='signal'||e.source==='inbox') && (e.status==='started' || e.status==='progress'))
    const dispatch = active.at(-1) ?? related.at(-1) ?? pending.at(-1)
    const manual = map?.flows.find(f=>f.to===bot.id)
    const flow = dispatch ? {
      from: dispatch.status==='replied'?dispatch.to:dispatch.from,
      direction: dispatch.status==='replied'?'reply':'order',
      taskId: dispatch.requestId, at: dispatch.at
    } : manual
    const source = data.bots?.find(b => b.id === flow?.from)
    const started = related.find(e=>e.requestId===dispatch?.requestId && e.status==='started')
    const sdkActive = source && !source.paused && !bot.paused &&
      sessionFor(source.id)?.state==='working' && state==='working'
    const since = Math.max(openedAt,data.workerSince??0)
    // 원장에서 검증한 명시적 배정은 SDK 관측이나 활동 기록과 별개로 종결 신호까지 유지한다.
    const assignment = active.length>0
    const checked = sdkActive && session && started && session.since<=started.at &&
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
    return { ...bot, team, position, teamSource, state, automatic, dispatch, source, flow, moving, assignment, connections, activeCount:active.length, pulse }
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
