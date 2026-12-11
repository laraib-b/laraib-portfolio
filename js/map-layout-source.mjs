/**
 * Map layout engine:
 *   Graphology → structure, communities, similarity, centrality
 *   Cytoscape fCoSE → constellation-style clustered positions (label-aware)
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

const FONT_PROJECT = '700 19px "Patrick Hand", cursive';
const FONT_SKILL = '700 18px Gaegu, cursive';
const CHAR_W_PROJECT = 9.2;
const CHAR_W_SKILL = 8.4;

/* Skills whose labels sit in busy regions — inflate collision boxes. */
const BUSY_SKILLS = {
  sql: 1.25,
  sklearn: 1.3,
  pandas: 1.25,
  numpy: 1.2,
  seaborn: 1.15,
  opencv: 1.2,
  smote: 1.2,
  warehouse: 1.25,
  flask: 1.15,
  fastapi: 1.15,
  supabase: 1.15,
  javascript: 1.15
};

/** Soft layout hub = highest-degree skill (no hard-coded Python pin). */
function pickSoftHub(graph, meta) {
  let best = null;
  let bestDeg = -1;
  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'skill' || !graph.hasNode(id)) return;
    const d = graph.degree(id);
    if (d > bestDeg) {
      bestDeg = d;
      best = id;
    }
  });
  return best || Object.keys(meta).find((id) => meta[id].type === 'skill') || null;
}

function deg(d) {
  return (d * Math.PI) / 180;
}

function polar(radius, angleDeg) {
  const a = deg(angleDeg);
  return { x: Math.cos(a) * radius, y: Math.sin(a) * radius };
}

