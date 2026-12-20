/* Browser entrypoint: exposes the renderer API and boots the UI on page load.
 * The implementation lives in docs/js/*.js; those scripts are loaded first by index.html.
 * Node's CommonJS tests require this file directly, so it loads the same modules via require.
 */
(() => {
  const isNode = typeof module !== 'undefined' && module.exports;
  const api = isNode
    ? require('./js/ui.js')
    : window.FamilyTree;

  if (!isNode && typeof document !== 'undefined') api.initUI(document, window);
  if (isNode) module.exports = api;
})();
