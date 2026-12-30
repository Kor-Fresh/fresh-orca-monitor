import {test,assert} from 'orca/testing'
import {activity,readWorkers} from '../src/utils/activity.mjs'
import {roster} from '../src/utils/roster.mjs'
import {board} from '../src/store/board'
import type {Bot,Bridge,Snapshot} from '../src/types/model'

const now=Date.now()
const bot=():Bot=>({id:'a',name:'A',paused:false,home:true})
const chat=(id:string,home:boolean,working:boolean,failed=false,runtime:{model?:string,effort?:string}={model:'active-model'})=>({
  id,home,botId:'a',closed:false,lastTurn:working
    ? {state:'open',at:now-100,...runtime}
    : {state:'settled',at:now-5000,outcome:failed?'failure':'success'}
})
const agent=(orcaSessionId:string,working:boolean)=>({orcaSessionId,state:working?'working':'done'})
const delegation=(id:string,creatorSessionId='home')=>({
  dispatchId:'ctx_'+id,creatorSessionId,assigneeSessionId:'worker-'+id
})

function observe(chats:ReturnType<typeof chat>[],agents:ReturnType<typeof agent>[],
                 workers:ReturnType<typeof delegation>[]=[],row=bot()){
  const bots=[row]
  const auto=activity(bots,bots,new Map([['a',chats]]),agents,[],now,new Map(),[],workers)
  const cards=board({at:now,workspaceId:'w',sessions:null,bots,bridge:{homes:[],...auto} as Bridge},null,now)
  assert.deepEqual(auto.events,[])
  assert.deepEqual(auto.pending,[])
  assert.deepEqual(cards[0].connections,[])
  return {row,modelRows:cards[0].modelRows,working:cards.filter(c=>c.state==='working').map(c=>c.id)}
}

test('직접 질의로 열린 홈 채팅은 별도 지시 없이 실행 중으로 집계한다',()=>{
  const result=observe([chat('home',true,true)],[agent('home',true)])
  assert.deepEqual(result.working,['a'])
  assert.equal(result.row.runningModel,'active-model')
})

test('과거 홈 종료나 오류보다 다른 채팅의 새 활동을 우선한다',()=>{
  for(const failed of [false,true]){
    const home=chat('home',true,false,failed),other=chat('other',false,true)
    for(const chats of [[home,other],[other,home]]){
      const result=observe(chats,[agent('home',false),agent('other',true)])
      assert.deepEqual(result.working,['a'])
      assert.equal(result.row.chatState,'working')
    }
  }
})

test('홈과 추가 채팅의 실행 모델은 각자의 추론 강도만 사용하고 종료 시 설정값을 보존한다',()=>{
  const row=roster({ok:true,result:{bots:[{...bot(),model:'bot-default',effort:'low'}]}})[0]
  const home=chat('home',true,true)
  const other=chat('other',false,true,false,{model:'other-model',effort:'high'})
  const agents=[agent('home',true),agent('other',true)]
  for(const chats of [[home,other],[other,home]]){
    const {row:current,modelRows}=observe(chats,agents,[],row)
    assert.deepEqual(modelRows,[
      {source:'홈 채팅 실행',value:'active-model'},
      {source:'추가 채팅 실행',value:'other-model · 높음'}
    ])
    assert.equal(current.runningModel,'active-model')
    assert.equal(current.runningEffort,undefined)
    assert.deepEqual(current.liveRuns?.find(r=>r.id==='other')?.runtime,{model:'other-model',effort:'high'})
    assert.equal(current.liveRuns?.find(r=>r.id==='home')?.home,true)
  }
  const extra=observe([chat('home',true,false),other],[agent('home',false),agents[1]],[],row).row
  assert.equal(extra.runningModel,'other-model')
  assert.equal(extra.runningEffort,'high')
  const {row:done,modelRows}=observe([other],[agent('other',false)],[],row)
  assert.deepEqual(modelRows,[{source:'봇 설정',value:'bot-default · 낮음'}])
  assert.equal(done.runningModel,undefined)
  assert.equal(done.runningEffort,undefined)
  assert.equal(done.configuredModel,'bot-default')
  assert.equal(done.configuredEffort,'low')
})

