import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

// 미리보기와 같은 방식으로 패널을 불러오고 실제 Orca 대신 메모리에서만 설정을 변경한다.
const js=['store/board','components/theme','components/routes','views/panel'].map(name=>
  stripTypeScriptTypes(readFileSync('src/'+name+'.ts','utf8'))
    .replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')

async function verify(){
  if(!document.hasFocus()) await new Promise(resolve=>{
    window.addEventListener('focus',resolve,{once:true})
    setTimeout(resolve,1000)
  })
  if(!document.hasFocus()){
    document.body.textContent=JSON.stringify([{name:'검사 전 문서 포커스 없음',ok:false}])
    return
  }
  const checks=[]
  const check=(name,ok,value)=>checks.push({name,ok,value})
  const at=Date.now()
  const bots=['a','b','c'].map(id=>({id,name:id,paused:false,
    messages:[{kind:'홈 채팅 최근 답변',at,text:'가'.repeat(1800)}]}))
  const events=['b','c','c'].map((to,i)=>({from:'a',to,requestId:'msg_'+i,status:'started',source:'inbox',at}))
  data={bots,at,sessions:null,workspaceId:'w',preferences:{groups:[],teams:[],leader:'a'},bridge:{homes:[],events}}
  window.orca={plugin:{request:async(_,change)=>({...data.preferences,collapsed:change.collapsed?[change.id]:[]})}}
  const body=id=>get('messages-'+id)
  const toggle=()=>body('b').parentElement.querySelector('.toggle')
  draw()
  body('b').scrollTop=80
  body('c').scrollTop=40
  body('b').focus()
  bots[1].messages[0].text+='추가'
  draw()
  check('갱신 후 본문 포커스',document.activeElement===body('b'),document.activeElement.id)
  toggle().focus()
  toggle().click()
  await Promise.resolve()
  bots[1].messages[0].text+='새 답변'
  draw()
  check('접힌 동안 갱신',body('b').hidden && !body('c').hidden && body('b').textContent.includes('새 답변'))
  check('접기 버튼 포커스',document.activeElement===toggle(),document.activeElement.tagName)
  toggle().click()
  await Promise.resolve()
  const offsets=[body('b').scrollTop,body('c').scrollTop]
  check('펼친 후 읽던 위치',offsets[0]===80 && offsets[1]===40 && body('b').textContent.includes('새 답변'),offsets)
  const button=()=>get('totals').querySelector('.all')
  button().focus()
  bots[2].messages[0].text+='추가'
  draw()
  check('필터 포커스',document.activeElement===button(),document.activeElement.tagName)

  // 한 프레임씩 그려서 회신 만료 전후의 진행선과 화살촉을 비교한다.
  const lines=()=>{
    draw()
    frame(performance.now())
    return [...document.querySelectorAll('#tree svg g')].map(g=>{
      const path=g.querySelector('path')
      const end=path.getPointAtLength(path.getTotalLength())
      return {color:g.getAttribute('stroke'),side:path.getPointAtLength(path.getTotalLength()/2).x<get('tree').clientWidth/2,
        tip:end.x+','+end.y}
    })
  }
  const initial=lines()
  check('같은 목적지 화살촉 분리',initial.length===3 && new Set(initial.map(l=>l.tip)).size===3,initial)
  events.push({...events[0],from:'b',to:'a',status:'replied',at:Date.now()})
  const replying=lines()
  events.at(-1).at-=13000
  const remaining=lines()
  const stable=rows=>rows.map(l=>[l.color,l.side]).sort()
  const expected=stable(initial.filter(l=>replying.some(r=>r.tip===l.tip)))
  check('회신 만료 후 좌우와 색상',replying.length===3 && remaining.length===2 &&
    JSON.stringify(expected)===JSON.stringify(stable(remaining)),{expected,actual:stable(remaining)})
  document.body.textContent=JSON.stringify(checks)
}

const root=mkdtempSync(join(tmpdir(),'monitor-edge-'))
try {
  const file=join(root,'panel.html')
  writeFileSync(file,'<!doctype html><meta charset="utf-8"><body><script type="module">let frame; const requestAnimationFrame=fn=>{frame=fn;return 1};\n'+
    js+'\nawait ('+verify+')()</script>')
  const edge=join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe')
  const dom=execFileSync(edge,['--headless','--no-first-run','--disable-background-networking',
    '--user-data-dir='+join(root,'profile'),'--virtual-time-budget=1500','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,windowsHide:true})
  const results=JSON.parse(dom.match(/<body>(\[.*?\])<\/body>/s)?.[1]??'null')
  if(!results?.length) throw Error('패널 검사 결과 없음')
  console.log(JSON.stringify(results))
  if(results.some(r=>!r.ok)) process.exitCode=1
} finally {
  rmSync(root,{recursive:true,force:true,maxRetries:5})
}
