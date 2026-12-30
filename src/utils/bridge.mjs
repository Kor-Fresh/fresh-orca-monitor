import { appendFile, mkdir, open, unlink, rename, writeFile } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

const limit = 262144
const id = value => typeof value === 'string' && /^[A-Za-z0-9_:@.-]{1,150}$/.test(value)
const fields = (row, names) => Object.keys(row).sort().join(' ') === names

// 로컬 파일은 명령이나 경로를 지정할 수 없는 고정 형식만 허용한다.
export function decode(lines, now) {
  const homes = new Map()
  const requests = new Map()
  const events = []
  for (const line of lines.split('\n')) {
    if (!line.trim()) continue
    const row = JSON.parse(line)
    if (fields(row,'botId homeId') && id(row.botId) && (row.homeId === null || id(row.homeId))) {
      if (row.homeId === null) homes.delete(row.botId)
      else homes.set(row.botId,row.homeId)
      continue
    }
    const manual = fields(row,'at from requestId status to')
    const pinned = fields(row,'at chatId from requestId source status to') &&
      row.status==='ordered' && id(row.chatId) && /^[\w:-]{1,128}$/.test(row.chatId)
    const linked = (pinned || fields(row,'at from requestId source status to')) &&
      row.source === (row.status==='ordered'?'receipt':'signal') && /^msg_[\w-]+$/.test(row.requestId)
    if ((!manual && !linked) || ![row.from,row.to,row.requestId].every(id) ||
        row.from === row.to || !Number.isSafeInteger(row.at) || row.at < 1 || row.at > now ||
        !['ordered','started','progress','replied','stopped','error'].includes(row.status)) throw Error()
    const prior = requests.get(row.requestId)
    if (row.status === 'ordered') {
      if (prior) throw Error()
    } else {
      if (!prior || !!prior.source !== !!row.source || row.at <= prior.at || !['ordered','started','progress'].includes(prior.status) ||
        (row.status === 'started' && prior.status !== 'ordered') ||
        (row.status === 'progress' && (!linked || prior.status==='ordered')) ||
        (row.status === 'replied' && prior.status === 'ordered') ||
        (row.status === 'replied'
          ? row.from !== prior.to || row.to !== prior.from
          : row.from !== prior.from || row.to !== prior.to)) throw Error()
    }
    requests.set(row.requestId,row)
    if (now-row.at < 86400000) events.push(row)
  }
  const pending = Array.from(requests.values()).filter(e=>e.source && ['ordered','started','progress'].includes(e.status))
  return { pending, homes: Array.from(homes,([botId,homeId])=>({botId,homeId})), events: events.slice(-80) }
}

function folder() {
  const root = process.env.LOCALAPPDATA
  if (!root || !isAbsolute(root)) throw Error()
  return join(root,'FreshOrcaMonitor')
}

async function contents(name='metadata.jsonl') {
  const file = await open(join(folder(),name),'r').catch(e=>{
    if (e.code !== 'ENOENT') throw e
  })
  if (!file) return ''
  try {
    if (name!=='assignments.jsonl' && (await file.stat()).size > limit) throw Error()
    return await file.readFile('utf8')
  } finally {
    await file.close()
  }
}

// 단일 관제 패널의 화면 설정만 저장한다. 메시지와 수동 매핑, 실행 상태는 허용하지 않는다.
function validView(v) {
  const pos=n=>Number.isFinite(n) && n>=0 && n<=1e8
  const list=(a,valid)=>Array.isArray(a) && a.length<=500 && a.every(valid)
  const text=s=>typeof s==='string' && s.length<=256
  return v && v.version===1 && fields(v,'collapsed detail example filter folded log mapping offsets query selected version x y') &&
    text(v.query) && ['all','working','waiting','blocked','done','error','unknown','paused'].includes(v.filter) &&
    list(v.folded,text) && list(v.collapsed,id) && (v.selected==='' || id(v.selected)) &&
    [v.detail,v.mapping,v.example].every(b=>typeof b==='boolean') && [v.x,v.y,v.log].every(pos) &&
    list(v.offsets,p=>Array.isArray(p) && p.length===2 && id(p[0]) && pos(p[1]))
}

export async function panelView(workspace,view) {
  if (!workspace || typeof workspace!=='string') throw Error()
  const name='monitor-view-'+createHash('sha256').update(workspace).digest('hex')+'.json'
  if (view===undefined) {
    const raw=await contents(name)
    if (!raw) return null
    try {
      const saved=JSON.parse(raw)
      return validView(saved)?saved:null
    } catch { return null }
  }
  if (!validView(view)) throw Error()
  const raw=JSON.stringify(view)
  if (Buffer.byteLength(raw)>limit) throw Error()
  await mkdir(folder(),{recursive:true})
  const tmp=join(folder(),name+'.'+randomUUID()+'.tmp')
  try {
    await writeFile(tmp,raw,{mode:0o600,flag:'wx'})
    await rename(tmp,join(folder(),name))
  } finally { await unlink(tmp).catch(()=>{}) }
  return view
}

