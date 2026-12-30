import type { Mapping, Snapshot, Session } from '../types/model'

export function sample(now: number) {
  const names = ['총괄팀장','서비스 기획','UI 디자인','UX 설계','프론트엔드','백엔드','모바일 개발','데이터베이스','코드 검토','API 테스트','품질 검증','배포 자동화']
  const teams = ['01  운영 기획','02  제품 디자인','03  개발','04  품질 관리']
  const states: Session['state'][] = ['working','done','working','waiting','working','working','blocked','done','waiting','error','done','waiting']
  const data: Snapshot = {
    at: now, workspaceId: 'demo',
    bots: names.map((name,i) => ({ name, id: 'BOT-' + String(i+1).padStart(2,'0'), paused: false })),
    sessions: states.map((state,i) => ({ state, id: 'session-' + i, since: now-20000, assigned: true }))
  }
  const bots = data.bots!.map(({id},i) => ({ id, team: teams[i<2?0:i<4?1:i<8?2:3], sessionId: 'session-' + i }))
  const map: Mapping = { workspaceId: 'demo', bots, flows: [2,4,5,6].map(i => ({
    from: bots[0].id, to: bots[i].id, sessionId: bots[i].sessionId, taskId: 'T-' + i,
    since: now-20000, at: now, direction: i === 5 ? 'reply' : 'order'
  })) }
  return { data, map }
}
