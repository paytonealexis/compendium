/** Deterministic label-propagation communities. Each node starts in its own community. */
export function labelCommunities(
  nodeIds: Iterable<string>,
  edges: { source: string; target: string }[],
  rounds = 12,
): Map<string, string> {
  const ids = [...nodeIds];
  let labels = new Map(ids.map((id) => [id, id]));
  const adjacency = new Map<string, string[]>();
  for (const id of ids) adjacency.set(id, []);
  for (const edge of edges) {
    const source = adjacency.get(edge.source);
    const target = adjacency.get(edge.target);
    if (!source || !target || edge.source === edge.target) continue;
    source.push(edge.target);
    target.push(edge.source);
  }

  const order = [...ids].sort((a, b) => a.localeCompare(b));
  for (let round = 0; round < rounds; round++) {
    const next = new Map(labels);
    let changed = false;
    for (const id of order) {
      const neighbors = adjacency.get(id) ?? [];
      if (neighbors.length === 0) continue;
      const counts = new Map<string, number>();
      const current = labels.get(id) ?? id;
      counts.set(current, 1);
      for (const neighbor of neighbors) {
        const label = labels.get(neighbor) ?? neighbor;
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      let best = current;
      let bestCount = counts.get(current) ?? 1;
      for (const [label, count] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        if (count > bestCount) {
          best = label;
          bestCount = count;
        }
      }
      if (best !== current) {
        next.set(id, best);
        changed = true;
      }
    }
    labels = next;
    if (!changed) break;
  }
  return labels;
}
