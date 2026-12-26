type Edge = { source: string; target: string };

function undirectedEdges(nodeIds: Set<string>, edges: Edge[]): Edge[] {
  const seen = new Set<string>();
  const unique: Edge[] = [];
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target) || edge.source === edge.target) continue;
    const key = edge.source < edge.target ? `${edge.source}|${edge.target}` : `${edge.target}|${edge.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(edge.source < edge.target ? edge : { source: edge.target, target: edge.source });
  }
  return unique;
}

function modularityGain(
  node: string,
  community: string,
  labels: Map<string, string>,
  adjacency: Map<string, string[]>,
  degree: Map<string, number>,
  communityDegree: Map<string, number>,
  twiceEdges: number,
): number {
  let links = 0;
  for (const neighbor of adjacency.get(node) ?? []) {
    if (labels.get(neighbor) === community) links += 1;
  }
  const ki = degree.get(node) ?? 0;
  const tot = communityDegree.get(community) ?? 0;
  return links - (tot * ki) / Math.max(twiceEdges, 1);
}

/** Deterministic Louvain communities from undirected edges. */
export function louvainCommunities(nodeIds: Iterable<string>, edges: Edge[]): Map<string, string> {
  const ids = [...nodeIds].sort((a, b) => a.localeCompare(b));
  const idSet = new Set(ids);
  const unique = undirectedEdges(idSet, edges);
  const adjacency = new Map<string, string[]>();
  const degree = new Map<string, number>();
  for (const id of ids) {
    adjacency.set(id, []);
    degree.set(id, 0);
  }
  for (const edge of unique) {
    adjacency.get(edge.source)?.push(edge.target);
    adjacency.get(edge.target)?.push(edge.source);
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  const twiceEdges = unique.length * 2;
  const labels = new Map(ids.map((id) => [id, id]));
  const communityDegree = new Map(ids.map((id) => [id, degree.get(id) ?? 0]));

  for (let round = 0; round < 16; round++) {
    let moved = false;
    for (const id of ids) {
      const current = labels.get(id) ?? id;
      const ki = degree.get(id) ?? 0;
      communityDegree.set(current, (communityDegree.get(current) ?? 0) - ki);
      labels.set(id, current);
      const candidates = new Set<string>([current]);
      for (const neighbor of adjacency.get(id) ?? []) candidates.add(labels.get(neighbor) ?? neighbor);
      let best = current;
      let bestGain = modularityGain(id, current, labels, adjacency, degree, communityDegree, twiceEdges);
      for (const community of [...candidates].sort((a, b) => a.localeCompare(b))) {
        const gain = modularityGain(id, community, labels, adjacency, degree, communityDegree, twiceEdges);
        if (gain > bestGain + 1e-9) {
          best = community;
          bestGain = gain;
        }
      }
      labels.set(id, best);
      communityDegree.set(best, (communityDegree.get(best) ?? 0) + ki);
      if (best !== current) moved = true;
    }
    if (!moved) break;
  }
  return labels;
}

export function communityGroups(labels: Map<string, string>): string[][] {
  const groups = new Map<string, string[]>();
  for (const [id, label] of labels) {
    const list = groups.get(label) ?? [];
    list.push(id);
    groups.set(label, list);
  }
  return [...groups.values()]
    .map((group) => group.sort((a, b) => a.localeCompare(b)))
    .sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

/** Merge tiny communities into their strongest neighbor until about 10–18 remain. */
export function coarsenCommunities(
  nodeIds: string[],
  edges: Edge[],
  labels: Map<string, string>,
  minCount = 10,
  maxCount = 18,
): Map<string, string> {
  const next = new Map(labels);
  const bridges = () => {
    const counts = new Map<string, number>();
    for (const edge of edges) {
      const a = next.get(edge.source);
      const b = next.get(edge.target);
      if (!a || !b || a === b) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };

  const sizes = () => {
    const map = new Map<string, string[]>();
    for (const id of nodeIds) {
      const label = next.get(id) ?? id;
      const list = map.get(label) ?? [];
      list.push(id);
      map.set(label, list);
    }
    return map;
  };

  for (let guard = 0; guard < 400; guard++) {
    const groups = sizes();
    if (groups.size <= maxCount) break;
    const smallest = [...groups.entries()].sort((a, b) => a[1].length - b[1].length || a[0].localeCompare(b[0]))[0];
    if (!smallest) break;
    const [label] = smallest;
    const counts = bridges();
    let best: string | null = null;
    let bestCount = -1;
    for (const [key, count] of counts) {
      const [a, b] = key.split("|");
      const other = a === label ? b : b === label ? a : null;
      if (!other) continue;
      if (count > bestCount || (count === bestCount && other < (best ?? other))) {
        best = other;
        bestCount = count;
      }
    }
    const target = best ?? [...groups.keys()].filter((item) => item !== label).sort()[0];
    if (!target) break;
    for (const id of smallest[1]) next.set(id, target);
  }

  if (sizes().size < minCount) return next;
  return next;
}

/** Kept for older imports; communities now come from Louvain. */
export function labelCommunities(nodeIds: Iterable<string>, edges: Edge[]): Map<string, string> {
  return louvainCommunities(nodeIds, edges);
}
