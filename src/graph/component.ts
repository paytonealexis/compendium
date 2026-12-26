/** Nodes reachable from `start` across the given edges, treating every edge as undirected. */
export function connectedComponent(
  nodeIds: Iterable<string>,
  edges: { source: string; target: string }[],
  start: string,
): Set<string> {
  const adjacency = new Map<string, string[]>();
  for (const id of nodeIds) adjacency.set(id, []);
  for (const edge of edges) {
    const source = adjacency.get(edge.source);
    const target = adjacency.get(edge.target);
    if (!source || !target) continue;
    source.push(edge.target);
    if (edge.target !== edge.source) target.push(edge.source);
  }
  const seen = new Set<string>();
  if (!adjacency.has(start)) return seen;
  const queue = [start];
  seen.add(start);
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    for (const next of adjacency.get(id) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}
