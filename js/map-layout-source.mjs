/**
 * Map layout engine:
 *   Graphology → structure, communities, similarity, centrality
 *   Cytoscape fCoSE → compact clustered positions (label-aware)
 * Rendering stays custom SVG in map.js.
 */
import Graph from 'graphology';
import louvain from 'graphology-communities-louvain';
import { connectedComponents } from 'graphology-components';
import cytoscape from 'cytoscape';
import fcose from 'cytoscape-fcose';

cytoscape.use(fcose);

const FRAME_W = 1000;
const FRAME_H = 600;

/* Approximate glyph widths when Canvas/DOM measurement is unavailable. */
const FONT_PROJECT = '700 19px "Patrick Hand", cursive';
const FONT_SKILL = '700 18px Gaegu, cursive';
const CHAR_W_PROJECT = 9.2;
const CHAR_W_SKILL = 8.4;

function deg(d) {
  return (d * Math.PI) / 180;
}

function polar(radius, angleDeg) {
  const a = deg(angleDeg);
  return { x: Math.cos(a) * radius, y: Math.sin(a) * radius };
}

function measureTextWidth(label, font, fallbackCharW) {
  const text = label || '';
  if (typeof document !== 'undefined' && document.createElement) {
    try {
      const canvas = measureTextWidth._canvas || document.createElement('canvas');
      measureTextWidth._canvas = canvas;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.font = font;
        const w = ctx.measureText(text).width;
        if (w > 0) return w;
      }
    } catch (err) {
      /* fall through */
    }
  }
  return Math.max(text.length, 1) * fallbackCharW;
}

/**
 * Marker-anchored visual footprint.
 * Projects: star at origin, label centered below (y ≈ 24).
 * Skills: circle near (0, 4), label centered above (y ≈ -10).
 */
function labelAwareMetrics(metaEntry) {
  const label = metaEntry.label || '';
  if (metaEntry.type === 'project') {
    const labelW = measureTextWidth(label, FONT_PROJECT, CHAR_W_PROJECT);
    const boxW = Math.max(40, labelW + 14);
    const boxH = 62;
    return {
      width: boxW,
      height: boxH,
      /* fCoSE body center relative to marker anchor */
      centerOffsetY: 12,
      label: {
        x: -boxW / 2,
        y: 12,
        w: boxW,
        h: 22
      },
      markerR: 16
    };
  }

  const labelW = measureTextWidth(label, FONT_SKILL, CHAR_W_SKILL);
  const boxW = Math.max(30, labelW + 12);
  const boxH = 44;
  return {
    width: boxW,
    height: boxH,
    centerOffsetY: -4,
    label: {
      x: -boxW / 2,
      y: -26,
      w: boxW,
      h: 18
    },
    markerR: 8
  };
}

function buildGraphologyGraph(meta, links) {
  const graph = new Graph({ type: 'undirected', multi: false, allowSelfLoops: false });

  Object.keys(meta).forEach((id) => {
    const m = meta[id];
    graph.addNode(id, {
      label: m.label,
      nodeType: m.type,
      jump: m.jump || null,
      note: m.note || null
    });
  });

  links.forEach(([a, b]) => {
    if (!graph.hasNode(a) || !graph.hasNode(b)) return;
    if (graph.hasEdge(a, b)) return;
    graph.addEdge(a, b);
  });

  return graph;
}

function skillNeighbors(graph, meta, nodeId) {
  return graph.neighbors(nodeId).filter((nid) => meta[nid] && meta[nid].type === 'skill');
}

function projectNeighbors(graph, meta, nodeId) {
  return graph.neighbors(nodeId).filter((nid) => meta[nid] && meta[nid].type === 'project');
}

/** Jaccard similarity over shared skill sets (no artificial project edges). */
function projectSimilarity(graph, meta) {
  const projects = Object.keys(meta).filter((id) => meta[id].type === 'project');
  const sets = {};
  projects.forEach((id) => {
    sets[id] = new Set(skillNeighbors(graph, meta, id));
  });

  const score = {};
  for (let i = 0; i < projects.length; i++) {
    for (let j = i + 1; j < projects.length; j++) {
      const a = projects[i];
      const b = projects[j];
      const A = sets[a];
      const B = sets[b];
      let inter = 0;
      A.forEach((s) => {
        if (B.has(s)) inter += 1;
      });
      const union = A.size + B.size - inter;
      const sim = union === 0 ? 0 : inter / union;
      score[a + '|' + b] = sim;
      score[b + '|' + a] = sim;
    }
  }
  return { projects, score };
}

