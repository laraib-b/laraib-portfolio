/**
 * Map layout engine: Graphology (structure + Louvain) → Cytoscape fCoSE → positions.
 * Rendering stays custom SVG in map.js (sketch aesthetic preserved).
 */
import Graph from 'graphology';
import louvain from 'graphology-communities-louvain';
import { connectedComponents } from 'graphology-components';
import cytoscape from 'cytoscape';
import fcose from 'cytoscape-fcose';

cytoscape.use(fcose);

/** Reference-inspired cluster seats (degrees; 0 = east, -90 = north). */
const CLUSTER_SEATS = [
  { id: 'data-quant', angle: -128, radius: 230, projects: ['spl', 'sj'] },
  { id: 'ml', angle: -38, radius: 236, projects: ['fd', 'bclr', 'nlp'] },
  { id: 'applied', angle: 168, radius: 240, projects: ['ih', 'hk'] },
  { id: 'web', angle: 18, radius: 255, projects: ['bd', 'fc'] },
  { id: 'automation', angle: 58, radius: 262, projects: ['nsort'] },
  { id: 'robotics', angle: 105, radius: 248, projects: ['sd'] }
];

function deg(d) {
  return (d * Math.PI) / 180;
}

function polar(radius, angleDeg) {
  const a = deg(angleDeg);
  return { x: Math.cos(a) * radius, y: Math.sin(a) * radius };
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

function seedPositions(meta) {
  const seeds = {};
  const assigned = {};

  CLUSTER_SEATS.forEach((seat) => {
    const projects = seat.projects.filter((id) => meta[id]);
    projects.forEach((pid, i) => {
      const spread = projects.length === 1 ? 0 : (i - (projects.length - 1) / 2) * 16;
      seeds[pid] = polar(seat.radius, seat.angle + spread);
      assigned[pid] = seat.id;
    });
  });

  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'project' || seeds[id]) return;
    seeds[id] = polar(250, -160);
    assigned[id] = 'other';
  });

  /* skills: exclusive near project; shared toward mean of projects; hub at origin */
  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'skill') return;
    if (id === 'python') {
      seeds[id] = { x: 0, y: 0 };
      return;
    }
    /* placeholder — refined after we know neighbors via links in compute */
    seeds[id] = { x: 0, y: 0 };
  });

  return { seeds, assigned };
}

function refineSkillSeeds(seeds, meta, links) {
  const neighbors = {};
  Object.keys(meta).forEach((id) => {
    neighbors[id] = [];
  });
  links.forEach(([a, b]) => {
    neighbors[a].push(b);
    neighbors[b].push(a);
  });

  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'skill' || id === 'python') return;
    const projects = neighbors[id].filter((nid) => meta[nid] && meta[nid].type === 'project');
    if (!projects.length) {
      seeds[id] = { x: 40, y: 40 };
      return;
    }
    if (projects.length === 1) {
      const p = seeds[projects[0]];
      const ang = (Math.atan2(p.y, p.x) * 180) / Math.PI;
      seeds[id] = polar(Math.hypot(p.x, p.y) + 88, ang + 8);
      if (projects[0] === 'nsort') {
        seeds[id] =
          id === 'openai'
            ? { x: p.x - 86, y: p.y - 32 }
            : { x: p.x - 86, y: p.y + 36 };
      } else if (projects[0] === 'sd') {
        seeds[id] =
          id === 'mqtt'
            ? { x: p.x + 90, y: p.y - 34 }
            : id === 'esp32'
              ? { x: p.x + 90, y: p.y + 38 }
              : seeds[id];
      } else if (projects[0] === 'bd' && id === 'chromeapi') {
        seeds[id] = { x: p.x - 82, y: p.y };
      }
      return;
    }
    let sx = 0;
    let sy = 0;
    projects.forEach((pid) => {
      sx += seeds[pid].x;
      sy += seeds[pid].y;
    });
    seeds[id] = { x: (sx / projects.length) * 0.55, y: (sy / projects.length) * 0.55 };
  });
}

