(function () {
    var toggle = document.querySelector('.view-toggle[data-storage-key]');
    if (!toggle) return;

    var key = toggle.getAttribute('data-storage-key');
    var grid = document.getElementById('view-grid');
    var list = document.getElementById('view-list');
    var btnGrid = document.getElementById('btn-grid');
    var btnList = document.getElementById('btn-list');

    function setView(view) {
        var isGrid = view === 'grid';
        grid.style.display = isGrid ? '' : 'none';
        list.style.display = isGrid ? 'none' : 'block';
        btnGrid.setAttribute('aria-pressed', String(isGrid));
        btnList.setAttribute('aria-pressed', String(!isGrid));
        try { localStorage.setItem(key, view); } catch (e) {}
    }

    btnGrid.addEventListener('click', function () { setView('grid'); });
    btnList.addEventListener('click', function () { setView('list'); });

    var saved = '';
    try { saved = localStorage.getItem(key); } catch (e) {}
    if (saved === 'list') setView('list');
})();
