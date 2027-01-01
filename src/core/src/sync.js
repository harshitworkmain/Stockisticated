const auth = (code) => ({ Authorization: `Bearer ${code}`, 'Content-Type': 'application/json' });

/**
 * Keeps a widget's list the same as the one saved under a sync code, in both directions.
 * `list` is the widget's own list as text and `state` is what the last call returned.
 * `send(method, url, headers, body)` resolves to `{status, body}` or rejects when the network fails.
 * Resolves to the list to show and the state to keep, or to null when nothing is saved under the code.
 */
export async function syncList(server, code, list, state, send) {
  const url = `${server}/v1/sync`;
  const known = state && state.code === code ? state : null;
  const take = ({ version, data }) => {
    const text = JSON.stringify(data.watchlist);
    return { list: text, state: { code, version, list: text } };
  };
  if (known && known.list !== list) {
    const body = JSON.stringify({ version: known.version, data: { watchlist: JSON.parse(list) } });
    const reply = await send('PUT', url, auth(code), body);
    if (reply.status === 200) return { list, state: { code, version: reply.body.version, list } };
    // Another device was first, so its list wins.
    return reply.status === 409 ? take(reply.body) : null;
  }
  const reply = await send('GET', url, auth(code));
  if (reply.status !== 200) return null;
  return known && known.version === reply.body.version ? { list, state: known } : take(reply.body);
}