// 배정 원장은 일반 활동 로그의 보존 기간 및 개수 제한과 분리한다.
async function ledger() {
  const file = await contents('assignments.jsonl')
  if (file) return file
  const old = await contents()
  return old.split('\n').filter(line=>line && JSON.parse(line).source).map(line=>line+'\n').join('')
}

export async function readBridge() {
  const now = Date.now()
  const state = decode(await ledger(),now)
  const manual = decode(await contents(),now)
  const events = [...manual.events.filter(e=>!e.source),...state.events]
    .sort((a,b)=>a.at-b.at).slice(-80)
  return {pending:state.pending,homes:manual.homes,events}
}

export async function submit(row) {
  const line = JSON.stringify(row)+'\n'
  await mkdir(folder(),{recursive:true})
  const lock = join(folder(),'metadata.lock')
  const handle = await open(lock,'wx')
  try {
    if (row.source) {
      const next = await ledger()+line
      decode(next,Date.now())
      const tmp = join(folder(),'assignments.tmp')
      await writeFile(tmp,next,{mode:0o600})
      await rename(tmp,join(folder(),'assignments.jsonl'))
    } else {
      const next = await contents()+line
      if (Buffer.byteLength(next)>limit) throw Error()
      decode(next,Date.now())
      await appendFile(join(folder(),'metadata.jsonl'),line,{mode:0o600})
    }
  } finally {
    await handle.close()
    await unlink(lock)
  }
}

const teamName = v => typeof v==='string' && v.length<=40 && !/[\u0000-\u001f]/.test(v)
export async function readPreferences() {
  const raw = await contents('preferences.json')
  const p = raw ? JSON.parse(raw) : {groups:[],teams:[]}
  const {collapsed=[],...layout} = p
  if ((!fields(layout,'groups leader teams') && !fields(layout,'groups teams')) ||
      !Array.isArray(collapsed) || !collapsed.every(id) ||
      !Array.isArray(p.groups) || p.groups.some(g=>!teamName(g)) || (p.leader!=null && !id(p.leader)) ||
      !Array.isArray(p.teams) || p.teams.some(t=>!fields(t,'id team') || !id(t.id) || !teamName(t.team))) throw Error()
  return p
}

export function configure(p,change) {
  if (fields(change,'id leader team')) {
    const updated = configure(p,{id:change.id,team:change.team})
    return configure(updated,{id:change.id,leader:change.leader})
  }
  if (fields(change,'group name')) {
    if (!teamName(change.group) || !teamName(change.name)) throw Error()
    const old = change.group, name = change.name.trim()
    if ((!old && !name) || name==='미분류' || (old && !p.groups.includes(old)) || p.groups.includes(name)) throw Error()
    const groups = old ? p.groups.map(g=>g===old?name:g).filter(Boolean) : [...p.groups,name]
    if (groups.length>80) throw Error()
    return {...p,groups,teams:p.teams.map(t=>t.team===old && old?{...t,team:name}:t)}
  }
  if (!id(change.id)) throw Error()
  if (fields(change,'collapsed id') && typeof change.collapsed==='boolean') {
    const {collapsed=[],...layout} = p
    const ids = new Set(collapsed)
    if (change.collapsed) ids.add(change.id)
    else ids.delete(change.id)
    return ids.size?{...layout,collapsed:[...ids]}:layout
  }
  if (fields(change,'id leader') && typeof change.leader==='boolean') {
    if (!change.leader && p.leader!==change.id) throw Error()
    return {...p,leader:change.leader?change.id:null}
  }
  if ((!fields(change,'id team') && !fields(change,'before id team')) ||
      (change.team!=='' && !p.groups.includes(change.team))) throw Error()
  const teams = p.teams.filter(t=>t.id!==change.id)
  let at = teams.length
  if ('before' in change) {
    if (!id(change.before) || change.before===change.id) throw Error()
    at = teams.findIndex(t=>t.id===change.before)
    if (at===-1 && !change.team) {
      teams.push({id:change.before,team:''})
      at = teams.length-1
    } else if (at===-1 || teams[at].team!==change.team) throw Error()
  }
  teams.splice(at,0,{id:change.id,team:change.team})
  return {...p,teams}
}

// 한 워커의 패널들이 동시에 저장해도 이전 변경을 덮어쓰지 않는다.
let writes = Promise.resolve()
export function savePreference(change) {
  const next = writes.then(async()=>{
    const prefs = configure(await readPreferences(),change)
    await mkdir(folder(),{recursive:true})
    const tmp = join(folder(),'preferences.tmp')
    await writeFile(tmp,JSON.stringify(prefs),{mode:0o600})
    await rename(tmp,join(folder(),'preferences.json'))
    return prefs
  })
  writes = next.then(()=>{},()=>{})
  return next
}