function skillCentrality(graph, meta) {
  const centrality = {};
  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'skill') return;
    centrality[id] = graph.degree(id);
  });
  return centrality;
}

/**
 * Compact community seats around the origin — similar projects share a seat.
 * Radius stays moderate so fCoSE can form a connected constellation, not a ring.
 */
function seedPositions(graph, meta, communities, centrality, hubId) {
  const seeds = {};
  const communityIds = [];
  const seen = {};

  Object.keys(meta).forEach((id) => {
    const c = communities[id];
    if (seen[c] == null) {
      seen[c] = communityIds.length;
      communityIds.push(c);
    }
  });

  const seatCount = Math.max(communityIds.length, 1);
  const seats = {};
  /* Wide ellipse seats → landscape constellation, not a tall stack. */
  const seatRx = 230;
  const seatRy = 118;
  communityIds.forEach((cid, i) => {
    const ang = -160 + (i * 360) / seatCount;
    const a = deg(ang);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const r = (seatRx * seatRy) / Math.sqrt((seatRy * c) * (seatRy * c) + (seatRx * s) * (seatRx * s));
    seats[cid] = { x: r * c, y: r * s };
  });

  /* Projects near their community seat, with a local fan for label room. */
  const projectsByCommunity = {};
  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'project') return;
    const c = communities[id];
    if (!projectsByCommunity[c]) projectsByCommunity[c] = [];
    projectsByCommunity[c].push(id);
  });

  Object.keys(projectsByCommunity).forEach((c) => {
    const list = projectsByCommunity[c];
    const seat = seats[c] || { x: 0, y: 0 };
    list.forEach((pid, i) => {
      const fan = list.length === 1 ? 0 : (i - (list.length - 1) / 2) * 46;
      const ang = (Math.atan2(seat.y, seat.x) * 180) / Math.PI || 0;
      const t = deg(ang + 90);
      seeds[pid] = {
        x: seat.x + Math.cos(t) * fan,
        y: seat.y + Math.sin(t) * fan
      };
    });
  });

  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'skill') return;

    if (id === hubId) {
      seeds[id] = { x: 0, y: 0 };
      return;
    }

    const projects = projectNeighbors(graph, meta, id);
    if (!projects.length) {
      const c = communities[id];
      const seat = seats[c] || { x: 40, y: 40 };
      seeds[id] = { x: seat.x * 0.55, y: seat.y * 0.55 };
      return;
    }

    let sx = 0;
    let sy = 0;
    let placed = 0;
    projects.forEach((pid) => {
      if (!seeds[pid]) return;
      sx += seeds[pid].x;
      sy += seeds[pid].y;
      placed += 1;
    });
    if (!placed) {
      seeds[id] = { x: 30, y: 30 };
      return;
    }

    const mx = sx / placed;
    const my = sy / placed;
    const degree = centrality[id] || 1;

    if (projects.length === 1) {
      const p = seeds[projects[0]];
      const ang = (Math.atan2(p.y, p.x) * 180) / Math.PI;
      const outward = polar(48, ang + (id.length % 5) * 3 - 6);
      seeds[id] = { x: p.x + outward.x * 0.85, y: p.y + outward.y * 0.85 };
      return;
    }

    /* Shared skills sit between their projects, slightly inward toward hub. */
    const pull = Math.min(0.55, 0.22 + degree * 0.04);
    seeds[id] = { x: mx * (1 - pull * 0.35), y: my * (1 - pull * 0.35) };
  });

  if (hubId) {
    seeds[hubId] = { x: 0, y: 0 };
  }

  return seeds;
}

