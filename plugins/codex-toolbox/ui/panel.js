import { connect, refresh } from './host.js';

const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const stamp = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const format = value => Number.isFinite(value) ? number.format(value) : '—';
const estimate = value => value > 0 && value < 0.01 ? '<0.01' : format(value);
let connected=false,reading=false,thread,timer,revision=0;

function status(message) {
  $('metrics').hidden=!!message;
  $('status').textContent=message;
  $('status').hidden=!message;
}

function show({thread:id,usage,weekly,credits}) {
  revision++;
  if (!id) return status('Open this panel in a Codex chat to see its usage.');
  if (thread && id!==thread) return status('The chat changed. Reopen the panel in the current chat.');
  thread=id;
  if (!usage) return status('No usage recorded for this chat yet.');
  const {input,cached,output}=usage.total;
  $('total').textContent=format(input);
  $('uncached').textContent=cached==null ? '—' : format(input-cached);
  $('cache').textContent=format(cached);
  $('output').textContent=format(output);
  $('portion').parentElement.hidden=cached==null || !input;
  $('portion').style.width=(input && cached!=null ? 100*(1-cached/input) : 0)+'%';

  $('weekly').textContent=weekly ? estimate(weekly.chatPercent)+'%' : '—';
  $('quota-note').textContent=weekly
    ? 'Estimate for this chat · Resets '+stamp.format(weekly.resetsAt*1000)
    : 'Waiting for enough local data to estimate this chat’s share.';
  $('credits').textContent=credits ? estimate(credits.total) : '—';
  $('cost-note').textContent=credits
    ? 'Based on Standard rates. Actual charges may vary.'
    : 'The Standard estimate needs complete model and token records.';
  $('rates').hidden=!credits;
  if (credits) {
    $('fresh-cost').textContent=estimate(credits.uncached);
    $('cached-cost').textContent=estimate(credits.cached);
    $('output-cost').textContent=estimate(credits.output);
  }
  $('timestamp').textContent=usage.at ? 'Last recorded '+stamp.format(new Date(usage.at)) : '';
  status('');
}

function schedule() {
  clearTimeout(timer);
  if (!document.hidden) timer=setTimeout(update,6000);
}
async function update() {
  if (!connected || reading) return;
  reading=true;
  $('refresh').disabled=true;
  const current=revision;
  try {
    const result=await refresh();
    if (current===revision) show(result);
  } catch {
    if (current===revision) status('Could not read usage. Try refreshing.');
  } finally {
    reading=false;
    $('refresh').disabled=false;
    schedule();
  }
}
$('refresh').onclick=update;
document.addEventListener('visibilitychange',()=>{
  if (document.hidden) clearTimeout(timer);
  else update();
});
window.addEventListener('pagehide',()=>clearTimeout(timer));
window.addEventListener('pageshow',e=>{if(e.persisted) update()});
connect(show).then(()=>{
  connected=true;
  $('refresh').disabled=false;
  if (revision) schedule();
  else update();
}).catch(()=>{
  status('Could not connect. Reopen the panel in Codex.');
});
