import {spawnSync} from 'node:child_process';

export const bundleID='local.codextoolbox.promptlarim';

export function selectIdentity(list,preferred='') {
  const matches=list.matchAll(/^\s*\d+\)\s+([a-f0-9]{40})\s+"Apple Development: [^"\r\n]+"\s*$/gmi);
  const ids=new Set(Array.from(matches,m=>m[1].toUpperCase()));
  if (preferred && ids.has(preferred.toUpperCase())) return preferred.toUpperCase();
  if (preferred) throw new Error('TOOLBOX_SIGN_IDENTITY geçerli bir Apple Development kimliği olmalı.');
  if (!ids.size) throw new Error('Geçerli Apple Development kimliği yok. İmzasız güncelleme durduruldu.');
  if (ids.size!==1) throw new Error('Birden çok kimlik bulundu. TOOLBOX_SIGN_IDENTITY ile kullanılacak sertifikayı seç.');
  return [...ids][0];
}

export function localIdentity() {
  const result=spawnSync('/usr/bin/security',['find-identity','-v','-p','codesigning'],{encoding:'utf8'});
  if (result.status!==0) throw new Error('İmzalama kimlikleri okunamadı.');
  return selectIdentity(result.stdout,process.env.TOOLBOX_SIGN_IDENTITY);
}

function codesign(args,error) {
  const result=spawnSync('/usr/bin/codesign',args,{encoding:'utf8'});
  if (result.status!==0) throw new Error(error);
  return result.stdout+result.stderr;
}

function verify(app) {
  codesign(['--verify','--strict','-R','=anchor apple generic and identifier "'+bundleID+'"',app],
    'Uygulamanın imzası veya kimliği beklenenle eşleşmiyor.');
  const info=codesign(['--display','--verbose=3','-r-',app],'İmza bilgisi okunamadı.');
  const requirement=info.match(/^(?:# )?designated => (identifier .+)$/m)?.[1];
  if (!/^Authority=Apple Development: /m.test(info) || !requirement)
    throw new Error('Güncellemeler için kalıcı bir Apple Development imzası gerekli.');
  return requirement;
}

export function signWatcher(binary,identity) {
  const id=bundleID+'.watcher';
  codesign(['--force','--sign',identity,'--identifier',id,'--timestamp=none',binary],'Yardımcı imzalanamadı.');
  codesign(['--verify','--strict','-R','=anchor apple generic and identifier "'+id+'"',binary],'Yardımcı imzası geçersiz.');
}

export function signRelease(app,identity) {
  codesign(['--force','--sign',identity,'--timestamp=none',app],'Apple Development ile imzalama başarısız oldu.');
  verify(app);
}

// Check both directions so a different or more permissive identity cannot replace a working app.
export function verifyUpgrade(previous,next) {
  const before=verify(previous);
  const after=verify(next);
  const mismatch='İki sürüm aynı imza kimliğine sahip değil. Güncelleme durduruldu.';
  codesign(['--verify','--strict','-R','='+before,next],mismatch);
  codesign(['--verify','--strict','-R','='+after,previous],mismatch);
}
