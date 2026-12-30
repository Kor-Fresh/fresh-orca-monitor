export const theme = `
*{box-sizing:border-box}
html{scrollbar-gutter:stable;overflow-x:clip}
body{inline-size:100%;contain:inline-size;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
#log,.messages{scrollbar-gutter:stable;overscroll-behavior:contain}
.toggle{display:block;width:100%;text-align:left;font-size:12px;color:light-dark(#214d82,#b8d5ff);padding:4px 8px}
.messages{margin-top:7px;height:132px;overflow:auto;white-space:pre-wrap;line-height:1.55;background:light-dark(#f0f5fb,#0d1624);border-radius:7px;padding:8px;cursor:auto;user-select:text}
.messages small{display:block;color:light-dark(#365e87,#99bce8);margin-bottom:4px;font-size:11px}
.messages p+p{border-top:1px solid var(--border);margin-top:9px;padding-top:9px}
.model{display:flex;white-space:pre;font-size:13px;font-weight:600;color:light-dark(#244d7c,#bdd8ff);margin-top:5px}
.model>span:first-child{overflow:hidden;text-overflow:ellipsis}
.model>span+span{flex:none}
.workers{list-style:none;margin:6px 0 8px 5px;padding:0;color:var(--tone);font-size:12px}
.workers li{position:relative;padding:6px 0 0 22px}
.workers small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.workers li:before,.workers li:after{content:'';position:absolute;left:0}
.workers li:before{top:0;width:15px;height:14px;border:solid currentColor;border-width:0 0 2px 2px;border-bottom-left-radius:5px}
.workers li:not(:last-child):after{top:11px;bottom:0;border-left:2px solid}
@media(prefers-reduced-motion:no-preference){
  .workers b:before{content:'';position:absolute;left:0;top:12px;width:6px;height:6px;border-radius:50%;background:currentColor;animation:workerFlow 1.6s linear infinite}
  @keyframes workerFlow{from{transform:translateX(-2px)}to{transform:translateX(13px)}}
}
#tree article .row b{min-width:0;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#tree article>small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#tree .row{flex-wrap:nowrap}
#tree .badge{flex-shrink:0}
:root{color-scheme:dark;font:13px/1.5 "Segoe UI","Malgun Gothic",sans-serif;background:light-dark(#f4f7fb,#0d1420);color:light-dark(#192a40,#ecf2ff);--border:light-dark(#c7d3e2,#2c3b52);--dim:light-dark(#485c76,#a1b3cd)}
body{margin:0;padding:clamp(10px,2vw,28px);max-width:1640px;margin-inline:auto}
h1,h2,p{margin:0}h1{font-size:21px;letter-spacing:-.7px}h2{font-size:15px}
header,.row,summary,.tools,.badge{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
header,.row,summary{justify-content:space-between}
small,time,#origin,footer{font-size:12px;color:var(--dim)}
#origin{margin:8px 0 16px;overflow-wrap:anywhere}
button,input,textarea{font:inherit;color:inherit;background:light-dark(#ffffff,#172334);border:1px solid light-dark(#9bacc2,#364964);border-radius:8px;padding:7px 11px;min-width:0}
button,summary{cursor:pointer}button:hover,button[aria-pressed=true]{border-color:light-dark(#235ea5,#719bfd);background:light-dark(#deebff,#1b3459)}
input{flex:1;background:light-dark(#ffffff,#101c2c);min-width:min(160px,100%)}
#totals{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:8px;margin-bottom:14px}
#totals button{display:flex;justify-content:space-between;align-items:center;gap:4px;flex-wrap:wrap}
strong{font-size:20px;color:var(--tone,light-dark(#162b48,#eef5ff))}
.working{--tone:light-dark(#006755,#56e5c0)}.waiting,.blocked{--tone:light-dark(#824600,#ffc469)}.error{--tone:light-dark(#ac1c37,#ff8594)}.done{--tone:light-dark(#1854a1,#94baff)}.paused,.unknown{--tone:light-dark(#465b76,#acbad1)}
main{display:grid;grid-template-columns:minmax(0,1fr) minmax(270px,26%);gap:14px;align-items:start}
section,aside,#mapping{min-width:0;background:light-dark(#ffffff,#151f2f);border:1px solid var(--border);border-radius:13px;overflow:hidden}
.tools,aside h2,#mapping,footer{padding:14px}
#tree{padding:0 14px 14px;background:radial-gradient(light-dark(#c9d6e8,#314059) .75px,transparent 1px) 0 0/17px 17px,light-dark(#f2f6fc,#192638);border-block:1px solid var(--border)}
summary{justify-content:flex-start;padding:16px 0 9px;font-weight:600}
summary:before{content:'▸';color:light-dark(#2a5791,#92b7fc)}details[open]>summary:before{content:'▾'}
.grid{display:grid;gap:10px;grid-template-columns:repeat(auto-fill,minmax(min(222px,100%),1fr))}
article{background:light-dark(#ffffff,#111c2c);border:1px solid light-dark(#b2c3d8,#354761);border-radius:11px;padding:13px;min-width:0;overflow-wrap:anywhere}
article.working{background:light-dark(#eaf7f6,#162c40);border-color:light-dark(#37817c,#327b79)}
.badge{font-size:12px;color:var(--tone);background:color-mix(in srgb,var(--tone) 11%,transparent);padding:3px 8px;border-radius:6px}
.badge:before,.historyDetail:before{content:'';width:6px;height:6px;border-radius:50%;background:var(--tone);display:inline-block}
code{display:block;font:11px/1.5 Consolas,monospace;color:light-dark(#425d7b,#99aecb);margin:7px 0 12px;overflow-wrap:anywhere}
#tree{position:relative;padding:18px 30px 36px}
#tree article.selected{outline:2px solid light-dark(#255cbb,#8ab6ff);outline-offset:2px}
#tree>svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
#tree>.leader{max-width:244px;margin:0 auto 32px;border-color:light-dark(#4877ac,#709ce4);background:light-dark(#deebff,#1b3459)}
#tree .grid{gap:40px 14px;grid-template-columns:repeat(auto-fill,minmax(min(215px,100%),1fr));padding:36px 0 18px}
#tree>details>summary{padding:10px 0 5px;color:light-dark(#244a79,#bbd2f7)}
#tree article{padding:12px;min-height:100px;align-self:start}
#tree article.inflight{border-color:light-dark(#12846d,#53d9bb);background:light-dark(#e4f7f2,#122e35)}
#tree article>small{display:block;margin-top:6px}

#tree .badge{font-size:11px}
#tree .row{gap:4px}
#tree article>small>b{color:light-dark(#006755,#56e5c0)}
#tree>details{padding-bottom:18px}
.options,.rename,.remove{padding:2px 6px;font-size:11px}
.options{order:3}
#tree .group{border:1px solid transparent;border-radius:10px}
.group.target{background:light-dark(#d6edff,#244164);border-color:light-dark(#2279bd,#65bff9)!important}
.before{box-shadow:-4px 0 light-dark(#007763,#54e7c0)}.after{box-shadow:4px 0 light-dark(#007763,#54e7c0)}
.drop{padding:14px;border:1px dashed #657992;text-align:center;border-radius:8px;grid-column:1/-1}
#notice{margin:0 14px 7px;color:light-dark(#234f84,#96c5fc);min-height:18px;font-size:12px}
dialog{background:light-dark(#ffffff,#172436);color:inherit;border:1px solid light-dark(#a7bad1,#465c7b);border-radius:12px;width:min(340px,95vw)}
dialog::backdrop{background:#080f1c99}
dialog label:not([hidden]){display:block;margin:14px 0}
dialog input,select{min-width:0;max-width:100%}
dialog select{padding:6px;border-radius:5px}
dialog input[type=checkbox]{vertical-align:middle}
#tree article[draggable=true]{cursor:grab}
#tree .group summary{overflow-wrap:anywhere}
aside h2{border-bottom:1px solid var(--border)}
#log{max-height:76vh;overflow:auto;padding:0 16px}
#log p{padding:14px 0;border-bottom:1px solid var(--border);overflow-wrap:anywhere}
.historyDetail{color:inherit;font-weight:600;background:none;padding:0;border:0}.historyDetail:before{margin-right:8px}time{float:right}#log small{display:block;margin:5px 0 0 14px}
#mapping{margin-bottom:12px}#mapping summary{padding:0}pre,textarea{width:100%;white-space:pre-wrap;overflow-wrap:anywhere}pre{max-height:200px;overflow:auto}textarea{height:140px}
#message{color:light-dark(#844100,#ffcb82)}#tree>p{padding:24px 0}
@media(max-width:960px){#totals{grid-template-columns:repeat(4,minmax(0,1fr))}main{grid-template-columns:1fr}}
@media(max-width:480px){#totals button{flex-direction:column;padding:5px 1px;font-size:11px}strong{font-size:16px}h1{font-size:17px}.tools input{flex-basis:100%}}
:root[data-theme=light]{color-scheme:light}
@media(prefers-color-scheme:light){:root[data-theme=auto]{color-scheme:light}}
#settings{width:36px;height:36px;padding:0;font-size:21px;line-height:1}
#settingsDialog{width:min(390px,95vw);padding:16px;overflow-wrap:anywhere}
#settingsDialog h3{font-size:14px;border-top:1px solid var(--border);margin:16px 0 8px;padding-top:12px}
#settingsDialog label{margin:12px 0 5px}
#settingsDialog select,#installCommand{display:block;width:100%;font:inherit}
#settingsDialog small:not(:empty){display:block;margin:6px 0}
#updateStatus,#release{margin-top:12px}
#releaseInfo{font:12px/1.5 Consolas,monospace}
#checkUpdate,#selectCommand{margin-top:8px}
#settingsDialog :disabled{cursor:not-allowed;opacity:.65}
#closeSettings{display:grid;place-items:center;width:34px;height:34px;padding:0}
@media(max-width:360px){#settingsDialog button:not(#closeSettings){width:100%}}
`