function ellipseAtAngle(angleDeg, rx, ry) {
  const a = deg(angleDeg);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const r = (rx * ry) / Math.sqrt((ry * c) * (ry * c) + (rx * s) * (rx * s));
  return { x: r * c, y: r * s };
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

function labelAwareMetrics(metaEntry, id) {
  const label = metaEntry.label || '';
  const busy = BUSY_SKILLS[id] || 1;

  /* Boxes match map.js render geometry (star/label and skill label/dot). */
  if (metaEntry.type === 'project') {
    const labelW = measureTextWidth(label, FONT_PROJECT, CHAR_W_PROJECT);
    const boxW = Math.max(42, labelW + 16) * Math.min(busy, 1.15);
    const boxH = 64;
    return {
      width: boxW,
      height: boxH,
      centerOffsetY: 12,
      label: { x: -boxW / 2, y: 12, w: boxW, h: 24 },
      markerR: 16
    };
  }

  const labelW = measureTextWidth(label, FONT_SKILL, CHAR_W_SKILL);
  const boxW = Math.max(32, labelW + 14) * busy;
  const boxH = 46 * Math.min(busy, 1.2);
  return {
    width: boxW,
    height: boxH,
    centerOffsetY: -4,
    label: { x: -boxW / 2, y: -26, w: boxW, h: 18 },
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
      let inter = 0;
      sets[a].forEach((s) => {
        if (sets[b].has(s)) inter += 1;
      });
      const union = sets[a].size + sets[b].size - inter;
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
 * Order communities so adjacent seats share skill vocabulary (constellation rings).
 */
function orderCommunitiesForSeats(communityIds, projectsByCommunity, similarity) {
  if (communityIds.length <= 2) return communityIds.slice();

  const remaining = communityIds.slice();
  const ordered = [remaining.shift()];

  while (remaining.length) {
    const prev = ordered[ordered.length - 1];
    const prevProjects = projectsByCommunity[prev] || [];
    let bestIdx = 0;
    let bestScore = -1;
    remaining.forEach((cid, idx) => {
      const curr = projectsByCommunity[cid] || [];
      let s = 0;
      prevProjects.forEach((a) => {
        curr.forEach((b) => {
          s += similarity[a + '|' + b] || 0;
        });
      });
      if (s > bestScore) {
        bestScore = s;
        bestIdx = idx;
      }
    });
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered;
}

/**
 * Order all projects into one similarity ring (constellation seats).
 */
function orderProjectsForRing(projects, similarity, communities) {
  if (projects.length <= 2) return projects.slice();
  const left = projects.slice();
  const ordered = [left.shift()];
  while (left.length) {
    const prev = ordered[ordered.length - 1];
    let best = 0;
    let bestScore = -1;
    left.forEach((pid, idx) => {
      const s = similarity[prev + '|' + pid] || 0;
      const bonus = communities[prev] === communities[pid] ? 0.2 : 0;
      if (s + bonus > bestScore) {
        bestScore = s + bonus;
        best = idx;
      }
    });
    ordered.push(left.splice(best, 1)[0]);
  }
  return ordered;
}

/**
 * Spread hub-linked projects around the ring so spokes don't all pile on one arc,
 * while keeping each project near its most similar neighbor.
 */
function balanceHubNeighborsOnRing(ordered, graph, hubId, similarity) {
  if (!hubId || ordered.length < 4) return ordered.slice();

  const hubLinked = ordered.filter((pid) => graph.hasEdge(pid, hubId));
  const others = ordered.filter((pid) => !graph.hasEdge(pid, hubId));
  if (hubLinked.length < 3) return ordered.slice();

  const n = ordered.length;
  const seats = new Array(n).fill(null);
  const step = n / hubLinked.length;

  hubLinked.forEach((pid, i) => {
    seats[Math.round(i * step) % n] = pid;
  });

  /* Fill remaining seats with non-hub projects near their best hub neighbor. */
  const free = [];
  for (let i = 0; i < n; i++) if (!seats[i]) free.push(i);

  others
    .slice()
    .sort((a, b) => {
      const bestA = Math.max(...hubLinked.map((h) => similarity[a + '|' + h] || 0));
      const bestB = Math.max(...hubLinked.map((h) => similarity[b + '|' + h] || 0));
      return bestB - bestA;
    })
    .forEach((pid) => {
      let bestSlot = free[0];
      let bestScore = -Infinity;
      free.forEach((slot) => {
        const prev = seats[(slot - 1 + n) % n];
        const next = seats[(slot + 1) % n];
        let s = 0;
        if (prev) s += similarity[pid + '|' + prev] || 0;
        if (next) s += similarity[pid + '|' + next] || 0;
        if (s > bestScore) {
          bestScore = s;
          bestSlot = slot;
        }
      });
      seats[bestSlot] = pid;
      free.splice(free.indexOf(bestSlot), 1);
    });

  /* Any null left (numeric edge cases) — append leftovers in original order. */
  const used = {};
  seats.forEach((pid) => {
    if (pid) used[pid] = true;
  });
  ordered.forEach((pid) => {
    if (used[pid]) return;
    const slot = seats.indexOf(null);
    if (slot !== -1) seats[slot] = pid;
  });

  return seats.filter(Boolean);
}

/**
 * Projects that share a non-hub skill should sit on adjacent ring seats so
 * their joint skill does not land on a third project in between.
 */
function keepSharedPairsAdjacent(ordered, graph, meta, hubId) {
  const result = ordered.slice();

  Object.keys(meta).forEach((sid) => {
    if (meta[sid].type !== 'skill' || sid === hubId) return;
    const projs = projectNeighbors(graph, meta, sid);
    if (projs.length !== 2) return;
    const a = projs[0];
    const b = projs[1];
    let i = result.indexOf(a);
    let j = result.indexOf(b);
    if (i < 0 || j < 0) return;
    const n = result.length;
    const circularDist = Math.min(Math.abs(i - j), n - Math.abs(i - j));
    if (circularDist <= 1) return;

    result.splice(j, 1);
    i = result.indexOf(a);
    result.splice(i + 1, 0, b);
  });

  return result;
}

/**
 * Constellation seeds: every project on one even landscape ring;
 * skills sit outside or between projects.
 */
function seedPositions(graph, meta, communities, centrality, similarity, hubId) {
  const seeds = {};
  const projects = Object.keys(meta).filter((id) => meta[id].type === 'project');
  const similarityOrder = orderProjectsForRing(projects, similarity, communities);
  const balanced = balanceHubNeighborsOnRing(similarityOrder, graph, hubId, similarity);
  const ordered = keepSharedPairsAdjacent(balanced, graph, meta, hubId);
  const projectAngles = {};
  const ringRx = 235;
  const ringRy = 148;
  const step = ordered.length ? 360 / ordered.length : 360;
  const start = -150;

  ordered.forEach((pid, i) => {
    const ang = start + i * step;
    projectAngles[pid] = ang;
    const radScale = i % 2 === 0 ? 1.07 : 0.93;
    seeds[pid] = ellipseAtAngle(ang, ringRx * radScale, ringRy * radScale);
  });

  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'skill') return;
    if (id === hubId) {
      seeds[id] = { x: 0, y: 0 };
      return;
    }

    const projs = projectNeighbors(graph, meta, id).filter((pid) => seeds[pid]);
    if (!projs.length) {
      seeds[id] = ellipseAtAngle(20, 130, 86);
      return;
    }

    let ax = 0;
    let ay = 0;
    projs.forEach((pid) => {
      ax += Math.cos(deg(projectAngles[pid]));
      ay += Math.sin(deg(projectAngles[pid]));
    });
    const meanAng = (Math.atan2(ay, ax) * 180) / Math.PI;

    if (projs.length === 1) {
      const pid = projs[0];
      const p = seeds[pid];
      const exclusive = skillNeighbors(graph, meta, pid).filter((sid) => {
        if (sid === hubId) return false;
        return projectNeighbors(graph, meta, sid).length === 1;
      });
      const slot = Math.max(0, exclusive.indexOf(id));
      const fan =
        exclusive.length <= 1 ? 0 : (slot - (exclusive.length - 1) / 2) * 26;
      const outRx = Math.hypot(p.x, p.y) + 54;
      const outRy = outRx * (ringRy / ringRx);
      seeds[id] = ellipseAtAngle(projectAngles[pid] + fan, outRx, outRy);
      const dx = seeds[id].x - p.x;
      const dy = seeds[id].y - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 48) {
        seeds[id].x = p.x + (dx / dist) * 48;
        seeds[id].y = p.y + (dy / dist) * 48;
      } else if (dist > 78) {
        seeds[id].x = p.x + (dx / dist) * 68;
        seeds[id].y = p.y + (dy / dist) * 68;
      }
      return;
    }

    let cx = 0;
    let cy = 0;
    projs.forEach((pid) => {
      cx += seeds[pid].x;
      cy += seeds[pid].y;
    });
    cx /= projs.length;
    cy /= projs.length;
    const outward = Math.hypot(cx, cy) || 1;
    const lift = projs.length >= 3 ? 22 : 28;
    seeds[id] = {
      x: cx + (cx / outward) * lift,
      y: cy + (cy / outward) * lift
    };
  });

  if (hubId) seeds[hubId] = { x: 0, y: 0 };
  return seeds;
}

