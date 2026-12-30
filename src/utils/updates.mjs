import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import localManifest from '../../orca-plugin.json' with { type: 'json' }

const owner = 'Kor-Fresh'
const id = 'fresh-orca-monitor'
const repo = owner+'/'+id
const sha = value => typeof value==='string' && /^[0-9a-f]{40}$/.test(value)
const version = value => typeof value==='string' && /^(0|[1-9]\d{0,14})(\.(0|[1-9]\d{0,14})){2}$/.test(value)

function newer(a,b) {
  const other = b.split('.').map(Number)
  for (const [i,n] of a.split('.').map(Number).entries()) {
    if (n!==other[i]) return n>other[i]
  }
  return false
}

function verify(condition) {
  if (!condition) throw Error('업데이트 검증 실패')
}

// 요청 대상은 고정하고 리디렉션, 자격 증명 전송, 과도한 응답을 차단한다.
async function release(manifest,fetch,signal) {
  async function get(path) {
    signal.throwIfAborted()
    const response = await fetch('https://api.github.com/repos/'+repo+path,{
      signal, redirect:'error', credentials:'omit',
      headers:{Accept:'application/vnd.github+json','User-Agent':id}
    })
    verify(response.ok && !response.redirected)
    const parts = []
    let size = 0
    for await (const bytes of response.body) {
      size += bytes.length
      verify(size<=1024*1024)
      parts.push(bytes)
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  }
  const source = await get('')
  verify(source.full_name===repo && source.owner?.login===owner && source.private===false)
  const item = await get('/releases/latest')
  const tag = item.tag_name
  const latest = typeof tag==='string' && tag.startsWith('v') && tag.slice(1)
  const releaseUrl = 'https://github.com/'+repo+'/releases/tag/'+tag
  verify(version(latest) && item.draft===false && item.prerelease===false &&
    item.author?.login===owner && item.html_url===releaseUrl)
  const ref = await get('/git/ref/tags/'+tag)
  verify(ref.ref==='refs/tags/'+tag)
  let target = ref.object
  if (target?.type==='tag' && sha(target.sha)) {
    const annotated = await get('/git/tags/'+target.sha)
    verify(annotated.sha===target.sha && annotated.tag===tag)
    target = annotated.object
  }
  verify(target?.type==='commit' && sha(target.sha))
  const commit = target.sha
  const revision = await get('/git/commits/'+commit)
  verify(revision.sha===commit && sha(revision.tree?.sha))
  const tree = await get('/git/trees/'+revision.tree.sha)
  verify(tree.sha===revision.tree.sha && tree.truncated===false && Array.isArray(tree.tree))
  const entries = tree.tree.filter(e=>e.path==='orca-plugin.json')
  const file = entries[0]
  verify(entries.length===1 && file.type==='blob' && file.mode==='100644' && sha(file.sha) &&
    tree.tree.some(e=>e.path==='src' && e.type==='tree' && e.mode==='040000' && sha(e.sha)))
  const blob = await get('/git/blobs/'+file.sha)
  verify(blob.sha===file.sha && blob.encoding==='base64' && typeof blob.content==='string')
  const bytes = Buffer.from(blob.content,'base64')
  verify(bytes.length<=65536 && bytes.toString('base64')===blob.content.replace(/[\r\n]/g,'') &&
    createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===file.sha)
  const next = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  verify(next.id===id && next.version===latest && next.manifestVersion===manifest.manifestVersion &&
    next.main===manifest.main && next.pluginApi===manifest.pluginApi &&
    (!('publisher' in next) || next.publisher===owner) &&
    Array.isArray(next.capabilities) && next.contributes && typeof next.execution==='string')
  if (!newer(latest,manifest.version)) return {status:'current',latest}
  // 표시용 메타데이터 외의 변경은 승인 검토 대상으로 보수적으로 분류한다.
  const access = ({version,name,description,...rest})=>JSON.stringify(rest)
  return {
    status:access(next)===access(manifest)?'available':'approval',latest,commit,releaseUrl,
    installCommand:'orca plugin install '+repo+' --ref '+commit+' --environment local --json'
  }
}

function settingsFile() {
  const root = process.env.LOCALAPPDATA
  verify(root && isAbsolute(root))
  return join(root,'FreshOrcaMonitor','updates.json')
}

async function loadSettings() {
  try {
    return JSON.parse(await readFile(settingsFile(),'utf8'))
  } catch (error) {
    if (error.code==='ENOENT') return null
    throw error
  }
}

async function saveSettings(value) {
  const path = settingsFile()
  await mkdir(dirname(path),{recursive:true})
  const tmp = path+'.'+randomUUID()
  try {
    await writeFile(tmp,JSON.stringify(value),{flag:'wx',mode:0o600})
    await rename(tmp,path)
  } finally {
    await rm(tmp,{force:true})
  }
}

export function createUpdates({manifest=localManifest,load=loadSettings,save=saveSettings,
  fetch=globalThis.fetch,now=Date.now,notify=()=>{}}={}) {
  const configured = manifest?.id===id && version(manifest.version) && manifest.main==='src/worker.ts' &&
    manifest.manifestVersion===2 && manifest.pluginApi===1 && manifest.execution==='trusted-worker' &&
    Array.isArray(manifest.capabilities) && !!manifest.contributes &&
    (!('publisher' in manifest) || manifest.publisher===owner)
  const base = {configured,current:configured?manifest.version:''}
  let state = {...base,enabled:false,status:configured?'disabled':'unconfigured'}
  let flight, controller
  const ready = (async()=>{
    if (!configured) return
    try {
      const saved = await load()
      if (saved===null || saved===undefined) return
      verify(typeof saved.enabled==='boolean' && Object.keys(saved).length===1)
      if (saved.enabled) state = {...base,enabled:true,status:'idle'}
    } catch {
      state = {...base,enabled:false,status:'error'}
    }
  })()
  let writes = ready
  function check(automatic) {
    if (!state.enabled) return state
    if (flight) return flight
    if (automatic && state.checkedAt!==undefined && now()>=state.checkedAt && now()-state.checkedAt<86400000) return state
    const active = new AbortController()
    controller = active
    state = {...base,enabled:true,status:'checking'}
    flight = (async()=>{
      const timeout = setTimeout(()=>active.abort(),15000)
      let result
      try {
        result = await release(manifest,fetch,active.signal)
        active.signal.throwIfAborted()
      } catch {
        result = {status:'error'}
      } finally {
        clearTimeout(timeout)
      }
      if (controller===active) {
        state = {...base,enabled:true,...result,checkedAt:now()}
        controller = flight = undefined
        notify()
      }
      return state
    })()
    notify()
    return flight
  }
  async function request(input) {
    verify(input && Object.keys(input).length===1 && ['read','enable','disable','check'].includes(input.action))
    const action = input.action
    if (action==='read' || action==='check' || !configured) {
      await writes
      return action==='check'?check(false):state
    }
    // 설정 저장만 직렬화한다. 조회 중에도 비활성화를 즉시 처리할 수 있다.
    const change = writes.then(async()=>{
      const enabled = action==='enable'
      if (state.enabled===enabled && state.status!=='error') return false
      if (!enabled) {
        controller?.abort()
        controller = flight = undefined
        state = {...base,enabled:false,status:'disabled'}
      }
      try {
        await save({enabled})
        state = {...base,enabled,status:enabled?'idle':'disabled'}
      } catch {
        state = {...base,enabled:false,status:'error'}
      }
      notify()
      return state.enabled
    })
    writes = change.then(()=>{})
    return await change?check(true):flight??state
  }
  return {request,async auto(){await writes; return check(true)}}
}
