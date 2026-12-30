export type ModelSettings = { model?:string, effort?:string }
export type LiveRun = {
  kind:'chat'|'worker', id:string, home?:boolean
  runtime?:ModelSettings, configured?:ModelSettings
}
export type Bot = {
  id:string, name:string, paused:boolean, home?:boolean, folder?:string
  activeWorkers?: Array<{dispatchId:string,label:string}>
  configuredModel?:string, configuredEffort?:string, runningModel?:string, runningEffort?:string
  chatState?:Session["state"], liveRuns?:LiveRun[], messages?:{kind:string,at:number,text:string}[]
}
export type Dispatch = {
  source?: 'receipt' | 'signal' | 'inbox'
  from: string, to: string, requestId: string, at: number,
  status: 'waiting' | 'ordered' | 'started' | 'progress' | 'replied' | 'stopped' | 'error'
}
export type Bridge = { live?:boolean, pending?:Dispatch[], homes: { botId: string, homeId: string }[], events: Dispatch[] }
export type Session = {
  id: string, state: 'working' | 'waiting' | 'blocked' | 'done' | 'error' | 'unknown',
  since: number, assigned: boolean
}
export type Preferences = { collapsed?:string[], leader?: string | null, groups:string[], teams: {id:string,team:string}[] }
export type PanelView = {
  version:1, query:string, filter:string, folded:string[], collapsed:string[],
  selected:string, detail:boolean, mapping:boolean, example:boolean,
  x:number, y:number, log:number, offsets:[string,number][]
}
export type PreferenceChange = {id:string,collapsed:boolean} | { id:string, leader:boolean, team?:string } | {id:string, team:string, before?:string} |
  {group:string, name:string}
export type Snapshot = {
  preferences?: Preferences | null
  bridge?: Bridge | null
  workerSince?: number
  workspaceId: string, bots: Bot[] | null, sessions: Session[] | null, at: number
}
export type Mapping = {
  workspaceId: string,
  bots: { id: string, team: string, sessionId?: string }[],
  flows: { from: string, to: string, taskId: string, sessionId: string, since: number,
    at: number, direction: 'order' | 'reply' }[]
}
