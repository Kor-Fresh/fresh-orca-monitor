import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createRequire,stripTypeScriptTypes} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

// 설치된 Edge와 로컬 playwright-core를 사용하며 실제 호스트와 네트워크를 연결하지 않는다.
const {chromium}=createRequire(import.meta.url)('playwright-core')
const js=['store/board','components/theme','components/routes','views/panel'].map(name=>
  stripTypeScriptTypes(readFileSync('src/'+name+'.ts','utf8'))
    .replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')
const root=mkdtempSync(join(tmpdir(),'monitor-settings-'))
let browser
try {
  const file=join(root,'panel.html')
  writeFileSync(file,'<!doctype html><meta charset="utf-8"><body><script type="module">'+js+'</script>')
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking']})
  const page=await browser.newPage({offline:true,viewport:null,colorScheme:'light'})
  page.setDefaultTimeout(4000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    window.state={configured:false,enabled:false,current:'0.7.0',status:'unconfigured'}
    window.actions=[]
    window.orca={plugin:{on:()=>{},request:async(name,input)=>{
      if(name==='monitor.snapshot') return {workspaceId:'w',sessions:[],bots:[],at:Date.now()}
      if(name!=='monitor.updates') throw Error(name)
      window.actions.push(input.action)
      return window.state
    }}}
  })
  await page.goto(pathToFileURL(file).href)
  const open=()=>page.click('#settings')
  const select=mode=>page.selectOption('#themeMode',mode)
  const scheme=()=>page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme)
  const system=colorScheme=>page.emulateMedia({colorScheme})
  const mode=()=>page.inputValue('#themeMode')
  await open()
  assert.equal(await mode(),'dark')
  assert.equal(await scheme(),'dark')
  assert(await page.isDisabled('#autoUpdate'))
  assert(await page.isDisabled('#checkUpdate'))
  console.log('통과 · 기본 Dark와 미설정 잠금')

  await select('auto')
  assert.equal(await scheme(),'light')
  await system('dark')
  assert.equal(await scheme(),'dark')
  await system('light')
  assert.equal(await scheme(),'light')
  await page.reload()
  await open()
  assert.equal(await mode(),'auto')
  assert.equal(await scheme(),'light')
  console.log('통과 · 자동 테마의 실시간 추종과 재열기')

  for(const fixed of ['light','dark']){
    await select(fixed)
    await system(fixed)
    await system(fixed==='dark'?'light':'dark')
    assert.equal(await scheme(),fixed)
    await page.reload()
    await open()
    assert.equal(await mode(),fixed)
    assert.equal(await scheme(),fixed)
    console.log('통과 · 수동 고정과 복원',fixed)
  }

  await page.click('#closeSettings')
  await page.waitForSelector('#settings:focus')
  await page.evaluate(()=>{window.state={...window.state,configured:true,status:'disabled'}})
  await open()
  assert(await page.isEnabled('#autoUpdate'))
  assert(await page.isDisabled('#checkUpdate'))
  const commit='a'.repeat(40)
  const installCommand='orca plugin install Kor-Fresh/fresh-orca-monitor --ref '+commit+' --environment local --json'
  await page.evaluate(({commit,installCommand})=>{
    window.state={...window.state,enabled:true,status:'available',latest:'0.7.1',commit,installCommand,
      releaseUrl:'https://github.com/Kor-Fresh/fresh-orca-monitor/releases/tag/v0.7.1'}
  },{commit,installCommand})
  await page.check('#autoUpdate')
  assert(await page.isVisible('#release'))
  assert.equal(await page.inputValue('#installCommand'),installCommand)
  assert(await page.locator('#installCommand').evaluate(el=>el.readOnly))
  await page.evaluate(()=>{window.state={...window.state,status:'error'}})
  await page.click('#checkUpdate')
  assert(await page.isHidden('#release'))
  assert.equal(await page.inputValue('#installCommand'),'')
  assert.deepEqual(await page.evaluate(()=>window.actions.filter(a=>a!=='read')),['enable','check'])
  assert.deepEqual(errors,[])
  console.log('통과 · 비활성 잠금, 명령 읽기 전용 표시와 오류 시 제거')
} finally {
  await browser?.close()
  rmSync(root,{recursive:true,force:true,maxRetries:5})
}