test('모델이 없는 채팅은 확인된 세션만 참조하며 중복 세션과 이전 실행값은 제외한다',()=>{
  const row:Bot={...bot(),configuredModel:'bot-default',configuredEffort:'low'}
  const home=chat('home',true,true)
  const missing=chat('home',true,true,false,{})
  const session={...agent('home',true),model:'session-model',effort:'medium'}
  observe([missing],[session],[],row)
  assert.equal(row.runningModel,'session-model')
  assert.equal(row.runningEffort,'medium')
  observe([home],[session],[],row)
  assert.equal(row.runningModel,'active-model')
  assert.equal(row.runningEffort,undefined)
  observe([missing],[agent('home',true)],[],row)
  assert.equal(row.runningModel,undefined)
  assert.equal(row.runningEffort,undefined)
  assert.equal(row.chatState,'working')
  observe([home],[session,session],[],row)
  assert.equal(row.runningModel,undefined)
  assert.equal(row.liveRuns?.length??0,0)
})

test('추가 채팅에서 위임한 워커의 실행과 설정은 봇의 모델로 사용하지 않는다',()=>{
  const runtime={model:'worker-model',effort:'medium'},configured={model:'worker-default',effort:'low'}
  const row={...bot(),configuredModel:'bot-default',configuredEffort:'high'}
  const chats=[chat('other',false,false)],agents=[agent('other',false),agent('worker-one',true)]
  for(const workerSettings of [{runtime,configured},{configured},undefined]){
    const worker={...delegation('one','other'),workerSettings}
    const {row:current,modelRows}=observe(chats,agents,[worker],row)
    assert.deepEqual(modelRows,[
      workerSettings?.runtime ? {source:'위임 워커 실행',value:'worker-model · 중간'} :
        workerSettings ? {source:'위임 워커 설정',value:'worker-default · 낮음'} :
          {source:'봇 설정',value:'bot-default · 높음'}
    ])
    assert.equal(current.runningModel,undefined)
    assert.equal(current.runningEffort,undefined)
    assert.equal(current.configuredModel,'bot-default')
    assert.equal(current.configuredEffort,'high')
    assert.deepEqual(current.liveRuns,[{kind:'worker',id:'ctx_one',...workerSettings}])
    for(const invalid of [[worker,{...worker,creatorSessionId:'home'}],[worker,{...worker,dispatchId:'ctx_two'}]]){
      assert.equal(observe(chats,agents,invalid,row).row.liveRuns?.length??0,0)
    }
  }
})

test('직속 워커는 배정별로 한 번만 표시하고 소유자와 종료 상태를 구분한다',()=>{
  const a=bot(), b:Bot={...bot(),id:'b',name:'B'}
  const bots=[a,b]
  const chats=new Map([['a',[chat('home',true,false)]],['b',[{...chat('other',true,false),botId:'b'}]]])
  const one={...delegation('a123456'),label:'C:/private',role:'B',body:'비공개',progress_note:'원문'}
  const two=delegation('b123456'), three=delegation('three','other')
  const workers=[one,{...one},two,three,{...delegation('four','unknown'),role:'A'}]
  function collect(active:string[]){
    const agents=active.map(id=>agent('worker-'+id,true))
    const result=activity(bots,bots,chats,agents,[],now,new Map(),[],workers)
    assert.deepEqual(result.pending,[])
    assert.deepEqual(result.events,[])
  }
  collect(['a123456','b123456','three','four'])
  assert.deepEqual(a.activeWorkers,[{dispatchId:'ctx_a123456',label:'워커 123456'},{dispatchId:'ctx_b123456',label:'워커 123456'}])
  assert.deepEqual(b.activeWorkers,[{dispatchId:'ctx_three',label:'워커 three'}])
  assert.equal(a.liveRuns?.length,2)
  collect(['b123456'])
  assert.deepEqual(a.activeWorkers,[{dispatchId:'ctx_b123456',label:'워커 123456'}])
  assert.equal(b.activeWorkers,undefined)
  collect([])
  assert.equal(a.activeWorkers,undefined)
})

