import { assert, test } from 'orca/testing'
import { decode } from '../src/utils/bridge.mjs'
import { board } from '../src/store/board'
import type { Snapshot, Bridge } from '../src/types/model'

const now = Date.now()
const homes = [{botId:'a',homeId:'A'},{botId:'b',homeId:'B'}]
const ordered = { from:'a', to:'b', requestId:'req', status:'ordered', at:now-3 }
const started = {...ordered,status:'started',at:now-2}
const replied = {...started,status:'replied',at:now-1,from:'b',to:'a'}
const parse = (...rows:object[]):Bridge=>decode(rows.map(x=>JSON.stringify(x)).join('\n'),now)
const snapshot:Snapshot = {
  workspaceId:'w', at:now,
  sessions:homes.map(h=>({id:h.homeId,state:'working',assigned:false,since:now-4})),
  bots:homes.map(h=>({id:h.botId,name:h.botId,home:true,paused:false})),
  bridge:parse(...homes)
}
const card = (change:Partial<Snapshot>)=>board({...snapshot,...change},null,now)[1]

test('현재 작업공간에서 유일하고 정확히 일치하는 홈 ID만 연결한다',()=>{
  assert.equal(card({}).automatic,true)
  assert.equal(card({}).moving,false)
  assert.equal(card({workspaceId:''}).automatic,false)
  assert.equal(card({sessions:null}).automatic,false)
  assert.equal(card({sessions:[...snapshot.sessions!,...snapshot.sessions!]}).automatic,false)
  assert.equal(card({bots:snapshot.bots!.map(b=>({...b,home:false}))}).automatic,false)
  assert.equal(card({bridge:parse(...homes,{botId:'b',homeId:'orca_session_id:B'})}).automatic,false)
  assert.equal(card({bridge:parse(...homes,{botId:'a',homeId:'B'})}).automatic,false)
  assert.equal(card({bridge:parse(...homes,{botId:'b',homeId:null})}).automatic,false)
})

test('지시, 실행, 역방향 회신과 오류를 구분하고 SDK 미확인 또는 재시작 시 정지한다',()=>{
  assert.equal(card({bridge:parse(...homes,ordered)}).moving,false)
  const bridge = parse(...homes,ordered,started)
  assert.equal(card({bridge}).moving,true)
  assert.equal(card({bridge,sessions:null}).moving,false)
  assert.equal(card({bridge,sessions:snapshot.sessions!.map(s=>({...s,since:now}))}).moving,false)
  const reply = card({bridge:parse(...homes,ordered,started,replied)})
  assert.equal(reply.flow?.direction,'reply')
  assert.equal(reply.moving,false)
  assert.equal(reply.pulse,true)
  for (const status of ['stopped','error']) {
    assert.equal(card({bridge:parse(...homes,ordered,started,{...started,status,at:now})}).moving,false)
  }
})

test('본문 필드, 조회, 미래, 재전송, 방향 불일치와 단계 누락 거부',()=>{
  for (const e of [{...ordered,body:'x'},{...ordered,status:'read'},{...ordered,at:now+1},started,replied]) {
    assert.throws(()=>parse(e))
  }
  assert.throws(()=>parse(ordered,ordered))
  assert.throws(()=>parse(ordered,replied))
  assert.throws(()=>parse(ordered,started,{...started,status:'replied',at:now}))
  assert.throws(()=>parse(ordered,started,replied,{...started,at:now}))
})
