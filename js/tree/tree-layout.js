/**
 * tree-layout.js — where each person goes on the family tree.
 *
 * LOCATION: js/tree/tree-layout.js
 *
 * Generations run top to bottom: parents above children, couples side by
 * side. Social links only pull people near each other; they never change
 * a family generation. Pure: no DOM.
 */
(function (root) {
    'use strict';

    var COL = 170, ROW = 130, GAP = 1;

    function _other(link, id) { return link.a === id ? link.b : link.a; }

    /**
     * @param g      KinGraph.build() result
     * @param ids    characters to place
     * @param links  links to draw (both ends in ids)
     * @returns {{pos: Map<string,{x,y}>, width: number, height: number}}
     */
    function layout(g, ids, links) {
        var wanted = new Set(ids);
        var adj = new Map(ids.map(function (id) { return [id, []]; }));
        links.forEach(function (l) {
            if (wanted.has(l.a) && wanted.has(l.b)) { adj.get(l.a).push(l); adj.get(l.b).push(l); }
        });

        var seen = new Set(), components = [];
        ids.forEach(function (start) {
            if (seen.has(start)) return;
            var members = [start];
            seen.add(start);
            for (var i = 0; i < members.length; i++) {
                adj.get(members[i]).forEach(function (l) {
                    var next = _other(l, members[i]);
                    if (!seen.has(next)) { seen.add(next); members.push(next); }
                });
            }
            components.push(members);
        });
        components.sort(function (a, b) { return b.length - a.length; });

        var pos = new Map(), left = 0, top = 0, rowHeight = 0, width = 0;
        var maxWidth = Math.max(8, Math.ceil(Math.sqrt(ids.length) * 3)) * COL;
        components.forEach(function (members) {
            var box = _placeComponent(members, adj);
            if (left > 0 && left + box.width > maxWidth) { left = 0; top += rowHeight + ROW; rowHeight = 0; }
            box.pos.forEach(function (p, id) { pos.set(id, { x: left + p.x, y: top + p.y }); });
            left += box.width + COL * 0.5;
            width = Math.max(width, left);
            rowHeight = Math.max(rowHeight, box.height);
        });
        return { pos: pos, width: width, height: top + rowHeight };
    }

    function _placeComponent(members, adj) {
        var level = _levels(members, adj);
        var rows = [];
        members.forEach(function (id) {
            var n = level.get(id);
            (rows[n] = rows[n] || []).push(id);
        });
        rows = Array.from(rows, function (r) { return r || []; });

        var x = new Map();
        rows.forEach(function (row) { row.forEach(function (id, i) { x.set(id, i); }); });

        // Sweep up and down, moving people toward the ones they link to.
        for (var pass = 0; pass < 8; pass++) {
            var order = pass % 2 ? rows.slice().reverse() : rows;
            order.forEach(function (row) { _arrangeRow(row, adj, x, level); });
        }

        var min = Infinity, max = -Infinity;
        x.forEach(function (v) { min = Math.min(min, v); max = Math.max(max, v); });
        var pos = new Map();
        members.forEach(function (id) {
            pos.set(id, { x: (x.get(id) - min) * COL, y: level.get(id) * ROW });
        });
        return { pos: pos, width: (max - min + 1) * COL, height: rows.length * ROW };
    }

    function _levels(members, adj) {
        // Couples share a generation.
        var head = new Map(members.map(function (id) { return [id, id]; }));
        function find(id) {
            while (head.get(id) !== id) id = head.get(id);
            return id;
        }
        var parentLinks = [];
        members.forEach(function (id) {
            adj.get(id).forEach(function (l) {
                if (l.a !== id) return;
                if (l.kind === 'parent') parentLinks.push(l);
                else if (l.kind === 'committed') head.set(find(l.a), find(l.b));
            });
        });

        // Children sit below parents. The pass limit stops odd data (someone
        // married to their own ancestor) from looping for ever.
        var level = new Map(members.map(function (id) { return [find(id), 0]; }));
        for (var i = 0; i < level.size; i++) {
            var moved = false;
            parentLinks.forEach(function (l) {
                var p = find(l.a), c = find(l.b);
                if (p !== c && level.get(c) < level.get(p) + 1) { level.set(c, level.get(p) + 1); moved = true; }
            });
            if (!moved) break;
        }
        // Parents who married in sit just above their children, not at the top.
        for (var j = 0; j < level.size; j++) {
            var pulled = false;
            var lowest = new Map(), hasParent = new Set();
            parentLinks.forEach(function (l) {
                var p = find(l.a), c = find(l.b);
                if (p === c) return;
                hasParent.add(c);
                lowest.set(p, Math.min(lowest.has(p) ? lowest.get(p) : Infinity, level.get(c) - 1));
            });
            lowest.forEach(function (n, p) {
                if (!hasParent.has(p) && n > level.get(p)) { level.set(p, n); pulled = true; }
            });
            if (!pulled) break;
        }

        // People with no family sit level with whoever they are linked to.
        var inFamily = new Set();
        parentLinks.forEach(function (l) { inFamily.add(find(l.a)); inFamily.add(find(l.b)); });
        var fixed = new Set(inFamily);
        if (!fixed.size && members.length) fixed.add(find(members[0]));
        var queue = members.filter(function (id) { return fixed.has(find(id)); });
        for (var k = 0; k < queue.length; k++) {
            adj.get(queue[k]).forEach(function (l) {
                var next = _other(l, queue[k]);
                if (fixed.has(find(next))) return;
                fixed.add(find(next));
                level.set(find(next), level.get(find(queue[k])));
                members.forEach(function (m) { if (find(m) === find(next)) queue.push(m); });
            });
        }

        return new Map(members.map(function (id) { return [id, level.get(find(id))]; }));
    }

    function _arrangeRow(row, adj, x, level) {
        // Couples in the same row move as one block.
        var inRow = new Set(row), done = new Set(), blocks = [];
        row.slice().sort(function (a, b) { return x.get(a) - x.get(b); }).forEach(function (start) {
            if (done.has(start)) return;
            var block = [start];
            done.add(start);
            for (var i = 0; i < block.length; i++) {
                adj.get(block[i]).forEach(function (l) {
                    var next = _other(l, block[i]);
                    if (l.kind === 'committed' && inRow.has(next) && !done.has(next)) { done.add(next); block.push(next); }
                });
            }
            var mine = block.reduce(function (t, id) { return t + x.get(id); }, 0) / block.length;
            // Family in other generations decides the spot; failing that,
            // stay next to friends in the same one.
            var sum = 0, count = 0, near = 0, nearCount = 0;
            block.forEach(function (id) {
                adj.get(id).forEach(function (l) {
                    var next = _other(l, id);
                    if (level.get(next) === level.get(id)) {
                        if (block.indexOf(next) === -1) { near += x.get(next) + (mine < x.get(next) ? -1 : 1); nearCount++; }
                        return;
                    }
                    var w = l.kind === 'parent' ? 3 : 1;
                    sum += x.get(next) * w;
                    count += w;
                });
            });
            blocks.push({ ids: block, want: count ? sum / count : nearCount ? near / nearCount : mine });
        });
        blocks.sort(function (a, b) { return a.want - b.want; });

        // Give each block its wished-for centre, then merge any that overlap.
        var placed = [];
        blocks.forEach(function (b) {
            var item = { ids: b.ids, total: b.want - (b.ids.length - 1) / 2, n: 1, size: b.ids.length };
            item.start = item.total;
            while (placed.length && placed[placed.length - 1].start + placed[placed.length - 1].size - 1 + GAP > item.start) {
                var prev = placed.pop();
                prev.total += (item.total - prev.size * item.n);
                prev.n += item.n;
                prev.ids = prev.ids.concat(item.ids);
                prev.size += item.size;
                prev.start = prev.total / prev.n;
                item = prev;
            }
            placed.push(item);
        });
        placed.forEach(function (item) {
            item.ids.forEach(function (id, i) { x.set(id, item.start + i); });
        });
    }

    var api = { layout: layout, COL: COL, ROW: ROW };
    root.TreeLayout = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