test('홈과 추가 채팅에서 위임한 작업은 생성자가 종료돼도 해당 봇만 실행 중이다',()=>{
  for(const creator of ['home','other']){
    const worker=delegation('one',creator)
    const {row,working}=observe([chat('home',true,false,true),chat('other',false,false)],
      [agent('home',false),agent('other',false),agent('worker-one',true)],[worker])
    assert.equal(row.chatState,'working')
    assert.deepEqual(row.liveRuns,[{kind:'worker',id:worker.dispatchId}])
    assert.deepEqual(working,['a'])
  }
})

test('위임 조회는 활성 소유자와 배정 세부 정보가 일치하는 작업만 연결한다',async()=>{
  const ids={dispatchId:'ctx_one',taskId:'task_one',runId:'run_one'}
  const worker={...ids,terminalState:'active',workerState:'ready',dispatchStatus:'dispatched',
    agentTerminalHandle:'structworker_one',resource:{ownerDispatchId:ids.dispatchId,ownershipState:'owned'},
    projection:{...ids,outcome:'in_progress',stage:{activity:'working'},liveness:{verdict:'live'}}}
  const dispatch={id:ids.dispatchId,task_id:ids.taskId,run_id:ids.runId,status:'dispatched',
    completed_at:null,capability_revoked_at:null,assignee_handle:worker.agentTerminalHandle,
    creator_orca_session_id:'home',assignee_orca_session_id:'worker-one'}
  const show={...ids,state:'ready',stage:'input_accepted',activity:'working',liveness:'live',
    terminalState:'active',terminal:worker.agentTerminalHandle}
  async function query(workers:object[],detail:object,metadata:object|null=show){
    const calls:string[][]=[]
    const result=await readWorkers(async(args:string[])=>{
      calls.push(args)
      if(args[1]==='worker-list') return {ok:true,result:{workers}}
      if(args[1]==='worker-show'){
        if(!metadata) throw Error('조회 거부')
        return {ok:true,result:metadata}
      }
      return {ok:true,result:{dispatch:detail}}
    })
    return {calls,result}
  }
  const valid=await query([worker],dispatch)
  assert.deepEqual(valid.calls,[['orchestration','worker-list','--terminal-state','active','--full'],
    ['orchestration','dispatch-show','--task','task_one'],
    ['orchestration','worker-show','--dispatch','ctx_one']])
  assert.deepEqual(valid.result,[delegation('one')])
  const runtime={model:'worker-model',effort:'medium'},configured={model:'default-model',effort:'high'}
  const live={...show,settings:{runtime:{...runtime,source:'admitted'},configured}}
  assert.deepEqual((await query([worker],dispatch,live)).result,
    [{...delegation('one'),workerSettings:{runtime,configured}}])
  for(const effort of ['low','medium','high','xhigh','max','ultra','persistent','minimal','none']){
    const settings={configured:{model:'default-model',effort}}
    assert.deepEqual((await query([worker],dispatch,{...show,settings})).result,
      [{...delegation('one'),workerSettings:settings}])
  }
  for(const unavailable of [null,{...live,dispatchId:'ctx_old'},{...live,taskId:'task_old'},
    {...live,runId:'run_old'},{...live,terminal:'structworker_old'},{...live,state:'done'},
    {...live,activity:'done'},{...live,liveness:'lost'},{...live,terminalState:'released'},
    {...live,settings:{runtime:{model:'codex',effort:'invalid'}}}]){
    assert.deepEqual((await query([worker],dispatch,unavailable)).result,valid.result)
  }
  const assigned=await query([worker],{...dispatch,for_message_id:'msg_origin'})
  assert.deepEqual(assigned.result,[{...delegation('one'),requestId:'msg_origin',runId:ids.runId}])
  assert.deepEqual((await query([worker],{...dispatch,for_message_id:'invalid'})).result,valid.result)
  const stale={...worker,resource:{...worker.resource,ownerDispatchId:'ctx_old'}}
  assert.equal((await query([stale],dispatch)).calls.length,1)
  // 배정이 끝난 뒤에도 활동 상태가 working으로 남는 경우가 있다.
  const finished={...worker,terminalState:'reclaimable',workerState:'succeeded',dispatchStatus:'completed',
    projection:{...worker.projection,outcome:'succeeded'}}
  assert.deepEqual((await query([finished],dispatch,live)).result,[])
  assert.deepEqual((await query([worker,{...worker}],dispatch)).result,valid.result)
  assert.deepEqual((await query([worker,finished],dispatch)).result,[])
  assert.deepEqual(await readWorkers(async()=>{throw Error('조회 거부')}),[])
  for(const change of [{completed_at:now},{capability_revoked_at:now},{run_id:'run_old'},
    {assignee_handle:'structworker_other'},{creator_orca_session_id:'worker-one'}]){
    assert.deepEqual((await query([worker],{...dispatch,...change})).result,[])
  }
})

