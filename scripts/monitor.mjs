import { readBridge, submit } from '../src/utils/bridge.mjs'
import { readBots } from '../src/utils/roster.mjs'

const [mode,...args] = process.argv.slice(2)
try {
  const bots = await readBots()
  const known = id => bots.some(b=>b.id===id)
  if (mode === 'home' && args.length === 2 && known(args[0])) {
    await submit({botId:args[0],homeId:args[1]==='-' ? null : args[1]})
  } else if (mode === 'receipt' && args.length === 2 && known(args[0]) && known(args[1])) {
    const [from,to] = args
    let json = ''
    for await (const chunk of process.stdin) {
      json += chunk
      if (json.length>512) throw Error()
    }
    const result = JSON.parse(json)
    if (Object.keys(result).sort().join(' ')!=='messageId ok' || result.ok!==true) throw Error()
    const requestId = result.messageId
    await submit({from,to,requestId,status:'ordered',source:'receipt',at:Date.now()})
    console.log(requestId)
  } else if (mode === 'signal' && args.length === 3 && known(args[0])) {
    const [worker,requestId,status] = args
    const {pending} = await readBridge()
    const order = pending.find(e=>e.requestId===requestId)
    if (!order || order.to!==worker || !known(order.from) ||
        !['started','progress','replied','stopped','error'].includes(status)) throw Error()
    const [from,to] = status==='replied'?[worker,order.from]:[order.from,worker]
    await submit({from,to,requestId,status,source:'signal',at:Date.now()})
  } else if (mode === 'event' && args.length === 5 && known(args[0]) && known(args[1])) {
    const [from,to,requestId,status,at] = args
    if (!/^\d{13}$/.test(at) || Date.now()-Number(at)>=86400000) throw Error()
    await submit({from,to,requestId,status,at:Number(at)})
  } else throw Error()
  console.log('로컬 메타데이터를 등록했습니다.')
} catch {
  console.error('등록 실패. 봇 ID, 상태 순서, 시각, 파일 한도와 읽기 권한을 확인하세요.')
  process.exitCode = 1
}