function softCenterHub(positions, hubId, width, height, strength) {
  if (!hubId || !positions[hubId]) return;
  const dx = (width / 2 - positions[hubId].x) * strength;
  const dy = (height / 2 - positions[hubId].y) * strength;
  Object.keys(positions).forEach((id) => {
    positions[id].x += dx;
    positions[id].y += dy;
  });
}

/** Pull the constellation inward before the final label pass to remove dead space. */
function compactMapAroundHub(positions, hubId, factor) {
  const hub = positions[hubId];
  if (!hub) return;
  Object.keys(positions).forEach((id) => {
    if (id === hubId) return;
    positions[id].x = hub.x + (positions[id].x - hub.x) * factor;
    positions[id].y = hub.y + (positions[id].y - hub.y) * factor;
  });
}

/** Keep project seats from collapsing into the hub after fit/compaction. */
function enforceProjectHubClearance(positions, meta, hubId, minDist) {
  if (!hubId || !positions[hubId]) return;
  const hub = positions[hubId];
  Object.keys(positions).forEach((id) => {
    if (meta[id].type !== 'project') return;
    const p = positions[id];
    const dx = p.x - hub.x;
    const dy = p.y - hub.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    if (dist >= minDist) return;
    p.x = hub.x + (dx / dist) * minDist;
    p.y = hub.y + (dy / dist) * minDist;
  });
}

/** Keep a clear reading radius around Python — push skills outward. */
function clearHubAura(positions, meta, hubId, minRadius, graph) {
  if (!hubId || !positions[hubId]) return;
  const hub = positions[hubId];
  Object.keys(positions).forEach((id) => {
    if (id === hubId || meta[id].type === 'project') return;
    /* Exclusive ornaments stay with their project — don't fling them out of the hub ray. */
    if (graph && projectNeighbors(graph, meta, id).length === 1) return;
    const p = positions[id];
    const dx = p.x - hub.x;
    const dy = p.y - hub.y;
    const dist = Math.hypot(dx, dy) || 0.001;
    const need = BUSY_SKILLS[id] ? minRadius + 28 : minRadius;
    if (dist >= need) return;
    const scale = need / dist;
    p.x = hub.x + dx * scale;
    p.y = hub.y + dy * scale;
  });
}

/**
 * Spread skills that share a similar angle from the hub so spokes fan out.
 * Also stagger radii when two skills sit on nearly the same ray.
 */
