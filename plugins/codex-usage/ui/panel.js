import { ask, canAsk, connect, refresh } from './host.js';

const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const stamp = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const format = value => Number.isFinite(value) ? number.format(value) : '—';
const estimate = value => value > 0 && value < 0.01 ? '<0.01' : format(value);
function apiPrice(value) {
  if (!Number.isFinite(value) || value<0) return 'unavailable';
  if (value>0 && value<0.0001) return '<$0.0001';
  const digits=value>0 && value<0.01 ? 4:2;
  return '≈ '+value.toLocaleString('en-US',{style:'currency',currency:'USD',
    minimumFractionDigits:digits,maximumFractionDigits:digits});
}
let connected=false,reading=false,thread,timer,revision=0;
let asking=false,hasQuestion=false;

function showAction() {
  $('explanation').hidden=!(connected && canAsk() && hasQuestion);
}

function status(message) {
  if (message) {
    hasQuestion=false;
    $('feedback').textContent='';
    showComparison(null);
  }
  showAction();
  $('metrics').hidden=!!message;
  $('status').textContent=message;
  $('status').hidden=!message;
}

function showComparison(weekly) {
  const {model,rows}=weekly?.comparison ?? {};
  const available=!!model && Array.isArray(rows) && rows.length>0
    && rows.every(row=>row?.plan && Number.isFinite(row.percent) && row.percent>=0)
    && rows.filter(row=>row.current).length===1;
  $('plans').hidden=$('source').hidden=!available;
  $('plans').replaceChildren();
  if (!available) {
    $('comparison-note').textContent=weekly
      ? 'No comparison available for this plan or model.'
      : 'Compare plans once this chat has a weekly estimate.';
    return;
  }
  $('comparison-note').textContent='This chat’s weekly share by plan · Unofficial estimates based on '+model+'.';
  for (const {plan,percent,current} of rows) {
    const row=$('plan-row').content.firstElementChild.cloneNode(true);
    row.querySelector('span').textContent=plan;
    row.querySelector('dd').textContent=estimate(percent)+'%';
    if (current) row.classList.add('current');
    else row.querySelector('small').remove();
    row.style.setProperty('--portion',Math.min(percent,100)+'%');
    $('plans').append(row);
  }
}

function show({thread:id,usage,weekly,credits,question}) {
  revision++;
  if (!id) return status('Open this panel in a Codex chat to see its usage.');
  if (thread && id!==thread) return status('The chat changed. Reopen the panel in the current chat.');
  thread=id;
  if (!usage) return status('No usage recorded for this chat yet.');
  hasQuestion=typeof question==='string' && !!question.trim();
  const {input,cached,output}=usage.total;
  $('total').textContent=format(input);
  $('uncached').textContent=cached==null ? '—' : format(input-cached);
  $('cache').textContent=format(cached);
  $('output').textContent=format(output);
  $('portion').parentElement.hidden=cached==null || !input;
  $('portion').style.width=(input && cached!=null ? 100*(1-cached/input) : 0)+'%';

  if (!Number.isFinite(weekly?.chatPercent) || weekly.chatPercent<0) weekly=null;
  $('weekly').textContent=weekly ? estimate(weekly.chatPercent)+'%' : '—';
  const reset=new Date(weekly?.resetsAt*1000);
  $('quota-note').textContent=weekly
    ? 'Estimate for this chat'+(Number.isFinite(reset.getTime()) ? ' · Resets '+stamp.format(reset) : '')
    : 'Waiting for enough local data to estimate this chat’s share.';
  showComparison(weekly);
  $('credits').textContent=credits ? estimate(credits.total) : '—';
  $('cost-note').textContent=credits
    ? 'Standard API equivalent '+apiPrice(credits.apiUSD)+' · Estimate only'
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
  if (!document.hidden && !asking) timer=setTimeout(update,6000);
}
async function update() {
  if (!connected || reading || asking) return;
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
$('explain').onclick=async event=>{
  if (!event.isTrusted || asking || document.hidden || $('explanation').hidden) return;
  asking=true;
  $('explain').disabled=true;
  const feedback=$('feedback');
  feedback.textContent='Checking this chat…';
  // Invalidate any older poll. Only send the question returned by the fresh
  // host-scoped read, never a cached question or a caller-supplied chat ID.
  const current=++revision;
  let sending=false;
  try {
    const latest=await refresh();
    if (current!==revision || document.hidden) {
      feedback.textContent='Chat changed. Nothing sent.';
      return;
    }
    show(latest);
    if ($('explanation').hidden) return;
    sending=true;
    feedback.textContent='Asking Codex…';
    feedback.textContent=await ask(latest.question) ? 'Sent to this chat.' : 'Codex declined the question.';
  } catch {
    feedback.textContent=sending ? 'Check the chat to confirm delivery.' : 'Could not verify the chat. Nothing sent.';
  } finally {
    asking=false;
    schedule();
    // A fast host response must not turn a double-click into two requests.
    setTimeout(()=>{$('explain').disabled=false},1200);
  }
};
$('refresh').onclick=update;
document.addEventListener('visibilitychange',()=>{
  if (document.hidden) {clearTimeout(timer);revision++}
  else update();
});
window.addEventListener('pagehide',()=>clearTimeout(timer));
window.addEventListener('pageshow',e=>{if(e.persisted) update()});
connect(show).then(()=>{
  connected=true;
  showAction();
  $('refresh').disabled=false;
  if (revision) schedule();
  else update();
}).catch(()=>{
  status('Could not connect. Reopen the panel in Codex.');
});
