// @ts-nocheck
// Splash → Main geçişi (5 saniye)
setTimeout(() => {
    const splash = document.getElementById('splash');
    const main = document.getElementById('main');
    if (splash)
        splash.classList.add('out');
    setTimeout(() => {
        if (splash)
            splash.style.display = 'none';
        if (main)
            main.classList.add('show');
    }, 400);
}, 5000);
