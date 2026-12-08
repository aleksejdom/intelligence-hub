// Verhindert Aufblitzen des falschen Farbschemas (CSP-konform als externe Datei)
(function () { try { var t = localStorage.getItem('ih-theme') || 'system'; var d = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches); document.documentElement.classList.toggle('dark', d); } catch (e) {} })();
