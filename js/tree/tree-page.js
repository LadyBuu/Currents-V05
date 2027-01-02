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
        focusCharacter: null,
        activeTab: 'family',
        selected: [],          // character ids, in the order picked
        shown: { family: true, romance: true, friend: true, rival: true, work: true },
        ended: true,
        branchMode: 'connected',
        branchDirection: 'both',
        branchDepth: 3,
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
            var group = l.kind === 'committed' ? 'romance'
                : (l.kind === 'parent' && l.type === 'social' ? 'friend' : l.group);
            var fosterOrSocialParent = l.kind === 'parent' && l.type === 'social';
            var inView = state.activeTab === 'family'
                ? ((group === 'family' && !fosterOrSocialParent) || group === 'romance')
                : (fosterOrSocialParent || (group !== 'family' && group !== 'romance'));
            return inView && state.shown[group] && (state.ended || !l.ended);
        });
    }

    function visibleIds(links) {
        var keep = new Set();
        if (state.focusCharacter && state.graph.people.has(state.focusCharacter)) {
            keep.add(state.focusCharacter);
            if (state.branchMode === 'branch') {
                // Expand only biological/adoptive parent-child edges. Partners and
                // social links remain visible when both people are in the branch,
                // but cannot pull unrelated family networks into the focused view.
                var queue = [{ id: state.focusCharacter, depth: 0 }];
                while (queue.length) {
                    var item = queue.shift();
                    if (item.depth >= state.branchDepth) continue;
                    state.graph.links.forEach(function (link) {
                        if (link.kind !== 'parent' || link.type === 'social') return;
                        var next = null;
                        if ((state.branchDirection === 'both' || state.branchDirection === 'descendants')
                            && link.a === item.id) next = link.b;
                        if ((state.branchDirection === 'both' || state.branchDirection === 'ancestors')
                            && link.b === item.id) next = link.a;
                        if (next && !keep.has(next)) {
                            keep.add(next);
                            queue.push({ id: next, depth: item.depth + 1 });
                        }
                    });
                }
            } else {
                var connected = [state.focusCharacter];
                while (connected.length) {
                    var current = connected.shift();
                    links.forEach(function (link) {
                        var next = link.a === current ? link.b : (link.b === current ? link.a : null);
                        if (next && !keep.has(next)) { keep.add(next); connected.push(next); }
                    });
                }
            }
        }
        state.selected.forEach(function (id) { keep.add(id); });
        return Array.from(keep);
    }

    // ---------------------------------------------------------------- drawing

    /** The family tab's right-angled lines, worked out by FamilyLayout. */
    function drawFamilyLines(layer, lines, pathLinks) {
        var rank = function (line) {
            if (line.links.some(function (l) { return pathLinks.has(l); })) return 3;
            if (line.type === 'couple') return 2;
            return line.links.some(function (l) { return l.type === 'legal'; }) ? 0 : 1;
        };
        lines.slice().sort(function (a, b) { return rank(a) - rank(b); }).forEach(function (line) {
            var d = line.points.map(function (p, i) { return (i ? 'L' : 'M') + p[0] + ' ' + p[1]; }).join(' ');
            var cls = 'link ';
            if (line.type === 'couple') {
                cls += line.link.kind === 'committed' ? 'link-couple' : 'link-couple link-fling';
                if (line.link.ended) cls += ' is-ended';
            } else {
                cls += 'link-family tone-' + line.tone;
                if (line.links.length && line.links.every(function (l) { return l.type === 'legal'; })) cls += ' is-adopted';
            }
            if (rank(line) === 3) cls += ' on-path';
            var path = el('path', { d: d, 'class': cls });
            var words = line.links.map(function (l) {
                return state.graph.people.get(l.a).name + ' is ' + state.graph.people.get(l.b).name
                    + "'s " + KinGraph.linkTerm(state.graph, l.a, l);
            }).join('; ');
            if (words) path.appendChild(el('title', {}, words));
            layer.appendChild(path);
        });
    }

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
        var group = link.kind === 'committed' ? 'marriage'
            : (link.kind === 'parent' && link.type === 'social' ? 'friend' : link.group);
        var path = el('path', {
            d: d,
            'class': 'link link-' + group + (link.ended ? ' is-ended' : '')
                + (link.kind === 'parent' && link.type === 'legal' ? ' is-adopted' : '')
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

    var READABLE = 0.6;

    function fit(everything) {
        var box = $('treeSvg').getBoundingClientRect();
        var xs = [], ys = [];
        state.positions.forEach(function (p) { xs.push(p.x); ys.push(p.y); });
        if (!xs.length) return;
        var minX = Math.min.apply(null, xs) - NODE_W, maxX = Math.max.apply(null, xs) + NODE_W;
        var minY = Math.min.apply(null, ys) - NODE_H * 2, maxY = Math.max.apply(null, ys) + NODE_H * 2;
        var k = Math.min(1.2, box.width / (maxX - minX), box.height / (maxY - minY));
        var focus = state.positions.get(state.focusCharacter);
        if (everything !== true && k < READABLE && focus && !state.selected.length) {
            // Too big to read whole: open on the chosen person instead.
            // Keep the top of the tree near the top of the screen when
            // the chosen person is up there.
            var top = Math.min.apply(null, ys) - NODE_H / 2;
            state.view = { k: READABLE, x: box.width / 2 - focus.x * READABLE,
                y: Math.min(box.height / 2 - focus.y * READABLE, 32 - top * READABLE) };
        } else {
            state.view = { k: k, x: (box.width - (minX + maxX) * k) / 2, y: (box.height - (minY + maxY) * k) / 2 };
        }
        applyView();
    }

    function render(refit) {
        var links = visibleLinks();
        var ids = visibleIds(links);
        var inView = new Set(ids);
        links = links.filter(function (l) { return inView.has(l.a) && inView.has(l.b); });
        var family = state.activeTab === 'family';
        var plan = (family ? FamilyLayout : TreeLayout).layout(state.graph, ids, links);
        state.positions = plan.pos;

        var path = new Set();
        state.results.forEach(function (r) { r.links.forEach(function (l) { path.add(l); }); });

        var world = $('treeWorld');
        world.textContent = '';
        var lines = el('g', {}), nodes = el('g', {});
        if (family) {
            drawFamilyLines(lines, plan.lines, path);
        } else {
            // Highlighted links are drawn last so they sit on top.
            links.slice().sort(function (a, b) { return (path.has(a) ? 1 : 0) - (path.has(b) ? 1 : 0); })
                .forEach(function (l) { drawLink(lines, l, state.positions, path.has(l)); });
        }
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

    var people = null;

    function renderCharacterList() {
        if (people) people.refresh(state.focusCharacter);
    }

    function selectCharacter(id) {
        if (!state.graph.people.has(id)) return;
        state.focusCharacter = id;
        state.selected = [];
        state.results = [];
        renderCharacterList();
        renderPeople();
        renderResults();
        render(true);
        closeCharacterSidebar();
    }

    function closeCharacterSidebar() {
        var sidebar = $('characterSidebar');
        var overlay = $('sidebarOverlay');
        var toggle = $('menuToggle');
        if (sidebar) {
            sidebar.classList.remove('visible');
            sidebar.setAttribute('aria-hidden', window.innerWidth <= 768 ? 'true' : 'false');
        }
        if (overlay) { overlay.classList.remove('active'); overlay.setAttribute('aria-hidden', 'true'); }
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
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
                state.shown[l.kind === 'committed' ? 'romance'
                    : (l.kind === 'parent' && l.type === 'social' ? 'friend' : l.group)] = true;
                if (l.ended) state.ended = true;
            });
        });
        syncFilters();
        renderPeople();
        renderResults();
        render(true);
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
        $('zoomFit').addEventListener('click', function () { fit(true); });
    }

    function wireSidebar() {
        $('peopleSearch').addEventListener('input', renderPeople);
        people = PeopleSidebar.mount($('peopleSidebar'), { onSelect: selectCharacter });
        $('familyTab').addEventListener('click', function () { setActiveTab('family'); });
        $('socialTab').addEventListener('click', function () { setActiveTab('social'); });
        GROUPS.forEach(function (g) {
            $('show-' + g).addEventListener('change', function (e) { state.shown[g] = e.target.checked; render(true); });
        });
        $('show-ended').addEventListener('change', function (e) { state.ended = e.target.checked; render(true); });
        $('branchScope').addEventListener('change', function (event) {
            state.branchMode = event.target.value === 'branch' ? 'branch' : 'connected';
            render(true);
        });
        $('branchDirection').addEventListener('change', function (event) {
            state.branchDirection = ['both', 'ancestors', 'descendants'].indexOf(event.target.value) !== -1
                ? event.target.value : 'both';
            render(true);
        });
        $('branchDepth').addEventListener('change', function (event) {
            var depth = Number(event.target.value);
            if (!Number.isInteger(depth) || depth < 1 || depth > 50) {
                event.target.value = String(state.branchDepth);
                return;
            }
            state.branchDepth = depth;
            render(true);
        });
        $('filterReset').addEventListener('click', function () {
            GROUPS.forEach(function (g) { state.shown[g] = true; });
            state.ended = true;
            state.branchMode = 'connected';
            state.branchDirection = 'both';
            state.branchDepth = 3;
            $('branchScope').value = state.branchMode;
            $('branchDirection').value = state.branchDirection;
            $('branchDepth').value = String(state.branchDepth);
            syncFilters();
            render(true);
        });
        $('clearBtn').addEventListener('click', function () {
            state.selected = [];
            state.results = [];
            renderPeople();
            renderResults();
            render(true);
        });
        $('menuToggle').addEventListener('click', function () {
            var sidebar = $('characterSidebar');
            var open = sidebar.classList.toggle('visible');
            sidebar.setAttribute('aria-hidden', open ? 'false' : 'true');
            $('sidebarOverlay').classList.toggle('active', open);
            $('sidebarOverlay').setAttribute('aria-hidden', open ? 'false' : 'true');
            $('menuToggle').setAttribute('aria-expanded', open ? 'true' : 'false');
        });
        $('sidebarOverlay').addEventListener('click', closeCharacterSidebar);
        $('peopleFinderBtn').addEventListener('click', openFinder);
        $('closeFinderBtn').addEventListener('click', closeFinder);
        $('peopleFinderModal').addEventListener('click', function (event) {
            if (event.target === $('peopleFinderModal')) closeFinder();
        });
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') { closeFinder(); closeCharacterSidebar(); }
        });
        wireTopbar();
        closeCharacterSidebar();
    }

    function setActiveTab(tab) {
        state.activeTab = tab === 'social' ? 'social' : 'family';
        $('familyTab').classList.toggle('active', state.activeTab === 'family');
        $('socialTab').classList.toggle('active', state.activeTab === 'social');
        $('familyTab').setAttribute('aria-selected', state.activeTab === 'family' ? 'true' : 'false');
        $('socialTab').setAttribute('aria-selected', state.activeTab === 'social' ? 'true' : 'false');
        render(true);
    }

    function openFinder() {
        $('peopleFinderModal').hidden = false;
        $('peopleSearch').focus();
    }

    function closeFinder() {
        $('peopleFinderModal').hidden = true;
    }

    function wireTopbar() {
        var yearInput = $('yearInput');
        var setYearBtn = $('setYearBtn');
        function syncYearInput() {
            var year = typeof window.getCurrentYear === 'function'
                ? window.getCurrentYear()
                : (window.masterData && window.masterData.data ? window.masterData.data.currentYear : null);
            if (yearInput && typeof year === 'number' && Number.isFinite(year)) {
                yearInput.value = String(year);
            }
        }
        function applyYear() {
            var year = parseInt(yearInput && yearInput.value, 10);
            if (!Number.isFinite(year)) { window.alert('Enter a valid year.'); return; }
            try {
                if (typeof window.setCurrentYear === 'function') {
                    var result = window.setCurrentYear(year);
                    if (result === false) throw new Error('The year could not be changed.');
                } else {
                    if (!window.masterData || !window.masterData.data) throw new Error('World data is unavailable.');
                    window.masterData.data.currentYear = year;
                    if (typeof window.markDataDirty === 'function') window.markDataDirty();
                    if (typeof window.saveMasterData === 'function') window.saveMasterData();
                }
                syncYearInput();
                renderCharacterList();
                renderPeople();
                renderResults();
                render(true);
            } catch (error) { window.alert(error.message || 'Could not change the year.'); }
        }
        if (setYearBtn) setYearBtn.addEventListener('click', applyYear);
        if (yearInput) yearInput.addEventListener('keydown', function (event) {
            if (event.key === 'Enter') { event.preventDefault(); applyYear(); }
        });
        syncYearInput();
        $('exportBtn').addEventListener('click', function () {
            try {
                if (typeof window.exportData !== 'function') throw new Error('Export is unavailable.');
                window.exportData();
            } catch (error) { window.alert(error.message || 'Export failed.'); }
        });
        $('importBtn').addEventListener('click', function () {
            if (typeof window.importData !== 'function') { window.alert('Import is unavailable.'); return; }
            window.importData().then(function () {
                load();
                renderCharacterList();
                renderPeople();
                renderResults();
                render(true);
            }).catch(function (error) {
                if (error && error.message !== 'No file selected') window.alert(error.message || 'Import failed.');
            });
        });
        var themeBtn = $('themeBtn');
        var themeMenu = $('themeMenu');
        var switcher = window.ThemeSwitcher;
        if (switcher) {
            switcher.themes.forEach(function (id) {
                var item = document.createElement('li');
                var button = document.createElement('button');
                button.type = 'button';
                button.setAttribute('role', 'menuitem');
                button.setAttribute('data-theme-id', id);
                button.textContent = id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ');
                item.appendChild(button);
                themeMenu.appendChild(item);
            });
            themeBtn.addEventListener('click', function (event) {
                event.stopPropagation();
                themeMenu.hidden = !themeMenu.hidden;
                themeBtn.setAttribute('aria-expanded', themeMenu.hidden ? 'false' : 'true');
            });
            themeMenu.addEventListener('click', function (event) {
                var button = event.target.closest('[data-theme-id]');
                if (!button) return;
                switcher.apply(button.getAttribute('data-theme-id'));
                themeMenu.hidden = true;
                themeBtn.setAttribute('aria-expanded', 'false');
            });
            document.addEventListener('click', function (event) {
                if (!themeMenu.hidden && !themeMenu.contains(event.target) && event.target !== themeBtn) {
                    themeMenu.hidden = true;
                    themeBtn.setAttribute('aria-expanded', 'false');
                }
            });
        }
    }

    function load() {
        state.graph = KinGraph.build(window.masterData && window.masterData.data);
        state.selected = state.selected.filter(function (id) { return state.graph.people.has(id); });
        if (!state.graph.people.has(state.focusCharacter)) {
            var first = Array.from(state.graph.people.values()).sort(function (a, b) { return a.name.localeCompare(b.name); })[0];
            state.focusCharacter = first ? first.id : null;
        }
        $('treeEmpty').textContent = state.graph.people.size
            ? 'No connected relationships of this type for the selected character.'
            : 'No characters yet. Create some in the Character Manager.';
    }

    function init() {
        var icons = window.Icons || {};
        var iconSlots = document.querySelectorAll('[data-icon]');
        for (var iconIndex = 0; iconIndex < iconSlots.length; iconIndex++) {
            var iconName = iconSlots[iconIndex].getAttribute('data-icon');
            if (iconName && icons[iconName]) iconSlots[iconIndex].innerHTML = icons[iconName];
        }
        load();
        wireCanvas();
        wireSidebar();
        renderCharacterList();
        renderPeople();
        renderResults();
        render(true);
        window.addEventListener('masterDataUpdated', function () {
            load();
            renderCharacterList();
            var picked = state.selected.slice();
            state.selected = [];
            state.results = [];
            picked.forEach(toggle);
            if (!picked.length) { renderPeople(); renderResults(); render(true); }
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
