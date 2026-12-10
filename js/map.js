function svgEl(tag, attrs) {
  var el = document.createElementNS(SVGNS, tag);
  Object.keys(attrs).forEach(function (key) {
    el.setAttribute(key, attrs[key]);
  });
  return el;
}

function nodeCollisionRadius(node) {
  if (node.type === 'project') return 24 + Math.min(node.label.length, 14) * 1.7;
  return 15 + Math.min(node.label.length, 14) * 1.7;
}

function nodeVisualBox(node) {
  var hw = node.type === 'project' ? node.label.length * 3.8 : node.label.length * 3.2;
  if (node.type === 'project') {
    return { l: node.x - hw, r: node.x + hw, t: node.y - 24, b: node.y + 34 };
  }
  return { l: node.x - hw, r: node.x + hw, t: node.y - 28, b: node.y + 14 };
}

function fitMapViewBox(svg, nodes) {
  var pad = 30;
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

function wavyPath(x1, y1, x2, y2, side) {
  var mx = (x1 + x2) / 2;
  var my = (y1 + y2) / 2;
  var dx = x2 - x1;
  var dy = y2 - y1;
  var len = Math.sqrt(dx * dx + dy * dy) || 1;
  var nx = -dy / len;
  var ny = dx / len;
  var sign = side == null ? 1 : side;
  var wobble = (len > 200 ? 7 : 4) * sign;
  return 'M' + x1 + ',' + y1 + ' Q' + (mx + nx * wobble) + ',' + (my + ny * wobble) + ' ' + x2 + ',' + y2;
}

function chooseCurveSides(nodesById, edges) {
  var sides = {};
  edges.forEach(function (pair, index) {
    var a = nodesById[pair[0]];
    var b = nodesById[pair[1]];
    if (!a || !b) return;
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / len;
    var ny = dx / len;
    var bestSign = 1;
    var bestScore = Infinity;
    [-1, 1].forEach(function (sign) {
      var amp = len > 180 ? 9 : 5;
      var mx = (a.x + b.x) / 2 + nx * amp * sign;
      var my = (a.y + b.y) / 2 + ny * amp * sign;
      var score = 0;
      Object.keys(nodesById).forEach(function (id) {
        if (id === pair[0] || id === pair[1]) return;
        var n = nodesById[id];
        var ddx = n.x - mx;
        var ddy = n.y - my;
        var dd = Math.sqrt(ddx * ddx + ddy * ddy) || 0.001;
        if (dd < n.r + 12) score += (n.r + 12 - dd) * 6;
        score += 24 / dd;
      });
      if (score < bestScore) {
        bestScore = score;
        bestSign = sign;
      }
    });
    sides[pair[0] + '|' + pair[1]] = bestSign;
  });
  return sides;
}

function polishPositions(nodes, hubId) {
  var ids = nodes.map(function (n) { return n.id; });
  var byId = {};
  nodes.forEach(function (n) { byId[n.id] = n; });

  var pinned = {};
  if (hubId && byId[hubId]) {
    pinned[hubId] = { x: byId[hubId].x, y: byId[hubId].y };
  }
  nodes.forEach(function (n) {
    if (n.type === 'project') pinned[n.id] = { x: n.x, y: n.y };
  });

  var tick, p, q, n1, n2, dx, dy, d, overlap, ux, uy;
  for (tick = 0; tick < 28; tick++) {
    for (p = 0; p < ids.length; p++) {
      for (q = p + 1; q < ids.length; q++) {
        n1 = byId[ids[p]];
        n2 = byId[ids[q]];
        dx = n2.x - n1.x;
        dy = n2.y - n1.y;
        d = Math.sqrt(dx * dx + dy * dy) || 0.001;
        overlap = (n1.r + n2.r + 8) - d;
        if (overlap <= 0) continue;
        ux = dx / d;
        uy = dy / d;
        if (pinned[n1.id] && pinned[n2.id]) continue;
        if (pinned[n1.id]) {
          n2.x += ux * overlap;
          n2.y += uy * overlap;
        } else if (pinned[n2.id]) {
          n1.x -= ux * overlap;
          n1.y -= uy * overlap;
        } else {
          n1.x -= ux * overlap * 0.5;
          n1.y -= uy * overlap * 0.5;
          n2.x += ux * overlap * 0.5;
          n2.y += uy * overlap * 0.5;
        }
      }
    }
    Object.keys(pinned).forEach(function (id) {
      byId[id].x = pinned[id].x;
      byId[id].y = pinned[id].y;
    });
  }
}

function buildNodesFromPositions(positions) {
  return Object.keys(MAP_META).map(function (id) {
    var meta = MAP_META[id];
    var pos = positions[id] || { x: 0, y: 0 };
    return {
      id: id,
      label: meta.label,
      type: meta.type,
      jump: meta.jump,
      note: meta.note,
      x: pos.x,
      y: pos.y,
      r: nodeCollisionRadius({ type: meta.type, label: meta.label })
    };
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
  var curveSides = chooseCurveSides(nodeById, MAP_LINKS);

  MAP_LINKS.forEach(function (pair) {
    var a = nodeById[pair[0]];
    var b = nodeById[pair[1]];
    if (!a || !b) return;
    var pa = nodeAnchor(a);
    var pb = nodeAnchor(b);
    var path = svgEl('path', {
      d: wavyPath(pa.x, pa.y, pb.x, pb.y, curveSides[pair[0] + '|' + pair[1]]),
      class: 'map-path'
    });
    linksGroup.appendChild(path);
  });

  linksGroup.querySelectorAll('.map-path').forEach(function (path) {
    var len = path.getTotalLength();
    path.style.strokeDasharray = len;
    path.style.strokeDashoffset = len;
  });

  nodes.forEach(function (node) {
    var g = svgEl('g', {
      class: node.type === 'project' ? 'map-node' : 'skill-node',
      transform: 'translate(' + node.x + ',' + node.y + ')'
    });

    if (node.type === 'project') {
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.appendChild(svgEl('text', { x: 0, y: 0, class: 'proj-star' })).textContent = '\u2606';
      g.appendChild(svgEl('text', { x: 0, y: 24, class: 'proj-label' })).textContent = node.label;
      if (node.note) {
        g.appendChild(svgEl('text', { x: 14, y: -14, class: 'map-hover-note' })).textContent = '\u2190 ' + node.note;
      }
      g.addEventListener('click', function () {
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

    nodesGroup.appendChild(g);
  });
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

function drawSketchMap() {
  var engine = getLayoutEngine();
  if (!engine) {
    console.error('MapLayout bundle missing. Run: npm run build:map');
    return Promise.resolve();
  }

  return engine
    .computeMapLayout({
      MAP_META: MAP_META,
      MAP_LINKS: MAP_LINKS,
      MAP_W: typeof MAP_W === 'number' ? MAP_W : 1000,
      MAP_H: typeof MAP_H === 'number' ? MAP_H : 600
    })
    .then(function (result) {
      var nodes = buildNodesFromPositions(result.positions);
      polishPositions(nodes, result.hubId || 'python');
      renderSketchMap(nodes);
      return result;
    })
    .catch(function (err) {
      console.error('Map layout failed', err);
    });
}

var mapResizeTimer = null;
function scheduleMapRelayout() {
  if (mapResizeTimer) clearTimeout(mapResizeTimer);
  mapResizeTimer = setTimeout(function () {
    var mapSvg = document.querySelector('.map-svg');
    var wasDrawn = mapSvg && mapSvg.classList.contains('map-drawn');
    drawSketchMap().then(function () {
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
}
