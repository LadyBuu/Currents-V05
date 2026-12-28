/**
 * kin-graph.js — read-only view of who is connected to whom.
 *
 * LOCATION: js/tree/kin-graph.js
 *
 * Takes plain saved data (characters, parentChildEdges, relationships)
 * and answers "how is A related to B?". No DOM, no writes, so it also
 * runs under Node for tests.
 *
 * Every sentence reads "A is B's <term>".
 */
(function (root) {
    'use strict';

    var LINK_GROUPS = {
        casual_dating: 'romance', one_night_stand: 'romance', committed: 'romance',
        friendship: 'friend',
        rivalry: 'rival', enmity: 'rival',
        apprenticeship: 'work', mastership: 'work', employment: 'work', guild_membership: 'work'
    };

    function _pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }

    function build(data) {
        data = data || {};
        var g = { people: new Map(), parents: new Map(), children: new Map(), links: [], adj: new Map() };

        (data.characters || []).forEach(function (c) {
            if (!c || !c.id) return;
            var name = [c.name, c.surname].filter(Boolean).join(' ') || 'Unnamed';
            g.people.set(c.id, {
                id: c.id, name: name,
                gender: c.gender === 'male' || c.gender === 'female' ? c.gender : 'unknown',
                birthYear: typeof c.birthYear === 'number' ? c.birthYear : null,
                deceased: c.isDeceased === true || typeof c.deathYear === 'number'
            });
            g.parents.set(c.id, []);
            g.children.set(c.id, []);
            g.adj.set(c.id, []);
        });

        function addLink(link) {
            g.links.push(link);
            g.adj.get(link.a).push(link);
            g.adj.get(link.b).push(link);
        }

        var seenParent = {};
        (data.parentChildEdges || []).forEach(function (e) {
            if (!e || e.status && e.status !== 'ongoing') return;
            if (e.parentId === e.childId || !g.people.has(e.parentId) || !g.people.has(e.childId)) return;
            var key = e.parentId + '>' + e.childId;
            var type = e.parentType || 'biological';
            if (seenParent[key]) {
                if (type === 'biological') seenParent[key].type = type;
                return;
            }
            var link = { group: 'family', kind: 'parent', a: e.parentId, b: e.childId, type: type, ended: false };
            seenParent[key] = link;
            g.parents.get(e.childId).push(link);
            g.children.get(e.parentId).push(link);
            addLink(link);
        });

        (data.relationships || []).forEach(function (r) {
            if (!r || !LINK_GROUPS[r.type]) return;
            var a = r.participantA, b = r.participantB;
            if (a === b || !g.people.has(a) || !g.people.has(b)) return;
            if (r.status === 'declined') return;
            var attrs = Array.isArray(r.attributes) ? r.attributes : [];
            addLink({
                group: LINK_GROUPS[r.type], kind: r.type, a: a, b: b,
                married: attrs.indexOf('married') !== -1,
                engaged: attrs.indexOf('engaged') !== -1,
                widowed: r.status === 'widowed',
                pending: r.status === 'proposed' || r.status === 'pending',
                ended: r.status === 'ended'
            });
        });

        return g;
    }

    // ---------------------------------------------------------------- words

    function _word(g, id, male, female, neutral) {
        var gender = g.people.get(id).gender;
        return gender === 'male' ? male : gender === 'female' ? female : neutral;
    }

    function _greats(n) { return new Array(Math.max(0, n) + 1).join('great-'); }

    function _ordinal(n) {
        return ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][n - 1] || n + 'th';
    }

    /** What `id` is to someone, given the link between them. */
    function linkTerm(g, id, link) {
        var isA = link.a === id;
        if (link.kind === 'parent') {
            var suffix = link.type === 'legal' ? ' (adoptive)' : link.type === 'social' ? ' (foster)' : '';
            return (isA ? _word(g, id, 'father', 'mother', 'parent')
                : _word(g, id, 'son', 'daughter', 'child')) + suffix;
        }
        var term;
        switch (link.kind) {
        case 'committed':
            if (link.married) term = _word(g, id, 'husband', 'wife', 'spouse');
            else if (link.engaged) term = _word(g, id, 'fiancé', 'fiancée', 'betrothed');
            else term = 'partner';
            if (link.widowed) term = 'late ' + term + ' or widow(er)';
            if (link.pending) term = 'intended (proposal pending)';
            break;
        case 'casual_dating': term = 'date'; break;
        case 'one_night_stand': term = 'one-night stand'; break;
        case 'friendship': term = 'friend'; break;
        case 'rivalry': term = 'rival'; break;
        case 'enmity': term = 'enemy'; break;
        case 'apprenticeship': term = isA ? 'master' : 'apprentice'; break;
        case 'mastership': term = isA ? 'mentor' : 'protégé'; break;
        case 'employment': term = 'work contact'; break;
        default: term = 'guild fellow';
        }
        return (link.ended ? 'former ' : '') + term;
    }

    // ---------------------------------------------------------------- blood

    function _ancestors(g, id) {
        var found = new Map([[id, { dist: 0, links: [], bio: true }]]);
        var queue = [id];
        for (var i = 0; i < queue.length; i++) {
            var here = found.get(queue[i]);
            g.parents.get(queue[i]).forEach(function (link) {
                if (found.has(link.a)) return;
                found.set(link.a, {
                    dist: here.dist + 1,
                    links: here.links.concat(link),
                    bio: here.bio && link.type === 'biological'
                });
                queue.push(link.a);
            });
        }
        return found;
    }

    function _isHalf(g, a, b) {
        function bio(id) {
            return g.parents.get(id).filter(function (l) { return l.type === 'biological'; })
                .map(function (l) { return l.a; });
        }
        var pa = bio(a), pb = bio(b);
        if (pa.length < 2 || pb.length < 2) return false;
        return pa.filter(function (p) { return pb.indexOf(p) !== -1; }).length === 1;
    }

    /** Relationship through parent links only, or null. */
    function kin(g, a, b) {
        if (a === b) return null;
        var up = _ancestors(g, a), down = _ancestors(g, b), best = null;
        up.forEach(function (x, id) {
            var y = down.get(id);
            if (!y) return;
            var total = x.dist + y.dist, bio = x.bio && y.bio;
            if (!best || total < best.total || total === best.total && bio && !best.bio) {
                best = { total: total, bio: bio, da: x.dist, db: y.dist, links: x.links.concat(y.links) };
            }
        });
        if (!best) return null;

        var da = best.da, db = best.db, term;
        if (da === 0) {
            term = db === 1 ? _word(g, a, 'father', 'mother', 'parent')
                : _greats(db - 2) + _word(g, a, 'grandfather', 'grandmother', 'grandparent');
        } else if (db === 0) {
            term = da === 1 ? _word(g, a, 'son', 'daughter', 'child')
                : _greats(da - 2) + _word(g, a, 'grandson', 'granddaughter', 'grandchild');
        } else if (da === 1 && db === 1) {
            term = (_isHalf(g, a, b) ? 'half-' : '') + _word(g, a, 'brother', 'sister', 'sibling');
        } else if (da === 1) {
            term = _greats(db - 2) + _word(g, a, 'uncle', 'aunt', "parent's sibling");
        } else if (db === 1) {
            term = _greats(da - 2) + _word(g, a, 'nephew', 'niece', "sibling's child");
        } else {
            var removed = Math.abs(da - db);
            term = _ordinal(Math.min(da, db) - 1) + ' cousin' + (removed === 0 ? ''
                : removed === 1 ? ' once removed' : removed === 2 ? ' twice removed'
                    : ' ' + removed + ' times removed');
        }
        if (!best.bio) {
            var foster = best.links.some(function (l) { return l.type === 'social'; });
            term = (foster ? 'foster ' : 'adoptive ') + term;
        }
        return { term: term, da: da, db: db, links: best.links };
    }

    // ------------------------------------------------- marriage-made family

    function _spouses(g, id) {
        return g.adj.get(id).filter(function (l) {
            return l.kind === 'committed' && !l.ended && !l.pending;
        }).map(function (l) { return { id: l.a === id ? l.b : l.a, link: l }; });
    }

    /** Step and in-law relationships: exactly one (or a step pair's) marriage hop. */
    function affinity(g, a, b) {
        var out = [];
        function add(term, links) {
            if (!out.some(function (o) { return o.term === term; })) out.push({ term: term, links: links });
        }

        // a married someone who is b's blood relative
        _spouses(g, a).forEach(function (s) {
            var k = s.id === b ? null : kin(g, s.id, b);
            if (!k) return;
            var links = k.links.concat(s.link);
            if (k.da === 0 && k.db === 1) add(_word(g, a, 'stepfather', 'stepmother', 'step-parent'), links);
            else if (k.da === 1 && k.db === 0) add(_word(g, a, 'son-in-law', 'daughter-in-law', 'child-in-law'), links);
            else if (k.da === 1 && k.db === 1) add(_word(g, a, 'brother-in-law', 'sister-in-law', 'sibling-in-law'), links);
            else if (k.da === 1 && k.db > 1) add(_greats(k.db - 2) + _word(g, a, 'uncle', 'aunt', "parent's sibling") + ' by marriage', links);
            else add(k.term + "'s " + linkTerm(g, a, s.link) + ' (family by marriage)', links);
        });

        // a is a blood relative of someone b married
        _spouses(g, b).forEach(function (s) {
            var k = s.id === a ? null : kin(g, a, s.id);
            if (!k) return;
            var links = k.links.concat(s.link);
            if (k.da === 0 && k.db === 1) add(_word(g, a, 'father-in-law', 'mother-in-law', 'parent-in-law'), links);
            else if (k.da === 1 && k.db === 0) add(_word(g, a, 'stepson', 'stepdaughter', 'stepchild'), links);
            else if (k.da === 1 && k.db === 1) add(_word(g, a, 'brother-in-law', 'sister-in-law', 'sibling-in-law'), links);
            else add(k.term + '-in-law', links);
        });

        // their parents married each other
        g.parents.get(a).forEach(function (pa) {
            _spouses(g, pa.a).forEach(function (s) {
                g.parents.get(b).forEach(function (pb) {
                    if (pb.a === s.id) {
                        add(_word(g, a, 'stepbrother', 'stepsister', 'step-sibling'), [pa, s.link, pb]);
                    }
                });
            });
        });

        return out;
    }

    // ---------------------------------------------------------------- paths

    function _weight(link) {
        if (link.ended) return 2.5;
        if (link.group === 'family') return 1;
        if (link.kind === 'committed') return 1.05;
        return 1.3;
    }

    /** Cheapest chain of links from a to b, or null. */
    function shortestPath(g, a, b, allow) {
        var dist = new Map([[a, 0]]), prev = new Map(), open = new Set([a]);
        while (open.size) {
            var here = null;
            open.forEach(function (id) { if (here === null || dist.get(id) < dist.get(here)) here = id; });
            if (here === b) break;
            open.delete(here);
            g.adj.get(here).forEach(function (link) {
                if (allow && !allow(link)) return;
                var next = link.a === here ? link.b : link.a;
                var d = dist.get(here) + _weight(link);
                if (!dist.has(next) || d < dist.get(next)) {
                    dist.set(next, d);
                    prev.set(next, { from: here, link: link });
                    open.add(next);
                }
            });
        }
        if (!prev.has(b)) return null;
        var steps = [];
        for (var id = b; id !== a; id = prev.get(id).from) {
            steps.unshift({ from: prev.get(id).from, to: id, link: prev.get(id).link });
        }
        return steps;
    }

    /** Turns a path into sentences, folding runs of parent links into one term. */
    function _narrate(g, steps) {
        var out = [];
        var i = 0;
        while (i < steps.length) {
            var j = i, term = null;
            if (steps[i].link.kind === 'parent') {
                var goingDown = false;
                while (j + 1 < steps.length && steps[j + 1].link.kind === 'parent') {
                    var nextDown = steps[j + 1].link.a === steps[j + 1].from;
                    if (steps[j].link.a === steps[j].from) goingDown = true;
                    if (goingDown && !nextDown) break;
                    j++;
                }
                var k = kin(g, steps[i].from, steps[j].to);
                if (k) term = k.term;
                else j = i;
            }
            var from = steps[i].from, to = steps[j].to;
            out.push({ from: from, to: to, term: term || linkTerm(g, from, steps[i].link) });
            i = j + 1;
        }
        return out;
    }

    // ---------------------------------------------------------------- finder

    function _sentence(g, a, b, term) {
        return g.people.get(a).name + ' is ' + g.people.get(b).name + "'s " + term;
    }

    /**
     * { facts: [sentence], chain: [sentence], connected: bool,
     *   links: [link], ids: [characterId] }
     * facts are direct relationships; chain explains an indirect one and is
     * only filled when there is no family relationship to name.
     */
    function relate(g, a, b) {
        var result = { a: a, b: b, facts: [], chain: [], connected: false, links: [], ids: [a, b] };
        if (!g.people.has(a) || !g.people.has(b) || a === b) return result;

        var used = new Set();
        function use(links) { links.forEach(function (l) { used.add(l); }); }

        var blood = kin(g, a, b);
        if (blood) { result.facts.push(_sentence(g, a, b, blood.term)); use(blood.links); }

        var isFamily = !!blood;
        g.adj.get(a).forEach(function (link) {
            if (link.kind === 'parent' || (link.a !== b && link.b !== b)) return;
            result.facts.push(_sentence(g, a, b, linkTerm(g, a, link)));
            use([link]);
            if (link.kind === 'committed' && !link.ended) isFamily = true;
        });

        affinity(g, a, b).forEach(function (rel) {
            result.facts.push(_sentence(g, a, b, rel.term));
            use(rel.links);
            isFamily = true;
        });

        if (!isFamily) {
            var path = shortestPath(g, a, b, function (l) {
                return l.kind === 'parent' || l.kind === 'committed';
            });
            if (!path && !result.facts.length) path = shortestPath(g, a, b);
            if (path && path.length > 1) {
                result.chain = _narrate(g, path).map(function (s) {
                    return _sentence(g, s.from, s.to, s.term);
                });
                use(path.map(function (s) { return s.link; }));
            }
        }

        result.links = Array.from(used);
        var ids = new Set(result.ids);
        result.links.forEach(function (l) { ids.add(l.a); ids.add(l.b); });
        result.ids = Array.from(ids);
        result.connected = result.facts.length > 0 || result.chain.length > 0;
        return result;
    }

    var api = {
        build: build, relate: relate, kin: kin, affinity: affinity,
        shortestPath: shortestPath, linkTerm: linkTerm, pairKey: _pairKey
    };
    root.KinGraph = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