function separateNearHubSkills(positions, meta, hubId, maxRadius, graph) {
  if (!hubId || !positions[hubId]) return;
  const hub = positions[hubId];
  const skills = Object.keys(positions).filter((id) => {
    if (meta[id].type !== 'skill' || id === hubId) return false;
    if (graph && projectNeighbors(graph, meta, id).length === 1) return false;
    return true;
  });

  for (let tick = 0; tick < 55; tick++) {
    for (let i = 0; i < skills.length; i++) {
      for (let j = i + 1; j < skills.length; j++) {
        const a = skills[i];
        const b = skills[j];
        const pa = positions[a];
        const pb = positions[b];
        const da = Math.hypot(pa.x - hub.x, pa.y - hub.y);
        const db = Math.hypot(pb.x - hub.x, pb.y - hub.y);
        if (da > maxRadius && db > maxRadius) continue;

        let angA = Math.atan2(pa.y - hub.y, pa.x - hub.x);
        let angB = Math.atan2(pb.y - hub.y, pb.x - hub.x);
        let dAng = angB - angA;
        while (dAng > Math.PI) dAng -= Math.PI * 2;
        while (dAng < -Math.PI) dAng += Math.PI * 2;
        const minAng = BUSY_SKILLS[a] || BUSY_SKILLS[b] ? 0.34 : 0.26;

        if (Math.abs(dAng) < minAng) {
          const push = (minAng - Math.abs(dAng)) * 0.55;
          const sign = dAng >= 0 ? 1 : -1;
          angA -= push * sign;
          angB += push * sign;
        }

        let ra = Math.max(da, 1);
        let rb = Math.max(db, 1);
        /* Same-ray stack: stagger distance from hub. */
        if (Math.abs(dAng) < 0.4 && Math.abs(ra - rb) < 36) {
          if (ra <= rb) {
            ra = Math.max(ra - 18, 90);
            rb = rb + 22;
          } else {
            rb = Math.max(rb - 18, 90);
            ra = ra + 22;
          }
        }

        pa.x = hub.x + Math.cos(angA) * ra;
        pa.y = hub.y + Math.sin(angA) * ra;
        pb.x = hub.x + Math.cos(angB) * rb;
        pb.y = hub.y + Math.sin(angB) * rb;
      }
    }
  }
}

/**
 * Re-seat shared skills on the outward side of their project centroid so they
 * act as constellation joints instead of hub clutter.
 */
function reseatSharedSkills(positions, graph, meta, hubId) {
  if (!hubId || !positions[hubId]) return;
  const hub = positions[hubId];
  const projSet = {};
  Object.keys(meta).forEach((id) => {
    if (meta[id].type === 'project') projSet[id] = true;
  });

  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'skill' || id === hubId) return;
    const projs = projectNeighbors(graph, meta, id).filter((pid) => positions[pid]);
    if (projs.length < 2) return;

    let cx = 0;
    let cy = 0;
    projs.forEach((pid) => {
      cx += positions[pid].x;
      cy += positions[pid].y;
    });
    cx /= projs.length;
    cy /= projs.length;

    const dx = cx - hub.x;
    const dy = cy - hub.y;
    const dist = Math.hypot(dx, dy) || 1;
    let lift = projs.length >= 3 ? 28 : 38;

    /* Short chords (adjacent projects) need extra outward + lateral offset. */
    if (projs.length === 2) {
      const a = positions[projs[0]];
      const b = positions[projs[1]];
      const chord = Math.hypot(a.x - b.x, a.y - b.y);
      if (chord < 170) lift += 22;
      const px = -(b.y - a.y);
      const py = b.x - a.x;
      const plen = Math.hypot(px, py) || 1;
      const side = px * dx + py * dy >= 0 ? 1 : -1;
      cx += (px / plen) * 18 * side;
      cy += (py / plen) * 18 * side;
    }

    let x = cx + (dx / dist) * lift;
    let y = cy + (dy / dist) * lift;

    /* Nudge away from unrelated project stars near the joint. */
    Object.keys(projSet).forEach((pid) => {
      if (projs.indexOf(pid) !== -1) return;
      const p = positions[pid];
      if (!p) return;
      const ddx = x - p.x;
      const ddy = y - p.y;
      const dd = Math.hypot(ddx, ddy) || 1;
      if (dd < 78) {
        const push = (78 - dd) / dd;
        x += ddx * push;
        y += ddy * push;
      }
    });

    positions[id] = { x, y };
  });
}

/**
 * Pull projects that only share a bridge skill (e.g. JS ↔ FAST Cafe / Bulk Downloader)
 * into a tighter local constellation.
 */
