/* Character Economy: personal cash, bank accounts and one-time payments. */
(function () {
'use strict';
var ACCOUNTS='characterBankAccounts', TX='characterFinancialTransactions';
function data(){if(!window.masterData||!window.masterData.data)throw new Error('Master data is not loaded.');return window.masterData.data;}
function list(key){var d=data();if(!Array.isArray(d[key]))d[key]=[];return d[key];}
function id(prefix){return prefix+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,9);}
function ok(extra){return Object.assign({success:true},extra||{});}
function fail(reason){return {success:false,reason:reason};}
function character(cid){return cid&&window.CharacterState&&window.CharacterState.getCharacter?window.CharacterState.getCharacter(cid):null;}
function account(aid){return list(ACCOUNTS).find(function(a){return a&&a.id===aid;})||null;}
function currency(v){return v==null||String(v).trim()===''||String(v).trim().toUpperCase()==='G'?'G':null;}
function cash(c){return c&&Number.isFinite(Number(c.wealth))?Number(c.wealth):0;}
function changed(payload){if(window.markDataDirty)window.markDataDirty();try{window.dispatchEvent(new CustomEvent('characterEconomyChanged',{detail:payload||{}}));}catch(e){}}
function accounts(cid,opts){opts=opts||{};return list(ACCOUNTS).filter(function(a){return a&&a.characterId===cid&&(opts.includeClosed||a.status!=='closed');}).map(function(a){return Object.assign({},a);});}
function transactions(cid,opts){opts=opts||{};var legacy=list(TX).filter(function(t){return t&&(t.fromCharacterId===cid||t.toCharacterId===cid);}).map(function(t){return Object.assign({},t);});var transfers=list('financialTransfers').filter(function(t){return t&&((t.payerType==='character'&&t.payerId===cid)||(t.recipientType==='character'&&t.recipientId===cid));}).map(function(t){var outgoing=t.payerType==='character'&&t.payerId===cid;var otherType=outgoing?t.recipientType:t.payerType,otherId=outgoing?t.recipientId:t.payerId,otherLabel=otherType+':'+otherId;try{if(otherType==='character'&&window.CharacterQueries&&window.CharacterQueries.getCharacter){var other=window.CharacterQueries.getCharacter(otherId);if(other)otherLabel=(other.name||'')+' '+(other.surname||'');}else if(otherType==='household'&&window.HouseholdQueries&&window.HouseholdQueries.getHousehold){var household=window.HouseholdQueries.getHousehold(otherId);if(household)otherLabel=household.name||otherLabel;}}catch(e){}return Object.assign({},t,{type:'transfer',direction:outgoing?'outgoing':'incoming',counterpartyName:otherLabel,fromCharacterId:t.payerType==='character'?t.payerId:null,toCharacterId:t.recipientType==='character'?t.recipientId:null,year:t.year,description:t.description||(outgoing?'Transfer to ':'Transfer from ')+otherLabel});});return legacy.concat(transfers).filter(function(t){if(opts.year!=null&&Number(t.year)!==Number(opts.year))return false;if(opts.status&&t.status!==opts.status)return false;return true;}).sort(function(a,b){return Number(b.year)-Number(a.year)||Number(b.timestamp)-Number(a.timestamp);});}
function getCurrency(cid){var all=list(ACCOUNTS).filter(function(a){return a&&a.characterId===cid;});return 'G';}
function getFinance(cid){var c=character(cid);if(!c)return null;var aa=accounts(cid),bank=aa.reduce(function(s,a){return s+(Number(a.balance)||0);},0),onHand=cash(c);return {characterId:cid,currency:getCurrency(cid),cashOnHand:onHand,bankBalance:Math.round(bank*100)/100,liquidFortune:Math.round((onHand+bank)*100)/100,accounts:aa,transactions:transactions(cid,{includeReversed:true})};}
function addBankAccount(cid,input){input=input||{};if(!character(cid))return fail('Character not found.');var name=String(input.name||'').trim(),cur=currency(input.currency);if(!name)return fail('Account name is required.');if(!cur)return fail('Only G is supported.');var existingCurrency=getCurrency(cid);if(accounts(cid,{includeClosed:true}).length&&cur!==existingCurrency)return fail('A character uses one currency for cash and bank accounts. Existing accounts use '+existingCurrency+'.');var a={id:id('bank_account'),characterId:cid,name:name,institution:String(input.institution||'').trim(),accountType:String(input.accountType||'current'),currency:cur,balance:0,openedYear:input.openedYear!=null&&input.openedYear!==''&&Number.isInteger(Number(input.openedYear))?Number(input.openedYear):(window.getCurrentYear?window.getCurrentYear():new Date().getFullYear()),closedYear:null,status:'open',isPrimary:accounts(cid).length===0,historyCompleteFromYear:input.openedYear!=null&&input.openedYear!==''&&Number.isInteger(Number(input.openedYear))?Number(input.openedYear):(window.getCurrentYear?window.getCurrentYear():new Date().getFullYear()),openingBalance:0,notes:String(input.notes||''),createdAt:Date.now(),updatedAt:Date.now()};list(ACCOUNTS).push(a);changed({characterId:cid,accountId:a.id,action:'accountCreated'});return ok({account:Object.assign({},a)});}
function establishBankAccountBaseline(accountId, baselineYear, openingBalance){
    var a=account(accountId),y=Number(baselineYear),amount=Number(openingBalance);
    if(!a)return fail('Bank account not found.');
    if(baselineYear==null||baselineYear===''||!Number.isInteger(y)||(typeof window.isValidYear==='function'&&window.isValidYear(y)!==true))return fail('A valid opening year is required.');
    var opened=Number(a.openedYear);
    if(a.openedYear!=null&&a.openedYear!==''&&Number.isInteger(opened)&&y<opened)return fail('Opening balance year cannot precede the account opening year.');
    if(a.status==='closed'&&a.closedYear!=null&&y>Number(a.closedYear))return fail('Opening balance year cannot follow account closure.');
    if(openingBalance==null||openingBalance===''||!Number.isFinite(amount)||amount<0)return fail('Enter a non-negative opening bank balance.');
    if(a.historyCompleteFromYear!=null&&a.openingBalance!=null&&Number.isFinite(Number(a.openingBalance)))return fail('A bank account opening baseline already exists.');
    a.historyCompleteFromYear=y;a.openingBalance=Math.round((amount+Number.EPSILON)*100)/100;a.updatedAt=Date.now();
    changed({characterId:a.characterId,accountId:a.id,action:'bankBaselineEstablished',year:y});
    return ok({account:Object.assign({},a),year:y,openingBalance:a.openingBalance});
}
function closeBankAccount(aid,year){var a=account(aid);if(!a)return fail('Bank account not found.');if(a.status==='closed')return ok({unchanged:true});if(Math.abs(Number(a.balance)||0)>0.000001)return fail('Transfer the account balance out before closing this account.');a.status='closed';a.closedYear=year!=null&&year!==''&&Number.isInteger(Number(year))?Number(year):(window.getCurrentYear?window.getCurrentYear():new Date().getFullYear());a.updatedAt=Date.now();a.isPrimary=false;changed({characterId:a.characterId,accountId:aid,action:'accountClosed'});return ok({account:Object.assign({},a)});}
function recordPayment(input){
input=input||{};var amount=Number(input.amount);if(!Number.isFinite(amount)||amount<=0)return fail('Payment amount must be greater than zero.');amount=Math.round((amount+Number.EPSILON)*100)/100;
var fromId=input.fromCharacterId||null,toId=input.toCharacterId||null;if(fromId&&toId&&fromId!==toId&&window.RecurringPayments&&typeof window.RecurringPayments.transfer==='function'){var transferYear=Number.isInteger(Number(input.year))?Number(input.year):(window.getCurrentYear?window.getCurrentYear():new Date().getFullYear());return window.RecurringPayments.transfer({payerType:'character',payerId:fromId,recipientType:'character',recipientId:toId,sourceAccountId:input.fromAccountId||null,destinationAccountId:input.toAccountId||null,amount:amount,currency:input.currency||'G',datePaid:input.datePaid||String(transferYear).padStart(4,'0')+'-01-01',year:transferYear,category:input.category||'other',description:input.description||'',reversalOf:input.reversalOf||null,legacyTransactionId:input.legacyTransactionId||null});}if(!fromId&&!toId)return fail('A payer or recipient character is required.');
var from=fromId?character(fromId):null,to=toId?character(toId):null;if(fromId&&!from)return fail('Payer character not found.');if(toId&&!to)return fail('Recipient character not found.');
var fa=fromId&&input.fromAccountId?account(input.fromAccountId):null,ta=toId&&input.toAccountId?account(input.toAccountId):null;
if(input.fromAccountId&&(!fa||fa.characterId!==fromId||fa.status==='closed'))return fail('Source account does not belong to the payer or is closed.');
if(input.toAccountId&&(!ta||ta.characterId!==toId||ta.status==='closed'))return fail('Destination account does not belong to the recipient or is closed.');
var cur=currency(input.currency||(fa&&fa.currency)||(ta&&ta.currency)||'G');if(!cur)return fail('Only G is supported.');
if((fa&&fa.currency!==cur)||(ta&&ta.currency!==cur))return fail('Payment currency must match the selected account.');if((fromId&&getCurrency(fromId)!==cur)||(toId&&getCurrency(toId)!==cur))return fail('Payment currency must match the currency used by each character. Currency conversion is not supported.');
if(fa&&ta&&fa.id===ta.id)return fail('Source and destination accounts must be different.');
var same=!!(fromId&&toId&&fromId===toId),fromBalance=fa?Number(fa.balance)||0:cash(from),toBalance=ta?Number(ta.balance)||0:cash(to);
if(fromId&&fromBalance+0.000001<amount)return fail('Insufficient funds in the selected source.');
if(same&&!fa&&!ta)return fail('Choose a bank account for an internal deposit or withdrawal.');
var nextFrom=fromBalance-amount,nextTo=toBalance+amount;
if(fromId&&!fa||toId&&!ta){
var CC=window.CharacterCommands;if(!CC||!CC.updateCharacterFields)return fail('CharacterCommands is unavailable.');
if(same){
var sameCash=fa?nextTo:nextFrom;
var sameResult=CC.updateCharacterFields(fromId,{wealth:sameCash});
if(!sameResult||!sameResult.success)return fail(sameResult&&sameResult.reason||'Could not update character cash.');
}else{
var sourceUpdated=false;
if(fromId&&!fa){
var sourceResult=CC.updateCharacterFields(fromId,{wealth:nextFrom});
if(!sourceResult||!sourceResult.success)return fail(sourceResult&&sourceResult.reason||'Could not update payer cash.');
sourceUpdated=true;
}
if(toId&&!ta){
var targetResult=CC.updateCharacterFields(toId,{wealth:nextTo});
if(!targetResult||!targetResult.success){
if(sourceUpdated)CC.updateCharacterFields(fromId,{wealth:fromBalance});
return fail(targetResult&&targetResult.reason||'Could not update recipient cash.');
}
}
}
}
if(fa){fa.balance=Math.round(nextFrom*100)/100;fa.updatedAt=Date.now();}
if(ta){ta.balance=Math.round(nextTo*100)/100;ta.updatedAt=Date.now();}
var type=same?'internal_transfer':(!fromId?'income':(!toId?'expense':'transfer'));
var tx={id:id('payment'),type:type,fromCharacterId:fromId,toCharacterId:toId,fromAccountId:fa?fa.id:null,toAccountId:ta?ta.id:null,amount:amount,currency:cur,year:input.year!=null&&input.year!==''&&Number.isInteger(Number(input.year))?Number(input.year):(window.getCurrentYear?window.getCurrentYear():new Date().getFullYear()),category:String(input.category||'other').trim(),description:String(input.description||'').trim(),timestamp:Date.now(),reversedBy:null,reversalOf:input.reversalOf||null};
list(TX).push(tx);if(input.reversalOf){var original=list(TX).find(function(t){return t&&t.id===input.reversalOf;});if(original)original.reversedBy=tx.id;}
changed({characterId:fromId||toId,transactionId:tx.id,action:'paymentRecorded'});return ok({transaction:Object.assign({},tx)});
}
function rawCharacter(cid){return (data().characters||[]).find(function(c){return c&&c.id===cid;})||null;}
function establishCashBaseline(cid, baselineYear, openingBalance){
    var c=rawCharacter(cid), y=Number(baselineYear), amount=Number(openingBalance);
    if(!c)return fail('Character not found.');
    if(baselineYear==null||baselineYear===''||!Number.isInteger(y)||(typeof window.isValidYear==='function'&&window.isValidYear(y)!==true))return fail('A valid opening year is required.');
    if(openingBalance==null||openingBalance===''||!Number.isFinite(amount)||amount<0)return fail('Enter a non-negative opening cash balance.');
    if(c.cashHistoryStartYear!=null||c.cashHistoryOpeningBalance!=null)return fail('A personal cash baseline already exists. It cannot be replaced implicitly.');
    c.cashHistoryStartYear=y;c.cashHistoryOpeningBalance=Math.round((amount+Number.EPSILON)*100)/100;
    changed({characterId:cid,action:'cashBaselineEstablished',year:y});
    return ok({characterId:cid,year:y,openingBalance:c.cashHistoryOpeningBalance});
}
function getCashAtYear(cid, referenceYear){
    var c=rawCharacter(cid), target=Number(referenceYear);
    if(!c)return null;
    if(!Number.isInteger(target)||(typeof window.isValidYear==='function'&&window.isValidYear(target)!==true))return null;
    var start=Number(c.cashHistoryStartYear), opening=Number(c.cashHistoryOpeningBalance);
    if(c.cashHistoryStartYear==null||c.cashHistoryOpeningBalance==null||!Number.isInteger(start)||!Number.isFinite(opening)||opening<0){
        return {known:false,year:target,value:null,reason:'No explicit personal cash opening baseline exists.'};
    }
    if(target<start)return {known:false,year:target,value:null,baselineYear:start,openingBalance:opening,reason:'The requested year precedes the personal cash baseline.'};
    var events=[];
    list(TX).forEach(function(t){
        if(!t)return;
        var outgoing=t.fromCharacterId===cid&&!t.fromAccountId;
        var incoming=t.toCharacterId===cid&&!t.toAccountId;
        if(!outgoing&&!incoming)return;
        var y=Number(t.year), amount=Number(t.amount);
        if(t.year==null||t.year===''||!Number.isInteger(y)||(typeof window.isValidYear==='function'&&window.isValidYear(y)!==true)||!Number.isFinite(amount)){
            events.push({invalid:true});return;
        }
        if(y>=start)events.push({year:y,delta:(incoming?amount:0)-(outgoing?amount:0),id:t.id||null,timestamp:Number(t.timestamp)||0});
    });
    list('financialTransfers').forEach(function(t){
        if(!t||t.status!=='paid')return;
        var outgoing=t.payerType==='character'&&t.payerId===cid&&!t.sourceAccountId;
        var incoming=t.recipientType==='character'&&t.recipientId===cid&&!t.destinationAccountId;
        if(!outgoing&&!incoming)return;
        var y=Number(t.year),amount=Number(t.amount);
        if(t.year==null||t.year===''||!Number.isInteger(y)||(typeof window.isValidYear==='function'&&window.isValidYear(y)!==true)||!Number.isFinite(amount)){
            events.push({invalid:true});return;
        }
        if(y>=start)events.push({year:y,delta:(incoming?amount:0)-(outgoing?amount:0),id:t.id||null,timestamp:Number(t.timestamp)||0});
    });
    if(events.some(function(e){return e.invalid;}))return {known:false,year:target,value:null,baselineYear:start,openingBalance:opening,reason:'A cash transaction has no valid year or amount.'};
    var yearlyDeltas=Object.create(null);
    events.forEach(function(e){yearlyDeltas[e.year]=(yearlyDeltas[e.year]||0)+e.delta;});
    var years=Object.keys(yearlyDeltas).map(Number).sort(function(a,b){return a-b;});
    var expected=opening, historical=opening, running=opening, negativeHistory=false;
    years.forEach(function(y){var delta=yearlyDeltas[y];running+=delta;expected+=delta;if(y<=target)historical+=delta;if(running < -0.01)negativeHistory=true;});
    if(negativeHistory)return {known:false,year:target,value:null,baselineYear:start,openingBalance:opening,reason:'Dated cash events produce a negative year-end balance; transaction history or the opening baseline needs correction.'};
    expected=Math.round((expected+Number.EPSILON)*100)/100;
    historical=Math.round((historical+Number.EPSILON)*100)/100;
    var actual=Math.round(((Number(c.wealth)||0)+Number.EPSILON)*100)/100;
    if(Math.abs(expected-actual)>0.01)return {known:false,year:target,value:null,baselineYear:start,openingBalance:opening,reason:'Current cash does not reconcile with the dated transaction history. A cash change may have bypassed the finance ledger.'};
    return {known:true,year:target,value:historical,baselineYear:start,openingBalance:opening};
}
function establishDebtBaseline(cid, baselineYear, openingBalance){
    var c=rawCharacter(cid), y=Number(baselineYear), amount=Number(openingBalance);
    if(!c)return fail('Character not found.');
    if(baselineYear==null||baselineYear===''||!Number.isInteger(y)||(typeof window.isValidYear==='function'&&window.isValidYear(y)!==true))return fail('A valid opening year is required.');
    if(openingBalance==null||openingBalance===''||!Number.isFinite(amount)||amount<0)return fail('Enter a non-negative opening debt balance.');
    if(c.debtHistoryStartYear!=null||c.debtHistoryOpeningBalance!=null)return fail('A personal debt baseline already exists. It cannot be replaced implicitly.');
    c.debtHistoryStartYear=y;c.debtHistoryOpeningBalance=Math.round((amount+Number.EPSILON)*100)/100;c.debtHistory=[];
    changed({characterId:cid,action:'debtBaselineEstablished',year:y});
    return ok({characterId:cid,year:y,openingBalance:c.debtHistoryOpeningBalance});
}
function getDebtAtYear(cid, referenceYear){
    var c=rawCharacter(cid),target=Number(referenceYear);
    if(!c)return null;
    if(!Number.isInteger(target)||(typeof window.isValidYear==='function'&&window.isValidYear(target)!==true))return null;
    var start=Number(c.debtHistoryStartYear),opening=Number(c.debtHistoryOpeningBalance);
    if(c.debtHistoryStartYear==null||c.debtHistoryOpeningBalance==null||!Number.isInteger(start)||!Number.isFinite(opening)||opening<0)return {known:false,year:target,value:null,reason:'No explicit personal debt opening baseline exists.'};
    if(target<start)return {known:false,year:target,value:null,baselineYear:start,openingBalance:opening,reason:'The requested year precedes the personal debt baseline.'};
    var events=Array.isArray(c.debtHistory)?c.debtHistory.slice():[];
    if(!Array.isArray(c.debtHistory))return {known:false,year:target,value:null,baselineYear:start,openingBalance:opening,reason:'Personal debt history is malformed.'};
    for(var i=0;i<events.length;i++){
        var e=events[i];
        if(!e||!Number.isInteger(e.year)||e.year<start||!Number.isFinite(Number(e.balanceAfter))||Number(e.balanceAfter)<0||!Number.isInteger(e.sequence))return {known:false,year:target,value:null,baselineYear:start,openingBalance:opening,reason:'A personal debt event is malformed.'};
    }
    events.sort(function(a,b){return a.year-b.year||a.sequence-b.sequence;});
    var latest=opening, historical=opening;
    events.forEach(function(e){if(e.year<=target)historical=Number(e.balanceAfter);latest=Number(e.balanceAfter);});
    var actual=Math.round(((Number(c.debt)||0)+Number.EPSILON)*100)/100;
    latest=Math.round((latest+Number.EPSILON)*100)/100;
    historical=Math.round((historical+Number.EPSILON)*100)/100;
    if(Math.abs(latest-actual)>0.01)return {known:false,year:target,value:null,baselineYear:start,openingBalance:opening,reason:'Current personal debt does not reconcile with its dated history.'};
    return {known:true,year:target,value:historical,baselineYear:start,openingBalance:opening};
}
function recordDebtBalance(cid, yearValue, balanceValue, description){
    var c=rawCharacter(cid),y=Number(yearValue),amount=Number(balanceValue);
    if(!c)return fail('Character not found.');
    if(c.debtHistoryStartYear==null||c.debtHistoryOpeningBalance==null)return fail('Establish a verified personal debt baseline first.');
    if(yearValue==null||yearValue===''||!Number.isInteger(y)||(typeof window.isValidYear==='function'&&window.isValidYear(y)!==true)||y<Number(c.debtHistoryStartYear))return fail('Debt change year must be on or after the opening baseline.');
    if(balanceValue==null||balanceValue===''||!Number.isFinite(amount)||amount<0)return fail('Debt balance must be a non-negative finite amount.');
    if(!Array.isArray(c.debtHistory))c.debtHistory=[];
    var latestYear=Number(c.debtHistoryStartYear);
    c.debtHistory.forEach(function(e){if(e&&Number.isInteger(e.year))latestYear=Math.max(latestYear,e.year);});
    if(y<latestYear)return fail('Debt changes must be recorded chronologically. Correct the later dated event first.');
    var sequence=c.debtHistory.reduce(function(max,e){return Math.max(max,e&&Number.isInteger(e.sequence)?e.sequence:-1);},-1)+1;
    var before=Number(c.debt)||0,after=Math.round((amount+Number.EPSILON)*100)/100;
    var commands=window.CharacterCommands;
    if(!commands||typeof commands.updateCharacterFields!=='function')return fail('CharacterCommands is unavailable.');
    var updated=commands.updateCharacterFields(cid,{debt:after});
    if(!updated||updated.success!==true)return fail(updated&&updated.reason||'Could not update personal debt.');
    c.debtHistory.push({year:y,sequence:sequence,balanceAfter:after,description:String(description||'').trim()});
    changed({characterId:cid,action:'debtBalanceRecorded',year:y});
    return ok({characterId:cid,year:y,previousBalance:before,balance:after});
}
function getFinanceAtYear(cid, referenceYear) {
    var c = character(cid);
    var targetYear = Number(referenceYear);
    if (!c) return null;
    if (!Number.isInteger(targetYear) ||
        (typeof window.isValidYear === 'function' && window.isValidYear(targetYear) !== true)) return null;

    var rows = list(ACCOUNTS).filter(function (a) { return a && a.characterId === cid; });
    var transfers = list('financialTransfers');
    var payments = list(TX);
    var total = 0;
    var unknown = [];
    rows.forEach(function (a) {
        var openedYear = Number(a.openedYear);
        var hasOpenedYear = a.openedYear != null && a.openedYear !== '' && Number.isInteger(openedYear);
        if (hasOpenedYear && targetYear < openedYear) return;
        var baselineYear = Number(a.historyCompleteFromYear);
        if (a.historyCompleteFromYear == null || a.historyCompleteFromYear === '' ||
            !Number.isInteger(baselineYear) || !Number.isFinite(Number(a.openingBalance)) ||
            (hasOpenedYear && baselineYear < openedYear)) {
            unknown.push(a.id || 'unnamed account');
            return;
        }
        if (targetYear < baselineYear) {
            unknown.push(a.id || 'unnamed account');
            return;
        }
        var opening = Number(a.openingBalance);
        var allEvents = [];
        payments.forEach(function (t) {
            if (!t || (t.fromAccountId !== a.id && t.toAccountId !== a.id)) return;
            if (t.year == null || t.year === '' || !Number.isInteger(Number(t.year)) || (typeof window.isValidYear === 'function' && window.isValidYear(Number(t.year)) !== true) || !Number.isFinite(Number(t.amount))) {
                unknown.push(a.id || 'unnamed account');
                return;
            }
            if (Number(t.year) >= baselineYear) allEvents.push({ year: Number(t.year), delta: t.toAccountId === a.id ? Number(t.amount) : -Number(t.amount) });
        });
        transfers.forEach(function (t) {
            if (!t || t.status !== 'paid' || (t.sourceAccountId !== a.id && t.destinationAccountId !== a.id)) return;
            if (t.year == null || t.year === '' || !Number.isInteger(Number(t.year)) || (typeof window.isValidYear === 'function' && window.isValidYear(Number(t.year)) !== true) || !Number.isFinite(Number(t.amount))) {
                unknown.push(a.id || 'unnamed account');
                return;
            }
            if (Number(t.year) >= baselineYear) allEvents.push({ year: Number(t.year), delta: t.destinationAccountId === a.id ? Number(t.amount) : -Number(t.amount) });
        });
        if (unknown.indexOf(a.id || 'unnamed account') !== -1) return;
        var yearlyDeltas = Object.create(null);
        allEvents.forEach(function (event) {
            yearlyDeltas[event.year] = (yearlyDeltas[event.year] || 0) + event.delta;
        });
        var eventYears = Object.keys(yearlyDeltas).map(Number).sort(function (a, b) { return a - b; });
        var currentExpected = opening;
        var historicalBalance = opening;
        var runningBalance = opening;
        var negativeBalance = false;
        eventYears.forEach(function (eventYear) {
            var delta = yearlyDeltas[eventYear];
            currentExpected += delta;
            runningBalance += delta;
            if (eventYear <= targetYear) historicalBalance += delta;
            if (runningBalance < -0.01) negativeBalance = true;
        });
        if (negativeBalance) {
            unknown.push(a.id || 'unnamed account');
            return;
        }
        currentExpected = Math.round((currentExpected + Number.EPSILON) * 100) / 100;
        historicalBalance = Math.round((historicalBalance + Number.EPSILON) * 100) / 100;
        var currentBalance = Math.round(((Number(a.balance) || 0) + Number.EPSILON) * 100) / 100;
        if (Math.abs(currentExpected - currentBalance) > 0.01) {
            unknown.push(a.id || 'unnamed account');
            return;
        }
        if (a.status === 'closed' && a.closedYear != null && a.closedYear !== '' && Number.isInteger(Number(a.closedYear)) && targetYear > Number(a.closedYear)) {
            historicalBalance = 0;
        } else if (a.status === 'closed' && (a.closedYear == null || a.closedYear === '' || !Number.isInteger(Number(a.closedYear)))) {
            unknown.push(a.id || 'unnamed account');
            return;
        }
        total += historicalBalance;
    });

    var cashSnapshot = getCashAtYear(cid, targetYear);
    var debtSnapshot = getDebtAtYear(cid, targetYear);
    return {
        characterId: cid,
        referenceYear: targetYear,
        currency: getCurrency(cid),
        bankKnown: unknown.length === 0,
        bankBalance: unknown.length === 0 ? Math.round((total + Number.EPSILON) * 100) / 100 : null,
        unknownAccounts: unknown.slice(),
        cashKnown: !!(cashSnapshot && cashSnapshot.known),
        cashOnHand: cashSnapshot && cashSnapshot.known ? cashSnapshot.value : null,
        cashHistoryReason: cashSnapshot && cashSnapshot.reason || null,
        cashBaselineYear: cashSnapshot && cashSnapshot.baselineYear != null ? cashSnapshot.baselineYear : null,
        cashOpeningBalance: cashSnapshot && cashSnapshot.openingBalance != null ? cashSnapshot.openingBalance : null,
        debtKnown: !!(debtSnapshot && debtSnapshot.known),
        debt: debtSnapshot && debtSnapshot.known ? debtSnapshot.value : null,
        debtHistoryReason: debtSnapshot && debtSnapshot.reason || null,
        debtBaselineYear: debtSnapshot && debtSnapshot.baselineYear != null ? debtSnapshot.baselineYear : null,
        debtOpeningBalance: debtSnapshot && debtSnapshot.openingBalance != null ? debtSnapshot.openingBalance : null
    };
}
function reverseTransaction(tid,reason){var original=list(TX).find(function(t){return t&&t.id===tid;});if(!original){var transfer=list('financialTransfers').find(function(t){return t&&t.id===tid;});if(transfer&&window.RecurringPayments&&typeof window.RecurringPayments.reverseTransfer==='function')return window.RecurringPayments.reverseTransfer(tid,reason);return fail('Transaction not found.');}if(original.reversedBy)return fail('This transaction has already been reversed.');return recordPayment({fromCharacterId:original.toCharacterId,toCharacterId:original.fromCharacterId,fromAccountId:original.toAccountId,toAccountId:original.fromAccountId,amount:original.amount,currency:original.currency,year:window.getCurrentYear?window.getCurrentYear():original.year,category:'reversal',description:String(reason||('Reversal of '+tid)),reversalOf:tid,legacyTransactionId:tid});}
window.CharacterEconomy={getFinance:getFinance,getFinanceAtYear:getFinanceAtYear,getBankAccounts:accounts,getTransactions:transactions,addBankAccount:addBankAccount,closeBankAccount:closeBankAccount,establishBankAccountBaseline:establishBankAccountBaseline,recordPayment:recordPayment,reverseTransaction:reverseTransaction,establishCashBaseline:establishCashBaseline,getCashAtYear:getCashAtYear,establishDebtBaseline:establishDebtBaseline,getDebtAtYear:getDebtAtYear,recordDebtBalance:recordDebtBalance};
if(typeof module!=='undefined'&&module.exports)module.exports=window.CharacterEconomy;
})();