test('종료된 홈 두 곳과 추가 채팅 두 곳에서 위임한 작업은 네 봇에 한 번씩 표시한다',()=>{
  const bots:Bot[]=Array.from({length:5},(_,i)=>({...bot(),id:'b'+i,name:'B'+i}))
  const chats=new Map(bots.map(({id})=>[id,[{...chat(id,true,false),botId:id},
    {...chat(id+'-extra',false,false),botId:id}]]))
  const links=bots.slice(0,4).map(({id},i)=>delegation(id,i<2?id:id+'-extra'))
  const agents=[...Array.from(chats.values()).flat().map(c=>agent(c.id,false)),
    ...links.map(l=>agent(l.assigneeSessionId,true)),agent('unrelated',true)]
  const auto=activity(bots,bots,chats,agents,[],now,new Map(),[],links)
  const cards=board({at:now,workspaceId:'w',sessions:null,bots,bridge:{homes:[],...auto} as Bridge},null,now)
  assert.deepEqual(cards.filter(c=>c.state==='working').map(c=>c.id),['b0','b1','b2','b3'])
  assert.equal(cards.find(c=>c.id==='b4')?.state,'done')
  assert.deepEqual(cards.flatMap(c=>c.connections),[])
  assert.deepEqual(auto.pending,[])
  assert.deepEqual(auto.events,[])
})

test('동시 채팅과 위임 두 건은 한 번 집계하고 마지막 작업이 끝날 때 해제한다',()=>{
  const row=bot(),workers=[delegation('one'),delegation('two')]
  for(const [direct,one,two] of [[true,true,true],[false,true,true],[false,false,true],[false,false,false]]){
    const result=observe([chat('home',true,direct)],
      [agent('home',direct),agent('worker-one',one),agent('worker-two',two)],workers,row)
    assert.deepEqual(result.working,direct||one||two?['a']:[])
    assert.equal(row.liveRuns?.length??0,Number(direct)+Number(one)+Number(two))
    if(!two){
      assert.equal(row.chatState,'done')
      assert.equal(row.runningModel,undefined)
      assert.equal(row.liveRuns?.length??0,0)
    }
  }
})

// 같은 역할명이라도 실제 수신 봇의 채팅에서 시작한 위임만 배정선의 근거가 된다.
function parallel(assigned:boolean){
  const bots:Bot[]=['Lead','FE','BE'].map((name,i)=>({id:'abc'[i],name,paused:false}))
  const chats=new Map(bots.map(({id})=>[id,[{...chat('home-'+id,true,false),botId:id}]]))
  const sent=new Date(now-20000).toISOString()
  const orders=bots.slice(1).map(({id},i)=>({id:'msg_'+id,sequence:i+1,read:1,type:'question',
    created_at:sent,delivered_at:sent,from_handle:'orca_session_id:home-a',to_handle:'run:run_'+id,
    run_id:'run_'+id,payload:{botRequest:{from:'Lead'}}}))
  const links=bots.slice(1).map(({id,name},i)=>({
    ...delegation(id,assigned?'home-'+id:'home-a'),role:name,
    workerSettings:{runtime:{model:'shared',effort:'medium'}},
    ...(assigned?{requestId:orders[i].id,runId:orders[i].run_id}:{})
  }))
  const turns=new Map()
  return (active:string[])=>{
    const agents=[...bots.map(b=>agent('home-'+b.id,false)),
      ...links.map(w=>agent(w.assigneeSessionId,active.includes(w.dispatchId)))]
    const auto=activity(bots,bots,chats,agents,assigned?orders:[],now,turns,[],links)
    const cards=board({at:now,workspaceId:'w',sessions:null,bots,preferences:{leader:'a',groups:[],teams:[]},
      bridge:{homes:[],...auto} as Bridge},null,now)
    return {
      working:cards.filter(c=>c.state==='working').map(c=>c.id).sort(),
      workers:cards.flatMap(c=>c.workers.map(w=>c.id+'/'+w.dispatchId)).sort(),
      lines:cards.flatMap(c=>c.connections.filter(l=>l.moving).map(l=>l.from+'/'+l.to+'/'+l.key)).sort(),
      pending:auto.pending.map(e=>e.requestId).sort(),
      connections:cards.flatMap(c=>c.connections)
    }
  }
}