function softCenterHub(positions, hubId, width, height, strength) {
  if (!hubId || !positions[hubId]) return;
  const targetX = width / 2;
  const targetY = height / 2;
  const dx = (targetX - positions[hubId].x) * strength;
  const dy = (targetY - positions[hubId].y) * strength;
  Object.keys(positions).forEach((id) => {
    positions[id].x += dx;
    positions[id].y += dy;
  });
}

/**
 * AABB separation for marker + label boxes. Runs after fCoSE so map.js
 * does not need a second competing layout pass.
 */
function resolveLabelOverlaps(positions, meta, hubId, iterations) {
  const ids = Object.keys(positions);
  const metrics = {};
  ids.forEach((id) => {
    metrics[id] = labelAwareMetrics(meta[id]);
  });

  function unionBox(id) {
    const m = metrics[id];
    const p = positions[id];
    const labelL = p.x + m.label.x;
    const labelR = p.x + m.label.x + m.label.w;
    const labelT = p.y + m.label.y;
    const labelB = p.y + m.label.y + m.label.h;
    const markerExtra = meta[id].type === 'project' ? 6 : 8;
    return {
      l: Math.min(labelL, p.x - m.markerR),
      r: Math.max(labelR, p.x + m.markerR),
      t: Math.min(labelT, p.y - m.markerR),
      b: Math.max(labelB, p.y + m.markerR + markerExtra)
    };
  }

  for (let tick = 0; tick < iterations; tick++) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i];
        const b = ids[j];
        const A = unionBox(a);
        const B = unionBox(b);
        const pad = 8;
        const overlapX = Math.min(A.r, B.r) - Math.max(A.l, B.l) + pad;
        const overlapY = Math.min(A.b, B.b) - Math.max(A.t, B.t) + pad;
        if (overlapX <= 0 || overlapY <= 0) continue;

        const acx = (A.l + A.r) / 2;
        const acy = (A.t + A.b) / 2;
        const bcx = (B.l + B.r) / 2;
        const bcy = (B.t + B.b) / 2;
        let dx = bcx - acx;
        let dy = bcy - acy;
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
          dx = (i + 1) * 0.7;
          dy = (j + 1) * 0.4;
        }

        /* Separate along the shallower overlap axis for tighter packing. */
        let ux;
        let uy;
        let push;
        if (overlapX < overlapY) {
          ux = dx === 0 ? 1 : Math.sign(dx);
          uy = 0;
          push = overlapX * 0.72;
        } else {
          ux = 0;
          uy = dy === 0 ? 1 : Math.sign(dy);
          push = overlapY * 0.72;
        }

        const aHub = a === hubId;
        const bHub = b === hubId;
        let w1 = aHub ? 0.12 : meta[a].type === 'project' ? 0.42 : 0.58;
        let w2 = bHub ? 0.12 : meta[b].type === 'project' ? 0.42 : 0.58;
        const sum = w1 + w2 || 1;
        w1 /= sum;
        w2 /= sum;

        positions[a].x -= ux * push * w1;
        positions[a].y -= uy * push * w1;
        positions[b].x += ux * push * w2;
        positions[b].y += uy * push * w2;
      }
    }
  }
}

/** Hard floor on marker distance so clustered projects stay readable. */
function enforceMinDistances(positions, meta, hubId) {
  const ids = Object.keys(positions);
  for (let tick = 0; tick < 24; tick++) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i];
        const b = ids[j];
        const pa = positions[a];
        const pb = positions[b];
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        let need = 36;
        if (meta[a].type === 'project' && meta[b].type === 'project') need = 88;
        else if (meta[a].type === 'project' || meta[b].type === 'project') need = 58;
        else need = 42;
        const overlap = need - dist;
        if (overlap <= 0) continue;
        const ux = dx / dist;
        const uy = dy / dist;
        const aHub = a === hubId;
        const bHub = b === hubId;
        let w1 = aHub ? 0.1 : 0.5;
        let w2 = bHub ? 0.1 : 0.5;
        const sum = w1 + w2 || 1;
        w1 /= sum;
        w2 /= sum;
        pa.x -= ux * overlap * w1;
        pa.y -= uy * overlap * w1;
        pb.x += ux * overlap * w2;
        pb.y += uy * overlap * w2;
      }
    }
  }
}