function nodeSize(metaEntry) {
  if (metaEntry.type === 'project') return { w: 56, h: 48 };
  const len = (metaEntry.label || '').length;
  return { w: 28 + Math.min(len, 14) * 2.2, h: 28 };
}

function buildRelativeConstraints(meta) {
  const constraints = [];
  /* keep compact clusters: nudge related projects to stay near each other */
  const groups = [
    ['spl', 'sj'],
    ['fd', 'bclr', 'nlp'],
    ['ih', 'hk'],
    ['bd', 'fc']
  ];
  groups.forEach((group) => {
    const present = group.filter((id) => meta[id]);
    for (let i = 0; i < present.length - 1; i++) {
      constraints.push({
        left: present[i],
        right: present[i + 1],
        gap: 70
      });
    }
  });
  return constraints;
}

/**
 * @param {{ MAP_META: object, MAP_LINKS: string[][], MAP_W?: number, MAP_H?: number }} config
 * @returns {Promise<{ positions: Record<string, {x:number,y:number}>, communities: Record<string,number>, components: string[][], hubId: string }>}
 */
export function computeMapLayout(config) {
  const meta = config.MAP_META;
  const links = config.MAP_LINKS;
  const width = config.MAP_W || 1000;
  const height = config.MAP_H || 600;
  const hubId = meta.python ? 'python' : Object.keys(meta).find((id) => meta[id].type === 'skill');

  const graph = buildGraphologyGraph(meta, links);
  const communities = louvain(graph);
  const components = connectedComponents(graph);

  graph.forEachNode((id) => {
    graph.setNodeAttribute(id, 'community', communities[id]);
  });

  const { seeds } = seedPositions(meta);
  refineSkillSeeds(seeds, meta, links);

  const elements = [];
  graph.forEachNode((id, attrs) => {
    const size = nodeSize(meta[id]);
    const seed = seeds[id] || { x: 0, y: 0 };
    elements.push({
      group: 'nodes',
      data: {
        id,
        label: attrs.label,
        nodeType: attrs.nodeType,
        community: attrs.community,
        width: size.w,
        height: size.h
      },
      position: { x: seed.x + width / 2, y: seed.y + height / 2 }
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
          'font-size': 10
        }
      }
    ]
  });

  const fixedNodeConstraint = hubId
    ? [{ nodeId: hubId, position: { x: width / 2, y: height / 2 } }]
    : undefined;

  const relativePlacementConstraint = buildRelativeConstraints(meta);

  return new Promise((resolve, reject) => {
    try {
      const layout = cy.layout({
        name: 'fcose',
        quality: 'proof',
        randomize: false,
        animate: false,
        fit: false,
        padding: 40,
        nodeDimensionsIncludeLabels: true,
        uniformNodeDimensions: false,
        packComponents: false,
        tile: true,
        samplingType: true,
        sampleSize: 25,
        nodeSeparation: 90,
        nodeRepulsion: (node) => (node.data('nodeType') === 'project' ? 6500 : 4200),
        idealEdgeLength: (edge) => {
          const s = edge.source();
          const t = edge.target();
          const same = s.data('community') === t.data('community');
          return same ? 72 : 118;
        },
        edgeElasticity: () => 0.4,
        numIter: 2800,
        gravity: 0.35,
        gravityRange: 3.6,
        initialEnergyOnIncremental: 0.35,
        fixedNodeConstraint,
        relativePlacementConstraint,
        boundingBox: { x1: 0, y1: 0, w: width, h: height },
        stop: () => {
          const positions = {};
          cy.nodes().forEach((node) => {
            const p = node.position();
            positions[node.id()] = { x: p.x, y: p.y };
          });

          /* hard-pin hub after layout in case constraints drifted slightly */
          if (hubId && positions[hubId]) {
            const hx = positions[hubId].x;
            const hy = positions[hubId].y;
            const dx = width / 2 - hx;
            const dy = height / 2 - hy;
            Object.keys(positions).forEach((id) => {
              positions[id].x += dx;
              positions[id].y += dy;
            });
          }

          resolve({
            positions,
            communities,
            components,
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

/* UMD/global export for the bundled IIFE */
export default { computeMapLayout };
