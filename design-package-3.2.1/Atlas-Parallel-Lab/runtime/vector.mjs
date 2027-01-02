export const model = 'bge-small-en-v1.5';
export async function vectors(input, timeout = 5000) {
  const url = new URL(process.env.ATLAS_EMBED_URL || 'http://127.0.0.1:18548/v1/embeddings');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password)
    throw Error('LOCAL_ONLY');
  const r = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) throw Error('EMBED_HTTP_' + r.status);
  const b = await r.json();
  if (b.data?.length !== input.length || b.model !== model) throw Error('EMBED_CONTRACT');
  return b.data
    .sort((a, b) => a.index - b.index)
    .map(({ embedding: v, index }, i) => {
      if (i !== index || v.length !== 384 || !v.every(Number.isFinite)) throw Error('VECTOR');
      const len = Math.hypot(...v);
      if (!len) throw Error('ZERO');
      return v.map((x) => x / len);
    });
}
