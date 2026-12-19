import { DatabaseSync } from 'node:sqlite';
import { closeSync, constants, fstatSync, openSync, readSync, readdirSync, realpathSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

const threadPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function threadKey(value) {
  return typeof value === 'string' && threadPattern.test(value) ? value.toLowerCase() : null;
}

// Only accept the host's exact id. A neighboring session can be active at the same time.
export function resolveFile(home, id) {
  const suffix = '-' + id + '.jsonl';
  const roots = ['sessions', 'archived_sessions'];
  function accept(file) {
    if (!file || !basename(file).startsWith('rollout-') || !file.endsWith(suffix)) return null;
    try {
      const path = realpathSync(file);
      const parent = relative(realpathSync(home), path).split(sep)[0];
      return roots.includes(parent) && path.endsWith(suffix) ? path : null;
    } catch { return null; }
  }
  // Try current-to-old state indexes read-only. Never query a title or a message.
  const indexes = readdirSync(home).filter(name => /^state_\d+\.sqlite$/.test(name))
    .sort((a,b) => b.localeCompare(a, 'en', {numeric: true}));
  for (const index of indexes) {
    let db;
    try {
      db = new DatabaseSync(join(home, index), {readOnly:true});
      const row = db.prepare('SELECT rollout_path FROM threads WHERE id = ?').get(id);
      const path = accept(row?.rollout_path);
      if (path) return path;
    } catch { /* Index can be locked or absent. */ }
    finally { db?.close(); }
  }
  // A UUIDv7 contains the creation time. Allow for either local or UTC file dates.
  if (id[14] !== '7') return null;
  const start = parseInt(id.replaceAll('-', '').slice(0,12), 16);
  for (const shift of [0, -1, 1]) {
    const date = new Date(start + shift * 86400000).toISOString().slice(0,10);
    const dir = join(home, 'sessions', ...date.split('-'));
    try {
      const files = readdirSync(dir).filter(name => name.endsWith(suffix));
      if (files.length === 1) return accept(join(dir,files[0]));
    } catch { /* Not all days contain a session. */ }
  }
  return null;
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function breakdown(value) {
  const input = count(value?.input_tokens);
  if (input == null) return null;
  const cached = count(value.cached_input_tokens);
  return { input, cached:cached <= input ? cached : null, output:count(value.output_tokens) };
}

function decode(line) {
  if (!line.includes('token_count') || !line.includes('event_msg')) return null;
  try {
    const { type, payload, timestamp } = JSON.parse(line);
    if (type !== 'event_msg' || payload?.type !== 'token_count') return null;
    const info = payload.info;
    const last = breakdown(info?.last_token_usage);
    const total = breakdown(info?.total_token_usage);
    if (!total || !last) return null;
    return { last, total, window:count(info.model_context_window),
      at:Number.isFinite(Date.parse(timestamp)) ? new Date(timestamp).toISOString() : null };
  } catch { return null; }
}

// Read backwards in bounded chunks. Only completed event lines can update the counter.
// Long tool outputs (e.g. image data) are skipped without buffering the whole file.
function newestEvent(fd, size) {
  const block = Buffer.alloc(64 * 1024);
  let tail = '';
  let skip = true;
  let pos = size;
  while (pos > 0) {
    const length = Math.min(pos,block.length);
    pos -= length;
    if (readSync(fd,block,0,length,pos) !== length) return null;
    // LF and all metric names use ASCII. latin1 preserves split UTF-8 bytes at block boundaries.
    const parts = block.toString('latin1',0,length).split('\n');
    for (let i=parts.length-1; i>=0; --i) {
      if (!skip) {
        tail = parts[i] + tail;
        if (tail.length > 256 * 1024) { skip = true; tail = ''; }
      }
      if (i > 0 || pos === 0) {
        if (!skip) {
          const metric = decode(tail);
          if (metric) return metric;
        }
        skip = false;
        tail = '';
      }
    }
  }
  return null;
}

export function usageReader(home) {
  const cache = new Map();
  return function usage(threadId) {
    const id = threadKey(threadId);
    if (!id) return null;
    const old = cache.get(id);
    let fd;
    try {
      const path = old?.path ?? resolveFile(home, id);
      if (!path) return null;
      fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      const stat = fstatSync(fd);
      if (!stat.isFile()) return null;
      const tag = [stat.ino,stat.mtimeMs,stat.size].join('/');
      if (old?.tag === tag) return old.value;
      const header = Buffer.alloc(Math.min(stat.size,4096));
      readSync(fd,header,0,header.length,0);
      const first = header.toString('utf8').split('\n',1)[0];
      const owner = first.match(/"payload"\s*:\s*\{[^{}]*?"id"\s*:\s*"([0-9a-f-]+)"/i);
      if (!/"type"\s*:\s*"session_meta"/.test(first) || owner?.[1]?.toLowerCase() !== id) {
        cache.delete(id);
        return null;
      }
      const value = newestEvent(fd,stat.size);
      if (cache.size >= 8 && !cache.has(id)) cache.delete(cache.keys().next().value);
      cache.set(id,{path,tag,value});
      return value;
    } catch {
      cache.delete(id);
      return null;
    } finally { if (fd != null) closeSync(fd); }
  };
}
