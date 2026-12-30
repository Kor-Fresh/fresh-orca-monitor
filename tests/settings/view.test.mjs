import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {panelView} from '../../src/utils/bridge.mjs'

test('별도 저장소에서 재시작, 작업공간 격리, 손상과 불필요한 필드 거절',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'bot-view-'))
  const previous=process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA=dir
  try {
    const view={version:1,query:'FE',filter:'working',selected:'bot',detail:true,
      folded:['팀'],collapsed:['a'],mapping:false,example:false,x:0,y:250,log:18,offsets:[['bot',42]]}
    assert.equal(await panelView('a'),null)
    await panelView('a',view)
    const fresh=await import('../../src/utils/bridge.mjs?restart')
    assert.deepEqual(await fresh.panelView('a'),view)
    assert.equal(await fresh.panelView('b'),null)
    for(const change of [{version:2},{filter:'bad'},{messages:['비공개']},{offsets:[['bot',-1]]},{detail:'yes'}]){
      await assert.rejects(panelView('a',{...view,...change}))
    }
    const root=join(dir,'FreshOrcaMonitor')
    const names=await readdir(root)
    assert.equal(names.length,1)
    const file=join(root,names[0])
    assert.deepEqual(JSON.parse(await readFile(file,'utf8')),view)
    for(const raw of ['{','null','{}',JSON.stringify({...view,version:2})]){
      await writeFile(file,raw)
      assert.equal(await fresh.panelView('a'),null)
    }
  } finally {
    if(previous===undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA=previous
    await rm(dir,{recursive:true,force:true})
  }
})
