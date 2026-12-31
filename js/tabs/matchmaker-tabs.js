/* Matchmaker tabs: location-grouped romance/friendship and rank-based polygamy. */
(function () {
  'use strict';
  var root = document.getElementById('matchmakerApp');
  if (!root) return;
  var tabs = ['romance', 'friendship', 'polygamy', 'heartbreak', 'residence'];
  var active = 'romance';
  var suggestions = { romance: [], friendship: [], polygamy: [] };
  var askedForFriends = false;
  var suggestionPools = { romance: [], friendship: [] };
  // Keep dismissed pairs out of subsequent suggestion batches for this page session.
  var dismissedPairs = { romance: new Set(), friendship: new Set() };
  var selected = { romance: new Set(), friendship: new Set() };
  var ageRanges = { under18: true, '18-24': true, '25-34': true, '35-44': true, '45-54': true, '55-64': true, '65-74': true, '75plus': true, unknown: true };
  function ageAllowed(c) {
    var age = c._age;
    if (age == null || !Number.isFinite(Number(age))) return ageRanges.unknown;
    age = Number(age);
    if (age < 18) return ageRanges.under18;
    if (age <= 24) return ageRanges['18-24'];
    if (age <= 34) return ageRanges['25-34'];
    if (age <= 44) return ageRanges['35-44'];
    if (age <= 54) return ageRanges['45-54'];
    if (age <= 64) return ageRanges['55-64'];
    if (age <= 74) return ageRanges['65-74'];
    return ageRanges['75plus'];
  }
  function syncAgeRanges() {
    var filterRoot = document.getElementById('matchmakerAgeFilters');
    if (!filterRoot) return;
    Array.prototype.forEach.call(filterRoot.querySelectorAll('input[data-age-range]'), function(input) {
      if (Object.prototype.hasOwnProperty.call(ageRanges, input.getAttribute('data-age-range'))) {
        ageRanges[input.getAttribute('data-age-range')] = input.checked;
      }
    });
  }
  function filtered(list) {
    syncAgeRanges();
    return list.filter(function (character) { return ageAllowed(character); });
  }
  function floatingActionsHtml() {
    if (active === 'polygamy') return '';
    var ids = Array.from(selected[active] || []), count = ids.length;
    if (!count) return '';
    var canMatch = active === 'romance' ? count === 2 : count >= 2;
    return '<div class="mm-floating-match" role="region" aria-label="Selected characters"><span>' + count + ' selected</span><button type="button" data-action="floating-match" ' + (canMatch ? '' : 'disabled') + '>Match</button><button type="button" class="mm-floating-clear" data-action="clear-selection">Unselect all</button></div>';
  }
  var selectedPolygamy = { eligible: null, single: null };
  var hasRendered = false;
  // One plain sentence on what each tab is for.
  var intros = {
    romance: 'Places are nested: start with the smallest one, and look wider only if it has no match.',
    friendship: 'Tick two or more people to make them friends, or ask for suggestions.',
    polygamy: 'For ranks that allow several spouses: pick one person from each list.',
    heartbreak: 'Current couples. Open one to see their children or end it.',
    residence: 'Households without a home, and the vacant homes they could move into.'
  };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }
  function chars() {
    var all = window.CharacterQueries && CharacterQueries.getAllCharacters ? CharacterQueries.getAllCharacters() : [];
    return all.filter(function(c){ return c && !c.isDeceased && !c.isDeleted; }).map(function(c){
      // Imported JSON may contain year fields as numeric strings. The
      // canonical time service intentionally rejects strings, so normalise
      // valid integer strings at this boundary before calculating age.
      function yearValue(value) {
        if (typeof value === 'string' && value.trim() !== '') {
          var parsed = Number(value.trim());
          return Number.isInteger(parsed) ? parsed : value;
        }
        return value;
      }
      var birthYear = yearValue(c.birthYear);
      var deathYear = yearValue(c.deathYear);
      c._age = typeof calculateAge === 'function'
        ? calculateAge(birthYear, false, deathYear, getCurrentYear())
        : null;
      c._loc = (window.getCurrentLocationId && getCurrentLocationId(c)) || 'unknown';
      return c;
    });
  }
  function name(c){ return [c.name,c.surname].filter(Boolean).join(' '); }
  function locName(id){ var p=window.getPlaceById&&getPlaceById(id); return p&&p.displayName||(id==='unknown'?'Location unknown':'Missing location'); }
  function relationshipRecords(id){ return window.RelationshipQueries ? RelationshipQueries.getForCharacter(id) : []; }
  function kinshipDescription(aId,bId){
    if(!window.FamilyQueries||typeof FamilyQueries.classifyKinship!=='function')return null;
    var k=FamilyQueries.classifyKinship(aId,bId);
    if(!k||k.type==='unrelated'||k.type==='self')return null;
    var labels={parent:'Parent / child',child:'Parent / child',sibling:'Sibling',grandparent:'Grandparent / grandchild',grandchild:'Grandparent / grandchild',great_grandparent:'Great-grandparent / descendant',great_grandchild:'Great-grandparent / descendant',aunt_uncle:'Aunt / uncle and niece / nephew',niece_nephew:'Aunt / uncle and niece / nephew'};
    var label=labels[k.type]||null;
    if(k.type==='sibling'&&typeof FamilyQueries.getSiblings==='function'){
      var siblingFacts=FamilyQueries.getSiblings(aId).filter(function(s){return s.siblingId===bId;})[0];
      if(siblingFacts&&siblingFacts.primaryType==='full')label='Full sibling';
      else if(siblingFacts&&siblingFacts.primaryType==='half')label='Half sibling';
    }
    if(k.type==='cousin'){
      var degree=k.degree||1;
      var ordinal=degree===1?'1st':degree===2?'2nd':degree===3?'3rd':degree+'th';
      label=ordinal+' cousin';
      if(k.removed)label+=' ('+k.removed+' time'+(k.removed===1?'':'s')+' removed)';
    }
    if(k.generations&&k.generations>2&&(k.type==='great_grandparent'||k.type==='great_grandchild'))label=(k.generations-2)+'× great-grandparent / descendant';
    return label;
  }
  function kinshipNote(a,b){
    var label=kinshipDescription(a.id,b.id);
    return label?'<small class="mm-kinship">Blood relation: '+esc(label)+'</small>':'';
  }
  function polygamyKinshipHtml(){
    if(!selectedPolygamy.eligible||!selectedPolygamy.single)return '';
    var a=CharacterQueries.getCharacter(selectedPolygamy.eligible),b=CharacterQueries.getCharacter(selectedPolygamy.single);
    if(!a||!b)return '';
    var label=kinshipDescription(a.id,b.id);
    return label?'<aside class="mm-kinship-panel"><strong>Family relationship check</strong><div><strong>'+esc(name(a))+'</strong> and <strong>'+esc(name(b))+'</strong>: <span class="mm-kinship">Blood relation: '+esc(label)+'</span></div></aside>':'';
  }
  function selectedKinshipHtml(kind){
    var ids=Array.from(selected[kind]);
    if(ids.length<2)return '';
    var rows=[];
    for(var i=0;i<ids.length;i++)for(var j=i+1;j<ids.length;j++){
      var a=CharacterQueries.getCharacter(ids[i]),b=CharacterQueries.getCharacter(ids[j]);
      if(!a||!b)continue;
      var label=kinshipDescription(a.id,b.id);
      if(label)rows.push('<div><strong>'+esc(name(a))+'</strong> and <strong>'+esc(name(b))+'</strong>: <span class="mm-kinship">Blood relation: '+esc(label)+'</span></div>');
    }
    return rows.length?'<aside class="mm-kinship-panel"><strong>Family relationship check</strong>'+rows.join('')+'</aside>':'';
  }
  function priorEnded(c) {
    return relationshipRecords(c.id).filter(function(r){return r.status==='ended'||r.status==='widowed';});
  }
  function eligiblePair(a,b,kind) {
    if(a.id===b.id) return false;
    if(kind==='friendship') return !(window.FriendshipQueries && typeof FriendshipQueries.getActiveFriendshipBetween === 'function' && FriendshipQueries.getActiveFriendshipBetween(a.id,b.id));
    return !(window.RomanceQueries && typeof RomanceQueries.hasActiveRomanticBetween === 'function' && RomanceQueries.hasActiveRomanticBetween(a.id,b.id));
  }
  function openPair(a,b,kind){
    if(typeof window.openRelationshipModal!=='function') return;
    openRelationshipModal(a,b,function(){ render(); },{defaultType:kind==='friendship'?'friendship':'committed'});
  }
  function grouped(list, kind) {
    var tree = window.LocationViewModels && typeof LocationViewModels.buildLocationTree === 'function'
      ? LocationViewModels.buildLocationTree({}) : [];
    var byLocation = {};
    list.forEach(function (character) {
      (byLocation[character._loc] || (byLocation[character._loc] = [])).push(character);
    });
    function characterGroups(placeId) {
      var groups = {};
      (byLocation[placeId] || []).sort(function (a, b) {
        return (b._age || 0) - (a._age || 0);
      }).forEach(function (character) {
        var rawGender = String(character.gender == null ? '' : character.gender).trim();
        var genderKey = rawGender.toLowerCase();
        // Canonicalise common legacy values so casing/whitespace/short forms
        // cannot create a third "male " or "F" column.
        var groupKey = /^(male|m|man|men)$/.test(genderKey) ? 'Male'
          : /^(female|f|woman|women)$/.test(genderKey) ? 'Female'
          : (rawGender || 'Unknown');
        (groups[groupKey] || (groups[groupKey] = [])).push(character);
      });
      return Object.keys(groups).sort(function (a, b) {
        var order = { Male: 0, Female: 1 };
        return (order[a] == null ? 2 : order[a]) - (order[b] == null ? 2 : order[b]) || a.localeCompare(b);
      }).map(function (gender) {
        var genderKey = String(gender).toLowerCase();
        var genderClass = genderKey === 'male' ? ' mm-gender-group--male' : genderKey === 'female' ? ' mm-gender-group--female' : ' mm-gender-group--other';
        return '<section class="mm-gender-group' + genderClass + '"><h5>' + esc(gender) + '</h5>' +
          groups[gender].map(function (character) {
            var ended = priorEnded(character);
            return '<label class="mm-person"><input type="checkbox" data-select="' + kind + '" value="' + esc(character.id) + '" ' +
              (selected[kind].has(character.id) ? 'checked' : '') + '><span>' + esc(name(character)) +
              '<small>' + esc(character._age == null ? 'Age unknown' : character._age) + '</small>' +
              (ended.length ? '<small class="mm-history">↺ Prior relationship</small>' : '') +
              '</span></label>';
          }).join('') + '</section>';
      }).join('');
    }
    function renderNode(node, depth) {
      var own = characterGroups(node.id);
      var children = (node.children || []).map(function (child) {
        return renderNode(child, depth + 1);
      }).join('');
      if (!own && !children) return '';
      var count = (byLocation[node.id] || []).length;
      var descendantCount = count;
      (function countChildren(items) {
        items.forEach(function (child) {
          descendantCount += (byLocation[child.id] || []).length;
          countChildren(child.children || []);
        });
      })(node.children || []);
      return '<details open data-location-id="' + esc(node.id) + '" class="mm-location mm-location--level-' + Math.min(depth + 1, 5) + '">' +
        '<summary><span class="mm-location-name">' + esc(node.name) + '</span>' +
        '<small>' + esc(node.typeName || 'Location') + ' · ' + descendantCount + ' character' + (descendantCount === 1 ? '' : 's') + '</small></summary>' +
        '<div class="mm-location-content">' +
          (own ? '<div class="mm-location-own"><div class="mm-genders">' + own + '</div></div>' : '') +
          (children ? '<div class="mm-location-children">' + children + '</div>' : '') +
        '</div></details>';
    }
    var html = tree.map(function (node) { return renderNode(node, 0); }).join('');
    var unknown = characterGroups('unknown');
    if (unknown) html += '<details open data-location-id="unknown" class="mm-location mm-location--unknown"><summary><span class="mm-location-name">Location unknown</span><small>Unassigned location · ' + (byLocation.unknown || []).length + ' characters</small></summary><div class="mm-location-content"><div class="mm-genders">' + unknown + '</div></div></details>';
    return html || '<p>No eligible characters.</p>';
  }
  function render(){
    var list=chars();
    // Romance has its own filters, as the original matchmaker did.
    var ageFilters = document.getElementById('matchmakerAgeFilters');
    if (ageFilters) ageFilters.hidden = active === 'romance' || active === 'heartbreak' || active === 'residence';
    // Preserve native details state and scroll position across delegated updates.
    var openLocations = {};
    Array.prototype.forEach.call(root.querySelectorAll('details[data-location-id]'), function (item) {
      openLocations[item.getAttribute('data-location-id')] = item.open;
    });
    var previousScrollY = window.scrollY || window.pageYOffset || 0;
    var hadLocationTree = hasRendered && root.querySelector('details[data-location-id]') !== null;
    // Remove the previous body-level action bar before rebuilding the app.
    Array.prototype.forEach.call(document.querySelectorAll('body > .mm-floating-match'), function (bar) { bar.parentNode.removeChild(bar); });
    root.innerHTML='<nav class="mm-tabs">'+tabs.map(function(t){return '<button type="button" data-tab="'+t+'" aria-pressed="'+(active===t)+'" class="'+(active===t?'active':'')+'">'+t.charAt(0).toUpperCase()+t.slice(1)+'</button>';}).join('')+'</nav><p class="mm-intro">'+intros[active]+'</p><div class="mm-pane">'+(active==='romance'?MatchmakerRomance.html() : active==='heartbreak'?MatchmakerHeartbreak.html() : active==='residence'?MatchmakerResidence.html() : active==='friendship'?'<div class="mm-actions"><button type="button" data-action="suggest-friendship">Suggest friends</button><button type="button" data-action="match-friendship"'+(selected.friendship.size<2?' disabled':'')+'>Create friendship(s)</button><button type="button" data-action="open-all">Open all places</button><button type="button" data-action="close-all">Close all places</button></div>'+selectedKinshipHtml('friendship')+'<div class="mm-suggestions">'+suggestionHtml('friendship')+'</div>'+grouped(filtered(list),'friendship') :polygamyHtml(filtered(list))+polygamyKinshipHtml())+floatingActionsHtml()+'</div>';
    // Apply state after every render, including the very first one. The old
    // guard accidentally skipped the entire initial-open pass.
    Array.prototype.forEach.call(root.querySelectorAll('details[data-location-id]'), function (item) {
      var id = item.getAttribute('data-location-id');
      if (hadLocationTree && Object.prototype.hasOwnProperty.call(openLocations, id)) {
        item.open = openLocations[id];
      } else {
        // First render and newly added locations always start expanded.
        item.open = true;
      }
    });
    if (hadLocationTree) window.scrollTo(window.scrollX || 0, previousScrollY);
    // Keep the fixed action bar outside the app's layout/overflow ancestors.
    var floating = root.querySelector('.mm-floating-match');
    if (floating) document.body.appendChild(floating);
    hasRendered = true;
  }
  function suggestionHtml(kind){var list=suggestions[kind]||[];if(!list.length&&!askedForFriends)return '';if(!list.length)return '<p class="mm-no-suggestions">No new suggestions available. Dismissed pairs are not repeated during this session.</p>';return list.map(function(s,i){var gap=s.a._age==null||s.b._age==null?'Unknown':Math.abs(s.a._age-s.b._age)+' years';return '<div class="mm-suggestion"><span><strong>'+esc(name(s.a))+'</strong> <small>'+esc(s.a._age==null?'Age unknown':s.a._age)+' · '+esc(locName(s.a._loc))+' · '+esc(s.a.gender||'Gender unknown')+'</small> + <strong>'+esc(name(s.b))+'</strong> <small>'+esc(s.b._age==null?'Age unknown':s.b._age)+' · '+esc(locName(s.b._loc))+' · '+esc(s.b.gender||'Gender unknown')+'</small><small>Age gap: '+esc(gap)+' · '+(s.a._loc===s.b._loc?'Same location':'Different locations')+'</small>'+kinshipNote(s.a,s.b)+'</span><button data-accept="'+kind+'" data-index="'+i+'">Accept</button><button data-deny="'+kind+'" data-index="'+i+'">Dismiss</button></div>';}).join('');}
  // How many levels of the place tree two people share: town beats region beats country.
  function placeChain(id){var chain=[],seen={};while(id&&id!=='unknown'&&!seen[id]){seen[id]=true;chain.unshift(id);var p=window.getPlaceById&&getPlaceById(id);id=p&&p.parentId;}return chain;}
  function sharedLevels(a,b){var x=placeChain(a._loc),y=placeChain(b._loc),n=0;while(n<x.length&&x[n]===y[n])n++;return n;}
  function score(a,b){var gap=Math.abs((a._age||0)-(b._age||0));return (a._loc===b._loc&&a._loc!=='unknown'?1000:0)+sharedLevels(a,b)*200-gap+(a.gender!==b.gender?8:0)-priorEnded(a).length*2-priorEnded(b).length*2;}
  function pairKey(a,b){return [String(a.id),String(b.id)].sort().join('::');}
  function makeSuggestions(kind, candidates, count){var pairs=[], present={};(suggestions[kind]||[]).forEach(function(s){present[pairKey(s.a,s.b)]=true;});for(var i=0;i<candidates.length;i++)for(var j=i+1;j<candidates.length;j++){var a=candidates[i],b=candidates[j],key=pairKey(a,b);if(present[key]||(dismissedPairs[kind]&&dismissedPairs[kind].has(key)))continue;if(eligiblePair(a,b,kind))pairs.push({a:a,b:b,score:score(a,b)});}pairs.sort(function(x,y){return y.score-x.score;});return pairs.slice(0,count);}
  function refillSuggestions(kind){var remaining=Math.max(0,5-(suggestions[kind]||[]).length);if(!remaining)return;suggestions[kind]=suggestions[kind].concat(makeSuggestions(kind,suggestionPools[kind]||[],remaining));}
  // Youngest age a committed relationship accepts.
  function marriageable(c){
    var min=(window.RomanceRules&&RomanceRules.MIN_AGE_COMMITTED)||14;
    // Unknown age is not proof of eligibility. The relationship command
    // rejects it too, so do not offer a candidate the modal cannot accept.
    return typeof c._age==='number'&&Number.isFinite(c._age)&&c._age>=min;
  }
  function activeSpouses(c){return window.RomanceQueries&&RomanceQueries.getRomanticRelationships?RomanceQueries.getRomanticRelationships(c.id,{activeOnly:true}):[];}
  function polyRow(field,c,on,detail){
    return '<label class="mm-poly-row"><input type="radio" name="'+field+'" value="'+esc(c.id)+'"'+(on?' checked':'')+'><span><strong>'+esc(name(c))+'</strong><small>'+esc(c._age==null?'Age unknown':c._age+' years')+' · '+esc(locName(c._loc))+(detail?' · '+esc(detail):'')+'</small></span></label>';
  }
  function polygamyHtml(list){
    if (window.matchmakerRankLoadError) {
      return '<p class="mm-empty">Polygamy is unavailable because rank data could not be loaded: ' +
        esc(window.matchmakerRankLoadError) + '</p>';
    }
    var ranks=window.RankQueries&&RankQueries.getAllRanks?RankQueries.getAllRanks():[];
    var allowed={};ranks.forEach(function(r){if(r.allowsMultipleSpouses)allowed[r.id]=r;});
    var eligible=list.filter(function(c){return allowed[c.activeRankId]&&marriageable(c);}).sort(function(a,b){return (b._age||0)-(a._age||0);});
    var first=eligible.filter(function(c){return c.id===selectedPolygamy.eligible;})[0];
    var singles=list.filter(function(c){return marriageable(c)&&!(first&&c.id===first.id)&&!activeSpouses(c).length;});
    // Closest to the chosen person first.
    singles.sort(function(a,b){return (first?sharedLevels(first,b)-sharedLevels(first,a):0)||((b._age||0)-(a._age||0));});
    if(selectedPolygamy.eligible&&!first)selectedPolygamy.eligible=null;
    if(!singles.some(function(c){return c.id===selectedPolygamy.single;}))selectedPolygamy.single=null;
    var left=eligible.map(function(c){
      var spouses=activeSpouses(c).map(function(s){var p=CharacterQueries.getCharacter(s.partnerId);return p?name(p):s.partnerId;}).join(', ');
      return polyRow('mm-poly-a',c,selectedPolygamy.eligible===c.id,allowed[c.activeRankId].name+' · Spouses: '+(spouses||'none'));
    }).join('')||'<p class="mm-empty">No one holds a rank that allows several spouses. Turn that on for a rank, then give someone that rank.</p>';
    var right=singles.map(function(c){return polyRow('mm-poly-b',c,selectedPolygamy.single===c.id,'');}).join('')||'<p class="mm-empty">No unattached adults or teens of 14 and over.</p>';
    var ready=selectedPolygamy.eligible&&selectedPolygamy.single;
    return '<div class="mm-columns mm-poly"><section><h3>1 · Rank holder ('+eligible.length+')</h3><div class="mm-poly-list">'+left+'</div></section><section><h3>2 · New spouse ('+singles.length+')</h3><div class="mm-poly-list">'+right+'</div></section></div><div class="mm-actions"><button type="button" data-action="match-polygamy"'+(ready?'':' disabled')+'>Match selected</button></div>';
  }
  document.addEventListener('click',function(e){
    var target = e.target && e.target.closest ? e.target : null;
    if (!target) return;
    var floatingAction = target.closest('.mm-floating-match [data-action]');
    if (floatingAction) {
      var floatingType = floatingAction.getAttribute('data-action');
      if (floatingType === 'clear-selection') {
        if (selected[active]) selected[active].clear();
        render();
        return;
      }
      if (floatingType === 'floating-match') {
        var floatingKind = active;
        var floatingIds = Array.from(selected[floatingKind] || []);
        if ((floatingKind === 'romance' && floatingIds.length !== 2) || (floatingKind === 'friendship' && floatingIds.length < 2)) return;
        for (var floatingIndex = 0; floatingIndex < floatingIds.length - 1; floatingIndex++) {
          openPair(CharacterQueries.getCharacter(floatingIds[floatingIndex]), CharacterQueries.getCharacter(floatingIds[floatingIndex + 1]), floatingKind);
        }
        selected[floatingKind].clear();
        render();
        return;
      }
    }
    var tab=target.closest('#matchmakerApp [data-tab]');if(tab){active=tab.dataset.tab;render();return;}
    var action=target.closest('#matchmakerApp [data-action]');if(action){var a=action.dataset.action,list=chars();
      if(a==='open-all'||a==='close-all'){Array.prototype.forEach.call(root.querySelectorAll('details[data-location-id]'),function(d){d.open=a==='open-all';});return;}
      if(a==='clear-selection'){if(selected[active])selected[active].clear();render();return;}
      if(a==='floating-match'){var fk=active,fids=Array.from(selected[fk]);if((fk==='romance'&&fids.length!==2)||(fk==='friendship'&&fids.length<2))return;for(var fi=0;fi<fids.length-1;fi++)openPair(CharacterQueries.getCharacter(fids[fi]),CharacterQueries.getCharacter(fids[fi+1]),fk);selected[fk].clear();render();return;}
      if(a==='suggest-friendship'){askedForFriends=true;suggestionPools.friendship=filtered(list);suggestions.friendship=[];suggestions.friendship=makeSuggestions('friendship',suggestionPools.friendship,5);}
      if(a==='match-friendship'){var k='friendship',ids=Array.from(selected[k]);if(k==='romance'&&ids.length!==2){alert('Select exactly two characters.');return;}if(k==='friendship'&&ids.length<2){alert('Select at least two characters.');return;}for(var i=0;i<ids.length-1;i++)openPair(CharacterQueries.getCharacter(ids[i]),CharacterQueries.getCharacter(ids[i+1]),k);selected[k].clear();}
      if(a==='match-polygamy'){var x=root.querySelector('[name="mm-poly-a"]:checked'),y=root.querySelector('[name="mm-poly-b"]:checked');if(x&&y)openPair(CharacterQueries.getCharacter(x.value),CharacterQueries.getCharacter(y.value),'romance');}
      render();return;
    }
    var accept=target.closest('#matchmakerApp [data-accept]');if(accept){var k=accept.dataset.accept,s=suggestions[k].splice(+accept.dataset.index,1)[0];if(s)openPair(s.a,s.b,k);render();return;}
    var deny=target.closest('#matchmakerApp [data-deny]');if(deny){var kind=deny.dataset.deny;var dismissed=suggestions[kind].splice(+deny.dataset.index,1)[0];if(dismissed&&dismissedPairs[kind])dismissedPairs[kind].add(pairKey(dismissed.a,dismissed.b));refillSuggestions(kind);render();}
  });
  document.addEventListener('change', function(e) {
    var input = e.target && e.target.matches && e.target.matches('#matchmakerAgeFilters input[data-age-range]') ? e.target : null;
    if (!input) return;
    var range = input.getAttribute('data-age-range');
    if (!Object.prototype.hasOwnProperty.call(ageRanges, range)) return;
    ageRanges[range] = !!input.checked;
    suggestions.romance = [];
    suggestions.friendship = [];
    suggestionPools.romance = [];
    suggestionPools.friendship = [];
    render();
  });
  root.addEventListener('change',function(e){var el=e.target;if(el.dataset.select){var k=el.dataset.select;if(el.checked)selected[k].add(el.value);else selected[k].delete(el.value);render();return;}if(el.name==='mm-poly-a'){selectedPolygamy.eligible=el.value;render();return;}if(el.name==='mm-poly-b'){selectedPolygamy.single=el.value;render();}});
  MatchmakerRomance.attach(root, render);
  MatchmakerHeartbreak.attach(root, render);
  MatchmakerResidence.attach(root, render);
  render();
})();