test('총괄 직속 워커의 역할명이 FE·BE 봇과 같아도 봇 하나와 워커 두 건만 집계한다',()=>{
  const observe=parallel(false)
  for(const ids of [['ctx_b','ctx_c'],['ctx_c'],[]]){
    const result=observe(ids)
    assert.deepEqual(result.working,ids.length?['a']:[])
    assert.deepEqual(result.workers,ids.map(id=>'a/'+id))
    assert.deepEqual(result.pending,[])
    assert.deepEqual(result.connections,[])
  }
})

test('실제 FE·BE 수신 배정은 각 봇에 연결하고 남은 위임과 지시선만 유지한다',()=>{
  const observe=parallel(true)
  for(const ids of [['b','c'],['c'],[]]){
    const result=observe(ids.map(id=>'ctx_'+id))
    assert.deepEqual(result.working,ids)
    assert.deepEqual(result.workers,ids.map(id=>id+'/ctx_'+id))
    assert.deepEqual(result.pending,ids.map(id=>'msg_'+id))
    assert.deepEqual(result.lines,ids.map(id=>'a/'+id+'/msg_'+id))
  }
})

test('무관한 세션, 닫힌 채팅, 다른 봇의 채팅과 중복 작업자 세션을 집계하지 않는다',()=>{
  const chats=[chat('home',true,false),{...chat('closed',false,true),closed:true},
    {...chat('other',false,true),botId:'b'}]
  const agents=[agent('home',false),agent('foreign',true),agent('closed',true),agent('other',true),
    agent('worker-one',true),agent('worker-two',true),agent('worker-two',false)]
  const result=observe(chats,agents,[delegation('one','foreign'),delegation('two')])
  assert.deepEqual(result.working,[])
})

test('검증된 SDK의 새 실행이 이전 오류보다 우선하며 만료와 일시 중지를 존중한다',()=>{
  const data:Snapshot={at:now,workspaceId:'w',bots:[{...bot(),chatState:'error'}],
    sessions:[{id:'home',state:'working',since:now,assigned:false}],
    bridge:{homes:[{botId:'a',homeId:'home'}],events:[]}}
  assert.equal(board(data,null,now)[0].state,'working')
  assert.equal(board(data,null,now+12000)[0].state,'unknown')
  assert.equal(board({...data,bots:[{...bot(),paused:true}]},null,now)[0].state,'paused')
})

test('다른 채팅의 실행은 종료된 SDK 세션의 수동 지시선을 움직이지 않는다',()=>{
  const data:Snapshot={at:now,workspaceId:'w',bots:[bot(),{id:'b',name:'B',paused:false,chatState:'working'}],
    sessions:[{id:'home',state:'working',since:now,assigned:true},{id:'target',state:'done',since:now,assigned:true}]}
  const cards=board(data,{workspaceId:'w',bots:[{id:'a',team:'팀',sessionId:'home'},{id:'b',team:'팀',sessionId:'target'}],
    flows:[{from:'a',to:'b',sessionId:'target',taskId:'old',since:now,at:now,direction:'order'}]},now)
  const target=cards.find(c=>c.id==='b')!
  assert.equal(target.state,'working')
  assert.equal(target.moving,false)
})
