import {test,assert} from 'orca/testing'
import { previews,redact } from '../src/utils/roster.mjs'


const bot={id:'x',name:'선택',paused:false}
const chat={id:'chat',home:true,lastActivityAt:Date.now(),closed:false,lastSaid:'작업 중',lastAsked:'표시 금지'}
test('선택한 봇의 최근 답변만 표시하고 닫힌 채팅과 다른 봇은 제외한다',()=>{
  const result={bot:bot.name,chats:[chat,{...chat,closed:true},{...chat,botId:'z'},{...chat,id:'bot-group-member-x'}]}
  assert.deepEqual(previews({ok:true,result},bot),[{kind:'홈 채팅 최근 답변 · 마지막 활동',at:chat.lastActivityAt,text:'작업 중'}])
  assert.throws(()=>previews({ok:false,result},bot))
  assert.throws(()=>previews({ok:true,result},{...bot,name:'다른 봇'}))
})
test('민감한 답변은 숨기고 긴 미리보기 길이를 제한한다',()=>{
  for(const value of ['비밀번호 예시','Authorization: abc','api_key=example','sk-example123456','OTP: 123456']){
    assert(redact(value).startsWith('[민감한'))
  }
  assert.equal(redact('가'.repeat(2500)).length,2000)
})
