function initApp() {
  var mapReady = typeof drawSketchMap === 'function' ? drawSketchMap() : Promise.resolve();
  Promise.resolve(mapReady).finally(function () {
    initScrollReveals();
    initLightbox();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
