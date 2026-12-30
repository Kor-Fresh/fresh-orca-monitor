import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { board, parseMap } from '../src/store/board'
import { sample } from '../src/store/demo'
import { monitor } from '../src/worker'
import { roster } from '../src/utils/roster.mjs'
import { configure } from '../src/utils/bridge.mjs'
import type { PreferenceChange, Snapshot } from '../src/types/model'

const now = Date.now()
const {data,map} = sample(now)
const moving = (d: Snapshot) => board(d,map,now).filter(c=>c.moving).length

test('접은 카드에 새 답변이 와도 재열기 후 봇 ID별 설정과 최신 답변을 유지한다',async()=>{
  let saved=JSON.stringify({groups:[],teams:[]})
  let text='처음'
  const list=async()=>[
    {id:'a',name:'A',paused:false,messages:[{kind:'답변',at:now,text}]},
    {id:'b',name:'B',paused:false}
  ]
  const settings={
    read:async()=>JSON.parse(saved),
    save:async(change:PreferenceChange)=>{
      saved=JSON.stringify(configure(JSON.parse(saved),change))
      return JSON.parse(saved)
    }
  }
  const mount=()=>mountWorker({default:api=>monitor(api,list,undefined,settings)},{host:mockHost()})
  const first=await mount()
  try {
    await first.request('monitor.configure',{id:'a',collapsed:true})
    assert.deepEqual(first.posts.at(-1),{event:'monitor.invalidate',payload:null})
    text='새 답변'
    const updated=await first.request('monitor.snapshot') as Snapshot
    assert.deepEqual(updated.preferences?.collapsed,['a'])
    assert.equal(board(updated,null,now).find(c=>c.id==='a')?.messages?.[0].text,text)
    await first.request('monitor.configure',{id:'b',collapsed:true})
    assert.deepEqual(JSON.parse(saved),{groups:[],teams:[],collapsed:['a','b']})
  } finally { await first.deactivate() }
  const reopened=await mount()
  try {
    const restored=await reopened.request('monitor.snapshot') as Snapshot
    assert.deepEqual(restored.preferences?.collapsed,['a','b'])
    await reopened.request('monitor.configure',{id:'a',collapsed:false})
    const expanded=await reopened.request('monitor.snapshot') as Snapshot
    assert.deepEqual(expanded.preferences?.collapsed,['b'])
    assert.equal(board(expanded,null,now).find(c=>c.id==='a')?.messages?.[0].text,text)
  } finally { await reopened.deactivate() }
})

test('수동 지시 두 건만 이동하고 미검증 회신은 정지한다', () => {
  const valid = parseMap(JSON.stringify(map),data)
  const active = board(data,valid,now).filter(c=>c.moving)
  assert.deepEqual(active.map(c=>c.flow?.direction).sort(),['order','order'])
  assert.equal(board(data,null,now).some(c=>c.moving),false)
  assert.equal(moving({...data,workspaceId:'other'}),0)
})

test('만료, 미배정, 다른 실행, 세션 중복은 정지한다', () => {
  assert.equal(moving({...data,at:now-12000}),0)
  assert.equal(board({...data,at:now+60000},map,now+60000).some(c=>c.moving),false)
  const sessions = data.sessions!
  assert.equal(moving({...data,sessions:[...sessions,...sessions]}),0)
  assert.equal(moving({...data,sessions:sessions.map(s=>({...s,assigned:false}))}),0)
  assert.equal(moving({...data,sessions:sessions.map(s=>({...s,since:now}))}),0)
})

test('지시자와 작업자의 오류, 중지, 종료와 미확인 모두 정지한다', () => {
  for (const state of ['error','done','blocked','unknown','waiting'] as const) {
    for (const sender of [true,false]) {
      const sessions = data.sessions!.map((s,i)=> (i===0)===sender?{...s,state}:s)
      assert.equal(moving({...data,sessions}),0)
    }
  }
  assert.equal(moving({...data,bots:data.bots!.map(b=>({...b,paused:true}))}),0)
})

test('알 수 없는 필드, 잘못된 방향, 중복 세션과 다른 작업공간은 거부한다', () => {
  const bad = (m:unknown) => assert.throws(()=>parseMap(JSON.stringify(m),data))
  bad({...map,body:'x'})
  bad({...map,flows:[{...map.flows[0],direction:'x'}]})
  bad({...map,bots:map.bots.map(b=>({...b,sessionId:'x'}))})
  bad({...map,workspaceId:'other'})
})

test('봇 명단은 허용 필드만 남기고 중복 ID를 거부한다', () => {
  const row = {id:'A',name:'테스트',paused:false}
  assert.deepEqual(roster({ok:true,result:{bots:[{...row,specialty:'제외'}]}}),[row])
  assert.throws(()=>roster({ok:true,result:{bots:[row,row]}}))
})

test('SDK 작업공간 지정, 제목 제외, 실패 이벤트가 이전 실행 응답보다 우선한다', async () => {
  const host = mockHost({results:{
    'workspace.readContext':{workspaceId:'w',displayName:'w',branch:'x',terminals:[]},
    'agents.list':{agents:[{agent:'codex',terminalId:null,sessionId:'s',title:'제외',task:{title:'제외'},state:'working',stateStartedAt:now}]}
  }})
  const worker = await mountWorker({default: api=>monitor(api,async()=>[])},{host})
  const read = async()=>await worker.request('monitor.snapshot') as Snapshot
  const first = await read()
  assert.deepEqual(worker.refusals,[])
  assert.deepEqual(first.sessions,[{id:'s',assigned:true,state:'working',since:now}])
  assert.deepEqual(host.callsOf('agents.list').at(-1),{workspaceId:'w'})
  const count = worker.posts.length
  await worker.emit('agent.status.changed',{workspaceId:'w',paneKey:'p',sessionId:'s',state:'done',
    receivedAt:now,mainAgent:{state:'done',outcome:'failure',stateStartedAt:now}})
  assert.deepEqual(worker.posts.slice(count),[{event:'monitor.invalidate',payload:null}])
  assert.equal((await read()).sessions?.[0].state,'error')
  assert.deepEqual(worker.refusals,[])
  await worker.deactivate()
})

test('다른 작업공간의 화면 설정은 읽거나 쓸 수 없다',async()=>{
  const host=mockHost({results:{'workspace.readContext':{workspaceId:'w',displayName:'w',branch:'x',terminals:[]}}})
  const worker=await mountWorker({default:api=>monitor(api,async()=>[])},{host})
  try {
    for (const workspaceId of ['other','']) {
      let denied=false
      try { await worker.request('monitor.view',{workspaceId}) } catch { denied=true }
      assert.equal(denied,true)
    }
  } finally { await worker.deactivate() }
})

test('권한 거부와 명단 오류 시 데모 대체 없이 미확인으로 표시한다',async()=>{
  const host = mockHost({capabilities:[]})
  const worker = await mountWorker({default:api=>monitor(api,async()=>{throw Error()})},{host})
  const result = await worker.request('monitor.snapshot') as Snapshot
  assert.equal(result.bots,null)
  assert.equal(result.sessions,null)
  await worker.deactivate()
})
