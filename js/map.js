function svgEl(tag, attrs) {
  var el = document.createElementNS(SVGNS, tag);
  Object.keys(attrs).forEach(function (key) {
    el.setAttribute(key, attrs[key]);
  });
  return el;
}

var MEASURE_CANVAS = null;

function measureLabelWidth(label, font, fallbackCharW) {
  var text = label || '';
  if (typeof document !== 'undefined') {
    try {
      if (!MEASURE_CANVAS) MEASURE_CANVAS = document.createElement('canvas');
      var ctx = MEASURE_CANVAS.getContext('2d');
      if (ctx) {
        ctx.font = font;
        var w = ctx.measureText(text).width;
        if (w > 0) return w;
      }
    } catch (err) {
      /* fall through */
    }
  }
  return Math.max(text.length, 1) * fallbackCharW;
}

/**
 * Marker-anchored visual footprint matching renderSketchMap geometry.
 * Projects: star at (0,0), label at y=24. Skills: label at y=-10, dot at y=4.
 */
function nodeMetrics(node) {
  if (node.type === 'project') {
    var pw = measureLabelWidth(node.label, '700 19px "Patrick Hand", cursive', 9.2);
    var boxW = Math.max(36, pw + 10);
    return {
      markerR: 16,
      box: { l: -boxW / 2, r: boxW / 2, t: -20, b: 36 },
      label: { l: -boxW / 2, r: boxW / 2, t: 12, b: 34 }
    };
  }
  var sw = measureLabelWidth(node.label, '700 18px Gaegu, cursive', 8.4);
  var skillW = Math.max(28, sw + 8);
  return {
    markerR: 8,
    box: { l: -skillW / 2, r: skillW / 2, t: -28, b: 14 },
    label: { l: -skillW / 2, r: skillW / 2, t: -26, b: -8 }
  };
}

function nodeCollisionRadius(node) {
  var m = nodeMetrics(node);
  var bw = m.box.r - m.box.l;
  var bh = m.box.b - m.box.t;
  return Math.max(m.markerR + 4, Math.sqrt(bw * bw + bh * bh) / 4);
}

function nodeVisualBox(node) {
  var m = nodeMetrics(node);
  return {
    l: node.x + m.box.l,
    r: node.x + m.box.r,
    t: node.y + m.box.t,
    b: node.y + m.box.b
  };
}

function absoluteLabelBox(node) {
  var m = nodeMetrics(node);
  return {
    l: node.x + m.label.l,
    r: node.x + m.label.r,
    t: node.y + m.label.t,
    b: node.y + m.label.b
  };
}

function fitMapViewBox(svg, nodes) {
  var pad = 28;
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  nodes.forEach(function (node) {
    var box = nodeVisualBox(node);
    minX = Math.min(minX, box.l);
    minY = Math.min(minY, box.t);
    maxX = Math.max(maxX, box.r);
    maxY = Math.max(maxY, box.b);
  });
  svg.setAttribute('viewBox', [minX - pad, minY - pad, maxX - minX + pad * 2, maxY - minY + pad * 2].join(' '));
}

function clearGroup(group) {
  while (group.firstChild) group.removeChild(group.firstChild);
}

function nodeAnchor(node) {
  return { x: node.x, y: node.y + (node.type === 'project' ? 2 : 4) };
}

function pointOnQuad(x1, y1, cx, cy, x2, y2, t) {
  var u = 1 - t;
  return {
    x: u * u * x1 + 2 * u * t * cx + t * t * x2,
    y: u * u * y1 + 2 * u * t * cy + t * t * y2
  };
}

function wavyPath(x1, y1, x2, y2, side, amp) {
  var mx = (x1 + x2) / 2;
  var my = (y1 + y2) / 2;
  var dx = x2 - x1;
  var dy = y2 - y1;
  var len = Math.sqrt(dx * dx + dy * dy) || 1;
  var nx = -dy / len;
  var ny = dx / len;
  var sign = side == null ? 1 : side;
  /* Subtle constellation bends — enough to dodge labels when needed. */
  var wobble = (amp != null ? amp : (len > 180 ? 8 : 4.5)) * sign;
  return 'M' + x1 + ',' + y1 + ' Q' + (mx + nx * wobble) + ',' + (my + ny * wobble) + ' ' + x2 + ',' + y2;
}

