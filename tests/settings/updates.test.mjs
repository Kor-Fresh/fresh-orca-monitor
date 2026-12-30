import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import manifest from '../../orca-plugin.json' with {type:'json'}
import {createUpdates} from '../../src/utils/updates.mjs'

const repo='Kor-Fresh/fresh-orca-monitor'
const api='https://api.github.com/repos/'+repo
const commit='a'.repeat(40),tree='b'.repeat(40)
const [major,minor,patch]=manifest.version.split('.').map(Number)
const next=[major,minor,patch+1].join('.')

// 실제 Git blob 형식으로 만든 로컬 사본만 반환한다.
function release(version=next,changes={}){
  const tag='v'+version
  const bytes=Buffer.from(JSON.stringify({...manifest,version,...changes}))
  const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
  return {
    '':{full_name:repo,owner:{login:'Kor-Fresh'},private:false},
    '/releases/latest':{draft:false,prerelease:false,tag_name:tag,author:{login:'Kor-Fresh'},
      html_url:'https://github.com/'+repo+'/releases/tag/'+tag},
    ['/git/ref/tags/'+tag]:{ref:'refs/tags/'+tag,object:{type:'commit',sha:commit}},
    ['/git/commits/'+commit]:{sha:commit,tree:{sha:tree}},
    ['/git/trees/'+tree]:{sha:tree,truncated:false,tree:[
      {path:'orca-plugin.json',type:'blob',mode:'100644',sha},
      {path:'src',type:'tree',mode:'040000',sha:'c'.repeat(40)}]},
    ['/git/blobs/'+sha]:{sha,encoding:'base64',content:bytes.toString('base64')}
  }
}

function fixture(responses=release(),config=manifest){
  const calls=[]
  let saved=null,time=Date.UTC(2026,11,30)
  const reopen=()=>createUpdates({
    manifest:config,now:()=>time,notify:()=>{},
    load:async()=>structuredClone(saved),save:async value=>{saved=structuredClone(value)},
    fetch:async (url,options)=>{
      calls.push(String(url))
      assert.equal(options.redirect,'error')
      assert.equal(options.credentials,'omit')
      const path=String(url).slice(api.length)
      if(!responses) throw Error('오프라인')
      assert.equal(String(url),api+path)
      assert(Object.hasOwn(responses,path))
      return Response.json(responses[path])
    }
  })
  return {...reopen(),reopen,calls,advance:ms=>{time+=ms}}
}

function noCommand(state){
  for(const key of ['commit','releaseUrl','installCommand']) assert.equal(state[key],undefined)
}

test('출처 미설정 시 활성화와 확인을 요청해도 조회하지 않는다',async()=>{
  const u=fixture(release(),null)
  for(const action of ['read','enable','check']){
    const state=await u.request({action})
    assert.equal(state.status,'unconfigured')
    assert.equal(state.enabled,false)
    noCommand(state)
  }
  await u.auto()
  assert.deepEqual(u.calls,[])
})

test('기본 비활성, 재열기와 읽기, 비활성화 후에는 조회하지 않는다',async()=>{
  const u=fixture()
  assert.equal((await u.request({action:'read'})).status,'disabled')
  await u.auto()
  await u.request({action:'check'})
  assert.deepEqual(u.calls,[])
  await u.request({action:'enable'})
  assert.equal(u.calls.length,6)
  const reopened=u.reopen()
  assert.equal((await reopened.request({action:'read'})).enabled,true)
  assert.equal((await reopened.request({action:'disable'})).status,'disabled')
  assert.equal((await u.reopen().request({action:'read'})).enabled,false)
  await reopened.auto()
  await reopened.request({action:'check'})
  assert.equal(u.calls.length,6)
})

test('최신 버전은 설치 명령 없이 24시간 경계에서 다시 조회한다',async()=>{
  const u=fixture(release(manifest.version))
  const state=await u.request({action:'enable'})
  assert.equal(state.status,'current')
  noCommand(state)
  u.advance(86400000-1)
  assert.equal((await u.auto()).checkedAt,state.checkedAt)
  assert.equal(u.calls.length,6)
  u.advance(1)
  assert.equal((await u.auto()).checkedAt,state.checkedAt+86400000)
  assert.equal(u.calls.length,12)
})

test('새 안정판은 태그에서 검증한 커밋에 고정된 명령만 제공한다',async()=>{
  const responses=release(),u=fixture(responses)
  const state=await u.request({action:'enable'})
  assert.deepEqual(u.calls,Object.keys(responses).map(path=>api+path))
  assert.equal(state.status,'available')
  assert.equal(state.latest,next)
  assert.equal(state.commit,commit)
  assert.equal(state.releaseUrl,responses['/releases/latest'].html_url)
  assert.equal(state.installCommand,'orca plugin install '+repo+' --ref '+commit+' --environment local --json')
  await assert.rejects(u.request({action:'install'}))
  assert.equal(u.calls.length,6)
})

test('권한 구성이 달라진 새 버전은 별도 승인 대상으로 표시한다',async()=>{
  const u=fixture(release(next,{capabilities:[]}))
  assert.equal((await u.request({action:'enable'})).status,'approval')
})

test('오프라인에서는 오류를 표시하고 설치 명령을 제공하지 않는다',async()=>{
  const u=fixture(null)
  const state=await u.request({action:'enable'})
  assert.equal(state.status,'error')
  assert.deepEqual(u.calls,[api])
  noCommand(state)
})

test('설정 저장 실패 후에는 자동 확인을 시작하지 않는다',async()=>{
  let calls=0
  const u=createUpdates({manifest,load:async()=>null,save:async()=>{throw Error('저장 실패')},
    fetch:async()=>{calls++; throw Error('호출 금지')}})
  const state=await u.request({action:'enable'})
  assert.equal(state.status,'error')
  assert.equal(state.enabled,false)
  await u.auto()
  assert.equal(calls,0)
})

test('확인 도중 비활성화하면 늦게 도착한 결과가 설정을 되돌리지 않는다',async()=>{
  const started=Promise.withResolvers(),response=Promise.withResolvers()
  const u=createUpdates({manifest,load:async()=>null,save:async()=>{},
    fetch:async(_,options)=>{started.resolve(options.signal); return response.promise}})
  const pending=u.request({action:'enable'})
  const signal=await started.promise
  assert.equal((await u.request({action:'read'})).status,'checking')
  assert.equal((await u.request({action:'disable'})).status,'disabled')
  assert(signal.aborted)
  response.resolve(Response.json(release()['']))
  assert.equal((await pending).status,'disabled')
  noCommand(await u.request({action:'read'}))
})

for(const [name,alter] of [
  ['소유자 변경',r=>{r[''].owner.login='other'}],
  ['릴리스 주소 변경',r=>{r['/releases/latest'].html_url+='/other'}],
  ['태그 참조 불일치',r=>{r['/git/ref/tags/v'+next].ref='refs/tags/v0.0.0'}],
  ['매니페스트 내용 변조',r=>{Object.values(r).at(-1).content=Buffer.from(JSON.stringify({...manifest,version:next,name:'변경'})).toString('base64')}]
]){
  test(name+' 시 이전 설치 명령도 제거한다',async()=>{
    const responses=release(),u=fixture(responses)
    assert.equal((await u.request({action:'enable'})).status,'available')
    alter(responses)
    const state=await u.request({action:'check'})
    assert.equal(state.status,'error')
    noCommand(state)
  })
}