/**
 * Fit into a landscape frame about the hub.
 * Independent X/Y scales fill left–right and flatten tall stacks
 * without creating a sparse ring.
 */
function landscapeFit(positions, width, height, pad, hubId) {
  const ids = Object.keys(positions);
  if (!ids.length) return;

  const hub = hubId && positions[hubId]
    ? positions[hubId]
    : { x: width / 2, y: height / 2 };

  let maxDx = 1;
  let maxDy = 1;
  ids.forEach((id) => {
    maxDx = Math.max(maxDx, Math.abs(positions[id].x - hub.x));
    maxDy = Math.max(maxDy, Math.abs(positions[id].y - hub.y));
  });

  const innerW = width - pad * 2;
  const innerH = height - pad * 2;

  /* Stretch horizontally to use the frame; compress vertically if tall. */
  let scaleX = innerW / (2 * maxDx);
  let scaleY = innerH / (2 * maxDy);
  scaleX = Math.min(Math.max(scaleX, 0.85), 1.35);
  scaleY = Math.min(scaleY, 1.05);
  /* Keep a landscape bias: width span should read wider than height. */
  if (maxDx * scaleX < maxDy * scaleY * 1.15) {
    scaleX = Math.min(1.4, (maxDy * scaleY * 1.25) / maxDx);
  }

  ids.forEach((id) => {
    positions[id].x = (positions[id].x - hub.x) * scaleX + width / 2;
    positions[id].y = (positions[id].y - hub.y) * scaleY + height / 2;
  });
}

/** If the graph is still taller than wide, compress Y only. */
function flattenTallAspect(positions, hubId, maxHeightOverWidth) {
  const ids = Object.keys(positions);
  if (!ids.length) return;
  const hub = hubId && positions[hubId] ? positions[hubId] : null;
  if (!hub) return;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  ids.forEach((id) => {
    minX = Math.min(minX, positions[id].x);
    maxX = Math.max(maxX, positions[id].x);
    minY = Math.min(minY, positions[id].y);
    maxY = Math.max(maxY, positions[id].y);
  });
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  if (h / w <= maxHeightOverWidth) return;

  const scaleY = (w * maxHeightOverWidth) / h;
  ids.forEach((id) => {
    positions[id].y = (positions[id].y - hub.y) * scaleY + hub.y;
  });
}

/**
 * @param {{ MAP_META: object, MAP_LINKS: string[][], MAP_W?: number, MAP_H?: number }} config
 * @returns {Promise<{
 *   positions: Record<string,{x:number,y:number}>,
 *   dimensions: Record<string,{width:number,height:number,centerOffsetY:number,label:object,markerR:number}>,
 *   communities: Record<string,number>,
 *   components: string[][],
 *   centrality: Record<string,number>,
 *   similarity: Record<string,number>,
 *   hubId: string
 * }>}
 */