function curveControl(a, b, sign, amp) {
  var dx = b.x - a.x;
  var dy = b.y - a.y;
  var len = Math.sqrt(dx * dx + dy * dy) || 1;
  var nx = -dy / len;
  var ny = dx / len;
  return {
    x: (a.x + b.x) / 2 + nx * amp * sign,
    y: (a.y + b.y) / 2 + ny * amp * sign,
    len: len
  };
}

function pointHitsBox(pt, box, pad) {
  return pt.x >= box.l - pad && pt.x <= box.r + pad && pt.y >= box.t - pad && pt.y <= box.b + pad;
}

function scoreCurveAgainstNodes(aId, bId, ctrl, nodesById) {
  var a = nodesById[aId];
  var b = nodesById[bId];
  var score = 0;
  var samples = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  Object.keys(nodesById).forEach(function (id) {
    if (id === aId || id === bId) return;
    var n = nodesById[id];
    var box = nodeVisualBox(n);
    var label = absoluteLabelBox(n);
    var minD = Infinity;
    samples.forEach(function (t) {
      var pt = pointOnQuad(a.x, a.y, ctrl.x, ctrl.y, b.x, b.y, t);
      if (pointHitsBox(pt, label, 4)) score += 140;
      else if (pointHitsBox(pt, box, 3)) score += 95;
      var dd = Math.hypot(pt.x - n.x, pt.y - n.y);
      if (dd < minD) minD = dd;
    });
    var clear = (n.r || 20) + 14;
    if (minD < clear) score += (clear - minD) * 14;
    score += 18 / Math.max(minD, 1);
  });
  /* Prefer calm strokes, but never at the cost of cutting labels. */
  score += ctrl.len * 0.01 + Math.abs(ctrl.x - (a.x + b.x) / 2) * 0.025;
  score += Math.abs(ctrl.y - (a.y + b.y) / 2) * 0.025;
  return score;
}

