/**
 * family-layout.js — the Family tree tab: who stands where, and the lines.
 *
 * LOCATION: js/tree/family-layout.js
 *
 * One row per generation. Partners (and co-parents) stand together as a
 * unit, rows are ordered to keep lines from crossing, and every set of
 * parents gets its own lane between rows so two families never share a
 * bar. Pure: no DOM.
 */
(function (root) {
    'use strict';

    var NODE_W = 140, NODE_H = 48;
    var SLOT = 164;          // centre to centre inside a couple
    var UNIT_GAP = 1.3;      // centre to centre between units, in slots
    var LANE = 14, MIN_GAP = 74;
    var TONES = 5;           // line colours, so neighbouring families differ

    function mean(list) { return list.reduce(function (t, v) { return t + v; }, 0) / list.length; }
    function push(map, key, value) { if (!map.has(key)) map.set(key, []); map.get(key).push(value); }

    function layout(g, ids, links) {
        var wanted = new Set(ids);
        links = links.filter(function (l) { return wanted.has(l.a) && wanted.has(l.b); });

        // Families: the children of one exact set of parents.
        var parentsOf = new Map();
        links.forEach(function (l) { if (l.kind === 'parent') push(parentsOf, l.b, l); });
        var byKey = new Map();
        parentsOf.forEach(function (childLinks, child) {
            var parents = childLinks.map(function (l) { return l.a; }).sort();
            var key = parents.join('|');
            if (!byKey.has(key)) byKey.set(key, { parents: parents, children: [] });
            byKey.get(key).children.push({ id: child, links: childLinks });
        });
        var families = Array.from(byKey.values());

        var components = _components(ids, links);
        var pos = new Map(), left = 0, top = 0, rowHeight = 0, width = 0, lines = [];
        var maxWidth = Math.max(10, Math.ceil(Math.sqrt(ids.length) * 3)) * SLOT;
        components.forEach(function (members) {
            var inside = new Set(members);
            var box = _component(g, members,
                links.filter(function (l) { return inside.has(l.a); }),
                families.filter(function (f) { return inside.has(f.parents[0]); }));
            if (left > 0 && left + box.width > maxWidth) { left = 0; top += rowHeight + 90; rowHeight = 0; }
            box.pos.forEach(function (p, id) { pos.set(id, { x: left + p.x, y: top + p.y }); });
            box.lines.forEach(function (line) {
                line.points = line.points.map(function (p) { return [p[0] + left, p[1] + top]; });
                lines.push(line);
            });
            left += box.width + SLOT * 0.6;
            width = Math.max(width, left);
            rowHeight = Math.max(rowHeight, box.height);
        });
        return { pos: pos, lines: lines, width: width, height: top + rowHeight };
    }

    function _components(ids, links) {
        var adj = new Map(ids.map(function (id) { return [id, []]; }));
        links.forEach(function (l) { adj.get(l.a).push(l.b); adj.get(l.b).push(l.a); });
        var seen = new Set(), out = [];
        ids.forEach(function (start) {
            if (seen.has(start)) return;
            var members = [start];
            seen.add(start);
            for (var i = 0; i < members.length; i++) {
                adj.get(members[i]).forEach(function (next) {
                    if (!seen.has(next)) { seen.add(next); members.push(next); }
                });
            }
            out.push(members);
        });
        return out.sort(function (a, b) { return b.length - a.length; });
    }

    /** Generation number for each person. */
    function _levels(members, links) {
        var head = new Map(members.map(function (id) { return [id, id]; }));
        function find(id) { while (head.get(id) !== id) id = head.get(id); return id; }
        var parentLinks = links.filter(function (l) { return l.kind === 'parent'; });
        var coParents = new Map();
        parentLinks.forEach(function (l) { push(coParents, l.b, l.a); });
        links.forEach(function (l) { if (l.kind === 'committed') head.set(find(l.a), find(l.b)); });
        coParents.forEach(function (list) {
            list.slice(1).forEach(function (id) { head.set(find(id), find(list[0])); });
        });

        var level = new Map(members.map(function (id) { return [find(id), 0]; }));
        var i, moved;
        // The pass limit stops odd data (married to an ancestor) looping.
        for (i = 0; i < level.size; i++) {
            moved = false;
            parentLinks.forEach(function (l) {
                var p = find(l.a), c = find(l.b);
                if (p !== c && level.get(c) < level.get(p) + 1) { level.set(c, level.get(p) + 1); moved = true; }
            });
            if (!moved) break;
        }
        // Parents who married in sit just above their children.
        var hasParent = new Set(parentLinks.map(function (l) { return find(l.b); }));
        for (i = 0; i < level.size; i++) {
            var lowest = new Map();
            parentLinks.forEach(function (l) {
                var p = find(l.a), c = find(l.b);
                if (p !== c) lowest.set(p, Math.min(lowest.has(p) ? lowest.get(p) : Infinity, level.get(c) - 1));
            });
            moved = false;
            lowest.forEach(function (n, p) {
                if (!hasParent.has(p) && n > level.get(p)) { level.set(p, n); moved = true; }
            });
            if (!moved) break;
        }
        // Anyone tied in only by romance sits level with that partner.
        var fixed = new Set();
        parentLinks.forEach(function (l) { fixed.add(find(l.a)); fixed.add(find(l.b)); });
        if (!fixed.size) fixed.add(find(members[0]));
        for (i = 0; i < members.length; i++) {
            moved = false;
            links.forEach(function (l) {
                var a = find(l.a), b = find(l.b);
                if (fixed.has(a) === fixed.has(b)) return;
                var from = fixed.has(a) ? a : b, to = from === a ? b : a;
                level.set(to, level.get(from));
                fixed.add(to);
                moved = true;
            });
            if (!moved) break;
        }
        var min = Math.min.apply(null, Array.from(level.values()));
        return new Map(members.map(function (id) { return [id, level.get(find(id)) - min]; }));
    }

    /** Partners and co-parents in one row, ordered so couples are adjacent. */
    function _units(members, level, links, families) {
        var partners = new Map(members.map(function (id) { return [id, new Set()]; }));
        function join(a, b) {
            if (a !== b && level.get(a) === level.get(b)) { partners.get(a).add(b); partners.get(b).add(a); }
        }
        links.forEach(function (l) { if (l.kind === 'committed') join(l.a, l.b); });
        families.forEach(function (f) { if (f.parents.length === 2) join(f.parents[0], f.parents[1]); });

        var done = new Set(), units = [];
        members.forEach(function (start) {
            if (done.has(start)) return;
            var group = [start];
            done.add(start);
            for (var i = 0; i < group.length; i++) {
                partners.get(group[i]).forEach(function (next) {
                    if (!done.has(next)) { done.add(next); group.push(next); }
                });
            }
            // Walk outwards from the best-connected person, one side then
            // the other, so someone with two partners stands between them.
            var hub = group.slice().sort(function (a, b) { return partners.get(b).size - partners.get(a).size; })[0];
            var order = [hub], used = new Set(order);
            Array.from(partners.get(hub)).forEach(function (first, i) {
                var queue = [first];
                while (queue.length) {
                    var id = queue.shift();
                    if (used.has(id)) continue;
                    used.add(id);
                    if (i % 2) order.unshift(id); else order.push(id);
                    partners.get(id).forEach(function (n) { queue.push(n); });
                }
            });
            units.push({ ids: order, row: level.get(start) });
        });
        return units;
    }

    function _component(g, members, links, families) {
        var level = _levels(members, links);
        var units = _units(members, level, links, families);
        var unitOf = new Map();
        units.forEach(function (u) { u.ids.forEach(function (id) { unitOf.set(id, u); }); });
        var parents = new Map(), children = new Map();
        families.forEach(function (f) {
            f.children.forEach(function (c) {
                f.parents.forEach(function (p) { push(parents, c.id, p); push(children, p, c.id); });
            });
        });
        function born(id) {
            var y = g.people.get(id).birthYear;
            return y === null ? Infinity : y;
        }

        // Starting order: walk down each family, eldest child first.
        var rows = [], placed = new Set();
        function visit(u) {
            if (placed.has(u)) return;
            placed.add(u);
            (rows[u.row] = rows[u.row] || []).push(u);
            u.ids.forEach(function (id) {
                (children.get(id) || []).slice().sort(function (a, b) { return born(a) - born(b); })
                    .forEach(function (c) { visit(unitOf.get(c)); });
            });
        }
        units.slice().sort(function (a, b) {
            return a.row - b.row || born(a.ids[0]) - born(b.ids[0]);
        }).forEach(visit);
        rows = Array.from(rows, function (r) { return r || []; });

        _order(rows, parents, children);

        // Horizontal positions, in slots.
        var x = new Map();
        rows.forEach(function (row) {
            var at = 0;
            row.forEach(function (u) {
                u.ids.forEach(function (id, i) { x.set(id, at + i); });
                at += u.ids.length - 1 + UNIT_GAP;
            });
        });
        function pass(row, towards) {
            var wants = row.map(function (u) {
                var offsets = [];
                u.ids.forEach(function (id, i) {
                    var kin = towards.get(id);
                    if (!kin) return;
                    var target = mean(kin.map(function (k) { return x.get(k); }));
                    // A parent's share of the couple sits over the children,
                    // so aim from the couple's midpoint.
                    var from = i;
                    if (towards === children) {
                        var other = u.ids.indexOf((parents.get(kin[0]) || []).filter(function (p) { return p !== id; })[0]);
                        if (other >= 0) from = (i + other) / 2;
                    }
                    offsets.push(target - from);
                });
                return offsets.length ? mean(offsets) : x.get(u.ids[0]);
            });
            _spread(row, wants, x);
        }
        for (var i = 0; i < 8; i++) {
            rows.forEach(function (row) { pass(row, parents); });
            rows.slice().reverse().forEach(function (row) { pass(row, children); });
        }

        var min = Math.min.apply(null, Array.from(x.values()));
        var max = Math.max.apply(null, Array.from(x.values()));
        var px = new Map(members.map(function (id) { return [id, (x.get(id) - min) * SLOT + NODE_W / 2]; }));

        return _route(links, families, rows, level, px, (max - min) * SLOT + NODE_W);
    }

    /** Barycentre sweeps; keep whichever order crossed the fewest lines. */
    function _order(rows, parents, children) {
        var at = new Map();
        function index() {
            rows.forEach(function (row) {
                var n = 0;
                row.forEach(function (u) { u.ids.forEach(function (id) { at.set(id, n++); }); });
            });
        }
        /** Crossed lines (mostly) and line length in the gap above row r. */
        function gapCost(r) {
            if (r < 1 || r >= rows.length) return 0;
            var edges = [], total = 0;
            rows[r].forEach(function (u) {
                u.ids.forEach(function (id) {
                    (parents.get(id) || []).forEach(function (p) { edges.push([at.get(p), at.get(id)]); });
                });
            });
            for (var i = 0; i < edges.length; i++) {
                total += Math.abs(edges[i][0] - edges[i][1]);
                for (var j = i + 1; j < edges.length; j++) {
                    if ((edges[i][0] - edges[j][0]) * (edges[i][1] - edges[j][1]) < 0) total += 1000;
                }
            }
            return total;
        }
        function cost() {
            var total = 0;
            for (var r = 1; r < rows.length; r++) total += gapCost(r);
            return total;
        }
        /** Swap neighbouring units, or flip a couple, wherever that helps. */
        function transpose() {
            rows.forEach(function (row, r) {
                function around() { return gapCost(r) + gapCost(r + 1); }
                function attempt(change, undo) {
                    var before = around();
                    change(); index();
                    if (around() >= before) { undo(); index(); }
                }
                row.forEach(function (u, i) {
                    function swap() { var t = row[i]; row[i] = row[i + 1]; row[i + 1] = t; }
                    if (i + 1 < row.length) attempt(swap, swap);
                    var now = row[i];
                    if (now.ids.length === 2) {
                        var flip = function () { now.ids.reverse(); };
                        attempt(flip, flip);
                    }
                });
            });
        }
        /** Put each partner on the side their own relatives are. */
        function face(u, towards) {
            if (u.ids.length !== 2) return;
            var keys = u.ids.map(function (id) {
                var kin = towards.get(id);
                return kin ? mean(kin.map(function (k) { return at.get(k); })) : null;
            });
            if (keys[0] === null && keys[1] === null) return;
            var here = (at.get(u.ids[0]) + at.get(u.ids[1])) / 2;
            if ((keys[0] === null ? here : keys[0]) > (keys[1] === null ? here : keys[1])) u.ids.reverse();
        }
        function sweep(row, towards) {
            var keyed = row.map(function (u, i) {
                var keys = [];
                u.ids.forEach(function (id) {
                    (towards.get(id) || []).forEach(function (k) { keys.push(at.get(k)); });
                });
                return { u: u, i: i, key: keys.length ? mean(keys) : at.get(u.ids[0]) };
            });
            keyed.sort(function (a, b) { return a.key - b.key || a.i - b.i; });
            keyed.forEach(function (k, i) { row[i] = k.u; });
            index();
            row.forEach(function (u) { face(u, towards); });
            index();
        }
        function snapshot() {
            return rows.map(function (row) { return row.map(function (u) { return { u: u, ids: u.ids.slice() }; }); });
        }
        index();
        var best = snapshot(), lowest = cost();
        for (var i = 0; i < 12; i++) {
            if (i % 2) for (var r = rows.length - 2; r >= 0; r--) sweep(rows[r], children);
            else for (var s = 1; s < rows.length; s++) sweep(rows[s], parents);
            transpose();
            var now = cost();
            if (now < lowest) { lowest = now; best = snapshot(); }
        }
        best.forEach(function (row, r) {
            row.forEach(function (entry, i) { entry.u.ids = entry.ids; rows[r][i] = entry.u; });
        });
    }

    /** Give units their wished-for spot without overlapping or reordering. */
    function _spread(row, wants, x) {
        var stack = [];
        var offset = 0;
        row.forEach(function (u, i) {
            var block = { units: [u], sum: wants[i] - offset, n: 1 };
            offset += u.ids.length - 1 + UNIT_GAP;
            // In offset space, keeping order just means non-decreasing starts.
            while (stack.length && stack[stack.length - 1].sum / stack[stack.length - 1].n >= block.sum / block.n) {
                var prev = stack.pop();
                block = { units: prev.units.concat(block.units), sum: prev.sum + block.sum, n: prev.n + block.n };
            }
            stack.push(block);
        });
        var shift = 0, k = 0;
        stack.forEach(function (block) {
            var start = block.sum / block.n;
            block.units.forEach(function (u) {
                u.ids.forEach(function (id, j) { x.set(id, start + shift + j); });
                shift += u.ids.length - 1 + UNIT_GAP;
                k++;
            });
        });
    }

    /** Row heights and the orthogonal lines. */
    function _route(links, families, rows, level, px, width) {
        var order = new Map();
        rows.forEach(function (row) {
            var n = 0;
            row.forEach(function (u) { u.ids.forEach(function (id) { order.set(id, n++); }); });
        });
        function adjacent(a, b) {
            return level.get(a) === level.get(b) && Math.abs(order.get(a) - order.get(b)) === 1
                && Math.abs(px.get(a) - px.get(b)) <= SLOT + 1;
        }

        // One horizontal bus per family per child row; lanes where they overlap.
        var buses = [];
        families.forEach(function (f) {
            var rowsUsed = new Map();
            f.children.forEach(function (c) { push(rowsUsed, level.get(c.id), c); });
            rowsUsed.forEach(function (kids, row) {
                var couple = f.parents.length === 2 && adjacent(f.parents[0], f.parents[1]);
                var origin = mean(f.parents.map(function (p) { return px.get(p); }));
                var xs = kids.map(function (c) { return px.get(c.id); }).concat(origin);
                if (!couple) f.parents.forEach(function (p) { xs.push(px.get(p)); });
                buses.push({
                    family: f, kids: kids, row: row, couple: couple, origin: origin,
                    from: Math.min.apply(null, xs), to: Math.max.apply(null, xs)
                });
            });
        });
        var lanes = [];
        buses.sort(function (a, b) { return a.row - b.row || a.from - b.from; }).forEach(function (bus) {
            var ends = lanes[bus.row] = lanes[bus.row] || [];
            var n = 0;
            while (n < ends.length && ends[n] > bus.from - 24) n++;
            ends[n] = bus.to;
            bus.lane = n;
        });

        var rowY = [], y = NODE_H / 2;
        rows.forEach(function (row, r) {
            if (r) y += NODE_H + Math.max(MIN_GAP, 40 + (lanes[r] ? lanes[r].length : 0) * LANE);
            rowY[r] = y;
        });
        var pos = new Map();
        px.forEach(function (x, id) { pos.set(id, { x: x, y: rowY[level.get(id)] }); });

        var lines = [];
        links.forEach(function (l) {
            if (l.kind === 'parent') return;
            var a = pos.get(l.a), b = pos.get(l.b);
            var points;
            if (adjacent(l.a, l.b)) {
                var dir = a.x < b.x ? 1 : -1;
                points = [[a.x + dir * NODE_W / 2, a.y], [b.x - dir * NODE_W / 2, b.y]];
            } else {
                var above = Math.min(a.y, b.y) - NODE_H / 2 - 12;
                points = [[a.x, a.y - NODE_H / 2], [a.x, above], [b.x, above], [b.x, b.y - NODE_H / 2]];
            }
            lines.push({ type: 'couple', link: l, links: [l], points: points });
        });

        var bars = new Set();
        buses.forEach(function (bus) {
            var f = bus.family;
            var tone = families.indexOf(f) % TONES;
            var busY = rowY[bus.row] - NODE_H / 2 - 20 - bus.lane * LANE;
            var parentY = pos.get(f.parents[0]).y;
            bus.kids.forEach(function (c) {
                var child = pos.get(c.id);
                var down = [[bus.origin, busY], [child.x, busY], [child.x, child.y - NODE_H / 2]];
                if (bus.couple) {
                    lines.push({ type: 'child', tone: tone, child: c.id, links: c.links,
                        points: [[bus.origin, parentY]].concat(down) });
                } else {
                    f.parents.forEach(function (p) {
                        var parent = pos.get(p);
                        lines.push({ type: 'child', tone: tone, child: c.id,
                            links: c.links.filter(function (l) { return l.a === p; }),
                            points: [[parent.x, parent.y + NODE_H / 2], [parent.x, busY]].concat(down) });
                    });
                }
            });
            // Co-parents with no recorded romance still get a joining bar.
            var key = f.parents.join('|');
            var joined = links.some(function (l) {
                return l.kind !== 'parent' && [l.a, l.b].sort().join('|') === key;
            });
            if (bus.couple && !joined && !bars.has(key)) {
                bars.add(key);
                var pair = f.parents.map(function (p) { return pos.get(p); })
                    .sort(function (a, b) { return a.x - b.x; });
                lines.push({ type: 'bar', links: [],
                    points: [[pair[0].x + NODE_W / 2, pair[0].y], [pair[1].x - NODE_W / 2, pair[1].y]] });
            }
        });

        var height = y + NODE_H / 2;
        return { pos: pos, lines: lines, width: width, height: height };
    }

    var api = { layout: layout, NODE_W: NODE_W, NODE_H: NODE_H };
    root.FamilyLayout = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
