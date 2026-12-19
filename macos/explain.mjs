// Only fixed phrases and validated numbers may cross into the chat. Never
// interpolate the chat title, a turn caption, a filename or command text.
const activities = new Map([
  ['message','kullanıcı mesajları'], ['read','dosya okumaları'], ['search','dosya aramaları'],
  ['edit','dosya değişiklikleri'], ['command','terminal komutları'], ['test','test ve derlemeler'],
  ['image','görsel incelemeleri'], ['plugin','eklenti çağrıları'], ['web','web aramaları'],
  ['context','sohbetin özetlenmesi'], ['agent','alt görevler'], ['tool','araç çağrıları'],
  ['mixed','birden fazla işlem']
]);
const count = n => Number.isSafeInteger(n) && n >= 0;

function activityShare(input, breakdown) {
  if (!input || !Array.isArray(breakdown?.turns) || !count(breakdown.unmapped)) return null;
  const groups = new Map();
  let remaining = input;
  for (const turn of breakdown.turns) {
    if (!Array.isArray(turn?.calls)) return null;
    for (const call of turn.calls) {
      if (!count(call?.input) || !call.input || call.input > remaining) return null;
      remaining -= call.input;
      const label = activities.get(call.kind);
      if (!label) continue;
      const group = groups.get(label) ?? {label, tokens:0, requests:0};
      group.tokens += call.input;
      group.requests++;
      groups.set(label,group);
    }
  }
  if (remaining !== breakdown.unmapped || !groups.size) return null;
  const [top] = [...groups.values()].sort((a,b)=>b.tokens-a.tokens);
  // A request includes history. Its size is not the size of a file or result.
  const share = Math.round(1000*top.tokens/input)/10;
  const percent = share === 0 ? '%0,1’den az' : 'yaklaşık %'+String(share).replace('.',',');
  const activity = top.label[0].toLocaleUpperCase('tr-TR') + top.label.slice(1);
  return `${activity} sonrası ${top.requests} isteğin toplam girdideki payı ${percent}. Buna sohbet geçmişi de dahil.`;
}

export function usageQuestion(usage, breakdown) {
  const {input,cached,output} = usage?.total ?? {};
  if (!count(input) || (output != null && !count(output)) || (!input && !output) ||
      (cached != null && (!count(cached) || cached > input))) return null;
  const cache = cached == null ? '' : ` (önbellekten ${cached}, önbelleksiz ${input-cached})`;
  return [
    'Bu sohbette en çok tokenı ne tüketiyor?',
    `Toplam girdi ${input}${cache}, çıktı ${output ?? 'bilinmiyor'}.`,
    activityShare(input,breakdown) ?? 'İşlem bazında dağılım bilinmiyor.',
    'Sohbetin dilinde iki kısa cümleyle basitçe açıkla ve tek bir tasarruf önerisi ver.',
    'Verilerden anlaşılmıyorsa söyle. Araç kullanma, dosya değiştirme.'
  ].join(' ');
}
