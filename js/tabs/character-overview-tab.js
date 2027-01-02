(function(){'use strict';
var SCOPE='character', TAB_ID='overview';
function esc(v){return window.escapeHtml(String(v==null?'':v));}
function render(container,context){
 if(!container)return;
 var vm=window.CharacterViewModels;
 var snapshotYear=context&&typeof context.currentYear==='number'?context.currentYear:(typeof window.getCurrentYear==='function'?window.getCurrentYear():null);
 var model=context&&context.characterId&&vm&&vm.buildOverviewModel(context.characterId,snapshotYear);
 if(!model){var currentYear=typeof window.getCurrentYear==='function'?window.getCurrentYear():null;var unavailable=typeof snapshotYear==='number'&&typeof currentYear==='number'&&snapshotYear!==currentYear;container.innerHTML='<div class="character-tab-empty">'+(unavailable?'A complete relationship snapshot for year '+esc(snapshotYear)+' is unavailable. Current relationships were not substituted.':'Select a character to view relationships.')+'</div>';return;}
 var labels={romantic:'Romantic',social:'Social',professional:'Professional'},html='';
 var familySections=Array.isArray(model.familySections)?model.familySections:[];
 var familyCount=familySections.reduce(function(total,section){return total+(section.rows||[]).length;},0);
 html+='<style>'+
  '.character-overview-family-group{padding:7px 0;border-top:1px solid var(--border-light);}' +
  '.character-overview-family-group:first-child{border-top:0;padding-top:0;}' +
  '.character-overview-family-heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-size:.65rem;font-weight:700;color:var(--accent-text, var(--accent));}' +
  '.character-overview-family-empty{font-size:.62rem;color:var(--dim);padding:2px 0;}' +
  '</style>';
 html+='<section class="character-tab-section is-expanded"><header class="character-tab-section__header"><span>Family</span><span>'+familyCount+'</span></header><div class="character-tab-section__body">';
 familySections.forEach(function(section){
  var rows=Array.isArray(section.rows)?section.rows:[];
  html+='<div class="character-overview-family-group"><div class="character-overview-family-heading"><span>'+esc(section.label)+'</span><span>'+rows.length+'</span></div>';
  if(!rows.length)html+='<div class="character-overview-family-empty">None recorded</div>';
  rows.forEach(function(r){
   var age=r.age==null?'?':esc(r.age)+'y';
   var gender=typeof window.getGenderIcon==='function'?window.getGenderIcon(r.gender):'';
   var rankSymbol=r.rank&&r.rank.symbol?esc(r.rank.symbol):'';
   html+='<div class="character-tab-rank-row character-tab-overview-quick-row" title="'+esc(r.name+' · '+r.relationship)+'">'+
    '<span class="character-tab-quick-gender" aria-label="'+esc(r.gender||'Unknown')+'">'+gender+'</span>'+
    (rankSymbol?'<span class="character-tab-quick-rank" aria-label="Rank">'+rankSymbol+'</span>':'')+
    '<span class="character-tab-quick-age">'+age+'</span>'+
    '<button type="button" class="character-tab-link character-tab-quick-name" data-select-character="'+esc(r.id)+'">'+esc(r.name)+'</button>'+
    '<span class="character-tab-quick-relationship">'+esc(r.relationship)+'</span></div>';
  });
  html+='</div>';
 });
 html+='</div></section>';
 Object.keys(labels).forEach(function(key){
  var rows=model.groups[key]||[];
  html+='<section class="character-tab-section is-expanded"><header class="character-tab-section__header"><span>'+labels[key]+'</span><span>'+rows.length+'</span></header><div class="character-tab-section__body">';
  if(!rows.length)html+='<div class="character-tab-empty">No '+labels[key].toLowerCase()+' relationships recorded.</div>';
  rows.forEach(function(r){
   var age=r.age==null?'?':esc(r.age)+'y';
   var gender=typeof window.getGenderIcon==='function'?window.getGenderIcon(r.gender):'';
   var rankSymbol=r.rank&&r.rank.symbol?esc(r.rank.symbol):'';
   html+='<div class="character-tab-rank-row character-tab-overview-quick-row" title="'+esc(r.name+' · '+r.relationship)+'">'+
    '<span class="character-tab-quick-gender" aria-label="'+esc(r.gender||'Unknown')+'">'+gender+'</span>'+
    (rankSymbol?'<span class="character-tab-quick-rank" aria-label="Rank">'+rankSymbol+'</span>':'')+
    '<span class="character-tab-quick-age">'+age+'</span>'+
    '<button type="button" class="character-tab-link character-tab-quick-name" data-select-character="'+esc(r.id)+'">'+esc(r.name)+'</button>'+
    '<span class="character-tab-quick-relationship">'+esc(r.relationship)+'</span></div>';
  });
  html+='</div></section>';
 });
 container.innerHTML=html;
 container.addEventListener('click',function(e){var b=e.target.closest('[data-select-character]');if(!b)return;var id=b.getAttribute('data-select-character');if(window.CharacterManagerBootstrap&&typeof window.CharacterManagerBootstrap.openCharacterProfile==='function'){window.CharacterManagerBootstrap.openCharacterProfile(id);return;}if(window.CharacterUIState)window.CharacterUIState.setSelectedCharacterId(id);window.dispatchEvent(new CustomEvent('characterSelected',{detail:{characterId:id}}));});
}
if(window.TabManager&&typeof window.TabManager.register==='function')window.TabManager.register(SCOPE,TAB_ID,render);
window.CharacterOverviewTab={id:TAB_ID,render:render};
if(typeof module!=='undefined'&&module.exports)module.exports=window.CharacterOverviewTab;
})();