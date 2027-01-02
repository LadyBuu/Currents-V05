// Data Manager: legacy history check and recovery.
(function () {
    'use strict';

    function element(tag, text, className) {
        var node = document.createElement(tag);
        if (text) node.textContent = text;
        if (className) node.className = className;
        return node;
    }

    function card(title, intro) {
        var node = element('section', '', 'wpm-card');
        node.appendChild(element('h2', title));
        node.appendChild(element('p', intro));
        return node;
    }

    function bulletList(lines) {
        var node = element('ul', '', 'history-list');
        lines.forEach(function (line) { node.appendChild(element('li', line)); });
        return node;
    }

    function render(containerId) {
        var container = document.getElementById(containerId);
        if (!container) return;
        var report = window.HistoryRecovery.audit();
        var shell = element('div', '', 'wpm-shell');
        var count = report.recoverable.length;

        var found = card('Recoverable history', count
            ? 'These older records carry enough dated evidence to fill in their history. Export your world first if you want a copy.'
            : 'Nothing to recover: no older record has unused dated evidence.');
        if (count) {
            found.appendChild(bulletList(report.recoverable.map(function (item) {
                return item.label + ': ' + item.detail;
            })));
            var button = element('button', 'Recover ' + count + (count === 1 ? ' record' : ' records'),
                'dm-btn dm-btn--primary');
            button.type = 'button';
            button.addEventListener('click', function () {
                if (!window.confirm('Add dated history to ' + count + (count === 1 ? ' record?' : ' records?'))) return;
                var result = window.HistoryRecovery.apply();
                if (window.showToast) {
                    window.showToast(result.success ? 'History recovered.' : 'Could not save. Nothing was changed.',
                        result.success ? 'success' : 'error');
                }
                render(containerId);
            });
            found.appendChild(button);
        }
        shell.appendChild(found);

        var unknown = card('Still unknown', report.unresolved.length
            ? 'Earlier years stay blank for these, rather than being guessed from today.'
            : 'Every tracked record has a dated starting point.');
        report.unresolved.forEach(function (row) {
            var group = element('details');
            group.appendChild(element('summary', row.label + ' (' + row.count + ')'));
            group.appendChild(element('p', row.why));
            var names = row.names.slice(0, 50);
            if (row.names.length > names.length) names.push('and ' + (row.names.length - names.length) + ' more');
            group.appendChild(bulletList(names));
            unknown.appendChild(group);
        });
        shell.appendChild(unknown);

        container.textContent = '';
        container.appendChild(shell);
    }

    window.HistoryRecoveryTab = Object.freeze({ render: render });
})();