function segmentsCross(a1, a2, b1, b2) {
  function cross(p, q, r) {
    return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  }
  var d1 = cross(a1, a2, b1);
  var d2 = cross(a1, a2, b2);
  var d3 = cross(b1, b2, a1);
  var d4 = cross(b1, b2, a2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

function chooseCurveRoutes(nodesById, edges) {
  var routes = {};
  var order = edges.slice().sort(function (p1, p2) {
    var a1 = nodesById[p1[0]];
    var b1 = nodesById[p1[1]];
    var a2 = nodesById[p2[0]];
    var b2 = nodesById[p2[1]];
    var l1 = a1 && b1 ? Math.hypot(b1.x - a1.x, b1.y - a1.y) : 0;
    var l2 = a2 && b2 ? Math.hypot(b2.x - a2.x, b2.y - a2.y) : 0;
    return l1 - l2;
  });

  order.forEach(function (pair) {
    var a = nodesById[pair[0]];
    var b = nodesById[pair[1]];
    if (!a || !b) return;
    var len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    var amps = [3, 7, 12, 18, 26, 36, 48];
    var best = { sign: 1, amp: len > 160 ? 10 : 5, score: Infinity };

    [-1, 1].forEach(function (sign) {
      amps.forEach(function (amp) {
        var ctrl = curveControl(a, b, sign, amp);
        var score = scoreCurveAgainstNodes(pair[0], pair[1], ctrl, nodesById);

        Object.keys(routes).forEach(function (key) {
          var other = routes[key];
          var oa = nodesById[other.a];
          var ob = nodesById[other.b];
          if (!oa || !ob) return;
          if (other.a === pair[0] || other.a === pair[1] || other.b === pair[0] || other.b === pair[1]) {
            return;
          }
          var oc = curveControl(oa, ob, other.sign, other.amp);
          var samples = [0.28, 0.5, 0.72];
          samples.forEach(function (t) {
            var p1 = pointOnQuad(a.x, a.y, ctrl.x, ctrl.y, b.x, b.y, t - 0.1);
            var p2 = pointOnQuad(a.x, a.y, ctrl.x, ctrl.y, b.x, b.y, t + 0.1);
            var q1 = pointOnQuad(oa.x, oa.y, oc.x, oc.y, ob.x, ob.y, t - 0.1);
            var q2 = pointOnQuad(oa.x, oa.y, oc.x, oc.y, ob.x, ob.y, t + 0.1);
            if (segmentsCross(p1, p2, q1, q2)) score += 36;
          });
          var midA = pointOnQuad(a.x, a.y, ctrl.x, ctrl.y, b.x, b.y, 0.5);
          var midB = pointOnQuad(oa.x, oa.y, oc.x, oc.y, ob.x, ob.y, 0.5);
          var md = Math.hypot(midA.x - midB.x, midA.y - midB.y) || 0.001;
          if (md < 14) score += (14 - md) * 3;
        });

        if (score < best.score) {
          best = { sign: sign, amp: amp, score: score };
        }
      });
    });

    routes[pair[0] + '|' + pair[1]] = {
      a: pair[0],
      b: pair[1],
      sign: best.sign,
      amp: best.amp
    };
  });

  return routes;
}

function buildNodesFromPositions(positions) {
  return Object.keys(MAP_META).map(function (id) {
    var meta = MAP_META[id];
    var pos = positions[id] || { x: 0, y: 0 };
    var node = {
      id: id,
      label: meta.label,
      type: meta.type,
      jump: meta.jump,
      note: meta.note,
      x: pos.x,
      y: pos.y
    };
    node.r = nodeCollisionRadius(node);
    return node;
  });
}

/* Live map interaction state (drag keeps edges attached). */
var mapInteract = {
  svg: null,
  nodes: null,
  nodeById: null,
  routes: null,
  pathByEdge: null,
  elById: null,
  adj: null,
  bounds: null,
  drag: null,
  suppressClick: false
};

function buildAdjacency(edges) {
  var adj = {};
  edges.forEach(function (pair) {
    if (!adj[pair[0]]) adj[pair[0]] = [];
    if (!adj[pair[1]]) adj[pair[1]] = [];
    adj[pair[0]].push(pair);
    adj[pair[1]].push(pair);
  });
  return adj;
}

function edgeKey(pair) {
  return pair[0] + '|' + pair[1];
}

function clientToSvgPoint(svg, clientX, clientY) {
  var pt = svg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  var ctm = svg.getScreenCTM();
  if (!ctm) return { x: clientX, y: clientY };
  return pt.matrixTransform(ctm.inverse());
}

function clampToBounds(x, y, bounds, pad) {
  if (!bounds) return { x: x, y: y };
  var p = pad == null ? 24 : pad;
  return {
    x: Math.max(bounds.minX + p, Math.min(bounds.maxX - p, x)),
    y: Math.max(bounds.minY + p, Math.min(bounds.maxY - p, y))
  };
}

function refreshEdgePath(pair) {
  if (!mapInteract.pathByEdge || !mapInteract.nodeById) return;
  var key = edgeKey(pair);
  var path = mapInteract.pathByEdge[key];
  var a = mapInteract.nodeById[pair[0]];
  var b = mapInteract.nodeById[pair[1]];
  if (!path || !a || !b) return;
  var route = (mapInteract.routes && mapInteract.routes[key]) || { sign: 1, amp: 6 };
  var pa = nodeAnchor(a);
  var pb = nodeAnchor(b);
  path.setAttribute('d', wavyPath(pa.x, pa.y, pb.x, pb.y, route.sign, route.amp));
  path.style.strokeDasharray = 'none';
  path.style.strokeDashoffset = '0';
}

function refreshConnectedEdges(nodeId) {
  var links = mapInteract.adj && mapInteract.adj[nodeId];
  if (!links) return;
  links.forEach(refreshEdgePath);
}

function setNodePosition(node, x, y) {
  var clamped = clampToBounds(x, y, mapInteract.bounds, 28);
  node.x = clamped.x;
  node.y = clamped.y;
  var el = mapInteract.elById && mapInteract.elById[node.id];
  if (el) el.setAttribute('transform', 'translate(' + node.x + ',' + node.y + ')');
  refreshConnectedEdges(node.id);
}

function endMapDrag(e) {
  var drag = mapInteract.drag;
  if (!drag) return;
  var el = mapInteract.elById && mapInteract.elById[drag.id];
  if (el) {
    el.classList.remove('is-dragging');
    try {
      if (e && e.pointerId != null) el.releasePointerCapture(e.pointerId);
    } catch (err) { /* ignore */ }
  }
  if (mapInteract.svg) mapInteract.svg.classList.remove('map-dragging');
  /* Suppress the click that fires after a real drag. */
  mapInteract.suppressClick = drag.moved;
  mapInteract.drag = null;
  if (mapInteract.suppressClick) {
    setTimeout(function () { mapInteract.suppressClick = false; }, 0);
  }
}

function attachNodeDrag(g, node) {
  g.style.touchAction = 'none';
  g.addEventListener('pointerdown', function (e) {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    var svg = mapInteract.svg;
    if (!svg) return;
    var pt = clientToSvgPoint(svg, e.clientX, e.clientY);
    mapInteract.drag = {
      id: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      offsetX: pt.x - node.x,
      offsetY: pt.y - node.y,
      moved: false
    };
    g.classList.add('is-dragging');
    svg.classList.add('map-dragging');
    try { g.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });

  g.addEventListener('pointermove', function (e) {
    var drag = mapInteract.drag;
    if (!drag || drag.id !== node.id) return;
    var dx = e.clientX - drag.startClientX;
    var dy = e.clientY - drag.startClientY;
    if (!drag.moved && (dx * dx + dy * dy) > 16) drag.moved = true;
    var pt = clientToSvgPoint(mapInteract.svg, e.clientX, e.clientY);
    setNodePosition(node, pt.x - drag.offsetX, pt.y - drag.offsetY);
  });

  g.addEventListener('pointerup', endMapDrag);
  g.addEventListener('pointercancel', endMapDrag);
  g.addEventListener('lostpointercapture', function () {
    if (mapInteract.drag && mapInteract.drag.id === node.id) {
      var el = mapInteract.elById && mapInteract.elById[node.id];
      if (el) el.classList.remove('is-dragging');
      if (mapInteract.svg) mapInteract.svg.classList.remove('map-dragging');
      mapInteract.drag = null;
    }
  });
}

function renderSketchMap(nodes) {
  var mapSvg = document.querySelector('.map-svg');
  var linksGroup = document.getElementById('map-links');
  var nodesGroup = document.getElementById('map-nodes');
  if (!mapSvg || !linksGroup || !nodesGroup) return;

  clearGroup(linksGroup);
  clearGroup(nodesGroup);
  fitMapViewBox(mapSvg, nodes);

  var nodeById = {};
  nodes.forEach(function (n) { nodeById[n.id] = n; });
  var curveRoutes = chooseCurveRoutes(nodeById, MAP_LINKS);
  var pathByEdge = {};
  var elById = {};
  var bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  nodes.forEach(function (node) {
    var box = nodeVisualBox(node);
    bounds.minX = Math.min(bounds.minX, box.l);
    bounds.minY = Math.min(bounds.minY, box.t);
    bounds.maxX = Math.max(bounds.maxX, box.r);
    bounds.maxY = Math.max(bounds.maxY, box.b);
  });
  /* Give drag a little room past the initial constellation bbox. */
  bounds.minX -= 40;
  bounds.minY -= 40;
  bounds.maxX += 40;
  bounds.maxY += 40;

  /* Edges first so they stay behind nodes. */
  MAP_LINKS.forEach(function (pair) {
    var a = nodeById[pair[0]];
    var b = nodeById[pair[1]];
    if (!a || !b) return;
    var pa = nodeAnchor(a);
    var pb = nodeAnchor(b);
    var route = curveRoutes[pair[0] + '|' + pair[1]] || { sign: 1, amp: 6 };
    var path = svgEl('path', {
      d: wavyPath(pa.x, pa.y, pb.x, pb.y, route.sign, route.amp),
      class: 'map-path'
    });
    linksGroup.appendChild(path);
    pathByEdge[edgeKey(pair)] = path;
  });

  linksGroup.querySelectorAll('.map-path').forEach(function (path) {
    var len = path.getTotalLength();
    path.style.strokeDasharray = len;
    path.style.strokeDashoffset = len;
  });

  nodes.forEach(function (node) {
    var g = svgEl('g', {
      class: (node.type === 'project' ? 'map-node' : 'skill-node') + ' is-draggable',
      transform: 'translate(' + node.x + ',' + node.y + ')'
    });
    g.setAttribute('data-id', node.id);

    if (node.type === 'project') {
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.appendChild(svgEl('text', { x: 0, y: 0, class: 'proj-star' })).textContent = '\u2606';
      g.appendChild(svgEl('text', { x: 0, y: 24, class: 'proj-label' })).textContent = node.label;
      if (node.note) {
        g.appendChild(svgEl('text', { x: 14, y: -14, class: 'map-hover-note' })).textContent = '\u2190 ' + node.note;
      }
      g.addEventListener('click', function (e) {
        if (mapInteract.suppressClick) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        var target = document.getElementById(node.jump);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      g.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          var target = document.getElementById(node.jump);
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    } else {
      g.appendChild(svgEl('text', { x: 0, y: -10, class: 'skill-label' })).textContent = node.label;
      g.appendChild(svgEl('circle', { cx: 0, cy: 4, r: 5, class: 'skill-dot' }));
    }

    attachNodeDrag(g, node);
    elById[node.id] = g;
    nodesGroup.appendChild(g);
  });

  mapInteract.svg = mapSvg;
  mapInteract.nodes = nodes;
  mapInteract.nodeById = nodeById;
  mapInteract.routes = curveRoutes;
  mapInteract.pathByEdge = pathByEdge;
  mapInteract.elById = elById;
  mapInteract.adj = buildAdjacency(MAP_LINKS);
  mapInteract.bounds = bounds;
  mapInteract.drag = null;
}

function getLayoutEngine() {
  if (window.MapLayout && typeof window.MapLayout.computeMapLayout === 'function') {
    return window.MapLayout;
  }
  if (window.MapLayout && window.MapLayout.default && typeof window.MapLayout.default.computeMapLayout === 'function') {
    return window.MapLayout.default;
  }
  return null;
}

/* Cache layout so resize does not reshuffle nodes. */
var cachedMapNodes = null;
var layoutInFlight = null;

function isMapEditMode() {
  try {
    return /(?:\?|&)edit=1(?:&|$)/.test(window.location.search);
  } catch (err) {
    return false;
  }
}

function savedPositionsAreComplete(saved) {
  if (!saved || typeof saved !== 'object') return false;
  return Object.keys(MAP_META).every(function (id) {
    var p = saved[id];
    return p && typeof p.x === 'number' && typeof p.y === 'number';
  });
}

function collectLivePositions() {
  var positions = {};
  if (!mapInteract.nodes) return positions;
  mapInteract.nodes.forEach(function (node) {
    positions[node.id] = {
      x: Math.round(node.x * 10) / 10,
      y: Math.round(node.y * 10) / 10
    };
  });
  return positions;
}

function buildSavedPositionsFile(positions) {
  return [
    '/**',
    ' * Hand-arranged map layout for all visitors.',
    ' * Generated from ?edit=1 — replace js/map-saved-positions.js and commit.',
    ' */',
    'var MAP_SAVED_POSITIONS = ' + JSON.stringify(positions, null, 2) + ';',
    ''
  ].join('\n');
}

function downloadSavedLayout() {
  var positions = collectLivePositions();
  if (!Object.keys(positions).length) {
    window.alert('Map is not ready yet.');
    return;
  }
  var blob = new Blob([buildSavedPositionsFile(positions)], { type: 'text/javascript;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'map-saved-positions.js';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function copySavedLayout() {
  var positions = collectLivePositions();
  if (!Object.keys(positions).length) {
    window.alert('Map is not ready yet.');
    return;
  }
  var text = buildSavedPositionsFile(positions);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () {
      window.alert('Layout copied. Paste into js/map-saved-positions.js and commit.');
    }).catch(function () {
      window.prompt('Copy this into js/map-saved-positions.js:', text);
    });
  } else {
    window.prompt('Copy this into js/map-saved-positions.js:', text);
  }
}

function clearSavedLayoutHint() {
  window.alert(
    'To revert to the automatic layout: set MAP_SAVED_POSITIONS = null in js/map-saved-positions.js, then commit.'
  );
}

function ensureMapEditBar() {
  if (!isMapEditMode() || document.getElementById('map-edit-bar')) return;
  var bar = document.createElement('div');
  bar.id = 'map-edit-bar';
  bar.innerHTML =
    '<strong>map edit mode</strong>' +
    '<span>drag nodes, then save the layout for everyone</span>' +
    '<button type="button" id="map-edit-download">Download layout</button>' +
    '<button type="button" id="map-edit-copy">Copy layout</button>' +
    '<button type="button" id="map-edit-clear-hint">How to reset</button>';
  document.body.appendChild(bar);
  document.getElementById('map-edit-download').addEventListener('click', downloadSavedLayout);
  document.getElementById('map-edit-copy').addEventListener('click', copySavedLayout);
  document.getElementById('map-edit-clear-hint').addEventListener('click', clearSavedLayoutHint);
  document.body.classList.add('map-edit-mode');
}

function drawSketchMap(forceRelayout) {
  if (!forceRelayout && cachedMapNodes) {
    renderSketchMap(cachedMapNodes);
    return Promise.resolve({ positions: null, cached: true });
  }

  var saved =
    typeof MAP_SAVED_POSITIONS !== 'undefined' && MAP_SAVED_POSITIONS
      ? MAP_SAVED_POSITIONS
      : null;

  if (!forceRelayout && savedPositionsAreComplete(saved)) {
    var nodes = buildNodesFromPositions(saved);
    cachedMapNodes = nodes;
    renderSketchMap(nodes);
    return Promise.resolve({ positions: saved, cached: false, saved: true });
  }

  var engine = getLayoutEngine();
  if (!engine) {
    console.error('MapLayout bundle missing. Run: npm run build:map');
    return Promise.resolve();
  }

  if (layoutInFlight) return layoutInFlight;

  layoutInFlight = engine
    .computeMapLayout({
      MAP_META: MAP_META,
      MAP_LINKS: MAP_LINKS,
      MAP_W: typeof MAP_W === 'number' ? MAP_W : 1000,
      MAP_H: typeof MAP_H === 'number' ? MAP_H : 600
    })
    .then(function (result) {
      var next = buildNodesFromPositions(result.positions);
      /* Collision / spacing owned by fCoSE + label pass in the layout engine. */
      cachedMapNodes = next;
      renderSketchMap(next);
      return result;
    })
    .catch(function (err) {
      console.error('Map layout failed', err);
    })
    .finally(function () {
      layoutInFlight = null;
    });

  return layoutInFlight;
}

var mapResizeTimer = null;
function scheduleMapRelayout() {
  if (mapResizeTimer) clearTimeout(mapResizeTimer);
  mapResizeTimer = setTimeout(function () {
    var mapSvg = document.querySelector('.map-svg');
    var wasDrawn = mapSvg && mapSvg.classList.contains('map-drawn');
    /*
     * Re-render only (same positions). SVG viewBox keeps the map responsive
     * without re-running fCoSE, which would look like random reshuffling.
     */
    drawSketchMap(false).then(function () {
      if (mapSvg && wasDrawn) {
        mapSvg.classList.add('map-drawn', 'map-in-view', 'is-visible');
        mapSvg.querySelectorAll('.map-path').forEach(function (path) {
          path.style.strokeDashoffset = '0';
        });
      }
    });
  }, 180);
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', scheduleMapRelayout);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureMapEditBar);
  } else {
    ensureMapEditBar();
  }
}
