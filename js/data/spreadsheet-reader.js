/**
 * spreadsheet-reader.js — turns a CSV or XLSX file into rows of strings.
 *
 * LOCATION: js/data/spreadsheet-reader.js
 *
 * No third-party library: XLSX is a zip of XML, read with the browser's
 * DecompressionStream and DOMParser. Only the first sheet is read.
 */
(function () {
    'use strict';

    function parseCsv(text) {
        text = String(text).replace(/^\uFEFF/, '');
        var first = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
        var delimiter = [',', ';', '\t'].sort(function (a, b) {
            return first.split(b).length - first.split(a).length;
        })[0];
        var rows = [], row = [], cell = '', quoted = false;
        for (var i = 0; i < text.length; i++) {
            var ch = text[i];
            if (quoted) {
                if (ch !== '"') cell += ch;
                else if (text[i + 1] === '"') { cell += '"'; i++; }
                else quoted = false;
            } else if (ch === '"' && cell === '') {
                quoted = true;
            } else if (ch === delimiter) {
                row.push(cell); cell = '';
            } else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                row.push(cell); rows.push(row); row = []; cell = '';
            } else {
                cell += ch;
            }
        }
        if (quoted) throw new Error('The file has an unclosed quote.');
        if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
        return rows;
    }

    /** Returns a map of zip entry name -> function resolving to its text. */
    function unzip(buffer) {
        var view = new DataView(buffer);
        var end = -1;
        for (var i = buffer.byteLength - 22; i >= 0 && i >= buffer.byteLength - 65557; i--) {
            if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
        }
        if (end < 0) throw new Error('This is not a readable .xlsx file.');
        var count = view.getUint16(end + 10, true);
        var at = view.getUint32(end + 16, true);
        var entries = {};
        var decoder = new TextDecoder();
        for (var n = 0; n < count; n++) {
            var method = view.getUint16(at + 10, true);
            var size = view.getUint32(at + 20, true);
            var nameLength = view.getUint16(at + 28, true);
            var local = view.getUint32(at + 42, true);
            var name = decoder.decode(new Uint8Array(buffer, at + 46, nameLength));
            var start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
            entries[name] = reader(buffer.slice(start, start + size), method);
            at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
        }
        return entries;
    }

    function reader(bytes, method) {
        return function () {
            var blob = new Blob([bytes]);
            if (method === 0) return blob.text();
            return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
        };
    }

    function xml(text) { return new DOMParser().parseFromString(text, 'application/xml'); }
    function all(node, tag) { return Array.prototype.slice.call(node.getElementsByTagNameNS('*', tag)); }
    function textOf(node) {
        // Skip phonetic guides, which would duplicate the text.
        return all(node, 't').filter(function (t) { return t.parentNode.localName !== 'rPh'; })
            .map(function (t) { return t.textContent; }).join('');
    }

    function column(ref) {
        var n = 0;
        String(ref).replace(/[0-9]/g, '').split('').forEach(function (c) { n = n * 26 + c.charCodeAt(0) - 64; });
        return n - 1;
    }

    async function firstSheetPath(entries) {
        if (entries['xl/workbook.xml'] && entries['xl/_rels/workbook.xml.rels']) {
            var sheet = all(xml(await entries['xl/workbook.xml']()), 'sheet')[0];
            var id = sheet && (sheet.getAttribute('r:id') ||
                sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
            var rel = all(xml(await entries['xl/_rels/workbook.xml.rels']()), 'Relationship')
                .filter(function (r) { return r.getAttribute('Id') === id; })[0];
            if (rel) {
                var target = rel.getAttribute('Target').replace(/^\//, '');
                return target.indexOf('xl/') === 0 ? target : 'xl/' + target;
            }
        }
        return 'xl/worksheets/sheet1.xml';
    }

    async function parseXlsx(buffer) {
        var entries = unzip(buffer);
        var path = await firstSheetPath(entries);
        if (!entries[path]) throw new Error('No worksheet found in this file.');
        var shared = entries['xl/sharedStrings.xml']
            ? all(xml(await entries['xl/sharedStrings.xml']()), 'si').map(textOf) : [];
        var rows = [];
        all(xml(await entries[path]()), 'row').forEach(function (rowNode, index) {
            var row = [];
            all(rowNode, 'c').forEach(function (c, i) {
                var type = c.getAttribute('t');
                var v = all(c, 'v')[0];
                var value = type === 'inlineStr' ? textOf(c)
                    : !v ? '' : type === 's' ? shared[Number(v.textContent)] || '' : v.textContent;
                row[c.getAttribute('r') ? column(c.getAttribute('r')) : i] = value;
            });
            rows[(Number(rowNode.getAttribute('r')) || index + 1) - 1] = Array.from(row, function (x) { return x || ''; });
        });
        return Array.from(rows, function (r) { return r || []; });
    }

    async function read(file) {
        var buffer = await file.arrayBuffer();
        if (/\.xlsx$/i.test(file.name)) return parseXlsx(buffer);
        if (/\.xls$/i.test(file.name)) throw new Error('Old .xls files are not supported. Save it as .xlsx or CSV.');
        var text = new TextDecoder('utf-8').decode(buffer);
        // Excel often saves CSV in the Windows code page instead of UTF-8.
        if (text.indexOf('\uFFFD') !== -1) text = new TextDecoder('windows-1252').decode(buffer);
        return parseCsv(text);
    }

    window.SpreadsheetReader = { read: read, parseCsv: parseCsv };
})();
