import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

// 외부 리소스와 실제 호스트 없이 가상 데이터로 패널을 미리 본다.
const js = ['store/board','store/demo','components/theme','components/routes','views/panel'].map(name =>
  stripTypeScriptTypes(readFileSync('src/'+name+'.ts','utf8'))
    .replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')
writeFileSync('output/preview.html', '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bot Monitor · 가상 데이터 미리보기</title><body ><script type="module">'+js+';const fixture=sample(Date.now());data=fixture.data;map=fixture.map;draw();</script>')
