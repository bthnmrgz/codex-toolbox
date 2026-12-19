// Relative capacities for the same workload on Plus, Pro 100, Pro 200, Pro 500.
// ModelDial, Dec 19 2026, monthly token equivalents in units of 100M.
// https://modeldial.com/en/subscriptions/codex?currency=USD&period=month&provider=OpenAI&view=catalog
// Only ratios matter: the time conversion cancels. These independent estimates
// include extrapolations (especially Pro 100). They are not token limits.
const capacity=new Map([
  ['gpt-6.3-astra',[5.43,30.14,60.27,141.22]],
  ['gpt-6.2-sol',  [11.61,117.64,235.29,564.87]],
  ['gpt-6.2-astra',[2.59,26.26,52.52,126.09]],
  ['gpt-5.6-sol',  [7.15,77.79,155.58,401.15]],
  ['gpt-6-sol',    [11.23,113.07,226.14,583.1]],
  ['gpt-6-astra',  [1.85,19,38,92]],
  ['gpt-6.1-terra',[20.59,204,408,1052]],
  ['gpt-6.1-sol',  [10.29,102,204,526]]
]);
const plans=['Plus','Pro 100','Pro 200','Pro 500'];
const tiers=new Map([
  ['plus',0], ['prolite',1], ['pro100',1], ['pro',2], ['pro200',2], ['promax',3], ['pro500',3]
]);

export function comparePlans(plan,model,chatPercent) {
  if (typeof plan!=='string' || !Number.isFinite(chatPercent) || chatPercent<0 || chatPercent>100) return null;
  const current=tiers.get(plan.toLowerCase().replace(/[-_ ]/g,''));
  const limits=capacity.get(model);
  if (current==null || !limits) return null;
  const [,generation,family]=model.split('-');
  return {
    model:'GPT-'+generation+' '+family[0].toUpperCase()+family.slice(1),
    rows:plans.map((plan,i)=>({
      plan, current:i===current, percent:chatPercent*(limits[current]/limits[i])
    }))
  };
}
