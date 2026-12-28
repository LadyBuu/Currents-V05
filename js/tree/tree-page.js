/**
 * tree-page.js — the Family & Social Circles page. Read-only.
 *
 * LOCATION: js/tree/tree-page.js
 */
(function () {
    'use strict';

    var SVG = 'http://www.w3.org/2000/svg';
    var NODE_W = 140, NODE_H = 48;
    var GROUPS = ['family', 'romance', 'friend', 'rival', 'work'];

    var state = {
        graph: null,
        selected: [],          // character ids, in the order picked
        shown: { family: true, romance: true, friend: true, rival: true, work: true },
        ended: true,
        unlinked: false,
        focus: false,
        view: { x: 0, y: 0, k: 1 },
        results: [],
        positions: new Map()
    };

    function $(id) { return document.getElementById(id); }

    function el(tag, attrs, text) {
        var node = document.createElementNS(tag === 'div' || tag === 'label' || tag === 'input'
            || tag === 'span' || tag === 'li' || tag === 'p' || tag === 'h3' || tag === 'ul'
            ? 'http://www.w3.org/1999/xhtml' : SVG, tag);
        Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function visibleLinks() {
        return state.graph.links.filter(function (l) {
            var group = l.kind === 'committed' ? 'romance' : l.group;
            return state.shown[group] && (state.ended || !l.ended);
        });
    }

    function visibleIds(links) {
        var keep = new Set();
        links.forEach(function (l) { keep.add(l.a); keep.add(l.b); });
        if (state.focus && state.selected.length) {
            keep = new Set(state.selected);
            state.results.forEach(function (r) { r.ids.forEach(function (id) { keep.add(id); }); });
            var near = Array.from(keep);
            links.forEach(function (l) {
                if (near.indexOf(l.a) !== -1) keep.add(l.b);
                if (near.indexOf(l.b) !== -1) keep.add(l.a);
            });
        } else if (state.unlinked) {
            state.graph.people.forEach(function (p) { keep.add(p.id); });
        }
        state.selected.forEach(function (id) { keep.add(id); });
        return Array.from(keep);
    }

    // ---------------------------------------------------------------- drawing

    function drawLink(layer, link, pos, onPath) {
        var a = pos.get(link.a), b = pos.get(link.b);
        var d;
        if (link.kind === 'parent') {
            var mid = (a.y + b.y) / 2;
            d = 'M' + a.x + ' ' + (a.y + NODE_H / 2) + ' C' + a.x + ' ' + mid + ' ' + b.x + ' ' + mid
                + ' ' + b.x + ' ' + (b.y - NODE_H / 2);
        } else if (a.y === b.y && Math.abs(a.x - b.x) > TreeLayout.COL * 1.2) {
            var lift = NODE_H / 2 + 18 + Math.min(40, Math.abs(a.x - b.x) / 20);
            d = 'M' + a.x + ' ' + (a.y - NODE_H / 2) + ' Q' + (a.x + b.x) / 2 + ' ' + (a.y - lift - 20)
                + ' ' + b.x + ' ' + (b.y - NODE_H / 2);
        } else {
            d = 'M' + a.x + ' ' + a.y + ' L' + b.x + ' ' + b.y;
        }
        var group = link.kind === 'committed' ? 'marriage' : link.group;
        var path = el('path', {
            d: d,
            'class': 'link link-' + group + (link.ended ? ' is-ended' : '')
                + (link.kind === 'parent' && link.type !== 'biological' ? ' is-adopted' : '')
                + (onPath ? ' on-path' : '')
        });
        path.appendChild(el('title', {}, state.graph.people.get(link.a).name + ' is '
            + state.graph.people.get(link.b).name + "'s " + KinGraph.linkTerm(state.graph, link.a, link)));
        layer.appendChild(path);
    }

    function drawNode(layer, person, p) {
        var picked = state.selected.indexOf(person.id) !== -1;
        var onPath = state.results.some(function (r) { return r.ids.indexOf(person.id) !== -1; });
        var g = el('g', {
            'class': 'node gender-' + person.gender + (picked ? ' is-selected' : '')
                + (onPath ? ' on-path' : '') + (person.deceased ? ' is-deceased' : ''),
            transform: 'translate(' + (p.x - NODE_W / 2) + ' ' + (p.y - NODE_H / 2) + ')',
            'data-id': person.id, tabindex: '0', role: 'button',
            'aria-pressed': picked ? 'true' : 'false'
        });
        g.appendChild(el('rect', { width: NODE_W, height: NODE_H, rx: 8 }));
        var name = person.name.length > 20 ? person.name.slice(0, 19) + '…' : person.name;
        g.appendChild(el('text', { x: NODE_W / 2, y: 20, 'class': 'node-name' }, name));
        var bits = [person.gender === 'male' ? '♂' : person.gender === 'female' ? '♀' : '⚲'];
        if (person.birthYear !== null) bits.push('b. ' + person.birthYear);
        if (person.deceased) bits.push('†');
        g.appendChild(el('text', { x: NODE_W / 2, y: 37, 'class': 'node-meta' }, bits.join('  ')));
        g.appendChild(el('title', {}, person.name));
        layer.appendChild(g);
    }

    function applyView() {
        var v = state.view;
        $('treeWorld').setAttribute('transform', 'translate(' + v.x + ' ' + v.y + ') scale(' + v.k + ')');
    }

    function fit() {
        var box = $('treeSvg').getBoundingClientRect();
        var xs = [], ys = [];
        state.positions.forEach(function (p) { xs.push(p.x); ys.push(p.y); });
        if (!xs.length) return;
        var minX = Math.min.apply(null, xs) - NODE_W, maxX = Math.max.apply(null, xs) + NODE_W;
        var minY = Math.min.apply(null, ys) - NODE_H * 2, maxY = Math.max.apply(null, ys) + NODE_H * 2;
        var k = Math.min(1.2, box.width / (maxX - minX), box.height / (maxY - minY));
        state.view = { k: k, x: (box.width - (minX + maxX) * k) / 2, y: (box.height - (minY + maxY) * k) / 2 };
        applyView();
    }

    function render(refit) {
        var links = visibleLinks();
        var ids = visibleIds(links);
        var inView = new Set(ids);
        links = links.filter(function (l) { return inView.has(l.a) && inView.has(l.b); });
        state.positions = TreeLayout.layout(state.graph, ids, links).pos;

        var path = new Set();
        state.results.forEach(function (r) { r.links.forEach(function (l) { path.add(l); }); });

        var world = $('treeWorld');
        world.textContent = '';
        var lines = el('g', {}), nodes = el('g', {});
        // Highlighted links are drawn last so they sit on top.
        links.slice().sort(function (a, b) { return (path.has(a) ? 1 : 0) - (path.has(b) ? 1 : 0); })
            .forEach(function (l) { drawLink(lines, l, state.positions, path.has(l)); });
        ids.forEach(function (id) { drawNode(nodes, state.graph.people.get(id), state.positions.get(id)); });
        world.appendChild(lines);
        world.appendChild(nodes);
        $('treeSvg').classList.toggle('has-path', path.size > 0);
        $('treeEmpty').hidden = ids.length > 0;
        if (refit) fit(); else applyView();
    }

    // ---------------------------------------------------------------- sidebar

    function renderPeople() {
        var term = $('peopleSearch').value.trim().toLowerCase();
        var list = $('peopleList');
        list.textContent = '';
        Array.from(state.graph.people.values())
            .filter(function (p) { return !term || p.name.toLowerCase().indexOf(term) !== -1; })
            .sort(function (a, b) { return a.name.localeCompare(b.name); })
            .forEach(function (p) {
                var row = el('label', { 'class': 'person' });
                var box = el('input', { type: 'checkbox', value: p.id });
                box.checked = state.selected.indexOf(p.id) !== -1;
                box.addEventListener('change', function () { toggle(p.id); });
                row.appendChild(box);
                row.appendChild(el('span', {}, p.name + (p.deceased ? ' †' : '')));
                list.appendChild(row);
            });
    }

    function renderResults() {
        var out = $('results');
        out.textContent = '';
        $('clearBtn').hidden = !state.selected.length;
        if (state.selected.length < 2) {
            out.appendChild(el('p', { 'class': 'hint' }, state.selected.length
                ? 'Pick one more person to compare.'
                : 'Pick two or more people, here or on the tree, to see how they are related.'));
            return;
        }
        state.results.forEach(function (r) {
            var card = el('div', { 'class': 'result' });
            card.appendChild(el('h3', {}, state.graph.people.get(r.a).name + ' & ' + state.graph.people.get(r.b).name));
            r.facts.forEach(function (f) { card.appendChild(el('p', { 'class': 'fact' }, f + '.')); });
            if (r.chain.length) {
                card.appendChild(el('p', { 'class': 'hint' }, r.facts.length
                    ? 'No closer family tie. Connected through:' : 'No direct relationship. Connected through:'));
                var ul = el('ul', {});
                r.chain.forEach(function (step) { ul.appendChild(el('li', {}, step + '.')); });
                card.appendChild(ul);
            }
            if (!r.connected) card.appendChild(el('p', { 'class': 'fact' }, 'Not related or connected in any way.'));
            out.appendChild(card);
        });
    }

    function toggle(id) {
        var i = state.selected.indexOf(id);
        if (i === -1) state.selected.push(id); else state.selected.splice(i, 1);
        state.results = [];
        for (var a = 0; a < state.selected.length; a++) {
            for (var b = a + 1; b < state.selected.length; b++) {
                state.results.push(KinGraph.relate(state.graph, state.selected[a], state.selected[b]));
            }
        }
        // A link hidden by a filter would leave a hole in the highlighted route.
        state.results.forEach(function (r) {
            r.links.forEach(function (l) {
                state.shown[l.kind === 'committed' ? 'romance' : l.group] = true;
                if (l.ended) state.ended = true;
            });
        });
        syncFilters();
        renderPeople();
        renderResults();
        render(state.focus);
    }

    function syncFilters() {
        GROUPS.forEach(function (g) { $('show-' + g).checked = state.shown[g]; });
        $('show-ended').checked = state.ended;
    }

    // ---------------------------------------------------------------- input

    function zoom(factor, cx, cy) {
        var v = state.view;
        var k = Math.max(0.1, Math.min(3, v.k * factor));
        v.x = cx - (cx - v.x) * (k / v.k);
        v.y = cy - (cy - v.y) * (k / v.k);
        v.k = k;
        applyView();
    }

    function wireCanvas() {
        var svg = $('treeSvg');
        var pointers = new Map();
        var moved = 0, pressed = null;

        function local(e) {
            var box = svg.getBoundingClientRect();
            return { x: e.clientX - box.left, y: e.clientY - box.top };
        }
        svg.addEventListener('pointerdown', function (e) {
            if (!pointers.size) {
                moved = 0;
                var node = e.target.closest('.node');
                pressed = node ? node.getAttribute('data-id') : null;
            }
            pointers.set(e.pointerId, local(e));
            svg.setPointerCapture(e.pointerId);
        });
        svg.addEventListener('pointermove', function (e) {
            var last = pointers.get(e.pointerId);
            if (!last) return;
            var now = local(e);
            if (pointers.size === 2) {
                var other = Array.from(pointers.entries()).filter(function (p) { return p[0] !== e.pointerId; })[0][1];
                var before = Math.hypot(last.x - other.x, last.y - other.y);
                var after = Math.hypot(now.x - other.x, now.y - other.y);
                if (before > 0) zoom(after / before, (now.x + other.x) / 2, (now.y + other.y) / 2);
                moved += 10;
            } else {
                state.view.x += now.x - last.x;
                state.view.y += now.y - last.y;
                applyView();
                moved += Math.abs(now.x - last.x) + Math.abs(now.y - last.y);
            }
            pointers.set(e.pointerId, now);
        });
        function release(e) {
            if (!pointers.delete(e.pointerId) || pointers.size) return;
            if (e.type === 'pointerup' && pressed && moved < 6) toggle(pressed);
            pressed = null;
        }
        svg.addEventListener('pointerup', release);
        svg.addEventListener('pointercancel', release);
        svg.addEventListener('wheel', function (e) {
            e.preventDefault();
            var p = local(e);
            zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, p.x, p.y);
        }, { passive: false });
        svg.addEventListener('keydown', function (e) {
            var node = e.target.closest('.node');
            if (!node || (e.key !== 'Enter' && e.key !== ' ')) return;
            e.preventDefault();
            var id = node.getAttribute('data-id');
            toggle(id);
            var again = svg.querySelector('.node[data-id="' + CSS.escape(id) + '"]');
            if (again) again.focus();
        });

        function centreZoom(f) {
            var box = svg.getBoundingClientRect();
            zoom(f, box.width / 2, box.height / 2);
        }
        $('zoomIn').addEventListener('click', function () { centreZoom(1.25); });
        $('zoomOut').addEventListener('click', function () { centreZoom(0.8); });
        $('zoomFit').addEventListener('click', fit);
    }

    function wireSidebar() {
        $('peopleSearch').addEventListener('input', renderPeople);
        GROUPS.forEach(function (g) {
            $('show-' + g).addEventListener('change', function (e) { state.shown[g] = e.target.checked; render(true); });
        });
        $('show-ended').addEventListener('change', function (e) { state.ended = e.target.checked; render(true); });
        $('show-unlinked').addEventListener('change', function (e) { state.unlinked = e.target.checked; render(true); });
        $('focusSelected').addEventListener('change', function (e) { state.focus = e.target.checked; render(true); });
        $('clearBtn').addEventListener('click', function () {
            state.selected = [];
            state.results = [];
            renderPeople();
            renderResults();
            render(state.focus);
        });
    }

    function load() {
        state.graph = KinGraph.build(window.masterData && window.masterData.data);
        state.selected = state.selected.filter(function (id) { return state.graph.people.has(id); });
        $('treeEmpty').textContent = state.graph.people.size
            ? 'Nobody is linked yet. Add family or relationships in the Character Manager, or tick "Show unlinked people".'
            : 'No characters yet. Create some in the Character Manager.';
    }

    function init() {
        if (window.injectIcons) window.injectIcons(document);
        load();
        wireCanvas();
        wireSidebar();
        renderPeople();
        renderResults();
        render(true);
        // Edits made in another tab show up without a reload.
        window.addEventListener('masterDataUpdated', function () {
            load();
            var picked = state.selected.slice();
            state.selected = [];
            state.results = [];
            picked.forEach(toggle);
            if (!picked.length) { renderPeople(); renderResults(); render(false); }
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
