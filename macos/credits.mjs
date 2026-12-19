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

export function estimateCredits(calls,totals) {
  if (!valid(totals.input,totals.cached,totals.output)) return null;
  const models=new Set();
  let input=0,hits=0,generated=0;
  let uncached=0,cached=0,output=0;
  for (const call of calls) {
    if (call.end>totals.input) break;
    const rate=standardRate(call.model);
    const i=call.usage.input,c=call.usage.cached,o=call.output;
    if (!rate || !valid(i,c,o)) return null;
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
    rates:models.size===1?standardRate(models.values().next().value):null};
}
