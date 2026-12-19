// Standard-speed credit equivalents per million tokens, checked 2026-12-19.
// https://learn.chatgpt.com/docs/pricing#token-rates
// The plan allowance and speed of a request are not encoded in token totals.
const rates=new Map([
  ['gpt-6.3-astra',[200,10,1000]],['gpt-6.2-astra',[200,10,1000]],
  ['gpt-6.2-sol',[50,2.5,250]],['gpt-6.1-sol',[50,2.5,250]],
  ['gpt-6.1-terra',[25,1.25,125]],['gpt-6-astra',[250,25,1250]],
  ['gpt-6-sol',[50,5,250]],['gpt-6-luna',[2.5,0.25,12.5]],
  ['gpt-5.6-sol',[125,12.5,750]],['gpt-5.6-terra',[50,5,300]],
  ['gpt-5.6-luna',[5,0.5,30]],['gpt-5.5-sol',[125,12.5,625]]
]);

// Standard API USD per 1M tokens [input, cached input, output], 2026-12-19.
// https://developers.openai.com/api/docs/pricing.md
// Keep API prices independent of credit rates. No matching API listing for gpt-5.5-sol.
const apiRates=new Map([
  ['gpt-6.3-astra',[8,0.4,40]],['gpt-6.2-astra',[8,0.4,40]],
  ['gpt-6.2-sol',[2,0.1,10]],['gpt-6.1-sol',[2,0.1,10]],
  ['gpt-6.1-terra',[1,0.05,5]],['gpt-6-astra',[10,1,50]],
  ['gpt-6-sol',[2,0.2,10]],['gpt-6-luna',[0.1,0.01,0.5]],
  ['gpt-5.6-sol',[5,0.5,30]],['gpt-5.6-terra',[2,0.2,12]],
  ['gpt-5.6-luna',[0.2,0.02,1.2]]
]);

export function standardRate(model) {
  return rates.get(model);
}

const count=value=>Number.isSafeInteger(value) && value>=0;
function valid(input,cached,output) {
  return count(input) && count(cached) && count(output) && cached<=input;
}

// Weekly shares use relative weights. A credit estimate additionally needs
// each request's actual model and all three totals for this chat.
export function weight(usage,rate) {
  if (!rate || !usage) return null;
  const {input_tokens:i,cached_input_tokens:c,output_tokens:o}=usage;
  if (!valid(i,c,o)) return null;
  return (i-c)*rate[0]+c*rate[1]+o*rate[2];
}

// Charge the entire individual request at long rates above 272K input tokens,
// including cache reads. Reported writes replace ordinary input at the default
// 30-minute rate. https://developers.openai.com/api/docs/guides/prompt-caching
function apiCost(model,input,cached,output,writes=0) {
  const rate=apiRates.get(model);
  if (!rate || !count(writes) || writes>input-cached) return null;
  const long=input>272000;
  const fresh=input-cached-writes;
  // Accumulate in billionths of a dollar to avoid rounding small calls to zero.
  const inputPrice=Math.round(rate[0]*1000)*(long?2:1);
  const cachedPrice=Math.round(rate[1]*1000)*(long?2:1);
  const outputPrice=Math.round(rate[2]*1000)*(long?1.5:1);
  return fresh*inputPrice+writes*(inputPrice*1.25)+cached*cachedPrice+output*outputPrice;
}

export function estimateCredits(calls,totals) {
  if (!valid(totals.input,totals.cached,totals.output)) return null;
  const models=new Set();
  let input=0,hits=0,generated=0;
  let uncached=0,cached=0,output=0,apiNanos=0;
  for (const call of calls) {
    if (call.end>totals.input) break;
    const rate=standardRate(call.model);
    const i=call.usage.input,c=call.usage.cached,o=call.output;
    if (!rate || !valid(i,c,o)) return null;
    if (apiNanos!==null) {
      const amount=apiCost(call.model,i,c,o,call.writes);
      apiNanos=amount!==null && Number.isSafeInteger(apiNanos+amount) ? apiNanos+amount:null;
    }
    models.add(call.model);
    input+=i;
    hits+=c;
    generated+=o;
    // Cache hits are included in input. Reasoning is included in output.
    uncached+=(i-c)*rate[0];
    cached+=c*rate[1];
    output+=o*rate[2];
  }
  // Don't report a partial estimate as the whole conversation.
  if (!models.size || input!==totals.input || hits!==totals.cached || generated!==totals.output) return null;
  const unit=1_000_000;
  return {uncached:uncached/unit,cached:cached/unit,output:output/unit,
    total:(uncached+cached+output)/unit,models:[...models],
    apiUSD:apiNanos===null?null:apiNanos/1e9,
    rates:models.size===1?standardRate(models.values().next().value):null};
}
