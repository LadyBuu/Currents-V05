/**
 * Residence occupancy and multi-party rental management.
 * Physical occupants are deliberately independent of household membership.
 */
(function () {
    'use strict';

    function RS() { return window.ResidenceSystem; }
    function M() { return window.HouseholdModals; }
    function esc(v) { return M().esc(v == null ? '' : String(v)); }
    function year() {
        return typeof M().currentYear === 'function' ? M().currentYear() : 1;
    }
    function persist(message) {
        var result = RS().persist();
        if (!result || result.success === false) {
            if (M().showError) M().showError(message + ': ' + (result && result.reason || 'Save failed'));
            return false;
        }
        if (M().showSuccess) M().showSuccess(message);
        return true;
    }
    function displayName(type, id) {
        if (type === 'household') {
            var h = window.HouseholdQueries && window.HouseholdQueries.getHousehold(id);
            return h ? h.name : 'Unknown household';
        }
        var c = typeof window.getCharacterById === 'function' ? window.getCharacterById(id) : null;
        return c ? [c.name, c.surname].filter(Boolean).join(' ') : 'Unknown character';
    }
    function selectParty(type, title, callback) {
        if (type === 'household' && typeof window.openHouseholdSelector === 'function') {
            window.openHouseholdSelector({title:title,onSelect:callback});
        } else if (type === 'character' && typeof window.openCharacterSelector === 'function') {
            window.openCharacterSelector({title:title,onSelect:callback});
        } else if (M().showError) {
            M().showError(type === 'household' ? 'Household selector is unavailable' : 'Character selector is unavailable');
        }
    }
    function modalRoot(modal) { return M().rootFrom(modal); }
    function closeThen(fn) {
        if (typeof M().closeThen === 'function') M().closeThen(fn);
        else {
            if (typeof window.closeTopModal === 'function') window.closeTopModal();
            setTimeout(fn, 0);
        }
    }
    function unitOptions(residence, selected) {
        var html = '<option value="">Whole residence / no specific unit</option>';
        (residence.units || []).forEach(function (u) {
            if (!u || u.isDemolished) return;
            html += '<option value="' + esc(u.id) + '"' + (u.id === selected ? ' selected' : '') + '>' +
                'Unit ' + esc(u.unitNumber || u.number || u.id) + '</option>';
        });
        return html;
    }
    function openManageResidenceOccupancyModal(residenceId) {
        var r = RS().getResidence(residenceId);
        if (!r) { M().showError('Residence not found'); return null; }
        var occupants = RS().getOccupancyHistory(residenceId);
        var agreements = RS().getRentalAgreements(residenceId);
        var html = '<div style="max-width:680px;max-height:70vh;overflow:auto;">';
        html += '<section style="margin-bottom:16px;"><h3 style="font-size:.8rem;color:var(--accent-text, var(--accent));">Physical occupancy</h3>';
        html += '<p style="font-size:.65rem;color:var(--dim);">These records describe who physically lives here. They do not add or remove anyone from a household.</p>';
        html += '<button type="button" data-action="add-occupant" class="btn">Add occupant</button>';
        if (!occupants.length) html += '<p style="font-size:.7rem;color:var(--dim);">No occupancy records yet.</p>';
        occupants.slice().reverse().forEach(function (o) {
            var active = o.endYear === null || o.endYear === undefined;
            html += '<div style="display:flex;justify-content:space-between;gap:8px;padding:7px;border-bottom:1px solid var(--border);font-size:.68rem;">';
            html += '<div><strong>' + esc(displayName(o.occupantType,o.occupantId)) + '</strong> <span style="color:var(--dim);">(' + esc(o.occupantType) + ')</span>';
            html += '<div style="color:var(--dim);">' + esc(o.startYear) + ' – ' + (active ? 'Present' : esc(o.endYear)) +
                (o.unitId ? ' · Unit ' + esc((r.units||[]).filter(function(u){return u.id===o.unitId;})[0]?.unitNumber || o.unitId) : '') + '</div></div>';
            if (active) html += '<button type="button" data-action="end-occupancy" data-id="' + esc(o.id) + '" class="btn">End</button>';
            html += '</div>';
        });
        html += '</section><section><h3 style="font-size:.8rem;color:var(--accent-text, var(--accent));">Rental agreements</h3>';
        html += '<p style="font-size:.65rem;color:var(--dim);">A landlord is optional. If none is selected, rent is still charged to the tenants and no owner receives income.</p>';
        html += '<button type="button" data-action="add-agreement" class="btn">Create rental agreement</button>';
        if (!agreements.length) html += '<p style="font-size:.7rem;color:var(--dim);">No rental agreements yet.</p>';
        agreements.slice().reverse().forEach(function (a) {
            var active = a.endYear === null || a.endYear === undefined;
            var tenantNames = (a.tenantParties || []).map(function(t){return displayName(t.type,t.id);}).join(', ');
            html += '<div style="display:flex;justify-content:space-between;gap:8px;padding:7px;border-bottom:1px solid var(--border);font-size:.68rem;">';
            html += '<div><strong>' + esc(a.rentAmount) + ' gold/year</strong><div>' + esc(tenantNames) + '</div>';
            html += '<div style="color:var(--dim);">' + esc(a.startYear) + ' – ' + (active ? 'Present' : esc(a.endYear)) +
                ' · Landlord: ' + esc(a.landlordId ? displayName(a.landlordType,a.landlordId) : 'None') + '</div></div>';
            if (active) html += '<button type="button" data-action="end-agreement" data-id="' + esc(a.id) + '" class="btn">End</button>';
            html += '</div>';
        });
        html += '</section></div>';
        var modal = window.openModal({title:'Occupancy & Rentals: ' + r.name,content:html,confirmText:'Close',cancelText:'',onConfirm:function(){}});
        M().onOpen(modal,function(root){
            root.querySelector('[data-action="add-occupant"]').onclick=function(){closeThen(function(){openAddResidenceOccupantModal(residenceId);});};
            root.querySelector('[data-action="add-agreement"]').onclick=function(){closeThen(function(){openCreateResidenceRentalAgreementModal(residenceId);});};
            root.querySelectorAll('[data-action="end-occupancy"]').forEach(function(btn){
                btn.onclick=function(){
                    var y=year();
                    var result=RS().endOccupancy(btn.getAttribute('data-id'),y,'Occupancy ended');
                    if(!result.success){M().reportFailure(result,'Could not end occupancy');return;}
                    if(persist('Occupancy ended')){closeThen(function(){openManageResidenceOccupancyModal(residenceId);});}
                };
            });
            root.querySelectorAll('[data-action="end-agreement"]').forEach(function(btn){
                btn.onclick=function(){
                    var y=year();
                    var result=RS().endRentalAgreement(btn.getAttribute('data-id'),y,'Rental ended');
                    if(!result.success){M().reportFailure(result,'Could not end rental');return;}
                    if(persist('Rental agreement ended')){closeThen(function(){openManageResidenceOccupancyModal(residenceId);});}
                };
            });
        });
        return modal;
    }

    function openAddResidenceOccupantModal(residenceId) {
        var r=RS().getResidence(residenceId);
        if(!r){M().showError('Residence not found');return null;}
        var content='<div style="display:grid;gap:10px;">' +
            '<label>Occupant type<select data-field="type" class="modal-field"><option value="character">Character</option><option value="household">Household</option></select></label>' +
            '<div><label>Occupant</label><div style="display:flex;gap:6px;"><input data-field="display" class="modal-field" readonly placeholder="Select occupant"><input data-field="id" type="hidden"><button type="button" data-action="select" class="btn">Select</button></div></div>' +
            '<label>Unit (optional)<select data-field="unit" class="modal-field">' + unitOptions(r) + '</select></label>' +
            '<label>Space / room ID (optional)<input data-field="space" class="modal-field" placeholder="e.g. bedroom-east"></label>' +
            '<label>Start year<input data-field="start" type="number" min="1" value="' + year() + '" class="modal-field"></label>' +
            '<label>Notes<textarea data-field="notes" class="modal-field" rows="2"></textarea></label>' +
            '<p style="font-size:.62rem;color:var(--dim);">Adding an occupant does not change household membership or the household’s principal residence.</p></div>';
        var modal=window.openModal({title:'Add Physical Occupant',content:content,confirmText:'Add Occupant',cancelText:'Cancel',onConfirm:function(){
            var root=modalRoot(modal),type=root.querySelector('[data-field="type"]').value,id=root.querySelector('[data-field="id"]').value;
            var start=Number(root.querySelector('[data-field="start"]').value);
            if(!id){M().showError('Select an occupant first');return false;}
            if(!Number.isInteger(start)||start<1){M().showError('Enter a valid start year');return false;}
            var result=RS().addOccupancy({residenceId:residenceId,occupantType:type,occupantId:id,unitId:root.querySelector('[data-field="unit"]').value||null,spaceId:root.querySelector('[data-field="space"]').value.trim()||null,startYear:start,notes:root.querySelector('[data-field="notes"]').value});
            if(!result.success){M().reportFailure(result,'Could not add occupant');return false;}
            if(!persist('Occupant added'))return false;
            setTimeout(function(){openManageResidenceOccupancyModal(residenceId);},0);
            return true;
        }});
        M().onOpen(modal,function(root){
            var type=root.querySelector('[data-field="type"]'),display=root.querySelector('[data-field="display"]'),id=root.querySelector('[data-field="id"]');
            root.querySelector('[data-action="select"]').onclick=function(){
                display.value='';id.value='';
                selectParty(type.value,'Select ' + type.value,function(item){
                    if(!item)return;id.value=item.id;display.value=type.value==='household'?item.name:[item.name,item.surname].filter(Boolean).join(' ');
                });
            };
            type.onchange=function(){display.value='';id.value='';};
        });
        return modal;
    }

    function openCreateResidenceRentalAgreementModal(residenceId) {
        var r=RS().getResidence(residenceId);
        if(!r){M().showError('Residence not found');return null;}
        var rowCounter=0;
        function tenantRow(){
            var id='tenant-'+(++rowCounter);
            return '<div data-tenant-row="' + id + '" style="display:grid;grid-template-columns:100px 1fr 90px auto;gap:6px;align-items:end;margin:6px 0;padding:7px;background:var(--bg2);border-radius:6px;">' +
                '<label>Type<select data-tenant-type class="modal-field"><option value="character">Character</option><option value="household">Household</option></select></label>' +
                '<label>Tenant<input data-tenant-display class="modal-field" readonly placeholder="Select tenant"><input data-tenant-id type="hidden"></label>' +
                '<label>Share %<input data-tenant-share type="number" min="0" step="0.1" value="' + (rowCounter===1?100:0) + '" class="modal-field"></label>' +
                '<div style="display:flex;gap:3px;"><button type="button" data-tenant-select class="btn">Select</button>' +
                (rowCounter > 1 ? '<button type="button" data-tenant-remove class="btn">Remove</button>' : '') +
                '</div></div>';
        }
        var content='<div style="display:grid;gap:9px;max-width:650px;">' +
            '<div><label>Tenants</label><div data-tenant-list>' + tenantRow() + '</div><button type="button" data-action="add-tenant" class="btn">Add another tenant</button></div>' +
            '<label>Annual rent (gold)<input data-field="rent" type="number" min="0" step="0.01" value="' + Number(r.rentAmount||0) + '" class="modal-field"></label>' +
            '<label>Start year<input data-field="start" type="number" min="1" value="' + year() + '" class="modal-field"></label>' +
            '<label>End year (optional)<input data-field="end" type="number" min="1" class="modal-field" placeholder="Ongoing"></label>' +
            '<label>Unit (optional)<select data-field="unit" class="modal-field">' + unitOptions(r) + '</select></label>' +
            '<label>Space / room ID (optional)<input data-field="space" class="modal-field" placeholder="e.g. bedroom-east"></label>' +
            '<div><label>Landlord (optional)</label><div style="display:flex;gap:6px;flex-wrap:wrap;"><select data-field="landlord-type" class="modal-field"><option value="household">Household</option><option value="character">Character</option></select><input data-field="landlord-display" class="modal-field" readonly placeholder="No landlord selected" style="flex:1;min-width:120px;"><input data-field="landlord-id" type="hidden"><button type="button" data-action="select-landlord" class="btn">Select</button><button type="button" data-action="clear-landlord" class="btn">Clear</button></div></div>' +
            '<label>Notes<textarea data-field="notes" rows="2" class="modal-field"></textarea></label>' +
            '<p style="font-size:.62rem;color:var(--dim);">Tenant shares are percentages and must total 100%. A missing landlord is valid: tenants still incur rent expenses.</p></div>';
        var modal=window.openModal({title:'Create Rental Agreement: ' + r.name,content:content,confirmText:'Create Agreement',cancelText:'Cancel',onConfirm:function(){
            var root=modalRoot(modal),tenantNodes=root.querySelectorAll('[data-tenant-row]'),tenants=[];
            for(var i=0;i<tenantNodes.length;i++){
                var row=tenantNodes[i],tenantId=row.querySelector('[data-tenant-id]').value,share=Number(row.querySelector('[data-tenant-share]').value);
                if(!tenantId){M().showError('Select every tenant or remove the empty row');return false;}
                if(!isFinite(share)||share<0){M().showError('Tenant shares must be non-negative');return false;}
                tenants.push({type:row.querySelector('[data-tenant-type]').value,id:tenantId,share:share});
            }
            var total=tenants.reduce(function(sum,t){return sum+t.share;},0);
            if(Math.abs(total-100)>0.01){M().showError('Tenant shares must total 100%');return false;}
            var rent=Number(root.querySelector('[data-field="rent"]').value),start=Number(root.querySelector('[data-field="start"]').value),endRaw=root.querySelector('[data-field="end"]').value,end=endRaw===''?null:Number(endRaw);
            if(!isFinite(rent)||rent<0||!Number.isInteger(start)||start<1||(end!==null&&(!Number.isInteger(end)||end<start))){M().showError('Check the rent and agreement years');return false;}
            var landlordId=root.querySelector('[data-field="landlord-id"]').value,landlordType=landlordId?root.querySelector('[data-field="landlord-type"]').value:null;
            var result=RS().createRentalAgreement({residenceId:residenceId,tenants:tenants.map(function(t){return {type:t.type,id:t.id,share:t.share/100};}),rentAmount:rent,startYear:start,endYear:end,unitId:root.querySelector('[data-field="unit"]').value||null,spaceId:root.querySelector('[data-field="space"]').value.trim()||null,landlordType:landlordType,landlordId:landlordId||null,notes:root.querySelector('[data-field="notes"]').value});
            if(!result.success){M().reportFailure(result,'Could not create rental agreement');return false;}
            if(!persist('Rental agreement created'))return false;
            setTimeout(function(){openManageResidenceOccupancyModal(residenceId);},0);
            return true;
        }});
        M().onOpen(modal,function(root){
            var list=root.querySelector('[data-tenant-list]');
            function wireRow(row){
                row.querySelector('[data-tenant-select]').onclick=function(){
                    var type=row.querySelector('[data-tenant-type]').value,display=row.querySelector('[data-tenant-display]'),id=row.querySelector('[data-tenant-id]');
                    display.value='';id.value='';
                    selectParty(type,'Select tenant',function(item){if(!item)return;id.value=item.id;display.value=type==='household'?item.name:[item.name,item.surname].filter(Boolean).join(' ');});
                };
                row.querySelector('[data-tenant-type]').onchange=function(){row.querySelector('[data-tenant-display]').value='';row.querySelector('[data-tenant-id]').value='';};
                var remove=row.querySelector('[data-tenant-remove]');
                if(remove) remove.onclick=function(){row.remove();};
            }
            list.querySelectorAll('[data-tenant-row]').forEach(wireRow);
            root.querySelector('[data-action="add-tenant"]').onclick=function(){
                var wrapper=document.createElement('div');wrapper.innerHTML=tenantRow();var row=wrapper.firstElementChild;list.appendChild(row);wireRow(row);
            };
            root.querySelector('[data-action="select-landlord"]').onclick=function(){
                var type=root.querySelector('[data-field="landlord-type"]').value,display=root.querySelector('[data-field="landlord-display"]'),id=root.querySelector('[data-field="landlord-id"]');
                selectParty(type,'Select landlord',function(item){if(!item)return;id.value=item.id;display.value=type==='household'?item.name:[item.name,item.surname].filter(Boolean).join(' ');});
            };
            root.querySelector('[data-action="clear-landlord"]').onclick=function(){root.querySelector('[data-field="landlord-id"]').value='';root.querySelector('[data-field="landlord-display"]').value='';};
            root.querySelector('[data-field="landlord-type"]').onchange=function(){root.querySelector('[data-field="landlord-id"]').value='';root.querySelector('[data-field="landlord-display"]').value='';};
        });
        return modal;
    }

    window.openManageResidenceOccupancyModal=openManageResidenceOccupancyModal;
    window.openAddResidenceOccupantModal=openAddResidenceOccupantModal;
    window.openCreateResidenceRentalAgreementModal=openCreateResidenceRentalAgreementModal;
    if(typeof module!=='undefined'&&module.exports) module.exports={
        openManageResidenceOccupancyModal:openManageResidenceOccupancyModal,
        openAddResidenceOccupantModal:openAddResidenceOccupantModal,
        openCreateResidenceRentalAgreementModal:openCreateResidenceRentalAgreementModal
    };
})();