export function computeMapLayout(config) {
  const meta = config.MAP_META;
  const links = config.MAP_LINKS;
  const width = config.MAP_W || FRAME_W;
  const height = config.MAP_H || FRAME_H;
  const hubId = meta.python ? 'python' : Object.keys(meta).find((id) => meta[id].type === 'skill');

  const graph = buildGraphologyGraph(meta, links);
  /* Seeded RNG so community assignment stays stable across reloads/resizes. */
  let seed = 0x5eedc0de;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const communities = louvain(graph, { rng: rng });
  const components = connectedComponents(graph);
  const { score: similarity } = projectSimilarity(graph, meta);
  const centrality = skillCentrality(graph, meta);

  graph.forEachNode((id) => {
    graph.setNodeAttribute(id, 'community', communities[id]);
    if (meta[id].type === 'skill') {
      graph.setNodeAttribute(id, 'centrality', centrality[id] || 0);
    }
  });

  const seeds = seedPositions(graph, meta, communities, centrality, hubId);
  const dimensions = {};

  const elements = [];
  graph.forEachNode((id, attrs) => {
    const metrics = labelAwareMetrics(meta[id]);
    dimensions[id] = metrics;
    const seed = seeds[id] || { x: 0, y: 0 };
    elements.push({
      group: 'nodes',
      data: {
        id,
        label: attrs.label,
        nodeType: attrs.nodeType,
        community: attrs.community,
        centrality: attrs.centrality || 0,
        width: metrics.width,
        height: metrics.height
      },
      /* Seed in frame space; marker anchor ≈ body center for fCoSE. */
      position: {
        x: seed.x + width / 2,
        y: seed.y + height / 2 + metrics.centerOffsetY
      }
    });
  });

  let edgeIndex = 0;
  graph.forEachEdge((edgeId, attrs, source, target) => {
    elements.push({
      group: 'edges',
      data: {
        id: 'e' + edgeIndex++,
        source,
        target
      }
    });
  });

  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    elements,
    style: [
      {
        selector: 'node',
        style: {
          width: 'data(width)',
          height: 'data(height)',
          label: 'data(label)',
          'font-size': 10,
          'text-valign': 'center',
          'text-halign': 'center'
        }
      }
    ]
  });

  return new Promise((resolve, reject) => {
    try {
      const layout = cy.layout({
        name: 'fcose',
        quality: 'proof',
        randomize: false,
        animate: false,
        fit: false,
        padding: 24,
        nodeDimensionsIncludeLabels: true,
        uniformNodeDimensions: false,
        packComponents: true,
        tile: true,
        /* Prefer side-by-side component packing over a vertical stack. */
        tilingPaddingVertical: 48,
        tilingPaddingHorizontal: 28,
        samplingType: true,
        sampleSize: 25,
        nodeSeparation: 88,
        nodeRepulsion: (node) => {
          if (node.data('nodeType') === 'project') return 7200;
          const c = node.data('centrality') || 1;
          return 4600 + Math.min(c, 8) * 260;
        },
        idealEdgeLength: (edge) => {
          const s = edge.source();
          const t = edge.target();
          const sameCommunity = s.data('community') === t.data('community');
          const a = s.data('nodeType');
          const b = t.data('nodeType');

          if (s.id() === hubId || t.id() === hubId) {
            return sameCommunity ? 102 : 124;
          }
          if (a === 'project' || b === 'project') {
            return sameCommunity ? 82 : 98;
          }
          return 86;
        },
        edgeElasticity: (edge) => {
          const s = edge.source();
          const t = edge.target();
          if (s.id() === hubId || t.id() === hubId) return 0.32;
          return 0.42;
        },
        nestingFactor: 0.1,
        numIter: 2800,
        gravity: 0.42,
        gravityRange: 3.4,
        gravityCompound: 1.0,
        gravityRangeCompound: 1.5,
        initialEnergyOnIncremental: 0.3,
        /* Soft hub preference via seed only — no fixedNodeConstraint. */
        boundingBox: {
          x1: 16,
          y1: 40,
          w: width - 32,
          h: height - 80
        },
        stop: () => {
          const positions = {};
          cy.nodes().forEach((node) => {
            const id = node.id();
            const p = node.position();
            const metrics = dimensions[id];
            /* Convert fCoSE body center back to marker anchor. */
            positions[id] = {
              x: p.x,
              y: p.y - (metrics ? metrics.centerOffsetY : 0)
            };
          });

          /*
           * Landscape fit first, then separate labels. Avoid shrinking after
           * label resolution — that collapsed gaps and recreated overlaps.
           */
          softCenterHub(positions, hubId, width, height, 0.8);
          landscapeFit(positions, width, height, 40, hubId);
          resolveLabelOverlaps(positions, meta, hubId, 120);
          enforceMinDistances(positions, meta, hubId);
          resolveLabelOverlaps(positions, meta, hubId, 40);
          softCenterHub(positions, hubId, width, height, 1);
          /* Target ~landscape (height ≤ ~70% of width), keep X intact. */
          flattenTallAspect(positions, hubId, 0.7);
          softCenterHub(positions, hubId, width, height, 1);

          resolve({
            positions,
            dimensions,
            communities,
            components,
            centrality,
            similarity,
            hubId
          });
          cy.destroy();
        }
      });

      layout.run();
    } catch (err) {
      cy.destroy();
      reject(err);
    }
  });
}

export default { computeMapLayout };
