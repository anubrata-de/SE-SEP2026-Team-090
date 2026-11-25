const fs = require('fs');
const path = require('path');
const { chromium } = require('/Users/samyabrataroy/.npm/_npx/f0a362733743bae2/node_modules/playwright');
const dir = __dirname;
const log = fs.readFileSync(path.join(dir, 'execution.log'), 'utf8');
const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const lines = log.trimEnd().split('\n');
const style = `<style>body{margin:0;background:#0c1422;color:#e2e8f0;font:15px/1.55 monospace;padding:32px}h1{font:600 26px system-ui;margin:0 0 8px}p{font:15px system-ui;color:#a8bacf;margin:0 0 24px}pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;font:14px/1.6 monospace}.pass{color:#79e6a6}.fail{color:#ff9191}header{border-bottom:1px solid #334155;padding-bottom:16px;margin-bottom:22px}</style>`;
const format = content => escape(content).replace(/\bPASSED\b/g, '<span class="pass">PASSED</span>').replace(/\bFAILED\b/g, '<span class="fail">FAILED</span>');
function html(title, subtitle, content){return `<!doctype html><meta charset="utf-8">${style}<header><h1>${title}</h1><p>${subtitle}</p></header><pre>${format(content)}</pre>`;}
(async()=>{
 const browser = await chromium.launch({headless:true, channel:'chrome'});
 const page = await browser.newPage({viewport:{width:1700,height:1100},deviceScaleFactor:1});
 async function capture(name, title, subtitle, content){
  const document = html(title, subtitle, content);
  fs.writeFileSync(path.join(dir,name+'.html'), document);
  await page.setContent(document);
  await page.screenshot({path:path.join(dir,name+'.png'),fullPage:true});
 }
 const outcome = lines.filter(l=>/\d+ passed|\d+ failed|Exit code:|Finished:/.test(l));
 await capture('00-summary','PostgreSQL test execution — summary','Actual pytest output • team upstream/main • commit 7538ff7', [...lines.slice(0,7),'',...lines.slice(8,16),'',...outcome].join('\n'));
 await capture('01-full-execution','PostgreSQL test execution — complete log','Screenshot of the saved execution log; includes every test result and final outcome.',log);
 for(let i=0;i<lines.length;i+=38){
  const number=String(Math.floor(i/38)+1).padStart(2,'0');
  await capture('page-'+number,'PostgreSQL test execution — page '+number,`upstream/main @ 7538ff7 • original log lines ${i+1}–${Math.min(i+38,lines.length)}`,lines.slice(i,i+38).join('\n'));
 }
 await browser.close();
 console.log('Captured summary, full execution, and '+Math.ceil(lines.length/38)+' readable pages.');
})().catch(error=>{console.error(error);process.exit(1)});
