'use strict';
const { chromium } = require('playwright-core');
(async () => {
  const url = process.env.BRACKET_SITE || 'http://127.0.0.1:3000';
  if (!['localhost','127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Usa un servidor de pruebas local.');
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium', args:['--no-sandbox']});
  try {
    const context = await browser.newContext({serviceWorkers:'block', viewport:{width:1280,height:800}});
    await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
    const page=await context.newPage(); await page.goto(url);
    const rows=[];
    for (const n of [8,16,32,64,128,256,512]) {
      const row=await page.evaluate(n=>{
        const area=document.createElement('div');area.className='bracket';document.body.append(area);
        const t={name:'Medición',id:'bench',format:'knockout',teams:Array.from({length:n},(_,i)=>({id:String(i),name:'Equipo '+i})),rounds:[]};
        const now=()=>performance.now(), start=now();TournamentBracket.prepareRounds(t);
        const generation=now();
        const options={escapeHtml:text=>String(text),readOnly:true,openMatch(){}};
        TournamentBracket.render(t,area,options);void area.offsetHeight;const draw=now();
        TournamentBracket.setWinner(t,0,0,t.rounds[0].matches[0].teamIds[0]);
        TournamentBracket.render(t,area,options);void area.offsetHeight;const edit=now();
        localStorage.setItem('perf-fixture',JSON.stringify(t));const save=now();
        TournamentExport.bracketSvg(t);const svg=now();
        const heap=performance.memory?.usedJSHeapSize;
        area.bracketObserver?.disconnect();area.remove();localStorage.removeItem('perf-fixture');
        return {n,generation:generation-start,render:draw-generation,edit:edit-draw,save:save-edit,svg:svg-save,heap};
      },n);rows.push(row);
    }
    console.log(JSON.stringify(rows));
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
