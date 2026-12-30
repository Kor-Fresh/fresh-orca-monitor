import { query, readBots } from '../src/utils/roster.mjs'
import { submit } from '../src/utils/bridge.mjs'

// 새 Run의 첫 발송에서만 필요한 선택적 경로다. 전송 응답을 잃어도 재시도하지 않는다.
let attempted = false
try {
  const [recipient,type,subject,body,...extra] = process.argv.slice(2)
  if (extra.length || !['question','handoff'].includes(type) ||
      ![recipient,subject,body].every(s=>s?.trim() && !s.startsWith('-'))) throw Error()
  const bots = await readBots()
  const own = await query(['bot','chats'])
  const sources = bots.filter(b=>b.name===own.result?.bot)
  const targets = bots.filter(b=>b.id===recipient || b.name===recipient)
  if (!own.ok || sources.length!==1 || targets.length!==1 || sources[0]===targets[0] ||
      !targets[0].home || !own.result.chats.some(c=>c.self && !c.closed)) throw Error()
  const from = sources[0].id, to = targets[0].id
  const destination = await query(['bot','chats','--bot',to])
  const homes = destination.result?.chats?.filter(c=>c.home===true && c.closed===false &&
    (!c.botId || c.botId===to) && typeof c.id==='string' && /^[a-z0-9][\w:-]{0,127}$/i.test(c.id) &&
    !c.id.startsWith('bot-group-member-'))
  if (!destination.ok || destination.result?.bot!==targets[0].name || homes?.length!==1 ||
      bots.filter(b=>b.name===targets[0].name).length!==1) throw Error()
  const chatId = homes[0].id
  attempted = true
  const response = await query(['orchestration','send','--to','bot:'+to,'--chat',chatId,'--type',type,'--subject',subject,'--body',body])
  const requestId = response.result?.messageId
  if (!response.ok || !/^msg_[\w-]+$/.test(requestId)) throw Error()
  console.log(requestId)
  await submit({from,to,chatId,requestId,status:'ordered',source:'receipt',at:Date.now()})
} catch {
  console.error(attempted?'발송 결과 또는 기록 확인 불가. 재발송하지 말고 공식 메일함을 확인하세요.':'발송 전 중단. 발신 봇 채팅, 수신 봇 홈과 인수를 확인하세요.')
  process.exitCode = 1
}
