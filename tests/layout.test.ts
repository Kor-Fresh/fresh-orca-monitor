import { test, assert } from 'orca/testing'
import { configure } from '../src/utils/bridge.mjs'
import { board, leaderOf } from '../src/store/board'
import { route } from '../src/components/routes'
import type { Preferences, Snapshot } from '../src/types/model'

const now=Date.now()
const snapshot:Snapshot = { workspaceId:'w',sessions:null,at:now,
  bots:['a','b','c'].map(id=>({id,name:id==='a'?'총괄':id,paused:false})) }
const prefs:Preferences={groups:['팀1','팀2'],teams:[{id:'b',team:'팀1'},{id:'a',team:'팀1'}]}

test('후보와 지정은 다르며 ID 지정은 이름 변경 후 유지되고 해제 시 자동 복원되지 않는다',()=>{
  const cards=board(snapshot,null,now)
  assert.equal(leaderOf(cards).candidate?.id,'a')
  const next=configure(prefs,{id:'b',leader:true})
  assert.equal(leaderOf(cards.map(c=>({...c,name:'새 이름'})),next.leader).leader?.id,'b')
  const changed=configure(next,{id:'c',leader:true})
  assert.equal(changed.leader,'c')
  assert.deepEqual(leaderOf(cards,configure(changed,{id:'c',leader:false}).leader),{})
  assert.equal(leaderOf(cards,'removed').candidate?.id,'a')
  assert.deepEqual(changed.teams,prefs.teams)
})

test('빈 팀 생성, 순서 이동, 이름 변경, 중복 거절과 삭제 후 미분류 보존',()=>{
  const added=configure(prefs,{group:'',name:'팀3'})
  const moved=configure(added,{id:'a',team:'팀1',before:'b'})
  assert.deepEqual(moved.teams.map((b:{id:string})=>b.id),['a','b'])
  const renamed=configure(moved,{group:'팀1',name:'팀4'})
  assert.throws(()=>configure(renamed,{group:'팀4',name:'팀2'}))
  const deleted=configure(renamed,{group:'팀4',name:''})
  const rows=board({...snapshot,preferences:deleted},null,now)
  assert.equal(rows.length,3)
  assert.equal(rows.every(r=>r.team==='미분류'),true)
  assert.throws(()=>configure(prefs,{id:'b',team:'없는 팀',leader:true}))
  assert.throws(()=>configure(prefs,{id:'b',team:'팀1',body:'거절'}))
  assert.equal(prefs.teams[0].id,'b')
})

test('두 실제 배정의 선은 독립적이며 하나의 회신 후 다른 선은 계속 이동한다',()=>{
  const events:NonNullable<Snapshot['bridge']>['events']=[]
  for(const to of ['b','c']){
    events.push({from:'a',to,requestId:'msg_'+to,status:'ordered',source:'receipt',at:now-30})
    events.push({from:'a',to,requestId:'msg_'+to,status:'started',source:'signal',at:now-20})
  }
  const rows=()=>board({...snapshot,bridge:{homes:[],events}},null,now)
  assert.equal(rows().filter(c=>c.moving).length,2)
  events.push({from:'b',to:'a',requestId:'msg_b',status:'replied',source:'signal',at:now-10})
  assert.deepEqual(rows().filter(c=>c.moving).map(c=>c.id),['c'])
  assert.deepEqual(rows().filter(c=>c.pulse).map(c=>c.id),['b'])
  for(const width of [280,900]){
    const a={x:width/2,y:130},b={x:90,y:350},c={x:width-95,y:650}
    const path=route(a,b,width,0,2,false),other=route(a,c,width,1,2,false)
    assert(path[2][0]<30 && other[2][0]>width-30)
    assert.deepEqual(path.at(-1),[b.x,b.y])
    assert.deepEqual(other.at(-1),[c.x,c.y])
    assert.deepEqual(route(a,b,width,0,2,true),path.reverse())
  }
})

test('봇별 메시지 접기는 저장과 팀 이동 후 유지하며 본문과 잘못된 필드를 거부한다',()=>{
  const original={...prefs,leader:'a'}
  const one=configure(original,{id:'b',collapsed:true})
  const both=configure(JSON.parse(JSON.stringify(one)),{id:'a',collapsed:true})
  const moved=configure(both,{id:'b',team:'팀2'})
  const expanded=configure(moved,{id:'a',collapsed:false})
  assert.deepEqual(expanded.collapsed,['b'])
  assert.equal(expanded.leader,'a')
  assert.deepEqual(configure(one,{id:'b',collapsed:false}),original)
  assert.throws(()=>configure(one,{id:'b',collapsed:true,text:'제외'}))
  assert.throws(()=>configure(one,{id:'b',collapsed:1}))
})