function compactBridgedProjects(positions, graph, meta, hubId) {
  Object.keys(meta).forEach((sid) => {
    if (meta[sid].type !== 'skill' || sid === hubId) return;
    const projs = projectNeighbors(graph, meta, sid).filter((pid) => positions[pid]);
    if (projs.length !== 2) return;
    if (graph.hasEdge(sid, hubId)) return;

    const a = positions[projs[0]];
    const b = positions[projs[1]];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (dist < 170) return;

    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const pull = Math.min(0.16, (dist - 170) / dist);
    a.x += (mx - a.x) * pull;
    a.y += (my - a.y) * pull;
    b.x += (mx - b.x) * pull;
    b.y += (my - b.y) * pull;

    if (positions[sid]) {
      positions[sid].x = mx;
      positions[sid].y = my;
    }
  });
}

/**
 * Seat exclusive skills outside their project, away from the hub.
 * Each sibling keeps a unique (radial, lateral) seat — never collapse into one
 * fallback point (that stacked FastAPI on Supabase).
 */
function reanchorExclusiveSkills(positions, graph, meta, hubId, width, height) {
  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'skill' || id === hubId) return;
    const projs = projectNeighbors(graph, meta, id);
    if (projs.length !== 1) return;
    const pid = projs[0];
    const p = positions[pid];
    if (!p) return;
    const siblings = skillNeighbors(graph, meta, pid).filter((sid) => {
      if (sid === hubId) return false;
      return projectNeighbors(graph, meta, sid).length === 1;
    });
    const slot = Math.max(0, siblings.indexOf(id));
    const n = Math.max(siblings.length, 1);
    const hub = positions[hubId] || { x: width / 2, y: height / 2 };
    const ox = p.x - hub.x;
    const oy = p.y - hub.y;
    const olen = Math.hypot(ox, oy) || 1;
    const ux = ox / olen;
    const uy = oy / olen;
    const tx = -uy;
    const ty = ux;

    const packs = {
      1: [[54, 0]],
      2: [
        [46, -58],
        [46, 58]
      ],
      3: [
        [50, -66],
        [64, 0],
        [50, 66]
      ],
      4: [
        [48, -72],
        [60, -28],
        [60, 28],
        [48, 72]
      ]
    };
    const pack = packs[Math.min(n, 4)] || packs[3];
    const off = pack[Math.min(slot, pack.length - 1)];
    let radial = off[0];
    let lateral = off[1];

    /* Bottom-of-map projects: rotate pack so ornaments stay above the label. */
    if (uy > 0.35) {
      radial = Math.max(36, radial - 8);
      if (Math.abs(lateral) < 12) {
        lateral = (slot - (n - 1) / 2) * 62 || -58;
      }
    }

    let x = p.x + ux * radial + tx * lateral;
    let y = p.y + uy * radial + ty * lateral;

    /* Label box is below the star — lift per-slot, never the same fallback. */
    if (y > p.y + 6 && Math.abs(x - p.x) < 78) {
      const side = lateral !== 0 ? Math.sign(lateral) : slot % 2 === 0 ? -1 : 1;
      const spread = 54 + slot * 36;
      x = p.x + side * spread;
      y = p.y - 26 - slot * 14;
    }

    positions[id] = { x, y };
  });
}

