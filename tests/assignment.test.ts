import { test, assert } from 'orca/testing'
import { decode } from '../src/utils/bridge.mjs'
import { board } from '../src/store/board'
import type { Snapshot } from '../src/types/model'

const now = Date.now()
const receipt = { from:'leader',to:'worker',requestId:'msg_1',status:'ordered',at:now-5000,source:'receipt' }
const start = {...receipt,source:'signal',status:'started',at:now-4000}
const reply = {...start,from:'worker',to:'leader',status:'replied',at:now-1000}
const input = (rows:object[])=>decode(rows.map(r=>JSON.stringify(r)).join('\n'),now)
const inspect = (rows:object[],time=now,open=now-9000,changes:Partial<Snapshot>={})=>{
  const snapshot:Snapshot = {
    workspaceId:'',sessions:null,at:time,bridge:input(rows),
    bots:['leader','worker'].map(id=>({id,name:id,paused:false})),...changes
  }
  return board(snapshot,null,time,open)[1]
}

test('SDK 미연결 시 발송 확인 후 명시 착수만 배정 진행으로 구분한다',()=>{
  assert.equal(inspect([receipt]).moving,false)
  const active = inspect([receipt,start])
  assert.equal(active.state,'unknown')
  assert.equal(active.assignment,true)
  assert.equal(active.moving,true)
  assert.equal(active.pulse,false)
  const manual = [receipt,start].map(({source,...row})=>row)
  assert.equal(inspect(manual).moving,false)
  assert.throws(()=>input([receipt,manual[1]]))
  assert.throws(()=>input([manual[0],start]))
})

test('회신은 진행을 종료하며 짧은 역방향 표시만 허용한다',()=>{
  const events = [receipt,start,reply]
  assert.equal(inspect(events).moving,false)
  assert.equal(inspect(events).pulse,true)
  assert.equal(inspect(events,now+12000).pulse,false)
  assert.equal(inspect(events,now,now).pulse,false)
  assert.throws(()=>input([...events,reply]))
})

test('늦은 착수와 재시작은 유지하고 오류 및 중지 시 종료한다',()=>{
  const events = [receipt,start]
  assert.equal(inspect(events,now+56000).moving,true)
  assert.equal(inspect([{...receipt,at:now-150000},start]).moving,true)
  assert.equal(inspect(events,now,now-1).moving,true)
  assert.equal(inspect(events,now,0,{workerSince:now}).moving,true)
  assert.equal(inspect(events,now,0,{at:now-12001}).moving,true)
  for (const status of ['stopped','error']) {
    assert.equal(inspect([...events,{...start,status,at:now}]).moving,false)
  }
})

test('같은 봇의 서로 다른 요청이 독립적으로 동작한다',()=>{
  const next = {...receipt,requestId:'msg_next',at:now-4500}
  assert.equal(inspect([receipt,next,start]).moving,true)
  assert.equal(inspect([receipt,next,start,reply]).pulse,true)
  assert.throws(()=>input([receipt,{...start,to:'other'}]))
  assert.throws(()=>input([receipt,{...start,requestId:'msg_next'}]))
  assert.throws(()=>input([receipt,{...start,at:receipt.at}]))
  assert.throws(()=>input([receipt,start,start]))
})

test('장시간 진행하며 새 회신은 한 번만 표시 대상이 된다',()=>{
  const events = [receipt,start]
  assert.equal(inspect(events,now+85000).moving,true)
  for (const ms of [61000,900000,86400000,31536000000]) {
    assert.equal(inspect(events,now+ms,now+ms,{workerSince:now+ms}).moving,true)
  }
  const delayed=[{...receipt,at:now-1000000},{...start,at:now-999000}]
  assert.equal(inspect([...delayed,reply],now,now-1100000).pulse,true)
  assert.equal(inspect([...delayed,reply],now,now).pulse,false)
  const progress={...start,status:'progress',at:now-10}
  assert.equal(inspect([...delayed,progress],now,now-1100000).moving,true)
  assert.throws(()=>input([receipt,progress]))
  assert.throws(()=>input([...events,progress,progress]))
  assert.throws(()=>input([...events,reply,progress]))
})

test('활동 목록이 지워진 뒤에도 원장에 남은 두 요청이 독립적으로 유지된다',()=>{
  const second = {...receipt,requestId:'msg_2'}
  const other = {...start,requestId:'msg_2'}
  const rows=[receipt,start,second,other]
  const time=now+31536000000
  const bridge=decode(rows.map(r=>JSON.stringify(r)).join('\n'),time)
  assert.equal(bridge.events.length,0)
  const active=inspect([],time,time,{bridge,workerSince:time,sessions:null})
  assert.equal(active.activeCount,2)
  assert.equal(active.connections.length,2)
  const remaining=inspect([...rows,reply])
  assert.equal(remaining.activeCount,1)
  assert.equal(remaining.connections.filter(c=>c.pulse).length,1)
  assert.throws(()=>input([...rows,reply,{...start,at:now}]))
})
