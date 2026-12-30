import {test,assert} from 'orca/testing'
import {activity} from '../src/utils/activity.mjs'
import {roster} from '../src/utils/roster.mjs'
import type {Bot} from '../src/types/model'

const at=Math.floor(Date.now()/1000)*1000-100000
const order={id:'msg_a',sequence:1,created_at:new Date(at).toISOString(),delivered_at:new Date(at).toISOString(),read:1,
  from_handle:'orca_session_id:x',to_handle:'orca_session_id:y',type:'question',payload:{botRequest:{from:'A'}}}
const answer={id:'msg_b',sequence:2,created_at:new Date(at+90000).toISOString(),from_handle:order.to_handle,
  to_handle:order.from_handle,type:'status',thread_id:order.id,payload:{requestId:order.id,botAnswer:{from:'B'}},body:'확인했습니다'}
const open={state:'open',at:at+700}
function inspect(mail:object[],turn:object=open,working=true,turns=new Map(),duplicate=false,receipts:object[]=[]) {
  const bots:Bot[]=[{id:'a',name:'A',paused:false},{id:'b',name:'B',paused:false}]
  const chats=new Map(bots.map((b,i)=>[b.id,[{id:i?'y':'x',home:true,closed:false,lastTurn:turn,lastAsked:'제외'}]]))
  const agents=[{orcaSessionId:'y',state:working?'working':'done',agent:'codex'}]
  const result=activity(bots,duplicate?[...bots,bots[1]]:bots,chats,agents,mail,Date.now(),turns,receipts)
  return {...result,bots}
}

test('동시 활동과 과거 미회신은 새 배정이 아니며 확인한 배정은 60초 이후에도 유지한다',()=>{
  assert.equal(inspect([]).pending.length,0)
  assert.equal(inspect([order],{...open,at:at+5000}).pending.length,0)
  assert.equal(inspect([order]).pending.length,1)
  assert.equal(inspect([{...order,read:0}]).pending.length,0)
})

test('수신 확인 후 회신은 실행이 끝나면 역방향, 실패는 관측한 요청만 종결한다',()=>{
  const turns=new Map()
  assert.equal(inspect([order,answer],open,true,turns).pending.length,1)
  const settled={state:'settled',outcome:'failure',at:at+95000}
  assert.equal(inspect([order],settled,false,turns).events.at(-1)?.status,'error')
  const result=inspect([order,answer],{...settled,outcome:'success'},false)
  assert.equal(result.pending.length,0)
  assert.equal(result.events.at(-1)?.from,'b')
  assert.equal(result.bots[1].messages?.[0].text,answer.body)
  assert.equal(result.bots[0].messages?.length,0)
  assert.equal(inspect([order,{...answer,thread_id:'msg_other'}]).bots[1].messages?.length,0)
  assert.equal(inspect([order,answer],open,true,new Map(),true).bots[1].messages,undefined)
})

test('홈 세션 전환 시 이전 배정과 회신을 새 세션에 이어 붙이지 않는다',()=>{
  const turns=new Map()
  assert.equal(inspect([order],open,true,turns).pending.length,1)
  const bots:Bot[]=[{id:'a',name:'A',paused:false},{id:'b',name:'B',paused:false}]
  const home={home:true,closed:false,lastTurn:open,lastActivityAt:at+700}
  const chats=new Map([
    ['a',[{...home,id:'x',lastSaid:'지시자'}]],
    ['b',[{...home,id:'y',closed:true,lastSaid:'이전'},{...home,id:'z',lastSaid:'현재'}]]
  ])
  const agents=[{orcaSessionId:'z',state:'working'}]
  const result=activity(bots,bots,chats,agents,[order,answer],Date.now(),turns)
  assert.deepEqual(result.events,[])
  assert.deepEqual(result.pending,[])
  assert.deepEqual(bots.map(b=>b.messages?.map(m=>m.text)),[['지시자'],['현재']])
  const next={...order,id:'msg_next',to_handle:'orca_session_id:z'}
  const current=activity(bots,bots,chats,agents,[order,answer,next],Date.now(),turns)
  assert.deepEqual(current.pending.map(e=>[e.requestId,e.to]),[['msg_next','b']])
})

test('두 카드가 같은 세션을 주장하면 답변과 실행 상태, 배정을 모두 제외한다',()=>{
  const bots:Bot[]=['a','b','c'].map(id=>({id,name:id.toUpperCase(),paused:false}))
  const chats=new Map(bots.map(b=>[b.id,[{id:b.id==='a'?'x':'y',home:true,closed:false,
    lastTurn:open,lastActivityAt:at+700,lastSaid:'중복'}]]))
  const result=activity(bots,bots,chats,[{orcaSessionId:'y',state:'working'}],[order,answer])
  assert.deepEqual(result.events,[])
  assert.deepEqual(result.pending,[])
  for(const bot of bots.slice(1)){
    assert.deepEqual(bot.messages,[])
    assert.equal(bot.chatState,undefined)
  }
})

test('첫 Run의 지연 착수는 발송 당시 대조한 세션에서만 진행된다',()=>{
  const mail=[{...order,to_handle:'run:run_first'}]
  const turn={...open,at:at+1500}
  const receipt={source:'receipt',from:'a',to:'b',requestId:order.id,chatId:'y'}
  assert.deepEqual(inspect(mail,turn).events,[])
  assert.deepEqual(inspect(mail,turn,true,new Map(),false,[{...receipt,chatId:'old'}]).events,[])
  assert.equal(inspect(mail,turn,true,new Map(),false,[receipt]).pending[0]?.to,'b')
})

test('다른 실행이 시작된 뒤의 실패를 이전 요청에 기록하지 않는다',()=>{
  const turns=new Map()
  assert.equal(inspect([order],open,true,turns).pending.length,1)
  assert.equal(inspect([order],{...open,at:at+5000},true,turns).pending.length,0)
  const later=inspect([order],{state:'settled',outcome:'failure',at:at+9000},false,turns)
  assert.equal(later.events.some(e=>e.status==='error'),false)
})

test('중복 회신은 미리보기 하나로 표시하고 종료된 모델은 실행 중으로 표시하지 않는다',()=>{
  const turn={state:'settled',outcome:'success',at:at+95000,model:'model-z'}
  const bot=inspect([order,answer,answer],turn,false).bots[1]
  assert.equal(bot.runningModel,undefined)
  assert.deepEqual(bot.messages?.map(m=>[m.kind,m.text]),[['업무 회신 미리보기',answer.body]])
})

test('실행 모델과 설정 모델을 구분하고 에이전트명만으로 모델을 만들지 않는다',()=>{
  assert.equal(inspect([]).bots[1].runningModel,undefined)
  assert.equal(inspect([],{...open,model:'model-x'}).bots[1].runningModel,'model-x')
  const row={id:'b',name:'B',paused:false,agent:'codex',model:'model-y'}
  assert.equal(roster({ok:true,result:{bots:[row]}})[0].configuredModel,'model-y')
})
