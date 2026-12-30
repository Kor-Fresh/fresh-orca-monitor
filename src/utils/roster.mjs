import { execFile } from 'node:child_process'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

export function modelId(value) {
  return typeof value==='string' && /^[a-z0-9][a-z0-9._:/-]{0,95}$/i.test(value) &&
    !/^(default|auto|codex|claude|unknown)$/i.test(value) && redact(value)===value ? value : undefined
}

const efforts = new Set(['none','minimal','low','medium','high','xhigh','max','ultra','persistent'])

// 한 출처의 명시값만 반환한다. 기본값과 에이전트명으로 빈 필드를 보충하지 않는다.
export function modelSettings(row) {
  const model = modelId(row?.model)
  const effort = row?.effort ?? row?.reasoningEffort
  const settings = {}
  if (model) settings.model = model
  if (efforts.has(effort)) settings.effort = effort
  if (settings.model || settings.effort) return settings
}

export function roster(data) {
  const rows = data?.result?.bots
  if (data?.ok !== true || !Array.isArray(rows)) throw Error()
  const seen = new Set()
  return rows.map(row => {
    const { id, name, paused, chats } = row
    if (typeof id !== 'string' || !/^[\w:-]{1,128}$/.test(id) || seen.has(id) ||
        typeof name !== 'string' || !name.trim() || typeof paused !== 'boolean') throw Error()
    seen.add(id)
    const settings = modelSettings(row)
    return { id, name: name.slice(0, 100), paused,
      ...(settings?.model ? {configuredModel:settings.model} : {}),
      ...(settings?.effort ? {configuredEffort:settings.effort} : {}),
      ...(chats?.home === true ? {home:true} : {}) }
  })
}

export async function query(args) {
  const cli = process.env.ORCA_CLI_COMMAND ||
    join(process.env.LOCALAPPDATA || '', 'Programs/Orca/resources/bin/orca.exe')
  if (!isAbsolute(cli)) throw Error()
  const { stdout } = await promisify(execFile)(cli, [...args, '--environment','local','--json'], {
    windowsHide: true, timeout: 4000, maxBuffer: 8 * 1024 * 1024
  })
  return JSON.parse(stdout)
}

export async function readBots() {
  return roster(await query(['bot','list']))
}

export function redact(value) {
  if (typeof value!=='string' || !value.trim()) return ''
  const normalized = value.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
  if (/password|패스워드|암호|접근[ _-]*키|세션[ _-]*키|인증서|인증키|access[ _-]*key|webhook|https?:\/\/\S+\?|passwd|비밀|비번|토큰|인증\s*(번호|코드|키)|개인\s*키|api[ _-]?key|secret|token|authorization|bearer|private key|cookie|credentials|:\/\/\S+@|\b(?:key|pin|otp|pwd)\s*[:=]|sk-[\w-]{8,}|gh[pousr]_|AKIA|[\w+\/-]{28,}|\b\d{6}\b/i.test(normalized)) {
    return '[민감한 정보가 포함될 수 있어 숨겼습니다.]'
  }
  return normalized.slice(0,2000)
}

export function previews(response,bot) {
  const result = response?.result
  if (response?.ok!==true || result?.bot!==bot.name || !Array.isArray(result.chats)) throw Error()
  return result.chats.filter(c=>c.closed===false && (!c.botId || c.botId===bot.id) &&
    typeof c.id==='string' && !c.id.startsWith('bot-group-member-')).map(c=>({
    kind:(c.home?'홈 채팅':'개별 채팅')+' 최근 답변 · 마지막 활동',
    at:c.lastActivityAt,text:redact(c.lastSaid)
  })).filter(c=>c.text && Number.isSafeInteger(c.at) && c.at>0 && c.at<=Date.now())
    .sort((a,b)=>b.at-a.at).slice(0,3)
}

