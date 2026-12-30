import type { OrcaWorkerApi } from 'orca/worker'
import type { Bot, Session, Snapshot, Bridge, PreferenceChange, Preferences } from './types/model'
import { readBots } from './utils/roster.mjs'
import { createUpdates } from './utils/updates.mjs'
import type { UpdateState } from './protocol'

import { readActivity } from './utils/activity.mjs'
import { readBridge, readPreferences, savePreference, panelView } from './utils/bridge.mjs'

export function monitor(orca: OrcaWorkerApi, list: () => Promise<Bot[]>, local?: () => Promise<Bridge>, settings?: {
  read:()=>Promise<Preferences>, save:(change:PreferenceChange)=>Promise<Preferences>
}, updates?: ReturnType<typeof createUpdates>) {
  const stopped = new Map<string, { since: number, state: Session['state'] }>()
  const workerSince = Date.now()
  let revision = 0
  function invalidate() {
    revision++
    orca.panels.post('monitor.invalidate', null)
  }
  orca.events.on('workspace.changed', invalidate)
  orca.events.on('agent.status.changed', event => {
    const { sessionId, mainAgent } = event
    if (sessionId && event.workspaceId) {
      const outcome = mainAgent?.outcome
      if (event.state !== 'working' || (mainAgent && mainAgent.state !== 'working') || outcome) {
        const state = outcome === 'failure' ? 'error' : outcome && outcome !== 'success'
          ? 'unknown' : mainAgent?.state === 'working' ? event.state : mainAgent?.state ?? event.state
        const key = JSON.stringify([event.workspaceId, sessionId])
        const since = mainAgent?.stateStartedAt ?? event.receivedAt
        if (since >= (stopped.get(key)?.since ?? 0)) stopped.set(key, { since, state })
      }
    }
    invalidate()
  })

  async function collect(): Promise<Snapshot> {
    if (updates) void updates.auto()
    const version = revision
    const at = Date.now()
    const bots = list().catch(() => null)
    let workspaceId = ''
    let sessions: Session[] | null = null
    try {
      workspaceId = (await orca.host.call('workspace.readContext'))?.workspaceId ?? ''
      if (workspaceId) {
        const result = await orca.host.call('agents.list', { workspaceId })
        sessions = result.agents.flatMap(row => {
          if (!row.sessionId) return []
          const stop = stopped.get(JSON.stringify([workspaceId, row.sessionId]))
          const state = stop && stop.since >= row.stateStartedAt ? stop.state : row.state
          return [{ id: row.sessionId, state, since: row.stateStartedAt, assigned: !!row.task }]
        })
      }
    } catch {
      sessions = null
    }
    const rows = await bots
    let bridge = local && rows ? await local().catch(()=>null) : null
    if (rows && list===readBots) {
      const auto = await readActivity(rows,bridge?.pending).catch(()=>null) as Omit<Bridge,'homes'>|null
      if (auto) {
        const explicit = new Set([...(bridge?.pending??[]),...(bridge?.events??[])]
          .filter(e=>e.source==='signal').map(e=>e.requestId))
        const automatic = auto.events.filter(e=>!explicit.has(e.requestId))
        const ids = new Set(automatic.map(e=>e.requestId))
        const keep = (e:{requestId:string})=>!ids.has(e.requestId)
        bridge = {
          live:auto.live, homes:bridge?.homes??[],
          pending:[...(bridge?.pending??[]).filter(keep),...(auto.pending??[]).filter(e=>ids.has(e.requestId))],
          events:[...(bridge?.events??[]).filter(keep),...automatic].sort((a,b)=>a.at-b.at).slice(-80)
        }
      }
    }
    if (bridge) {
      const ids = new Set(rows?.map(b=>b.id))
      bridge.pending = bridge.pending?.filter(e=>ids.has(e.from) && ids.has(e.to))
      bridge.events = bridge.events.filter(e=>ids.has(e.from) && ids.has(e.to))
      bridge.homes = bridge.homes.filter(h=>ids.has(h.botId))
    }
    const preferences = settings ? await settings.read().catch(()=>null) : null
    return { at, workspaceId, bots: rows, bridge, preferences, workerSince, sessions: revision === version ? sessions : null }
  }
  let reading:Promise<Snapshot>|undefined
  // 이전 프레임의 마지막 저장과 새 프레임의 읽기를 요청 순서대로 처리한다.
  let views=Promise.resolve()
  orca.panels.handle('monitor.view',input=>{
    const result=views.then(async()=>{
      const owner=(await orca.host.call('workspace.readContext'))?.workspaceId
      if (!owner || owner!==input?.workspaceId) throw Error()
      return panelView(owner,input.view)
    })
    views=result.then(()=>{},()=>{})
    return result
  })
  orca.panels.handle('monitor.updates', async input=>{
    if (!updates) throw Error()
    return await updates.request(input) as UpdateState
  })
  orca.panels.handle('monitor.snapshot',()=>reading??=collect().finally(()=>{reading=undefined}))
  orca.panels.handle('monitor.configure', async change=>{
    if (!settings || !change) throw Error()
    if ('id' in change && !(await list()).some(b=>b.id===change.id)) throw Error()
    const prefs = await settings.save(change)
    invalidate()
    return prefs
  })
}

export default function activate(orca: OrcaWorkerApi) {
  const updates = createUpdates({notify:()=>orca.panels.post('monitor.invalidate',null)})
  monitor(orca, readBots, readBridge, {read:readPreferences, save:savePreference}, updates)
}