/** Push exclusive siblings apart if a later pass collapsed them. */
function separateExclusiveSiblings(positions, graph, meta, hubId) {
  Object.keys(meta).forEach((pid) => {
    if (meta[pid].type !== 'project' || !positions[pid]) return;
    const siblings = skillNeighbors(graph, meta, pid).filter((sid) => {
      if (sid === hubId) return false;
      return projectNeighbors(graph, meta, sid).length === 1 && positions[sid];
    });
    if (siblings.length < 2) return;

    for (let tick = 0; tick < 24; tick++) {
      for (let i = 0; i < siblings.length; i++) {
        for (let j = i + 1; j < siblings.length; j++) {
          const a = positions[siblings[i]];
          const b = positions[siblings[j]];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          const need = 64;
          if (dist >= need) continue;
          const push = (need - dist) / 2;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
    }
  });
}

/** Keep exclusive skills near their project after collision passes. */
function constrainExclusiveSkills(positions, graph, meta, hubId) {
  Object.keys(meta).forEach((id) => {
    if (meta[id].type !== 'skill' || id === hubId) return;
    const projs = projectNeighbors(graph, meta, id);
    if (projs.length !== 1) return;
    const p = positions[projs[0]];
    const s = positions[id];
    if (!p || !s) return;
    const dx = s.x - p.x;
    const dy = s.y - p.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist > 78) {
      s.x = p.x + (dx / dist) * 64;
      s.y = p.y + (dy / dist) * 64;
    } else if (dist < 42) {
      s.x = p.x + (dx / dist) * 50;
      s.y = p.y + (dy / dist) * 50;
    }
  });
}

function resolveLabelOverlaps(positions, meta, hubId, iterations) {
  const ids = Object.keys(positions);
  const metrics = {};
  ids.forEach((id) => {
    metrics[id] = labelAwareMetrics(meta[id], id);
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
        const pad = BUSY_SKILLS[a] || BUSY_SKILLS[b] ? 12 : 9;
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

        let ux;
        let uy;
        let push;
        if (overlapX < overlapY) {
          ux = dx === 0 ? 1 : Math.sign(dx);
          uy = 0;
          push = overlapX * 0.8;
        } else {
          ux = 0;
          uy = dy === 0 ? 1 : Math.sign(dy);
          push = overlapY * 0.8;
        }

        const aHub = a === hubId;
        const bHub = b === hubId;
        const aProj = meta[a].type === 'project';
        const bProj = meta[b].type === 'project';

        /* Project–project: radial-only nudge along hub rays (keeps ring angles). */
        if (aProj && bProj && hubId && positions[hubId]) {
          const hub = positions[hubId];
          const nudge = Math.min(push * 0.55, 16);
          [a, b].forEach((id, idx) => {
            const p = positions[id];
            const hx = p.x - hub.x;
            const hy = p.y - hub.y;
            const dist = Math.hypot(hx, hy) || 1;
            const dir = idx === 0 ? -1 : 1;
            p.x = hub.x + (hx / dist) * (dist + nudge * dir);
            p.y = hub.y + (hy / dist) * (dist + nudge * dir);
          });
          continue;
        }

        let w1 = aHub || aProj ? 0 : 1;
        let w2 = bHub || bProj ? 0 : 1;
        if (aProj && !bProj) {
          w1 = 0;
          w2 = 1;
        }
        if (bProj && !aProj) {
          w1 = 1;
          w2 = 0;
        }
        if (aHub) {
          w1 = 0;
          w2 = 1;
        }
        if (bHub) {
          w1 = 1;
          w2 = 0;
        }
        const sum = w1 + w2;
        if (sum === 0) continue;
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

function enforceMinDistances(positions, meta, hubId) {
  const ids = Object.keys(positions);
  for (let tick = 0; tick < 28; tick++) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i];
        const b = ids[j];
        const pa = positions[a];
        const pb = positions[b];
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        let need = 38;
        if (meta[a].type === 'project' && meta[b].type === 'project') need = 112;
        else if (a === hubId || b === hubId) need = 78;
        else if (meta[a].type === 'project' || meta[b].type === 'project') need = 66;
        else need = 72;
        if (BUSY_SKILLS[a] || BUSY_SKILLS[b]) need += 14;
        const overlap = need - dist;
        if (overlap <= 0) continue;
        const ux = dx / dist;
        const uy = dy / dist;
        const aHub = a === hubId;
        const bHub = b === hubId;
        const aProj = meta[a].type === 'project';
        const bProj = meta[b].type === 'project';
        if (aProj && bProj) continue;
        let w1 = aProj || aHub ? 0 : 1;
        let w2 = bProj || bHub ? 0 : 1;
        const sum = w1 + w2;
        if (sum === 0) continue;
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
 * Shrink disconnected / loosely-linked side constellations so they stay compact.
 */
function compactSatelliteComponents(positions, components, hubId, meta) {
  const hubComp = components.find((c) => c.indexOf(hubId) !== -1) || components[0] || [];
  const hubSet = {};
  hubComp.forEach((id) => {
    hubSet[id] = true;
  });

  components.forEach((comp) => {
    if (!comp.length) return;
    if (comp.indexOf(hubId) !== -1) return;
    if (comp.length > 6) return;

    let cx = 0;
    let cy = 0;
    comp.forEach((id) => {
      cx += positions[id].x;
      cy += positions[id].y;
    });
    cx /= comp.length;
    cy /= comp.length;

    /* Pull members toward centroid (compact constellation). */
    const pull = 0.42;
    comp.forEach((id) => {
      positions[id].x += (cx - positions[id].x) * pull;
      positions[id].y += (cy - positions[id].y) * pull;
    });

    /* Recompute centroid after pull. */
    cx = 0;
    cy = 0;
    comp.forEach((id) => {
      cx += positions[id].x;
      cy += positions[id].y;
    });
    cx /= comp.length;
    cy /= comp.length;

    /* If far from main cloud, nudge closer without overlapping hub core. */
    let hubCx = 0;
    let hubCy = 0;
    let hubN = 0;
    Object.keys(hubSet).forEach((id) => {
      if (!positions[id]) return;
      hubCx += positions[id].x;
      hubCy += positions[id].y;
      hubN += 1;
    });
    if (!hubN) return;
    hubCx /= hubN;
    hubCy /= hubN;

    const dx = cx - hubCx;
    const dy = cy - hubCy;
    const dist = Math.hypot(dx, dy) || 1;
    const target = 185;
    if (dist > target + 20) {
      const scale = target / dist;
      const ox = hubCx + dx * scale - cx;
      const oy = hubCy + dy * scale - cy;
      comp.forEach((id) => {
        positions[id].x += ox;
        positions[id].y += oy;
      });
    }
  });
}

function landscapeFit(positions, width, height, pad, hubId, meta) {
  const ids = Object.keys(positions);
  if (!ids.length) return;

  const hub = hubId && positions[hubId]
    ? positions[hubId]
    : { x: width / 2, y: height / 2 };

  /*
   * Fit from project seats (+ hub), not outer skill ornaments — otherwise
   * exclusive skills inflate the bbox and Python spokes stretch again.
   */
  let maxDx = 1;
  let maxDy = 1;
  ids.forEach((id) => {
    if (meta && meta[id] && meta[id].type === 'skill' && id !== hubId) return;
    maxDx = Math.max(maxDx, Math.abs(positions[id].x - hub.x));
    maxDy = Math.max(maxDy, Math.abs(positions[id].y - hub.y));
  });

  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  /* Uniform scale preserves spoke angles from the constellation ring. */
  const scale = Math.min(innerW / (2 * maxDx), innerH / (2 * maxDy), 1.05);

  ids.forEach((id) => {
    positions[id].x = (positions[id].x - hub.x) * scale + width / 2;
    positions[id].y = (positions[id].y - hub.y) * scale + height / 2;
  });
}

function flattenTallAspect(positions, hubId, maxHeightOverWidth) {
  const ids = Object.keys(positions);
  if (!ids.length) return;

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
  const midY =
    hubId && positions[hubId]
      ? positions[hubId].y
      : (minY + maxY) / 2;
  const scaleY = (w * maxHeightOverWidth) / h;
  ids.forEach((id) => {
    positions[id].y = (positions[id].y - midY) * scaleY + midY;
  });
}

export function computeMapLayout(config) {
  const meta = config.MAP_META;
  const links = config.MAP_LINKS;
  const width = config.MAP_W || FRAME_W;
  const height = config.MAP_H || FRAME_H;
  const graph = buildGraphologyGraph(meta, links);
  const hubId = pickSoftHub(graph, meta);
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

  const seeds = seedPositions(graph, meta, communities, centrality, similarity, hubId);
  const dimensions = {};

  const elements = [];
  graph.forEachNode((id, attrs) => {
    const metrics = labelAwareMetrics(meta[id], id);
    dimensions[id] = metrics;
    const s = seeds[id] || { x: 0, y: 0 };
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
      position: {
        x: s.x + width / 2,
        y: s.y + height / 2 + metrics.centerOffsetY
      }
    });
  });

  let edgeIndex = 0;
  graph.forEachEdge((edgeId, attrs, source, target) => {
    elements.push({
      group: 'edges',
      data: { id: 'e' + edgeIndex++, source, target }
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

  /*
   * Hold project constellation seats. fCoSE places skills only — keeps the
   * map intentional instead of collapsing into a force-directed tangle.
   * Python stays unpinned (soft center preference after layout).
   */
  const fixedNodeConstraint = Object.keys(meta)
    .filter((id) => meta[id].type === 'project' && seeds[id])
    .map((id) => ({
      nodeId: id,
      position: {
        x: seeds[id].x + width / 2,
        y: seeds[id].y + height / 2 + dimensions[id].centerOffsetY
      }
    }));

  return new Promise((resolve, reject) => {
    try {
      const layout = cy.layout({
        name: 'fcose',
        quality: 'proof',
        randomize: false,
        animate: false,
        fit: false,
        padding: 28,
        nodeDimensionsIncludeLabels: true,
        uniformNodeDimensions: false,
        /* All projects share one seeded ring — don't retile components apart. */
        packComponents: false,
        tile: false,
        samplingType: true,
        sampleSize: 25,
        nodeSeparation: 90,
        nodeRepulsion: (node) => {
          if (node.id() === hubId) return 11000;
          if (node.data('nodeType') === 'project') return 6500;
          const c = node.data('centrality') || 1;
          return 5800 + Math.min(c, 8) * 300;
        },
        idealEdgeLength: (edge) => {
          const s = edge.source();
          const t = edge.target();
          const sameCommunity = s.data('community') === t.data('community');
          if (s.id() === hubId || t.id() === hubId) {
            return sameCommunity ? 150 : 168;
          }
          if (s.data('nodeType') === 'project' || t.data('nodeType') === 'project') {
            return sameCommunity ? 64 : 78;
          }
          return 70;
        },
        edgeElasticity: (edge) => {
          const s = edge.source();
          const t = edge.target();
          if (s.id() === hubId || t.id() === hubId) return 0.22;
          return 0.55;
        },
        nestingFactor: 0.1,
        numIter: 2600,
        gravity: 0.32,
        gravityRange: 3.8,
        gravityCompound: 1.0,
        gravityRangeCompound: 1.5,
        initialEnergyOnIncremental: 0.22,
        fixedNodeConstraint,
        boundingBox: {
          x1: 24,
          y1: 40,
          w: width - 48,
          h: height - 80
        },
        stop: () => {
          const positions = {};
          const fcoseHub = hubId && cy.getElementById(hubId).length
            ? cy.getElementById(hubId).position()
            : { x: width / 2, y: height / 2 };

          /* Hub soft-centered; projects keep seeded constellation seats. */
          if (hubId) {
            positions[hubId] = { x: width / 2, y: height / 2 };
          }
          Object.keys(meta).forEach((id) => {
            if (meta[id].type !== 'project' || !seeds[id]) return;
            positions[id] = {
              x: width / 2 + seeds[id].x,
              y: height / 2 + seeds[id].y
            };
          });

          /*
           * Skills start from constellation seeds (not raw fCoSE gravity),
           * then label/aura passes refine. fCoSE still shapes edge tension
           * during the solve via fixed project seats.
           */
          Object.keys(meta).forEach((id) => {
            if (meta[id].type !== 'skill' || id === hubId || !seeds[id]) return;
            positions[id] = {
              x: width / 2 + seeds[id].x,
              y: height / 2 + seeds[id].y
            };
          });

          /* Blend a little fCoSE offset into shared skills for local breathing room. */
          cy.nodes().forEach((node) => {
            const id = node.id();
            if (meta[id].type !== 'skill' || id === hubId) return;
            if (projectNeighbors(graph, meta, id).length < 2) return;
            if (!positions[id]) return;
            const p = node.position();
            const ox = p.x - fcoseHub.x;
            const oy = p.y - fcoseHub.y - (dimensions[id] ? dimensions[id].centerOffsetY : 0);
            positions[id].x += ox * 0.18;
            positions[id].y += oy * 0.18;
          });

          landscapeFit(positions, width, height, 44, hubId, meta);

          reanchorExclusiveSkills(positions, graph, meta, hubId, width, height);
          compactSatelliteComponents(positions, components, hubId, meta);
          compactBridgedProjects(positions, graph, meta, hubId);
          reanchorExclusiveSkills(positions, graph, meta, hubId, width, height);
          reseatSharedSkills(positions, graph, meta, hubId);
          clearHubAura(positions, meta, hubId, 112, graph);
          separateNearHubSkills(positions, meta, hubId, 175, graph);
          resolveLabelOverlaps(positions, meta, hubId, 240);
          constrainExclusiveSkills(positions, graph, meta, hubId);
          enforceMinDistances(positions, meta, hubId);
          reseatSharedSkills(positions, graph, meta, hubId);
          clearHubAura(positions, meta, hubId, 104, graph);
          separateNearHubSkills(positions, meta, hubId, 165, graph);
          resolveLabelOverlaps(positions, meta, hubId, 130);
          constrainExclusiveSkills(positions, graph, meta, hubId);
          enforceProjectHubClearance(positions, meta, hubId, 148);
          reanchorExclusiveSkills(positions, graph, meta, hubId, width, height);
          separateExclusiveSiblings(positions, graph, meta, hubId);
          resolveLabelOverlaps(positions, meta, hubId, 80);
          enforceMinDistances(positions, meta, hubId);
          separateExclusiveSiblings(positions, graph, meta, hubId);
          flattenTallAspect(positions, hubId, 0.9);
          softCenterHub(positions, hubId, width, height, 1);
          compactMapAroundHub(positions, hubId, 0.86);
          resolveLabelOverlaps(positions, meta, hubId, 120);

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
